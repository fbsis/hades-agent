import type {
  InterviewAnswer,
  InterviewAnswerEvent,
  InterviewAnswerVariant,
  InterviewConfig,
  QuickMeetingRequest,
  ConversationSuggestion,
  ConversationSuggestionExpansion,
  ConversationSuggestionSet,
  InterviewContextDocument,
  InterviewScreenAnalysis,
  InterviewSession,
  InterviewSessionSummary,
  InterviewTranscriptDelta,
  InterviewTranscriptionStatus,
  TranscriptTurn
} from './interview';

/**
 * Standardized response from the Electron backend.
 */
export interface IPCResponse<T = any> {
  success: boolean;
  data?: T;
  error?: string;
}

export interface ElectronAPI {
  // Window Control
  closeWindow: () => Promise<IPCResponse<void>>;
  minimizeWindow: () => Promise<IPCResponse<void>>;
  minimizeToHead: () => Promise<IPCResponse<void>>;
  quitApp: () => Promise<IPCResponse<void>>;
  resizeWindow: (width: number, height: number) => Promise<IPCResponse<void>>;
  togglePin: () => void;
  isPinned: () => Promise<boolean>;
  isMinimized: () => Promise<boolean>;
  isMaximized: () => Promise<boolean>;
  startResizing: () => void;
  showSettings: () => void;
  showWorkSettings: () => void;
  showWorkNotes: () => void;
  showWorkAgenda: () => void;
  showWorkNativeNotes: () => void;
  getPendingQuickMeeting: () => Promise<QuickMeetingRequest | null>;
  acknowledgeQuickMeeting: (id: string) => Promise<void>;
  onQuickMeetingRequest: (callback: (request: QuickMeetingRequest) => void) => () => void;
  showSusurro: () => void;
  floatingHeadClick: () => void;
  moveFloatingHead: (delta: { x: number; y: number }) => void;
  toggleMic: (enabled: boolean) => void;
  toggleAudio: (enabled: boolean) => void;
  requestMicrophoneAccess: () => Promise<IPCResponse<MicrophoneAccessResult>>;
  getScreenAccess: () => Promise<IPCResponse<ScreenAccessResult>>;
  requestScreenAccess: () => Promise<IPCResponse<ScreenAccessResult>>;
  openScreenCaptureSettings: () => Promise<IPCResponse<boolean>>;
  
  // Messaging & Notifications
  sendMessage: (text: string, image?: string | null) => void;
  showNotification: (text: string) => void;
  onNewChatMessage: (callback: (msg: string, img?: string) => void) => () => void;
  askOpenAIChatStream: (args: OpenAIChatInput & { streamId: string }) => Promise<IPCResponse<OpenAIChatResult>>;
  onOpenAIChatStreamEvent: (callback: (event: OpenAIChatStreamEvent) => void) => () => void;
  onFocusInput: (callback: () => void) => () => void;
  onOpenCommandPanel: (callback: (panel: 'command' | 'chat' | 'history' | 'settings' | 'transcription' | 'voice') => void) => () => void;
  setActiveCommandPanel: (panel: 'command' | 'chat' | 'history' | 'settings' | 'transcription' | 'voice') => void;
  onNotify: (callback: (message: string) => void) => () => void;
  notifHidden: () => void;
  getSelectedText: () => Promise<IPCResponse<SelectedTextPayload | null>>;
  runSelectedTextAction: (args: TextActionRequest) => Promise<IPCResponse<string>>;
  copySelectedTextResult: (text: string) => Promise<IPCResponse<void>>;
  replaceSelectedText: (text: string, selectionId?: string) => Promise<IPCResponse<void>>;
  openTextAccessibility: (section?: 'accessibility' | 'automation' | 'services') => Promise<void>;
  getTextActionsSetup: () => Promise<IPCResponse<TextActionsSetupState>>;
  configureTextActionsSetup: () => Promise<IPCResponse<TextActionsSetupState>>;
  removeTextActionsSetup: () => Promise<IPCResponse<TextActionsSetupState>>;
  closeTextActions: () => Promise<IPCResponse<void>>;
  onSelectedTextCaptured: (callback: (payload: SelectedTextPayload) => void) => () => void;
  
  // Screen Capture
  getSources: () => Promise<any[]>;
  captureSource: (sourceId: string) => Promise<string>;
  captureAllScreens: () => Promise<string | string[]>;
  onCaptureEvent: (callback: () => void) => () => void;
  
  // Chat History & Tokens
  getChat: () => Promise<IPCResponse<any[]>>;
  saveChat: (history: any[]) => void;
  updateChatStatus: (hasMessages: boolean) => void;
  endSession: (type?: string, history?: any[]) => Promise<IPCResponse<any>>;
  getTotalTokens: () => Promise<IPCResponse<number>>;
  updateTokens: (count: number) => Promise<IPCResponse<number>>;
  commandWindowReady: () => void;
  chatWindowReady: () => void;
  
  // Susurro (Live Transcription)
  startSusurroLive: (personaPrompt?: string) => Promise<IPCResponse<boolean>>;
  stopSusurroLive: () => Promise<IPCResponse<void>>;
  sendSusurroChunk: (base64: string, seq: number) => void;
  endSusurroAudioStream: () => void;
  onSusurroLiveDelta: (callback: (delta: any) => void) => () => void;
  onSusurroLiveStatus: (callback: (status: string) => void) => () => void;
  onToggleSusurroTranscriptionSignal: (callback: () => void) => () => void;
  onStartSusurro: (callback: () => void) => () => void;
  onStopSusurro: (callback: () => void) => () => void;
  onInterviewCaptureShortcut: (callback: () => void) => () => void;
  onInterviewQuickAnswerShortcut: (callback: () => void) => () => void;
  generateSuggestion: (data: { transcription: string, personaPrompt: string }) => Promise<IPCResponse<string>>;
  askSusurroTranscript: (data: { question: string; transcript: string; personaPrompt?: string }) => Promise<IPCResponse<{ text: string; provider: string }>>;
  saveSusurroMessage: (msg: any) => Promise<IPCResponse<void>>;

  // Interview Copilot
  createInterviewSession: (
    config: InterviewConfig,
    options?: { status?: 'active' | 'pending' }
  ) => Promise<IPCResponse<InterviewSession>>;
  createInterviewTestSession: (sourceSessionId: string) => Promise<IPCResponse<InterviewSession>>;
  listInterviewSessions: () => Promise<IPCResponse<InterviewSessionSummary[]>>;
  listInterviewDocuments: () => Promise<IPCResponse<InterviewContextDocument[]>>;
  saveInterviewDocument: (document: Partial<InterviewContextDocument>) => Promise<IPCResponse<InterviewContextDocument>>;
  deleteInterviewDocument: (documentId: string) => Promise<IPCResponse<boolean>>;
  loadInterviewSession: (sessionId: string) => Promise<IPCResponse<InterviewSession | null>>;
  updateInterviewSession: (sessionId: string, patch: Partial<InterviewSession>) => Promise<IPCResponse<InterviewSession>>;
  finishInterviewSession: (sessionId: string, options?: { forceCompleted?: boolean }) => Promise<IPCResponse<InterviewSession>>;
  archiveInterviewSession: (sessionId: string) => Promise<IPCResponse<InterviewSession>>;
  deleteInterviewSession: (sessionId: string) => Promise<IPCResponse<boolean>>;
  summarizeInterviewSession: (sessionId: string) => Promise<IPCResponse<InterviewSession>>;
  saveInterviewTurn: (sessionId: string, turn: TranscriptTurn) => Promise<IPCResponse<TranscriptTurn>>;
  saveInterviewTurns: (sessionId: string, turns: TranscriptTurn[]) => Promise<IPCResponse<TranscriptTurn[]>>;
  startInterviewSource: (options: {
    sessionId: string;
    source: 'interviewer' | 'candidate';
    language: string;
    provider: 'whisper-local';
    customVocabulary?: string[];
  }) => Promise<IPCResponse<boolean>>;
  stopInterviewSource: (sessionId: string, source: 'interviewer' | 'candidate') => Promise<IPCResponse<boolean>>;
  stopInterviewTranscription: (sessionId: string) => Promise<IPCResponse<boolean>>;
  sendInterviewAudioChunk: (payload: { sessionId: string; source: 'interviewer' | 'candidate'; base64: string; sequence: number }) => void;
  endInterviewAudioStream: (sessionId: string, source: 'interviewer' | 'candidate') => void;
  flushInterviewTranscription: (sessionId: string, source: 'interviewer' | 'candidate') => Promise<IPCResponse<boolean>>;
  onInterviewTranscriptDelta: (callback: (delta: InterviewTranscriptDelta) => void) => () => void;
  onInterviewTranscriptionStatus: (callback: (status: InterviewTranscriptionStatus) => void) => () => void;
  requestInterviewAnswer: (args: {
    sessionId: string;
    answerId: string;
    turnId?: string;
    question: string;
    turns: TranscriptTurn[];
    config: InterviewConfig;
    visualContext?: string;
    sessionSummary?: string;
    quickFragments?: string[];
    quickComment?: string;
    variant: InterviewAnswerVariant;
  }) => Promise<IPCResponse<InterviewAnswer>>;
  requestConversationSuggestions: (args: {
    sessionId: string;
    turns: TranscriptTurn[];
    hint?: string;
    excludedSuggestions?: string[];
  }) => Promise<IPCResponse<ConversationSuggestionSet>>;
  expandConversationSuggestion: (args: {
    sessionId: string;
    turns: TranscriptTurn[];
    suggestion: ConversationSuggestion;
  }) => Promise<IPCResponse<ConversationSuggestionExpansion>>;
  cancelInterviewAnswer: (answerId: string) => Promise<IPCResponse<boolean>>;
  onInterviewAnswerEvent: (callback: (event: InterviewAnswerEvent) => void) => () => void;
  analyzeInterviewScreen: (question?: string) => Promise<IPCResponse<InterviewScreenAnalysis>>;
  startInterviewRecording: (sessionId: string, source: 'interviewer' | 'candidate') => Promise<IPCResponse<boolean>>;
  sendInterviewRecordingChunk: (sessionId: string, source: 'interviewer' | 'candidate', base64: string) => void;
  stopInterviewRecording: (sessionId: string, source: 'interviewer' | 'candidate') => Promise<IPCResponse<any>>;
  
  // Tools & IPC
  openFileDialog: () => Promise<string | null>;
  searchWeb: (query: string) => Promise<any>;

  
  // Skills System
  saveSkill: (args: { name: string, description: string, procedure: string }) => Promise<IPCResponse<any>>;
  listSkills: () => Promise<IPCResponse<any[]>>;
  loadSkill: (name: string) => Promise<IPCResponse<string>>;

  // Model Context Protocol
  getMcpStatus: () => Promise<IPCResponse<McpStatus>>;
  testMcpServer: (serverId: string) => Promise<IPCResponse<McpServerTestResult>>;
  reloadMcp: () => Promise<IPCResponse<McpStatus>>;

  // Session Logging
  logSession: (data: any) => Promise<IPCResponse<any>>;
  getLearnings: () => Promise<IPCResponse<string>>;
  getHermesDashboard: () => Promise<IPCResponse<HermesDashboard>>;
  testHermesConnection: () => Promise<IPCResponse<any>>;
  askHermes: (args: HermesAskInput) => Promise<IPCResponse<HermesAskResult>>;
  askHermesStream: (args: HermesAskInput & { streamId: string }) => Promise<IPCResponse<HermesAskResult>>;
  onHermesStreamEvent: (callback: (event: HermesStreamEvent) => void) => () => void;
  rememberWithHermes: (args: HermesMemoryInput) => Promise<IPCResponse<HermesAskResult>>;
  ingestHermesDocument: (document: HermesDocumentInput) => Promise<IPCResponse<HermesAskResult>>;
  syncHermesContext: () => Promise<IPCResponse<HermesAskResult>>;

  scheduleTask: (args: any) => Promise<IPCResponse<any>>;

  getTasks: () => Promise<IPCResponse<any[]>>;
  deleteTask: (id: string) => Promise<IPCResponse<void>>;
  onExecuteTask: (callback: (task: any) => void) => () => void;
  showChat: () => void;
  translateText: (text: string, targetLanguage: string) => Promise<IPCResponse<string>>;
  translateIncremental: (text: string, previousText: string, targetLanguage: string) => Promise<IPCResponse<string>>;
  transcribeAudio: (base64: string) => Promise<IPCResponse<string>>;
  getSystemAudioSourceId: () => Promise<IPCResponse<string>>;
  updateChatPin: (pinned: boolean) => void;
  getPersonas: () => Promise<IPCResponse<any[]>>;
  savePersona: (persona: any) => Promise<IPCResponse<void>>;
  deletePersona: (id: string) => Promise<IPCResponse<void>>;

  // Voice Recording
  onStartVoice: (callback: () => void) => () => void;
  onVoiceSend: (callback: () => void) => () => void;

  // Translation & Setup
  sendSusurroSetupComplete: () => void;
  downloadTranslationModel: () => void;
  onTranslationDownloadProgress: (callback: (progress: number) => void) => () => void;
  onTranslationDownloadStatus: (callback: (status: string) => void) => () => void;
  onTranslationDownloadComplete: (callback: () => void) => () => void;
  onTranslationDownloadError: (callback: (error: string) => void) => () => void;

  // Suggestions
  toggleSuggestions: (enabled: boolean) => void;
  onNewSuggestion: (callback: (text: string) => void) => () => void;

  // --- Settings ---
  getSettings: () => Promise<SettingsData>;
  saveSettings: (settings: SettingsData) => Promise<IPCResponse<void>>;
  setWindowOpacity: (opacity: number) => Promise<IPCResponse<number>>;
  setCurrentWindowOpacity: (opacity: number) => Promise<IPCResponse<number>>;
  applyStealthMode: (enabled: boolean) => Promise<IPCResponse<void>>;
  getHistoryData: () => Promise<IPCResponse<{ susurroHistory: any[], chatHistory: any[] }>>;
  onSettingsUpdated: (callback: (settings: SettingsData) => void) => () => void;
  disableShortcuts: () => Promise<IPCResponse<void>>;
  enableShortcuts: () => Promise<IPCResponse<void>>;

  // Misc
  openExternal: (url: string) => void;
  copyToClipboard: (text: string) => void;
}

export interface MicrophoneAccessResult {
  granted: boolean;
  status: 'not-determined' | 'granted' | 'denied' | 'restricted' | 'unknown';
}

/**
 * Screen & system audio recording is a separate macOS authorization. There is
 * no programmatic prompt: it is raised by the first capture attempt, so the
 * status is the only reliable signal.
 */
export type ScreenAccessResult = MicrophoneAccessResult;

export interface AudioSettings {
  inputDeviceId: string;
  outputDeviceId: string;
  micEnabled: boolean;
  micVolume: number;
  systemAudioEnabled: boolean;
  systemAudioVolume: number;
}

export interface OpenAIChatInput {
  prompt: string;
  history: Array<{ sender?: string; role?: string; text?: string; content?: string }>;
  image?: string;
  codingQuestion?: boolean;
  mode?: string;
  preferredAnswerStyle?: string;
}

export interface OpenAIChatResult {
  text: string;
  model?: string;
  usage?: Record<string, unknown> | null;
  responseId?: string | null;
  output?: Array<Record<string, unknown>>;
  toolCalls?: Array<{ callId: string; name: string; arguments: string }>;
  mcpCalls?: Array<{ name: string; server?: string; success: boolean; error?: string }>;
}

export interface OpenAIChatStreamEvent {
  streamId: string;
  type: 'delta' | 'tool' | 'end' | 'error';
  text?: string;
  error?: string;
  data?: Record<string, unknown>;
}

export interface GeneralSettings {
  openaiApiKey: string;
  tavilyApiKey: string;
  stealthMode: boolean;
  windowOpacity: number;
  dreamingEnabled: boolean;
  dreamingModel: string;
  openAiDreamingMigrated?: boolean;
  retainAudioDefaultEnabledMigrated?: boolean;
}

export interface HermesSettings {
  enabled: boolean;
  baseUrl: string;
  apiKey: string;
  sessionKey: string;
  model: string;
  timeoutMs: number;
  maxContextChars: number;
  meetingSummaryMaxChars: number;
  useAsPrimaryAgent: boolean;
  useForExternalActions: boolean;
  useForMemory: boolean;
  autoForwardConversations: boolean;
  autoForwardTasksPersonas: boolean;
  autoSummarizeMeetings: boolean;
}

export type McpTransport = 'stdio' | 'streamable-http' | 'sse';

export interface McpServerSettings {
  id: string;
  name: string;
  enabled: boolean;
  transport: McpTransport;
  command?: string;
  args?: string[];
  cwd?: string;
  env?: Record<string, string>;
  url?: string;
  authType?: 'none' | 'bearer' | 'x-api-key';
  headers?: Record<string, string>;
  allowedTools?: string[];
  allowResources?: boolean;
  allowPrompts?: boolean;
  meetingKnowledge?: {
    enabled: boolean;
    tool?: string;
    titleField?: string;
    contentField?: string;
    maxContentBytes?: number;
    arguments?: Record<string, unknown>;
    conversationArguments?: Record<string, unknown>;
  };
  memoryContext?: {
    enabled: boolean;
    tool?: string;
    queryField?: string;
    maxResultChars?: number;
    arguments?: Record<string, unknown>;
  };
}

export interface McpSettings {
  enabled: boolean;
  maxToolRounds: number;
  maxToolCalls: number;
  toolTimeoutMs: number;
  maxResultChars: number;
  servers: McpServerSettings[];
}

export interface McpToolSummary {
  name: string;
  description: string;
  readOnlyHint?: boolean;
  allowed?: boolean;
}

export interface McpServerStatus {
  id: string;
  name: string;
  enabled: boolean;
  connected: boolean;
  tools: McpToolSummary[];
  resources?: Array<{ name: string; uri: string }>;
  prompts?: McpToolSummary[];
  error?: string;
}

export interface McpStatus {
  enabled: boolean;
  servers: McpServerStatus[];
  toolCount: number;
  resourceCount?: number;
  promptCount?: number;
}

export interface McpServerTestResult {
  connected: boolean;
  server: string;
  tools: McpToolSummary[];
  resources?: Array<{ name: string; uri: string }>;
  prompts?: McpToolSummary[];
}

export type AssistantMode = 'auto' | 'interview' | 'help' | 'idea' | 'coding';
export type AssistantAnswerStyle = 'auto' | 'short' | 'structured' | 'code' | 'code_explained';

export interface AssistantSettings {
  mode: AssistantMode;
  delegationEnabled: boolean;
  compactContext: boolean;
  preferredAnswerStyle: AssistantAnswerStyle;
}

export interface ShortcutsSettings {
  toggleCommand: string;
  toggleSettings: string;
  toggleSusurro: string;
  toggleVoice: string;
  selectedTextActions: string;
  interviewQuickAnswer: string;
  interviewCaptureScreen: string;
}

export type TextActionKind = 'translate' | 'simplify' | 'explain' | 'summarize' | 'proofread' | 'rewrite' | 'professional' | 'friendly' | 'shorten' | 'expand' | 'custom';

export interface TextActionsSetupState {
  supported: boolean; shortcut: string; shortcutRegistered: boolean; openaiConfigured: boolean; accessibility: boolean;
  servicesInstalled: number; helperReady: boolean; error?: string; message?: string; cancelled?: boolean;
}

export interface SelectedTextPayload {
  result?: string;
  autoAction?: TextActionKind;
  selectionId?: string;
  canReplace?: boolean;
  shortcut?: string;
  text?: string;
  error?: string;
}

export interface TextActionRequest {
  selectionId?: string;
  action: TextActionKind;
  text: string;
  customInstruction?: string;
}

export interface WindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LayoutSettings {
  commandBounds?: WindowBounds | null;
  floatingHeadBounds?: WindowBounds | null;
}

export interface SettingsData {
  audio: AudioSettings;
  general: GeneralSettings;
  hermes: HermesSettings;
  mcp: McpSettings;
  assistant: AssistantSettings;
  interview?: InterviewConfig;
  layout?: LayoutSettings;
  shortcuts?: ShortcutsSettings;
}

export interface HermesAskInput {
  prompt: string;
  context?: string;
  instruction?: string;
  mode?: AssistantMode | string;
  preferredAnswerStyle?: AssistantAnswerStyle | string;
  includeLocalContext?: boolean;
  maxOutputTokens?: number;
  timeoutMs?: number;
  logType?: string;
  primaryAgent?: boolean;
  streamId?: string;
}

export interface HermesAskResult {
  success: boolean;
  text?: string;
  model?: string;
  usage?: Record<string, any> | null;
  sessionKey?: string;
  durationMs?: number;
  error?: string;
}

export interface HermesStreamEvent {
  streamId: string;
  type: 'start' | 'delta' | 'tool' | 'end' | 'error' | 'cancelled';
  text?: string;
  error?: string;
  data?: Record<string, any>;
  result?: HermesAskResult;
}

export interface HermesDocumentInput {
  title: string;
  text: string;
  type?: string;
  source?: string;
  metadata?: Record<string, any>;
}

export interface HermesMemoryInput {
  kind?: string;
  title?: string;
  source?: string;
  text: string;
}

export interface HermesUsageEntry {
  id: string;
  timestamp: string;
  type: string;
  success: boolean;
  durationMs?: number;
  promptChars?: number;
  responseChars?: number;
  model?: string;
  error?: string;
}

export interface HermesDashboard {
  connected: boolean;
  enabled: boolean;
  reason?: string;
  error?: string;
  config?: Record<string, any>;
  counts?: {
    requests: number;
    failures: number;
    promptChars: number;
    responseChars: number;
    estimatedTokens: number;
  };
  recentRequests?: HermesUsageEntry[];
}

declare global {
  interface Window {
    electron?: ElectronAPI;
    metisAgenda?: {
      getWorkspaces: () => Promise<import('./agenda').AgendaWorkspace[]>;
      getSchedule: (range: { start: string; end: string; workspace: string }) => Promise<import('./agenda').AgendaEvent[]>;
      quickMeeting: (context: { title: string; description: string; workspace: string; agendaEvent: { id: string; start: string; end: string } }) => Promise<unknown>;
    };
  }
}
