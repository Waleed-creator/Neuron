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
// The graphics card draws WebGL, as for the user: only there is the home's avatar 3D
// (src/lib/webgl.ts). The loading avatar uses the same images on either renderer.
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
  const openTool = async label => {
    if (!await js("!!document.querySelector('.phase-master .master')")) {
      await waitFor("!document.querySelector('.holo').disabled",10000);
      await js("document.querySelector('.holo').click()");
    }
    if (['Settings','Security','Sign out','Lock screen'].includes(label)) {
      await js("document.querySelector('.account-menu > button').click()");
      return click(label);
    }
    await js("document.querySelector('.master-nav button').click()");
    return js(`(() => { const b=[...document.querySelectorAll('.tool-link')].find(b=>b.querySelector('b').textContent===${JSON.stringify(label)}); b?.click(); return !!b; })()`);
  };
  const shot = async (name) => { await wait(1200); fs.writeFileSync(path.join(work, 'shots', name), (await wc.capturePage()).toPNG()); };
  const open = async () => { await win.loadFile(path.join(repo, 'renderer-dist/index.html')); };

  await open();
  const opened = Date.now();
  check(await until('Securing your session'), 'start shows "Securing your session" first');
  // Once it has come up (main.tsx), well within its 2 s.
  await wait(900); fs.writeFileSync(path.join(work, 'shots', '0-loading.png'), (await wc.capturePage()).toPNG());
  check(await js("Array.from(document.querySelectorAll('.loading-avatar img'), i => i.complete && i.naturalWidth > 0).filter(Boolean).length === 2"), 'both loading avatar layers are decoded');
  check(await js("getComputedStyle(document.querySelector('.loading-eyes')).animationName === 'loading-eye-glow'"), 'both eyes share a pulse');
  const circuits = () => js("document.querySelector('canvas.cosmos').toDataURL()");
  const firstCircuits = await circuits();
  check(await until('Get Started'), 'first run shows Welcome');
  check(await js("document.querySelector('.welcome img.app-logo')?.naturalWidth > 0"), "Welcome shows the NEURON app icon");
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
  check(await js("!document.querySelector('.topbar,.master') && [...document.querySelectorAll('.master-prepared')].every(e=>e.inert && e.getBoundingClientRect().right<=0)"), 'the home shows the core alone, no top bar');
  // A slow canvas reveal used to leave only the grid after Home's poster appeared.
  for (const theme of ['light', 'dark']) {
    nativeTheme.themeSource = theme;
    await open();
    const reopened = Date.now();
    const centers = "['.loading-avatar', '.screens.behind .desktop-avatar'].map(s => { const r = document.querySelector(s)?.getBoundingClientRect(); return r && [r.x+r.width/2, r.y+r.height/2]; })";
    let boxes = [null, null];
    for (const end = Date.now() + 1500; Date.now() < end && !(boxes[0] && boxes[1]); await wait(40)) boxes = await js(centers);
    check(Boolean(boxes[0] && boxes[1]) && JSON.stringify(boxes[0]) === JSON.stringify(boxes[1]), `${theme}: the loading and Home faces share a center`);
    const prepared = js(`new Promise(resolve => {
      const host = document.querySelector('.desktop-avatar');
      if (!host) return resolve(false);
      const watcher = new MutationObserver(() => {
        const view = host.querySelector('model-viewer');
        if (!view) return;
        watcher.disconnect();
        view.reveal = 'manual';
        view.addEventListener('load', () => resolve(true), {once:true});
      });
      watcher.observe(host, {childList:true});
      setTimeout(() => { watcher.disconnect(); resolve(false); }, 12000);
    })`);
    // Count fine edges on the visible face. A plain background or bare grid
    // has few adjacent pixels with a strong change in brightness.
    let paints = 0, empty = 0;
    const sample = (_event, _dirty, image) => {
      const {width, height} = image.getSize();
      const patch = image.crop({x:Math.floor(width/2)-32, y:Math.floor(height/2)-32, width:64, height:64}).toBitmap();
      let edges = 0;
      for (let y=0; y<64; y++) for (let x=1; x<64; x++) {
        const green = 4*(64*y+x)+1;
        if (Math.abs(patch[green]-patch[green-4]) > 12) edges++;
      }
      paints++;
      if (edges < 64*63*.055) empty++;
    };
    await wait(850);
    wc.on('paint',sample);
    check(await prepared, `${theme}: the 3D model loads with its canvas reveal delayed`);
    await wait(180);
    check(await js("getComputedStyle(document.querySelector('.desktop-avatar img')).visibility === 'visible'"), `${theme}: the poster survives load while the canvas is hidden`);
    await js("document.querySelector('model-viewer')?.dismissPoster()");
    for (const end = Date.now()+5000; Date.now()<end && !(await js("!!document.querySelector('.desktop-avatar.ready')")); ) await wait(50);
    await wait(120);
    wc.off('paint',sample);
    check(await js("!!document.querySelector('.desktop-avatar.ready model-viewer')"), `${theme}: the ready canvas replaces the poster`);
    check(paints > 4 && empty === 0, `${theme}: the face stays visible from splash through 3D (${empty} blank of ${paints} paints)`);
    check(await onHome() && Date.now()-reopened >= 2000 && !(await bodyText()).includes('Make a new recovery key'), `${theme}: the saved session opens Home after the splash`);
  }

  // Home keeps its renderer through the master transition and feature navigation.
  // From here the page behaves as on the focused desktop: a hidden window never has the
  // system's focus, so :focus-visible would not match; DevTools' focus emulation stands in.
  wc.debugger.attach(); await wc.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true });
  check(await js("document.activeElement?.classList.contains('holo')"), 'the core has the keyboard when the home appears');
  const avatarBounds = () => js("document.querySelector('.desktop-avatar').getBoundingClientRect().toJSON()");
  // The home tells the main process whether something is open on it (the wallpaper waits).
  const homeSays = []; ipcMain.on('neuron:home-clear', (_event, clear) => homeSays.push(clear));
  // The interactive avatar has a visible focus and open state.
  const avatarLit = "(h => getComputedStyle(h.querySelector('.desktop-avatar')).filter === 'brightness(1.04)')";
  // The head holds still. Sample the moving inner edge of the scanner, over the opaque face.
  const avatarBox = () => js(`(() => {
    const r = document.querySelector('.holo .desktop-avatar').getBoundingClientRect();
    return { x: Math.round(r.x + r.width * .53), y: Math.round(r.y + r.height * .39),
      width: Math.round(r.width * .08), height: Math.round(r.height * .08) };
  })()`);
  const press = (keyCode, char) => { wc.sendInputEvent({ type: 'keyDown', keyCode }); if (char) wc.sendInputEvent({ type: 'char', keyCode: char }); wc.sendInputEvent({ type: 'keyUp', keyCode }); };
  const clickCore = async (fractionX = .5, fractionY = .5) => {
    const r = await avatarBounds();
    const x = Math.round(r.x + r.width * fractionX), y = Math.round(r.y + r.height * fractionY);
    wc.sendInputEvent({ type: 'mouseMove', x, y });
    wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
    wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 });
  };
  const waitFor = async (condition, ms = 3000) => {
    const end = Date.now() + ms;
    do {
      if (await js(condition)) return true;
      await wait(80);
    } while (Date.now() < end);
    return false;
  };
  const hasClip = name => waitFor(`document.querySelector('.desktop-avatar.ready model-viewer')?.animationName === ${JSON.stringify(name)}`, 10000);
  const renderer = await js("(gl => gl ? gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL) : 'no WebGL')(document.createElement('canvas').getContext('webgl'))");
  check(!/swiftshader|llvmpipe|softpipe|software/i.test(renderer), `a graphics card draws WebGL, so the home shows the 3D avatar (${renderer})`);
  check(await hasClip('Idle'), 'the bundled V3 model loads and plays Idle');
  check(await waitFor("document.querySelector('.master-prepared')?.inert && document.querySelector('.master-prepared').getBoundingClientRect().right <= 0 && document.activeElement === document.querySelector('.holo')"), 'the prepared tool page stays outside Home and leaves focus on the avatar');
  press('Space',' ');
  check(await waitFor("!!document.querySelector('.master')"), 'Space opens My Tools');
  check(await hasClip('Active'), 'Transform reaches Active');
  check(await js("document.querySelector('.holo').disabled"), 'avatar cannot reopen or dismiss the master');
  await js("document.querySelector('.holo').click()");
  check(await js("document.querySelectorAll('.master').length === 1"), 'repeat click keeps one master');
  const closeMaster = () => js("document.querySelector('[aria-label=\"Close Master Window\"]').click()");
  // A native close after the idle timeout delivers no pointer or key event to the page.
  await js("document.documentElement.classList.add('neuron-idle')");
  wc.send('neuron:master-closed');
  check(await waitFor("!!document.querySelector('.phase-home .holo:focus')",10000), 'Return reaches Home and restores keyboard focus');
  check(homeSays.join() === 'false,true', 'wallpaper waits through opening and Return');
  await js("document.querySelector('.holo').click()");
  await wait(55); await closeMaster();
  check(await waitFor("!!document.querySelector('.phase-home .holo:not(:disabled)')",5000),'closing during Transform releases the avatar even with no new pointer input');
  await js("document.documentElement.classList.remove('neuron-idle')");
  for (const [width,height] of [[320,568],[568,320],[1366,768],[1920,1080],[3440,1440]]) {
    await wc.debugger.sendCommand('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
    await js("document.querySelector('.holo').click()");
    await wait(450);
    check(await js("document.querySelector('.master-scroll').scrollWidth <= document.querySelector('.master-scroll').clientWidth + 1 && document.querySelector('.master-bar').scrollWidth <= innerWidth"), `master fits ${width}x${height}`);
    await closeMaster(); await waitFor("!!document.querySelector('.phase-home')",10000);
  }
  await wc.debugger.sendCommand('Emulation.clearDeviceMetricsOverride');
  await wait(300);
  for(const x of [.12,.88]){
    await clickCore(x); await wait(150);
    check(await js("!document.querySelector('.master')"),'empty space leaves the master closed');
  }
  const matchingHits = await js(`(() => {
    const button = document.querySelector('.holo');
    const view = button.querySelector('model-viewer');
    const rect = view.getBoundingClientRect();
    for (const row of [.2, .35, .5, .65, .8]) {
      for (let column = 0; column < 40; column++) {
        const x = rect.x + (column + .5) * rect.width / 40, y = rect.y + row * rect.height;
        button.dispatchEvent(new PointerEvent('pointermove', {bubbles:true, pointerType:'mouse', clientX:x, clientY:y}));
        if (button.classList.contains('over-avatar') !== (view.positionAndNormalFromPoint(x, y) !== null)) return false;
      }
    }
    return true;
  })()`);
  check(matchingHits, 'hover matches the 3D click target across the edges of the face');
  const face = await avatarBounds();
  wc.sendInputEvent({ type: 'mouseMove', x: Math.round(face.x + face.width / 2), y: Math.round(face.y + face.height / 2) });
  check(await waitFor(`document.querySelector('.holo.over-avatar') && !document.querySelector('.master') && ${avatarLit}(document.querySelector('.holo'))`),
    'hover adds only the soft highlight and leaves the menu closed');
  await clickCore(); await wait(450);
  check(await js("!!document.querySelector('.master') && !document.querySelector('.over-avatar')"), 'hover clears while working in the master');
  await shot('9-master.png');
  await click('Explore'); await click('Featured');
  check(await until('Backup Summary') && !(await bodyText()).includes('Runtime Inspector'), 'Featured filters the extension catalog');
  await click('All'); await js("document.querySelector('.catalog-search').focus()"); await wc.insertText('runtime');
  check(await until('Runtime Inspector') && !(await bodyText()).includes('Backup Summary'), 'catalog search includes uninstalled extensions');
  wc.selectAll(); await wc.insertText('backup'); await click('Install & Enable'); await click('Manage');
  check(await until('Backup Summary') && await until('Enabled'), 'installed tool appears in Manage');
  await click('Disable'); await click('My Tools');
  check(!(await bodyText()).includes('Backup Summary'), 'disabled tool leaves My Tools');
  await click('Manage'); await click('Enable'); await openTool('Backup Summary');
  check(await until('Backups kept'),'enabled extension displays real Hub fields');
  const extensionsDir=path.join(work,'data','extensions');
  fs.mkdirSync(extensionsDir,{recursive:true});
  const [firstTool]=JSON.parse(fs.readFileSync(path.join(repo,'neuron/assets/tools/catalog.json'),'utf8'));
  fs.writeFileSync(path.join(extensionsDir,firstTool.id+'.json'),JSON.stringify({...firstTool,version:2,fields:['lastBackup']}));
  await click('Manage');
  check(await until('Update to v2'),'the Hub publishes an independent compatible extension update');
  await click('Update to v2');
  await openTool('Backup Summary');
  check(await until('Last backup') && !(await bodyText()).includes('Backups kept'),'updating changes the installed feature without an app upgrade');
  await click('Manage'); await click('Uninstall');
  check(await until('No extensions installed.'),'extension uninstalls independently');
  await closeMaster(); await waitFor("!!document.querySelector('.phase-home')",10000);
  await js("window.dispatchEvent(new PointerEvent('pointermove'))");
  const gridSample = () => js(`(() => {
    const grid = document.querySelector('.home-grid');
    const sample = document.createElement('canvas');
    sample.width = sample.height = 96;
    const ctx = sample.getContext('2d');
    const patch = x => {
      ctx.clearRect(0,0,96,96);
      ctx.drawImage(grid,x,Math.floor(grid.height*.45),96,96,0,0,96,96);
      return sample.toDataURL();
    };
    return {edge:patch(0), nearHead:patch(Math.floor(grid.width*.6))};
  })()`);
  const gridBefore = await gridSample();
  await wait(650);
  const gridAfter = await gridSample();
  check(gridBefore.edge === gridAfter.edge && gridBefore.nearHead !== gridAfter.nearHead &&
    await js("!document.querySelector('canvas.cosmos')"), 'only the grid near the floating head moves on Home');
  const heights = [];
  for (const until = Date.now() + 5150; Date.now() < until; await wait(100)) heights.push((await avatarBounds()).top);
  const travel = Math.max(...heights) - Math.min(...heights);
  check(travel > 5.8 && travel <= 6.1, 'the whole avatar travels six pixels vertically over a five-second cycle');
  wc.send('neuron:visibility', 'hidden'); await wait(250); wc.send('neuron:visibility', 'visible'); await wait(250);
  await openTool('Settings');
  check(await until('Account') && (await bodyText()).includes('waleed'), 'Settings shows the account'); await shot('8-settings.png');
  // Looks: System at first, following the computer's light or dark setting; Light and Dark stay
  // whatever the computer says. Each change recolours everything at once and is kept; the avatar uses the matching materials.
  const themeButtons = () => js("[...document.querySelectorAll('.themes .theme')].map(b => b.textContent + (b.getAttribute('aria-pressed') === 'true' ? '*' : '')).join()");
  const looks = (theme, background) => js(`document.documentElement.dataset.theme === '${theme}' && getComputedStyle(document.body).backgroundColor === '${background}'`);
  const dark = 'rgb(37, 57, 66)', light = 'rgb(185, 197, 202)';
  const variant = () => js("document.querySelector('model-viewer')?.variantName");
  const toldMain = []; ipcMain.on('neuron:theme', (_event, theme) => toldMain.push(theme));
  // A change reaches the page when it is free: wait for it rather than a fixed time.
  const eventually = async (test, ms = 3000) => { const end = Date.now() + ms; do { if (await test()) return true; await wait(80); } while (Date.now() < end); return false; };
  check((await themeButtons()) === 'System*,Light,Dark' && (await looks('dark', dark)) && (await variant()) === 'Dark', 'the avatar follows the initial dark System theme');
  nativeTheme.themeSource = 'light';
  check(await eventually(async () => (await looks('light', light)) && (await variant()) === 'Light' && toldMain.join() === 'light'), 'a System theme change switches the avatar to its Light materials'); await shot('8-settings-light.png');
  nativeTheme.themeSource = 'dark';
  check(await eventually(async () => (await looks('dark', dark)) && (await variant()) === 'Dark' && toldMain.join() === 'light,dark'), 'and Dark again when the computer turns dark');
  await click('Light');
  check(await eventually(async () => (await looks('light', light)) && (await themeButtons()) === 'System,Light*,Dark' && toldMain.join() === 'light,dark,light'), 'choosing Light turns NEURON Light on a dark computer');
  await open(); check(await onHome() && (await eventually(async () => (await looks('light', light)) && toldMain.join() === 'light,dark,light,light')), 'Light is kept when NEURON opens again, and the main process is told at start');
  await openTool('Settings'); await until('Account');
  check((await themeButtons()) === 'System,Light*,Dark', 'and Settings shows Light chosen');
  await click('Dark'); await eventually(() => looks('dark', dark));
  // Nothing may change here, so this one waits a fixed time.
  nativeTheme.themeSource = 'light'; await wait(500);
  check((await looks('dark', dark)) && (await themeButtons()) === 'System,Light,Dark*' && toldMain.join() === 'light,dark,light,light,dark', 'Dark stays Dark when the computer turns light');
  await click('System');
  check(await eventually(async () => (await looks('light', light)) && (await themeButtons()) === 'System*,Light,Dark' && toldMain.join() === 'light,dark,light,light,dark,light'), 'choosing System follows the computer again');
  nativeTheme.themeSource = 'dark';
  check(await eventually(async () => (await looks('dark', dark)) && toldMain.join() === 'light,dark,light,light,dark,light,dark'), 'and keeps following it');
  await js("document.dispatchEvent(new KeyboardEvent('keydown'))"); await js("document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}))"); await wait(400);
  check(await waitFor("!document.querySelector('.pbody') && !!document.querySelector('.master')"), 'Esc returns from the tool to My Tools');
  // Security lists the sessions; a sign-in from elsewhere can be ended from here.
  const elsewhere = (await coreRequest('POST', '/v1/auth/login', { body: { username: 'waleed', password: 'correct horse 1!' }, timeoutMs: 15000 })).data.token;
  await openTool('Security'); await until('Where you are signed in');
  check(await until('Another sign-in') && (await bodyText()).includes('This computer'), 'Security lists this computer and the other sign-in'); await shot('12-security.png');
  await click('Sign out of the other session');
  check(await until('Signed out of 1 other session.'), 'Security signs out the other session');
  check((await coreRequest('GET', '/v1/auth/me', { token: elsewhere })).status === 401, 'the other session no longer works');
  check(await eventually(async () => {
    const text = await bodyText();
    return text.includes('This computer') && !text.includes('Another sign-in');
  }), 'and the list shows only this computer');
  // System: the core and its backups.
  await js("document.querySelector('.tool-back').click()"); await wait(400);
  await openTool('System');
  check(await until('Schema') && await until('Last backup') && (await bodyText()).includes(path.join(work, 'data', 'backups')), 'System shows the core and where backups go'); await shot('10-system.png');
  check((await bodyText()).includes('locked with your recovery key') && !(await bodyText()).includes('not locked yet'), 'a saved recovery key locks the backups, and System says so');
  // Activity: the audit log, newest first.
  await js("document.querySelector('.tool-back').click()"); await wait(400);
  await openTool('Activity');
  await until('Household set up');
  const feed = await bodyText(), newer = feed.indexOf('Signed out other sessions'), older = feed.indexOf('Household set up');
  check(newer >= 0 && older > newer, 'Activity shows the audit log, newest first'); await shot('11-activity.png');
  // Devices: a pairing code; the phone that uses it shows at once and can be removed.
  await js("document.querySelector('.tool-back').click()"); await wait(400);
  await openTool('Devices');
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
  // After the real pairing checks, hold one response across multiple one-second ticks.
  ipcMain.removeHandler('core:devices');
  ipcMain.removeHandler('core:pairDevice');
  ipcMain.removeHandler('core:removeDevice');
  ipcMain.handle('core:pairDevice', () => ({
    ok: true, qr: 'test-only', expiresAt: new Date(Date.now()+60000).toISOString(),
    hub: {addresses: ['127.0.0.1'], port: hubPort},
  }));
  for (const theme of ['light','dark']) {
    nativeTheme.themeSource = theme;
    await waitFor("document.documentElement.dataset.theme === '"+theme+"'");
    let release, finishRead, requests = 0, removed = false;
    const held = new Promise(resolve => { release = resolve; });
    const stale = new Promise(resolve => { finishRead = resolve; });
    const phone = {id:'phone', name:'Test phone', platform:'android', status:'active', pairedAt:'2020-01-01T00:00:00Z', lastSeenAt:null};
    ipcMain.handle('core:removeDevice', (_event,id) => {
      removed = id === phone.id;
      return {ok:removed};
    });
    ipcMain.handle('core:devices', async () => {
      const read = ++requests;
      const devices = removed ? [] : [phone];
      if (read === 1) await held;
      if (read === 2) await stale;
      return {ok:true, devices, network:null};
    });
    await click('Show a pairing code');
    await until('It works once');
    const countdown = () => js("document.querySelector('.pair b')?.textContent");
    const before = await countdown();
    await eventually(() => requests > 0);
    await wait(1250);
    check(requests === 1 && before !== await countdown(), theme+' QR countdown continues with one slow list request ('+requests+' sent)');
    release();
    check(await eventually(() => requests > 1), theme+' Devices resumes polling after the slow response');
    // Freeze the second read at its old data. Hiding the code stops the timer,
    // so only the manual refresh can fetch the post-removal list.
    await click('Hide the code');
    await click('Remove');
    await click('Yes, remove');
    const queued = await until('Test phone was removed', 2000) && requests === 2;
    finishRead();
    check(queued && await until('No phone is paired yet', 2000) && requests === 3,
      theme+' removing a phone during polling queues one fresh list and discards the stale reply');
    ipcMain.removeHandler('core:removeDevice');
    ipcMain.removeHandler('core:devices');
  }
  ipcMain.removeHandler('core:pairDevice');
  // Ctrl+K: find any node by typing; Enter opens it, Esc closes only the palette.
  const esc = () => js("document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}))");
  const palette = () => js("!!document.querySelector('.pal')");
  await js("document.dispatchEvent(new KeyboardEvent('keydown', {key: 'k', ctrlKey: true, bubbles: true}))"); await wait(300);
  check(await js("!!document.activeElement?.closest('.pal') && document.querySelectorAll('.pal [role=option]').length === 7"), 'Ctrl+K opens the palette with every node, ready to type');
  await wc.debugger.sendCommand('Emulation.setDeviceMetricsOverride',{width:568,height:320,deviceScaleFactor:1,mobile:false});
  for (const theme of ['light','dark']) {
    nativeTheme.themeSource = theme;
    await waitFor("document.documentElement.dataset.theme === '"+theme+"'");
    for (const [key,edge] of [['ArrowUp','last'],['ArrowDown','first']]) {
      await js("document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'"+key+"',bubbles:true}))");
      check(await waitFor(`(() => {
        const list=document.querySelector('#pal-list'), item=list.querySelector('[aria-selected=true]');
        const box=list.getBoundingClientRect(), row=item.getBoundingClientRect();
        return item===list.${edge}ElementChild && row.top>=box.top-1 && row.bottom<=box.bottom+1;
      })()`,800), theme+' Ctrl+K keeps the '+edge+' keyboard choice in view');
    }
  }
  await wc.debugger.sendCommand('Emulation.clearDeviceMetricsOverride');
  await wc.insertText('back'); await wait(200);
  check(await js("[...document.querySelectorAll('.pal [role=option]')].map(e => e.textContent).join()") === 'System', 'typing "back" finds System by its keywords'); await shot('13-palette.png');
  await js("document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true}))"); await wait(500);
  check(!(await palette()) && (await js("document.querySelector('.work-area h2')?.textContent")) === 'System', 'Enter opens the System panel');
  await js("document.querySelector('.tool-back').focus(); document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {key: 'k', ctrlKey: true, bubbles: true}))"); await wait(300); await wc.insertText('zzz');
  check(await until('Nothing matches'), 'a search with no match says so');
  await esc(); await wait(400);
  check(!(await palette()) && (await js("!!document.querySelector('.pbody')")) && (await js("!!document.activeElement?.matches('.tool-back')")), 'Esc closes only the palette and gives the keyboard back');
  await js("document.querySelector('.tool-back').click()"); await wait(400);
  await js("document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}))"); await wait(400);

  // The monthly restore test. The first backup comes a minute after the core starts; the
  // owner opens it with the recovery key, and NEURON's own data stays as it was.
  const backupDir = path.join(work, 'data', 'backups'), madeBy = Date.now() + 90000;
  while (!(fs.existsSync(backupDir) && fs.readdirSync(backupDir).some((f) => f.endsWith('.db.enc'))) && Date.now() < madeBy) await wait(500);
  const dataBefore = fs.readdirSync(path.join(work, 'data')).sort().join();
  await openTool('System');
  check(await until('Test the newest backup') && await until('No backup has been tested in the last 30 days'), 'with a backup made, System asks the owner to test it');
  await click('Test the newest backup'); await fill('Recovery key', 'AAAA-BBBB-CCCC-DDDD-EEEE-FFFF'); await click('Test');
  check(await until('Wrong recovery key', 30000), 'a wrong recovery key is refused');
  await js("document.querySelector('.pbody .field input').select()"); wc.insertText(key); await wait(80); await click('Test');
  check(await until('Passed: the newest backup opened and checked out', 30000) && await eventually(async () => !(await bodyText()).includes('Never') && (await bodyText()).includes('passed')), 'the right key passes the test, and System shows when it ran and how long it took'); await shot('16-restore-test.png');
  check(!(await bodyText()).includes('No backup has been tested'), 'and stops asking for one');
  check(fs.readdirSync(path.join(work, 'data')).sort().join() === dataBefore, "the test leaves NEURON's data folder as it was");
  await js("document.querySelector('.tool-back').click()"); await wait(400);
  await js("document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}))"); await wait(400);

  // Security: a new key at any time.
  await openTool('Security'); await until('Recovery key');
  await click('Make a new recovery key'); check(await until('will stop working'), 'Security can make a new key');
  await fill('Password', 'correct horse 1!'); await click('Make a new key'); await until('Your new recovery key');
  const settingsKey = await js("document.querySelector('.rkey')?.textContent || ''");
  check(settingsKey && settingsKey !== key, 'Security made a different key');
  key = settingsKey;
  await click('I have saved my recovery key somewhere safe'); await click('Continue'); check(await onHome(), 'and returns to the home');

  const mode = fs.statSync(sessionFile).mode & 0o777;
  check(mode === 0o600, `session file is private (${mode.toString(8)})`);
  const token = fs.readFileSync(sessionFile, 'utf8');
  const pageSees = await js('JSON.stringify({ls: {...localStorage}, keys: Object.keys(window.neuron), core: Object.keys(window.neuron.core)})');
  check(!pageSees.includes(token), `the page never sees the token: ${pageSees}`);

  await open(); check(await onHome() && !(await bodyText()).includes('Sign in'), 'reopening goes straight to the home');

  await openTool('Sign out');
  check(await until('Forgot password?'), 'sign out shows sign in'); check(!fs.existsSync(sessionFile), 'sign out deletes the session file');
  await open(); check(await until('Forgot password?'), 'after sign out, reopening asks to sign in');

  await fill('Username', 'waleed'); await fill('Password', 'wrong password');
  await click('Sign in'); check(await until('Wrong username or password.'), 'wrong password is refused with a message'); await shot('4-wrong.png');
  await fill('Password', 'correct horse 1!'); await click('Sign in');
  check(await onHome(), 'right password signs in');

  await openTool('Sign out'); await until('Forgot password?');
  await click('Forgot password?'); check(await until('Reset your password'), 'forgot password opens reset');
  await fill('Username', 'waleed'); await fill('Recovery key', key.toLowerCase().replace(/-/g, ' ')); await fill('New password', 'a brand new pass 2'); await fill('Confirm new password', 'a brand new pass 2');
  await click('Reset password'); check(await until('Your new recovery key'), 'reset with the key shows a new key'); await shot('5-newkey.png');
  const newKey = await js("document.querySelector('.rkey')?.textContent || ''");
  check(newKey && newKey !== key, 'the new key differs from the old one');
  await click('I have saved my recovery key somewhere safe'); await click('Continue'); check(await onHome(), 'reset ends signed in');
  // Idle CPU: 8 s without input and every loop of the home stands still.
  const running = () => js("document.getAnimations().filter(a => a.playState === 'running').length");
  // The face is rendered on WebGL; sample its pixels while the idle clip plays.
  const avatarMoves = async () => {
    const box = await avatarBox();
    const before = (await wc.capturePage(box)).toBitmap();
    const end = Date.now() + 1500;
    do {
      await wait(180);
      if (!before.equals((await wc.capturePage(box)).toBitmap())) return true;
    } while (Date.now() < end);
    return false;
  };
  // A script's click() is not input to lib/idle.ts; a pointer move is, as with a real mouse.
  await js("window.dispatchEvent(new PointerEvent('pointermove'))"); await wait(200);
  check(await avatarMoves(), 'the home moves while in use');
  await wait(9000);
  check((await running()) === 0 && !(await avatarMoves()) && (await js("document.documentElement.classList.contains('neuron-idle')")), 'after 8 s without input no animation runs on the home');
  // The same after NEURON was covered by other windows and shown again.
  await js("window.dispatchEvent(new PointerEvent('pointermove'))"); await wait(200);
  wc.send('neuron:visibility', 'hidden'); await wait(300); wc.send('neuron:visibility', 'visible'); await wait(300);
  check(await avatarMoves(), 'shown again, the home moves');
  await wait(9000);
  check((await running()) === 0 && !(await avatarMoves()), 'and after 8 s without input it stands still again');
  // Idle CPU, counted the way the screen sees it: the idle home draws no new frame at all.
  // The background's packets glide to a stop in about 1.6 s after the 8 s, so wait for that.
  await wait(2000);
  let paints = 0; const onPaint = () => paints++; wc.on('paint', onPaint); await wait(3000); wc.off('paint', onPaint);
  check(paints === 0, `the idle home draws no frames (${paints} in 3 s)`);
  // Keyboard focus on the core lights the avatar. The mouse is
  // away from the core first, since the mouse over it lights it too.
  // (Focus is emulated since the home appeared, see above.)
  wc.sendInputEvent({ type: 'mouseMove', x: 5, y: 5 });
  wc.sendInputEvent({ type: 'keyDown', keyCode: 'Shift' }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'Shift' });
  await js("(h => { h.blur(); h.focus() })(document.querySelector('.holo'))"); await wait(400);
  check(await js(`(h => h.matches(':focus-visible') && getComputedStyle(h).outlineStyle === 'none' && ${avatarLit}(h))(document.querySelector('.holo'))`), 'keyboard focus lights the core up instead of drawing an outline'); await shot('14-focus.png');

  core.kill('SIGKILL'); await wait(300); fs.rmSync(socket, { force: true });
  await open(); check(await until("NEURON's core is not answering", 20000), 'core down shows its screen'); await shot('6-down.png');
  const unavailable = require('node:http').createServer((req, res) => {
    const household = req.url === '/v1/household';
    res.writeHead(household ? 200 : 503, {'Content-Type':'application/json'});
    res.end(JSON.stringify(household ? {setUp:true} : {error:'unavailable'}));
  });
  await new Promise(resolve => unavailable.listen(socket, resolve));
  try {
    const state = await js('window.neuron.core.state()');
    check(state.core === 'down' && fs.existsSync(sessionFile), 'a temporary session-check failure keeps the saved session and offers retry');
  } finally {
    await new Promise(resolve => unavailable.close(resolve));
  }
  // On this fresh page, exercise the still picture used without accelerated WebGL.
  await js(`(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function(type, options) {
      if (type === 'webgl' && options?.failIfMajorPerformanceCaveat) return null;
      return original.call(this, type, options);
    };
  })()`);
  startCore(); await click('Try again'); check(await onHome(20000), 'Try again finds the core and the saved session');
  check(await waitFor("!document.querySelector('.securing') && document.querySelector('.desktop-avatar img')?.naturalWidth > 0 && !document.querySelector('.desktop-avatar model-viewer')"), 'the still avatar is available after the startup screen clears');
  await clickCore(.12);
  await wait(150);
  check(await js("!document.querySelector('.master')"), 'transparent poster pixels leave the menu closed');
  await clickCore();
  check(await waitFor("!!document.querySelector('.master')"), 'clicking the visible poster opens the menu');
  await wc.debugger.sendCommand('Emulation.setEmulatedMedia', {features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  check(await waitFor("getComputedStyle(document.querySelector('.holo')).animationName === 'none'"), 'reduced motion keeps the avatar still');

  core.kill('SIGTERM');
  console.log(`\nscreenshots: ${path.join(work, 'shots')}`);
  console.log(failed ? `${failed} FAILED` : 'ALL PASSED');
  app.exit(failed ? 1 : 0);
});
