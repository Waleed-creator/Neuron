import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { outfile } from '../build.mjs';

const running: ChildProcess[] = [];

// Starts the bundled core the way systemd does, on a socket and a data folder of its own
// (next to the socket), never the user's real data. Phones: a free port on 127.0.0.1, and
// no change to this computer's systemd settings (linger).
// runtime: the Node that runs it; by default this one, or NEURON's own Electron binary
// (electronBinary) the way the installed core runs.
export function startCore(socket: string, env: NodeJS.ProcessEnv = {}, runtime = process.execPath): ChildProcess {
  const core = spawn(runtime, [outfile], {
    env: {
      ...process.env,
      NEURON_CORE_SOCKET: socket,
      NEURON_CORE_DATA: coreDataDir(socket),
      NEURON_HUB_PORT: '0',
      NEURON_HUB_HOST: '127.0.0.1',
      NEURON_CORE_LINGER: '0',
      ...(runtime === process.execPath ? {} : { ELECTRON_RUN_AS_NODE: '1' }),
      ...env,
    },
    stdio: 'ignore',
  });
  running.push(core);
  return core;
}

export const coreDataDir = (socket: string) => path.join(path.dirname(socket), 'data');

// NEURON's Electron binary, when it is installed (CI skips downloading it).
export const electronBinary = path.join(__dirname, '../../node_modules/electron/dist/electron');
export const hasElectron = process.platform === 'linux' && fs.existsSync(electronBinary);

export function killCores(): void {
  for (const core of running.splice(0)) core.kill('SIGKILL');
}

export function exitCode(core: ChildProcess): Promise<number | null> {
  if (core.exitCode !== null) return Promise.resolve(core.exitCode);
  return new Promise((resolve) => core.once('exit', (code) => resolve(code)));
}

export function health(socket: string): Promise<{ status: string; version: string; schemaVersion: number }> {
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

export async function waitForHealth(socket: string, timeoutMs = 5000) {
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

// Unix socket paths must stay short (about 107 bytes), so these live in the system temp dir.
export const tempSocket = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'neuron-core-')), 'core.sock');
