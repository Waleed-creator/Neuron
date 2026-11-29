import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { socketPath } from '../src/config';
import { buildServer } from '../src/server';

describe('core API', () => {
  it('answers /v1/health with its status, version and uptime', async () => {
    const app = buildServer({ version: '9.9.9' });
    const res = await app.inject({ method: 'GET', url: '/v1/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok', version: '9.9.9', uptimeSeconds: 0 });
  });

  it('answers unknown routes with 404', async () => {
    const app = buildServer({ version: '9.9.9' });
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(404);
  });
});

describe('socket path', () => {
  it('lives in the private runtime directory', () => {
    expect(socketPath({ XDG_RUNTIME_DIR: '/run/user/1000' })).toBe(path.join('/run/user/1000', 'neuron', 'core.sock'));
  });

  it('can be overridden for tests', () => {
    expect(socketPath({ XDG_RUNTIME_DIR: '/run/user/1000', NEURON_CORE_SOCKET: '/tmp/x.sock' })).toBe('/tmp/x.sock');
  });

  it('refuses to guess when there is no runtime directory', () => {
    expect(() => socketPath({})).toThrow('XDG_RUNTIME_DIR is not set');
  });
});
