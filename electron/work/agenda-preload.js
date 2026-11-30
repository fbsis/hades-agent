const { contextBridge, ipcRenderer } = require('electron');
// Narrow bridge: scoped calendar reads and explicit meeting start only.
contextBridge.exposeInMainWorld('metisAgenda', {
  getWorkspaces: () => ipcRenderer.invoke('metis-notes:agenda-workspaces'),
  getSchedule: range => ipcRenderer.invoke('metis-notes:agenda-schedule', range),
  quickMeeting: context => ipcRenderer.invoke('metis-notes:quick-meeting', context),
});
