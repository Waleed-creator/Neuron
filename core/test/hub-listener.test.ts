import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import path from 'node:path';
import tls from 'node:tls';
import { afterEach, describe, expect, it } from 'vitest';
import { tokenMessage } from '../src/devices';
import { keyFingerprint } from '../src/tls';
import { electronBinary, exitCode, hasElectron, killCores, startCore, tempSocket, waitForHealth } from './helpers';

// The real core process: the desktop makes a pairing QR on the Unix socket, and a phone pairs
// over HTTPS on the network, trusting only the key fingerprint from the QR.

const { version } = JSON.parse(fs.readFileSync(path.join(__dirname, '../../package.json'), 'utf8'));
const OWNER = { name: 'Waleed', username: 'waleed', password: 'correct horse 1!' };

interface Answer {
  status: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- JSON from the core; each test checks its shape
  data: any;
}

function collect(resolve: (answer: Answer) => void) {
  return (res: http.IncomingMessage) => {
    let text = '';
    res.on('data', (chunk) => (text += chunk));
    res.on('end', () => resolve({ status: res.statusCode ?? 0, data: text ? JSON.parse(text) : null }));
  };
}

function headers(token?: string, body?: object): Record<string, string> {
  return { ...(token && { authorization: `Bearer ${token}` }), ...(body && { 'content-type': 'application/json' }) };
}

// A request from the desktop, on the core's Unix socket.
function onSocket(socket: string, method: string, url: string, { token, body }: { token?: string; body?: object } = {}): Promise<Answer> {
  return new Promise((resolve, reject) => {
    http
      .request({ socketPath: socket, method, path: url, headers: headers(token, body) }, collect(resolve))
      .on('error', reject)
      .end(body && JSON.stringify(body));
  });
}

// A request from a phone, over HTTPS to the Hub (its pin is checked with fingerprintAt).
function onHub(port: number, method: string, url: string, { token, body }: { token?: string; body?: object } = {}): Promise<Answer> {
  return new Promise((resolve, reject) => {
    https
      .request({ host: '127.0.0.1', port, method, path: url, headers: headers(token, body), rejectUnauthorized: false, agent: false }, collect(resolve))
      .on('error', reject)
      .end(body && JSON.stringify(body));
  });
}

// The key fingerprint of the Hub that answers TLS on port.
function fingerprintAt(port: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = tls.connect({ host: '127.0.0.1', port, rejectUnauthorized: false }, () => {
      const raw = socket.getPeerCertificate().raw;
      socket.end();
      resolve(keyFingerprint(new crypto.X509Certificate(raw).publicKey));
    });
    socket.on('error', reject);
  });
}

async function waitForFingerprint(port: number, timeoutMs = 5000): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      return await fingerprintAt(port);
    } catch (error) {
      if (Date.now() > deadline) throw error;
      await new Promise((r) => setTimeout(r, 50));
    }
  }
}

function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const server = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address() as net.AddressInfo;
      server.close(() => resolve(port));
    });
  });
}

const runtimes = [
  { name: 'Node', runtime: process.execPath, skip: false },
  { name: "NEURON's Electron", runtime: electronBinary, skip: !hasElectron },
];

// Two core starts, Argon2 and TLS take about 4 s while other files run, near the default 5 s.
describe.skipIf(process.platform === 'win32')('the Hub on the network', { timeout: 20_000 }, () => {
  afterEach(killCores);

  for (const { name, runtime, skip } of runtimes) {
    it.skipIf(skip)(`pairs a phone over HTTPS, serves it again after a restart, and closes with the last phone (${name})`, async () => {
      const socket = tempSocket();
      const env = { NEURON_HUB_PORT: String(await freePort()) };
      const core = startCore(socket, env, runtime);
      expect(await waitForHealth(socket)).toMatchObject({ status: 'ok', version });
      const desktop = (await onSocket(socket, 'POST', '/v1/household/setup', { body: OWNER })).data.token;

      const pairing = await onSocket(socket, 'POST', '/v1/devices/pairing', { token: desktop });
      expect(pairing.status).toBe(201);
      const qr = new URL(pairing.data.qr).searchParams;
      const port = Number(qr.get('port'));
      expect(port).toBe(Number(env.NEURON_HUB_PORT));
      expect(await fingerprintAt(port)).toBe(qr.get('fp'));

      const keys = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
      const paired = await onHub(port, 'POST', '/v1/devices/pair', {
        body: { code: qr.get('code'), name: 'Pixel 7', platform: 'android', publicKey: keys.publicKey.export({ type: 'spki', format: 'der' }).toString('base64') },
      });
      expect(paired.status).toBe(201);
      const deviceId: string = paired.data.device.id;
      expect(paired.data.hub.id).toBe(qr.get('hub'));
      const signIn = async (): Promise<string> => {
        const { challenge } = (await onHub(port, 'POST', '/v1/devices/challenge', { body: { deviceId } })).data;
        const signature = crypto.sign('sha256', Buffer.from(tokenMessage(qr.get('hub')!, deviceId, challenge)), keys.privateKey).toString('base64');
        return (await onHub(port, 'POST', '/v1/devices/token', { body: { deviceId, challenge, signature } })).data.token;
      };
      const token = await signIn();
      expect((await onHub(port, 'GET', '/v1/system', { token })).data).toMatchObject({ version });
      // Sign in, setup and recovery stay on this computer's socket.
      expect((await onHub(port, 'POST', '/v1/auth/login', { body: { username: OWNER.username, password: OWNER.password } })).status).toBe(404);

      // After a restart the Hub listens again for its phone, with the same key.
      core.kill('SIGTERM');
      expect(await exitCode(core)).toBe(0);
      startCore(socket, env, runtime); // stopped by killCores after the test
      await waitForHealth(socket);
      expect(await waitForFingerprint(port)).toBe(qr.get('fp'));
      expect((await onHub(port, 'GET', '/v1/devices/me', { token })).data.device).toMatchObject({ id: deviceId, status: 'active' });
      expect((await onHub(port, 'GET', '/v1/system', { token: await signIn() })).status).toBe(200);

      // The last phone removed: the Hub stops listening on the network.
      expect((await onSocket(socket, 'DELETE', `/v1/devices/${deviceId}`, { token: desktop })).status).toBe(204);
      await expect(fingerprintAt(port)).rejects.toThrow(/ECONNREFUSED/);
    });
  }
});
