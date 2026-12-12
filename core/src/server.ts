import {extensionCatalog} from './extensions';
import http from 'node:http';
import https from 'node:https';
import type { DatabaseSync } from 'node:sqlite';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest, type FastifyServerOptions } from 'fastify';
import { desktop, phone } from './api';
import {
  audit,
  AuthError,
  confirmRecoveryKey,
  createSession,
  endOtherSessions,
  endSession,
  householdIsSetUp,
  listSessions,
  login,
  makeNewRecoveryKey,
  recover,
  renewSession,
  setUpHousehold,
  USERNAME,
  userForToken,
  type User,
} from './auth';
import {
  backupDestination,
  BackupError,
  backupFailure,
  backupTestDue,
  backupTime,
  lastBackupTest,
  listBackups,
  testBackup,
} from './backup';
import { backupLock, prepareBackupLock, useNewBackupLock } from './backup-key';
import { localBackupDir } from './config';
import { schemaVersion } from './db';
import {
  createChallenge,
  createPairingCode,
  decideApproval,
  DeviceError,
  deviceForToken,
  issueDeviceToken,
  listDevices,
  pairDevice,
  pendingApprovals,
  revokeDevice,
  type Device,
} from './devices';
import { hubAddresses, isHomePeer, pairingUri, type HubAddress, type HubNetwork } from './network';
import type { HubTls } from './tls';

export interface ServerOptions {
  version: string;
  db: DatabaseSync;
  // Where backups go when no other folder is chosen (see backupDestination).
  backupDir?: string;
  logger?: FastifyServerOptions['logger'];
  // When the core started (uptime); by default, when this server was built.
  startedAt?: number;
  // Listening for phones (hub-listener.ts). Without it, pairing is unavailable.
  network?: HubNetwork;
  // The Hub's key folder: a restore test checks that the backup carries its key.
  tlsDir?: string;
}

// How many of the newest audit log entries /v1/activity returns.
export const ACTIVITY_LIMIT = 50;

const AUTH_STATUS: Record<AuthError['code'], number> = {
  invalid: 401,
  locked: 429,
  not_set_up: 409,
  already_set_up: 409,
  weak_password: 400,
};

const BACKUP_STATUS: Record<BackupError['code'], number> = {
  no_backup: 409,
  wrong_key: 400,
};

const DEVICE_STATUS: Record<DeviceError['code'], number> = {
  invalid: 401,
  bad_key: 400,
  pairing_expired: 410,
  pending: 403,
  revoked: 403,
  denied: 403,
  not_found: 404,
};

// Every error answers { error: <code>, message: <text a person can read> }.
class BadRequest extends Error {}

function answerErrors(app: FastifyInstance): void {
  app.setErrorHandler((error: Error & { validation?: unknown; statusCode?: number }, req, reply) => {
    if (error instanceof AuthError) {
      if (error.retryAfterSeconds) reply.header('Retry-After', String(error.retryAfterSeconds));
      return reply.status(AUTH_STATUS[error.code]).send({ error: error.code, message: error.message });
    }
    if (error instanceof DeviceError) return reply.status(DEVICE_STATUS[error.code]).send({ error: error.code, message: error.message });
    if (error instanceof BackupError) return reply.status(BACKUP_STATUS[error.code]).send({ error: error.code, message: error.message });
    if (error instanceof BadRequest || error.validation || error.statusCode === 400) {
      return reply.status(400).send({ error: 'bad_request', message: error.message });
    }
    req.log.error({ err: error }, 'request failed');
    return reply.status(500).send({ error: 'internal', message: 'Something went wrong in the NEURON core.' });
  });
}

function cleanUsername(raw: string): string {
  const username = raw.trim().toLowerCase();
  if (!USERNAME.test(username)) {
    throw new BadRequest('A username has 3 to 32 characters: letters, digits, dots, dashes or underscores, starting with a letter or digit.');
  }
  return username;
}

function cleanName(raw: string): string {
  const name = raw.trim().replace(/\s+/g, ' ');
  if (!name) throw new BadRequest('Enter your name.');
  return name;
}

const bearer = (req: FastifyRequest) => req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];

// What the desktop and the phones both show about the core.
function coreStatus(db: DatabaseSync, version: string, startedAt: number) {
  return { version, schemaVersion: schemaVersion(db), uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000) };
}

// The core's own state and its backups. chosenFolderMissing: the folder chosen for backups
// when its disk is not mounted (backups then go to folder, on this computer). lastFailure:
// the last backup that failed, until one works again; lastTest and testDue: the monthly
// restore test (backup.ts).
function systemInfo(db: DatabaseSync, backupDir: string, status: ReturnType<typeof coreStatus>) {
  const { dir, fallbackFrom } = backupDestination(db, backupDir);
  let names: string[] = [];
  let listingUnavailable = false;
  try {
    names = listBackups(dir);
  } catch {
    listingUnavailable = true;
  }
  const lastTest = lastBackupTest(db);
  return {
    ...status,
    backups: {
      folder: dir,
      chosenFolderMissing: fallbackFrom ?? null,
      ...(listingUnavailable && { listingUnavailable: true }),
      count: names.length,
      latestAt: names[0] ? new Date(backupTime(names[0])).toISOString() : null,
      // Backups are locked with the owner's recovery key once a key is saved (backup-key.ts).
      locked: backupLock(db) !== undefined,
      lastFailure: backupFailure(db),
      lastTest,
      testDue: backupTestDue(lastTest, names.length),
    },
  };
}

// The newest audit log entries, for the owner and admins only: it covers everyone.
function sendActivity(db: DatabaseSync, user: User, reply: FastifyReply) {
  if (!['owner', 'admin'].includes(user.role)) {
    return reply.status(403).send({ error: 'forbidden', message: "Only the owner or an admin can see NEURON's activity." });
  }
  return reply.send({
    entries: db.prepare('SELECT id, at, actor, action, detail FROM audit_log ORDER BY id DESC LIMIT ?').all(ACTIVITY_LIMIT),
  });
}

// The core's HTTP API on its Unix socket, for this computer's desktop. Every route is
// versioned under /v1.
export function buildServer({
  version,
  db,
  backupDir = localBackupDir(),
  logger = false,
  startedAt = Date.now(),
  network,
  tlsDir,
}: ServerOptions): FastifyInstance {
  const app = Fastify({ logger }).withTypeProvider<TypeBoxTypeProvider>();
  answerErrors(app);

  // Routes that need a signed-in user put it on req.user.
  const signedIn = async (req: FastifyRequest, reply: FastifyReply) => {
    const token = bearer(req);
    const user = token ? userForToken(db, token) : undefined;
    if (!user) return reply.status(401).send({ error: 'signed_out', message: 'Sign in again.' });
    renewSession(db, token!);
    (req as FastifyRequest & { user: User }).user = user;
  };
  const currentUser = (req: FastifyRequest) => (req as FastifyRequest & { user: User }).user;

  const status = () => coreStatus(db, version, startedAt);

  app.get('/v1/health', { schema: desktop.health }, async () => ({ status: 'ok' as const, ...status() }));

  app.get('/v1/household', { schema: desktop.household }, async () => ({ setUp: householdIsSetUp(db) }));

  app.post(
    '/v1/household/setup',
    { schema: desktop.setup },
    async (req, reply) => {
      const { user, recoveryKey } = await setUpHousehold(db, {
        name: cleanName(req.body.name),
        username: cleanUsername(req.body.username),
        password: req.body.password,
      });
      await prepareBackupLock(db, recoveryKey);
      return reply.status(201).send({ user, token: createSession(db, user.id), recoveryKey });
    },
  );

  app.post(
    '/v1/auth/login',
    { schema: desktop.login },
    async (req) => {
      if (!householdIsSetUp(db)) throw new AuthError('not_set_up', 'NEURON is not set up on this computer yet.');
      return login(db, req.body.username.trim().toLowerCase(), req.body.password);
    },
  );

  app.post(
    '/v1/auth/recover',
    { schema: desktop.recover },
    async (req) => {
      const done = await recover(db, {
        username: req.body.username.trim().toLowerCase(),
        recoveryKey: req.body.recoveryKey,
        newPassword: req.body.newPassword,
      });
      if (done.user.role === 'owner') await prepareBackupLock(db, done.recoveryKey);
      return done;
    },
  );

  app.get('/v1/auth/me', { preHandler: signedIn, schema: desktop.me }, async (req) => ({ user: currentUser(req) }));

  app.post(
    '/v1/auth/recovery-key',
    { preHandler: signedIn, schema: desktop.newRecoveryKey },
    async (req) => {
      const user = currentUser(req);
      const recoveryKey = await makeNewRecoveryKey(db, user.id, req.body.password);
      if (user.role === 'owner') await prepareBackupLock(db, recoveryKey);
      return { recoveryKey };
    },
  );

  // The owner's saved key locks the backups from now on (backup-key.ts).
  app.post('/v1/auth/recovery-key/confirm', { preHandler: signedIn, schema: desktop.confirmRecoveryKey }, async (req, reply) => {
    const user = currentUser(req);
    confirmRecoveryKey(db, user.id);
    if (user.role === 'owner' && useNewBackupLock(db)) audit(db, user.username, 'backups locked with the new recovery key');
    return reply.status(204).send();
  });

  app.post('/v1/auth/logout', { preHandler: signedIn, schema: desktop.logout }, async (req, reply) => {
    endSession(db, currentUser(req), bearer(req)!);
    return reply.status(204).send();
  });

  app.get('/v1/auth/sessions', { preHandler: signedIn, schema: desktop.sessions }, async (req) => ({
    sessions: listSessions(db, currentUser(req).id, bearer(req)!),
  }));

  app.post('/v1/auth/sessions/end-others', { preHandler: signedIn, schema: desktop.endOtherSessions }, async (req) => ({
    ended: endOtherSessions(db, currentUser(req), bearer(req)!),
  }));

  app.get('/v1/extensions', { preHandler: signedIn, schema: desktop.extensions }, req => extensionCatalog(undefined, req.log));
  app.get('/v1/system', { preHandler: signedIn, schema: desktop.system }, async () => systemInfo(db, backupDir, status()));

  app.get('/v1/activity', { preHandler: signedIn, schema: desktop.activity }, async (req, reply) => sendActivity(db, currentUser(req), reply));

  // The monthly restore test of the newest backup, with the owner's recovery key (backup.ts).
  app.post('/v1/backups/test', { preHandler: signedIn, schema: desktop.testBackup }, async (req, reply) => {
    const user = currentUser(req);
    if (user.role !== 'owner') {
      return reply.status(403).send({ error: 'forbidden', message: "Only the owner can test backups: they open with the owner's recovery key." });
    }
    const { dir } = backupDestination(db, backupDir);
    return { test: await testBackup(db, dir, req.body.recoveryKey, { tlsDir, actor: user.username }) };
  });

  // A pairing QR for a phone: the Hub starts listening on the home network (if it does not
  // yet) and makes a one-time code that lives PAIRING_MINUTES.
  app.post('/v1/devices/pairing', { preHandler: signedIn, schema: desktop.pairing }, async (req, reply) => {
    let hub: HubAddress;
    try {
      if (!network) throw new Error('this core does not listen for phones');
      hub = await network.open();
    } catch (error) {
      req.log.error({ err: error }, 'could not listen for phones');
      return reply
        .status(503)
        .send({ error: 'network_unavailable', message: 'NEURON could not open its connection for phones. Try again in a moment.' });
    }
    const { code, expiresAt } = createPairingCode(db, currentUser(req));
    return reply.status(201).send({
      qr: pairingUri(hub, code),
      expiresAt: new Date(expiresAt).toISOString(),
      hub: { name: hub.name, port: hub.port, addresses: hub.addresses },
    });
  });

  // The user's phones, and where the Hub listens for them (null: it does not).
  app.get('/v1/devices', { preHandler: signedIn, schema: desktop.devices }, async (req) => {
    const hub = network?.current();
    return {
      devices: listDevices(db, currentUser(req).id),
      network: hub ? { name: hub.name, port: hub.port, addresses: hub.addresses } : null,
    };
  });

  app.delete('/v1/devices/:id', { preHandler: signedIn, schema: desktop.removeDevice }, async (req, reply) => {
    revokeDevice(db, currentUser(req), req.params.id);
    await network?.closeIfUnneeded();
    return reply.status(204).send();
  });

  return app;
}

export interface DeviceServerOptions {
  version: string;
  db: DatabaseSync;
  hubId: string;
  // The Hub's certificate. Without it (tests) the server speaks plain HTTP.
  tls?: HubTls;
  backupDir?: string;
  logger?: FastifyServerOptions['logger'];
  startedAt?: number;
  // A phone was removed: the Hub may stop listening.
  onDevicesChanged?: () => void;
  // The Hub's addresses for phones, home first (network.ts); tests give their own.
  addresses?: () => string[];
}

// After FAILURE_LIMIT failed pairings, sign-ins or approvals from one address within
// FAILURE_WINDOW_MS, that address must wait until the window ends.
export const FAILURE_LIMIT = 10;
const FAILURE_WINDOW_MS = 10 * 60 * 1000;
const COUNTED_FAILURES: DeviceError['code'][] = ['invalid', 'bad_key', 'pairing_expired', 'not_found'];

type DeviceRequest = FastifyRequest & { device: Device; user: User };

// The API phones use, on the home network and the family VPN only (hub-listener.ts).
export function buildDeviceServer({
  version,
  db,
  hubId,
  tls,
  backupDir = localBackupDir(),
  logger = false,
  startedAt = Date.now(),
  onDevicesChanged,
  addresses = hubAddresses,
}: DeviceServerOptions): FastifyInstance {
  const app = Fastify({
    logger,
    // Fastify's own https option would give this server another type than the desktop's;
    // the request handling is the same either way.
    ...(tls && {
      // TLS 1.3 only: the phone app brings its own TLS library, which has it on every Android.
      serverFactory: (handler: http.RequestListener) => {
        const server = https.createServer({ key: tls.key, cert: tls.cert, minVersion: 'TLSv1.3' }, handler);
        // A phone asks every 30 s; Node's own 5 s would close its connection in between, and each
        // new TLS handshake costs seconds on mobile data. Longer than the app's 45 s (hub.dart),
        // so the phone lets go first and never sends on a connection the Hub is closing.
        server.keepAliveTimeout = 65_000;
        return server as unknown as http.Server;
      },
    }),
  }).withTypeProvider<TypeBoxTypeProvider>();
  answerErrors(app);

  // A second check behind the one before TLS (hub-listener.ts).
  app.addHook('onRequest', async (req, reply) => {
    if (!isHomePeer(req.socket.remoteAddress)) {
      return reply.status(403).send({ error: 'forbidden', message: 'NEURON answers only on the home network and the family VPN.' });
    }
  });

  const failures = new Map<string, { count: number; until: number }>();
  const peer = (req: FastifyRequest) => req.socket.remoteAddress ?? '';
  const notLimited = async (req: FastifyRequest, reply: FastifyReply) => {
    const entry = failures.get(peer(req));
    if (entry && entry.until > Date.now() && entry.count >= FAILURE_LIMIT) {
      reply.header('Retry-After', String(Math.ceil((entry.until - Date.now()) / 1000)));
      return reply.status(429).send({ error: 'too_many', message: 'Too many failed attempts from this phone. Wait a few minutes.' });
    }
  };
  app.addHook('onError', async (req, _reply, error) => {
    if (!(error instanceof DeviceError) || !COUNTED_FAILURES.includes(error.code)) return;
    const now = Date.now();
    const entry = failures.get(peer(req));
    if (!entry || entry.until <= now) failures.set(peer(req), { count: 1, until: now + FAILURE_WINDOW_MS });
    else entry.count++;
  });

  // Routes for a paired phone put it and its user on the request.
  const deviceSignedIn = async (req: FastifyRequest, reply: FastifyReply) => {
    const token = bearer(req);
    const found = token ? deviceForToken(db, token) : undefined;
    if (!found) return reply.status(401).send({ error: 'signed_out', message: 'Connect to the Hub again.' });
    Object.assign(req, found);
  };
  const current = (req: FastifyRequest) => req as DeviceRequest;

  app.get('/v1/health', { schema: phone.health }, async () => ({ status: 'ok' as const, hub: hubId }));

  app.post(
    '/v1/devices/pair',
    { preHandler: notLimited, schema: phone.pair },
    async (req, reply) => {
      const device = pairDevice(db, { ...req.body, name: cleanName(req.body.name) });
      return reply.status(201).send({ device, hub: { id: hubId } });
    },
  );

  app.post(
    '/v1/devices/challenge',
    { preHandler: notLimited, schema: phone.challenge },
    async (req) => {
      const { challenge, expiresAt } = createChallenge(db, req.body.deviceId);
      return { challenge, expiresAt: new Date(expiresAt).toISOString() };
    },
  );

  app.post(
    '/v1/devices/token',
    { preHandler: notLimited, schema: phone.token },
    async (req) => {
      const { token, expiresAt } = issueDeviceToken(db, hubId, req.body);
      return { token, expiresAt: new Date(expiresAt).toISOString() };
    },
  );

  app.get('/v1/devices/me', { preHandler: deviceSignedIn, schema: phone.me }, async (req) => ({ device: current(req).device, user: current(req).user }));

  // With the Hub's addresses now, so a phone keeps up when DHCP or the VPN changes them.
  app.get('/v1/extensions', { preHandler: deviceSignedIn, schema: phone.extensions }, req => extensionCatalog(undefined, req.log));
  app.get('/v1/system', { preHandler: deviceSignedIn, schema: phone.system }, async () => ({
    ...systemInfo(db, backupDir, coreStatus(db, version, startedAt)),
    addresses: addresses(),
  }));

  app.get('/v1/activity', { preHandler: deviceSignedIn, schema: phone.activity }, async (req, reply) => sendActivity(db, current(req).user, reply));

  app.get('/v1/devices', { preHandler: deviceSignedIn, schema: phone.devices }, async (req) => ({
    devices: listDevices(db, current(req).user.id).map((device) => ({ ...device, current: device.id === current(req).device.id })),
  }));

  // Removes a phone; a phone that removes itself signs out of the Hub for good.
  app.delete('/v1/devices/:id', { preHandler: deviceSignedIn, schema: phone.removeDevice }, async (req, reply) => {
    revokeDevice(db, current(req).user, req.params.id);
    onDevicesChanged?.();
    return reply.status(204).send();
  });

  app.get('/v1/approvals', { preHandler: deviceSignedIn, schema: phone.approvals }, async (req) => ({ devices: pendingApprovals(db, current(req).user.id) }));

  app.post(
    '/v1/approvals/:id',
    { preHandler: [notLimited, deviceSignedIn], schema: phone.decide },
    async (req) => {
      const device = decideApproval(db, hubId, current(req), { deviceId: req.params.id, ...req.body });
      if (device.status !== 'active') onDevicesChanged?.();
      return { device };
    },
  );

  return app;
}
