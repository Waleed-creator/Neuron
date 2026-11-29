// Talks to the NEURON core (systemd user unit neuron-core) over its Unix socket.
const http = require('node:http');
const path = require('node:path');

// Keep in sync with core/src/config.ts (a test checks both give the same path).
function coreSocketPath(env = process.env) {
  if (env.NEURON_CORE_SOCKET) return env.NEURON_CORE_SOCKET;
  if (!env.XDG_RUNTIME_DIR) return null;
  return path.join(env.XDG_RUNTIME_DIR, 'neuron', 'core.sock');
}

// Asks the core for its health. Never throws and never waits longer than timeoutMs:
// a core that is down, restarting or stuck must not take the desktop with it.
function coreHealth({ socket = coreSocketPath(), timeoutMs = 2000 } = {}) {
  return new Promise((resolve) => {
    if (!socket) return resolve({ ok: false, error: 'XDG_RUNTIME_DIR is not set' });
    const req = http.get({ socketPath: socket, path: '/v1/health', timeout: timeoutMs }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => (body += chunk));
      res.on('end', () => {
        try {
          const data = JSON.parse(body);
          if (res.statusCode === 200 && data.status === 'ok') resolve({ ok: true, version: data.version });
          else resolve({ ok: false, error: `unexpected answer (HTTP ${res.statusCode})` });
        } catch {
          resolve({ ok: false, error: 'unreadable answer' });
        }
      });
    });
    req.on('timeout', () => req.destroy(new Error(`no answer within ${timeoutMs} ms`)));
    req.on('error', (error) => resolve({ ok: false, error: error.code || error.message }));
  });
}

module.exports = { coreSocketPath, coreHealth };
