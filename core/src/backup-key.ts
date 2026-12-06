import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { argon2id } from 'hash-wasm';
import { ARGON2, normalizeRecoveryKey } from './auth';
import { getSetting, setSetting } from './settings';

// Backups are locked with the owner's recovery key (decision 6 Dec 2026). This computer
// keeps only the lock's public key, which can lock a backup but not open one; the private
// key exists only sealed with the recovery key, and every backup carries that seal. So a
// backup and the recovery key are enough to restore NEURON on any computer, and nothing on
// this one can open a backup.
//
// A lock (X25519) is made whenever the owner gets a new recovery key, and used once the
// owner says the key is saved: until then backups keep the last lock, or stay plain if
// there is none, so a backup never needs a key its owner may not have.

const LOCK = 'backup.lock';
const PENDING_LOCK = 'backup.lock.pending';
const MAGIC = 'NEURON-BACKUP 1\n';
const INFO = 'NEURON backup 1';

export interface BackupLock {
  publicKey: string; // the lock's X25519 public key (SPKI, base64)
  salt: string; // Argon2id salt for the recovery key (base64)
  sealed: string; // the private key (PKCS#8), AES-256-GCM with the recovery key: iv + tag + data (base64)
}

// The key typed however the user likes (as at sign in), stretched like a password: about
// half a second, once per lock and once per restore.
const keyFromRecoveryKey = async (recoveryKey: string, salt: Buffer) =>
  Buffer.from(await argon2id({ password: normalizeRecoveryKey(recoveryKey), salt, ...ARGON2, outputType: 'binary' }));

function encrypt(key: Buffer, data: Buffer): { iv: Buffer; tag: Buffer; data: Buffer } {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const out = Buffer.concat([cipher.update(data), cipher.final()]);
  return { iv, tag: cipher.getAuthTag(), data: out };
}

// Throws when the key is wrong or the data was changed.
function decrypt(key: Buffer, iv: Buffer, tag: Buffer, data: Buffer, aad?: Buffer): Buffer {
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  if (aad) decipher.setAAD(aad);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]);
}

// Makes a lock for a new recovery key; it is used once the owner says the key is saved.
export async function prepareBackupLock(db: DatabaseSync, recoveryKey: string): Promise<void> {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('x25519');
  const salt = crypto.randomBytes(16);
  const key = await keyFromRecoveryKey(recoveryKey, salt);
  const sealed = encrypt(key, privateKey.export({ type: 'pkcs8', format: 'der' }));
  const lock: BackupLock = {
    publicKey: publicKey.export({ type: 'spki', format: 'der' }).toString('base64'),
    salt: salt.toString('base64'),
    sealed: Buffer.concat([sealed.iv, sealed.tag, sealed.data]).toString('base64'),
  };
  setSetting(db, PENDING_LOCK, JSON.stringify(lock));
}

// The owner saved the new recovery key: backups from now on use its lock.
export function useNewBackupLock(db: DatabaseSync): boolean {
  const pending = getSetting(db, PENDING_LOCK);
  if (!pending) return false;
  setSetting(db, LOCK, pending);
  db.prepare('DELETE FROM settings WHERE key = ?').run(PENDING_LOCK);
  return true;
}

// The lock in use, if any.
export function backupLock(db: DatabaseSync): BackupLock | undefined {
  const lock = getSetting(db, LOCK);
  return lock ? (JSON.parse(lock) as BackupLock) : undefined;
}

export interface BackupParts {
  database: Buffer;
  hubKey?: Buffer; // the Hub's TLS key (tls/hub-key.pem), so paired phones keep working
}

// A locked backup: a header line (JSON: the lock, the one-time public key and the sizes of
// the parts), then the parts encrypted with a key only the lock's private key can rebuild,
// then the GCM tag. The header is authenticated with the data.
export function sealBackup(parts: BackupParts, lock: BackupLock): Buffer {
  const once = crypto.generateKeyPairSync('x25519');
  const ephemeral = once.publicKey.export({ type: 'spki', format: 'der' });
  const lockKey = crypto.createPublicKey({ key: Buffer.from(lock.publicKey, 'base64'), format: 'der', type: 'spki' });
  const fileKey = Buffer.from(crypto.hkdfSync('sha256', crypto.diffieHellman({ privateKey: once.privateKey, publicKey: lockKey }), ephemeral, INFO, 32));
  const iv = crypto.randomBytes(12);
  const header = Buffer.from(
    `${MAGIC}${JSON.stringify({
      lock,
      ephemeral: ephemeral.toString('base64'),
      iv: iv.toString('base64'),
      sizes: { database: parts.database.length, hubKey: parts.hubKey?.length ?? 0 },
    })}\n`,
  );
  const cipher = crypto.createCipheriv('aes-256-gcm', fileKey, iv);
  cipher.setAAD(header);
  const data = Buffer.concat([cipher.update(parts.database), cipher.update(parts.hubKey ?? Buffer.alloc(0)), cipher.final()]);
  return Buffer.concat([header, data, cipher.getAuthTag()]);
}

export const isLockedBackup = (file: Buffer) => file.subarray(0, MAGIC.length).toString('latin1') === MAGIC;

// The recovery key typed does not open the backup's lock (not a damaged backup).
export class WrongRecoveryKey extends Error {}

// Opens a locked backup with the recovery key whose lock it carries.
export async function openBackup(file: Buffer, recoveryKey: string): Promise<BackupParts> {
  if (!isLockedBackup(file)) throw new Error('not a locked NEURON backup');
  const end = file.indexOf(0x0a, MAGIC.length);
  if (end < 0 || file.length < end + 1 + 16) throw new Error('the backup is cut short');
  const header = file.subarray(0, end + 1);
  const { lock, ephemeral, iv, sizes } = JSON.parse(header.subarray(MAGIC.length).toString('utf8')) as {
    lock: BackupLock;
    ephemeral: string;
    iv: string;
    sizes: { database: number; hubKey: number };
  };

  const sealed = Buffer.from(lock.sealed, 'base64');
  const key = await keyFromRecoveryKey(recoveryKey, Buffer.from(lock.salt, 'base64'));
  let privateKey: crypto.KeyObject;
  try {
    privateKey = crypto.createPrivateKey({ key: decrypt(key, sealed.subarray(0, 12), sealed.subarray(12, 28), sealed.subarray(28)), format: 'der', type: 'pkcs8' });
  } catch {
    throw new WrongRecoveryKey('wrong recovery key: this backup was locked with another one');
  }

  const once = Buffer.from(ephemeral, 'base64');
  const onceKey = crypto.createPublicKey({ key: once, format: 'der', type: 'spki' });
  const fileKey = Buffer.from(crypto.hkdfSync('sha256', crypto.diffieHellman({ privateKey, publicKey: onceKey }), once, INFO, 32));
  let data: Buffer;
  try {
    data = decrypt(fileKey, Buffer.from(iv, 'base64'), file.subarray(-16), file.subarray(end + 1, -16), header);
  } catch {
    throw new Error('the backup is damaged: it was changed or cut short');
  }
  if (data.length !== sizes.database + sizes.hubKey) throw new Error('the backup is damaged: its parts do not add up');
  return {
    database: data.subarray(0, sizes.database),
    ...(sizes.hubKey ? { hubKey: data.subarray(sizes.database) } : {}),
  };
}
