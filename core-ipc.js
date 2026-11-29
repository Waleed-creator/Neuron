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

  function saveToken(token) {
    try {
      fs.mkdirSync(path.dirname(sessionFile), { recursive: true, mode: 0o700 });
      fs.writeFileSync(`${sessionFile}.tmp`, token, { mode: 0o600 });
      fs.renameSync(`${sessionFile}.tmp`, sessionFile);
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
      if (me.status === 401) forgetToken(); // expired or signed out elsewhere
      return { core: 'up', setUp: true, user: me.status === 200 ? me.data.user : null };
    });
    ipcMain.handle('core:setup', (_event, input) => authCall('/v1/household/setup', pick(input, ['name', 'username', 'password'])));
    ipcMain.handle('core:login', (_event, input) => authCall('/v1/auth/login', pick(input, ['username', 'password'])));
    ipcMain.handle('core:recover', (_event, input) =>
      authCall('/v1/auth/recover', pick(input, ['username', 'recoveryKey', 'newPassword'])),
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
