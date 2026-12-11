// The page's requests to the NEURON core, handled in the main process. The session token
// stays here, in a file only this user can read: the page never sees it. Not the keychain:
// with automatic login the keychain is still locked when NEURON starts, so reading it
// would ask for a password at every boot.
const fs = require('node:fs');
const path = require('node:path');
const { ipcMain } = require('electron');
const { coreHealth, coreRequest } = require('./core-client');

// Sign in, setup and recovery each run a deliberately slow password check in the core.
const AUTH_TIMEOUT_MS = 15000;
const CORE_DOWN = { ok: false, error: 'core_down', message: 'The NEURON core is not answering. Try again in a moment.' };
const SIGNED_OUT = { ok: false, error: 'signed_out', message: 'Sign in again.' };
const pick = (input, keys) => Object.fromEntries(keys.map((key) => [key, String(input?.[key] ?? '')]));

// At login the core and NEURON start side by side: by default the core gets 10 s to answer.
function createCoreIpc({ sessionFile, log, attempts = 10, intervalMs = 1000 }) {
  let coreReady = null; // the current wait for the core, shared by everyone who asks

  function waitForCore() {
    coreReady ??= (async () => {
      for (let attempt = 1; ; attempt++) {
        const health = await coreHealth();
        if (health.ok) {
          log(`core ${health.version} is running`);
          return true;
        }
        if (attempt === attempts) {
          log(`core not reachable: ${health.error}`);
          coreReady = null; // the next ask waits again
          return false;
        }
        await new Promise((resolve) => setTimeout(resolve, intervalMs));
      }
    })();
    return coreReady;
  }

  function readToken() {
    try {
      return fs.readFileSync(sessionFile, 'utf8').trim() || null;
    } catch {
      return null;
    }
  }

  // The token is on disk before it replaces the old file, and so is the folder entry, so a
  // power cut right after sign in cannot leave the session file empty or missing.
  function saveToken(token) {
    const dir = path.dirname(sessionFile);
    const temporary = `${sessionFile}.tmp`;
    try {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      fs.rmSync(temporary, { force: true });
      const fd = fs.openSync(temporary, 'w', 0o600);
      try {
        fs.writeSync(fd, token);
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
      fs.renameSync(temporary, sessionFile);
      const dirFd = fs.openSync(dir, 'r');
      try {
        fs.fsyncSync(dirFd);
      } finally {
        fs.closeSync(dirFd);
      }
    } catch (error) {
      log('could not save the session:', error.message); // signed in until NEURON restarts
    }
  }

  const forgetToken = () => fs.rmSync(sessionFile, { force: true });

  // Setup, sign in and recovery: keeps the token, gives the page everything else.
  async function authCall(urlPath, body) {
    const res = await coreRequest('POST', urlPath, { body, timeoutMs: AUTH_TIMEOUT_MS });
    if (res.status === 0) return CORE_DOWN;
    if (res.status >= 400) return { ok: false, error: res.data?.error || 'error', message: res.data?.message || 'Something went wrong.' };
    const { token, ...rest } = res.data;
    saveToken(token);
    return { ok: true, ...rest };
  }

  // A request for the signed-in user, with this computer's session.
  async function signedInCall(urlPath, body, method = 'POST') {
    const token = readToken();
    if (!token) return SIGNED_OUT;
    const res = await coreRequest(method, urlPath, { body, token, timeoutMs: AUTH_TIMEOUT_MS });
    if (res.status === 0) return CORE_DOWN;
    if (res.status === 401 && res.data?.error === 'signed_out') {
      forgetToken();
      return SIGNED_OUT;
    }
    if (res.status >= 400) return { ok: false, error: res.data?.error || 'error', message: res.data?.message || 'Something went wrong.' };
    return { ok: true, ...(res.data || {}) };
  }

  function handleCoreRequests() {
    // What the page needs to pick its first screen.
    ipcMain.handle('core:state', async () => {
      let household = await coreRequest('GET', '/v1/household');
      if (household.status === 0) {
        // Not answering: starting at login, or restarting after a crash (systemd brings it
        // back within seconds). Wait for it rather than give up at once.
        coreReady = null;
        if (!(await waitForCore())) return { core: 'down' };
        household = await coreRequest('GET', '/v1/household');
      }
      if (household.status !== 200) return { core: 'down' };
      const token = readToken();
      if (!household.data.setUp || !token) return { core: 'up', setUp: household.data.setUp, user: null };
      const me = await coreRequest('GET', '/v1/auth/me', { token });
      if (me.status === 200 && me.data?.user) return { core: 'up', setUp: true, user: me.data.user };
      if (me.status === 401 && me.data?.error === 'signed_out') {
        forgetToken();
        return { core: 'up', setUp: true, user: null };
      }
      return { core: 'down' }; // Keep the session so Try again can resume it.
    });
    ipcMain.handle('core:setup', (_event, input) => authCall('/v1/household/setup', pick(input, ['name', 'username', 'password'])));
    ipcMain.handle('core:login', (_event, input) => authCall('/v1/auth/login', pick(input, ['username', 'password'])));
    ipcMain.handle('core:recover', (_event, input) =>
      authCall('/v1/auth/recover', pick(input, ['username', 'recoveryKey', 'newPassword'])),
    );
    ipcMain.handle('core:newRecoveryKey', (_event, input) => signedInCall('/v1/auth/recovery-key', pick(input, ['password'])));
    ipcMain.handle('core:confirmRecoveryKey', () => signedInCall('/v1/auth/recovery-key/confirm'));
    // The home's panels.
    ipcMain.handle('core:extensions', () => signedInCall('/v1/extensions', undefined, 'GET'));
    ipcMain.handle('core:system', () => signedInCall('/v1/system', undefined, 'GET'));
    ipcMain.handle('core:activity', () => signedInCall('/v1/activity', undefined, 'GET'));
    // The monthly restore test: the recovery key opens the newest backup (owner only).
    ipcMain.handle('core:testBackup', (_event, input) => signedInCall('/v1/backups/test', pick(input, ['recoveryKey'])));
    ipcMain.handle('core:sessions', () => signedInCall('/v1/auth/sessions', undefined, 'GET'));
    ipcMain.handle('core:endOtherSessions', () => signedInCall('/v1/auth/sessions/end-others'));
    // Phones: the user's paired phones, a pairing QR, removing a phone.
    ipcMain.handle('core:devices', () => signedInCall('/v1/devices', undefined, 'GET'));
    ipcMain.handle('core:pairDevice', () => signedInCall('/v1/devices/pairing'));
    ipcMain.handle('core:removeDevice', (_event, id) =>
      signedInCall(`/v1/devices/${encodeURIComponent(String(id ?? ''))}`, undefined, 'DELETE'),
    );
    ipcMain.handle('core:logout', async () => {
      const token = readToken();
      if (token) await coreRequest('POST', '/v1/auth/logout', { token });
      forgetToken();
      return { ok: true };
    });
  }

  return { waitForCore, handleCoreRequests };
}

module.exports = { createCoreIpc };
