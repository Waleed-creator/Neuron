import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';

export interface ServerOptions {
  version: string;
  logger?: FastifyServerOptions['logger'];
}

// The core's HTTP API. Every route is versioned under /v1.
export function buildServer({ version, logger = false }: ServerOptions): FastifyInstance {
  const app = Fastify({ logger });
  const startedAt = Date.now();

  app.get('/v1/health', async () => ({
    status: 'ok',
    version,
    uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
  }));

  return app;
}
