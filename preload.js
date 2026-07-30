const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  selectFolder: (defaultPath) => ipcRenderer.invoke('select-folder', defaultPath),
  listImages: (folder) => ipcRenderer.invoke('list-images', folder),
  readImage: (filePath) => ipcRenderer.invoke('read-image', filePath),
  getLastFolder: () => ipcRenderer.invoke('get-last-folder'),
  forgetFolder: () => ipcRenderer.invoke('forget-folder'),
  setLastFolder: (p) => ipcRenderer.invoke('set-last-folder', p),
  listSiblings: (folder) => ipcRenderer.invoke('list-siblings', folder),
});
