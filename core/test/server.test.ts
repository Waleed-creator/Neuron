import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { dataDir, databasePath, socketPath } from '../src/config';
import { openDatabase } from '../src/db';
import { migrations } from '../src/migrations';
import { buildServer } from '../src/server';

const server = () =>
  buildServer({ version: '9.9.9', db: openDatabase(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'neuron-srv-')), 'neuron.db')) });

describe('core API', () => {
  it('answers /v1/health with its status, version, schema version and uptime', async () => {
    const res = await server().inject({ method: 'GET', url: '/v1/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok', version: '9.9.9', schemaVersion: migrations.length, uptimeSeconds: 0 });
  });

  it('answers unknown routes with 404', async () => {
    const res = await server().inject({ method: 'GET', url: '/health' });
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

describe('data folder', () => {
  it('lives in its own folder under the user data directory', () => {
    expect(dataDir({ XDG_DATA_HOME: '/home/u/.local/share' })).toBe(path.join('/home/u/.local/share', 'neuron', 'core'));
    expect(dataDir({ HOME: '/home/u' })).toBe(path.join('/home/u', '.local', 'share', 'neuron', 'core'));
    expect(databasePath({ NEURON_CORE_DATA: '/tmp/d' })).toBe(path.join('/tmp/d', 'neuron.db'));
  });
});
