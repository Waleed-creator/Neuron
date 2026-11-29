import path from 'node:path';

// The core listens on a Unix socket in the user's runtime directory, which only this
// user can open (0700). NEURON_CORE_SOCKET overrides it, for tests.
export function socketPath(env: NodeJS.ProcessEnv = process.env): string {
  if (env.NEURON_CORE_SOCKET) return env.NEURON_CORE_SOCKET;
  if (!env.XDG_RUNTIME_DIR) throw new Error('XDG_RUNTIME_DIR is not set');
  return path.join(env.XDG_RUNTIME_DIR, 'neuron', 'core.sock');
}
