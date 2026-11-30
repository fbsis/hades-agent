const { contextBridge, ipcRenderer } = require('electron');
// Local notes window only: scoped note CRUD, workspace list, window chrome and
// pinning. No credentials, no generic IPC, no token ever reaches this renderer.
contextBridge.exposeInMainWorld('metisNativeNotes', {
  list: options => ipcRenderer.invoke('notes:list', options),
  create: input => ipcRenderer.invoke('notes:create', input),
  update: (id, input) => ipcRenderer.invoke('notes:update', id, input),
  remove: (id, workspace) => ipcRenderer.invoke('notes:remove', id, workspace),
  workspaces: () => ipcRenderer.invoke('notes:workspaces'),
  openInWeb: workspace => ipcRenderer.invoke('notes:open-in-web', workspace),
  // Frameless window: the surface draws its own title bar controls.
  minimize: () => ipcRenderer.invoke('notes:window', 'minimize'),
  toggleMaximize: () => ipcRenderer.invoke('notes:window', 'toggle-maximize'),
  close: () => ipcRenderer.invoke('notes:window', 'close'),
  pinStatus: () => ipcRenderer.invoke('notes:pin', 'status'),
  togglePin: () => ipcRenderer.invoke('notes:pin', 'toggle')
});
