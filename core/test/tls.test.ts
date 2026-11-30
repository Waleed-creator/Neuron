import crypto from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import tls from 'node:tls';
import { describe, expect, it } from 'vitest';
import { HUB_CERT_NAME, keyFingerprint, loadHubTls, selfSignedCertificate } from '../src/tls';

const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'neuron-tls-'));
const YEAR_MS = 365.25 * 24 * 60 * 60 * 1000;

describe("the Hub's TLS identity", () => {
  it('is a P-256 key and a certificate that key signed, made once', () => {
    const dir = tempDir();
    const first = loadHubTls(dir);
    const cert = new crypto.X509Certificate(first.cert);
    expect(cert.subject).toBe(`CN=${HUB_CERT_NAME}`);
    expect(cert.issuer).toBe(`CN=${HUB_CERT_NAME}`);
    expect(cert.ca).toBe(false);
    expect(cert.keyUsage).toEqual(['1.3.6.1.5.5.7.3.1']); // TLS server
    expect(cert.verify(cert.publicKey)).toBe(true);
    expect(cert.publicKey.asymmetricKeyDetails?.namedCurve).toBe('prime256v1');
    expect(Date.parse(cert.validFrom)).toBeLessThan(Date.now());
    expect(Date.parse(cert.validTo) - Date.now()).toBeGreaterThan(19 * YEAR_MS);
    expect(first.fingerprint).toBe(keyFingerprint(crypto.createPublicKey(first.key)));
    expect(first.fingerprint).toMatch(/^[A-Za-z0-9_-]{43}$/);
    if (process.platform !== 'win32') expect(fs.statSync(path.join(dir, 'hub-key.pem')).mode & 0o777).toBe(0o600);

    expect(loadHubTls(dir)).toEqual(first);
  });

  it('keeps its key when the certificate is lost, so paired phones still trust it', () => {
    const dir = tempDir();
    const first = loadHubTls(dir);
    fs.rmSync(path.join(dir, 'hub-cert.pem'));
    const second = loadHubTls(dir);
    expect(second.cert).not.toBe(first.cert);
    expect(second.fingerprint).toBe(first.fingerprint);
  });

  it('writes dates after 2049 the way X.509 needs them', () => {
    const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const cert = new crypto.X509Certificate(selfSignedCertificate(privateKey, new Date('2040-06-01T00:00:00Z')));
    expect(new Date(cert.validTo).getUTCFullYear()).toBe(2060);
    expect(cert.verify(crypto.createPublicKey(privateKey))).toBe(true);
  });

  it('serves TLS that a phone pins by the key fingerprint', async () => {
    const hub = loadHubTls(tempDir());
    const server = https.createServer({ key: hub.key, cert: hub.cert }, (_req, res) => res.end('hello'));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as { port: number };
    try {
      // Like the phone: no certificate authority, only the fingerprint from the QR.
      const seen = await new Promise<string>((resolve, reject) => {
        const socket = tls.connect({ host: '127.0.0.1', port, rejectUnauthorized: false }, () => {
          const raw = socket.getPeerCertificate().raw;
          socket.end();
          resolve(keyFingerprint(new crypto.X509Certificate(raw).publicKey));
        });
        socket.on('error', reject);
      });
      expect(seen).toBe(hub.fingerprint);
    } finally {
      server.close();
    }
  });
});
