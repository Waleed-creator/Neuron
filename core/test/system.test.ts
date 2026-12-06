import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { createSession } from '../src/auth';
import { BACKUP_DIR_SETTING, createBackup } from '../src/backup';
import { openDatabase } from '../src/db';
import { migrations } from '../src/migrations';
import { ACTIVITY_LIMIT, buildServer } from '../src/server';
import { setSetting } from '../src/settings';

// The routes behind the home's panels: sessions (Security), system status and activity.

const OWNER = { name: 'Waleed', username: 'waleed', password: 'correct horse 1!' };

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'neuron-system-'));
  const db = openDatabase(path.join(dir, 'neuron.db'));
  const backupDir = path.join(dir, 'backups');
  const app = buildServer({ version: '9.9.9', db, backupDir });
  const call = (method: 'GET' | 'POST', url: string, token?: string) =>
    app.inject({ method, url, headers: token ? { authorization: `Bearer ${token}` } : {} });
  const setUp = async (): Promise<string> => (await app.inject({ method: 'POST', url: '/v1/household/setup', payload: OWNER })).json().token;
  const login = async (): Promise<string> =>
    (await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { username: OWNER.username, password: OWNER.password } })).json().token;
  return { db, backupDir, call, setUp, login };
}

// A family member added straight into the database (the API to invite one comes later).
function addMember(db: DatabaseSync): string {
  const { lastInsertRowid } = db
    .prepare("INSERT INTO users (username, name, role, password_hash) VALUES ('sara', 'Sara', 'member', 'x')")
    .run();
  return createSession(db, Number(lastInsertRowid));
}

describe('sessions', () => {
  it("lists only the user's own sessions, newest first, and marks this one", async () => {
    const { db, call, setUp, login } = setup();
    const first = await setUp();
    const second = await login();
    addMember(db);

    const res = await call('GET', '/v1/auth/sessions', second);
    expect(res.statusCode).toBe(200);
    const { sessions } = res.json();
    expect(sessions).toHaveLength(2);
    expect(sessions.map((s: { current: boolean }) => s.current)).toEqual([true, false]);
    for (const session of sessions) {
      expect(session.lastUsedAt).toBe(session.startedAt); // not renewed yet
      expect(JSON.stringify(session)).not.toContain(first);
      expect(JSON.stringify(session)).not.toContain(second);
    }
  });

  it('signs out everywhere else, keeps this session and other users signed in', async () => {
    const { db, call, setUp, login } = setup();
    const first = await setUp();
    const second = await login();
    const third = await login();
    const member = addMember(db);

    const res = await call('POST', '/v1/auth/sessions/end-others', third);
    expect(res.json()).toEqual({ ended: 2 });
    for (const token of [first, second]) expect((await call('GET', '/v1/auth/me', token)).statusCode).toBe(401);
    expect((await call('GET', '/v1/auth/me', third)).statusCode).toBe(200);
    expect((await call('GET', '/v1/auth/me', member)).statusCode).toBe(200);
    expect((await call('GET', '/v1/auth/sessions', third)).json().sessions).toHaveLength(1);
    const actions = db.prepare('SELECT action, detail FROM audit_log').all();
    expect(actions).toContainEqual({ action: 'signed out other sessions', detail: '2' });
  });

  it('need a signed-in user', async () => {
    const { call } = setup();
    expect((await call('GET', '/v1/auth/sessions')).statusCode).toBe(401);
    expect((await call('POST', '/v1/auth/sessions/end-others')).statusCode).toBe(401);
  });
});

describe('system status', () => {
  it('gives the core version, schema, uptime and the backups', async () => {
    const { db, backupDir, call, setUp } = setup();
    const token = await setUp();
    expect((await call('GET', '/v1/system')).statusCode).toBe(401);

    const before = (await call('GET', '/v1/system', token)).json();
    expect(before).toEqual({
      version: '9.9.9',
      schemaVersion: migrations.length,
      uptimeSeconds: expect.any(Number), // setup's password hashing takes a moment
      backups: {
        folder: backupDir,
        chosenFolderMissing: null,
        count: 0,
        latestAt: null,
        locked: false,
        lastFailure: null,
        lastTest: null,
        testDue: false,
      },
    });

    await createBackup(db, backupDir, new Date('2026-11-29T10:00:00Z'));
    await createBackup(db, backupDir, new Date('2026-11-30T10:00:00Z'));
    expect((await call('GET', '/v1/system', token)).json().backups).toMatchObject({ count: 2, latestAt: '2026-11-30T10:00:00.000Z' });

    // Locked once the recovery key from setup is saved.
    await call('POST', '/v1/auth/recovery-key/confirm', token);
    expect((await call('GET', '/v1/system', token)).json().backups.locked).toBe(true);
  });

  it('says when the chosen backup folder is missing and backups stay on this computer', async () => {
    const { db, backupDir, call, setUp } = setup();
    const token = await setUp();
    const unplugged = path.join(os.tmpdir(), 'neuron-no-such-disk', 'x');
    setSetting(db, BACKUP_DIR_SETTING, unplugged);
    expect((await call('GET', '/v1/system', token)).json().backups).toMatchObject({ folder: backupDir, chosenFolderMissing: unplugged });
  });
});

describe('activity', () => {
  it(`shows the owner the newest ${ACTIVITY_LIMIT} audit log entries, newest first`, async () => {
    const { db, call, setUp } = setup();
    const token = await setUp();
    const insert = db.prepare("INSERT INTO audit_log (actor, action) VALUES ('core', ?)");
    for (let i = 0; i < ACTIVITY_LIMIT + 10; i++) insert.run(`event ${i}`);

    const { entries } = (await call('GET', '/v1/activity', token)).json();
    expect(entries).toHaveLength(ACTIVITY_LIMIT);
    expect(entries[0]).toMatchObject({ actor: 'core', action: `event ${ACTIVITY_LIMIT + 9}`, detail: null });
    expect(entries[0].at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(entries[0].id).toBeGreaterThan(entries[1].id);
  });

  it('is only for the owner and admins', async () => {
    const { db, call, setUp } = setup();
    await setUp();
    const res = await call('GET', '/v1/activity', addMember(db));
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ error: 'forbidden', message: "Only the owner or an admin can see NEURON's activity." });
    expect((await call('GET', '/v1/activity')).statusCode).toBe(401);
  });
});
