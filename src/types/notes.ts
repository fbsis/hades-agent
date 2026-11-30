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
