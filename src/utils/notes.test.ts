import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearDraft,
  escapeHtmlText,
  filterNotes,
  notePreview,
  readDraft,
  readNotesCache,
  sanitizeNoteHtml,
  sortNotes,
  writeDraft,
  writeNotesCache
} from './notes';
import type { Note } from '../types/notes';

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
    removeItem: (key: string) => { data.delete(key); },
    clear: () => data.clear(),
    key: (index: number) => [...data.keys()][index] ?? null,
    get length() { return data.size; }
  } as Storage;
}

beforeEach(() => {
  (globalThis as { localStorage?: Storage }).localStorage = memoryStorage();
});

const note = (id: number, overrides: Partial<Note> = {}): Note => ({
  id,
  workspace: 'globo',
  title: `Nota ${id}`,
  content: `<p>conteúdo ${id}</p>`,
  revision: 1,
  ...overrides
});

describe('note previews', () => {
  it('turns stored html into readable text', () => {
    expect(notePreview('<p>Revisar <strong>fluxo</strong></p><ul><li>um</li><li>dois</li></ul>'))
      .toBe('Revisar fluxo um dois');
  });

  it('drops scripts and decodes entities', () => {
    expect(notePreview('<script>alert(1)</script><p>a &amp; b&nbsp;c</p>')).toBe('a & b c');
  });

  it('truncates long previews', () => {
    expect(notePreview('<p>' + 'x'.repeat(200) + '</p>', 20)).toHaveLength(20);
  });

  it('reports an empty note', () => {
    expect(notePreview('<p></p>')).toBe('');
  });
});

describe('note ordering and filtering', () => {
  it('lists the newest note first', () => {
    expect(sortNotes([note(3), note(11), note(7)]).map(item => item.id)).toEqual([11, 7, 3]);
  });

  it('filters by title and by content', () => {
    const notes = [note(1, { title: 'Onboarding' }), note(2, { content: '<p>orçamento</p>' })];
    expect(filterNotes(notes, 'onboard').map(item => item.id)).toEqual([1]);
    expect(filterNotes(notes, 'orçam').map(item => item.id)).toEqual([2]);
    expect(filterNotes(notes, '   ').map(item => item.id)).toEqual([1, 2]);
  });
});

describe('notes cache', () => {
  it('round-trips notes and keeps the newest first', () => {
    writeNotesCache([note(2), note(9)]);
    expect(readNotesCache().map(item => item.id)).toEqual([9, 2]);
  });

  it('ignores a corrupted cache', () => {
    globalThis.localStorage.setItem('metis.notes.cache.v1', '{broken');
    expect(readNotesCache()).toEqual([]);
  });

  it('drops entries that are not notes', () => {
    globalThis.localStorage.setItem('metis.notes.cache.v1', JSON.stringify([note(1), { id: 'x' }, null]));
    expect(readNotesCache()).toHaveLength(1);
  });

  it('survives storage that throws', () => {
    (globalThis as { localStorage?: Storage }).localStorage = {
      getItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('blocked'); }
    } as unknown as Storage;
    expect(readNotesCache()).toEqual([]);
    expect(() => writeNotesCache([note(1)])).not.toThrow();
  });
});

describe('unsaved drafts', () => {
  it('keeps the text so closing the window never loses it', () => {
    writeDraft({ id: 4, workspace: 'globo', title: 'rascunho', content: '<p>oi</p>', revision: 2, savedAt: 10 });
    expect(readDraft(4)).toMatchObject({ title: 'rascunho', content: '<p>oi</p>', revision: 2 });
  });

  it('clears a draft after it is saved', () => {
    writeDraft({ id: 5, workspace: 'globo', title: 'x', content: '', revision: 1, savedAt: 1 });
    clearDraft(5);
    expect(readDraft(5)).toBeNull();
  });

  it('tracks a brand new note separately from saved ones', () => {
    writeDraft({ id: 'new', workspace: 'globo', title: 'nova', content: '', revision: 0, savedAt: 1 });
    expect(readDraft('new')?.title).toBe('nova');
    expect(readDraft(1)).toBeNull();
  });
});

describe('html hygiene', () => {
  it('escapes pasted text instead of trusting it', () => {
    expect(escapeHtmlText('<img src=x onerror=alert(1)>\nlinha'))
      .toBe('&lt;img src=x onerror=alert(1)&gt;<br>linha');
  });

  it('returns the source untouched when there is no DOM (node)', () => {
    expect(sanitizeNoteHtml('<p>ok</p>')).toBe('<p>ok</p>');
  });
});
