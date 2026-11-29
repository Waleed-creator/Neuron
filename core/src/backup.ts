import fs from 'node:fs';
import path from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { schemaVersion } from './db';
import { migrations as allMigrations, type Migration } from './migrations';

export const KEEP_BACKUPS = 7;
export const BACKUP_INTERVAL_MS = 24 * 60 * 60 * 1000;
const BACKUP_FIRST_CHECK_MS = 60 * 1000;
const BACKUP_CHECK_EVERY_MS = 60 * 60 * 1000;

// neuron-2026-11-29T21-30-00Z.db: names sort by time, oldest first.
const NAME = /^neuron-(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})Z\.db$/;
const backupName = (at: Date) => `neuron-${at.toISOString().slice(0, 19).replace(/:/g, '-')}Z.db`;

// Backup file names, newest first.
export function listBackups(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((name) => NAME.test(name)).sort().reverse();
}

export function backupDue(dir: string, now = Date.now()): boolean {
  const [newest] = listBackups(dir);
  if (!newest) return true;
  const [, day, h, m, s] = newest.match(NAME)!;
  return now - Date.parse(`${day}T${h}:${m}:${s}Z`) >= BACKUP_INTERVAL_MS;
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
  fs.chmodSync(partial, 0o600);
  fs.renameSync(partial, file);
  for (const old of listBackups(dir).slice(KEEP_BACKUPS)) fs.rmSync(path.join(dir, old), { force: true });
  db.prepare("INSERT INTO audit_log (actor, action, detail) VALUES ('core', 'backup created', ?)").run(path.basename(file));
  return file;
}

// Checks for a due backup a minute after start, then every hour.
export function startBackupSchedule(
  db: DatabaseSync,
  dir: string,
  log: { info: (o: object, msg: string) => void; error: (o: object, msg: string) => void },
): () => void {
  const check = async () => {
    if (!backupDue(dir)) return;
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
