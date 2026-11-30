import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  LoaderCircle,
  Plus,
  Send,
  Sparkles,
  Square,
  Trash2,
  TriangleAlert,
  X
} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type {
  AgentConversation,
  AgentConversationSummary,
  AgentProposal,
  AgentSource,
  AgentStatus,
  AgentStreamEvent,
  NoteWorkspace,
  NotesResult
} from '../types/notes';

export type ChatBridge = {
  status: (workspace: string) => Promise<NotesResult<AgentStatus>>;
  list: (workspace: string) => Promise<NotesResult<AgentConversationSummary[]>>;
  get: (workspace: string, conversationId: string) => Promise<NotesResult<AgentConversation | null>>;
  create: (workspace: string, title: string) => Promise<NotesResult<AgentConversation | null>>;
  send: (workspace: string, conversationId: string, content: string) => Promise<NotesResult<{ streamId: string }>>;
  stop: (streamId: string) => Promise<NotesResult<boolean>>;
  confirm: (workspace: string, proposalId: string, confirm: boolean) => Promise<NotesResult<unknown>>;
  onEvent: (streamId: string, callback: (event: AgentStreamEvent) => void) => () => void;
};

interface NotesChatProps {
  bridge: ChatBridge | undefined;
  workspaces: NoteWorkspace[];
  /** Workspace the window was opened for; "all" asks the user to pick one. */
  scope: string;
  onOpenNote: (noteId: number, workspace: string) => void;
}

type ChatMessage = {
  key: string;
  role: 'user' | 'assistant';
  content: string;
  sources?: AgentSource[];
  pending?: boolean;
};

const PENDING_KEY = 'streaming';

export default function NotesChat({ bridge, workspaces, scope, onOpenNote }: NotesChatProps) {
  const [workspaceId, setWorkspaceId] = useState(() => (scope === 'all' ? workspaces[0]?.id || '' : scope));
  const [status, setStatus] = useState<AgentStatus | null>(null);
  const [conversations, setConversations] = useState<AgentConversationSummary[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [proposals, setProposals] = useState<AgentProposal[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [tool, setTool] = useState('');
  const [error, setError] = useState('');
  const [historyOpen, setHistoryOpen] = useState(false);

  const streamIdRef = useRef<string | null>(null);
  const streamTextRef = useRef('');
  const streamSourcesRef = useRef<AgentSource[]>([]);
  const threadRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const atBottomRef = useRef(true);
  const unsubscribeRef = useRef<(() => void) | null>(null);

  const conversation = useMemo(
    () => conversations.find(item => item.id === conversationId) || null,
    [conversationId, conversations]
  );

  const loadConversation = useCallback(async (id: string) => {
    if (!bridge || !workspaceId) return;
    const result = await bridge.get(workspaceId, id);
    if (!result.ok || !result.data) {
      setError(result.ok ? 'Conversa não encontrada.' : result.error);
      return;
    }
    setConversationId(id);
    setProposals(result.data.proposals || []);
    setMessages((result.data.messages || []).map(message => ({
      key: `m-${message.id}`,
      role: message.role === 'user' ? 'user' : 'assistant',
      content: message.content,
      sources: message.sources || []
    })));
  }, [bridge, workspaceId]);

  const refreshList = useCallback(async () => {
    if (!bridge || !workspaceId) return [];
    const result = await bridge.list(workspaceId);
    if (!result.ok) {
      setError(result.error);
      return [];
    }
    const rows = result.data.filter(item => item.workspace === workspaceId || item.workspace === 'all');
    setConversations(rows);
    return rows;
  }, [bridge, workspaceId]);

  // First load: is the agent configured, and which conversation to open.
  useEffect(() => {
    if (!bridge || !workspaceId) return;
    let active = true;
    void (async () => {
      const agentStatus = await bridge.status(workspaceId);
      if (!active) return;
      if (agentStatus.ok) setStatus(agentStatus.data);
      else setError(agentStatus.error);
      const rows = await refreshList();
      if (!active) return;
      if (rows[0]) await loadConversation(rows[0].id);
      else {
        setConversationId(null);
        setMessages([]);
        setProposals([]);
      }
    })();
    return () => { active = false; };
  }, [bridge, loadConversation, refreshList, workspaceId]);

  useEffect(() => () => {
    unsubscribeRef.current?.();
    if (streamIdRef.current) void bridge?.stop(streamIdRef.current);
  }, [bridge]);

  const scrollIfNeeded = useCallback(() => {
    const node = threadRef.current;
    if (!node || !atBottomRef.current) return;
    requestAnimationFrame(() => { node.scrollTop = node.scrollHeight; });
  }, []);

  useEffect(scrollIfNeeded, [messages, scrollIfNeeded]);

  const stop = useCallback(async () => {
    const streamId = streamIdRef.current;
    streamIdRef.current = null;
    if (streamId) await bridge?.stop(streamId);
    unsubscribeRef.current?.();
    unsubscribeRef.current = null;
    setBusy(false);
    setTool('');
    setMessages(current => current.filter(message => message.key !== PENDING_KEY));
  }, [bridge]);

  const send = useCallback(async () => {
    const content = draft.trim();
    if (!content || !bridge || !workspaceId || busy) return;
    if (!status?.configured) {
      setError('O agente não está configurado no servidor. Ative o Hermes em Metis web → Agent → Configuração.');
      return;
    }
    setError('');
    setDraft('');
    setBusy(true);
    setTool('');
    atBottomRef.current = true;

    let targetId = conversationId;
    try {
      if (!targetId) {
        const created = await bridge.create(workspaceId, content.slice(0, 80));
        if (!created.ok || !created.data) throw new Error(created.ok ? 'Não foi possível criar a conversa.' : created.error);
        targetId = created.data.id;
        setConversationId(targetId);
        await refreshList();
      }

      setMessages(current => [
        ...current,
        { key: `u-${Date.now()}`, role: 'user', content },
        { key: PENDING_KEY, role: 'assistant', content: '', pending: true }
      ]);
      streamTextRef.current = '';
      streamSourcesRef.current = [];

      const started = await bridge.send(workspaceId, targetId, content);
      if (!started.ok) throw new Error(started.error);

      const streamId = started.data.streamId;
      streamIdRef.current = streamId;
      unsubscribeRef.current = bridge.onEvent(streamId, event => {
        if (event.type === 'delta') {
          streamTextRef.current += event.text;
          const text = streamTextRef.current;
          setMessages(current => current.map(message => (
            message.key === PENDING_KEY ? { ...message, content: text } : message
          )));
          scrollIfNeeded();
          return;
        }
        if (event.type === 'sources') {
          streamSourcesRef.current = event.sources || [];
          const sources = streamSourcesRef.current;
          setMessages(current => current.map(message => (
            message.key === PENDING_KEY ? { ...message, sources } : message
          )));
          return;
        }
        if (event.type === 'tool') {
          setTool(event.name);
          return;
        }
        if (event.type === 'proposal') {
          setProposals(current => {
            if (current.some(item => item.id === event.id)) return current;
            return [...current, { id: event.id, tool: event.tool, args: event.args, status: 'pending' }];
          });
          return;
        }
        if (event.type === 'error') {
          setError(event.message || 'O agente falhou ao responder.');
          void stop();
          void loadConversation(targetId!);
          return;
        }
        if (event.type === 'done') {
          unsubscribeRef.current?.();
          unsubscribeRef.current = null;
          streamIdRef.current = null;
          setBusy(false);
          setTool('');
          void loadConversation(targetId!);
          void refreshList();
        }
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      setBusy(false);
      setMessages(current => current.filter(message => message.key !== PENDING_KEY));
    }
  }, [bridge, busy, conversationId, draft, loadConversation, refreshList, scrollIfNeeded, status?.configured, stop, workspaceId]);

  const confirmProposal = useCallback(async (proposal: AgentProposal, confirm: boolean) => {
    if (!bridge || !workspaceId) return;
    setProposals(current => current.map(item => (
      item.id === proposal.id ? { ...item, status: confirm ? 'running' : 'dismissed' } : item
    )));
    const result = await bridge.confirm(workspaceId, proposal.id, confirm);
    if (!result.ok) {
      setError(result.error);
      setProposals(current => current.map(item => (
        item.id === proposal.id ? { ...item, status: 'pending' } : item
      )));
      return;
    }
    setProposals(current => current.map(item => (
      item.id === proposal.id ? { ...item, status: confirm ? 'applied' : 'dismissed', result: result.data } : item
    )));
    if (confirm && conversationId) void loadConversation(conversationId);
  }, [bridge, conversationId, loadConversation, workspaceId]);

  const startNew = useCallback(async () => {
    if (!bridge || !workspaceId) return;
    const created = await bridge.create(workspaceId, 'Nova conversa');
    if (!created.ok || !created.data) {
      setError(created.ok ? 'Não foi possível criar a conversa.' : created.error);
      return;
    }
    setError('');
    setConversationId(created.data.id);
    setMessages([]);
    setProposals([]);
    setHistoryOpen(false);
    await refreshList();
    composerRef.current?.focus();
  }, [bridge, refreshList, workspaceId]);

  const onComposerKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void send();
    }
  };

  if (!bridge) {
    return (
      <section className="notes-chat">
        <div className="notes-chat-placeholder">
          <Sparkles size={26} />
          <strong>Chat indisponível</strong>
          <span>Reinicie o Metis para carregar o preload atualizado.</span>
        </div>
      </section>
    );
  }

  if (!workspaceId) {
    return (
      <section className="notes-chat">
        <div className="notes-chat-placeholder">
          <Sparkles size={26} />
          <strong>Escolha uma empresa</strong>
          <span>A conversa usa a memória de um workspace por vez.</span>
        </div>
      </section>
    );
  }

  return (
    <section className="notes-chat">
      <header className="notes-chat-header">
        <div className="notes-chat-title">
          <Sparkles size={14} />
          <button
            type="button"
            className="notes-chat-current"
            onClick={() => setHistoryOpen(open => !open)}
            aria-expanded={historyOpen}
          >
            {conversation?.title || 'Nova conversa'}
            <ChevronDown size={13} />
          </button>
          {historyOpen && (
            <div className="notes-chat-history" role="menu">
              {conversations.map(item => (
                <button
                  key={item.id}
                  type="button"
                  className={item.id === conversationId ? 'active' : ''}
                  onClick={() => { setHistoryOpen(false); void loadConversation(item.id); }}
                >
                  {item.title}
                </button>
              ))}
              {!conversations.length && <span>Nenhuma conversa ainda.</span>}
            </div>
          )}
        </div>
        <div className="notes-chat-actions">
          {workspaces.length > 1 && scope === 'all' && (
            <select
              aria-label="Empresa da conversa"
              value={workspaceId}
              onChange={event => { setWorkspaceId(event.target.value); setConversationId(null); setMessages([]); setProposals([]); }}
            >
              {workspaces.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          )}
          <span className="notes-chat-scope">{workspaces.find(item => item.id === workspaceId)?.name || workspaceId}</span>
          <button type="button" className="notes-window-btn" title="Nova conversa" aria-label="Nova conversa" onClick={() => void startNew()}>
            <Plus size={13} />
          </button>
        </div>
      </header>

      {error && (
        <div className="notes-message error" role="alert">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')}><X size={11} /></button>
        </div>
      )}

      {!status?.configured && !error && (
        <div className="notes-chat-placeholder">
          <Sparkles size={26} />
          <strong>O agente não está configurado</strong>
          <span>Ative o Hermes em Metis web → Agent → Configuração e volte aqui.</span>
        </div>
      )}

      {status?.configured && (
        <>
          <div
            className="notes-chat-thread"
            ref={threadRef}
            onScroll={event => {
              const node = event.currentTarget;
              atBottomRef.current = node.scrollHeight - node.scrollTop - node.clientHeight < 48;
            }}
          >
            {!messages.length && (
              <div className="notes-chat-empty">
                <Sparkles size={22} />
                <strong>Converse com os seus dados</strong>
                <span>Notas, tarefas, reuniões e conhecimento desta empresa.</span>
                <div className="notes-chat-suggestions">
                  {['O que ficou pendente esta semana?', 'Resuma minhas notas sobre onboarding', 'O que eu prometi na última reunião?'].map(text => (
                    <button key={text} type="button" onClick={() => { setDraft(text); composerRef.current?.focus(); }}>{text}</button>
                  ))}
                </div>
              </div>
            )}

            {messages.map(message => (
              <article key={message.key} className={`notes-chat-message ${message.role}`}>
                <header>
                  <strong>{message.role === 'user' ? 'Você' : 'Metis'}</strong>
                  {message.pending && <span className="notes-chat-typing">{tool ? `usando ${tool}…` : 'consultando…'}</span>}
                </header>
                {message.role === 'assistant'
                  ? <div className="notes-chat-markdown"><ReactMarkdown remarkPlugins={[remarkGfm]}>{message.content || (message.pending ? '…' : '')}</ReactMarkdown></div>
                  : <p className="notes-chat-user-text">{message.content}</p>}
                {!!message.sources?.length && (
                  <div className="notes-chat-sources">
                    <span>fontes</span>
                    {message.sources.map(source => (
                      <button
                        key={`${source.type || 'src'}-${source.id}`}
                        type="button"
                        title={source.title || String(source.id)}
                        onClick={() => {
                          if (!source.id) return;
                          if (source.type === 'note') onOpenNote(Number(source.id), source.workspace || workspaceId);
                        }}
                        disabled={source.type !== 'note'}
                      >
                        {source.title || `${source.type || 'item'} ${source.id}`}
                      </button>
                    ))}
                  </div>
                )}
              </article>
            ))}

            {proposals.map(proposal => (
              <div key={proposal.id} className={`notes-chat-proposal ${proposal.status}`}>
                <header>
                  <TriangleAlert size={13} />
                  <strong>{proposal.tool}</strong>
                  <span>{proposal.status === 'pending' ? 'aguardando confirmação' : proposal.status}</span>
                </header>
                <pre>{JSON.stringify(proposal.args, null, 2)}</pre>
                {proposal.status === 'pending' && (
                  <div className="notes-chat-proposal-actions">
                    <button type="button" onClick={() => void confirmProposal(proposal, true)}><Check size={12} /> Aplicar</button>
                    <button type="button" onClick={() => void confirmProposal(proposal, false)}><X size={12} /> Descartar</button>
                  </div>
                )}
                {proposal.status === 'applied' && <p className="notes-chat-proposal-done"><Check size={12} /> aplicado</p>}
              </div>
            ))}
          </div>

          <div className="notes-chat-composer">
            <textarea
              ref={composerRef}
              rows={2}
              value={draft}
              placeholder="Pergunte, peça para criar ou alterar…"
              aria-label="Mensagem para o agente"
              onChange={event => setDraft(event.target.value)}
              onKeyDown={onComposerKeyDown}
            />
            {busy ? (
              <button type="button" className="notes-chat-send stop" onClick={() => void stop()} title="Parar" aria-label="Parar">
                <Square size={14} />
              </button>
            ) : (
              <button type="button" className="notes-chat-send" onClick={() => void send()} disabled={!draft.trim()} title="Enviar (⏎)" aria-label="Enviar">
                <Send size={14} />
              </button>
            )}
            <span className="notes-chat-hint">
              {busy ? <><LoaderCircle className="spin" size={11} /> {tool ? `usando ${tool}` : 'consultando…'}</> : '⏎ envia · ⇧⏎ nova linha'}
            </span>
          </div>
        </>
      )}
    </section>
  );
}
