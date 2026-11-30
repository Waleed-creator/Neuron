import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { MAX_FAILED_LOGINS, newRecoveryKey, normalizeRecoveryKey, renewSession, SESSION_DAYS, userForToken } from '../src/auth';
import { openDatabase } from '../src/db';
import { buildServer } from '../src/server';

const OWNER = { name: 'Waleed', username: 'waleed', password: 'correct horse 1!' };

function setup() {
  const db = openDatabase(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'neuron-auth-')), 'neuron.db'));
  const app = buildServer({ version: '9.9.9', db });
  const call = (method: 'GET' | 'POST', url: string, payload?: object, token?: string) =>
    app.inject({ method, url, payload, headers: token ? { authorization: `Bearer ${token}` } : {} });
  const setUp = async () => (await call('POST', '/v1/household/setup', OWNER)).json();
  return { db, call, setUp };
}

const auditActions = (db: DatabaseSync) => (db.prepare('SELECT action FROM audit_log ORDER BY id').all() as { action: string }[]).map((r) => r.action);

describe('household setup', () => {
  it('creates the owner, signs them in and gives a recovery key once', async () => {
    const { db, call } = setup();
    expect((await call('GET', '/v1/household')).json()).toEqual({ setUp: false });

    const res = await call('POST', '/v1/household/setup', { ...OWNER, username: '  Waleed ' });
    expect(res.statusCode).toBe(201);
    const { user, token, recoveryKey } = res.json();
    expect(user).toEqual({ id: 1, username: 'waleed', name: 'Waleed', role: 'owner', recoveryKeyConfirmed: false });
    expect(recoveryKey).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){5}[0-9A-HJKMNP-TV-Z]{4}$/);
    expect((await call('GET', '/v1/auth/me', undefined, token)).json()).toEqual({ user });
    expect((await call('GET', '/v1/household')).json()).toEqual({ setUp: true });

    // Neither the password, the recovery key nor the token is stored in readable form.
    const dump = JSON.stringify(db.prepare('SELECT * FROM users').all()) + JSON.stringify(db.prepare('SELECT * FROM sessions').all());
    for (const secret of [OWNER.password, recoveryKey, normalizeRecoveryKey(recoveryKey), token]) expect(dump).not.toContain(secret);
    expect(auditActions(db)).toContain('household set up');
  });

  it('happens only once', async () => {
    const { call, setUp } = setup();
    await setUp();
    const again = await call('POST', '/v1/household/setup', { ...OWNER, username: 'someone' });
    expect(again.statusCode).toBe(409);
    expect(again.json()).toMatchObject({ error: 'already_set_up' });
  });

  it('refuses weak passwords, bad usernames and missing fields with a readable message', async () => {
    const { call } = setup();
    const weak = await call('POST', '/v1/household/setup', { ...OWNER, password: 'short' });
    expect(weak.statusCode).toBe(400);
    expect(weak.json()).toEqual({ error: 'weak_password', message: 'The password must have at least 10 characters.' });

    const badName = await call('POST', '/v1/household/setup', { ...OWNER, username: 'no spaces!' });
    expect(badName.statusCode).toBe(400);
    expect(badName.json().message).toContain('A username has 3 to 32 characters');

    const missing = await call('POST', '/v1/household/setup', { name: 'x', username: 'abc' });
    expect(missing.statusCode).toBe(400);
    expect(missing.json().error).toBe('bad_request');
    expect((await call('GET', '/v1/household')).json()).toEqual({ setUp: false });
  });
});

describe('sign in', () => {
  it('works with the right password and gives a session that sign out ends', async () => {
    const { db, call, setUp } = setup();
    await setUp();
    const res = await call('POST', '/v1/auth/login', { username: 'WALEED', password: OWNER.password });
    expect(res.statusCode).toBe(200);
    const { token } = res.json();
    expect((await call('GET', '/v1/auth/me', undefined, token)).statusCode).toBe(200);

    expect((await call('POST', '/v1/auth/logout', undefined, token)).statusCode).toBe(204);
    const after = await call('GET', '/v1/auth/me', undefined, token);
    expect(after.statusCode).toBe(401);
    expect(after.json()).toEqual({ error: 'signed_out', message: 'Sign in again.' });
    expect(auditActions(db).slice(-2)).toEqual(['signed in', 'signed out']);
  });

  it('gives the same answer for a wrong password and an unknown username', async () => {
    const { call, setUp } = setup();
    await setUp();
    const wrongPassword = await call('POST', '/v1/auth/login', { username: 'waleed', password: 'not the password' });
    const unknownUser = await call('POST', '/v1/auth/login', { username: 'nobody', password: 'not the password' });
    expect(wrongPassword.statusCode).toBe(401);
    expect(unknownUser.statusCode).toBe(401);
    expect(wrongPassword.json()).toEqual(unknownUser.json());
  });

  it(`locks the account after ${MAX_FAILED_LOGINS} wrong passwords, even for the right one`, async () => {
    const { db, call, setUp } = setup();
    await setUp();
    for (let i = 0; i < MAX_FAILED_LOGINS; i++) {
      expect((await call('POST', '/v1/auth/login', { username: 'waleed', password: `wrong ${i}` })).statusCode).toBe(401);
    }
    const locked = await call('POST', '/v1/auth/login', OWNER);
    expect(locked.statusCode).toBe(429);
    expect(locked.json().error).toBe('locked');
    expect(Number(locked.headers['retry-after'])).toBeGreaterThan(0);
    expect(auditActions(db)).toContain('sign in failed');
  }, 30_000);

  it('says when NEURON is not set up yet', async () => {
    const { call } = setup();
    const res = await call('POST', '/v1/auth/login', OWNER);
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe('not_set_up');
  });

  it('refuses a missing, made-up or expired session', async () => {
    const { db, call, setUp } = setup();
    const { token } = await setUp();
    expect((await call('GET', '/v1/auth/me')).statusCode).toBe(401);
    expect((await call('GET', '/v1/auth/me', undefined, 'made-up-token')).statusCode).toBe(401);
    const later = Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000 + 1;
    expect(userForToken(db, token, later)).toBeUndefined();
  });
});

describe('recovery key', () => {
  it('sets a new password, is used up, gives a new key and ends old sessions', async () => {
    const { call, setUp } = setup();
    const { token: oldToken, recoveryKey } = await setUp();
    // Typed by hand: lower case, spaces instead of dashes.
    const typed = recoveryKey.toLowerCase().replace(/-/g, ' ');
    const res = await call('POST', '/v1/auth/recover', { username: 'waleed', recoveryKey: typed, newPassword: 'a brand new pass 2' });
    expect(res.statusCode).toBe(200);
    const { token, recoveryKey: newKey } = res.json();
    expect(newKey).not.toBe(recoveryKey);

    expect((await call('GET', '/v1/auth/me', undefined, oldToken)).statusCode).toBe(401);
    expect((await call('GET', '/v1/auth/me', undefined, token)).statusCode).toBe(200);
    expect((await call('POST', '/v1/auth/login', OWNER)).statusCode).toBe(401);
    expect((await call('POST', '/v1/auth/login', { username: 'waleed', password: 'a brand new pass 2' })).statusCode).toBe(200);

    const reused = await call('POST', '/v1/auth/recover', { username: 'waleed', recoveryKey, newPassword: 'another pass 3!' });
    expect(reused.statusCode).toBe(401);
  }, 30_000);

  it('is 24 characters without look-alike letters, and reads back however it is typed', () => {
    const key = newRecoveryKey();
    expect(key.replace(/-/g, '')).toHaveLength(24);
    expect(key).not.toMatch(/[ILOU]/);
    expect(normalizeRecoveryKey('ab1o-il0u')).toBe('AB10110U');
  });
});

describe('sessions in use', () => {
  it(`last ${SESSION_DAYS} days from their last use, not from sign in`, async () => {
    const { db, setUp } = setup();
    const { token } = await setUp();
    const day = 24 * 60 * 60 * 1000;
    const start = Date.now();
    // Used every 20 days for 100 days: still valid.
    for (let t = start + 20 * day; t <= start + 100 * day; t += 20 * day) {
      expect(userForToken(db, token, t)).toBeDefined();
      renewSession(db, token, t);
    }
    // Then not used for more than SESSION_DAYS: over.
    expect(userForToken(db, token, start + 100 * day + SESSION_DAYS * day + 1)).toBeUndefined();
  });
});

describe('recovery key confirmation', () => {
  it('is pending after setup until the owner says the key is saved', async () => {
    const { call, setUp } = setup();
    const { token } = await setUp();
    expect((await call('GET', '/v1/auth/me', undefined, token)).json().user.recoveryKeyConfirmed).toBe(false);
    expect((await call('POST', '/v1/auth/recovery-key/confirm', undefined, token)).statusCode).toBe(204);
    expect((await call('GET', '/v1/auth/me', undefined, token)).json().user.recoveryKeyConfirmed).toBe(true);
    // Signing in again keeps it.
    expect((await call('POST', '/v1/auth/login', OWNER)).json().user.recoveryKeyConfirmed).toBe(true);
  });

  it('needs a signed-in user', async () => {
    const { call } = setup();
    expect((await call('POST', '/v1/auth/recovery-key/confirm')).statusCode).toBe(401);
    expect((await call('POST', '/v1/auth/recovery-key', { password: OWNER.password })).statusCode).toBe(401);
  });
});

describe('a new recovery key', () => {
  it('needs the password, replaces the old key and waits to be confirmed', async () => {
    const { db, call, setUp } = setup();
    const { token, recoveryKey: oldKey } = await setUp();
    await call('POST', '/v1/auth/recovery-key/confirm', undefined, token);

    const wrong = await call('POST', '/v1/auth/recovery-key', { password: 'not the password' }, token);
    expect(wrong.statusCode).toBe(401);
    expect(wrong.json()).toEqual({ error: 'invalid', message: 'Wrong password.' });

    const res = await call('POST', '/v1/auth/recovery-key', { password: OWNER.password }, token);
    expect(res.statusCode).toBe(200);
    const { recoveryKey } = res.json();
    expect(recoveryKey).not.toBe(oldKey);
    expect((await call('GET', '/v1/auth/me', undefined, token)).json().user.recoveryKeyConfirmed).toBe(false);
    expect(auditActions(db)).toContain('new recovery key made');

    const withOld = await call('POST', '/v1/auth/recover', { username: 'waleed', recoveryKey: oldKey, newPassword: 'another pass 3!' });
    expect(withOld.statusCode).toBe(401);
    const withNew = await call('POST', '/v1/auth/recover', { username: 'waleed', recoveryKey, newPassword: 'another pass 3!' });
    expect(withNew.statusCode).toBe(200);
  }, 30_000);
});
