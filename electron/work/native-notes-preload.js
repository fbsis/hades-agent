const { contextBridge, ipcRenderer } = require('electron');
// Local notes window only: scoped note CRUD, workspace list and "open web".
// No credentials, no generic IPC, no token ever reaches this renderer.
contextBridge.exposeInMainWorld('metisNativeNotes', {
  list: options => ipcRenderer.invoke('notes:list', options),
  create: input => ipcRenderer.invoke('notes:create', input),
  update: (id, input) => ipcRenderer.invoke('notes:update', id, input),
  remove: (id, workspace) => ipcRenderer.invoke('notes:remove', id, workspace),
  workspaces: () => ipcRenderer.invoke('notes:workspaces'),
  openInWeb: workspace => ipcRenderer.invoke('notes:open-in-web', workspace)
});
