import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { outfile } from '../build.mjs';
import {
  backupDestination,
  backupDue,
  BACKUP_FOLDER,
  BACKUP_INTERVAL_MS,
  chooseBackupDir,
  createBackup,
  KEEP_BACKUPS,
  listBackups,
  restoreBackup,
} from '../src/backup';
import { openDatabase } from '../src/db';
import { getSetting, setSetting } from '../src/settings';
import { coreDataDir, killCores, startCore, tempSocket, waitForHealth } from './helpers';

const open: DatabaseSync[] = [];
const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'neuron-bk-'));
const track = (db: DatabaseSync) => (open.push(db), db);
const note = (db: DatabaseSync, action: string) => db.prepare("INSERT INTO audit_log (actor, action) VALUES ('test', ?)").run(action);
const notes = (db: DatabaseSync) =>
  (db.prepare("SELECT action FROM audit_log WHERE actor = 'test' ORDER BY id").all() as { action: string }[]).map((r) => r.action);

afterEach(() => {
  for (const db of open.splice(0)) if (db.isOpen) db.close();
  killCores();
});

describe('backups', () => {
  // The run's first backup, slow on Windows CI disks too (it passed 5 s in the CI run for 1a1e2c5).
  const FIRST_BACKUP_MS = 20_000;

  it('are a complete, private copy of the live database', async () => {
    const dir = tempDir();
    const db = track(openDatabase(path.join(dir, 'neuron.db')));
    note(db, 'before backup');
    const file = await createBackup(db, path.join(dir, 'backups'));

    const copy = track(openDatabase(file));
    expect(notes(copy)).toEqual(['before backup']);
    expect(copy.prepare('PRAGMA integrity_check').get()).toEqual({ integrity_check: 'ok' });
    if (process.platform !== 'win32') expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    expect(db.prepare("SELECT detail FROM audit_log WHERE action = 'backup created'").get()).toEqual({ detail: path.basename(file) });
  }, FIRST_BACKUP_MS);

  it('are a single file that leaves nothing beside it when opened', async () => {
    const dir = tempDir();
    const backups = path.join(dir, 'backups');
    const file = await createBackup(track(openDatabase(path.join(dir, 'neuron.db'))), backups);
    // Opened the way a restore checks it.
    const check = new DatabaseSync(file, { readOnly: true });
    check.prepare('PRAGMA integrity_check').get();
    check.close();
    expect(fs.readdirSync(backups)).toEqual([path.basename(file)]);
  });

  // Nine backups, each written to disk before it counts (fsync): slow on Windows CI disks.
  const NINE_BACKUPS_MS = 20_000;

  it('take their -wal and -shm files with them when they are pruned', async () => {
    const dir = tempDir();
    const db = track(openDatabase(path.join(dir, 'neuron.db')));
    const backups = path.join(dir, 'backups');
    const oldest = await createBackup(db, backups, new Date(Date.UTC(2026, 10, 1, 3)));
    // Left beside it by an older NEURON, whose backups were WAL databases.
    for (const suffix of ['-wal', '-shm']) fs.writeFileSync(oldest + suffix, '');
    for (let day = 2; day <= KEEP_BACKUPS + 1; day++) await createBackup(db, backups, new Date(Date.UTC(2026, 10, day, 3)));
    expect(fs.readdirSync(backups).filter((name) => name.startsWith(path.basename(oldest)))).toEqual([]);
  }, NINE_BACKUPS_MS);

  it(`keep only the newest ${KEEP_BACKUPS}`, async () => {
    const dir = tempDir();
    const db = track(openDatabase(path.join(dir, 'neuron.db')));
    const backups = path.join(dir, 'backups');
    for (let day = 1; day <= KEEP_BACKUPS + 2; day++) await createBackup(db, backups, new Date(Date.UTC(2026, 10, day, 3)));
    const kept = listBackups(backups);
    expect(kept).toHaveLength(KEEP_BACKUPS);
    expect(kept[0]).toBe('neuron-2026-11-09T03-00-00Z.db');
    expect(kept.at(-1)).toBe('neuron-2026-11-03T03-00-00Z.db');
  }, NINE_BACKUPS_MS);

  it('are due when there is none or the newest is a day old', async () => {
    const dir = tempDir();
    const backups = path.join(dir, 'backups');
    expect(backupDue(backups)).toBe(true);
    const at = new Date(Date.UTC(2026, 10, 29, 12));
    await createBackup(track(openDatabase(path.join(dir, 'neuron.db'))), backups, at);
    expect(backupDue(backups, at.getTime() + BACKUP_INTERVAL_MS - 1)).toBe(false);
    expect(backupDue(backups, at.getTime() + BACKUP_INTERVAL_MS)).toBe(true);
  });
});

describe('settings', () => {
  it('are stored, read back and replaced', () => {
    const db = track(openDatabase(path.join(tempDir(), 'neuron.db')));
    expect(getSetting(db, 'colour')).toBeUndefined();
    setSetting(db, 'colour', 'amber');
    setSetting(db, 'colour', 'cyan');
    expect(getSetting(db, 'colour')).toBe('cyan');
  });
});

describe('backup destination', () => {
  it('is the local folder until another one is chosen', () => {
    const db = track(openDatabase(path.join(tempDir(), 'neuron.db')));
    expect(backupDestination(db, '/local')).toEqual({ dir: '/local' });
  });

  it('is a NEURON-backups folder inside the chosen folder', () => {
    const db = track(openDatabase(path.join(tempDir(), 'neuron.db')));
    const disk = tempDir();
    expect(chooseBackupDir(db, disk)).toBe(path.join(disk, BACKUP_FOLDER));
    expect(backupDestination(db, '/local')).toEqual({ dir: path.join(disk, BACKUP_FOLDER) });
  });

  it('falls back to the local folder while the chosen one is missing (disk not mounted)', () => {
    const db = track(openDatabase(path.join(tempDir(), 'neuron.db')));
    const disk = tempDir();
    chooseBackupDir(db, disk);
    fs.rmSync(disk, { recursive: true });
    expect(backupDestination(db, '/local')).toEqual({ dir: '/local', fallbackFrom: disk });
  });

  it('cannot be a folder that does not exist', () => {
    const db = track(openDatabase(path.join(tempDir(), 'neuron.db')));
    const missing = path.join(tempDir(), 'missing');
    expect(() => chooseBackupDir(db, missing)).toThrow(`${missing} is not a folder`);
    expect(getSetting(db, 'backup.dir')).toBeUndefined();
  });
});

describe('restore', () => {
  it('brings the database back to the backup and keeps the replaced one', async () => {
    const dir = tempDir();
    const file = path.join(dir, 'neuron.db');
    const db = openDatabase(file);
    note(db, 'in backup');
    const backup = await createBackup(db, path.join(dir, 'backups'));
    note(db, 'after backup');
    db.close();

    await restoreBackup(backup, file);
    expect(notes(track(openDatabase(file)))).toEqual(['in backup']);
    expect(notes(track(openDatabase(`${file}.before-restore`)))).toEqual(['in backup', 'after backup']);
  });

  it('refuses a file that is not a backup and leaves the database alone', async () => {
    const dir = tempDir();
    const file = path.join(dir, 'neuron.db');
    const db = openDatabase(file);
    note(db, 'still here');
    db.close();
    const junk = path.join(dir, 'junk.db');
    fs.writeFileSync(junk, 'this is not a database');

    await expect(restoreBackup(junk, file)).rejects.toThrow('is not a usable backup');
    expect(notes(track(openDatabase(file)))).toEqual(['still here']);
  });

  it('refuses a backup from a newer NEURON', async () => {
    const dir = tempDir();
    const backup = await createBackup(track(openDatabase(path.join(dir, 'neuron.db'))), path.join(dir, 'backups'));
    await expect(restoreBackup(backup, path.join(dir, 'other.db'), { migrations: [] })).rejects.toThrow('is from a newer NEURON');
  });
});

// The restore command of the real bundle, as a user would run it.
describe.skipIf(process.platform === 'win32')('commands', () => {
  const runCommand = (socket: string, ...args: string[]) =>
    new Promise<{ code: number | null; output: string }>((resolve) => {
      const child = spawn(process.execPath, [outfile, ...args], {
        env: { ...process.env, NEURON_CORE_SOCKET: socket, NEURON_CORE_DATA: coreDataDir(socket) },
      });
      let output = '';
      child.stdout.on('data', (c) => (output += c));
      child.stderr.on('data', (c) => (output += c));
      child.once('exit', (code) => resolve({ code, output }));
    });

  it('restore refuses while the core is running', async () => {
    const socket = tempSocket();
    startCore(socket);
    await waitForHealth(socket);
    const backup = await createBackup(track(openDatabase(path.join(tempDir(), 'neuron.db'))), path.join(tempDir(), 'b'));
    const { code, output } = await runCommand(socket, 'restore', backup);
    expect(code).toBe(1);
    expect(output).toContain('the core is running');
  });

  it('restore works when the core is stopped', async () => {
    const socket = tempSocket();
    const source = track(openDatabase(path.join(tempDir(), 'neuron.db')));
    note(source, 'restored by the command');
    const backup = await createBackup(source, path.join(tempDir(), 'b'));
    const { code } = await runCommand(socket, 'restore', backup);
    expect(code).toBe(0);
    expect(notes(track(openDatabase(path.join(coreDataDir(socket), 'neuron.db'))))).toEqual(['restored by the command']);
  });

  it('rolls back an interrupted file swap before starting the core', async () => {
    const socket = tempSocket();
    const live = path.join(coreDataDir(socket), 'neuron.db');
    const db = openDatabase(live);
    note(db, 'in backup');
    const backup = await createBackup(db, path.join(tempDir(), 'backups'));
    note(db, 'after backup');
    db.close();

    const hook = path.join(tempDir(), 'interrupt.cjs');
    fs.writeFileSync(hook, `
      const fs = require('node:fs');
      const rename = fs.renameSync;
      fs.renameSync = (from, to) => {
        rename(from, to);
        if (from === process.env.REVIEW_STAGE) process.exit(71);
      };
    `);
    const child = spawn(process.execPath, ['--require', hook, outfile, 'restore', backup], {
      env: {...process.env, REVIEW_STAGE: live + '.restoring', NEURON_CORE_SOCKET: socket, NEURON_CORE_DATA: coreDataDir(socket)},
      stdio: 'ignore',
    });
    expect(await new Promise(resolve => child.once('exit', resolve))).toBe(71);
    expect(fs.existsSync(live + '.restore-journal')).toBe(true);
    startCore(socket);
    await waitForHealth(socket);
    expect(fs.existsSync(live + '.restore-journal')).toBe(false);
    expect(notes(track(openDatabase(live)))).toEqual(['in backup', 'after backup']);
  });

  it('set-backup-dir stores the folder, or explains why it cannot', async () => {
    const socket = tempSocket();
    const disk = tempDir();
    const ok = await runCommand(socket, 'set-backup-dir', disk);
    expect(ok.code).toBe(0);
    expect(ok.output).toContain(`Backups will go to ${path.join(disk, BACKUP_FOLDER)}`);
    expect(getSetting(track(openDatabase(path.join(coreDataDir(socket), 'neuron.db'))), 'backup.dir')).toBe(disk);

    const bad = await runCommand(socket, 'set-backup-dir', path.join(disk, 'missing'));
    expect(bad.code).toBe(1);
    expect(bad.output).toContain('is not a folder');
  });
});
