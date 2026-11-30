import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { audit, tokenHash, userById, type User } from './auth';
import { getSetting, setSetting } from './settings';

// Pairing phones with the Hub, and how a paired phone proves itself.
//
// 1. A signed-in user asks the desktop for a pairing QR: it carries a one-time code that
//    lives PAIRING_MINUTES, with the Hub's addresses and its key fingerprint (tls.ts).
// 2. The phone makes its own P-256 key in its secure hardware and sends the code with the
//    public half. The user's first phone is active at once, since the QR came from their
//    signed-in desktop; a later one waits until one of their active phones approves it
//    (decision 2: phone approval for a new device).
// 3. For DEVICE_TOKEN_MINUTES of access at a time, the phone signs a fresh challenge from
//    the Hub with that key and gets a token that works for that device only.

export const PAIRING_MINUTES = 10;
export const APPROVAL_MINUTES = 10;
export const DEVICE_TOKEN_MINUTES = 15;
export const CHALLENGE_SECONDS = 60;
const MINUTE_MS = 60 * 1000;
// Live challenges kept per device; older ones are dropped.
const CHALLENGES_PER_DEVICE = 4;

export type DeviceStatus = 'pending' | 'active' | 'revoked' | 'denied';

export interface Device {
  id: string;
  name: string;
  platform: string;
  status: DeviceStatus;
  pairedAt: string;
  lastSeenAt: string | null;
}

export class DeviceError extends Error {
  constructor(
    readonly code: 'invalid' | 'bad_key' | 'pairing_expired' | 'pending' | 'revoked' | 'denied' | 'not_found',
    message: string,
  ) {
    super(message);
  }
}

interface DeviceRow {
  id: string;
  user_id: number;
  name: string;
  platform: string;
  public_key: Uint8Array;
  status: DeviceStatus;
  created_at: number;
  approved_by: string | null;
  last_seen_at: number | null;
  ended_at: number | null;
}

const randomId = (bytes: number) => crypto.randomBytes(bytes).toString('base64url');
const iso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString());
const toDevice = (row: DeviceRow): Device => ({
  id: row.id,
  name: row.name,
  platform: row.platform,
  status: row.status,
  pairedAt: iso(row.created_at)!,
  lastSeenAt: iso(row.last_seen_at),
});
const findDevice = (db: DatabaseSync, id: string) => db.prepare('SELECT * FROM devices WHERE id = ?').get(id) as DeviceRow | undefined;

function transaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

// This Hub's identity in what phones sign, so a signature for one Hub means nothing to another.
const HUB_ID_SETTING = 'hub.id';
export function hubId(db: DatabaseSync): string {
  let id = getSetting(db, HUB_ID_SETTING);
  if (!id) {
    id = randomId(16);
    setSetting(db, HUB_ID_SETTING, id);
  }
  return id;
}

// What a phone signs (as UTF-8): its purpose, the Hub and the device are all in it, so a
// signature cannot be used for anything else.
export const tokenMessage = (hub: string, deviceId: string, challenge: string) => `neuron-token-v1:${hub}:${deviceId}:${challenge}`;
export const approvalMessage = (hub: string, deviceId: string, approve: boolean) =>
  `neuron-approval-v1:${hub}:${deviceId}:${approve ? 'approve' : 'deny'}`;

function signedBy(row: DeviceRow, message: string, signature: string): boolean {
  try {
    const key = crypto.createPublicKey({ key: Buffer.from(row.public_key), format: 'der', type: 'spki' });
    return crypto.verify('sha256', Buffer.from(message, 'utf8'), key, Buffer.from(signature, 'base64'));
  } catch {
    return false;
  }
}

// A phone's public key: a P-256 SubjectPublicKeyInfo, base64 (what Android's Keystore gives).
function p256PublicKey(base64: string): Buffer {
  try {
    const der = Buffer.from(base64, 'base64');
    const key = crypto.createPublicKey({ key: der, format: 'der', type: 'spki' });
    if (key.asymmetricKeyType === 'ec' && key.asymmetricKeyDetails?.namedCurve === 'prime256v1') return der;
  } catch {
    // not a key at all: same answer as a key of the wrong kind
  }
  throw new DeviceError('bad_key', 'The phone sent a key NEURON cannot use (it needs a P-256 key).');
}

const ownerName = (db: DatabaseSync, row: DeviceRow) => userById(db, row.user_id)?.username ?? 'unknown';

// Phones nobody approved in time are denied; spent codes, challenges and tokens go.
function sweep(db: DatabaseSync, now: number): void {
  const late = db
    .prepare("SELECT * FROM devices WHERE status = 'pending' AND created_at <= ?")
    .all(now - APPROVAL_MINUTES * MINUTE_MS) as unknown as DeviceRow[];
  for (const row of late) {
    db.prepare("UPDATE devices SET status = 'denied', ended_at = ? WHERE id = ?").run(now, row.id);
    audit(db, ownerName(db, row), 'device not approved in time', row.name);
  }
  db.prepare('DELETE FROM pairing_codes WHERE expires_at <= ?').run(now);
  db.prepare('DELETE FROM device_challenges WHERE expires_at <= ?').run(now);
  db.prepare('DELETE FROM device_tokens WHERE expires_at <= ?').run(now);
}

// A new pairing code for the user's QR. It replaces the user's last unused one.
export function createPairingCode(db: DatabaseSync, user: User, now = Date.now()): { code: string; expiresAt: number } {
  const code = randomId(32);
  const expiresAt = now + PAIRING_MINUTES * MINUTE_MS;
  transaction(db, () => {
    sweep(db, now);
    db.prepare('DELETE FROM pairing_codes WHERE user_id = ? AND used_at IS NULL').run(user.id);
    db.prepare('INSERT INTO pairing_codes (code_hash, user_id, expires_at) VALUES (?, ?, ?)').run(tokenHash(code), user.id, expiresAt);
    audit(db, user.username, 'pairing code made');
  });
  return { code, expiresAt };
}

export function pairDevice(
  db: DatabaseSync,
  input: { code: string; name: string; platform: string; publicKey: string },
  now = Date.now(),
): Device {
  const publicKey = p256PublicKey(input.publicKey);
  return transaction(db, () => {
    sweep(db, now);
    const used = db
      .prepare('UPDATE pairing_codes SET used_at = ? WHERE code_hash = ? AND used_at IS NULL AND expires_at > ? RETURNING user_id')
      .get(now, tokenHash(input.code), now) as { user_id: number } | undefined;
    if (!used) {
      throw new DeviceError('pairing_expired', 'This pairing code has expired or was already used. Show a new QR code on the desktop.');
    }
    const user = userById(db, used.user_id)!;
    const firstPhone = db.prepare("SELECT 1 FROM devices WHERE user_id = ? AND status = 'active'").get(user.id) === undefined;
    const id = randomId(16);
    db.prepare(
      'INSERT INTO devices (id, user_id, name, platform, public_key, status, created_at, approved_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(id, user.id, input.name, input.platform, publicKey, firstPhone ? 'active' : 'pending', now, firstPhone ? 'desktop' : null);
    audit(db, user.username, firstPhone ? 'device paired' : 'device waiting for approval', input.name);
    return toDevice(findDevice(db, id)!);
  });
}

export function createChallenge(db: DatabaseSync, deviceId: string, now = Date.now()): { challenge: string; expiresAt: number } {
  sweep(db, now);
  if (!findDevice(db, deviceId)) throw new DeviceError('not_found', 'This phone is not paired with this Hub. Pair it again.');
  const challenge = randomId(32);
  const expiresAt = now + CHALLENGE_SECONDS * 1000;
  db.prepare(
    'DELETE FROM device_challenges WHERE device_id = ? AND challenge NOT IN (SELECT challenge FROM device_challenges WHERE device_id = ? ORDER BY expires_at DESC LIMIT ?)',
  ).run(deviceId, deviceId, CHALLENGES_PER_DEVICE - 1);
  db.prepare('INSERT INTO device_challenges (challenge, device_id, expires_at) VALUES (?, ?, ?)').run(challenge, deviceId, expiresAt);
  return { challenge, expiresAt };
}

const STATUS_MESSAGES: Record<Exclude<DeviceStatus, 'active'>, string> = {
  pending: 'This phone is waiting for approval on your other phone.',
  revoked: 'This phone was removed from NEURON. Pair it again from the desktop.',
  denied: 'This phone was not approved. Pair it again from the desktop.',
};

// The phone signed a challenge it got from createChallenge: a token for this device.
export function issueDeviceToken(
  db: DatabaseSync,
  hub: string,
  input: { deviceId: string; challenge: string; signature: string },
  now = Date.now(),
): { token: string; expiresAt: number } {
  sweep(db, now);
  const row = findDevice(db, input.deviceId);
  // The challenge is used up whether or not the signature is right.
  const { changes } = db
    .prepare('DELETE FROM device_challenges WHERE challenge = ? AND device_id = ? AND expires_at > ?')
    .run(input.challenge, input.deviceId, now);
  if (!row || Number(changes) !== 1 || !signedBy(row, tokenMessage(hub, row.id, input.challenge), input.signature)) {
    if (row) audit(db, ownerName(db, row), 'device sign in failed', row.name);
    throw new DeviceError('invalid', 'The phone could not prove it is the paired device. Try again.');
  }
  if (row.status !== 'active') throw new DeviceError(row.status, STATUS_MESSAGES[row.status]);
  const token = randomId(32);
  const expiresAt = now + DEVICE_TOKEN_MINUTES * MINUTE_MS;
  db.prepare('INSERT INTO device_tokens (token_hash, device_id, expires_at) VALUES (?, ?, ?)').run(tokenHash(token), row.id, expiresAt);
  db.prepare('UPDATE devices SET last_seen_at = ? WHERE id = ?').run(now, row.id);
  return { token, expiresAt };
}

export function deviceForToken(db: DatabaseSync, token: string, now = Date.now()): { device: Device; user: User } | undefined {
  const row = db
    .prepare("SELECT d.* FROM device_tokens t JOIN devices d ON d.id = t.device_id WHERE t.token_hash = ? AND t.expires_at > ? AND d.status = 'active'")
    .get(tokenHash(token), now) as DeviceRow | undefined;
  const user = row && userById(db, row.user_id);
  return user && { device: toDevice(row), user };
}

// The user's phones that are paired or waiting for approval, newest first.
export function listDevices(db: DatabaseSync, userId: number, now = Date.now()): Device[] {
  sweep(db, now);
  const rows = db
    .prepare("SELECT * FROM devices WHERE user_id = ? AND status IN ('active', 'pending') ORDER BY created_at DESC, rowid DESC")
    .all(userId) as unknown as DeviceRow[];
  return rows.map(toDevice);
}

// Removes a phone: its tokens stop working at once. A user removes their own phones; the
// owner and admins any phone in the household.
export function revokeDevice(db: DatabaseSync, by: User, deviceId: string, now = Date.now()): void {
  const row = findDevice(db, deviceId);
  if (!row || (row.user_id !== by.id && !['owner', 'admin'].includes(by.role))) {
    throw new DeviceError('not_found', 'There is no such phone.');
  }
  if (row.status === 'revoked' || row.status === 'denied') return;
  transaction(db, () => {
    db.prepare("UPDATE devices SET status = 'revoked', ended_at = ? WHERE id = ?").run(now, row.id);
    db.prepare('DELETE FROM device_tokens WHERE device_id = ?').run(row.id);
    db.prepare('DELETE FROM device_challenges WHERE device_id = ?').run(row.id);
    audit(db, by.username, 'device removed', row.name);
  });
}

// The user's phones waiting for an active phone's approval, oldest first.
export function pendingApprovals(db: DatabaseSync, userId: number, now = Date.now()): Device[] {
  sweep(db, now);
  const rows = db
    .prepare("SELECT * FROM devices WHERE user_id = ? AND status = 'pending' ORDER BY created_at, rowid")
    .all(userId) as unknown as DeviceRow[];
  return rows.map(toDevice);
}

// An active phone approves or denies a new one. It signs its answer with its own key, so a
// stolen token alone cannot let another phone in.
export function decideApproval(
  db: DatabaseSync,
  hub: string,
  approver: { device: Device; user: User },
  input: { deviceId: string; approve: boolean; signature: string },
  now = Date.now(),
): Device {
  sweep(db, now);
  const target = findDevice(db, input.deviceId);
  if (!target || target.user_id !== approver.user.id || target.status !== 'pending') {
    throw new DeviceError('not_found', 'No phone is waiting for this approval.');
  }
  if (!signedBy(findDevice(db, approver.device.id)!, approvalMessage(hub, target.id, input.approve), input.signature)) {
    throw new DeviceError('invalid', 'The approval could not be checked. Try again.');
  }
  transaction(db, () => {
    if (input.approve) {
      db.prepare("UPDATE devices SET status = 'active', approved_by = ? WHERE id = ?").run(approver.device.id, target.id);
    } else {
      db.prepare("UPDATE devices SET status = 'denied', ended_at = ? WHERE id = ?").run(now, target.id);
    }
    audit(db, approver.user.username, input.approve ? 'device approved' : 'device denied', `${target.name}, on ${approver.device.name}`);
  });
  return toDevice(findDevice(db, target.id)!);
}

// The Hub listens on the network only while a phone is paired or waiting, or a pairing QR is
// live (default: everything closed).
export function networkNeeded(db: DatabaseSync, now = Date.now()): boolean {
  sweep(db, now);
  const row = db
    .prepare(
      "SELECT EXISTS (SELECT 1 FROM devices WHERE status IN ('active', 'pending')) OR EXISTS (SELECT 1 FROM pairing_codes WHERE used_at IS NULL AND expires_at > ?) AS needed",
    )
    .get(now) as { needed: number };
  return row.needed === 1;
}
