import net from 'node:net';
import http from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { coreHealth, coreSocketPath } from '../../core-client.js';
import { socketPath } from '../src/config';
import { killCores, startCore, tempSocket, waitForHealth } from './helpers';

describe('core client socket path', () => {
  it('matches the path the core listens on', () => {
    for (const env of [{ XDG_RUNTIME_DIR: '/run/user/1000' }, { XDG_RUNTIME_DIR: '/x', NEURON_CORE_SOCKET: '/tmp/c.sock' }]) {
      expect(coreSocketPath(env)).toBe(socketPath(env));
    }
  });
});

// The desktop must keep working whatever state the core is in.
describe.skipIf(process.platform === 'win32')('core client', () => {
  afterEach(killCores);

  it('reports a running core and its version', async () => {
    const socket = tempSocket();
    startCore(socket);
    const { version } = await waitForHealth(socket);
    expect(await coreHealth({ socket })).toEqual({ ok: true, version });
  });

  it('reports a core that is not running, without throwing', async () => {
    expect(await coreHealth({ socket: tempSocket() })).toEqual({ ok: false, error: 'ENOENT' });
  });

  it('settles when the core stops halfway through a reply', async () => {
    const socket = tempSocket();
    const server = http.createServer((_req, res) => {
      res.write('{"status":', () => res.destroy());
    }).listen(socket);
    await new Promise((resolve) => server.once('listening', resolve));
    try {
      expect((await coreHealth({ socket })).ok).toBe(false);
    } finally {
      server.close();
    }
  });

  it('gives up on a core that accepts but never answers', async () => {
    const socket = tempSocket();
    const stuck = net.createServer(() => {}).listen(socket);
    await new Promise((r) => stuck.once('listening', r));
    const started = Date.now();
    const result = await coreHealth({ socket, timeoutMs: 300 });
    expect(result).toEqual({ ok: false, error: 'no answer within 300 ms' });
    expect(Date.now() - started).toBeLessThan(2000);
    stuck.close();
  });
});
