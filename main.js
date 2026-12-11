const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { app, BaseWindow, WebContentsView, Menu, ipcMain, nativeImage, nativeTheme, screen, shell } = require('electron');
const { showStartupColour, writeFileAtomic } = require('./boot-pictures');
const { createCoreIpc } = require('./core-ipc');

// Desktop mode: NEURON is launched by the GNOME extension "neuron-desktop@neuron",
// which passes this flag and keeps the window as the bottom-most desktop layer.
// Without the flag (e.g. `npm start`) NEURON opens as a normal borderless window.
const DESKTOP_FLAG = '--neuron-desktop';
const isDesktopMode = process.argv.includes(DESKTOP_FLAG);

// Shared with the GNOME extension: keep these paths in sync with extension.js.
const RUNTIME_DIR = path.join(process.env.XDG_RUNTIME_DIR || os.tmpdir(), 'neuron');
const VISIBILITY_FILE = 'visibility';
const DATA_DIR = path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'), 'neuron');
const WALLPAPER_FILE = path.join(DATA_DIR, 'desktop-background.jpg');
// Each look's background colour (src/styles.css --bg): the window's own colour, and the plain
// start-up picture GNOME shows before each login and while NEURON restarts (boot-pictures.js).
const LOOK_COLOURS = { light: '#B9C5CA', dark: '#253942' };

const THEME_CHOICE_FILE = path.join(app.getPath('userData'), 'theme-choice');
const LOG_DIR = path.join(app.getPath('userData'), 'logs');
const LOG_FILE = path.join(LOG_DIR, 'neuron.log');
const LOG_MAX_BYTES = 1024 * 1024;

// Pictures wait for a screen's entrance animations (about 2 s) to finish.
const WALLPAPER_FIRST_DELAY_MS = 2500;
const WALLPAPER_SCENE_DELAY_MS = 2500;
// The window appears once its first screen is painted, or after this long at most.
const WINDOW_SHOW_FALLBACK_MS = 3000;
const HANG_RELOAD_MS = 10000;
const MAX_RENDERER_CRASHES = 3;
const RENDERER_CRASH_WINDOW_MS = 60000;

let mainWindow = null;
let appView = null;
let masterWindow = null;
function attachView(host) {
  host.contentView.addChildView(appView);
  fitView(host);
}
function fitView(host) {
  const [width, height] = host.getContentSize();
  appView.setBounds({ x: 0, y: 0, width, height });
}
function returnHome() {
  if (!masterWindow || masterWindow.isDestroyed()) return;
  const old = masterWindow;
  masterWindow = null;
  old.contentView.removeChildView(appView);
  attachView(mainWindow);
  mainWindow.show();
  old.destroy();
  sendVisibility();
  if (!appView.webContents.isCrashed()) {
    appView.webContents.focus();
    appView.webContents.send('neuron:master-closed');
  }
}
function openMaster() {
  if (masterWindow || scene !== 'dash' || !mainWindow) return;
  // Invalidate an in-flight Home capture before the renderer can move to the tool window.
  wallpaperRevision++;
  homeBusy = true;
  const { workArea } = screen.getDisplayMatching(mainWindow.getBounds());
  const width = Math.min(1040, Math.floor(workArea.width * .86));
  const height = Math.min(760, Math.floor(workArea.height * .86));
  masterWindow = new BaseWindow({
    title: 'NEURON Master Window', frame: false, show: false,
    x: workArea.x + Math.floor((workArea.width - width) / 2),
    y: workArea.y + Math.floor((workArea.height - height) / 2), width, height,
    minWidth: Math.min(320, workArea.width), minHeight: Math.min(240, workArea.height),
    backgroundColor: LOOK_COLOURS[look], icon: path.join(__dirname, 'assets', 'icon.png'),
  });
  const host = masterWindow;
  host.on('close', event => {
    if (!allowQuit) { event.preventDefault(); returnHome(); }
  });
  host.on('closed', () => { if (masterWindow === host) masterWindow = null; });
  host.on('resize', () => { if (masterWindow === host) fitView(host); });
  host.on('minimize', sendVisibility);
  host.on('restore', sendVisibility);
  mainWindow.contentView.removeChildView(appView);
  // Keep the rendered Home size through reparenting. The maximize configure
  // supplies the real work area, skipping a layout at the smaller restore size.
  host.contentView.addChildView(appView);
  host.maximize();
  host.show();
  if (host.isMaximized()) fitView(host);
  appView.webContents.focus();
  // Uncover GNOME's clean Home wallpaper behind the movable window.
  mainWindow.hide();
  sendVisibility();
}
let allowQuit = false;
// What the extension reports: 'visible', 'hidden' (covered or locked) or 'overview'
// (Activities or Show Apps, which show NEURON live: it runs, but takes no pictures).
let visibility = 'visible';
let wallpaperTimer = null;
let wallpaperDue = 0;
let wallpaperRevision = 0;
let wallpaperPending = false; // a picture is due, but NEURON was not on screen or its home not clear
let homeBusy = true; // Home is occupied by the Master Window, search or their transition.
let look = null; // 'light' or 'dark', as the page last said (preload themeChanged)
let scene = null; // the page's current screen (see preload sceneChanged)
let hangTimer = null;
let rendererCrashes = [];

// ---- logging: ~/.config/neuron/logs/neuron.log ---------------------------------

function log(...parts) {
  const line = `${new Date().toISOString()} ${parts.join(' ')}\n`;
  process.stdout.write(`NEURON: ${line}`);
  try {
    fs.mkdirSync(LOG_DIR, { recursive: true });
    if (fs.existsSync(LOG_FILE) && fs.statSync(LOG_FILE).size > LOG_MAX_BYTES) {
      fs.renameSync(LOG_FILE, `${LOG_FILE}.1`);
    }
    fs.appendFileSync(LOG_FILE, line);
  } catch {
    // logging must never take NEURON down
  }
}

// A closed stdout must not turn every log line into a new error.
process.stdout.on('error', () => {});

// An uncaught error in the main process would otherwise pop up a dialog on the desktop.
process.on('uncaughtException', (error) => log('uncaught error:', error.stack || error));
process.on('unhandledRejection', (error) => log('unhandled rejection:', error?.stack || error));

// ---- core: NEURON's background service (systemd user unit neuron-core) -----------
// The desktop keeps running when the core is down; the page says so and offers a retry.

const coreIpc = createCoreIpc({ sessionFile: path.join(app.getPath('userData'), 'session'), log });

// ---- single instance and lifecycle ------------------------------------------------

if (!app.requestSingleInstanceLock()) {
  app.exit(0);
} else {
  app.on('second-instance', (_event, argv) => {
    // The GNOME extension is starting the real desktop while a manually started
    // copy is running: step aside so the extension's copy takes over on its retry.
    if (argv.includes(DESKTOP_FLAG) && !isDesktopMode) {
      allowQuit = true;
      app.exit(0);
    }
  });

  app.whenReady().then(() => {
    log(`starting (${isDesktopMode ? 'desktop' : 'window'} mode, Electron ${process.versions.electron})`);
    Menu.setApplicationMenu(null);
    coreIpc.handleCoreRequests();
    look = startupLook();
    if (isDesktopMode) {
      // Older releases could leave a capture of an account screen on disk.
      try {
        writeFileAtomic(WALLPAPER_FILE, plainPicture(LOOK_COLOURS[look]));
      } catch (error) {
        log('could not reset the desktop picture:', error.message);
      }
    }
    createWindow();
    coreIpc.waitForCore();
    if (isDesktopMode) {
      // Follow resolution changes so NEURON always covers the whole screen.
      const onDisplayChange = () => {
        fitToScreen();
        scheduleWallpaper(WALLPAPER_SCENE_DELAY_MS);
      };
      screen.on('display-metrics-changed', onDisplayChange);
      screen.on('display-added', onDisplayChange);
      screen.on('display-removed', onDisplayChange);
      watchVisibility();
    }
  });

  // Stopping signals (extension disabled, logout, shutdown) are the only way out.
  for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) {
    process.on(signal, () => {
      log(`stopping (${signal})`);
      allowQuit = true;
      app.quit();
    });
  }

  // Electron itself turns SIGTERM (extension disabled, logout, shutdown) into a quit.
  // A quit can only come from the system here (there is no quit button), so let it through.
  app.on('before-quit', () => {
    if (!allowQuit) log('stopping (quit requested by the system)');
    allowQuit = true;
  });

  app.on('window-all-closed', () => {
    if (!isDesktopMode || allowQuit) app.quit();
  });

  app.on('child-process-gone', (_event, details) => {
    log(`child process gone: type=${details.type} reason=${details.reason} exitCode=${details.exitCode}`);
  });

  ipcMain.on('neuron:master', (event, command) => {
    if (event.sender !== appView?.webContents) return;
    if (command === 'open') openMaster();
    else if (command === 'close') returnHome();
    else if (command === 'minimize') masterWindow?.minimize();
    else if (command === 'maximize' && masterWindow) {
      if (masterWindow.isMaximized()) masterWindow.unmaximize();
      else masterWindow.maximize();
    }
  });
  ipcMain.on('neuron:lock', () => openDetached('loginctl', ['lock-session']));
  ipcMain.on('neuron:scene', (_event, name) => {
    wallpaperRevision++;
    scene = String(name);
    if (scene !== 'dash') returnHome();
    scheduleWallpaper(WALLPAPER_SCENE_DELAY_MS);
  });
  // Capture wallpaper only once Home is clear again.
  ipcMain.on('neuron:home-clear', (_event, clear) => {
    if (homeBusy !== !clear) wallpaperRevision++;
    homeBusy = !clear;
    if (clear) scheduleWallpaper(WALLPAPER_SCENE_DELAY_MS);
  });
  // The page comes up softly once its window is on screen (src/main.tsx). A window that is
  // already there (not in desktop mode, or after a reload) says so at once; in desktop mode
  // the window first appears when the start-up screen is ready (createWindow).
  ipcMain.on('neuron:ready', () => {
    if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()) appView.webContents.send('neuron:shown');
  });
  // The look on screen, said at start and on every change (Settings, or the computer's own light
  // or dark setting while System is chosen): the window's own colour and the start-up picture
  // follow it at once. After a change the wallpaper picture is taken again once the home is clear.
  ipcMain.on('neuron:theme', (_event, theme, choice) => {
    if (theme !== 'light' && theme !== 'dark') return;
    if (choice === 'light' || choice === 'dark' || choice === 'system') {
      try {
        writeFileAtomic(THEME_CHOICE_FILE, choice);
      } catch (error) {
        log('could not save the startup theme:', error.message);
      }
    }
    const changed = look !== null && look !== theme;
    if (changed) wallpaperRevision++;
    look = theme;
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setBackgroundColor(LOOK_COLOURS[look]);
    masterWindow?.setBackgroundColor(LOOK_COLOURS[look]);
    if (!isDesktopMode) return;
    try {
      showStartupColour(DATA_DIR, plainPicture(LOOK_COLOURS[look]));
    } catch (error) {
      log('could not show the start-up picture:', error.message);
    }
    if (changed) scheduleWallpaper(WALLPAPER_SCENE_DELAY_MS);
  });
}

// ---- window ------------------------------------------------------------------

function startupLook() {
  const system = nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
  try {
    const choice = fs.readFileSync(THEME_CHOICE_FILE, 'utf8');
    return choice === 'light' || choice === 'dark' ? choice : system;
  } catch {
    // Older profiles kept only the last plain boot picture. Match a known solid
    // colour rather than reusing a screenshot as the lock-screen wallpaper.
    try {
      const last = fs.readFileSync(path.join(DATA_DIR, 'boot-background.jpg'));
      for (const theme of ['light', 'dark']) {
        if (last.equals(plainPicture(LOOK_COLOURS[theme]))) return theme;
      }
    } catch { /* A fresh profile starts in System. */ }
    return system;
  }
}

function screenBounds() {
  return screen.getPrimaryDisplay().bounds;
}

function fitToScreen() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.setBounds(screenBounds());
}

function createWindow() {
  const backgroundColor = LOOK_COLOURS[look || (nativeTheme.shouldUseDarkColors ? 'dark' : 'light')];
  const desktopOptions = {
    ...screenBounds(),
    frame: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    closable: false,
    skipTaskbar: true,
    hasShadow: false,
    show: false,
    backgroundColor,
  };

  // Development / app-menu launch: same borderless full-screen look, but it can
  // still be closed with Alt+F4 or Ctrl+C in the terminal.
  const devOptions = {
    ...screenBounds(),
    frame: false,
    hasShadow: false,
    backgroundColor,
  };

  mainWindow = new BaseWindow({
    ...(isDesktopMode ? desktopOptions : devOptions),
    // GNOME rounds the workspace preview itself. The full-monitor surface
    // must also cover the corner pixels when another window is minimized.
    roundedCorners: false,
    title: 'NEURON',
    icon: path.join(__dirname, 'assets', 'icon.png'),
  });
  appView = new WebContentsView({
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, 'preload.js'),
      spellcheck: false,
    },
  });

  attachView(mainWindow);
  mainWindow.on('resize', () => { if (!masterWindow) fitView(mainWindow); });
  const contents = appView.webContents;
  mainWindow.on('closed', () => {
    if (masterWindow && !masterWindow.isDestroyed()) masterWindow.destroy();
    if (!contents.isDestroyed()) contents.close();
    mainWindow = null;
  });
  contents.on('context-menu', (_event, params) => showContextMenu(params));
  contents.on('did-start-loading', () => {
    returnHome();
    wallpaperRevision++;
    scene = null;
    homeBusy = true;
  });
  contents.on('did-finish-load', () => sendVisibility());
  // Links must not open new NEURON windows.
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));

  if (isDesktopMode) {
    // Wait for the document to load and the React startup screen to mount.
    let loaded = false;
    let pageReady = false;
    let shown = false;
    const show = () => {
      if (shown || !mainWindow || mainWindow.isDestroyed()) return;
      shown = true;
      fitToScreen();
      mainWindow.show();
      appView.webContents.send('neuron:shown');
      scheduleWallpaper(WALLPAPER_FIRST_DELAY_MS);
    };
    contents.once('did-finish-load', () => {
      loaded = true;
      if (pageReady) show();
    });
    ipcMain.once('neuron:ready', () => {
      pageReady = true;
      if (loaded) show();
    });
    setTimeout(show, WINDOW_SHOW_FALLBACK_MS);
    // No close button and no Alt+F4: NEURON stays until the extension is disabled.
    mainWindow.on('close', (event) => {
      if (!allowQuit) event.preventDefault();
    });
    contents.on('render-process-gone', (_event, details) => onRendererGone(details));
    // Page frozen for too long: kill it, which triggers the reload above.
    contents.on('unresponsive', () => {
      log('page is not responding');
      clearTimeout(hangTimer);
      hangTimer = setTimeout(() => {
        log('page still not responding, restarting it');
        contents.forcefullyCrashRenderer();
      }, HANG_RELOAD_MS);
    });
    contents.on('responsive', () => clearTimeout(hangTimer));
  }

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    contents.loadURL(devServerUrl);
  } else {
    contents.loadFile(path.join(__dirname, 'renderer-dist', 'index.html'));
  }
}

function onRendererGone(details) {
  log(`page process gone: reason=${details.reason} exitCode=${details.exitCode}`);
  if (!mainWindow || mainWindow.isDestroyed() || allowQuit) return;
  returnHome();
  const now = Date.now();
  rendererCrashes = rendererCrashes.filter((t) => now - t < RENDERER_CRASH_WINDOW_MS);
  rendererCrashes.push(now);
  if (rendererCrashes.length > MAX_RENDERER_CRASHES) {
    // Reloading is not helping: exit so the extension starts a completely fresh NEURON.
    log('page keeps crashing, restarting NEURON');
    allowQuit = true;
    app.exit(1);
    return;
  }
  appView.webContents.reload();
}

// ---- visibility: pause animations while NEURON is completely covered --------------

function watchVisibility() {
  const read = () => {
    let state = 'visible';
    try {
      state = fs.readFileSync(path.join(RUNTIME_DIR, VISIBILITY_FILE), 'utf8').trim();
    } catch {
      // no file yet: the extension has not reported anything, assume visible
    }
    if (state !== 'hidden' && state !== 'overview') state = 'visible';
    if (state === visibility) return;
    wallpaperRevision++;
    visibility = state;
    sendVisibility();
    if (state === 'visible' && wallpaperPending) scheduleWallpaper(WALLPAPER_SCENE_DELAY_MS);
  };
  try {
    fs.mkdirSync(RUNTIME_DIR, { recursive: true, mode: 0o700 });
    fs.watch(RUNTIME_DIR, (_event, name) => {
      if (name === VISIBILITY_FILE) read();
    });
  } catch (error) {
    log('cannot watch visibility:', error.message);
  }
  read();
}

function sendVisibility() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  appView.webContents.send('neuron:visibility', (masterWindow ? masterWindow.isMinimized() : visibility === 'hidden') ? 'hidden' : 'visible');
}

// ---- wallpaper: a picture of NEURON's screen, also the lock screen's (blurred) -----

// A later request never brings an earlier one forward: a new screen still gets the
// time its entrance animations need.
function scheduleWallpaper(delayMs) {
  if (!isDesktopMode) return;
  wallpaperDue = Math.max(wallpaperDue, Date.now() + delayMs);
  clearTimeout(wallpaperTimer);
  wallpaperTimer = setTimeout(() => {
    wallpaperDue = 0;
    saveWallpaper();
  }, wallpaperDue - Date.now());
}

async function saveWallpaper() {
  if (!mainWindow || mainWindow.isDestroyed() || !mainWindow.isVisible() || allowQuit) return;
  if (masterWindow || visibility !== 'visible' || (scene === 'dash' && homeBusy)) {
    wallpaperPending = true; // taken once NEURON is back on screen and its home is clear
    return;
  }
  try {
    // Unknown, loading and account scenes use a generated colour. Never capture them.
    if (scene !== 'dash') {
      const theme = look || (nativeTheme.shouldUseDarkColors ? 'dark' : 'light');
      writeFileAtomic(WALLPAPER_FILE, plainPicture(LOOK_COLOURS[theme]));
      wallpaperPending = false;
      return;
    }
    const revision = wallpaperRevision;
    const image = await appView.webContents.capturePage();
    // Discard a frame taken across a window, menu, scene or theme transition.
    if (revision !== wallpaperRevision) {
      wallpaperPending = true;
      if (visibility === 'visible') scheduleWallpaper(WALLPAPER_SCENE_DELAY_MS);
      return;
    }
    if (image.isEmpty() || allowQuit) return;
    writeFileAtomic(WALLPAPER_FILE, image.toJPEG(90));
    wallpaperPending = false;
  } catch (error) {
    log('could not save wallpaper:', error.message);
  }
}

// A small picture in one colour ('#RRGGBB'): GNOME stretches it over the screen.
function plainPicture(colour) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16));
  const bitmap = Buffer.alloc(16 * 16 * 4);
  for (let i = 0; i < bitmap.length; i += 4) bitmap.set([b, g, r, 255], i); // BGRA, as toBitmap() gives
  return nativeImage.createFromBitmap(bitmap, { width: 16, height: 16 }).toJPEG(90);
}

// ---- right-click menu ----------------------------------------------------------

function openDetached(command, args = [], options = {}) {
  try {
    const child = spawn(command, args, { detached: true, stdio: 'ignore', ...options });
    child.on('error', (error) => log(`could not open ${command}:`, error.message));
    child.unref();
  } catch (error) {
    log(`could not open ${command}:`, error.message);
  }
}

function showContextMenu(params) {
  if (!mainWindow || mainWindow.isDestroyed()) return;

  if (params.isEditable) {
    Menu.buildFromTemplate([
      { role: 'undo' },
      { role: 'redo' },
      { type: 'separator' },
      { role: 'cut' },
      { role: 'copy' },
      { role: 'paste' },
      { type: 'separator' },
      { role: 'selectAll' },
    ]).popup({ window: masterWindow ?? mainWindow });
    return;
  }

  if (masterWindow) return;
  const desktopDir = app.getPath('desktop');
  Menu.buildFromTemplate([
    { label: 'Display Settings', click: () => openDetached('gnome-control-center', ['display']) },
    { label: 'Settings', click: () => openDetached('gnome-control-center') },
    { type: 'separator' },
    { label: 'Open in Terminal', click: () => openDetached('xdg-terminal-exec', [], { cwd: desktopDir }) },
    { label: 'Show Desktop in Files', click: () => shell.openPath(desktopDir) },
  ]).popup({ window: masterWindow ?? mainWindow });
}
