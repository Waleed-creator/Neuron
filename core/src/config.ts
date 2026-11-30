import os from 'node:os';
import path from 'node:path';

// The core listens on a Unix socket in the user's runtime directory, which only this
// user can open (0700). NEURON_CORE_SOCKET overrides it, for tests.
export function socketPath(env: NodeJS.ProcessEnv = process.env): string {
  if (env.NEURON_CORE_SOCKET) return env.NEURON_CORE_SOCKET;
  if (!env.XDG_RUNTIME_DIR) throw new Error('XDG_RUNTIME_DIR is not set');
  return path.join(env.XDG_RUNTIME_DIR, 'neuron', 'core.sock');
}

// The core's data (database, backups) lives in its own private folder under the user's
// data directory. NEURON_CORE_DATA overrides it, for tests.
export function dataDir(env: NodeJS.ProcessEnv = process.env): string {
  if (env.NEURON_CORE_DATA) return env.NEURON_CORE_DATA;
  const base = env.XDG_DATA_HOME || path.join(env.HOME || os.homedir(), '.local', 'share');
  return path.join(base, 'neuron', 'core');
}

export const databasePath = (env: NodeJS.ProcessEnv = process.env) => path.join(dataDir(env), 'neuron.db');

// Backups when no other folder is chosen, or the chosen one's disk is not mounted.
export const localBackupDir = (env: NodeJS.ProcessEnv = process.env) => path.join(dataDir(env), 'backups');
