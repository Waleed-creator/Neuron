// The authenticated Home stays on the desktop. The native tool window owns only its tools.
const { BrowserWindow, screen } = require('electron');
const { execFile } = require('node:child_process');

const shellMethod = (name, mouth) => new Promise(resolve => {
  execFile('gdbus', ['call', '--session', '--dest', 'org.gnome.Shell',
    '--object-path', '/org/gnome/Shell/Extensions/NeuronMotion',
    '--method', 'org.gnome.Shell.Extensions.NeuronMotion.' + name,
    process.env.NEURON_SHELL_MOTION_KEY || '', String(mouth.x), String(mouth.y), String(mouth.reduced)],
  {timeout: 1600}, (error, output) => resolve(!error && output.trim() === '(true,)'));
});

function masterHost({home, send, load, preload, icon, shellMotion, allowed, changed, contextMenu}) {
  let host = null, state = 'idle', listening = false, prepared = false;
  let start = null, watchdog = null;

  function mouth(value) {
    return value && Number.isFinite(value.x) && value.x >= 0 && value.x <= 1 &&
      Number.isFinite(value.y) && value.y >= 0 && value.y <= 1 && typeof value.reduced === 'boolean';
  }

  function finish(reuse = false) {
    const previous = host, notify = state !== 'idle';
    clearTimeout(watchdog);
    state = 'idle';
    prepared = false;
    start = null;
    if (reuse && previous && !previous.isDestroyed() && !previous.webContents.isCrashed()) {
      previous.hide();
      previous.webContents.send('neuron:master-start', null);
    } else {
      host = null;
      listening = false;
      if (previous && !previous.isDestroyed()) previous.destroy();
    }
    if (notify) { send('neuron:master-closed'); changed(); }
  }

  function warm() {
    if (host || !allowed()) return;
    const {workArea} = screen.getDisplayMatching(home().getBounds());
    const width = Math.min(1040, Math.floor(workArea.width * .86));
    const height = Math.min(760, Math.floor(workArea.height * .86));
    const win = new BrowserWindow({
      title: 'NEURON Master Window', frame: false, show: false, hasShadow: false,
      transparent: !shellMotion, backgroundColor: '#00000000', icon,
      x: workArea.x + Math.floor((workArea.width-width)/2), y: workArea.y + Math.floor((workArea.height-height)/2),
      width, height, minWidth: Math.min(320,workArea.width), minHeight: Math.min(240,workArea.height),
      webPreferences: {preload, sandbox:true, contextIsolation:true, nodeIntegration:false,
        spellcheck:false, additionalArguments:['--neuron-tool-window']},
    });
    host = win;
    win.on('page-title-updated', event => event.preventDefault());
    win.on('close', event => { event.preventDefault(); close(); });
    win.on('closed', () => { if (host === win) finish(); });
    win.webContents.on('did-fail-load', (_event, code, _reason, _url, mainFrame) => {
      if (mainFrame && code !== -3 && host === win) finish();
    });
    win.webContents.on('render-process-gone', () => { if (host === win) finish(); });
    win.webContents.on('context-menu', (_event, params) => contextMenu(params));
    win.webContents.setWindowOpenHandler(() => ({action:'deny'}));
    win.on('minimize', changed);
    win.on('restore', changed);
    load(win.webContents, 'master');
  }

  function deliver() {
    if (state !== 'opening' || !listening || !prepared) return;
    let origin = start.mouth;
    if (!start.shell) {
      const source = home().getContentBounds(), target = screen.getDisplayMatching(source).workArea;
      origin = {...origin, x:(source.x + source.width*origin.x - target.x)/target.width,
        y:(source.y + source.height*origin.y - target.y)/target.height};
    }
    host.webContents.send('neuron:master-start', {...start, mouth:origin});
  }

  async function open(data) {
    if (!allowed() || state !== 'idle' || !mouth(data?.mouth) || !data.user) return;
    warm();
    const win = host;
    state = 'opening';
    start = {...data, shell:false};
    // An unresponsive tool renderer must not leave Home permanently disabled.
    watchdog = setTimeout(finish, 10000);
    changed();
    const request = start;
    const useShell = shellMotion && await shellMethod('Prepare', data.mouth);
    if (start !== request || host !== win || state !== 'opening') return;
    start.shell = useShell;
    prepared = true;
    deliver();
  }

  async function close() {
    if (!host || state === 'closing') return;
    if (state !== 'open') { finish(true); return; }
    const win = host;
    state = 'closing';
    watchdog = setTimeout(finish, 3500);
    send('neuron:master-action','return');
    win.webContents.send('neuron:master-action','return');
    changed(); // Home can now play Return even if the tool window covered it.
    if (win.isMinimized() || (!start.shell && start.mouth.reduced)) { finish(true); return; }
    // Without a shell the tool renderer reverses a partial reveal itself or
    // requests a snapshot of the fully open window.
    if (!start.shell) return;
    if (await shellMethod('Retract', start.mouth)) {
      if (host === win) finish(true);
      return;
    }
    if (host === win) await snapshot(win);
  }

  async function snapshot(win) {
    // A standalone Electron launch has no shell actor. Preserve this exact page and
    // its scroll/resize layout until Home has painted the temporary, in-memory frame.
    try {
      const frame = await win.webContents.capturePage();
      if (host !== win) return;
      const source = win.getContentBounds(), target = home().getContentBounds();
      if (frame.isEmpty()) { finish(true); return; }
      send('neuron:master-picture',{src:frame.toDataURL(),x:source.x-target.x,y:source.y-target.y,
        width:source.width,height:source.height});
    } catch { if (host === win) finish(true); }
  }

  function command(sender, fromHome, name, value) {
    if (fromHome) {
      if (name === 'prepare') warm();
      if (name === 'open') void open(value);
      if (name === 'mouth' && start && mouth(value)) start.mouth = value;
      if (name === 'close') void close();
      if (name === 'picture-ready' && state === 'closing') {
        host.hide();
        send('neuron:master-shown');
      }
      if (name === 'picture-done' && state === 'closing') finish(true);
      return;
    }
    if (!host || sender !== host.webContents) return;
    if (name === 'listening') { listening = true; deliver(); return; }
    if (name === 'painted' && state === 'opening') {
      clearTimeout(watchdog);
      state = 'open';
      host.maximize();
      host.show();
      host.webContents.focus();
      host.webContents.send('neuron:master-shown');
      changed();
    }
    if (name === 'close') void close();
    if (state === 'closing' && !start.shell) {
      if (name === 'snapshot') void snapshot(host);
      if (name === 'reversed') finish(true);
    }
    if (state !== 'open') return;
    if (name === 'minimize') host.minimize();
    if (name === 'maximize') {
      if (host.isMaximized()) host.unmaximize(); else host.maximize();
    }
    if (['signedOut','signOut','newRecoveryKey'].includes(name)) {
      finish(); send('neuron:master-action',name);
    }
  }
  return {command, finish, get active(){return state !== 'idle';},
    get returning(){return state === 'closing';}, get window(){return host;}};
}
module.exports = {masterHost};
