export type InterviewSource = 'interviewer' | 'candidate' | 'screen' | 'manual';
export type InterviewFlowStatus = 'idle' | 'starting' | 'listening' | 'answering' | 'stopping' | 'error';
export type InterviewSessionStatus = 'pending' | 'active' | 'completed' | 'archived';
export type InterviewLanguage = 'auto' | 'pt-BR' | 'en-US';
export type InterviewAnswerStyle = 'auto' | 'natural' | 'star' | 'technical';
export type MeetingMode = 'meeting' | 'interview';
export type MeetingKind = 'ad_hoc' | 'daily' | 'planning';
export type InterviewFormat = 'standard';
export type InterviewTranscriptionProvider = 'whisper-local';
export type InterviewAnswerVariant = 'answer' | 'quick' | 'shorter' | 'detail' | 'star' | 'code' | 'retry';

export interface InterviewContextDocument {
  id: string;
  title: string;
  content: string;
  createdAt: string;
  updatedAt: string;
}

export interface QuickMeetingRequest {
  id: string;
  config: InterviewConfig;
  agendaEvent?: { id: string; start: string; end: string };
  /** Set when the request refers to a meeting that is already running. */
  resume?: boolean;
  sessionId?: string;
}

export interface InterviewConfig {
  quickMeeting?: boolean;
  agendaEventId?: string;
  agendaEventStart?: string;
  agendaEventEnd?: string;
  learnAfterFinish?: boolean;
  workspaceId?: string;
  syncTranscript?: boolean;
  mode: MeetingMode;
  meetingKind?: MeetingKind;
  interviewFormat: InterviewFormat;
  title: string;
  description: string;
  role: string;
  company: string;
  topics: string;
  resume: string;
  jobDescription: string;
  language: InterviewLanguage;
  answerStyle: InterviewAnswerStyle;
  transcriptionProvider: InterviewTranscriptionProvider;
  extraInstructions: string;
  transcribeMicrophone: boolean;
  saveTranscript: boolean;
  retainAudio: boolean;
  contextDocumentIds: string[];
}

export interface ConversationSuggestion {
  id: string;
  rank: number;
  probability: number;
  type: 'say' | 'question' | 'social';
  title: string;
  intent: string;
  mood: string;
  motivation: string;
}

export interface ConversationSuggestionSet {
  generatedAt: string;
  suggestions: ConversationSuggestion[];
}

export interface ConversationSuggestionExpansion {
  quickResponses: string[];
  deepDive: string[];
}

export interface TranscriptTurn {
  id: string;
  sessionId: string;
  source: InterviewSource;
  text: string;
  pendingText: string;
  startedAt: string;
  endedAt?: string;
  isFinal: boolean;
  isQuestion: boolean;
  answerId?: string;
  visualContext?: string;
  lastSequence?: number;
  fragments?: string[];
  fragmentTimestamps?: string[];
}

export interface InterviewAnswer {
  id: string;
  sessionId: string;
  turnId?: string;
  question: string;
  text: string;
  status: 'streaming' | 'complete' | 'failed' | 'cancelled';
  provider: 'openai';
  variant: InterviewAnswerVariant;
  createdAt: string;
  completedAt?: string;
  error?: string;
}

export interface InterviewAudioArtifact {
  source: 'interviewer' | 'candidate';
  path: string;
  durationMs?: number;
  bytes: number;
}

export interface InterviewSession {
  id: string;
  isTestMode?: boolean;
  sourceSessionId?: string;
  status: InterviewSessionStatus;
  title: string;
  createdAt?: string;
  startedAt?: string;
  updatedAt: string;
  endedAt?: string;
  config: InterviewConfig;
  transcript: TranscriptTurn[];
  answers: InterviewAnswer[];
  visualContext?: string;
  summary?: string;
  summaryAt?: string;
  summaryProvider?: 'openai' | 'hermes';
  workSync?: { status: string; error?: string; learningId?: string | null; syncedAt?: string | null };
  audioArtifacts?: InterviewAudioArtifact[];
  hasRecording?: boolean;
  hermesMemory?: {
    status: 'pending' | 'synced';
    attempts: number;
    memoryId?: string;
    syncedAt?: string;
    lastAttemptAt?: string;
    response?: string;
    error?: string;
    summary?: string;
    summaryProvider?: 'openai' | 'existing';
    summaryModel?: string;
    summaryResponseId?: string | null;
    summaryUsage?: Record<string, unknown> | null;
  };
  mcpMemory?: {
    status?: 'pending' | 'sending' | 'partial' | 'synced' | 'failed';
    summary?: string;
    summaryProvider?: 'openai' | 'existing';
    summaryModel?: string;
    summaryError?: string;
    servers: Record<string, {
      status: 'pending' | 'sending' | 'partial' | 'synced' | 'failed';
      attempts: number;
      serverName?: string;
      tool?: string;
      parts?: number;
      conversationSynced?: boolean;
      summarySynced?: boolean;
      lastAttemptAt?: string;
      syncedAt?: string;
      response?: string;
      error?: string;
    }>;
  };
}

/**
 * Payload of the session list: everything except the heavy per-turn data.
 * The list never renders a transcript, so the full session is fetched on open.
 */
export type InterviewSessionSummary = Omit<InterviewSession, 'transcript' | 'answers' | 'audioArtifacts'>;

export interface InterviewTranscriptDelta {
  sessionId: string;
  source: 'interviewer' | 'candidate';
  turnId: string;
  sequence: number;
  text: string;
  isFinal: boolean;
  replacePending?: boolean;
  timestamp: string;
}

export interface InterviewTranscriptionStatus {
  sessionId: string;
  source: 'interviewer' | 'candidate';
  turnId?: string;
  sequence?: number;
  status: 'connecting' | 'ready' | 'reconnecting' | 'closed' | 'error';
  provider?: InterviewTranscriptionProvider;
  attempt?: number;
  error?: string;
}

export interface InterviewAnswerEvent {
  sessionId: string;
  answerId: string;
  source: 'answer';
  turnId?: string;
  sequence: number;
  type: 'start' | 'delta' | 'tool' | 'end' | 'error' | 'cancelled';
  text?: string;
  error?: string;
  provider?: 'openai';
}

export interface InterviewScreenAnalysis {
  summary: string;
  detectedQuestion: string;
  extractedText: string;
  programmingQuestionVisible: boolean;
  directAnswer: string;
  confidence: number;
  context: string;
}

export const DEFAULT_INTERVIEW_CONFIG: InterviewConfig = {
  mode: 'meeting',
  meetingKind: 'ad_hoc',
  interviewFormat: 'standard',
  title: '',
  description: '',
  role: '',
  company: '',
  topics: '',
  resume: '',
  jobDescription: '',
  language: 'auto',
  answerStyle: 'auto',
  transcriptionProvider: 'whisper-local',
  extraInstructions: '',
  transcribeMicrophone: false,
  saveTranscript: true,
  retainAudio: true,
  contextDocumentIds: []
};
