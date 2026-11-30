const { contextBridge, ipcRenderer } = require('electron');
// Local notes window only: scoped note CRUD, workspace list, window chrome and
// pinning. No credentials, no generic IPC, no token ever reaches this renderer.
contextBridge.exposeInMainWorld('metisNativeNotes', {
  list: options => ipcRenderer.invoke('notes:list', options),
  get: (id, workspace) => ipcRenderer.invoke('notes:get', id, workspace),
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
  togglePin: () => ipcRenderer.invoke('notes:pin', 'toggle'),
  // Chat with the workspace data. Credentials stay in the main process.
  chat: {
    status: workspace => ipcRenderer.invoke('notes:chat-status', workspace),
    list: workspace => ipcRenderer.invoke('notes:chat-list', workspace),
    get: (workspace, conversationId) => ipcRenderer.invoke('notes:chat-get', workspace, conversationId),
    create: (workspace, title) => ipcRenderer.invoke('notes:chat-create', workspace, title),
    send: (workspace, conversationId, content) => ipcRenderer.invoke('notes:chat-send', workspace, conversationId, content),
    stop: streamId => ipcRenderer.invoke('notes:chat-stop', streamId),
    confirm: (workspace, proposalId, confirm) => ipcRenderer.invoke('notes:chat-confirm', workspace, proposalId, confirm),
    onEvent: (streamId, callback) => {
      const handler = (_event, id, payload) => {
        if (id === streamId) callback(payload);
      };
      ipcRenderer.on('notes:chat-event', handler);
      return () => ipcRenderer.removeListener('notes:chat-event', handler);
    }
  }
});
