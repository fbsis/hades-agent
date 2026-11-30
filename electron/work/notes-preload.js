const { contextBridge, ipcRenderer } = require('electron');
// No credentials, Node access, workspace selector or generic IPC channel in remote content.
contextBridge.exposeInMainWorld('metisNotes', {
  newWindow: () => ipcRenderer.invoke('metis-notes:action', 'new-window'),
  quickMeeting: (context = {}) => ipcRenderer.invoke('metis-notes:action', 'quick-meeting', context),
  getAgendaWorkspaces: () => ipcRenderer.invoke('metis-notes:agenda-workspaces'),
  getAgendaSchedule: (range) => ipcRenderer.invoke('metis-notes:agenda-schedule', range),
  pinStatus: () => ipcRenderer.invoke('metis-notes:action', 'pin-status'),
  togglePinned: () => ipcRenderer.invoke('metis-notes:action', 'toggle-pinned')
});
