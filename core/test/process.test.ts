import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { buildCore, outfile } from '../build.mjs';

const { version } = JSON.parse(fs.readFileSync(path.join(__dirname, '../../package.json'), 'utf8'));
const running: ChildProcess[] = [];

// Starts the bundled core the way systemd will, on a socket of its own.
function startCore(socket: string): ChildProcess {
  const core = spawn(process.execPath, [outfile], {
    env: { ...process.env, NEURON_CORE_SOCKET: socket },
    stdio: 'ignore',
  });
  running.push(core);
  return core;
}

function exitCode(core: ChildProcess): Promise<number | null> {
  if (core.exitCode !== null) return Promise.resolve(core.exitCode);
  return new Promise((resolve) => core.once('exit', (code) => resolve(code)));
}

function health(socket: string): Promise<{ status: string; version: string }> {
  return new Promise((resolve, reject) => {
    http
      .get({ socketPath: socket, path: '/v1/health' }, (res) => {
        let body = '';
        res.on('data', (chunk) => (body += chunk));
        res.on('end', () => resolve(JSON.parse(body)));
      })
      .on('error', reject);
  });
}

async function waitForHealth(socket: string, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      return await health(socket);
    } catch (error) {
      if (Date.now() > deadline) throw error;
      await new Promise((r) => setTimeout(r, 50));
    }
  }
}

const tempSocket = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'neuron-core-')), 'core.sock');

// Unix sockets: the core runs on Linux (macOS behaves the same); Windows comes later.
describe.skipIf(process.platform === 'win32')('core process', () => {
  beforeAll(() => buildCore(), 30_000);
  afterEach(() => {
    for (const core of running.splice(0)) core.kill('SIGKILL');
  });

  it('serves health on its socket and stops cleanly on SIGTERM', async () => {
    const socket = tempSocket();
    const core = startCore(socket);
    expect(await waitForHealth(socket)).toMatchObject({ status: 'ok', version });

    core.kill('SIGTERM');
    expect(await exitCode(core)).toBe(0);
    expect(fs.existsSync(socket)).toBe(false);
  });

  it('replaces a socket file left by a core that died', async () => {
    const socket = tempSocket();
    fs.writeFileSync(socket, '');
    startCore(socket);
    expect(await waitForHealth(socket)).toMatchObject({ status: 'ok' });
  });

  it('refuses to start while another core serves the socket', async () => {
    const socket = tempSocket();
    startCore(socket);
    await waitForHealth(socket);

    const second = startCore(socket);
    expect(await exitCode(second)).toBe(1);
    expect(await health(socket)).toMatchObject({ status: 'ok' });
  });
});
