import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { outfile } from '../build.mjs';
import { backupDue, BACKUP_INTERVAL_MS, createBackup, KEEP_BACKUPS, listBackups, restoreBackup } from '../src/backup';
import { openDatabase } from '../src/db';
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
  });

  it(`keep only the newest ${KEEP_BACKUPS}`, async () => {
    const dir = tempDir();
    const db = track(openDatabase(path.join(dir, 'neuron.db')));
    const backups = path.join(dir, 'backups');
    for (let day = 1; day <= KEEP_BACKUPS + 2; day++) await createBackup(db, backups, new Date(Date.UTC(2026, 10, day, 3)));
    const kept = listBackups(backups);
    expect(kept).toHaveLength(KEEP_BACKUPS);
    expect(kept[0]).toBe('neuron-2026-11-09T03-00-00Z.db');
    expect(kept.at(-1)).toBe('neuron-2026-11-03T03-00-00Z.db');
  });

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

describe('restore', () => {
  it('brings the database back to the backup and keeps the replaced one', async () => {
    const dir = tempDir();
    const file = path.join(dir, 'neuron.db');
    const db = openDatabase(file);
    note(db, 'in backup');
    const backup = await createBackup(db, path.join(dir, 'backups'));
    note(db, 'after backup');
    db.close();

    restoreBackup(backup, file);
    expect(notes(track(openDatabase(file)))).toEqual(['in backup']);
    expect(notes(track(openDatabase(`${file}.before-restore`)))).toEqual(['in backup', 'after backup']);
  });

  it('refuses a file that is not a backup and leaves the database alone', () => {
    const dir = tempDir();
    const file = path.join(dir, 'neuron.db');
    const db = openDatabase(file);
    note(db, 'still here');
    db.close();
    const junk = path.join(dir, 'junk.db');
    fs.writeFileSync(junk, 'this is not a database');

    expect(() => restoreBackup(junk, file)).toThrow('is not a usable backup');
    expect(notes(track(openDatabase(file)))).toEqual(['still here']);
  });

  it('refuses a backup from a newer NEURON', async () => {
    const dir = tempDir();
    const backup = await createBackup(track(openDatabase(path.join(dir, 'neuron.db'))), path.join(dir, 'backups'));
    expect(() => restoreBackup(backup, path.join(dir, 'other.db'), [])).toThrow('is from a newer NEURON');
  });
});

// The restore command of the real bundle, as a user would run it.
describe.skipIf(process.platform === 'win32')('restore command', () => {
  const runRestore = (socket: string, backup: string) =>
    new Promise<{ code: number | null; output: string }>((resolve) => {
      const child = spawn(process.execPath, [outfile, 'restore', backup], {
        env: { ...process.env, NEURON_CORE_SOCKET: socket, NEURON_CORE_DATA: coreDataDir(socket) },
      });
      let output = '';
      child.stdout.on('data', (c) => (output += c));
      child.stderr.on('data', (c) => (output += c));
      child.once('exit', (code) => resolve({ code, output }));
    });

  it('refuses while the core is running', async () => {
    const socket = tempSocket();
    startCore(socket);
    await waitForHealth(socket);
    const backup = await createBackup(track(openDatabase(path.join(tempDir(), 'neuron.db'))), path.join(tempDir(), 'b'));
    const { code, output } = await runRestore(socket, backup);
    expect(code).toBe(1);
    expect(output).toContain('the core is running');
  });

  it('restores when the core is stopped', async () => {
    const socket = tempSocket();
    const source = track(openDatabase(path.join(tempDir(), 'neuron.db')));
    note(source, 'restored by the command');
    const backup = await createBackup(source, path.join(tempDir(), 'b'));
    const { code } = await runRestore(socket, backup);
    expect(code).toBe(0);
    expect(notes(track(openDatabase(path.join(coreDataDir(socket), 'neuron.db'))))).toEqual(['restored by the command']);
  });
});
