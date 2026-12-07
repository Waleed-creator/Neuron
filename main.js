const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { app, BrowserWindow, Menu, ipcMain, nativeImage, screen, shell } = require('electron');
const { bootPictures, writeFileAtomic } = require('./boot-pictures');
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
// NEURON's start-up screen, captured once per look (boot-pictures.js). The one of the look on
// screen becomes the wallpaper before each login and while NEURON restarts or the screen is locked.
const BOOT_PICTURES = bootPictures(DATA_DIR);
// Each look's background colour (src/styles.css --bg): the window's own colour, and the plain
// start-up picture of a look NEURON has not started in yet.
const LOOK_COLOURS = { light: '#EAF4F8', dark: '#070B12' };

const LOG_DIR = path.join(app.getPath('userData'), 'logs');
const LOG_FILE = path.join(LOG_DIR, 'neuron.log');
const LOG_MAX_BYTES = 1024 * 1024;

// Pictures wait for a screen's entrance animations (about 2 s) to finish.
const WALLPAPER_FIRST_DELAY_MS = 2500;
const WALLPAPER_SCENE_DELAY_MS = 2500;
// The window appears once its first screen is painted, or after this long at most.
const WINDOW_SHOW_FALLBACK_MS = 3000;
// The start-up screen is captured this long after the window appears.
const BOOT_PICTURE_DELAY_MS = 400;
const HANG_RELOAD_MS = 10000;
const MAX_RENDERER_CRASHES = 3;
const RENDERER_CRASH_WINDOW_MS = 60000;

let mainWindow = null;
let allowQuit = false;
// What the extension reports: 'visible', 'hidden' (covered or locked) or 'overview'
// (Activities or Show Apps, which show NEURON live: it runs, but takes no pictures).
let visibility = 'visible';
let wallpaperTimer = null;
let wallpaperDue = 0;
let wallpaperPending = false; // a picture is due, but NEURON was not on screen or its home not clear
let homeBusy = false; // the ring, a panel or the search is open on the home (preload homeClear)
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

  ipcMain.on('neuron:lock', () => openDetached('loginctl', ['lock-session']));
  ipcMain.on('neuron:scene', (_event, name) => {
    scene = String(name);
    homeBusy = false; // a new screen: nothing of the home is open any more
    scheduleWallpaper(WALLPAPER_SCENE_DELAY_MS);
  });
  // The wallpaper never shows the ring, a panel or the search: it waits for a clear home.
  ipcMain.on('neuron:home-clear', (_event, clear) => {
    homeBusy = !clear;
    if (clear && wallpaperPending) scheduleWallpaper(WALLPAPER_SCENE_DELAY_MS);
  });
  // The look on screen, said at start and on every change (Settings, or the computer's own light
  // or dark setting while System is chosen): the window's own colour and the start-up picture
  // follow it at once. After a change the wallpaper picture is taken again once the home is clear.
  ipcMain.on('neuron:theme', (_event, theme) => {
    if (theme !== 'light' && theme !== 'dark') return;
    const changed = look !== null && look !== theme;
    look = theme;
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setBackgroundColor(LOOK_COLOURS[look]);
    if (!isDesktopMode) return;
    try {
      BOOT_PICTURES.show(look, () => plainPicture(LOOK_COLOURS[look]));
    } catch (error) {
      log('could not show the start-up picture:', error.message);
    }
    if (changed) scheduleWallpaper(WALLPAPER_SCENE_DELAY_MS);
  });
}

// ---- window ------------------------------------------------------------------

function screenBounds() {
  return screen.getPrimaryDisplay().bounds;
}

function fitToScreen() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.setBounds(screenBounds());
}

function createWindow() {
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
    backgroundColor: '#070B12',
  };

  // Development / app-menu launch: same borderless full-screen look, but it can
  // still be closed with Alt+F4 or Ctrl+C in the terminal.
  const devOptions = {
    ...screenBounds(),
    frame: false,
    hasShadow: false,
    backgroundColor: '#070B12',
  };

  mainWindow = new BrowserWindow({
    ...(isDesktopMode ? desktopOptions : devOptions),
    title: 'NEURON',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, 'preload.js'),
      spellcheck: false,
    },
  });

  const contents = mainWindow.webContents;
  contents.on('context-menu', (_event, params) => showContextMenu(params));
  contents.on('did-finish-load', () => sendVisibility());
  // Links must not open new NEURON windows.
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));

  if (isDesktopMode) {
    // Shown once the first frame is painted AND the page says its start-up screen is in
    // place, so it never appears blank or half drawn over the picture behind it.
    let painted = false;
    let pageReady = false;
    let shown = false;
    const show = () => {
      if (shown || mainWindow.isDestroyed()) return;
      shown = true;
      fitToScreen();
      mainWindow.show();
      scheduleWallpaper(WALLPAPER_FIRST_DELAY_MS);
      setTimeout(saveBootPicture, BOOT_PICTURE_DELAY_MS);
    };
    mainWindow.once('ready-to-show', () => {
      painted = true;
      if (pageReady) show();
    });
    ipcMain.once('neuron:ready', () => {
      pageReady = true;
      if (painted) show();
    });
    setTimeout(show, WINDOW_SHOW_FALLBACK_MS);
    // No close button and no Alt+F4: NEURON stays until the extension is disabled.
    mainWindow.on('close', (event) => {
      if (!allowQuit) event.preventDefault();
    });
    contents.on('render-process-gone', (_event, details) => onRendererGone(details));
    // Page frozen for too long: kill it, which triggers the reload above.
    mainWindow.on('unresponsive', () => {
      log('page is not responding');
      clearTimeout(hangTimer);
      hangTimer = setTimeout(() => {
        log('page still not responding, restarting it');
        contents.forcefullyCrashRenderer();
      }, HANG_RELOAD_MS);
    });
    mainWindow.on('responsive', () => clearTimeout(hangTimer));
  }

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    mainWindow.loadURL(devServerUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, 'renderer-dist', 'index.html'));
  }
}

function onRendererGone(details) {
  log(`page process gone: reason=${details.reason} exitCode=${details.exitCode}`);
  if (!mainWindow || mainWindow.isDestroyed() || allowQuit) return;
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
  mainWindow.reload();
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
  mainWindow.webContents.send('neuron:visibility', visibility === 'hidden' ? 'hidden' : 'visible');
}

// ---- wallpaper: a picture of NEURON for boot, restarts and the lock screen ---------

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
  if (visibility !== 'visible' || homeBusy) {
    wallpaperPending = true; // taken once NEURON is back on screen and its home is clear
    return;
  }
  try {
    const image = await mainWindow.webContents.capturePage();
    // Hidden or in Activities meanwhile: GNOME would swap the new picture in on screen,
    // so take it once NEURON is back on the desktop.
    if (visibility !== 'visible') {
      wallpaperPending = true;
      return;
    }
    if (image.isEmpty() || allowQuit) return;
    writeFileAtomic(WALLPAPER_FILE, image.toJPEG(90));
    wallpaperPending = false;
  } catch (error) {
    log('could not save wallpaper:', error.message);
  }
}

// The start-up screen becomes the boot picture of the look it shows, taken while it is on screen.
async function saveBootPicture() {
  if (!mainWindow || mainWindow.isDestroyed() || scene !== 'loading' || !look) return;
  const shown = look;
  try {
    const image = await mainWindow.webContents.capturePage();
    // Moved on or changed look meanwhile: the capture may hold something else, so keep the old picture.
    if (image.isEmpty() || scene !== 'loading' || look !== shown) return;
    BOOT_PICTURES.save(shown, image.toJPEG(90));
  } catch (error) {
    log('could not save the boot picture:', error.message);
  }
}

// A small picture in one colour ('#RRGGBB'): GNOME and the lock screen stretch it over the screen.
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
    ]).popup({ window: mainWindow });
    return;
  }

  const desktopDir = app.getPath('desktop');
  Menu.buildFromTemplate([
    { label: 'Display Settings', click: () => openDetached('gnome-control-center', ['display']) },
    { label: 'Settings', click: () => openDetached('gnome-control-center') },
    { type: 'separator' },
    { label: 'Open in Terminal', click: () => openDetached('xdg-terminal-exec', [], { cwd: desktopDir }) },
    { label: 'Show Desktop in Files', click: () => shell.openPath(desktopDir) },
  ]).popup({ window: mainWindow });
}
