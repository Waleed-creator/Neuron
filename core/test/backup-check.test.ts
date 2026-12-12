import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { createSession, newRecoveryKey } from '../src/auth';
import { backUpIfDue, BackupError, checkCopy, createBackup, listBackups, testBackup } from '../src/backup';
import { prepareBackupLock, useNewBackupLock } from '../src/backup-key';
import { openDatabase, schemaVersion } from '../src/db';
import { buildServer } from '../src/server';
import { getSetting, setSetting } from '../src/settings';

// Backups that can be trusted: each one is checked before it counts, and once a month the
// owner opens the newest one with the recovery key, the way a restore would, without
// touching NEURON's own data.

const open: DatabaseSync[] = [];
const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'neuron-check-'));
const track = (db: DatabaseSync) => (open.push(db), db);
const actions = (db: DatabaseSync) => (db.prepare('SELECT action FROM audit_log ORDER BY id').all() as { action: string }[]).map((r) => r.action);
const quiet = { info: () => {}, warn: () => {}, error: () => {} };

afterEach(() => {
  for (const db of open.splice(0)) if (db.isOpen) db.close();
});

// Each lock and each opening stretches the recovery key with Argon2.
const ARGON2_TESTS = { timeout: 30_000 };

async function lock(db: DatabaseSync): Promise<string> {
  const key = newRecoveryKey();
  await prepareBackupLock(db, key);
  useNewBackupLock(db);
  return key;
}

// A NEURON data folder with an owner and one paired phone, and the Hub's key in tls/.
function hub() {
  const dir = tempDir();
  const db = track(openDatabase(path.join(dir, 'neuron.db')));
  const { lastInsertRowid } = db.prepare("INSERT INTO users (username, name, role, password_hash) VALUES ('waleed', 'Waleed', 'owner', 'x')").run();
  db.prepare(
    "INSERT INTO devices (id, user_id, name, platform, public_key, status, created_at, approved_by) VALUES ('p1', ?, 'Pixel 7', 'android', x'00', 'active', 0, 'desktop')",
  ).run(lastInsertRowid);
  const tls = path.join(dir, 'tls');
  fs.mkdirSync(tls);
  fs.writeFileSync(path.join(tls, 'hub-key.pem'), 'HUB KEY');
  return { dir, db, tls, backups: path.join(dir, 'backups') };
}

const sha = (file: string) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

describe('every backup is checked before it counts', () => {
  it('ignores impossible dates in System and still makes the scheduled backup', async () => {
    const { db, backups } = hub();
    fs.mkdirSync(backups);
    const invalid = [
      'neuron-2025-13-01T00-00-00Z.db', 'neuron-2025-02-29T01-30-00Z.db.enc',
      'neuron-2025-06-01T24-00-00Z.db', 'neuron-2025-04-31T10-00-00Z.db',
    ];
    for (const name of invalid) fs.writeFileSync(path.join(backups, name), 'keep');
    const app = buildServer({ version: 'test', db, backupDir: backups });
    const headers = { authorization: `Bearer ${createSession(db, 1)}` };
    const system = () => app.inject({ method: 'GET', url: '/v1/system', headers });
    try {
      expect((await system()).json().backups).toMatchObject({ count: 0, latestAt: null });
      await backUpIfDue(db, backups, quiet);
      expect((await system()).json().backups).toMatchObject({ count: 1, latestAt: expect.any(String), lastFailure: null });
      expect(listBackups(backups)).toHaveLength(1);
      for (const name of invalid) expect(fs.readFileSync(path.join(backups, name), 'utf8')).toBe('keep');
      const leap = 'neuron-2024-02-29T23-59-59Z.db.enc';
      fs.writeFileSync(path.join(backups, leap), '');
      expect(listBackups(backups)).toContain(leap);
    } finally { await app.close(); }
  });

  it('refuses a copy SQLite cannot read back whole, or with another schema', () => {
    const dir = tempDir();
    const file = path.join(dir, 'copy.db');
    const db = openDatabase(file);
    db.exec('CREATE TABLE filler (x TEXT); CREATE INDEX filler_x ON filler (x)');
    const insert = db.prepare('INSERT INTO filler (x) VALUES (?)');
    // One transaction: with synchronous = FULL each commit is an fsync, slow on Windows.
    db.exec('BEGIN');
    for (let i = 0; i < 2000; i++) insert.run(`row ${i} ${'.'.repeat(50)}`);
    db.exec('COMMIT');
    const schema = schemaVersion(db);
    db.exec('PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode = DELETE');
    db.close();

    expect(() => checkCopy(file, schema)).not.toThrow();
    expect(() => checkCopy(file, schema + 1)).toThrow(/schema/);

    // Garbage over the middle of the file, where the table's and index's pages are.
    const bytes = fs.readFileSync(file);
    bytes.fill(0x5a, Math.floor(bytes.length / 2), Math.floor(bytes.length / 2) + 8192);
    fs.writeFileSync(file, bytes);
    expect(() => checkCopy(file, schema)).toThrow();
  });

  it('keeps a failed backup in view until one works, with one entry in the activity log', async () => {
    const { dir, db, tls } = hub();
    // Directory enumeration fails before copying can begin.
    const blocker = path.join(dir, 'blocker');
    fs.writeFileSync(blocker, '');
    const blocked = blocker;
    const app = buildServer({ version: '9.9.9', db, backupDir: blocked, tlsDir: tls });
    const token = createSession(db, 1);
    const system = async () => (await app.inject({ method: 'GET', url: '/v1/system', headers: { authorization: `Bearer ${token}` } })).json();

    expect((await system()).backups).toMatchObject({ listingUnavailable: true, lastFailure: null });
    await backUpIfDue(db, blocked, quiet, tls);
    await backUpIfDue(db, blocked, quiet, tls); // an hour later: still failing
    const failure = (await system()).backups.lastFailure;
    expect(failure).toEqual({ at: expect.any(String), message: expect.stringContaining(blocked) });
    expect(actions(db).filter((a) => a === 'backup failed')).toHaveLength(1);

    fs.rmSync(blocker);
    await backUpIfDue(db, blocked, quiet, tls);
    expect(listBackups(blocked)).toHaveLength(1);
    expect((await system()).backups.lastFailure).toBeNull();
  });
});

describe('a restore test', ARGON2_TESTS, () => {
  it('replaces an earlier pass when the newest file becomes unreadable', async () => {
    const {db, backups} = hub();
    const newest = await createBackup(db, backups);
    const options = {actor: 'owner'};
    expect((await testBackup(db, backups, '', options)).ok).toBe(true);
    fs.unlinkSync(newest);
    fs.mkdirSync(newest); // reading the entry as a file fails on Linux and Windows
    const failed = await testBackup(db, backups, '', options);
    expect(failed).toMatchObject({ok: false, file: path.basename(newest), problem: expect.any(String)});
    expect(JSON.parse(getSetting(db, 'backup.test')!)).toEqual(failed);
    expect(actions(db).at(-1)).toBe('backup test failed');
  });

  it("opens the newest backup with the recovery key and checks it, leaving NEURON's data alone", async () => {
    const { dir, db, tls, backups } = hub();
    const key = await lock(db);
    await createBackup(db, backups, new Date('2026-12-01T00:00:00Z'), tls);
    const newest = await createBackup(db, backups, new Date('2026-12-02T00:00:00Z'), tls);
    const before = fs.readdirSync(dir).sort();
    const hubKey = sha(path.join(tls, 'hub-key.pem'));
    const leftovers = () => fs.readdirSync(os.tmpdir()).filter((name) => name.startsWith('neuron-restore-test-'));
    const tempBefore = leftovers();

    const test = await testBackup(db, backups, key, { tlsDir: tls, actor: 'waleed' });
    expect(test).toEqual({
      at: expect.any(String),
      file: path.basename(newest),
      ok: true,
      locked: true,
      seconds: expect.any(Number),
      users: 1,
      phones: 1,
      hubKey: true,
      problem: null,
    });
    expect(test.seconds).toBeGreaterThan(0);

    // Nothing restored: the same files, the same Hub key, no temporary copy left behind.
    expect(fs.readdirSync(dir).sort()).toEqual(before);
    expect(sha(path.join(tls, 'hub-key.pem'))).toBe(hubKey);
    expect(fs.readdirSync(tls)).toEqual(['hub-key.pem']);
    expect(leftovers()).toEqual(tempBefore);

    expect(JSON.parse(getSetting(db, 'backup.test')!)).toEqual(test);
    expect(actions(db)).toContain('backup test passed');
  });

  it('refuses a wrong recovery key without recording a test: it says nothing about the backup', async () => {
    const { db, tls, backups } = hub();
    await lock(db);
    await createBackup(db, backups, new Date(), tls);

    await expect(testBackup(db, backups, newRecoveryKey(), { tlsDir: tls, actor: 'waleed' })).rejects.toMatchObject({ code: 'wrong_key' });
    expect(getSetting(db, 'backup.test')).toBeUndefined();
    expect(actions(db)).not.toContain('backup test failed');
  });

  it('fails a damaged backup, and keeps the failure', async () => {
    const { db, tls, backups } = hub();
    const key = await lock(db);
    const file = await createBackup(db, backups, new Date(), tls);
    const bytes = fs.readFileSync(file);
    bytes[Math.floor(bytes.length / 2)] ^= 0xff;
    fs.writeFileSync(file, bytes);

    const test = await testBackup(db, backups, key, { tlsDir: tls, actor: 'waleed' });
    expect(test).toMatchObject({ ok: false, locked: true, problem: expect.stringContaining('damaged') });
    expect(JSON.parse(getSetting(db, 'backup.test')!)).toEqual(test);
    expect(actions(db)).toContain('backup test failed');
  });

  it('tests a backup made before the lock without the key', async () => {
    const { db, tls, backups } = hub();
    await createBackup(db, backups, new Date(), tls);

    const test = await testBackup(db, backups, 'not needed', { tlsDir: tls, actor: 'waleed' });
    expect(test).toMatchObject({ ok: true, locked: false, users: 1, phones: 1, hubKey: false, problem: null });
  });

  it('says when there is no backup yet', async () => {
    const { db, tls, backups } = hub();
    const failure = testBackup(db, backups, 'any', { tlsDir: tls, actor: 'waleed' });
    await expect(failure).rejects.toBeInstanceOf(BackupError);
    await expect(failure).rejects.toMatchObject({ code: 'no_backup' });
  });
});

describe('the restore test from the desktop', ARGON2_TESTS, () => {
  const OWNER = { name: 'Waleed', username: 'waleed', password: 'correct horse 1!' };

  async function setup() {
    const dir = tempDir();
    const db = track(openDatabase(path.join(dir, 'neuron.db')));
    const tls = path.join(dir, 'tls');
    fs.mkdirSync(tls);
    fs.writeFileSync(path.join(tls, 'hub-key.pem'), 'HUB KEY');
    const backups = path.join(dir, 'backups');
    const app = buildServer({ version: '9.9.9', db, backupDir: backups, tlsDir: tls });
    const call = (method: 'GET' | 'POST', url: string, token: string, payload?: object) =>
      app.inject({ method, url, payload, headers: { authorization: `Bearer ${token}` } });
    const { token, recoveryKey } = (await app.inject({ method: 'POST', url: '/v1/household/setup', payload: OWNER })).json();
    await call('POST', '/v1/auth/recovery-key/confirm', token); // the key is saved: backups are locked from now on
    return { db, tls, backups, call, token, recoveryKey };
  }

  it('is for the owner, whose recovery key locks the backups, and System says when one is due', async () => {
    const { db, tls, backups, call, token, recoveryKey } = await setup();
    const due = async () => (await call('GET', '/v1/system', token)).json().backups;

    expect(await due()).toMatchObject({ lastTest: null, testDue: false }); // nothing to test yet
    expect((await call('POST', '/v1/backups/test', token, { recoveryKey })).json().error).toBe('no_backup');

    await createBackup(db, backups, new Date(), tls);
    expect(await due()).toMatchObject({ lastTest: null, testDue: true });

    const wrong = await call('POST', '/v1/backups/test', token, { recoveryKey: newRecoveryKey() });
    expect(wrong.statusCode).toBe(400);
    expect(wrong.json().error).toBe('wrong_key');

    const res = await call('POST', '/v1/backups/test', token, { recoveryKey });
    expect(res.statusCode).toBe(200);
    expect(res.json().test).toMatchObject({ ok: true, locked: true, users: 1, phones: 0, hubKey: true, problem: null });
    expect(await due()).toMatchObject({ lastTest: res.json().test, testDue: false });

    // A month later it is due again.
    const old = { ...res.json().test, at: new Date(Date.now() - 31 * 24 * 60 * 60 * 1000).toISOString() };
    setSetting(db, 'backup.test', JSON.stringify(old));
    expect(await due()).toMatchObject({ testDue: true });

    const { lastInsertRowid } = db.prepare("INSERT INTO users (username, name, role, password_hash) VALUES ('sara', 'Sara', 'member', 'x')").run();
    const member = createSession(db, Number(lastInsertRowid));
    const refused = await call('POST', '/v1/backups/test', member, { recoveryKey });
    expect(refused.statusCode).toBe(403);
    expect(refused.json().error).toBe('forbidden');
  });
});
