import { execFile } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import type { FastifyBaseLogger } from 'fastify';
import { chooseBackupDir, restoreBackup, startBackupSchedule } from './backup';
import { databasePath, dataDir, localBackupDir, socketPath } from './config';
import { openDatabase } from './db';
import { networkNeeded } from './devices';
import { createHubListener } from './hub-listener';
import { HUB_PORT } from './network';
import { buildServer } from './server';

// Set from package.json when the core is bundled (core/build.mjs).
declare const NEURON_VERSION: string;

// Whether a live core answers on the socket (a file left by a core that died does not).
function coreIsRunning(socket: string): Promise<boolean> {
  return new Promise((resolve) => {
    if (!fs.existsSync(socket)) return resolve(false);
    const probe = net.connect(socket);
    probe.once('connect', () => {
      probe.destroy();
      resolve(true);
    });
    probe.once('error', () => resolve(false));
  });
}

async function serve(): Promise<void> {
  const socket = socketPath();
  fs.mkdirSync(path.dirname(socket), { recursive: true, mode: 0o700 });
  // Two cores must never serve the same data: stop if one is already running, otherwise
  // remove the socket file a core that died may have left.
  if (await coreIsRunning(socket)) throw new Error(`another NEURON core is already running on ${socket}`);
  fs.rmSync(socket, { force: true });

  // Opened only once this core owns the socket, so a second core never touches the data.
  const db = openDatabase(databasePath());
  const startedAt = Date.now();
  // NEURON_HUB_PORT and NEURON_HUB_HOST (tests: port 0, 127.0.0.1) and NEURON_CORE_LINGER=0
  // keep test cores off the real port and the real systemd settings.
  const network = createHubListener({
    db,
    version: NEURON_VERSION,
    startedAt,
    backupDir: localBackupDir(),
    tlsDir: path.join(dataDir(), 'tls'),
    port: process.env.NEURON_HUB_PORT === undefined ? HUB_PORT : Number(process.env.NEURON_HUB_PORT),
    host: process.env.NEURON_HUB_HOST,
    logger: { level: 'info' },
    onOpen: () => keepRunningAfterLogout(app.log),
  });
  const app = buildServer({ version: NEURON_VERSION, db, backupDir: localBackupDir(), logger: { level: 'info' }, startedAt, network });
  await app.listen({ path: socket });
  fs.chmodSync(socket, 0o600);
  const stopBackups = startBackupSchedule(db, localBackupDir(), app.log);
  // Phones paired before this start can reach the Hub again.
  if (networkNeeded(db)) network.open().catch((error: unknown) => app.log.error({ err: error }, 'could not listen for phones'));

  // SIGTERM (systemd stop, logout, shutdown): finish requests in flight, then exit.
  let stopping = false;
  const stop = async (signal: NodeJS.Signals) => {
    if (stopping) return;
    stopping = true;
    app.log.info({ signal }, 'stopping');
    stopBackups();
    await network.close();
    await app.close();
    db.close();
    fs.rmSync(socket, { force: true });
    process.exit(0);
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

// Phones reach the Hub while nobody is logged in to this computer only if systemd keeps this
// user's services running after logout (linger, decision 9). systemd lets a user turn it on
// for themselves; it stays on.
function keepRunningAfterLogout(log: FastifyBaseLogger): void {
  if (process.platform !== 'linux' || process.env.NEURON_CORE_LINGER === '0') return;
  execFile('loginctl', ['enable-linger'], (error) => {
    if (error) log.warn({ err: error }, 'could not keep the core running after logout (loginctl enable-linger)');
    else log.info('the core keeps running after logout (linger)');
  });
}

// neuron-core restore <backup file>: replaces the database with a backup.
async function restore(backupFile: string | undefined): Promise<void> {
  if (!backupFile) throw new Error('usage: neuron-core restore <backup file>');
  if (await coreIsRunning(socketPath())) {
    throw new Error('the core is running: stop it first with "systemctl --user stop neuron-core"');
  }
  restoreBackup(path.resolve(backupFile), databasePath());
  console.log(`Restored ${backupFile}. The replaced database was kept as ${databasePath()}.before-restore`);
}

// neuron-core set-backup-dir <folder>: backups go to <folder>/NEURON-backups from the next
// one on (the running core reads the setting before each backup).
async function setBackupDir(folder: string | undefined): Promise<void> {
  if (!folder) throw new Error('usage: neuron-core set-backup-dir <folder>');
  const db = openDatabase(databasePath());
  try {
    console.log(`Backups will go to ${chooseBackupDir(db, folder)}`);
  } finally {
    db.close();
  }
}

const commands: Record<string, (argument?: string) => Promise<void>> = { restore, 'set-backup-dir': setBackupDir };
const [command, argument] = process.argv.slice(2);
const run =
  command === undefined
    ? serve()
    : commands[command]
      ? commands[command](argument)
      : Promise.reject(new Error(`unknown command "${command}"`));
run.catch((error: unknown) => {
  console.error(`NEURON core: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
