// End-to-end test of NEURON's sign-in flow: the real core bundle, the real preload and
// core-ipc.js, and the built page in a hidden window, all in a temporary folder of their
// own. Nothing touches the user's NEURON. Run with `npm run e2e` (needs the Electron binary).
const { app, BrowserWindow, ipcMain, nativeTheme } = require('electron');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const https = require('node:https');
const os = require('node:os');
const path = require('node:path');
const tls = require('node:tls');
const repo = path.resolve(__dirname, '../..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'neuron-e2e-'));
fs.mkdirSync(path.join(work, 'shots'));
const socket = path.join(work, 'core.sock');
process.env.NEURON_CORE_SOCKET = socket;
const sessionFile = path.join(work, 'session');
app.setPath('userData', path.join(work, 'profile'));
app.disableHardwareAcceleration();
// WebGL from Chromium's software renderer, so the start-up screen's orb is really drawn.
app.commandLine.appendSwitch('enable-unsafe-swiftshader');
const { createCoreIpc } = require(path.join(repo, 'core-ipc.js'));
const { coreRequest } = require(path.join(repo, 'core-client.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) failed++; };

let core;
// Phones: a free port on 127.0.0.1 only, and no change to this computer's systemd settings (linger).
const coreEnv = { ELECTRON_RUN_AS_NODE: '1', NEURON_CORE_DATA: path.join(work, 'data'), NEURON_HUB_PORT: '0', NEURON_HUB_HOST: '127.0.0.1', NEURON_CORE_LINGER: '0' };
const startCore = () => { core = spawn(process.execPath, [path.join(repo, 'core/dist/neuron-core.js')], { env: { ...process.env, ...coreEnv }, stdio: 'ignore' }); };

// The fingerprint of the key the core's TLS server on port shows (what a phone pins).
const fingerprintAt = (port) => new Promise((resolve, reject) => {
  const socket = tls.connect({ host: '127.0.0.1', port, rejectUnauthorized: false }, () => {
    const key = new crypto.X509Certificate(socket.getPeerCertificate().raw).publicKey;
    socket.end();
    resolve(crypto.createHash('sha256').update(key.export({ type: 'spki', format: 'der' })).digest('base64url'));
  });
  socket.on('error', reject);
});
// A phone pairing with a key of its own over HTTPS; resolves the HTTP status.
const phonePairs = (port, code, name) => new Promise((resolve) => {
  const publicKey = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  const req = https.request({ host: '127.0.0.1', port, method: 'POST', path: '/v1/devices/pair', rejectUnauthorized: false, headers: { 'content-type': 'application/json' } }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
  req.on('error', () => resolve(0));
  req.end(JSON.stringify({ code, name, platform: 'android', publicKey }));
});

app.whenReady().then(async () => {
  // The computer's light or dark setting, as the page sees it: Dark, unless a check changes it.
  nativeTheme.themeSource = 'dark';
  startCore();
  createCoreIpc({ sessionFile, log: (...a) => console.log('  [neuron]', ...a), attempts: 20, intervalMs: 250 }).handleCoreRequests();
  // As main.js says to a page that is ready in a window on screen: it comes up at once.
  ipcMain.on('neuron:ready', (event) => event.sender.send('neuron:shown'));
  const win = new BrowserWindow({ width: 1600, height: 900, show: false, webPreferences: { offscreen: true, sandbox: true, contextIsolation: true, preload: path.join(repo, 'preload.js') } });
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code);
  // The text on screen: not that of a screen put together behind the start-up screen (App.tsx).
  const bodyText = () => js("[...document.querySelectorAll('#root > :not(.screens.behind)')].map((e) => e.innerText).join('\\n')");
  // Case does not matter: some labels are upper case through CSS, which innerText follows.
  const until = async (text, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { if ((await bodyText()).toLowerCase().includes(text.toLowerCase())) return true; await wait(150); } return false; };
  // Waits up to 3 s for the button: after a request its label comes back with an animation.
  const click = async (text) => {
    const end = Date.now() + 3000;
    do {
      if (await js(`(() => { const e = [...document.querySelectorAll('button,.chk')].find(e => e.textContent.trim() === ${JSON.stringify(text)}); if (!e) return false; e.click(); return true; })()`)) return true;
      await wait(100);
    } while (Date.now() < end);
    return false;
  };
  const fill = async (label, value) => { const ok = await js(`(() => { const l = [...document.querySelectorAll('.field label')].find(l => l.textContent.trim() === ${JSON.stringify(label)}); if (!l) return false; l.parentElement.querySelector('input').focus(); return true; })()`); if (ok) { wc.insertText(value); await wait(80); } return ok; };
  const onHome = async (ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await js("!!document.querySelector('.screens:not(.behind) .home .holo')")) return true; await wait(150); } return false; };
  const ringNode = async (label) => { if (!(await js("!!document.querySelector('.ring')"))) await js("document.querySelector('.holo').click()"); await wait(450); return click(label); };
  const shot = async (name) => { await wait(1200); fs.writeFileSync(path.join(work, 'shots', name), (await wc.capturePage()).toPNG()); };
  const open = async () => { await win.loadFile(path.join(repo, 'renderer-dist/index.html')); };

  await open();
  const opened = Date.now();
  check(await until('Securing your session'), 'start shows "Securing your session" first');
  // Once it has come up (main.tsx), well within its 2 s.
  await wait(900); fs.writeFileSync(path.join(work, 'shots', '0-loading.png'), (await wc.capturePage()).toPNG());
  // The orb is drawn: the middle of its box is bright, not the dark background behind it.
  const orbMiddle = await js("(r => r && { x: Math.round(r.x + r.width / 2) - 4, y: Math.round(r.y + r.height / 2) - 4, width: 8, height: 8 })(document.querySelector('.securing canvas.orb')?.getBoundingClientRect())");
  const orbPixels = orbMiddle ? (await wc.capturePage(orbMiddle)).toBitmap() : Buffer.alloc(0);
  const orbLight = orbPixels.length ? orbPixels.reduce((sum, v, i) => (i % 4 === 3 ? sum : sum + v), 0) / (orbPixels.length * 3 / 4) : 0;
  check(orbLight > 80, `the start-up screen shows NEURON's orb (brightness ${Math.round(orbLight)} in its middle)`);
  const circuits = () => js("document.querySelector('canvas.cosmos').toDataURL()");
  const firstCircuits = await circuits();
  check(await until('Get Started'), 'first run shows Welcome');
  check(await js("!!document.querySelector('.welcome .orblogo canvas.orb') && !document.querySelector('svg.logo')"), "Welcome's logo is NEURON's orb");
  await shot('0-welcome.png');
  check(Date.now() - opened >= 2000, `the start-up screen stays at least 2 s (${Date.now() - opened} ms)`);
  await open(); await until('Securing your session');
  check((await circuits()) === firstCircuits, 'the background circuits are the same at every start');
  await until('Get Started');
  await click('Get Started →'); check(await until('Set up NEURON'), 'Get Started opens setup'); await shot('1-setup.png');

  await click('Create owner account'); await wait(300);
  check((await bodyText()).includes('Enter your name'), 'empty setup form shows field errors');
  await fill('Your name', 'Waleed'); await fill('Username', 'Waleed'); await fill('Password', 'correct horse 1!'); await fill('Confirm password', 'correct horse 1!');
  await click('Create owner account');
  check(await until('Save your recovery key'), 'setup shows the recovery key'); await shot('2-key.png');
  const firstKey = await js("document.querySelector('.rkey')?.textContent || ''");
  check(/^([0-9A-Z]{4}-){5}[0-9A-Z]{4}$/.test(firstKey), `recovery key looks right (${firstKey})`);

  // NEURON closes (power cut) before the key is marked saved: it must ask for a new key.
  await open();
  check(await until('Make a new recovery key') && (await bodyText()).includes('was not saved'), 'a key never marked saved asks for a new one at start');
  await shot('7-unsaved.png');
  await click('Not now'); check(await onHome(), '"Not now" goes on to the home');
  await open(); check(await until('Make a new recovery key'), 'and it asks again at the next start');
  await fill('Password', 'not the password'); await click('Make a new key');
  check(await until('Wrong password.'), 'a new key needs the right password');
  await fill('Password', 'correct horse 1!'); await click('Make a new key');
  check(await until('Your new recovery key'), 'the right password shows a new key');
  let key = await js("document.querySelector('.rkey')?.textContent || ''");
  check(key && key !== firstKey, 'the new key differs from the unsaved one');

  await click('Continue'); await wait(300);
  check((await bodyText()).includes('Save the key first'), 'Continue is refused until the key is marked saved');
  await click('I have saved my recovery key somewhere safe'); await click('Continue');
  check(await onHome(), 'saving the key ends on the home'); await shot('3-home.png');
  check(!(await js("!!document.querySelector('.topbar')")) && !(await bodyText()).includes('NEURON'), 'the home shows the core alone, no top bar');
  // At start the home is put together behind the start-up screen, whose orb is in the home's
  // place and size, and comes in as that screen goes after 2 s (App.tsx).
  await open(); const reopened = Date.now();
  const orbBoxes = "JSON.stringify(['.securing canvas.orb', '.screens.behind .home .holo canvas.orb'].map((s) => document.querySelector(s)?.getBoundingClientRect()).map((r) => r && [r.x, r.y, r.width, r.height]))";
  let boxes = [null, null];
  for (const end = Date.now() + 1500; Date.now() < end && !(boxes[0] && boxes[1]); await wait(50)) boxes = JSON.parse(await js(orbBoxes));
  check(Boolean(boxes[0] && boxes[1]), 'at start the home is put together behind the start-up screen');
  check(Boolean(boxes[0]) && JSON.stringify(boxes[0]) === JSON.stringify(boxes[1]), `the start-up screen's orb is in the home's place and size (${JSON.stringify(boxes)})`);
  check(await onHome() && Date.now() - reopened >= 2000 && !(await bodyText()).includes('Make a new recovery key'), 'once saved, start goes straight to the home, after the start-up screen');

  // The home: the core opens the ring, a node opens its panel, Esc goes back.
  // From here the page behaves as on the focused desktop: a hidden window never has the
  // system's focus, so :focus-visible would not match; DevTools' focus emulation stands in.
  wc.debugger.attach(); await wc.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true });
  check(await js("document.activeElement?.classList.contains('holo')"), 'the core has the keyboard when the home appears');
  // The home tells the main process whether something is open on it (the wallpaper waits).
  const homeSays = []; ipcMain.on('neuron:home-clear', (_event, clear) => homeSays.push(clear));
  // The core's orb is lit: brighter than it is at rest (styles.css .holo .orb).
  const orbLit = "(h => +(getComputedStyle(h.querySelector('.orb')).filter.match(/brightness\\(([\\d.]+)\\)/) || [])[1] > 1.1)";
  // The middle of the core's sphere: only the orb is drawn there, nothing shows through.
  const orbBox = () => js("(r => ({ x: Math.round(r.x + r.width / 2) - 20, y: Math.round(r.y + r.height / 2) - 20, width: 40, height: 40 }))(document.querySelector('.holo .orb').getBoundingClientRect())");
  const press = (keyCode, char) => { wc.sendInputEvent({ type: 'keyDown', keyCode }); if (char) wc.sendInputEvent({ type: 'char', keyCode: char }); wc.sendInputEvent({ type: 'keyUp', keyCode }); };
  const clickCore = async () => { const r = JSON.parse(await js("JSON.stringify(document.querySelector('.holo').getBoundingClientRect())")); const x = Math.round(r.x + r.width / 2), y = Math.round(r.y + r.height / 2); wc.sendInputEvent({ type: 'mouseMove', x, y }); wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 }); wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 }); };
  // Opened from the keyboard: the first node has the keyboard, lit without a box around it.
  press('Space', ' '); await wait(450);
  check(await js("document.querySelectorAll('.ring .node').length") === 7, 'Space on the core opens the ring with its 7 nodes');
  check(await js("(n => n?.classList.contains('node') && n.matches(':focus-visible') && getComputedStyle(n).outlineStyle === 'none' && getComputedStyle(n.querySelector('.ni')).borderTopColor === 'rgb(94, 230, 245)')(document.activeElement)"), 'opened from the keyboard, the first node has the keyboard, lit without a box');
  check(await js(`${orbLit}(document.querySelector('.holo'))`), 'the core stays lit while the ring is open');
  await js("document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}))"); await wait(400);
  check(!(await js("!!document.querySelector('.ring')")) && (await js("document.activeElement?.classList.contains('holo')")), 'Esc closes the ring and gives the keyboard back to the core');
  check(homeSays.join() === 'false,true', `the home tells NEURON when the ring opens and when it is clear again (${homeSays.join()})`);
  // Opened with the mouse: no node is lit; an arrow key moves onto the first one.
  await clickCore(); await wait(450);
  check(await js("document.activeElement?.classList.contains('ring') && getComputedStyle(document.activeElement).outlineStyle === 'none' && !document.querySelector('.ring .node:focus')"), 'opened with the mouse, no node is lit'); await shot('9-ring.png');
  await js("document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowRight', bubbles: true}))"); await wait(100);
  check(await js("document.activeElement === document.querySelector('.ring .node')"), 'an arrow key then moves onto the first node');
  // A NEURON that was hidden for a while (another window over it) still animates the ring
  // open: the page's clock must stay the browser's, or the nodes pop in at once.
  await js("document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}))"); await wait(400);
  wc.send('neuron:visibility', 'hidden'); await wait(1500); wc.send('neuron:visibility', 'visible'); await wait(300);
  await js("window.__fade = []; (function sample() { const n = document.querySelector('.ring .node'); if (n) window.__fade.push(+getComputedStyle(n).opacity); if (window.__fade.length < 150) setTimeout(sample, 4); })()");
  await clickCore(); await wait(800);
  check(await js("window.__fade.some((o) => o > 0.05 && o < 0.95)"), 'after NEURON was hidden, the ring still opens with its animation (nodes do not pop in)');
  await ringNode('Settings');
  check(await until('Account') && (await bodyText()).includes('waleed'), 'Settings shows the account'); await shot('8-settings.png');
  // Looks: System at first, following the computer's light or dark setting; Light and Dark stay
  // whatever the computer says. Each change recolours everything at once and is kept; the orb stays cyan.
  const themeButtons = () => js("[...document.querySelectorAll('.themes .theme')].map(b => b.textContent + (b.getAttribute('aria-pressed') === 'true' ? '*' : '')).join()");
  const looks = (theme, background) => js(`document.documentElement.dataset.theme === '${theme}' && getComputedStyle(document.body).backgroundColor === '${background}'`);
  const dark = 'rgb(7, 11, 18)', light = 'rgb(188, 204, 215)';
  // The orb's average colour (the bitmap is blue, green, red, alpha).
  const orbColour = async () => {
    const px = (await wc.capturePage(await orbBox())).toBitmap(), sum = [0, 0, 0];
    for (let i = 0; i < px.length; i += 4) for (let c = 0; c < 3; c++) sum[c] += px[i + c];
    const [b, g, r] = sum.map((v) => Math.round(v / (px.length / 4)));
    return { r, g, b };
  };
  const cyan = (orb) => orb.b > orb.r + 30;
  const toldMain = []; ipcMain.on('neuron:theme', (_event, theme) => toldMain.push(theme));
  const darkOrb = await orbColour();
  check((await themeButtons()) === 'System*,Light,Dark' && (await looks('dark', dark)) && cyan(darkOrb), `Settings offers System, Light and Dark, System chosen at first; on a dark computer NEURON is Dark and the orb cyan (${JSON.stringify(darkOrb)})`);
  nativeTheme.themeSource = 'light'; await wait(500);
  const lightOrb = await orbColour();
  check((await looks('light', light)) && cyan(lightOrb) && toldMain.join() === 'light', `when the computer turns light, NEURON turns Light at once, the orb still cyan, and tells the main process (${JSON.stringify(lightOrb)})`); await shot('8-settings-light.png');
  nativeTheme.themeSource = 'dark'; await wait(500);
  check((await looks('dark', dark)) && toldMain.join() === 'light,dark', 'and Dark again when the computer turns dark');
  await click('Light'); await wait(300);
  check((await looks('light', light)) && (await themeButtons()) === 'System,Light*,Dark' && toldMain.join() === 'light,dark,light', 'choosing Light turns NEURON Light on a dark computer');
  await open(); check(await onHome() && (await looks('light', light)) && toldMain.join() === 'light,dark,light,light', 'Light is kept when NEURON opens again, and the main process is told at start');
  await ringNode('Settings'); await until('Account');
  check((await themeButtons()) === 'System,Light*,Dark', 'and Settings shows Light chosen');
  await click('Dark'); await wait(300);
  nativeTheme.themeSource = 'light'; await wait(500);
  check((await looks('dark', dark)) && (await themeButtons()) === 'System,Light,Dark*' && toldMain.join() === 'light,dark,light,light,dark', 'Dark stays Dark when the computer turns light');
  await click('System'); await wait(300);
  check((await looks('light', light)) && (await themeButtons()) === 'System*,Light,Dark' && toldMain.join() === 'light,dark,light,light,dark,light', 'choosing System follows the computer again');
  nativeTheme.themeSource = 'dark'; await wait(500);
  check((await looks('dark', dark)) && toldMain.join() === 'light,dark,light,light,dark,light,dark', 'and keeps following it');
  await js("document.dispatchEvent(new KeyboardEvent('keydown'))"); await js("document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}))"); await wait(400);
  check(!(await js("!!document.querySelector('.panel')")) && (await js("!!document.querySelector('.ring')")), 'Esc closes the panel and shows the ring again');
  // Security: a new key at any time.
  await ringNode('Security'); await until('Recovery key');
  await click('Make a new recovery key'); check(await until('will stop working'), 'Security can make a new key');
  await fill('Password', 'correct horse 1!'); await click('Make a new key'); await until('Your new recovery key');
  const settingsKey = await js("document.querySelector('.rkey')?.textContent || ''");
  check(settingsKey && settingsKey !== key, 'Security made a different key');
  key = settingsKey;
  await click('I have saved my recovery key somewhere safe'); await click('Continue'); check(await onHome(), 'and returns to the home');

  // Security lists the sessions; a sign-in from elsewhere can be ended from here.
  const elsewhere = (await coreRequest('POST', '/v1/auth/login', { body: { username: 'waleed', password: 'correct horse 1!' }, timeoutMs: 15000 })).data.token;
  await ringNode('Security'); await until('Where you are signed in');
  check(await until('Another sign-in') && (await bodyText()).includes('This computer'), 'Security lists this computer and the other sign-in'); await shot('12-security.png');
  await click('Sign out of the other session');
  check(await until('Signed out of 1 other session.'), 'Security signs out the other session');
  check((await coreRequest('GET', '/v1/auth/me', { token: elsewhere })).status === 401, 'the other session no longer works');
  check(!(await bodyText()).includes('Another sign-in'), 'and the list shows only this computer');
  // System: the core and its backups.
  await js("document.querySelector('.panel .x').click()"); await wait(400);
  await ringNode('System');
  check(await until('Schema') && await until('None yet') && (await bodyText()).includes(path.join(work, 'data', 'backups')), 'System shows the core and where backups go'); await shot('10-system.png');
  check((await bodyText()).includes('locked with your recovery key') && !(await bodyText()).includes('not locked yet'), 'a saved recovery key locks the backups, and System says so');
  // Activity: the audit log, newest first.
  await js("document.querySelector('.panel .x').click()"); await wait(400);
  await ringNode('Activity');
  await until('Household set up');
  const feed = await bodyText(), newer = feed.indexOf('Signed out other sessions'), older = feed.indexOf('Household set up');
  check(newer >= 0 && older > newer, 'Activity shows the audit log, newest first'); await shot('11-activity.png');
  // Devices: a pairing code; the phone that uses it shows at once and can be removed.
  await js("document.querySelector('.panel .x').click()"); await wait(400);
  await ringNode('Devices');
  check(await until('No phone is paired yet'), 'Devices says no phone is paired yet');
  await click('Show a pairing code');
  check(await until('It works once') && (await js("!!document.querySelector('.pair svg.qr path')")), 'Devices shows a pairing QR that works once'); await shot('14-devices.png');
  // The picture cannot be read back here: the phone gets its code from the same bridge the button uses.
  const qr = new URL(await js('window.neuron.core.pairDevice().then(r => r.qr)')).searchParams, hubPort = Number(qr.get('port'));
  check((await fingerprintAt(hubPort)) === qr.get('fp'), 'the QR carries the fingerprint of the key the core serves');
  check((await phonePairs(hubPort, qr.get('code'), 'Pixel 7')) === 201, 'a phone pairs over HTTPS with the code');
  check(await until('Pixel 7 is paired.') && await until('not connected yet'), 'Devices shows the phone at once'); await shot('15-paired.png');
  await click('Remove'); check(await until('It stops working at once'), 'Remove asks first');
  await click('Yes, remove');
  check(await until('Pixel 7 was removed') && await until('No phone is paired yet'), 'Devices removes the phone');
  check(await fingerprintAt(hubPort).then(() => false, () => true), 'with no phone left, the core stops listening on the network');
  // Ctrl+K: find any node by typing; Enter opens it, Esc closes only the palette.
  const esc = () => js("document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}))");
  const palette = () => js("!!document.querySelector('.pal')");
  await js("document.dispatchEvent(new KeyboardEvent('keydown', {key: 'k', ctrlKey: true, bubbles: true}))"); await wait(300);
  check(await js("!!document.activeElement?.closest('.pal') && document.querySelectorAll('.pal [role=option]').length === 7"), 'Ctrl+K opens the palette with every node, ready to type');
  await wc.insertText('back'); await wait(200);
  check(await js("[...document.querySelectorAll('.pal [role=option]')].map(e => e.textContent).join()") === 'System', 'typing "back" finds System by its keywords'); await shot('13-palette.png');
  await js("document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true}))"); await wait(500);
  check(!(await palette()) && (await js("document.querySelector('.panel h2')?.textContent")) === 'System', 'Enter opens the System panel');
  await js("document.dispatchEvent(new KeyboardEvent('keydown', {key: 'k', ctrlKey: true, bubbles: true}))"); await wait(300); await wc.insertText('zzz');
  check(await until('Nothing matches'), 'a search with no match says so');
  await esc(); await wait(400);
  check(!(await palette()) && (await js("!!document.querySelector('.panel')")) && (await js("!!document.activeElement?.matches('.panel .x')")), 'Esc closes only the palette and gives the keyboard back');
  await js("document.querySelector('.panel .x').click()"); await wait(400);
  await js("document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}))"); await wait(400);

  // The monthly restore test. The first backup comes a minute after the core starts; the
  // owner opens it with the recovery key, and NEURON's own data stays as it was.
  const backupDir = path.join(work, 'data', 'backups'), madeBy = Date.now() + 90000;
  while (!(fs.existsSync(backupDir) && fs.readdirSync(backupDir).some((f) => f.endsWith('.db.enc'))) && Date.now() < madeBy) await wait(500);
  const dataBefore = fs.readdirSync(path.join(work, 'data')).sort().join();
  await ringNode('System');
  check(await until('Test the newest backup') && await until('No backup has been tested in the last 30 days'), 'with a backup made, System asks the owner to test it');
  await click('Test the newest backup'); await fill('Recovery key', 'AAAA-BBBB-CCCC-DDDD-EEEE-FFFF'); await click('Test');
  check(await until('Wrong recovery key', 30000), 'a wrong recovery key is refused');
  await js("document.querySelector('.panel .field input').select()"); wc.insertText(key); await wait(80); await click('Test');
  check(await until('Passed: the newest backup opened and checked out', 30000) && await until('passed') && !(await bodyText()).includes('Never'), 'the right key passes the test, and System shows when it ran and how long it took'); await shot('16-restore-test.png');
  check(!(await bodyText()).includes('No backup has been tested'), 'and stops asking for one');
  check(fs.readdirSync(path.join(work, 'data')).sort().join() === dataBefore, "the test leaves NEURON's data folder as it was");
  await js("document.querySelector('.panel .x').click()"); await wait(400);
  await js("document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}))"); await wait(400);

  const mode = fs.statSync(sessionFile).mode & 0o777;
  check(mode === 0o600, `session file is private (${mode.toString(8)})`);
  const token = fs.readFileSync(sessionFile, 'utf8');
  const pageSees = await js('JSON.stringify({ls: {...localStorage}, keys: Object.keys(window.neuron), core: Object.keys(window.neuron.core)})');
  check(!pageSees.includes(token), `the page never sees the token: ${pageSees}`);

  await open(); check(await onHome() && !(await bodyText()).includes('Sign in'), 'reopening goes straight to the home');

  await ringNode('Sign out');
  check(await until('Forgot password?'), 'sign out shows sign in'); check(!fs.existsSync(sessionFile), 'sign out deletes the session file');
  await open(); check(await until('Forgot password?'), 'after sign out, reopening asks to sign in');

  await fill('Username', 'waleed'); await fill('Password', 'wrong password');
  await click('Sign in'); check(await until('Wrong username or password.'), 'wrong password is refused with a message'); await shot('4-wrong.png');
  await fill('Password', 'correct horse 1!'); await click('Sign in');
  check(await onHome(), 'right password signs in');

  await ringNode('Sign out'); await until('Forgot password?');
  await click('Forgot password?'); check(await until('Reset your password'), 'forgot password opens reset');
  await fill('Username', 'waleed'); await fill('Recovery key', key.toLowerCase().replace(/-/g, ' ')); await fill('New password', 'a brand new pass 2'); await fill('Confirm new password', 'a brand new pass 2');
  await click('Reset password'); check(await until('Your new recovery key'), 'reset with the key shows a new key'); await shot('5-newkey.png');
  const newKey = await js("document.querySelector('.rkey')?.textContent || ''");
  check(newKey && newKey !== key, 'the new key differs from the old one');
  await click('I have saved my recovery key somewhere safe'); await click('Continue'); check(await onHome(), 'reset ends signed in');
  // Idle CPU: 8 s without input and every loop of the home stands still.
  const running = () => js("document.getAnimations().filter(a => a.playState === 'running').length");
  // The core's orb runs on WebGL, not as an animation: it moves when the middle of its sphere
  // looks different 300 ms later.
  const orbMoves = async () => {
    const box = await orbBox();
    const before = (await wc.capturePage(box)).toBitmap(); await wait(300);
    return !before.equals((await wc.capturePage(box)).toBitmap());
  };
  // A script's click() is not input to lib/idle.ts; a pointer move is, as with a real mouse.
  await js("window.dispatchEvent(new PointerEvent('pointermove'))"); await wait(200);
  check(await orbMoves(), 'the home moves while in use');
  await wait(9000);
  check((await running()) === 0 && !(await orbMoves()) && (await js("document.documentElement.classList.contains('neuron-idle')")), 'after 8 s without input no animation runs on the home');
  // The same after NEURON was covered by other windows and shown again.
  await js("window.dispatchEvent(new PointerEvent('pointermove'))"); await wait(200);
  wc.send('neuron:visibility', 'hidden'); await wait(300); wc.send('neuron:visibility', 'visible'); await wait(300);
  check(await orbMoves(), 'shown again, the home moves');
  await wait(9000);
  check((await running()) === 0 && !(await orbMoves()), 'and after 8 s without input it stands still again');
  // Idle CPU, counted the way the screen sees it: the idle home draws no new frame at all.
  // The background's packets glide to a stop in about 1.6 s after the 8 s, so wait for that.
  await wait(2000);
  let paints = 0; const onPaint = () => paints++; wc.on('paint', onPaint); await wait(3000); wc.off('paint', onPaint);
  check(paints === 0, `the idle home draws no frames (${paints} in 3 s)`);
  // Keyboard focus on the core: its orb lights up, no hard outline around it. The mouse is
  // away from the core first, since the mouse over it lights it too.
  // (Focus is emulated since the home appeared, see above.)
  wc.sendInputEvent({ type: 'mouseMove', x: 5, y: 5 });
  wc.sendInputEvent({ type: 'keyDown', keyCode: 'Shift' }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'Shift' });
  await js("(h => { h.blur(); h.focus() })(document.querySelector('.holo'))"); await wait(400);
  check(await js(`(h => h.matches(':focus-visible') && getComputedStyle(h).outlineStyle === 'none' && ${orbLit}(h))(document.querySelector('.holo'))`), 'keyboard focus lights the core up instead of drawing an outline'); await shot('14-focus.png');

  core.kill('SIGKILL'); await wait(300); fs.rmSync(socket, { force: true });
  await open(); check(await until("NEURON's core is not answering", 20000), 'core down shows its screen'); await shot('6-down.png');
  startCore(); await click('Try again'); check(await onHome(20000), 'Try again finds the core and the saved session');

  core.kill('SIGTERM');
  console.log(`\nscreenshots: ${path.join(work, 'shots')}`);
  console.log(failed ? `${failed} FAILED` : 'ALL PASSED');
  app.exit(failed ? 1 : 0);
});
