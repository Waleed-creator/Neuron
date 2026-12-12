// Safe bridge between the NEURON page and the Electron main process.
const { contextBridge, ipcRenderer } = require('electron');

function listen(channel, callback) {
  const handler = (_event, value) => callback(value);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

contextBridge.exposeInMainWorld('neuron', {
  // 'visible' or 'hidden' (fully covered by other windows, or the screen is locked).
  onVisibility(callback) {
    const handler = (_event, state) => callback(state);
    ipcRenderer.on('neuron:visibility', handler);
    return () => ipcRenderer.removeListener('neuron:visibility', handler);
  },
  // Tells NEURON which screen is showing, so it can refresh its wallpaper picture.
  sceneChanged(scene) {
    ipcRenderer.send('neuron:scene', String(scene));
  },
  // The first screen is in place: NEURON's window may appear.
  ready() {
    ipcRenderer.send('neuron:ready');
  },
  // NEURON's window is on screen: the page comes up softly.
  onShown(callback) {
    ipcRenderer.once('neuron:shown', () => callback());
  },
  surface: process.argv.includes('--neuron-tool-window') ? 'master' : process.argv.includes('--neuron-home-window') ? 'home' : 'inline',
  onMasterStart: callback => listen('neuron:master-start', callback),
  onMasterShown: callback => listen('neuron:master-shown', callback),
  onMasterAction: callback => listen('neuron:master-action', callback),
  onMasterPicture: callback => listen('neuron:master-picture', callback),
  master(command, value) {
    ipcRenderer.send('neuron:master', command, value);
  },
  onMasterClosed(callback) {
    const handler = () => callback();
    ipcRenderer.on('neuron:master-closed', handler);
    return () => ipcRenderer.removeListener('neuron:master-closed', handler);
  },
  // Locks the screen (GNOME's lock screen).
  lockScreen() {
    ipcRenderer.send('neuron:lock');
  },
  // The wallpaper waits for Home to be clear, including the return animation.
  homeClear(clear) {
    ipcRenderer.send('neuron:home-clear', Boolean(clear));
  },
  // The look on screen ('light' or 'dark'): at start, and whenever it changes.
  themeChanged(theme, choice) {
    ipcRenderer.send('neuron:theme', String(theme), String(choice));
  },
  // The NEURON core: household setup and sign in. The session token stays in the main
  // process; the page only gets the user and the answers.
  core: {
    state: () => ipcRenderer.invoke('core:state'),
    setup: (input) => ipcRenderer.invoke('core:setup', input),
    login: (input) => ipcRenderer.invoke('core:login', input),
    recover: (input) => ipcRenderer.invoke('core:recover', input),
    newRecoveryKey: (input) => ipcRenderer.invoke('core:newRecoveryKey', input),
    confirmRecoveryKey: () => ipcRenderer.invoke('core:confirmRecoveryKey'),
    extensions: () => ipcRenderer.invoke('core:extensions'),
    system: () => ipcRenderer.invoke('core:system'),
    activity: () => ipcRenderer.invoke('core:activity'),
    testBackup: (input) => ipcRenderer.invoke('core:testBackup', input),
    sessions: () => ipcRenderer.invoke('core:sessions'),
    endOtherSessions: () => ipcRenderer.invoke('core:endOtherSessions'),
    devices: () => ipcRenderer.invoke('core:devices'),
    pairDevice: () => ipcRenderer.invoke('core:pairDevice'),
    removeDevice: (id) => ipcRenderer.invoke('core:removeDevice', String(id)),
    logout: () => ipcRenderer.invoke('core:logout'),
  },
});
