export interface Note {
  id: number;
  workspace: string;
  title: string;
  content: string;
  revision: number;
  archived?: boolean;
  reminder_at?: string | null;
  expires_at?: string | null;
  reminder_status?: string;
  repeat?: string;
}

export interface NoteWorkspace {
  id: string;
  name: string;
  color?: string;
}

export interface NoteSaveInput {
  workspace: string;
  title: string;
  content: string;
  revision?: number;
}

export type NotesResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; status?: number; conflict?: boolean };

export interface AgentConversationSummary {
  id: string;
  workspace: string;
  title: string;
  created_at?: string | null;
}

export interface AgentSource {
  id: string | number;
  type?: string;
  title?: string;
  workspace?: string;
}

export interface AgentMessage {
  id: number;
  role: 'user' | 'assistant' | 'tool' | string;
  content: string;
  status?: string;
  sources?: AgentSource[];
  created_at?: string | null;
}

export interface AgentProposal {
  id: string;
  tool: string;
  args: Record<string, unknown>;
  status: 'pending' | 'running' | 'applied' | 'dismissed' | 'failed' | string;
  created_at?: string | null;
  result?: unknown;
}

export interface AgentConversation {
  id: string;
  workspace: string;
  title: string;
  created_at?: string | null;
  messages: AgentMessage[];
  proposals: AgentProposal[];
}

export interface AgentStatus {
  configured: boolean;
  model?: string;
  environmentManaged?: boolean;
}

export type AgentStreamEvent =
  | { type: 'sources'; sources: AgentSource[] }
  | { type: 'delta'; text: string }
  | { type: 'tool'; name: string }
  | { type: 'proposal'; id: string; tool: string; args: Record<string, unknown> }
  | { type: 'done' }
  | { type: 'error'; message?: string };
