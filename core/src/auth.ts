import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { argon2id, argon2Verify } from 'hash-wasm';

// Argon2id with 64 MiB and 3 passes: about half a second per check on the Hub, which is
// fine for a login and very slow for someone guessing passwords from a stolen database.
const ARGON2 = { parallelism: 1, iterations: 3, memorySize: 64 * 1024, hashLength: 32 } as const;

export const SESSION_DAYS = 30;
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

const tokenHash = (token: string) => crypto.createHash('sha256').update(token).digest('hex');
const audit = (db: DatabaseSync, actor: string, action: string, detail?: string) =>
  db.prepare('INSERT INTO audit_log (actor, action, detail) VALUES (?, ?, ?)').run(actor, action, detail ?? null);

export const householdIsSetUp = (db: DatabaseSync) =>
  (db.prepare("SELECT count(*) AS n FROM users WHERE role = 'owner'").get() as { n: number }).n > 0;

export function createSession(db: DatabaseSync, userId: number, now = Date.now()): string {
  const token = crypto.randomBytes(32).toString('base64url');
  db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(
    tokenHash(token),
    userId,
    now,
    now + SESSION_DAYS * 24 * 60 * 60 * 1000,
  );
  return token;
}

export function userForToken(db: DatabaseSync, token: string, now = Date.now()): User | undefined {
  return db
    .prepare(
      `SELECT u.id, u.username, u.name, u.role FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ?`,
    )
    .get(tokenHash(token), now) as User | undefined;
}

export function endSession(db: DatabaseSync, token: string): void {
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash(token));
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
    .prepare("INSERT INTO users (username, name, role, password_hash, recovery_hash) VALUES (?, ?, 'owner', ?, ?)")
    .run(input.username, input.name, passwordHash, recoveryHash);
  audit(db, input.username, 'household set up');
  return { user: { id: Number(lastInsertRowid), username: input.username, name: input.name, role: 'owner' }, recoveryKey };
}

interface UserRow extends User {
  password_hash: string;
  recovery_hash: string | null;
  failed_logins: number;
  locked_until: number | null;
}
const findUser = (db: DatabaseSync, username: string) =>
  db.prepare('SELECT * FROM users WHERE username = ?').get(username) as UserRow | undefined;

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

const toUser = ({ id, username, name, role }: UserRow): User => ({ id, username, name, role });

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
    db.prepare('UPDATE users SET password_hash = ?, recovery_hash = ?, failed_logins = 0, locked_until = NULL WHERE id = ?').run(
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
  return { user: toUser(user), token: createSession(db, user.id, now), recoveryKey };
}
