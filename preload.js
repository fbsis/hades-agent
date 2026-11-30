const { contextBridge, ipcRenderer } = require('electron');

/**
 * Electron Preload Script
 * Exposes a safe subset of Electron's IPC functionality to the renderer process.
 * Grouped by feature area for better maintainability.
 */
contextBridge.exposeInMainWorld('electron', {
  // --- Core Messaging & UI ---
  sendMessage: (message, image) => ipcRenderer.send('send-message', message, image),
  onNewChatMessage: (callback) => {
    const sub = (_event, msg, img) => callback(msg, img);
    ipcRenderer.on('new-message', sub);
    return () => ipcRenderer.removeListener('new-message', sub);
  },
  askOpenAIChatStream: (args) => ipcRenderer.invoke('openai-chat-stream', args),
  onOpenAIChatStreamEvent: (callback) => {
    const sub = (_event, payload) => callback(payload);
    ipcRenderer.on('openai-chat-stream-event', sub);
    return () => ipcRenderer.removeListener('openai-chat-stream-event', sub);
  },
  onFocusInput: (callback) => {
    const sub = (_event) => callback();
    ipcRenderer.on('focus-input', sub);
    return () => ipcRenderer.removeListener('focus-input', sub);
  },
  onOpenCommandPanel: (callback) => {
    const sub = (_event, panel) => callback(panel);
    ipcRenderer.on('open-command-panel', sub);
    return () => ipcRenderer.removeListener('open-command-panel', sub);
  },
  setActiveCommandPanel: (panel) => ipcRenderer.send('command-panel-changed', panel),
  onNotify: (callback) => {
    const sub = (_event, message) => callback(message);
    ipcRenderer.on('notify', sub);
    return () => ipcRenderer.removeListener('notify', sub);
  },
  showNotification: (text) => ipcRenderer.send('show-notification', text),
  notifHidden: () => ipcRenderer.send('notif-hidden'),

  // --- Selected Text Actions ---
  getSelectedText: () => ipcRenderer.invoke('text-actions-get-selection'),
  runSelectedTextAction: (args) => ipcRenderer.invoke('text-actions-run', args),
  copySelectedTextResult: (text) => ipcRenderer.invoke('text-actions-copy', text),
  replaceSelectedText: (text, selectionId) => ipcRenderer.invoke('text-actions-replace', text, selectionId),
  openTextAccessibility: section => ipcRenderer.invoke('text-actions-accessibility', section),
  getTextActionsSetup: () => ipcRenderer.invoke('text-actions-setup-status'),
  configureTextActionsSetup: () => ipcRenderer.invoke('text-actions-setup-configure'),
  removeTextActionsSetup: () => ipcRenderer.invoke('text-actions-setup-remove'),
  closeTextActions: () => ipcRenderer.invoke('text-actions-close'),
  onSelectedTextCaptured: (callback) => {
    const sub = (_event, payload) => callback(payload);
    ipcRenderer.on('text-actions-selection', sub);
    return () => ipcRenderer.removeListener('text-actions-selection', sub);
  },

  // --- Window Management ---
  closeWindow: () => ipcRenderer.invoke('close-window'),
  minimizeWindow: () => ipcRenderer.invoke('minimize-window'),
  minimizeToHead: () => ipcRenderer.invoke('minimize-to-head'),
  quitApp: () => ipcRenderer.invoke('quit-app'),
  resizeWindow: (w, h) => ipcRenderer.invoke('resize-window', { width: w, height: h }),
  showChat: () => ipcRenderer.send('show-chat'),
  showSettings: () => ipcRenderer.send('show-settings'),
  showWorkSettings: () => ipcRenderer.send('show-work-settings'),
  showWorkNotes: () => ipcRenderer.send('show-work-notes'),
  showWorkAgenda: () => ipcRenderer.send('show-work-agenda'),
  showWorkNativeNotes: () => ipcRenderer.send('show-work-native-notes'),
  getPendingQuickMeeting: () => ipcRenderer.invoke('metis-quick:pending'),
  acknowledgeQuickMeeting: id => ipcRenderer.invoke('metis-quick:ack', id),
  onQuickMeetingRequest: callback => {
    const handler = (_event, request) => callback(request);
    ipcRenderer.on('quick-meeting-request', handler);
    return () => ipcRenderer.removeListener('quick-meeting-request', handler);
  },
  showSusurro: () => ipcRenderer.send('show-susurro'),
  togglePin: () => ipcRenderer.send('toggle-pin'),
  isPinned: () => ipcRenderer.invoke('is-pinned'),
  isMinimized: () => ipcRenderer.invoke('is-minimized'),
  isMaximized: () => ipcRenderer.invoke('is-maximized'),
  startResizing: () => ipcRenderer.send('start-resizing'),
  updateChatPin: (pinned) => ipcRenderer.send('update-chat-pin', pinned),
  floatingHeadClick: () => ipcRenderer.send('floating-head-click'),
  moveFloatingHead: (delta) => ipcRenderer.send('move-floating-head', delta),
  toggleMic: (enabled) => ipcRenderer.send('toggle-mic', enabled),
  toggleAudio: (enabled) => ipcRenderer.send('toggle-audio', enabled),
  requestMicrophoneAccess: () => ipcRenderer.invoke('media-request-microphone-access'),
  getScreenAccess: () => ipcRenderer.invoke('media-get-screen-access'),
  requestScreenAccess: () => ipcRenderer.invoke('media-request-screen-access'),
  openScreenCaptureSettings: () => ipcRenderer.invoke('media-open-screen-settings'),

  // --- Chat & Persistence ---
  getChat: () => ipcRenderer.invoke('get-chat-history'),
  saveChat: (history) => ipcRenderer.send('save-chat-history', history),
  updateChatStatus: (hasMessages) => ipcRenderer.send('chat-status-update', { hasMessages }),
  updateTokens: (count) => ipcRenderer.invoke('update-tokens', count),
  getTotalTokens: () => ipcRenderer.invoke('get-total-tokens'),
  endSession: (type, history) => ipcRenderer.invoke('end-session', type, history),
  commandWindowReady: () => ipcRenderer.send('command-window-ready'),
  chatWindowReady: () => ipcRenderer.send('chat-window-ready'),

  // --- Tasks ---
  scheduleTask: (data) => ipcRenderer.invoke('schedule-task', data),
  getTasks: () => ipcRenderer.invoke('get-tasks'),
  deleteTask: (id) => ipcRenderer.invoke('delete-task', id),
  onExecuteTask: (callback) => {
    const sub = (_event, task) => callback(task);
    ipcRenderer.on('execute-scheduled-task', sub);
    return () => ipcRenderer.removeListener('execute-scheduled-task', sub);
  },

  // --- Voice & Susurro (Transcription) ---
  onStartVoice: (callback) => {
    const sub = (_event) => callback();
    ipcRenderer.on('start-voice', sub);
    return () => ipcRenderer.removeListener('start-voice', sub);
  },
  onVoiceSend: (callback) => {
    const sub = (_event) => callback();
    ipcRenderer.on('voice-send', sub);
    return () => ipcRenderer.removeListener('voice-send', sub);
  },
  startSusurroLive: (persona) => ipcRenderer.invoke('susurro-start-live', persona),
  stopSusurroLive: () => ipcRenderer.invoke('susurro-stop-live'),
  sendSusurroChunk: (base64, seq) => ipcRenderer.send('susurro-send-chunk', base64, seq),
  endSusurroAudioStream: () => ipcRenderer.send('susurro-audio-stream-end'),
  onSusurroLiveDelta: (callback) => {
    const sub = (_event, delta) => callback(delta);
    ipcRenderer.on('susurro-live-delta', sub);
    return () => ipcRenderer.removeListener('susurro-live-delta', sub);
  },
  onSusurroLiveStatus: (callback) => {
    const sub = (_event, status) => callback(status);
    ipcRenderer.on('susurro-live-status', sub);
    return () => ipcRenderer.removeListener('susurro-live-status', sub);
  },
  onToggleSusurroTranscriptionSignal: (callback) => {
    const sub = (_event) => callback();
    ipcRenderer.on('toggle-susurro-transcription-signal', sub);
    return () => ipcRenderer.removeListener('toggle-susurro-transcription-signal', sub);
  },
  onStartSusurro: (callback) => {
    const sub = (_event) => callback();
    ipcRenderer.on('start-susurro', sub);
    return () => ipcRenderer.removeListener('start-susurro', sub);
  },
  onStopSusurro: (callback) => {
    const sub = (_event) => callback();
    ipcRenderer.on('stop-susurro', sub);
    return () => ipcRenderer.removeListener('stop-susurro', sub);
  },
  onInterviewCaptureShortcut: (callback) => {
    const sub = (_event) => callback();
    ipcRenderer.on('interview-capture-screen', sub);
    return () => ipcRenderer.removeListener('interview-capture-screen', sub);
  },
  onInterviewQuickAnswerShortcut: (callback) => {
    const sub = (_event) => callback();
    ipcRenderer.on('interview-quick-answer', sub);
    return () => ipcRenderer.removeListener('interview-quick-answer', sub);
  },
  askSusurroTranscript: (data) => ipcRenderer.invoke('ask-susurro-transcript', data),

  // --- Interview Copilot ---
  createInterviewSession: (config, options) => ipcRenderer.invoke('interview-create-session', config, options),
  createInterviewTestSession: (sourceSessionId) => ipcRenderer.invoke('interview-create-test-session', sourceSessionId),
  listInterviewSessions: () => ipcRenderer.invoke('interview-list-sessions'),
  listInterviewDocuments: () => ipcRenderer.invoke('interview-list-documents'),
  saveInterviewDocument: (document) => ipcRenderer.invoke('interview-save-document', document),
  deleteInterviewDocument: (documentId) => ipcRenderer.invoke('interview-delete-document', documentId),
  loadInterviewSession: (sessionId) => ipcRenderer.invoke('interview-load-session', sessionId),
  updateInterviewSession: (sessionId, patch) => ipcRenderer.invoke('interview-update-session', sessionId, patch),
  finishInterviewSession: (sessionId, options) => ipcRenderer.invoke('interview-finish-session', sessionId, options),
  archiveInterviewSession: (sessionId) => ipcRenderer.invoke('interview-archive-session', sessionId),
  deleteInterviewSession: (sessionId) => ipcRenderer.invoke('interview-delete-session', sessionId),
  summarizeInterviewSession: (sessionId) => ipcRenderer.invoke('interview-summarize-session', sessionId),
  saveInterviewTurn: (sessionId, turn) => ipcRenderer.invoke('interview-save-turn', sessionId, turn),
  saveInterviewTurns: (sessionId, turns) => ipcRenderer.invoke('interview-save-turns', sessionId, turns),
  startInterviewSource: (options) => ipcRenderer.invoke('interview-start-source', options),
  stopInterviewSource: (sessionId, source) => ipcRenderer.invoke('interview-stop-source', sessionId, source),
  stopInterviewTranscription: (sessionId) => ipcRenderer.invoke('interview-stop-transcription', sessionId),
  sendInterviewAudioChunk: (payload) => ipcRenderer.send('interview-send-audio-chunk', payload),
  endInterviewAudioStream: (sessionId, source) => ipcRenderer.send('interview-audio-stream-end', sessionId, source),
  flushInterviewTranscription: (sessionId, source) => ipcRenderer.invoke('interview-flush-transcription', sessionId, source),
  onInterviewTranscriptDelta: (callback) => {
    const sub = (_event, payload) => callback(payload);
    ipcRenderer.on('interview-transcript-delta', sub);
    return () => ipcRenderer.removeListener('interview-transcript-delta', sub);
  },
  onInterviewTranscriptionStatus: (callback) => {
    const sub = (_event, payload) => callback(payload);
    ipcRenderer.on('interview-transcription-status', sub);
    return () => ipcRenderer.removeListener('interview-transcription-status', sub);
  },
  requestInterviewAnswer: (args) => ipcRenderer.invoke('interview-request-answer', args),
  requestConversationSuggestions: (args) => ipcRenderer.invoke('interview-request-conversation-suggestions', args),
  expandConversationSuggestion: (args) => ipcRenderer.invoke('interview-expand-conversation-suggestion', args),
  cancelInterviewAnswer: (answerId) => ipcRenderer.invoke('interview-cancel-answer', answerId),
  onInterviewAnswerEvent: (callback) => {
    const sub = (_event, payload) => callback(payload);
    ipcRenderer.on('interview-answer-event', sub);
    return () => ipcRenderer.removeListener('interview-answer-event', sub);
  },
  analyzeInterviewScreen: (question) => ipcRenderer.invoke('interview-analyze-screen', question),
  startInterviewRecording: (sessionId, source) => ipcRenderer.invoke('interview-recording-start', sessionId, source),
  sendInterviewRecordingChunk: (sessionId, source, base64) => ipcRenderer.send('interview-recording-chunk', sessionId, source, base64),
  stopInterviewRecording: (sessionId, source) => ipcRenderer.invoke('interview-recording-stop', sessionId, source),

  // --- Screen Capture ---
  getSources: () => ipcRenderer.invoke('get-sources'),
  captureSource: (sourceId) => ipcRenderer.invoke('capture-source', sourceId),
  captureAllScreens: () => ipcRenderer.invoke('capture-all-screens'),
  onCaptureEvent: (callback) => {
    const sub = (_event) => callback();
    ipcRenderer.on('capture-event', sub);
    return () => ipcRenderer.removeListener('capture-event', sub);
  },

  // --- Personas & Suggestions ---
  getPersonas: () => ipcRenderer.invoke('get-personas'),
  savePersona: (persona) => ipcRenderer.invoke('save-persona', persona),
  deletePersona: (id) => ipcRenderer.invoke('delete-persona', id),
  toggleSuggestions: (show) => ipcRenderer.send('toggle-suggestions-window', show),
  generateSuggestion: (data) => ipcRenderer.invoke('generate-suggestion', data),
  onNewSuggestion: (callback) => {
    const sub = (_event, sug) => callback(sug);
    ipcRenderer.on('new-suggestion', sub);
    return () => ipcRenderer.removeListener('new-suggestion', sub);
  },
  saveSusurroMessage: (msg) => ipcRenderer.invoke('save-susurro-message', msg),

  // --- Translation Service ---
  translateText: (text, target) => ipcRenderer.invoke('susurro-translate', text, target),
  translateIncremental: (text, previousText, target) => ipcRenderer.invoke('susurro-translate-incremental', text, previousText, target),
  sendSusurroSetupComplete: () => ipcRenderer.send('susurro-setup-complete'),

  // --- Utility Tools ---
  openFileDialog: () => ipcRenderer.invoke('open-file-dialog'),
  searchWeb: (query) => ipcRenderer.invoke('search-web', query),
  getLolPlayerStats: (args) => ipcRenderer.invoke('get-lol-player-stats', args),
  openExternal: (url) => ipcRenderer.send('open-external', url),
  copyToClipboard: (text) => ipcRenderer.send('copy-to-clipboard', text),
  getSystemAudioSourceId: () => ipcRenderer.invoke('get-system-audio-source-id'),
  transcribeAudio: (base64) => ipcRenderer.invoke('transcribe-audio', base64),

  // --- Skills System ---
  saveSkill: (args) => ipcRenderer.invoke('save-skill', args),
  listSkills: () => ipcRenderer.invoke('list-skills'),
  loadSkill: (name) => ipcRenderer.invoke('load-skill', name),

  // --- Model Context Protocol ---
  getMcpStatus: () => ipcRenderer.invoke('mcp-get-status'),
  testMcpServer: (serverId) => ipcRenderer.invoke('mcp-test-server', serverId),
  reloadMcp: () => ipcRenderer.invoke('mcp-reload'),

  // --- Session Logger ---
  logSession: (data) => ipcRenderer.invoke('log-session', data),
  getLearnings: () => ipcRenderer.invoke('get-learnings'),
  getHermesDashboard: () => ipcRenderer.invoke('hermes-dashboard'),
  testHermesConnection: () => ipcRenderer.invoke('hermes-test-connection'),
  askHermes: (args) => ipcRenderer.invoke('hermes-ask', args),
  askHermesStream: (args) => ipcRenderer.invoke('hermes-ask-stream', args),
  onHermesStreamEvent: (callback) => {
    const sub = (_event, payload) => callback(payload);
    ipcRenderer.on('hermes-stream-event', sub);
    return () => ipcRenderer.removeListener('hermes-stream-event', sub);
  },
  rememberWithHermes: (args) => ipcRenderer.invoke('hermes-remember', args),
  ingestHermesDocument: (document) => ipcRenderer.invoke('hermes-ingest-document', document),
  syncHermesContext: () => ipcRenderer.invoke('hermes-sync-context'),

  // --- Settings ---
  getSettings: () => ipcRenderer.invoke('get-settings'),
  saveSettings: (settings) => ipcRenderer.invoke('save-settings', settings),
  setWindowOpacity: (opacity) => ipcRenderer.invoke('set-window-opacity', opacity),
  setCurrentWindowOpacity: (opacity) => ipcRenderer.invoke('set-current-window-opacity', opacity),
  applyStealthMode: (enabled) => ipcRenderer.invoke('apply-stealth-mode', enabled),
  getHistoryData: () => ipcRenderer.invoke('get-history-data'),
  onSettingsUpdated: (callback) => {
    const sub = (_event, settings) => callback(settings);
    ipcRenderer.on('settings-updated', sub);
    return () => ipcRenderer.removeListener('settings-updated', sub);
  },
  disableShortcuts: () => ipcRenderer.invoke('disable-shortcuts'),
  enableShortcuts: () => ipcRenderer.invoke('enable-shortcuts'),
});

/**
 * Agenda bridge for the application windows, so the copilot can render the same
 * calendar the dedicated agenda window shows. It lives at the top level because
 * that is the surface the view reads (`window.metisAgenda`); the agenda window
 * gets the identical shape from its own narrower preload.
 */
contextBridge.exposeInMainWorld('metisAgenda', {
  getWorkspaces: () => ipcRenderer.invoke('metis-notes:agenda-workspaces'),
  getSchedule: (range) => ipcRenderer.invoke('metis-notes:agenda-schedule', range),
  quickMeeting: (context) => ipcRenderer.invoke('metis-notes:quick-meeting', context),
});
