import type { Note } from '../types/notes';

const CACHE_STORAGE_KEY = 'metis.notes.cache.v1';
const DRAFT_STORAGE_KEY = 'metis.notes.drafts.v1';
const CACHE_LIMIT = 400;
const DRAFT_LIMIT = 40;

function storage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/** Newest first: the API has no timestamps, so the id is the only order. */
export function sortNotes(notes: Note[]): Note[] {
  return [...notes].sort((a, b) => b.id - a.id);
}

/** Notes are HTML; the list only needs readable text. */
export function notePreview(html: string, limit = 90): string {
  const text = String(html || '')
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/(p|div|li|h[1-6])>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text;
}

export function filterNotes(notes: Note[], query: string): Note[] {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return notes;
  return notes.filter(note => (
    `${note.title} ${notePreview(note.content, 2000)}`.toLocaleLowerCase().includes(needle)
  ));
}

// --- cache -----------------------------------------------------------------

export function readNotesCache(): Note[] {
  try {
    const raw = storage()?.getItem(CACHE_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return Array.isArray(parsed) ? parsed.filter(isNote) : [];
  } catch {
    return [];
  }
}

export function writeNotesCache(notes: Note[]) {
  try {
    storage()?.setItem(CACHE_STORAGE_KEY, JSON.stringify(sortNotes(notes).slice(0, CACHE_LIMIT)));
  } catch { /* storage full or blocked must never break the view */ }
}

function isNote(value: unknown): value is Note {
  const candidate = value as Note;
  return Boolean(candidate && typeof candidate.id === 'number' && typeof candidate.title === 'string');
}

// --- unsaved drafts --------------------------------------------------------

export type NoteDraft = { id: number | 'new'; workspace: string; title: string; content: string; revision: number; savedAt: number };

function readDrafts(): Record<string, NoteDraft> {
  try {
    const raw = storage()?.getItem(DRAFT_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' ? parsed as Record<string, NoteDraft> : {};
  } catch {
    return {};
  }
}

const draftKey = (id: number | 'new') => String(id);

export function readDraft(id: number | 'new'): NoteDraft | null {
  return readDrafts()[draftKey(id)] ?? null;
}

export function writeDraft(draft: NoteDraft) {
  try {
    const drafts = readDrafts();
    drafts[draftKey(draft.id)] = draft;
    const keys = Object.keys(drafts).sort((a, b) => drafts[b].savedAt - drafts[a].savedAt);
    for (const stale of keys.slice(DRAFT_LIMIT)) delete drafts[stale];
    storage()?.setItem(DRAFT_STORAGE_KEY, JSON.stringify(drafts));
  } catch { /* ignore */ }
}

export function clearDraft(id: number | 'new') {
  try {
    const drafts = readDrafts();
    delete drafts[draftKey(id)];
    storage()?.setItem(DRAFT_STORAGE_KEY, JSON.stringify(drafts));
  } catch { /* ignore */ }
}

// --- html safety -----------------------------------------------------------

const ALLOWED_TAGS = new Set([
  'A', 'B', 'BLOCKQUOTE', 'BR', 'CODE', 'DIV', 'EM', 'H1', 'H2', 'H3', 'H4', 'HR', 'I', 'IMG',
  'LI', 'OL', 'P', 'PRE', 'S', 'SPAN', 'STRONG', 'U', 'UL'
]);
const ALLOWED_ATTRIBUTES = new Set(['href', 'src', 'alt', 'title', 'target', 'rel']);
const SAFE_URL = /^(https?:|mailto:|tel:|data:image\/(png|jpe?g|gif|webp);base64,)/i;

/**
 * The editor renders HTML from the server, so anything executable has to go
 * before it reaches the DOM. Whitelist based: unknown tags are unwrapped and
 * unknown attributes are dropped.
 */
export function sanitizeNoteHtml(html: string): string {
  const source = String(html ?? '');
  if (typeof document === 'undefined') return source;
  const template = document.createElement('template');
  template.innerHTML = source;

  const walk = (node: Node) => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === Node.COMMENT_NODE) {
        child.remove();
        continue;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      const element = child as HTMLElement;
      if (!ALLOWED_TAGS.has(element.tagName)) {
        element.replaceWith(...Array.from(element.childNodes));
        continue;
      }
      for (const attribute of Array.from(element.attributes)) {
        const name = attribute.name.toLowerCase();
        const value = attribute.value.trim();
        if (!ALLOWED_ATTRIBUTES.has(name)) {
          element.removeAttribute(attribute.name);
          continue;
        }
        if ((name === 'href' || name === 'src') && !SAFE_URL.test(value)) {
          element.removeAttribute(attribute.name);
        }
      }
      if (element.tagName === 'A') {
        element.setAttribute('target', '_blank');
        element.setAttribute('rel', 'noreferrer noopener');
      }
      walk(element);
    }
  };

  walk(template.content);
  return template.innerHTML;
}

/** Plain-text insertion for pastes, so remote markup never enters the note. */
export function escapeHtmlText(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\n/g, '<br>');
}
