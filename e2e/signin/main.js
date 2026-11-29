// End-to-end test of NEURON's sign-in flow: the real core bundle, the real preload and
// core-ipc.js, and the built page in a hidden window, all in a temporary folder of their
// own. Nothing touches the user's NEURON. Run with `npm run e2e` (needs the Electron binary).
const { app, BrowserWindow } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const repo = path.resolve(__dirname, '../..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'neuron-e2e-'));
fs.mkdirSync(path.join(work, 'shots'));
const socket = path.join(work, 'core.sock');
process.env.NEURON_CORE_SOCKET = socket;
const sessionFile = path.join(work, 'session');
app.setPath('userData', path.join(work, 'profile'));
app.disableHardwareAcceleration();
const { createCoreIpc } = require(path.join(repo, 'core-ipc.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) failed++; };

let core;
const startCore = () => { core = spawn(process.execPath, [path.join(repo, 'core/dist/neuron-core.js')], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', NEURON_CORE_DATA: path.join(work, 'data') }, stdio: 'ignore' }); };

app.whenReady().then(async () => {
  startCore();
  createCoreIpc({ sessionFile, log: (...a) => console.log('  [neuron]', ...a), attempts: 20, intervalMs: 250 }).handleCoreRequests();
  const win = new BrowserWindow({ width: 1600, height: 900, show: false, webPreferences: { offscreen: true, sandbox: true, contextIsolation: true, preload: path.join(repo, 'preload.js') } });
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code);
  const bodyText = () => js('document.body.innerText');
  const until = async (text, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { if ((await bodyText()).includes(text)) return true; await wait(150); } return false; };
  const click = (text) => js(`(() => { const e = [...document.querySelectorAll('button,.chk')].find(e => e.textContent.trim() === ${JSON.stringify(text)}); if (!e) return false; e.click(); return true; })()`);
  const fill = async (label, value) => { const ok = await js(`(() => { const l = [...document.querySelectorAll('.field label')].find(l => l.textContent.trim() === ${JSON.stringify(label)}); if (!l) return false; l.parentElement.querySelector('input').focus(); return true; })()`); if (ok) { wc.insertText(value); await wait(80); } return ok; };
  const shot = async (name) => { await wait(1200); fs.writeFileSync(path.join(work, 'shots', name), (await wc.capturePage()).toPNG()); };
  const open = async () => { await win.loadFile(path.join(repo, 'renderer-dist/index.html')); };

  await open();
  check(await until('Get Started'), 'first run shows Welcome');
  await click('Get Started →'); check(await until('Set up NEURON'), 'Get Started opens setup'); await shot('1-setup.png');

  await click('Create owner account'); await wait(300);
  check((await bodyText()).includes('Enter your name'), 'empty setup form shows field errors');
  await fill('Your name', 'Waleed'); await fill('Username', 'Waleed'); await fill('Password', 'correct horse 1!'); await fill('Confirm password', 'correct horse 1!');
  await click('Create owner account');
  check(await until('Save your recovery key'), 'setup shows the recovery key'); await shot('2-key.png');
  const key = await js("document.querySelector('.rkey')?.textContent || ''");
  check(/^([0-9A-Z]{4}-){5}[0-9A-Z]{4}$/.test(key), `recovery key looks right (${key})`);
  await click('Continue'); await wait(300);
  check((await bodyText()).includes('Save the key first'), 'Continue is refused until the key is marked saved');
  await click('I have saved my recovery key somewhere safe'); await click('Continue');
  check(await until('Waleed'), 'setup ends on the dashboard with the name'); await shot('3-dash.png');

  const mode = fs.statSync(sessionFile).mode & 0o777;
  check(mode === 0o600, `session file is private (${mode.toString(8)})`);
  const token = fs.readFileSync(sessionFile, 'utf8');
  const pageSees = await js('JSON.stringify({ls: {...localStorage}, keys: Object.keys(window.neuron), core: Object.keys(window.neuron.core)})');
  check(!pageSees.includes(token), `the page never sees the token: ${pageSees}`);

  await open(); check(await until('Waleed') && !(await bodyText()).includes('Sign in'), 'reopening goes straight to the dashboard');

  await js("document.querySelector('button[title=\"Sign out\"]').click()");
  check(await until('Forgot password?'), 'sign out shows sign in'); check(!fs.existsSync(sessionFile), 'sign out deletes the session file');
  await open(); check(await until('Forgot password?'), 'after sign out, reopening asks to sign in');

  await fill('Username', 'waleed'); await fill('Password', 'wrong password');
  await click('Sign in'); check(await until('Wrong username or password.'), 'wrong password is refused with a message'); await shot('4-wrong.png');
  await fill('Password', 'correct horse 1!'); await click('Sign in');
  check(await until('Waleed') && (await bodyText()).includes('Ask NEURON'), 'right password signs in');

  await js("document.querySelector('button[title=\"Sign out\"]').click()"); await until('Forgot password?');
  await click('Forgot password?'); check(await until('Reset your password'), 'forgot password opens reset');
  await fill('Username', 'waleed'); await fill('Recovery key', key.toLowerCase().replace(/-/g, ' ')); await fill('New password', 'a brand new pass 2'); await fill('Confirm new password', 'a brand new pass 2');
  await click('Reset password'); check(await until('Your new recovery key'), 'reset with the key shows a new key'); await shot('5-newkey.png');
  const newKey = await js("document.querySelector('.rkey')?.textContent || ''");
  check(newKey && newKey !== key, 'the new key differs from the old one');
  await click('I have saved my recovery key somewhere safe'); await click('Continue'); check(await until('Ask NEURON'), 'reset ends signed in');

  core.kill('SIGKILL'); await wait(300); fs.rmSync(socket, { force: true });
  await open(); check(await until("NEURON's core is not answering", 20000), 'core down shows its screen'); await shot('6-down.png');
  startCore(); await click('Try again'); check(await until('Ask NEURON', 20000), 'Try again finds the core and the saved session');

  core.kill('SIGTERM');
  console.log(`\nscreenshots: ${path.join(work, 'shots')}`);
  console.log(failed ? `${failed} FAILED` : 'ALL PASSED');
  app.exit(failed ? 1 : 0);
});
