import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

// The Hub's own TLS identity: a P-256 key and a certificate it signs itself. Phones do not
// trust it through a certificate authority: the pairing QR carries the SHA-256 of the
// Hub's public key, and a phone talks only to the Hub with that key.
export interface HubTls {
  key: string;
  cert: string;
  // base64url SHA-256 of the public key's SubjectPublicKeyInfo (what the QR carries).
  fingerprint: string;
}

export const HUB_CERT_NAME = 'NEURON Hub';
const CERT_YEARS = 20;

// A minimal DER encoder: only what one certificate needs.
function tlv(tag: number, content: Buffer): Buffer {
  const n = content.length;
  const length = n < 0x80 ? [n] : n < 0x100 ? [0x81, n] : [0x82, n >> 8, n & 0xff];
  return Buffer.concat([Buffer.from([tag, ...length]), content]);
}
const seq = (...items: Buffer[]) => tlv(0x30, Buffer.concat(items));
const set = (...items: Buffer[]) => tlv(0x31, Buffer.concat(items));
const explicit = (n: number, item: Buffer) => tlv(0xa0 + n, item);
const integer = (bytes: Buffer) => tlv(0x02, bytes);
const octets = (content: Buffer) => tlv(0x04, content);
const bits = (content: Buffer, unusedBits = 0) => tlv(0x03, Buffer.concat([Buffer.from([unusedBits]), content]));
const utf8 = (value: string) => tlv(0x0c, Buffer.from(value, 'utf8'));
const TRUE = tlv(0x01, Buffer.from([0xff]));

function oid(dotted: string): Buffer {
  const [first, second, ...rest] = dotted.split('.').map(Number);
  const bytes = [40 * first + second];
  for (const arc of rest) {
    const chunk = [arc & 0x7f];
    for (let high = arc >>> 7; high > 0; high >>>= 7) chunk.unshift((high & 0x7f) | 0x80);
    bytes.push(...chunk);
  }
  return tlv(0x06, Buffer.from(bytes));
}

// UTCTime until 2049, GeneralizedTime from 2050 (RFC 5280, 4.1.2.5).
function time(date: Date): Buffer {
  const digits = date.toISOString().slice(0, 19).replace(/[-:T]/g, '');
  const year = date.getUTCFullYear();
  return year < 2050 ? tlv(0x17, Buffer.from(`${digits.slice(2)}Z`)) : tlv(0x18, Buffer.from(`${digits}Z`));
}

const ECDSA_WITH_SHA256 = seq(oid('1.2.840.10045.4.3.2'));
const name = (commonName: string) => seq(set(seq(oid('2.5.4.3'), utf8(commonName))));
const extension = (id: string, critical: boolean, value: Buffer) => seq(oid(id), ...(critical ? [TRUE] : []), octets(value));

// An X.509 v3 server certificate for privateKey (P-256), signed by that same key.
export function selfSignedCertificate(privateKey: crypto.KeyObject, now = new Date()): string {
  const publicKey = crypto.createPublicKey(privateKey).export({ type: 'spki', format: 'der' });
  const serial = crypto.randomBytes(16);
  serial[0] = (serial[0] & 0x7f) | 0x40; // positive, with no leading zero byte
  const notBefore = new Date(now.getTime() - 24 * 60 * 60 * 1000); // a phone whose clock is behind still accepts it
  const notAfter = new Date(now);
  notAfter.setUTCFullYear(notAfter.getUTCFullYear() + CERT_YEARS);
  const tbs = seq(
    explicit(0, integer(Buffer.from([2]))), // v3
    integer(serial),
    ECDSA_WITH_SHA256,
    name(HUB_CERT_NAME),
    seq(time(notBefore), time(notAfter)),
    name(HUB_CERT_NAME),
    publicKey,
    explicit(
      3,
      seq(
        extension('2.5.29.19', true, seq()), // basic constraints: not a certificate authority
        extension('2.5.29.15', true, bits(Buffer.from([0x80]), 7)), // key usage: digital signature
        extension('2.5.29.37', false, seq(oid('1.3.6.1.5.5.7.3.1'))), // extended key usage: TLS server
      ),
    ),
  );
  const certificate = seq(tbs, ECDSA_WITH_SHA256, bits(crypto.sign('sha256', tbs, privateKey)));
  const lines = certificate.toString('base64').match(/.{1,64}/g)!.join('\n');
  return `-----BEGIN CERTIFICATE-----\n${lines}\n-----END CERTIFICATE-----\n`;
}

export const keyFingerprint = (publicKey: crypto.KeyObject) =>
  crypto.createHash('sha256').update(publicKey.export({ type: 'spki', format: 'der' })).digest('base64url');

// Written to a temporary file that is on disk before it replaces the old one.
function writeFileSafely(file: string, content: string): void {
  const temporary = `${file}.tmp`;
  fs.rmSync(temporary, { force: true });
  const fd = fs.openSync(temporary, 'w', 0o600);
  try {
    fs.writeSync(fd, content);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(temporary, file);
}

// Loads the Hub's key and certificate from dir, making them the first time. A missing or
// mismatched certificate is made again from the same key, so paired phones keep working;
// only a lost key gives the Hub a new identity (and its phones must pair again).
export function loadHubTls(dir: string): HubTls {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const keyFile = path.join(dir, 'hub-key.pem');
  const certFile = path.join(dir, 'hub-cert.pem');
  if (!fs.existsSync(keyFile)) {
    const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    writeFileSafely(keyFile, privateKey.export({ type: 'pkcs8', format: 'pem' }) as string);
    fs.rmSync(certFile, { force: true });
  }
  const key = fs.readFileSync(keyFile, 'utf8');
  const publicKey = crypto.createPublicKey(key);
  const fingerprint = keyFingerprint(publicKey);
  let cert = fs.existsSync(certFile) ? fs.readFileSync(certFile, 'utf8') : '';
  if (!cert || keyFingerprint(new crypto.X509Certificate(cert).publicKey) !== fingerprint) {
    cert = selfSignedCertificate(crypto.createPrivateKey(key));
    writeFileSafely(certFile, cert);
  }
  return { key, cert, fingerprint };
}
