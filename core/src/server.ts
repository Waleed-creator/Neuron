import type { DatabaseSync } from 'node:sqlite';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest, type FastifyServerOptions } from 'fastify';
import {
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
import { backupDestination, backupTime, listBackups } from './backup';
import { localBackupDir } from './config';
import { schemaVersion } from './db';

export interface ServerOptions {
  version: string;
  db: DatabaseSync;
  // Where backups go when no other folder is chosen (see backupDestination).
  backupDir?: string;
  logger?: FastifyServerOptions['logger'];
}

// How many of the newest audit log entries /v1/activity returns.
export const ACTIVITY_LIMIT = 50;

const STATUS: Record<AuthError['code'], number> = {
  invalid: 401,
  locked: 429,
  not_set_up: 409,
  already_set_up: 409,
  weak_password: 400,
};

// Every error answers { error: <code>, message: <text a person can read> }.
class BadRequest extends Error {}

const text = (max: number) => ({ type: 'string', minLength: 1, maxLength: max }) as const;
const body = (properties: Record<string, object>) => ({
  body: { type: 'object', required: Object.keys(properties), additionalProperties: false, properties },
});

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

// The core's HTTP API. Every route is versioned under /v1.
export function buildServer({ version, db, backupDir = localBackupDir(), logger = false }: ServerOptions): FastifyInstance {
  const app = Fastify({ logger });
  const startedAt = Date.now();

  app.setErrorHandler((error: Error & { validation?: unknown; statusCode?: number }, req, reply) => {
    if (error instanceof AuthError) {
      if (error.retryAfterSeconds) reply.header('Retry-After', String(error.retryAfterSeconds));
      return reply.status(STATUS[error.code]).send({ error: error.code, message: error.message });
    }
    if (error instanceof BadRequest || error.validation || error.statusCode === 400) {
      return reply.status(400).send({ error: 'bad_request', message: error.message });
    }
    req.log.error({ err: error }, 'request failed');
    return reply.status(500).send({ error: 'internal', message: 'Something went wrong in the NEURON core.' });
  });

  // Routes that need a signed-in user put it on req.user.
  const signedIn = async (req: FastifyRequest, reply: FastifyReply) => {
    const token = bearer(req);
    const user = token ? userForToken(db, token) : undefined;
    if (!user) return reply.status(401).send({ error: 'signed_out', message: 'Sign in again.' });
    renewSession(db, token!);
    (req as FastifyRequest & { user: User }).user = user;
  };
  const currentUser = (req: FastifyRequest) => (req as FastifyRequest & { user: User }).user;

  const status = () => ({ version, schemaVersion: schemaVersion(db), uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000) });

  app.get('/v1/health', async () => ({ status: 'ok', ...status() }));

  app.get('/v1/household', async () => ({ setUp: householdIsSetUp(db) }));

  app.post<{ Body: { name: string; username: string; password: string } }>(
    '/v1/household/setup',
    { schema: body({ name: text(64), username: text(64), password: text(256) }) },
    async (req, reply) => {
      const { user, recoveryKey } = await setUpHousehold(db, {
        name: cleanName(req.body.name),
        username: cleanUsername(req.body.username),
        password: req.body.password,
      });
      return reply.status(201).send({ user, token: createSession(db, user.id), recoveryKey });
    },
  );

  app.post<{ Body: { username: string; password: string } }>(
    '/v1/auth/login',
    { schema: body({ username: text(64), password: text(256) }) },
    async (req) => {
      if (!householdIsSetUp(db)) throw new AuthError('not_set_up', 'NEURON is not set up on this computer yet.');
      return login(db, req.body.username.trim().toLowerCase(), req.body.password);
    },
  );

  app.post<{ Body: { username: string; recoveryKey: string; newPassword: string } }>(
    '/v1/auth/recover',
    { schema: body({ username: text(64), recoveryKey: text(64), newPassword: text(256) }) },
    async (req) =>
      recover(db, { username: req.body.username.trim().toLowerCase(), recoveryKey: req.body.recoveryKey, newPassword: req.body.newPassword }),
  );

  app.get('/v1/auth/me', { preHandler: signedIn }, async (req) => ({ user: currentUser(req) }));

  app.post<{ Body: { password: string } }>(
    '/v1/auth/recovery-key',
    { preHandler: signedIn, schema: body({ password: text(256) }) },
    async (req) => ({ recoveryKey: await makeNewRecoveryKey(db, currentUser(req).id, req.body.password) }),
  );

  app.post('/v1/auth/recovery-key/confirm', { preHandler: signedIn }, async (req, reply) => {
    confirmRecoveryKey(db, currentUser(req).id);
    return reply.status(204).send();
  });

  app.post('/v1/auth/logout', { preHandler: signedIn }, async (req, reply) => {
    endSession(db, currentUser(req), bearer(req)!);
    return reply.status(204).send();
  });

  app.get('/v1/auth/sessions', { preHandler: signedIn }, async (req) => ({
    sessions: listSessions(db, currentUser(req).id, bearer(req)!),
  }));

  app.post('/v1/auth/sessions/end-others', { preHandler: signedIn }, async (req) => ({
    ended: endOtherSessions(db, currentUser(req), bearer(req)!),
  }));

  // The core's own state and its backups. chosenFolderMissing: the folder chosen for
  // backups when its disk is not mounted (backups then go to folder, on this computer).
  app.get('/v1/system', { preHandler: signedIn }, async () => {
    const { dir, fallbackFrom } = backupDestination(db, backupDir);
    const names = listBackups(dir);
    return {
      ...status(),
      backups: {
        folder: dir,
        chosenFolderMissing: fallbackFrom ?? null,
        count: names.length,
        latestAt: names[0] ? new Date(backupTime(names[0])).toISOString() : null,
      },
    };
  });

  // The newest audit log entries, for the owner and admins only: it covers everyone.
  app.get('/v1/activity', { preHandler: signedIn }, async (req, reply) => {
    if (!['owner', 'admin'].includes(currentUser(req).role)) {
      return reply.status(403).send({ error: 'forbidden', message: "Only the owner or an admin can see NEURON's activity." });
    }
    return {
      entries: db.prepare('SELECT id, at, actor, action, detail FROM audit_log ORDER BY id DESC LIMIT ?').all(ACTIVITY_LIMIT),
    };
  });

  return app;
}
