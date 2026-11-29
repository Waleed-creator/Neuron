import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { databasePath, socketPath } from './config';
import { openDatabase } from './db';
import { buildServer } from './server';

// Set from package.json when the core is bundled (core/build.mjs).
declare const NEURON_VERSION: string;

// A socket file left behind by a core that died is removed. If a live core answers on it,
// this one stops: two cores must never serve the same data.
function claimSocket(socket: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (!fs.existsSync(socket)) return resolve();
    const probe = net.connect(socket);
    probe.once('connect', () => {
      probe.destroy();
      reject(new Error(`another NEURON core is already running on ${socket}`));
    });
    probe.once('error', () => {
      fs.rmSync(socket, { force: true });
      resolve();
    });
  });
}

async function main(): Promise<void> {
  const socket = socketPath();
  fs.mkdirSync(path.dirname(socket), { recursive: true, mode: 0o700 });
  await claimSocket(socket);

  // Opened only once this core owns the socket, so a second core never touches the data.
  const db = openDatabase(databasePath());
  const app = buildServer({ version: NEURON_VERSION, db, logger: { level: 'info' } });
  await app.listen({ path: socket });
  fs.chmodSync(socket, 0o600);

  // SIGTERM (systemd stop, logout, shutdown): finish requests in flight, then exit.
  let stopping = false;
  const stop = async (signal: NodeJS.Signals) => {
    if (stopping) return;
    stopping = true;
    app.log.info({ signal }, 'stopping');
    await app.close();
    db.close();
    fs.rmSync(socket, { force: true });
    process.exit(0);
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

main().catch((error: unknown) => {
  console.error(`NEURON core: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
