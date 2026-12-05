import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { createSession, userById } from '../src/auth';
import { openDatabase } from '../src/db';
import {
  APPROVAL_MINUTES,
  approvalMessage,
  createChallenge,
  createPairingCode,
  DEVICE_TOKEN_MINUTES,
  deviceForToken,
  hubId,
  issueDeviceToken,
  listDevices,
  networkNeeded,
  PAIRING_MINUTES,
  pairDevice,
  tokenMessage,
} from '../src/devices';
import type { HubAddress, HubNetwork } from '../src/network';
import { buildDeviceServer, buildServer, FAILURE_LIMIT } from '../src/server';

// Pairing phones with the Hub: the desktop's routes (Unix socket) and the phones' routes
// (home network), on one database.

const OWNER = { name: 'Waleed', username: 'waleed', password: 'correct horse 1!' };
const MINUTE = 60 * 1000;

// A phone: its own P-256 key, as Android's Keystore makes it.
class Phone {
  readonly keys = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  id = '';
  token = '';
  constructor(readonly name = 'Pixel 7') {}
  publicKey = () => this.keys.publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  sign = (message: string) => crypto.sign('sha256', Buffer.from(message, 'utf8'), this.keys.privateKey).toString('base64');
}

function setup({ networkFails = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'neuron-devices-'));
  const db = openDatabase(path.join(dir, 'neuron.db'));
  const hub = hubId(db);
  const where: HubAddress = { id: hub, name: 'NEURON on test', port: 7443, addresses: ['192.168.1.7', '10.42.0.1'], fingerprint: 'fp-of-the-hub-key' };
  let listening = false;
  const network: HubNetwork = {
    open: async () => {
      if (networkFails) throw new Error('EADDRINUSE');
      listening = true;
      return where;
    },
    current: () => (listening ? where : null),
    closeIfUnneeded: async () => {
      if (!networkNeeded(db)) listening = false;
    },
    close: async () => {
      listening = false;
    },
  };
  const backupDir = path.join(dir, 'backups');
  const desktop = buildServer({ version: '9.9.9', db, backupDir, network });
  const hubApp = buildDeviceServer({ version: '9.9.9', db, hubId: hub, backupDir, addresses: () => ['192.168.1.7', '100.101.102.103'] });

  type Method = 'GET' | 'POST' | 'DELETE';
  const onDesktop = (method: Method, url: string, token?: string, payload?: object) =>
    desktop.inject({ method, url, payload, headers: token ? { authorization: `Bearer ${token}` } : {} });
  const onHub = (method: Method, url: string, token?: string, payload?: object, remoteAddress = '192.168.1.20') =>
    hubApp.inject({ method, url, payload, remoteAddress, headers: token ? { authorization: `Bearer ${token}` } : {} });

  const setUp = async (): Promise<string> => (await onDesktop('POST', '/v1/household/setup', undefined, OWNER)).json().token;

  // The code in a new pairing QR made on the desktop.
  const newCode = async (desktopToken: string): Promise<string> =>
    new URL((await onDesktop('POST', '/v1/devices/pairing', desktopToken)).json().qr).searchParams.get('code')!;

  const pair = async (phone: Phone, code: string) => {
    const res = await onHub('POST', '/v1/devices/pair', undefined, { code, name: phone.name, platform: 'android', publicKey: phone.publicKey() });
    if (res.statusCode === 201) phone.id = res.json().device.id;
    return res;
  };

  // The phone signs a fresh challenge and gets a token.
  const signIn = async (phone: Phone) => {
    const { challenge } = (await onHub('POST', '/v1/devices/challenge', undefined, { deviceId: phone.id })).json();
    const res = await onHub('POST', '/v1/devices/token', undefined, {
      deviceId: phone.id,
      challenge,
      signature: phone.sign(tokenMessage(hub, phone.id, challenge)),
    });
    if (res.statusCode === 200) phone.token = res.json().token;
    return res;
  };

  return { db, hub, network, onDesktop, onHub, setUp, newCode, pair, signIn };
}

const audit = (db: DatabaseSync) => db.prepare('SELECT actor, action, detail FROM audit_log ORDER BY id').all();

describe('pairing the first phone', () => {
  it('works from a desktop QR, and the phone then reads the Hub status and activity', async () => {
    const { db, hub, network, onDesktop, onHub, setUp, pair, signIn } = setup();
    const desktopToken = await setUp();
    expect((await onDesktop('POST', '/v1/devices/pairing')).statusCode).toBe(401);
    expect(network.current()).toBeNull();

    const before = Date.now();
    const res = await onDesktop('POST', '/v1/devices/pairing', desktopToken);
    expect(res.statusCode).toBe(201);
    const { qr, expiresAt, hub: where } = res.json();
    expect(where).toEqual({ name: 'NEURON on test', port: 7443, addresses: ['192.168.1.7', '10.42.0.1'] });
    expect(Date.parse(expiresAt) - before).toBeGreaterThanOrEqual(PAIRING_MINUTES * MINUTE - 1000);
    const url = new URL(qr);
    expect(url.protocol).toBe('neuron:');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      v: '1',
      hub,
      name: 'NEURON on test',
      addr: '192.168.1.7,10.42.0.1',
      port: '7443',
      fp: 'fp-of-the-hub-key',
      code: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
    });
    expect(network.current()).not.toBeNull();

    const phone = new Phone();
    const paired = await pair(phone, url.searchParams.get('code')!);
    expect(paired.statusCode).toBe(201);
    expect(paired.json()).toEqual({
      device: { id: phone.id, name: 'Pixel 7', platform: 'android', status: 'active', pairedAt: expect.any(String), lastSeenAt: null },
      hub: { id: hub },
    });

    // The code was for one phone only.
    const again = await pair(new Phone('Other'), url.searchParams.get('code')!);
    expect(again.statusCode).toBe(410);
    expect(again.json().error).toBe('pairing_expired');

    const signedIn = await signIn(phone);
    expect(signedIn.statusCode).toBe(200);
    expect(Date.parse(signedIn.json().expiresAt) - Date.now()).toBeLessThanOrEqual(DEVICE_TOKEN_MINUTES * MINUTE);

    // With the Hub's addresses now, so the phone keeps up when DHCP or the VPN changes them.
    expect((await onHub('GET', '/v1/system', phone.token)).json()).toMatchObject({
      version: '9.9.9',
      backups: { count: 0 },
      addresses: ['192.168.1.7', '100.101.102.103'],
    });
    const { entries } = (await onHub('GET', '/v1/activity', phone.token)).json();
    expect(entries.map((e: { action: string }) => e.action)).toContain('device paired');
    expect((await onHub('GET', '/v1/devices/me', phone.token)).json()).toMatchObject({
      device: { id: phone.id, status: 'active' },
      user: { username: 'waleed', role: 'owner' },
    });
    expect((await onHub('GET', '/v1/devices', phone.token)).json().devices).toEqual([
      expect.objectContaining({ id: phone.id, current: true, lastSeenAt: expect.any(String) }),
    ]);

    // The desktop lists it too, with where the Hub listens.
    expect((await onDesktop('GET', '/v1/devices', desktopToken)).json()).toEqual({
      devices: [expect.objectContaining({ id: phone.id, name: 'Pixel 7', status: 'active' })],
      network: { name: 'NEURON on test', port: 7443, addresses: ['192.168.1.7', '10.42.0.1'] },
    });

    // No code or token is stored in readable form; the phone's private key never left it.
    const dump = ['pairing_codes', 'device_tokens', 'devices'].map((t) => JSON.stringify(db.prepare(`SELECT * FROM ${t}`).all())).join();
    expect(dump).not.toContain(url.searchParams.get('code'));
    expect(dump).not.toContain(phone.token);
  });

  it('says when the Hub cannot listen for phones', async () => {
    const { onDesktop, setUp } = setup({ networkFails: true });
    const res = await onDesktop('POST', '/v1/devices/pairing', await setUp());
    expect(res.statusCode).toBe(503);
    expect(res.json().error).toBe('network_unavailable');
  });

  it('refuses keys that are not P-256 public keys', async () => {
    const { onHub, setUp, newCode } = setup();
    const desktopToken = await setUp();
    const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey.export({ type: 'spki', format: 'der' });
    const p384 = crypto.generateKeyPairSync('ec', { namedCurve: 'secp384r1' }).publicKey.export({ type: 'spki', format: 'der' });
    for (const publicKey of [p384.toString('base64'), 'bm90IGEga2V5', rsa.subarray(0, 180).toString('base64')]) {
      const res = await onHub('POST', '/v1/devices/pair', undefined, { code: await newCode(desktopToken), name: 'X', platform: 'android', publicKey });
      expect(res.statusCode).toBe(400);
      expect(res.json().error).toBe('bad_key');
    }
  });
});

describe('a phone signing in', () => {
  it('needs its own key, and each challenge works once', async () => {
    const { db, hub, onHub, setUp, newCode, pair, signIn } = setup();
    const phone = new Phone();
    await pair(phone, await newCode(await setUp()));

    const stranger = new Phone('Stranger');
    const { challenge } = (await onHub('POST', '/v1/devices/challenge', undefined, { deviceId: phone.id })).json();
    const forged = await onHub('POST', '/v1/devices/token', undefined, {
      deviceId: phone.id,
      challenge,
      signature: stranger.sign(tokenMessage(hub, phone.id, challenge)),
    });
    expect(forged.statusCode).toBe(401);
    expect(forged.json().error).toBe('invalid');
    expect(audit(db)).toContainEqual({ actor: 'waleed', action: 'device sign in failed', detail: 'Pixel 7' });

    // The failed attempt used the challenge up: the right signature for it fails too.
    const reused = await onHub('POST', '/v1/devices/token', undefined, {
      deviceId: phone.id,
      challenge,
      signature: phone.sign(tokenMessage(hub, phone.id, challenge)),
    });
    expect(reused.statusCode).toBe(401);

    // A signature for another Hub is not one for this Hub.
    const next = (await onHub('POST', '/v1/devices/challenge', undefined, { deviceId: phone.id })).json().challenge;
    const otherHub = await onHub('POST', '/v1/devices/token', undefined, {
      deviceId: phone.id,
      challenge: next,
      signature: phone.sign(tokenMessage('another-hub', phone.id, next)),
    });
    expect(otherHub.statusCode).toBe(401);

    expect((await signIn(phone)).statusCode).toBe(200);
    expect((await onHub('POST', '/v1/devices/challenge', undefined, { deviceId: 'no-such-device' })).statusCode).toBe(404);
  });

  it('gets a token for 15 minutes, from a challenge that lasts a minute', async () => {
    const { db, hub, setUp } = setup();
    await setUp();
    const owner = userById(db, 1)!;
    const phone = new Phone();
    const t0 = Date.now();
    const { code } = createPairingCode(db, owner, t0);
    phone.id = pairDevice(db, { code, name: phone.name, platform: 'android', publicKey: phone.publicKey() }, t0).id;

    const late = createChallenge(db, phone.id, t0);
    const lateSignature = phone.sign(tokenMessage(hub, phone.id, late.challenge));
    expect(() => issueDeviceToken(db, hub, { deviceId: phone.id, challenge: late.challenge, signature: lateSignature }, t0 + MINUTE + 1)).toThrow(
      'could not prove',
    );

    const { challenge } = createChallenge(db, phone.id, t0);
    const { token } = issueDeviceToken(db, hub, { deviceId: phone.id, challenge, signature: phone.sign(tokenMessage(hub, phone.id, challenge)) }, t0);
    expect(deviceForToken(db, token, t0 + DEVICE_TOKEN_MINUTES * MINUTE - 1)?.device.id).toBe(phone.id);
    expect(deviceForToken(db, token, t0 + DEVICE_TOKEN_MINUTES * MINUTE)).toBeUndefined();
  });

  it('needs a token for everything but pairing and signing in', async () => {
    const { onHub } = setup();
    for (const [method, url] of [
      ['GET', '/v1/system'],
      ['GET', '/v1/activity'],
      ['GET', '/v1/devices'],
      ['GET', '/v1/devices/me'],
      ['GET', '/v1/approvals'],
      ['DELETE', '/v1/devices/x'],
    ] as const) {
      const res = await onHub(method, url, 'made-up-token');
      expect(res.statusCode).toBe(401);
      expect(res.json().error).toBe('signed_out');
    }
  });

  it("cannot reach the desktop's routes: sign in, setup and recovery are not on the network", async () => {
    const { onHub } = setup();
    for (const url of ['/v1/auth/login', '/v1/household/setup', '/v1/auth/recover', '/v1/devices/pairing']) {
      expect((await onHub('POST', url, undefined, {})).statusCode).toBe(404);
    }
  });
});

describe('a later phone', () => {
  it('waits until an active phone approves it, with a signed answer', async () => {
    const { db, hub, onHub, setUp, newCode, pair, signIn } = setup();
    const desktopToken = await setUp();
    const first = new Phone('Pixel 7');
    await pair(first, await newCode(desktopToken));
    await signIn(first);

    const second = new Phone('Galaxy A54');
    const paired = await pair(second, await newCode(desktopToken));
    expect(paired.json().device.status).toBe('pending');
    const waiting = await signIn(second);
    expect(waiting.statusCode).toBe(403);
    expect(waiting.json().error).toBe('pending');

    const { devices } = (await onHub('GET', '/v1/approvals', first.token)).json();
    expect(devices).toEqual([expect.objectContaining({ id: second.id, name: 'Galaxy A54', status: 'pending' })]);

    const unsigned = await onHub('POST', `/v1/approvals/${second.id}`, first.token, { approve: true, signature: second.sign('anything') });
    expect(unsigned.statusCode).toBe(401);

    const approved = await onHub('POST', `/v1/approvals/${second.id}`, first.token, {
      approve: true,
      signature: first.sign(approvalMessage(hub, second.id, true)),
    });
    expect(approved.statusCode).toBe(200);
    expect(approved.json().device.status).toBe('active');
    expect((await signIn(second)).statusCode).toBe(200);
    expect(audit(db)).toContainEqual({ actor: 'waleed', action: 'device approved', detail: 'Galaxy A54, on Pixel 7' });
    expect((await onHub('GET', '/v1/approvals', first.token)).json().devices).toEqual([]);
  });

  it('is shut out when denied, or when nobody approves it in time', async () => {
    const { db, hub, onHub, setUp, newCode, pair, signIn } = setup();
    const desktopToken = await setUp();
    const first = new Phone('Pixel 7');
    await pair(first, await newCode(desktopToken));
    await signIn(first);

    const denied = new Phone('Unknown phone');
    await pair(denied, await newCode(desktopToken));
    await onHub('POST', `/v1/approvals/${denied.id}`, first.token, { approve: false, signature: first.sign(approvalMessage(hub, denied.id, false)) });
    const res = await signIn(denied);
    expect(res.statusCode).toBe(403);
    expect(res.json().error).toBe('denied');

    const owner = userById(db, 1)!;
    const late = new Phone('Late phone');
    const t0 = Date.now();
    const { code } = createPairingCode(db, owner, t0);
    late.id = pairDevice(db, { code, name: late.name, platform: 'android', publicKey: late.publicKey() }, t0).id;
    expect(listDevices(db, owner.id, t0 + APPROVAL_MINUTES * MINUTE - 1).map((d) => d.name)).toContain('Late phone');
    expect(listDevices(db, owner.id, t0 + APPROVAL_MINUTES * MINUTE).map((d) => d.name)).not.toContain('Late phone');
    expect(audit(db)).toContainEqual({ actor: 'waleed', action: 'device not approved in time', detail: 'Late phone' });
    expect((await signIn(late)).json().error).toBe('denied');
  });
});

describe('removing a phone', () => {
  it('ends its access at once, from the desktop or from the phone itself', async () => {
    const { db, network, onDesktop, onHub, setUp, newCode, pair, signIn } = setup();
    const desktopToken = await setUp();
    const lost = new Phone('Lost phone');
    await pair(lost, await newCode(desktopToken));
    await signIn(lost);

    expect((await onDesktop('DELETE', `/v1/devices/${lost.id}`, desktopToken)).statusCode).toBe(204);
    expect((await onHub('GET', '/v1/system', lost.token)).statusCode).toBe(401);
    const res = await signIn(lost);
    expect(res.statusCode).toBe(403);
    expect(res.json().error).toBe('revoked');
    expect((await onDesktop('GET', '/v1/devices', desktopToken)).json().devices).toEqual([]);
    expect(audit(db)).toContainEqual({ actor: 'waleed', action: 'device removed', detail: 'Lost phone' });
    // No phone left and no live QR (the last one was used): the Hub stops listening.
    expect(network.current()).toBeNull();

    const own = new Phone('Pixel 7');
    await pair(own, await newCode(desktopToken));
    await signIn(own);
    expect((await onHub('DELETE', `/v1/devices/${own.id}`, own.token)).statusCode).toBe(204);
    expect((await onHub('GET', '/v1/devices/me', own.token)).statusCode).toBe(401);
  });

  it("is not for another user's phones, unless the owner or an admin does it", async () => {
    const { db, onDesktop, setUp, newCode, pair } = setup();
    const desktopToken = await setUp();
    const phone = new Phone();
    await pair(phone, await newCode(desktopToken));
    const { lastInsertRowid } = db.prepare("INSERT INTO users (username, name, role, password_hash) VALUES ('sara', 'Sara', 'member', 'x')").run();
    const member = createSession(db, Number(lastInsertRowid));
    expect((await onDesktop('DELETE', `/v1/devices/${phone.id}`, member)).statusCode).toBe(404);
    expect((await onDesktop('GET', '/v1/devices', member)).json().devices).toEqual([]);
    expect((await onDesktop('DELETE', `/v1/devices/${phone.id}`, desktopToken)).statusCode).toBe(204);
  });
});

describe('pairing codes', () => {
  it(`last ${PAIRING_MINUTES} minutes, and a new QR replaces the last`, async () => {
    const { db, setUp } = setup();
    await setUp();
    const owner = userById(db, 1)!;
    const t0 = Date.now();
    const pairAt = (code: string, at: number) =>
      pairDevice(db, { code, name: 'Pixel 7', platform: 'android', publicKey: new Phone().publicKey() }, at);

    const expired = createPairingCode(db, owner, t0).code;
    expect(() => pairAt(expired, t0 + PAIRING_MINUTES * MINUTE)).toThrow('expired or was already used');

    const replaced = createPairingCode(db, owner, t0).code;
    const newest = createPairingCode(db, owner, t0).code;
    expect(() => pairAt(replaced, t0 + 1)).toThrow('expired or was already used');
    expect(pairAt(newest, t0 + 1).status).toBe('active');
  });
});

describe('the Hub listening for phones', () => {
  it('is needed only while a QR is live or a phone is paired or waiting', async () => {
    const { db, setUp } = setup();
    await setUp();
    const owner = userById(db, 1)!;
    const t0 = Date.now();
    expect(networkNeeded(db, t0)).toBe(false);
    const { code } = createPairingCode(db, owner, t0);
    expect(networkNeeded(db, t0)).toBe(true);
    expect(networkNeeded(db, t0 + PAIRING_MINUTES * MINUTE)).toBe(false);

    const { code: second } = createPairingCode(db, owner, t0 + PAIRING_MINUTES * MINUTE);
    expect(code).not.toBe(second);
    pairDevice(db, { code: second, name: 'Pixel 7', platform: 'android', publicKey: new Phone().publicKey() }, t0 + PAIRING_MINUTES * MINUTE);
    expect(networkNeeded(db, t0 + 100 * PAIRING_MINUTES * MINUTE)).toBe(true);
  });

  it('answers only the home network and the family VPN', async () => {
    const { onHub } = setup();
    for (const address of ['192.168.1.20', '10.42.0.15', '172.16.5.4', '100.101.102.103', '::ffff:192.168.1.20', 'fd7a:115c:a1e0::1', 'fe80::1', '127.0.0.1']) {
      expect((await onHub('GET', '/v1/health', undefined, undefined, address)).statusCode).toBe(200);
    }
    for (const address of ['8.8.8.8', '2400:adc7:5901:6200::1', '::ffff:8.8.8.8', '203.0.113.9']) {
      const res = await onHub('GET', '/v1/health', undefined, undefined, address);
      expect(res.statusCode).toBe(403);
    }
  });

  it('makes an address wait after too many failed attempts', async () => {
    const { onHub, setUp, newCode } = setup();
    const desktopToken = await setUp();
    const attempt = (address: string, code = 'made-up-code') =>
      onHub('POST', '/v1/devices/pair', undefined, { code, name: 'X', platform: 'android', publicKey: new Phone().publicKey() }, address);
    for (let i = 0; i < FAILURE_LIMIT; i++) expect((await attempt('192.168.1.66')).statusCode).toBe(410);
    const limited = await attempt('192.168.1.66', await newCode(desktopToken));
    expect(limited.statusCode).toBe(429);
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
    // Another phone on the network is not held up.
    expect((await attempt('192.168.1.67', await newCode(desktopToken))).statusCode).toBe(201);
  });
});
