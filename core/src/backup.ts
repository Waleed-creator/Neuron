import fs from 'node:fs';
import path from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { schemaVersion } from './db';
import { migrations as allMigrations, type Migration } from './migrations';
import { getSetting, setSetting } from './settings';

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

// neuron-2026-11-29T21-30-00Z.db: names sort by time, oldest first.
const NAME = /^neuron-(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})Z\.db$/;
const backupName = (at: Date) => `neuron-${at.toISOString().slice(0, 19).replace(/:/g, '-')}Z.db`;

// Backup file names, newest first.
export function listBackups(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((name) => NAME.test(name)).sort().reverse();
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

// A consistent copy of the live database (SQLite's online backup), written under a
// temporary name and renamed when complete, so a half-written copy never counts as a
// backup. Keeps the newest KEEP_BACKUPS and records the backup in the audit log.
export async function createBackup(db: DatabaseSync, dir: string, at = new Date()): Promise<string> {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, backupName(at));
  const partial = `${file}.partial`;
  fs.rmSync(partial, { force: true }); // left by a backup that was cut off
  await backup(db, partial);
  // The copy is a WAL database like the live one, and opening it later (to check or
  // restore it) would leave -wal and -shm files beside it: make it a plain single file.
  const copy = new DatabaseSync(partial);
  try {
    copy.exec('PRAGMA journal_mode = DELETE');
  } finally {
    copy.close();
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

// Checks for a due backup a minute after start, then every hour.
export function startBackupSchedule(
  db: DatabaseSync,
  localDir: string,
  log: { info: (o: object, msg: string) => void; warn: (o: object, msg: string) => void; error: (o: object, msg: string) => void },
): () => void {
  const check = async () => {
    const { dir, fallbackFrom } = backupDestination(db, localDir);
    if (!backupDue(dir)) return;
    if (fallbackFrom) log.warn({ chosen: fallbackFrom, used: dir }, 'backup folder not available (disk not mounted?), backing up locally');
    try {
      log.info({ file: await createBackup(db, dir) }, 'backup created');
    } catch (error) {
      log.error({ err: error }, 'backup failed');
    }
  };
  const first = setTimeout(check, BACKUP_FIRST_CHECK_MS);
  const every = setInterval(check, BACKUP_CHECK_EVERY_MS);
  first.unref();
  every.unref();
  return () => {
    clearTimeout(first);
    clearInterval(every);
  };
}

// Replaces the database with a backup. The core must not be running. The backup is
// checked before anything is touched; the database it replaces is kept beside it as
// <db>.before-restore (with its WAL), so a restore can itself be undone.
export function restoreBackup(backupFile: string, dbFile: string, migrations: Migration[] = allMigrations): void {
  let version: number;
  try {
    const check = new DatabaseSync(backupFile, { readOnly: true });
    try {
      const { integrity_check } = check.prepare('PRAGMA integrity_check').get() as { integrity_check: string };
      if (integrity_check !== 'ok') throw new Error(`integrity check says: ${integrity_check}`);
      version = schemaVersion(check);
    } finally {
      check.close();
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`${backupFile} is not a usable backup: ${reason}`);
  }
  if (version > migrations.length) {
    throw new Error(`${backupFile} is from a newer NEURON (schema ${version}, this core knows ${migrations.length})`);
  }

  fs.mkdirSync(path.dirname(dbFile), { recursive: true, mode: 0o700 });
  const staging = `${dbFile}.restoring`;
  const kept = `${dbFile}.before-restore`;
  fs.copyFileSync(backupFile, staging);
  fs.chmodSync(staging, 0o600);
  for (const suffix of ['', '-wal', '-shm']) fs.rmSync(kept + suffix, { force: true });
  for (const suffix of ['', '-wal', '-shm']) {
    if (fs.existsSync(dbFile + suffix)) fs.renameSync(dbFile + suffix, kept + suffix);
  }
  fs.renameSync(staging, dbFile);
}
