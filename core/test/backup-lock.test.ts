import { spawn } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { outfile } from '../build.mjs';
import { newRecoveryKey } from '../src/auth';
import { createBackup, listBackups, restoreBackup } from '../src/backup';
import { backupLock, openBackup, prepareBackupLock, useNewBackupLock } from '../src/backup-key';
import { openDatabase } from '../src/db';
import { buildServer } from '../src/server';
import { coreDataDir, tempSocket } from './helpers';

// Backups locked with the owner's recovery key (decision 6 Dec 2026): nothing on this
// computer can open them, and a backup plus the recovery key restores NEURON anywhere,
// the Hub's key with it, so paired phones keep working.

const open: DatabaseSync[] = [];
const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'neuron-lock-'));
const track = (db: DatabaseSync) => (open.push(db), db);
const note = (db: DatabaseSync, action: string) => db.prepare("INSERT INTO audit_log (actor, action) VALUES ('test', ?)").run(action);
const notes = (db: DatabaseSync) =>
  (db.prepare("SELECT action FROM audit_log WHERE actor = 'test' ORDER BY id").all() as { action: string }[]).map((r) => r.action);

afterEach(() => {
  for (const db of open.splice(0)) if (db.isOpen) db.close();
});

// Each lock and each opening stretches the recovery key with Argon2: about half a second,
// and several times that on a busy CI machine.
const ARGON2_TESTS = { timeout: 30_000 };

// What saving a new recovery key does: its lock is made, then used once the key is saved.
async function lock(db: DatabaseSync): Promise<string> {
  const key = newRecoveryKey();
  await prepareBackupLock(db, key);
  useNewBackupLock(db);
  return key;
}

// A NEURON data folder: the database, and the Hub's key in tls/.
const firstHubKey = generateKeyPairSync('ec', {namedCurve: 'prime256v1'}).privateKey.export({type: 'pkcs8', format: 'pem'}).toString();
function hub(hubKey = firstHubKey) {
  const dir = tempDir();
  const db = track(openDatabase(path.join(dir, 'neuron.db')));
  const tls = path.join(dir, 'tls');
  fs.mkdirSync(tls);
  fs.writeFileSync(path.join(tls, 'hub-key.pem'), hubKey);
  return { dir, db, tls, backups: path.join(dir, 'backups') };
}

// The database inside an opened backup, as notes.
function notesIn(database: Buffer): string[] {
  const file = path.join(tempDir(), 'opened.db');
  fs.writeFileSync(file, database);
  return notes(track(openDatabase(file)));
}

describe('locked backups', ARGON2_TESTS, () => {
  it('show nothing without the recovery key, and leave no plain copy beside them', async () => {
    const { db, tls, backups } = hub();
    await lock(db);
    note(db, 'a private note');
    const file = await createBackup(db, backups, new Date(), tls);

    expect(path.basename(file)).toMatch(/^neuron-.*Z\.db\.enc$/);
    const bytes = fs.readFileSync(file);
    for (const plain of ['a private note', 'SQLite format 3', firstHubKey]) expect(bytes.includes(plain)).toBe(false);
    expect(fs.readdirSync(backups)).toEqual([path.basename(file)]);
    if (process.platform !== 'win32') expect(fs.statSync(file).mode & 0o777).toBe(0o600);
  });

  it('open with the recovery key, however it is typed, and hold the database and the Hub key', async () => {
    const { db, tls, backups } = hub();
    const key = await lock(db);
    note(db, 'in the backup');
    const file = await createBackup(db, backups, new Date(), tls);

    const opened = await openBackup(fs.readFileSync(file), key.toLowerCase().replace(/-/g, ' '));
    expect(notesIn(opened.database)).toEqual(['in the backup']);
    expect(opened.hubKey?.toString()).toBe(firstHubKey);
  });

  it('do not open with another key', async () => {
    const { db, tls, backups } = hub();
    await lock(db);
    const file = await createBackup(db, backups, new Date(), tls);
    await expect(openBackup(fs.readFileSync(file), newRecoveryKey())).rejects.toThrow('wrong recovery key');
  });

  it('stay plain, as before, until a recovery key is saved', async () => {
    const { db, tls, backups } = hub();
    expect(path.basename(await createBackup(db, backups, new Date(Date.UTC(2026, 11, 1)), tls))).toMatch(/Z\.db$/);
    // A new key that was never marked saved does not lock them either.
    await prepareBackupLock(db, newRecoveryKey());
    expect(backupLock(db)).toBeUndefined();
    expect(path.basename(await createBackup(db, backups, new Date(Date.UTC(2026, 11, 2)), tls))).toMatch(/Z\.db$/);
  });

  it('use a new key once it is saved, while older backups still open with the old one', async () => {
    const { db, tls, backups } = hub();
    const first = await lock(db);
    const older = await createBackup(db, backups, new Date(Date.UTC(2026, 11, 1)), tls);
    const second = await lock(db);
    const newer = await createBackup(db, backups, new Date(Date.UTC(2026, 11, 2)), tls);

    await expect(openBackup(fs.readFileSync(older), first)).resolves.toBeDefined();
    await expect(openBackup(fs.readFileSync(newer), second)).resolves.toBeDefined();
    await expect(openBackup(fs.readFileSync(newer), first)).rejects.toThrow('wrong recovery key');
  });

  it('are listed and counted with the plain ones, newest first', () => {
    const dir = tempDir();
    for (const name of ['neuron-2026-12-01T03-00-00Z.db', 'neuron-2026-12-02T03-00-00Z.db.enc', 'neuron-2026-12-03T03-00-00Z.db.enc.partial', 'notes.txt'])
      fs.writeFileSync(path.join(dir, name), '');
    expect(listBackups(dir)).toEqual(['neuron-2026-12-02T03-00-00Z.db.enc', 'neuron-2026-12-01T03-00-00Z.db']);
  });
});

describe('restoring a locked backup', ARGON2_TESTS, () => {
  it('needs the recovery key, and brings back the database and the Hub key', async () => {
    const { dir, db, tls, backups } = hub();
    const key = await lock(db);
    note(db, 'in the backup');
    const file = await createBackup(db, backups, new Date(), tls);
    note(db, 'after the backup');
    db.close();
    fs.writeFileSync(path.join(tls, 'hub-key.pem'), 'HUB KEY TWO');

    const dbFile = path.join(dir, 'neuron.db');
    await restoreBackup(file, dbFile, { recoveryKey: key, tlsDir: tls });
    expect(notes(track(openDatabase(dbFile)))).toEqual(['in the backup']);
    expect(fs.readFileSync(path.join(tls, 'hub-key.pem'), 'utf8')).toBe(firstHubKey);
    // Both replaced files are kept, so the restore can be undone.
    expect(notes(track(openDatabase(`${dbFile}.before-restore`)))).toEqual(['in the backup', 'after the backup']);
    expect(fs.readFileSync(path.join(tls, 'hub-key.pem.before-restore'), 'utf8')).toBe('HUB KEY TWO');
  });

  it('keeps both live files when the key destination or a later rename fails', async () => {
    const {dir, db, tls, backups} = hub();
    const recoveryKey = await lock(db);
    const file = await createBackup(db, backups, new Date(), tls);
    note(db, 'still live');
    db.close();
    const live = path.join(dir, 'neuron.db');
    const keyFile = path.join(tls, 'hub-key.pem');
    fs.writeFileSync(keyFile, 'current');
    for (const tlsDir of [live, tls]) {
      if (tlsDir === tls) fs.mkdirSync(keyFile + '.before-restore');
      await expect(restoreBackup(file, live, {recoveryKey, tlsDir})).rejects.toThrow();
      const check = openDatabase(live);
      expect(notes(check)).toEqual(['still live']);
      check.close();
      expect(fs.readFileSync(keyFile, 'utf8')).toBe('current');
      expect(fs.existsSync(live + '.before-restore')).toBe(false);
    }
  });

  it('without the key, or with a wrong one, leaves the database and the Hub key alone', async () => {
    const { dir, db, tls, backups } = hub();
    await lock(db);
    note(db, 'still here');
    const file = await createBackup(db, backups, new Date(), tls);
    db.close();
    const dbFile = path.join(dir, 'neuron.db');

    await expect(restoreBackup(file, dbFile, { tlsDir: tls })).rejects.toThrow('locked with the recovery key');
    await expect(restoreBackup(file, dbFile, { recoveryKey: newRecoveryKey(), tlsDir: tls })).rejects.toThrow('wrong recovery key');
    expect(notes(track(openDatabase(dbFile)))).toEqual(['still here']);
    expect(fs.existsSync(`${dbFile}.before-restore`)).toBe(false);
    expect(fs.readFileSync(path.join(tls, 'hub-key.pem'), 'utf8')).toBe(firstHubKey);
  });
});

describe('the backup lock and the recovery key', ARGON2_TESTS, () => {
  const OWNER = { name: 'Waleed', username: 'waleed', password: 'correct horse 1!' };
  function server() {
    const db = track(openDatabase(path.join(tempDir(), 'neuron.db')));
    const app = buildServer({ version: '9.9.9', db });
    const call = (url: string, payload?: object, token?: string) =>
      app.inject({ method: 'POST', url, payload, headers: token ? { authorization: `Bearer ${token}` } : {} });
    return { db, call };
  }

  it('is made with the owner\'s recovery key and used once the key is saved', async () => {
    const { db, call } = server();
    const { token, recoveryKey } = (await call('/v1/household/setup', OWNER)).json();
    expect(backupLock(db)).toBeUndefined();
    await call('/v1/auth/recovery-key/confirm', undefined, token);
    const first = backupLock(db);
    expect(first).toBeDefined();

    // A new key: the old lock stays until the new key is saved.
    const { recoveryKey: newKey } = (await call('/v1/auth/recovery-key', { password: OWNER.password }, token)).json();
    expect(backupLock(db)).toEqual(first);
    await call('/v1/auth/recovery-key/confirm', undefined, token);
    expect(backupLock(db)).not.toEqual(first);

    const file = await createBackup(db, path.join(tempDir(), 'backups'));
    await expect(openBackup(fs.readFileSync(file), newKey)).resolves.toBeDefined();
    await expect(openBackup(fs.readFileSync(file), recoveryKey)).rejects.toThrow('wrong recovery key');
  });
});

// The restore command of the real bundle, as a user would run it: it asks for the key.
describe.skipIf(process.platform === 'win32')('the restore command', ARGON2_TESTS, () => {
  const restore = (socket: string, file: string, typed: string) =>
    new Promise<{ code: number | null; output: string }>((resolve) => {
      const child = spawn(process.execPath, [outfile, 'restore', file], {
        env: { ...process.env, NEURON_CORE_SOCKET: socket, NEURON_CORE_DATA: coreDataDir(socket) },
      });
      let output = '';
      child.stdout.on('data', (c) => (output += c));
      child.stderr.on('data', (c) => (output += c));
      child.once('exit', (code) => resolve({ code, output }));
      child.stdin.end(`${typed}\n`);
    });

  it('asks for the recovery key of a locked backup and restores the Hub key too', async () => {
    const { db, tls, backups } = hub();
    const key = await lock(db);
    note(db, 'restored by the command');
    const file = await createBackup(db, backups, new Date(), tls);
    const socket = tempSocket();

    const wrong = await restore(socket, file, newRecoveryKey());
    expect(wrong.code).toBe(1);
    expect(wrong.output).toContain('wrong recovery key');

    const { code, output } = await restore(socket, file, key);
    expect(output).toContain('Recovery key');
    expect(code).toBe(0);
    expect(notes(track(openDatabase(path.join(coreDataDir(socket), 'neuron.db'))))).toEqual(['restored by the command']);
    expect(fs.readFileSync(path.join(coreDataDir(socket), 'tls', 'hub-key.pem'), 'utf8')).toBe(firstHubKey);
  });
});
