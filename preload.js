// Safe bridge between the NEURON page and the Electron main process.
const { contextBridge, ipcRenderer } = require('electron');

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
});
