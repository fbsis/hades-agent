import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bold,
  Check,
  ChevronLeft,
  Code2,
  ExternalLink,
  Heading2,
  Italic,
  Link2,
  List,
  ListOrdered,
  LoaderCircle,
  Maximize2,
  Minus,
  Pin,
  PinOff,
  Plus,
  Quote,
  RefreshCw,
  Search,
  Sparkles,
  StickyNote,
  Trash2,
  TriangleAlert,
  X
} from 'lucide-react';
import NotesChat, { type ChatBridge } from './NotesChat';
import type { Note, NoteSaveInput, NoteWorkspace, NotesResult } from '../types/notes';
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
} from '../utils/notes';

type Bridge = {
  list: (options: { workspace: string; includeArchived?: boolean }) => Promise<NotesResult<Note[]>>;
  create: (input: NoteSaveInput) => Promise<NotesResult<Note>>;
  update: (id: number, input: NoteSaveInput) => Promise<NotesResult<Note>>;
  remove: (id: number, workspace: string) => Promise<NotesResult<boolean>>;
  workspaces: () => Promise<NotesResult<NoteWorkspace[]>>;
  openInWeb: (workspace: string) => Promise<NotesResult<boolean>>;
  minimize: () => Promise<NotesResult<boolean>>;
  toggleMaximize: () => Promise<NotesResult<boolean>>;
  close: () => Promise<NotesResult<boolean>>;
  pinStatus: () => Promise<NotesResult<{ pinned: boolean }>>;
  togglePin: () => Promise<NotesResult<{ pinned: boolean }>>;
  get: (id: number, workspace: string) => Promise<NotesResult<Note | null>>;
  chat: ChatBridge;
};
declare global { interface Window { metisNativeNotes?: Bridge } }

type Draft = { id: number | 'new'; workspace: string; title: string; content: string; revision: number };
type SaveState = 'idle' | 'saving' | 'saved' | 'error';

const SAVE_DEBOUNCE_MS = 700;

const emptyDraft = (workspace: string): Draft => ({
  id: 'new', workspace, title: '', content: '', revision: 0
});

const draftFromNote = (note: Note): Draft => ({
  id: note.id,
  workspace: note.workspace,
  title: note.title,
  content: note.content,
  revision: note.revision
});

const isSameDraft = (a: Draft, b: Draft) => (
  a.id === b.id && a.title === b.title && a.content === b.content && a.workspace === b.workspace
);

const NotesView = () => {
  const bridge = window.metisNativeNotes;
  const scopedWorkspace = useMemo(
    () => new URLSearchParams(window.location.search).get('workspace') || 'all',
    []
  );

  const [workspaces, setWorkspaces] = useState<NoteWorkspace[]>([]);
  // The window is opened for one workspace (or for all of them). A remembered
  // selection must never override that, or every window ends up showing the
  // last workspace somebody picked.
  const [scope, setScope] = useState(scopedWorkspace);
  const [notes, setNotes] = useState<Note[]>([]);
  const [includeArchived, setIncludeArchived] = useState(false);
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);
  const [listOpen, setListOpen] = useState(true);
  const [pinned, setPinned] = useState(false);
  const [tab, setTab] = useState<'notes' | 'chat'>(() => {
    try {
      return window.localStorage.getItem('metis.notes.tab') === 'chat' ? 'chat' : 'notes';
    } catch {
      return 'notes';
    }
  });

  const editorRef = useRef<HTMLDivElement>(null);
  const renderedNoteRef = useRef<number | 'new' | null>(null);
  const requestSequence = useRef(0);
  const saveTimer = useRef<number | null>(null);
  const draftRef = useRef<Draft | null>(null);
  const savingRef = useRef(false);

  draftRef.current = draft;

  const selectedNote = notes.find(note => note.id === selectedId) || null;

  const applyDraft = useCallback((next: Draft) => {
    setDraft(next);
    draftRef.current = next;
  }, []);

  // --- loading -------------------------------------------------------------

  const load = useCallback(async (options: { silent?: boolean } = {}) => {
    if (!bridge) {
      setError('Integração das notas indisponível: reinicie o Metis para carregar o preload atualizado.');
      setLoading(false);
      return;
    }
    const cached = readNotesCache();
    const scoped = cached.filter(note => scope === 'all' || note.workspace === scope);
    if (scoped.length && !options.silent) {
      setNotes(sortNotes(scoped));
      setLoading(false);
    }
    const sequence = ++requestSequence.current;
    setRefreshing(true);
    setError('');
    const result = await bridge.list({ workspace: scope, includeArchived });
    if (sequence !== requestSequence.current) return;
    setRefreshing(false);
    setLoading(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    const next = sortNotes(result.data);
    setNotes(next);
    writeNotesCache(next);
    // Adopt the server copy of the open note, but only while there is no
    // unsaved local edit: the local draft is the user's work in progress.
    const current = draftRef.current;
    if (current && current.id !== 'new' && !readDraft(current.id)) {
      const fresh = next.find(note => note.id === current.id);
      if (fresh && (fresh.title !== current.title || fresh.content !== current.content)) {
        renderedNoteRef.current = null;
        applyDraft(draftFromNote(fresh));
      }
    }
  }, [applyDraft, bridge, includeArchived, scope]);

  useEffect(() => {
    if (!bridge) return;
    void bridge.workspaces().then(result => {
      if (result.ok) setWorkspaces(result.data);
    });
    void bridge.pinStatus().then(result => {
      if (result.ok) setPinned(result.data.pinned);
    }).catch(() => undefined);
  }, [bridge]);

  useEffect(() => {
    try { window.localStorage.setItem('metis.notes.tab', tab); } catch { /* ignore */ }
  }, [tab]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey)) return;
      if (event.key === '1') { event.preventDefault(); setTab('notes'); }
      if (event.key === '2') { event.preventDefault(); setTab('chat'); }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const togglePin = useCallback(async () => {
    if (!bridge) return;
    const result = await bridge.togglePin().catch(() => null);
    if (result?.ok) setPinned(result.data.pinned);
  }, [bridge]);

  useEffect(() => { void load(); }, [load]);

  // --- selection -----------------------------------------------------------

  const openNote = useCallback((note: Note) => {
    setConflict(false);
    setSaveState('idle');
    setError('');
    setSelectedId(note.id);
    const local = readDraft(note.id);
    // An unsaved draft that is newer than the server copy wins: the user was
    // writing here and closing the window must not throw that away.
    const useLocal = local && local.revision >= note.revision && (
      local.title !== note.title || local.content !== note.content
    );
    applyDraft(useLocal
      ? { id: note.id, workspace: note.workspace, title: local.title, content: local.content, revision: local.revision }
      : draftFromNote(note));
  }, [applyDraft]);

  /** A note cited by the chat opens in the notes tab, even from another scope. */
  const openNoteFromChat = useCallback(async (noteId: number, workspace: string) => {
    setTab('notes');
    const known = notes.find(note => note.id === noteId);
    if (known) {
      openNote(known);
      return;
    }
    if (!bridge) return;
    const result = await bridge.get(noteId, workspace);
    if (!result.ok || !result.data) {
      setError(result.ok ? 'Nota não encontrada.' : result.error);
      return;
    }
    const loaded = result.data;
    setNotes(current => sortNotes([loaded, ...current.filter(note => note.id !== loaded.id)]));
    setScope(workspace);
    openNote(loaded);
  }, [bridge, notes, openNote]);

  // --- saving --------------------------------------------------------------

  const persist = useCallback(async (current: Draft) => {
    if (!bridge || savingRef.current) return;
    if (!current.workspace) return;
    savingRef.current = true;
    setSaveState('saving');
    setConflict(false);
    setError('');
    const result = current.id === 'new'
      ? await bridge.create({ workspace: current.workspace, title: current.title, content: current.content })
      : await bridge.update(current.id, {
        workspace: current.workspace,
        title: current.title,
        content: current.content,
        revision: current.revision
      });
    savingRef.current = false;
    if (!result.ok) {
      setSaveState('error');
      if (result.conflict) setConflict(true);
      else setError(result.error);
      writeDraft({ ...current, savedAt: Date.now() });
      return;
    }
    const saved = result.data;
    clearDraft(current.id);
    clearDraft(saved.id);
    setNotes(existing => {
      const next = sortNotes([saved, ...existing.filter(note => note.id !== saved.id)]);
      writeNotesCache(next);
      return next;
    });
    setSelectedId(saved.id);
    // Keep the editor untouched: only the identity/revision of the draft move.
    applyDraft({ id: saved.id, workspace: saved.workspace, title: saved.title, content: saved.content, revision: saved.revision });
    setSaveState('saved');
    setSavedAt(Date.now());
  }, [applyDraft, bridge]);

  const scheduleSave = useCallback((next: Draft) => {
    writeDraft({ ...next, savedAt: Date.now() });
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      const current = draftRef.current;
      if (current) void persist(current);
    }, SAVE_DEBOUNCE_MS);
  }, [persist]);

  useEffect(() => () => {
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
  }, []);

  const changeTitle = (title: string) => {
    if (!draft) return;
    const next = { ...draft, title };
    applyDraft(next);
    setSaveState('idle');
    scheduleSave(next);
  };

  const changeContent = (content: string) => {
    const current = draftRef.current;
    if (!current) return;
    const next = { ...current, content };
    applyDraft(next);
    setSaveState('idle');
    scheduleSave(next);
  };

  // --- editor plumbing -----------------------------------------------------

  // The DOM is written once per note, never on every render: rewriting it is
  // what moves the caret to the start while the user is typing.
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor || !draft) return;
    if (renderedNoteRef.current === draft.id) return;
    renderedNoteRef.current = draft.id;
    editor.innerHTML = sanitizeNoteHtml(draft.content || '');
  }, [draft?.id, selectedId]);

  useEffect(() => {
    if (!draft) renderedNoteRef.current = null;
  }, [draft]);

  const focusEditor = () => editorRef.current?.focus();

  const runCommand = (command: string, value?: string) => {
    focusEditor();
    document.execCommand(command, false, value);
    changeContent(editorRef.current?.innerHTML || '');
  };

  const insertLink = () => {
    const url = window.prompt('Endereço do link');
    if (!url) return;
    runCommand('createLink', url);
  };

  const onPaste = (event: React.ClipboardEvent<HTMLDivElement>) => {
    // Remote markup never enters the note: paste is always plain text.
    event.preventDefault();
    document.execCommand('insertHTML', false, escapeHtmlText(event.clipboardData.getData('text/plain')));
    changeContent(editorRef.current?.innerHTML || '');
  };

  // --- actions -------------------------------------------------------------

  const createNote = useCallback(async () => {
    if (!bridge || !draft) return;
    const workspace = scope !== 'all'
      ? scope
      : (draft.workspace || selectedNote?.workspace || workspaces[0]?.id);
    if (!workspace) {
      setError('Nenhum workspace disponível para criar a nota.');
      return;
    }
    setError('');
    setConflict(false);
    applyDraft(emptyDraft(workspace));
    setSelectedId(null);
    renderedNoteRef.current = 'new';
    if (editorRef.current) editorRef.current.innerHTML = '';
    // Create right away so the note exists on the server, like the web does.
    const result = await bridge.create({ workspace, title: 'Nova nota', content: '' });
    if (!result.ok) {
      setError(result.error);
      return;
    }
    const saved = result.data;
    setNotes(existing => {
      const next = sortNotes([saved, ...existing.filter(note => note.id !== saved.id)]);
      writeNotesCache(next);
      return next;
    });
    setSelectedId(saved.id);
    applyDraft(draftFromNote(saved));
  }, [applyDraft, bridge, draft, scope, selectedNote?.workspace, workspaces]);

  const removeNote = useCallback(async (note: Note) => {
    if (!bridge) return;
    if (!window.confirm(`Excluir a nota "${note.title || 'Sem título'}"?`)) return;
    const result = await bridge.remove(note.id, note.workspace);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    clearDraft(note.id);
    const next = notes.filter(item => item.id !== note.id);
    setNotes(next);
    writeNotesCache(next);
    if (selectedId === note.id) {
      setSelectedId(null);
      setDraft(null);
      renderedNoteRef.current = null;
      if (editorRef.current) editorRef.current.innerHTML = '';
    }
  }, [bridge, notes, selectedId]);

  const reloadSelected = useCallback(async () => {
    if (!bridge || !draft || draft.id === 'new') return;
    setConflict(false);
    const result = await bridge.list({ workspace: draft.workspace, includeArchived: true });
    if (!result.ok) { setError(result.error); return; }
    const fresh = result.data.find(note => note.id === draft.id);
    if (!fresh) { setError('Esta nota não existe mais no servidor.'); return; }
    setNotes(existing => sortNotes(existing.map(note => (note.id === fresh.id ? fresh : note))));
    clearDraft(draft.id);
    applyDraft(draftFromNote(fresh));
    renderedNoteRef.current = null;
    setSaveState('idle');
  }, [applyDraft, bridge, draft]);

  const copyDraft = async () => {
    if (!draft) return;
    const text = `${draft.title}\n\n${notePreview(draft.content, 5000)}`;
    await navigator.clipboard.writeText(text).catch(() => undefined);
  };

  // --- keyboard ------------------------------------------------------------

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey)) return;
      if (event.key === 's') {
        event.preventDefault();
        const current = draftRef.current;
        if (current) void persist(current);
      }
      if (event.key === 'n') { event.preventDefault(); void createNote(); }
      if (event.key === '\\') { event.preventDefault(); setListOpen(open => !open); }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [createNote, persist]);

  // --- render --------------------------------------------------------------

  // Newest first: the list order must not depend on how `notes` was populated.
  const visible = useMemo(() => sortNotes(filterNotes(notes, query)), [notes, query]);

  // Always start with the newest note open: the first item of the list. Runs
  // whenever nothing is selected (first paint, after deleting, on a workspace
  // switch) and never while a new note is being typed.
  useEffect(() => {
    if (visible.length === 0) return;
    if (draft?.id === 'new') return;
    if (selectedId !== null && visible.some(note => note.id === selectedId)) return;
    openNote(visible[0]);
  }, [draft?.id, openNote, selectedId, visible]);
  const currentWorkspace = workspaces.find(item => item.id === (draft?.workspace || scope));
  const statusLabel = saveState === 'saving'
    ? 'Salvando…'
    : saveState === 'error'
      ? 'Não salvo'
      : savedAt
        ? `Salvo ${new Date(savedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
        : '';

  return (
    <main className={`notes-view ${listOpen ? '' : 'list-hidden'}`}>
      <header className="notes-titlebar" onDoubleClick={() => void bridge?.toggleMaximize()}>
        <div className="notes-titlebar-drag">
          <span className="notes-titlebar-mark"><StickyNote size={12} /></span>
          <strong>Notas</strong>
          <span className="notes-titlebar-scope">
            · {scope === 'all' ? 'Todos os workspaces' : (workspaces.find(item => item.id === scope)?.name || scope)}
          </span>
          {pinned && <span className="notes-titlebar-pin">fixada no topo</span>}
        </div>
        <div className="notes-titlebar-controls">
          <button
            type="button"
            className={`notes-window-btn ${pinned ? 'active' : ''}`}
            title={pinned ? 'Deixar de manter no topo' : 'Manter sempre no topo'}
            aria-pressed={pinned}
            aria-label={pinned ? 'Deixar de manter no topo' : 'Manter sempre no topo'}
            onClick={() => void togglePin()}
          >
            {pinned ? <PinOff size={13} /> : <Pin size={13} />}
          </button>
          <button type="button" className="notes-window-btn" title="Minimizar" aria-label="Minimizar" onClick={() => void bridge?.minimize()}>
            <Minus size={13} />
          </button>
          <button type="button" className="notes-window-btn" title="Maximizar" aria-label="Maximizar" onClick={() => void bridge?.toggleMaximize()}>
            <Maximize2 size={12} />
          </button>
          <button type="button" className="notes-window-btn close" title="Fechar" aria-label="Fechar" onClick={() => void bridge?.close()}>
            <X size={13} />
          </button>
        </div>
      </header>

      <nav className="notes-tabs" role="tablist" aria-label="Notas e chat">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'notes'}
          className={tab === 'notes' ? 'active' : ''}
          onClick={() => setTab('notes')}
        >
          <StickyNote size={13} /> Notas <kbd>⌘1</kbd>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'chat'}
          className={tab === 'chat' ? 'active' : ''}
          onClick={() => setTab('chat')}
        >
          <Sparkles size={13} /> Chat <kbd>⌘2</kbd>
        </button>
      </nav>

      {tab === 'chat' && (
        <NotesChat
          bridge={bridge?.chat}
          workspaces={workspaces}
          scope={scope}
          onOpenNote={(noteId, workspace) => void openNoteFromChat(noteId, workspace)}
        />
      )}

      {tab === 'notes' && <>
      <header className="notes-header">
        <div className="notes-heading">
          <span className="notes-mark"><StickyNote size={18} /></span>
          <div><p>ANOTAÇÕES</p><h1>Notas</h1></div>
        </div>
        <div className="notes-controls">
          {scopedWorkspace === 'all' && workspaces.length > 1 && (
            <label className="notes-workspace">Workspace
              <select value={scope} onChange={event => { setScope(event.target.value); setSelectedId(null); setDraft(null); }}>
                <option value="all">Todos</option>
                {workspaces.map(workspace => <option key={workspace.id} value={workspace.id}>{workspace.name}</option>)}
              </select>
            </label>
          )}
          <button type="button" className="notes-icon" title="Mostrar ou ocultar a lista (⌘\)" onClick={() => setListOpen(open => !open)}>
            <ChevronLeft size={16} />
          </button>
          <button type="button" className="notes-icon" title="Atualizar" aria-busy={refreshing} onClick={() => void load({ silent: true })}>
            {refreshing ? <LoaderCircle className="spin" size={16} /> : <RefreshCw size={16} />}
          </button>
          <button type="button" className="notes-primary" onClick={() => void createNote()}>
            <Plus size={15} /> Nova nota
          </button>
        </div>
      </header>

      {error && (
        <div className="notes-message error" role="alert">
          <span>{error}</span>
          <button type="button" onClick={() => void load({ silent: true })}>Tentar novamente</button>
        </div>
      )}
      {conflict && (
        <div className="notes-message warning" role="alert">
          <TriangleAlert size={14} />
          <span>Esta nota foi alterada em outra janela. Seu texto está preservado aqui.</span>
          <button type="button" onClick={() => void copyDraft()}>Copiar meu texto</button>
          <button type="button" onClick={() => void reloadSelected()}>Recarregar versão atual</button>
        </div>
      )}

      <div className="notes-body">
        <aside className="notes-list" aria-label="Lista de notas">
          <label className="notes-filter">
            <Search size={13} />
            <input
              aria-label="Buscar notas"
              placeholder="Buscar notas"
              value={query}
              onChange={event => setQuery(event.target.value)}
            />
          </label>
          <div className="notes-items">
            {visible.map(note => (
              <button
                key={note.id}
                type="button"
                className={`notes-item ${selectedId === note.id ? 'active' : ''}`}
                onClick={() => openNote(note)}
              >
                <strong>{note.title || 'Sem título'}</strong>
                <small>{notePreview(note.content) || 'Nota vazia'}</small>
                {scopedWorkspace === 'all' && (
                  <span className="notes-workspace-tag">
                    {workspaces.find(item => item.id === note.workspace)?.name || note.workspace}
                  </span>
                )}
                <span
                  className="notes-item-delete"
                  role="button"
                  tabIndex={-1}
                  aria-label={`Excluir ${note.title || 'nota'}`}
                  onClick={event => { event.stopPropagation(); void removeNote(note); }}
                >
                  <Trash2 size={12} />
                </span>
              </button>
            ))}
            {!visible.length && !loading && (
              <p className="notes-empty">Nenhuma nota{query ? ' para esta busca' : ''}.</p>
            )}
            {loading && !visible.length && <p className="notes-empty">Carregando notas…</p>}
          </div>
          <label className="notes-archived">
            <input type="checkbox" checked={includeArchived} onChange={event => setIncludeArchived(event.target.checked)} />
            Incluir arquivadas
          </label>
        </aside>

        <section className="notes-editor-pane">
          {!draft && (
            <div className="notes-placeholder">
              <StickyNote size={28} />
              <strong>Selecione uma nota ou crie uma nova</strong>
              <span>⌘N cria, ⌘S salva, ⌘\ recolhe a lista.</span>
            </div>
          )}
          {draft && (
            <>
              <div className="notes-title-row">
                <input
                  className="notes-title"
                  placeholder="Sem título"
                  value={draft.title}
                  onChange={event => changeTitle(event.target.value)}
                />
                <span className={`notes-status ${saveState}`}>
                  {saveState === 'saving' && <LoaderCircle className="spin" size={12} />}
                  {saveState === 'saved' && <Check size={12} />}
                  {statusLabel}
                </span>
              </div>

              <div className="notes-toolbar" role="toolbar" aria-label="Formatação">
                {[
                  { icon: <Bold size={14} />, title: 'Negrito', command: 'bold' },
                  { icon: <Italic size={14} />, title: 'Itálico', command: 'italic' },
                  { icon: <Heading2 size={14} />, title: 'Título', command: 'formatBlock', value: 'h2' },
                  { icon: <List size={14} />, title: 'Lista', command: 'insertUnorderedList' },
                  { icon: <ListOrdered size={14} />, title: 'Lista numerada', command: 'insertOrderedList' },
                  { icon: <Quote size={14} />, title: 'Citação', command: 'formatBlock', value: 'blockquote' },
                  { icon: <Code2 size={14} />, title: 'Código', command: 'formatBlock', value: 'pre' }
                ].map(item => (
                  <button
                    key={item.title}
                    type="button"
                    title={item.title}
                    aria-label={item.title}
                    onMouseDown={event => event.preventDefault()}
                    onClick={() => runCommand(item.command, item.value)}
                  >
                    {item.icon}
                  </button>
                ))}
                <button type="button" title="Link" aria-label="Link" onMouseDown={event => event.preventDefault()} onClick={insertLink}>
                  <Link2 size={14} />
                </button>
                <span className="notes-toolbar-grow" />
                <button
                  type="button"
                  className="notes-toolbar-web"
                  title="Abrir estas notas no Metis web"
                  onClick={() => void bridge?.openInWeb(draft.workspace || scope)}
                >
                  <ExternalLink size={13} /> Abrir no web
                </button>
              </div>

              <div
                ref={editorRef}
                className="notes-editor"
                contentEditable
                suppressContentEditableWarning
                role="textbox"
                aria-multiline="true"
                aria-label="Conteúdo da nota"
                onInput={event => changeContent(event.currentTarget.innerHTML)}
                onPaste={onPaste}
                onBlur={() => {
                  if (saveTimer.current) window.clearTimeout(saveTimer.current);
                  const current = draftRef.current;
                  if (current && saveState !== 'saved') void persist(current);
                }}
              />

              <footer className="notes-footer">
                <span>{currentWorkspace?.name || draft.workspace}</span>
                <span className="notes-footer-dot">·</span>
                <span>revisão {draft.revision || 'nova'}</span>
                {selectedNote?.reminder_at && (
                  <>
                    <span className="notes-footer-dot">·</span>
                    <span>⏰ {new Date(selectedNote.reminder_at).toLocaleString('pt-BR')}</span>
                  </>
                )}
                <span className="notes-footer-grow" />
                <button type="button" className="notes-footer-save" onClick={() => void persist(draft)}>
                  Salvar agora (⌘S)
                </button>
              </footer>
            </>
          )}
        </section>
      </div>
      </>}
    </main>
  );
};

export default NotesView;
