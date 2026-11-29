import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { outfile } from '../build.mjs';

const running: ChildProcess[] = [];

// Starts the bundled core the way systemd does, on a socket and a data folder of its own
// (next to the socket), never the user's real data.
export function startCore(socket: string): ChildProcess {
  const core = spawn(process.execPath, [outfile], {
    env: { ...process.env, NEURON_CORE_SOCKET: socket, NEURON_CORE_DATA: coreDataDir(socket) },
    stdio: 'ignore',
  });
  running.push(core);
  return core;
}

export const coreDataDir = (socket: string) => path.join(path.dirname(socket), 'data');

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
