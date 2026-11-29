// Talks to the NEURON core (systemd user unit neuron-core) over its Unix socket.
const http = require('node:http');
const path = require('node:path');

// Keep in sync with core/src/config.ts (a test checks both give the same path).
function coreSocketPath(env = process.env) {
  if (env.NEURON_CORE_SOCKET) return env.NEURON_CORE_SOCKET;
  if (!env.XDG_RUNTIME_DIR) return null;
  return path.join(env.XDG_RUNTIME_DIR, 'neuron', 'core.sock');
}

// One request to the core. Never throws and never waits longer than timeoutMs: a core that
// is down, restarting or stuck must not take the desktop with it.
// Resolves { status, data } when the core answered, or { status: 0, error } when it did not.
function coreRequest(method, urlPath, { body, token, socket = coreSocketPath(), timeoutMs = 2000 } = {}) {
  return new Promise((resolve) => {
    if (!socket) return resolve({ status: 0, error: 'XDG_RUNTIME_DIR is not set' });
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const headers = {};
    if (payload !== undefined) headers['content-type'] = 'application/json';
    if (token) headers.authorization = `Bearer ${token}`;
    const req = http.request({ socketPath: socket, method, path: urlPath, headers, timeout: timeoutMs }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => (text += chunk));
      res.on('end', () => {
        if (!text) return resolve({ status: res.statusCode, data: null });
        try {
          resolve({ status: res.statusCode, data: JSON.parse(text) });
        } catch {
          resolve({ status: 0, error: 'unreadable answer' });
        }
      });
    });
    req.on('timeout', () => req.destroy(new Error(`no answer within ${timeoutMs} ms`)));
    req.on('error', (error) => resolve({ status: 0, error: error.code || error.message }));
    req.end(payload);
  });
}

// Asks the core for its health: { ok: true, version } or { ok: false, error }.
async function coreHealth(options = {}) {
  const res = await coreRequest('GET', '/v1/health', options);
  if (res.status === 200 && res.data?.status === 'ok') return { ok: true, version: res.data.version };
  return { ok: false, error: res.error || `unexpected answer (HTTP ${res.status})` };
}

module.exports = { coreSocketPath, coreRequest, coreHealth };
