import { createPrivateKey } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { audit } from './auth';
import { backupLock, isLockedBackup, openBackup, sealBackup, WrongRecoveryKey, type BackupParts } from './backup-key';
import { lockDataFiles, replaceDataFiles } from './restore-files';
import { schemaVersion } from './db';
import { migrations as allMigrations, type Migration } from './migrations';
import { deleteSetting, getSetting, setSetting } from './settings';

export const KEEP_BACKUPS = 7;
export const BACKUP_INTERVAL_MS = 24 * 60 * 60 * 1000;
const BACKUP_FIRST_CHECK_MS = 60 * 1000;
const BACKUP_CHECK_EVERY_MS = 60 * 60 * 1000;

// The folder the user chose for backups (ideally another disk); backups go into a
// NEURON-backups folder inside it.
export const BACKUP_DIR_SETTING = 'backup.dir';
export const BACKUP_FOLDER = 'NEURON-backups';

// Where the next backup goes. A chosen folder that is missing (its disk is not mounted)
// falls back to the local folder: a backup on the same disk is better than none. The
// chosen folder itself is never created, so nothing is written into an empty mount point.
export function backupDestination(db: DatabaseSync, localDir: string): { dir: string; fallbackFrom?: string } {
  const chosen = getSetting(db, BACKUP_DIR_SETTING);
  if (!chosen) return { dir: localDir };
  if (!fs.existsSync(chosen)) return { dir: localDir, fallbackFrom: chosen };
  return { dir: path.join(chosen, BACKUP_FOLDER) };
}

// Chooses the folder for backups after checking it exists and can be written to.
export function chooseBackupDir(db: DatabaseSync, folder: string): string {
  const chosen = path.resolve(folder);
  if (!fs.existsSync(chosen) || !fs.statSync(chosen).isDirectory()) throw new Error(`${chosen} is not a folder`);
  try {
    fs.accessSync(chosen, fs.constants.W_OK);
  } catch {
    throw new Error(`${chosen} cannot be written to`);
  }
  setSetting(db, BACKUP_DIR_SETTING, chosen);
  return path.join(chosen, BACKUP_FOLDER);
}

// neuron-2026-11-29T21-30-00Z.db, or .db.enc when locked (backup-key.ts): names sort by
// time, oldest first.
const NAME = /^neuron-(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})Z\.db(\.enc)?$/;
const backupName = (at: Date, locked: boolean) => `neuron-${at.toISOString().slice(0, 19).replace(/:/g, '-')}Z.db${locked ? '.enc' : ''}`;

// Date.parse normalizes some impossible dates (February 30, 24:00). Require
// the exact UTC name we would have written before counting or pruning a file.
function validBackupName(name: string): boolean {
  if (!NAME.test(name)) return false;
  const time = backupTime(name);
  return Number.isFinite(time) && backupName(new Date(time), name.endsWith('.enc')) === name;
}

// Backup file names, newest first.
export function listBackups(dir: string): string[] {
  try {
    return fs.readdirSync(dir).filter(validBackupName).sort().reverse();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
}

// When a backup was made, from its name (a name listBackups returned).
export function backupTime(name: string): number {
  const [, day, h, m, s] = name.match(NAME)!;
  return Date.parse(`${day}T${h}:${m}:${s}Z`);
}

export function backupDue(dir: string, now = Date.now()): boolean {
  const [newest] = listBackups(dir);
  if (!newest) return true;
  return now - backupTime(newest) >= BACKUP_INTERVAL_MS;
}

// A consistent copy of the live database (SQLite's online backup) as a single file.
async function copyDatabase(db: DatabaseSync, file: string): Promise<void> {
  await backup(db, file);
  // The copy is a WAL database like the live one, and opening it later (to check or
  // restore it) would leave -wal and -shm files beside it: make it a plain single file.
  const copy = new DatabaseSync(file);
  try {
    copy.exec('PRAGMA journal_mode = DELETE');
  } finally {
    copy.close();
  }
}

// Throws unless SQLite reads the copy back whole (and, given schema, the copy has it);
// returns the copy's schema version.
export function checkCopy(file: string, schema?: number): number {
  const copy = new DatabaseSync(file, { readOnly: true });
  try {
    const rows = copy.prepare('PRAGMA integrity_check').all() as { integrity_check: string }[];
    const result = rows.map((row) => row.integrity_check).join('; ');
    if (result !== 'ok') throw new Error(`integrity check says: ${result}`);
    const version = schemaVersion(copy);
    if (schema !== undefined && version !== schema) throw new Error(`the copy has schema ${version}, the database ${schema}`);
    return version;
  } finally {
    copy.close();
  }
}

// A backup of the live database, written under a temporary name and renamed when complete,
// so a half-written copy never counts as a backup. Once a recovery key is saved it is locked
// (backup-key.ts) and carries the Hub's key from tlsDir; the plain copy it is made from stays
// in a private folder on this computer's own disk and never reaches the backup folder.
// The copy is checked (checkCopy) before it is locked, and a locked file must read back as
// it was sealed; a backup that fails either is not kept. Keeps the newest KEEP_BACKUPS and
// records the backup in the audit log.
export async function createBackup(db: DatabaseSync, dir: string, at = new Date(), tlsDir?: string): Promise<string> {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const lock = backupLock(db);
  const schema = schemaVersion(db);
  const file = path.join(dir, backupName(at, lock !== undefined));
  const partial = `${file}.partial`;
  fs.rmSync(partial, { force: true }); // left by a backup that was cut off
  if (lock) {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'neuron-backup-'));
    try {
      const plain = path.join(work, 'neuron.db');
      await copyDatabase(db, plain);
      checkCopy(plain, schema);
      const hubKeyFile = tlsDir && path.join(tlsDir, 'hub-key.pem');
      const hubKey = hubKeyFile && fs.existsSync(hubKeyFile) ? fs.readFileSync(hubKeyFile) : undefined;
      const sealed = sealBackup({ database: fs.readFileSync(plain), hubKey }, lock);
      const fd = fs.openSync(partial, 'w', 0o600);
      try {
        fs.writeFileSync(fd, sealed);
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
      if (!fs.readFileSync(partial).equals(sealed)) throw new Error('the backup file does not read back as it was written');
    } finally {
      fs.rmSync(work, { recursive: true, force: true });
    }
  } else {
    await copyDatabase(db, partial);
    checkCopy(partial, schema);
  }
  fs.chmodSync(partial, 0o600);
  fs.renameSync(partial, file);
  for (const old of listBackups(dir).slice(KEEP_BACKUPS)) {
    // Older backups may still have -wal and -shm files beside them.
    for (const suffix of ['', '-wal', '-shm']) fs.rmSync(path.join(dir, old + suffix), { force: true });
  }
  db.prepare("INSERT INTO audit_log (actor, action, detail) VALUES ('core', 'backup created', ?)").run(path.basename(file));
  return file;
}

type BackupLog = { info: (o: object, msg: string) => void; warn: (o: object, msg: string) => void; error: (o: object, msg: string) => void };

const BACKUP_FAILED = 'backup.failed';

// The last backup that failed, until one works again (System).
export function backupFailure(db: DatabaseSync): { at: string; message: string } | null {
  const failed = getSetting(db, BACKUP_FAILED);
  return failed ? JSON.parse(failed) : null;
}

// Makes a backup when one is due. A failure stays in view (backupFailure) until a backup
// works again, with one entry in the audit log rather than one each hour it is retried.
export async function backUpIfDue(db: DatabaseSync, localDir: string, log: BackupLog, tlsDir?: string): Promise<void> {
  try {
    const { dir, fallbackFrom } = backupDestination(db, localDir);
    if (!backupDue(dir)) return;
    if (fallbackFrom) log.warn({ chosen: fallbackFrom, used: dir }, 'backup folder not available (disk not mounted?), backing up locally');
    const file = await createBackup(db, dir, new Date(), tlsDir);
    deleteSetting(db, BACKUP_FAILED);
    log.info({ file }, 'backup created');
    if (!file.endsWith('.enc')) log.warn({ file }, 'backup is not locked: save a new recovery key (Security) to lock backups');
  } catch (error) {
    log.error({ err: error }, 'backup failed');
    const message = error instanceof Error ? error.message : String(error);
    if (!backupFailure(db)) audit(db, 'core', 'backup failed', message);
    setSetting(db, BACKUP_FAILED, JSON.stringify({ at: new Date().toISOString(), message }));
  }
}

// Checks for a due backup a minute after start, then every hour.
export function startBackupSchedule(db: DatabaseSync, localDir: string, log: BackupLog, tlsDir?: string): () => Promise<void> {
  let running: Promise<void> | undefined;
  const check = () => {
    running ??= backUpIfDue(db, localDir, log, tlsDir).finally(() => { running = undefined; });
  };
  const first = setTimeout(check, BACKUP_FIRST_CHECK_MS);
  const every = setInterval(check, BACKUP_CHECK_EVERY_MS);
  first.unref();
  every.unref();
  return async () => {
    clearTimeout(first);
    clearInterval(every);
    await running;
  };
}

export interface RestoreOptions {
  recoveryKey?: string; // needed for a locked backup
  tlsDir?: string; // where the Hub's key goes back, from a locked backup
  migrations?: Migration[];
}

function stageRestoreFile(file: string, bytes: Buffer) {
  // A previous process may have stopped before committing this staged file.
  fs.rmSync(file, {force: true});
  fs.writeFileSync(file, bytes, {flag: 'wx', mode: 0o600, flush: true});
}

// Replaces the database with a backup. The core must not be running. The backup is opened
// and checked before anything is touched; the database it replaces is kept beside it as
// <db>.before-restore (with its WAL), and the Hub's key as hub-key.pem.before-restore, so
// a restore can itself be undone.
export async function restoreBackup(backupFile: string, dbFile: string, options: RestoreOptions = {}): Promise<void> {
  const { recoveryKey, tlsDir, migrations = allMigrations } = options;
  const bytes = fs.readFileSync(backupFile);
  let parts: BackupParts = { database: bytes };
  if (isLockedBackup(bytes)) {
    if (recoveryKey === undefined) throw new Error(`${backupFile} is locked with the recovery key: it is needed to restore it`);
    parts = await openBackup(bytes, recoveryKey);
  }

  const lock = lockDataFiles(dbFile, true);
  const staging = dbFile + '.restoring';
  const keyFile = parts.hubKey && tlsDir ? path.join(tlsDir, 'hub-key.pem') : undefined;
  const stagedKey = keyFile && keyFile + '.restoring';
  try {
    stageRestoreFile(staging, parts.database);
    let version: number;
    try {
      version = checkCopy(staging);
    } catch (error) {
      throw new Error(`${backupFile} is not a usable backup: ${error instanceof Error ? error.message : error}`, { cause: error });
    }
    if (version > migrations.length) {
      throw new Error(`${backupFile} is from a newer NEURON (schema ${version}, this core knows ${migrations.length})`);
    }
    if (parts.hubKey && stagedKey) {
      createPrivateKey(parts.hubKey); // reject a damaged key before replacing any live file
      fs.mkdirSync(path.dirname(stagedKey), {recursive: true, mode: 0o700});
      stageRestoreFile(stagedKey, parts.hubKey);
    }
    replaceDataFiles(dbFile, staging, keyFile, stagedKey);
  } finally {
    try {
      // During interrupted rollback these files still belong to the journal.
      if (!fs.existsSync(dbFile + '.restore-journal')) {
        fs.rmSync(staging, {force: true});
        if (stagedKey && fs.existsSync(stagedKey)) fs.unlinkSync(stagedKey);
      }
    } finally {
      lock.close();
    }
  }
}

// A restore test: once a month the owner opens the newest backup with the recovery key, the
// way a restore would, in a private temporary folder, and checks it. NEURON's own database
// and keys are not touched. seconds: how long opening and checking it took, about what a
// restore takes before the core starts again.
export interface BackupTest {
  at: string;
  file: string;
  ok: boolean;
  locked: boolean;
  seconds: number;
  users: number;
  phones: number;
  hubKey: boolean; // it carries this Hub's key, so paired phones keep working after a restore
  problem: string | null;
}

const BACKUP_TEST = 'backup.test';
// System asks for a test once there is a backup and none was tested in this many days.
export const BACKUP_TEST_DAYS = 30;

export class BackupError extends Error {
  constructor(
    readonly code: 'no_backup' | 'wrong_key',
    message: string,
  ) {
    super(message);
  }
}

export function lastBackupTest(db: DatabaseSync): BackupTest | null {
  const test = getSetting(db, BACKUP_TEST);
  return test ? JSON.parse(test) : null;
}

export const backupTestDue = (test: BackupTest | null, backups: number, now = Date.now()) =>
  backups > 0 && (!test || now - Date.parse(test.at) > BACKUP_TEST_DAYS * 24 * 60 * 60 * 1000);

// Tests the newest backup in dir and keeps the result (lastBackupTest, audit log). A wrong
// recovery key throws and is not kept: it says nothing about the backup.
export async function testBackup(
  db: DatabaseSync,
  dir: string,
  recoveryKey: string,
  { tlsDir, actor, migrations = allMigrations }: { tlsDir?: string; actor: string; migrations?: Migration[] },
): Promise<BackupTest> {
  const started = performance.now();
  let newest = dir;
  let locked = false;
  let work: string | undefined;
  let users = 0;
  let phones = 0;
  let hubKey = false;
  let problem: string | null = null;
  try {
    const [fileName] = listBackups(dir);
    if (!fileName) throw new BackupError('no_backup', 'There is no backup to test yet.');
    newest = fileName;
    const bytes = fs.readFileSync(path.join(dir, newest));
    locked = isLockedBackup(bytes);
    work = fs.mkdtempSync(path.join(os.tmpdir(), 'neuron-restore-test-'));
    const parts: BackupParts = locked ? await openBackup(bytes, recoveryKey) : { database: bytes };
    const file = path.join(work, 'neuron.db');
    fs.writeFileSync(file, parts.database, { mode: 0o600 });
    const version = checkCopy(file);
    if (version > migrations.length) throw new Error(`it is from a newer NEURON (schema ${version}, this core knows ${migrations.length})`);
    const copy = new DatabaseSync(file, { readOnly: true });
    try {
      users = (copy.prepare('SELECT count(*) AS n FROM users').get() as { n: number }).n;
      phones = (copy.prepare("SELECT count(*) AS n FROM devices WHERE status = 'active'").get() as { n: number }).n;
    } finally {
      copy.close();
    }
    const keyFile = tlsDir && path.join(tlsDir, 'hub-key.pem');
    hubKey = Boolean(parts.hubKey && keyFile && fs.existsSync(keyFile) && parts.hubKey.equals(fs.readFileSync(keyFile)));
  } catch (error) {
    if (error instanceof BackupError) throw error;
    if (error instanceof WrongRecoveryKey) throw new BackupError('wrong_key', 'Wrong recovery key: the newest backup is locked with another one.');
    problem = error instanceof Error ? error.message : String(error);
  } finally {
    if (work) fs.rmSync(work, { recursive: true, force: true });
  }
  const seconds = Math.round((performance.now() - started) / 100) / 10;
  const test: BackupTest = { at: new Date().toISOString(), file: newest, ok: problem === null, locked, seconds, users, phones, hubKey, problem };
  setSetting(db, BACKUP_TEST, JSON.stringify(test));
  audit(db, actor, test.ok ? 'backup test passed' : 'backup test failed', test.ok ? `${newest}, ${seconds} s` : `${newest}: ${problem}`);
  return test;
}
