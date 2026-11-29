import type { DatabaseSync } from 'node:sqlite';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import { schemaVersion } from './db';

export interface ServerOptions {
  version: string;
  db: DatabaseSync;
  logger?: FastifyServerOptions['logger'];
}

// The core's HTTP API. Every route is versioned under /v1.
export function buildServer({ version, db, logger = false }: ServerOptions): FastifyInstance {
  const app = Fastify({ logger });
  const startedAt = Date.now();

  app.get('/v1/health', async () => ({
    status: 'ok',
    version,
    schemaVersion: schemaVersion(db),
    uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
  }));

  return app;
}
