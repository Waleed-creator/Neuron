import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { chooseBackupDir, restoreBackup, startBackupSchedule } from './backup';
import { databasePath, localBackupDir, socketPath } from './config';
import { openDatabase } from './db';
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
  const app = buildServer({ version: NEURON_VERSION, db, backupDir: localBackupDir(), logger: { level: 'info' } });
  await app.listen({ path: socket });
  fs.chmodSync(socket, 0o600);
  const stopBackups = startBackupSchedule(db, localBackupDir(), app.log);

  // SIGTERM (systemd stop, logout, shutdown): finish requests in flight, then exit.
  let stopping = false;
  const stop = async (signal: NodeJS.Signals) => {
    if (stopping) return;
    stopping = true;
    app.log.info({ signal }, 'stopping');
    stopBackups();
    await app.close();
    db.close();
    fs.rmSync(socket, { force: true });
    process.exit(0);
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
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
