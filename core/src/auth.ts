import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { argon2id, argon2Verify } from 'hash-wasm';

// Argon2id with 64 MiB and 3 passes: about half a second per check on the Hub, which is
// fine for a login and very slow for someone guessing passwords from a stolen database.
export const ARGON2 = { parallelism: 1, iterations: 3, memorySize: 64 * 1024, hashLength: 32 } as const;

// A session ends after this many days without use; each use moves the end forward.
export const SESSION_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
export const MAX_FAILED_LOGINS = 5;
const LOCK_FIRST_MS = 30 * 1000;
const LOCK_MAX_MS = 15 * 60 * 1000;

export const USERNAME = /^[a-z0-9][a-z0-9._-]{2,31}$/;
export const PASSWORD_MIN = 10;

export type Role = 'owner' | 'admin' | 'member' | 'child';
export interface User {
  id: number;
  username: string;
  name: string;
  role: Role;
  // False until the user says the newest recovery key is saved: NEURON then asks for a new one.
  recoveryKeyConfirmed: boolean;
}

export class AuthError extends Error {
  constructor(
    readonly code: 'invalid' | 'locked' | 'not_set_up' | 'already_set_up' | 'weak_password',
    message: string,
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
  }
}

export const hashSecret = (secret: string) =>
  argon2id({ password: secret, salt: crypto.randomBytes(16), ...ARGON2, outputType: 'encoded' });
export const verifySecret = (secret: string, hash: string) => argon2Verify({ password: secret, hash });

// Checked against when a username does not exist, so a wrong username takes as long as a
// wrong password and does not reveal which usernames exist.
let dummyHash: Promise<string> | undefined;
const dummy = () => (dummyHash ??= hashSecret(crypto.randomBytes(16).toString('hex')));

// 24 characters (120 bits) of Crockford base32 in 6 groups: K7QM-2XRA-…  It has no I, L,
// O or U, so it is easy to copy by hand; when typed back, case and separators are ignored
// and I/L read as 1, O as 0.
const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export function newRecoveryKey(): string {
  const chars = Array.from(crypto.randomBytes(24), (byte) => CROCKFORD[byte & 31]);
  return chars.join('').match(/.{4}/g)!.join('-');
}
export const normalizeRecoveryKey = (key: string) =>
  key.toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/[IL]/g, '1').replace(/O/g, '0');

export function checkPassword(password: string): void {
  if (password.length < PASSWORD_MIN) {
    throw new AuthError('weak_password', `The password must have at least ${PASSWORD_MIN} characters.`);
  }
}

export const tokenHash = (token: string) => crypto.createHash('sha256').update(token).digest('hex');
export const audit = (db: DatabaseSync, actor: string, action: string, detail?: string) =>
  db.prepare('INSERT INTO audit_log (actor, action, detail) VALUES (?, ?, ?)').run(actor, action, detail ?? null);

export const householdIsSetUp = (db: DatabaseSync) =>
  (db.prepare("SELECT count(*) AS n FROM users WHERE role = 'owner'").get() as { n: number }).n > 0;

export function createSession(db: DatabaseSync, userId: number, now = Date.now()): string {
  const token = crypto.randomBytes(32).toString('base64url');
  db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(
    tokenHash(token),
    userId,
    now,
    now + SESSION_DAYS * DAY_MS,
  );
  return token;
}

export function userForToken(db: DatabaseSync, token: string, now = Date.now()): User | undefined {
  const row = db
    .prepare('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?')
    .get(tokenHash(token), now) as UserRow | undefined;
  return row && toUser(row);
}

// Moves a live session's end to SESSION_DAYS from now, writing at most once a day.
export function renewSession(db: DatabaseSync, token: string, now = Date.now()): void {
  db.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ? AND expires_at > ? AND expires_at < ?').run(
    now + SESSION_DAYS * DAY_MS,
    tokenHash(token),
    now,
    now + (SESSION_DAYS - 1) * DAY_MS,
  );
}

// Sign out: ends this session and writes it to the audit log.
export function endSession(db: DatabaseSync, user: User, token: string): void {
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash(token));
  audit(db, user.username, 'signed out');
}

export interface Session {
  id: number;
  startedAt: string;
  // Known to within a day: a session's end moves forward at most once a day (renewSession).
  lastUsedAt: string;
  // The session this request came with.
  current: boolean;
}

// The user's live sessions, newest first.
export function listSessions(db: DatabaseSync, userId: number, currentToken: string, now = Date.now()): Session[] {
  const current = tokenHash(currentToken);
  const rows = db
    .prepare('SELECT rowid AS id, token_hash, created_at, expires_at FROM sessions WHERE user_id = ? AND expires_at > ? ORDER BY created_at DESC, rowid DESC')
    .all(userId, now) as { id: number; token_hash: string; created_at: number; expires_at: number }[];
  return rows.map((row) => ({
    id: row.id,
    startedAt: new Date(row.created_at).toISOString(),
    lastUsedAt: new Date(row.expires_at - SESSION_DAYS * DAY_MS).toISOString(),
    current: row.token_hash === current,
  }));
}

// Signs the user out everywhere except this session. Returns how many sessions ended.
export function endOtherSessions(db: DatabaseSync, user: User, currentToken: string): number {
  const { changes } = db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').run(user.id, tokenHash(currentToken));
  const ended = Number(changes);
  if (ended) audit(db, user.username, 'signed out other sessions', String(ended));
  return ended;
}

// First run: creates the household's owner. Returns the owner's recovery key, which is
// shown once and never stored in readable form.
export async function setUpHousehold(
  db: DatabaseSync,
  input: { name: string; username: string; password: string },
): Promise<{ user: User; recoveryKey: string }> {
  if (householdIsSetUp(db)) throw new AuthError('already_set_up', 'NEURON is already set up on this computer.');
  checkPassword(input.password);
  const recoveryKey = newRecoveryKey();
  const [passwordHash, recoveryHash] = await Promise.all([hashSecret(input.password), hashSecret(normalizeRecoveryKey(recoveryKey))]);
  // Checked again after the slow hashing: two setups at once must not both succeed.
  if (householdIsSetUp(db)) throw new AuthError('already_set_up', 'NEURON is already set up on this computer.');
  const { lastInsertRowid } = db
    .prepare("INSERT INTO users (username, name, role, password_hash, recovery_hash, recovery_confirmed) VALUES (?, ?, 'owner', ?, ?, 0)")
    .run(input.username, input.name, passwordHash, recoveryHash);
  audit(db, input.username, 'household set up');
  const user = { id: Number(lastInsertRowid), username: input.username, name: input.name, role: 'owner' as const };
  return { user: { ...user, recoveryKeyConfirmed: false }, recoveryKey };
}

interface UserRow extends Omit<User, 'recoveryKeyConfirmed'> {
  password_hash: string;
  recovery_hash: string | null;
  recovery_confirmed: 0 | 1;
  failed_logins: number;
  locked_until: number | null;
}
const findUser = (db: DatabaseSync, username: string) =>
  db.prepare('SELECT * FROM users WHERE username = ?').get(username) as UserRow | undefined;
const findUserById = (db: DatabaseSync, id: number) => db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;

function assertNotLocked(user: UserRow | undefined, now: number): void {
  if (user?.locked_until && user.locked_until > now) {
    const seconds = Math.ceil((user.locked_until - now) / 1000);
    throw new AuthError('locked', `Too many wrong attempts. Try again in ${seconds} seconds.`, seconds);
  }
}

// After MAX_FAILED_LOGINS wrong attempts in a row the account locks for 30 s, and every
// further wrong attempt doubles that, up to 15 minutes. A right one resets the count.
function recordFailure(db: DatabaseSync, user: UserRow, now: number, what: string): void {
  const failed = user.failed_logins + 1;
  const over = failed - MAX_FAILED_LOGINS;
  const lockedUntil = over >= 0 ? now + Math.min(LOCK_FIRST_MS * 2 ** over, LOCK_MAX_MS) : null;
  db.prepare('UPDATE users SET failed_logins = ?, locked_until = ? WHERE id = ?').run(failed, lockedUntil, user.id);
  audit(db, user.username, `${what} failed`, lockedUntil ? 'account locked' : undefined);
}

const toUser = ({ id, username, name, role, recovery_confirmed }: UserRow): User => ({
  id,
  username,
  name,
  role,
  recoveryKeyConfirmed: recovery_confirmed === 1,
});

export function userById(db: DatabaseSync, id: number): User | undefined {
  const row = findUserById(db, id);
  return row && toUser(row);
}

export async function login(
  db: DatabaseSync,
  username: string,
  password: string,
  now = Date.now(),
): Promise<{ user: User; token: string }> {
  const user = findUser(db, username);
  assertNotLocked(user, now);
  const ok = await verifySecret(password, user?.password_hash ?? (await dummy()));
  if (!user || !ok) {
    if (user) recordFailure(db, user, now, 'sign in');
    throw new AuthError('invalid', 'Wrong username or password.');
  }
  db.prepare('UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = ?').run(user.id);
  audit(db, user.username, 'signed in');
  return { user: toUser(user), token: createSession(db, user.id, now) };
}

// Sets a new password with the recovery key. The key is used up: a new one is returned,
// and every session of the user ends.
export async function recover(
  db: DatabaseSync,
  input: { username: string; recoveryKey: string; newPassword: string },
  now = Date.now(),
): Promise<{ user: User; token: string; recoveryKey: string }> {
  checkPassword(input.newPassword);
  const user = findUser(db, input.username);
  assertNotLocked(user, now);
  const ok = await verifySecret(normalizeRecoveryKey(input.recoveryKey), user?.recovery_hash ?? (await dummy()));
  if (!user || !ok) {
    if (user) recordFailure(db, user, now, 'recovery');
    throw new AuthError('invalid', 'Wrong username or recovery key.');
  }
  const recoveryKey = newRecoveryKey();
  const [passwordHash, recoveryHash] = await Promise.all([hashSecret(input.newPassword), hashSecret(normalizeRecoveryKey(recoveryKey))]);
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(
      'UPDATE users SET password_hash = ?, recovery_hash = ?, recovery_confirmed = 0, failed_logins = 0, locked_until = NULL WHERE id = ?',
    ).run(
      passwordHash,
      recoveryHash,
      user.id,
    );
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
    audit(db, user.username, 'password reset with recovery key');
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return { user: { ...toUser(user), recoveryKeyConfirmed: false }, token: createSession(db, user.id, now), recoveryKey };
}

// A signed-in user makes a new recovery key, for one that was lost or never saved. The
// password is asked again, with the same lock as sign in. The old key stops working.
export async function makeNewRecoveryKey(db: DatabaseSync, userId: number, password: string, now = Date.now()): Promise<string> {
  const user = findUserById(db, userId);
  if (!user) throw new AuthError('invalid', 'Sign in again.');
  assertNotLocked(user, now);
  if (!(await verifySecret(password, user.password_hash))) {
    recordFailure(db, user, now, 'new recovery key');
    throw new AuthError('invalid', 'Wrong password.');
  }
  const recoveryKey = newRecoveryKey();
  const recoveryHash = await hashSecret(normalizeRecoveryKey(recoveryKey));
  db.prepare('UPDATE users SET recovery_hash = ?, recovery_confirmed = 0, failed_logins = 0, locked_until = NULL WHERE id = ?').run(
    recoveryHash,
    user.id,
  );
  audit(db, user.username, 'new recovery key made');
  return recoveryKey;
}

// The user says the newest recovery key is saved.
export function confirmRecoveryKey(db: DatabaseSync, userId: number): void {
  const user = findUserById(db, userId);
  if (!user || user.recovery_confirmed === 1) return;
  db.prepare('UPDATE users SET recovery_confirmed = 1 WHERE id = ?').run(userId);
  audit(db, user.username, 'recovery key saved');
}
