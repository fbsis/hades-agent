import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CalendarDays, ListChecks } from 'lucide-react';
import AgendaView from './AgendaView';
import '../styles/agenda.css';
import {
  Check,
  Headphones,
  LoaderCircle,
  Mic,
  Minus,
  Pin,
  PinOff,
  Radio,
  SlidersHorizontal,
  Sparkles,
  Zap
} from 'lucide-react';
import { useInterviewCopilot } from '../hooks/useInterviewCopilot';
import { formatTime } from '../utils/formatters';
import { electronService } from '../services/electron';
import { InterviewSetup } from './interview/InterviewSetup';
import { InterviewTranscript } from './interview/InterviewTranscript';
import { InterviewAnswerPane } from './interview/InterviewAnswerPane';
import { InterviewList } from './interview/InterviewList';
import { InterviewDetails } from './interview/InterviewDetails';
import { DEFAULT_INTERVIEW_CONFIG, InterviewContextDocument, InterviewSession, InterviewSessionSummary, QuickMeetingRequest } from '../types/interview';
import { InterviewDocuments } from './interview/InterviewDocuments';
import { ConversationSuggestionsPane } from './interview/ConversationSuggestionsPane';
import { InterviewTestSimulator } from './interview/InterviewTestSimulator';
import { getMeetingInactivityState } from '../utils/interview';

interface InterviewCopilotProps {
  embedded?: boolean;
  onClosePanel?: () => void;
}

const InterviewCopilot: React.FC<InterviewCopilotProps> = ({ embedded = false, onClosePanel }) => {
  const copilot = useInterviewCopilot({ embedded, onClosePanel });
  const [view, setView] = useState<'agenda' | 'list' | 'form' | 'live' | 'details' | 'documents'>('agenda');
  const [isContextOpen, setIsContextOpen] = useState(false);
  const [startSessionId, setStartSessionId] = useState<string | null>(null);
  const [documents, setDocuments] = useState<InterviewContextDocument[]>([]);
  const [inactivityWarningAt, setInactivityWarningAt] = useState<number | null>(null);
  const [isAutoFinishing, setIsAutoFinishing] = useState(false);
  const [responseView, setResponseView] = useState<'answer' | 'suggestions'>('answer');
  // Screen a flow started from, so leaving it (cancel, finish) returns there.
  const [returnView, setReturnView] = useState<'list' | 'agenda'>('list');
  const [quickError, setQuickError] = useState('');
  const quickIds = useRef(new Set<string>());
  const pendingQuickRequest = useRef<QuickMeetingRequest | null>(null);
  const quickHandler = useRef<(request: QuickMeetingRequest) => Promise<void>>(async () => {});
  quickHandler.current = async request => {
    // A meeting that is already running for this company is reopened instead of
    // being reported as a conflict.
    if (request.resume && request.sessionId) {
      setQuickError('');
      const resumed = await copilot.resumeSession(request.sessionId);
      if (resumed) setView('live');
      return;
    }
    if (quickIds.current.has(request.id)) return;
    quickIds.current.add(request.id);
    try {
      if (copilot.session?.status === 'active') throw new Error('Encerre a reunião atual antes de iniciar outra.');
      setQuickError('');
      pendingQuickRequest.current = request;
      copilot.setConfig({ ...request.config });
      setReturnView(view === 'agenda' ? 'agenda' : 'list');
      setView('form');
    } catch (error) { setQuickError((error as Error).message); }
  };
  useEffect(() => {
    const remove = electronService.onQuickMeetingRequest(request => { void quickHandler.current(request); });
    void electronService.getPendingQuickMeeting().then(request => { if (request) void quickHandler.current(request); }).catch(() => {});
    return remove;
  }, []);

  const refreshDocuments = async () => setDocuments(await electronService.listInterviewDocuments());

  useEffect(() => { void refreshDocuments(); }, []);

  useEffect(() => {
    if (embedded) return;
    let cancelled = false;
    const applyOpacity = (configuredOpacity: number) => {
      if (cancelled) return;
      void electronService.setCurrentWindowOpacity(view === 'live' ? configuredOpacity : 1);
    };
    void electronService.getSettings().then(settings => {
      applyOpacity(settings?.general?.windowOpacity ?? 0.9);
    });
    const unsubscribe = electronService.onSettingsUpdated(settings => {
      applyOpacity(settings.general.windowOpacity ?? 0.9);
    });
    return () => { cancelled = true; unsubscribe(); };
  }, [embedded, view]);

  // Ask for the macOS screen & system-audio authorization when the copilot is
  // opened, so a meeting never starts into a permission that was never granted.
  useEffect(() => {
    void electronService.requestScreenAccess();
  }, []);

  useEffect(() => {
    if (copilot.session?.status === 'active') setView('live');
    if (copilot.session?.status === 'completed') setView('details');
  }, [copilot.session?.id, copilot.session?.status]);

  useEffect(() => {
    if (!startSessionId || copilot.session?.id !== startSessionId) return;
    setStartSessionId(null);
    void copilot.startListening();
  }, [copilot.session?.id, copilot.startListening, startSessionId]);

  const openSession = async (session: InterviewSessionSummary) => {
    const loaded = await copilot.loadSession(session);
    if (!loaded) return;
    setReturnView('list');
    setView(loaded.status === 'completed' ? 'details' : loaded.status === 'active' ? 'live' : 'form');
  };

  const createSession = async () => {
    await copilot.newSession();
    copilot.setConfig({ ...DEFAULT_INTERVIEW_CONFIG });
    setReturnView('list');
    setView('form');
  };

  const returnToList = async () => {
    if (pendingQuickRequest.current) {
      await electronService.acknowledgeQuickMeeting(pendingQuickRequest.current.id);
      pendingQuickRequest.current = null;
    }
    if (copilot.session?.status !== 'active') await copilot.newSession();
    setView(returnView);
  };
  const startMeeting = async () => {
    await copilot.startListening();
    if (pendingQuickRequest.current) {
      await electronService.acknowledgeQuickMeeting(pendingQuickRequest.current.id);
      pendingQuickRequest.current = null;
    }
  };

  const answerTranscriptTurn = useCallback((turn: InterviewSession['transcript'][number]) => {
    copilot.selectTurn(turn);
    void copilot.requestAnswer('answer', {
      question: `${turn.text}${turn.pendingText}`.trim(),
      turnId: turn.id
    });
  }, [copilot.requestAnswer, copilot.selectTurn]);

  const finishAndReturnToList = async (forceCompleted = false) => {
    if (copilot.session?.isTestMode) await copilot.exitTestSession();
    else await copilot.finishSession({ forceCompleted });
    setIsContextOpen(false);
    setInactivityWarningAt(null);
    setView(returnView);
  };

  useEffect(() => {
    if (view !== 'live' || copilot.session?.status !== 'active') {
      setInactivityWarningAt(null);
      return;
    }
    const check = () => {
      const state = getMeetingInactivityState(copilot.lastSpeechAt, inactivityWarningAt);
      if (state === 'active' && inactivityWarningAt !== null) setInactivityWarningAt(null);
      if (state === 'warning' && inactivityWarningAt === null) setInactivityWarningAt(Date.now());
      if (state === 'finish' && !isAutoFinishing) {
        setIsAutoFinishing(true);
        void finishAndReturnToList(true).finally(() => setIsAutoFinishing(false));
      }
    };
    check();
    const timer = globalThis.setInterval(check, 1000);
    return () => globalThis.clearInterval(timer);
  }, [copilot.lastSpeechAt, copilot.session?.status, inactivityWarningAt, isAutoFinishing, view]);

  const showConversationSuggestions = copilot.conversationCopilotActive && responseView === 'suggestions';

  return (
    <div className={`app-container interview-copilot ${embedded ? 'embedded-susurro' : ''}`}>
      {(view === 'agenda' || view === 'list') && <nav className="meeting-view-tabs" aria-label="Reuniões e entrevistas">
        <button type="button" className={view === 'agenda' ? 'active' : ''} onClick={() => { setReturnView('agenda'); setView('agenda'); }}><CalendarDays size={15} /> Agenda</button>
        <button type="button" className={view === 'list' ? 'active' : ''} onClick={() => { setReturnView('list'); setView('list'); }}><ListChecks size={15} /> Reuniões avulsas</button>
      </nav>}
      <header className="interview-header">
        <div className="interview-header-title">
          <Radio size={16} />
          <span>{view === 'live' ? copilot.session?.title : 'Metis · Reuniões'}</span>
          {view === 'live' && copilot.session?.status === 'active' && (
            <time>{formatTime(copilot.elapsedSeconds)}</time>
          )}
        </div>

        {view === 'live' && copilot.session?.status === 'active' && (
          <div className="interview-source-statuses">
            {copilot.session.isTestMode ? (
              <span
                className={`source-status status-${copilot.sourceStatuses.interviewer?.status || 'idle'}`}
                title="Whisper local, privado e sem custo de API"
              >
                <Mic size={12} /> Você como entrevistador
              </span>
            ) : (
              <button
                type="button"
                className={`source-status source-status-button status-${copilot.sourceStatuses.interviewer?.status || 'idle'}`}
                onClick={() => void copilot.toggleSystemTranscription()}
                title={['connecting', 'ready', 'reconnecting'].includes(copilot.sourceStatuses.interviewer?.status || '')
                  ? 'Pausar captura do áudio do sistema'
                  : 'Ativar captura do áudio do sistema'}
                aria-label="Alternar captura do áudio do sistema"
              >
                <Headphones size={12} /> Sistema
              </button>
            )}
            {!copilot.session.isTestMode && (
              <button
                type="button"
                className={`source-status source-status-button status-${copilot.session.config.transcribeMicrophone ? (copilot.sourceStatuses.candidate?.status || 'connecting') : 'idle'}`}
                onClick={() => void copilot.toggleMicrophoneTranscription()}
                title={copilot.session.config.transcribeMicrophone ? 'Desativar e parar de transcrever minha voz' : 'Ativar e transcrever minha voz'}
                aria-label="Alternar transcrição da minha voz"
              >
                <Mic size={12} /> Você
              </button>
            )}
          </div>
        )}

        <div className="interview-header-actions">
          {view === 'agenda' && <button type="button" className="interview-secondary-button" onClick={() => electronService.showWorkAgenda()} title="Abrir a agenda em uma janela separada">Abrir em janela</button>}
          {view === 'live' && copilot.session?.status === 'active' && (
            <>
              <button
                type="button"
                className={`interview-icon-button ${isContextOpen ? 'active' : ''}`}
                onClick={() => setIsContextOpen(open => !open)}
                title="Contexto da reunião"
              >
                <SlidersHorizontal size={15} />
              </button>
              <button
                type="button"
                className={`interview-conversation-copilot-button ${copilot.conversationCopilotActive ? 'active' : ''}`}
                onClick={() => {
                  setResponseView(copilot.conversationCopilotActive ? 'answer' : 'suggestions');
                  void copilot.toggleConversationCopilot();
                }}
                title={copilot.conversationCopilotActive ? 'Desativar copiloto de conversa' : 'Ativar sugestões para esta conversa'}
              >
                <Sparkles size={14} />
                {copilot.conversationCopilotActive ? 'Copiloto ativo' : 'Copiloto de conversa'}
              </button>
              <button
                type="button"
                className="interview-quick-answer-button"
                onClick={copilot.quickAnswer}
                disabled={copilot.isPreparingQuickAnswer || copilot.isFinishing}
                title="Atualizar a transcrição e gerar uma resposta rápida"
              >
                <Zap size={14} />
                {copilot.isPreparingQuickAnswer ? 'Preparando' : 'Resposta rapida'}
              </button>
              <button
                type="button"
                className="interview-finish-button"
                onClick={() => finishAndReturnToList()}
                disabled={copilot.isFinishing}
                title={copilot.session.isTestMode ? 'Sair sem concluir a entrevista' : 'Finalizar reunião'}
              >
                {copilot.isFinishing
                  ? <><LoaderCircle className="spin" size={15} /> Finalizando…</>
                  : <><Check size={15} /> {copilot.session.isTestMode ? 'Sair do teste' : 'Finalizar'}</>}
              </button>
            </>
          )}
          {!embedded && (
            <button type="button" className="interview-icon-button" onClick={copilot.togglePin} title="Sempre no topo">
              {copilot.isPinned ? <PinOff size={15} /> : <Pin size={15} />}
            </button>
          )}
          <button
            type="button"
            className="interview-icon-button"
            onClick={copilot.handleMinimize}
            title="Minimizar e continuar"
          >
            <Minus size={16} />
          </button>
        </div>
      </header>

      {quickError && <p className="interview-error" role="alert">{quickError}</p>}
      {view === 'agenda' && <AgendaView />}
      {view === 'list' && (
        <InterviewList
          sessions={copilot.recentSessions}
          onCreate={createSession}
          onOpen={openSession}
          onEdit={openSession}
          onStart={async session => {
            const loaded = await copilot.loadSession(session);
            if (!loaded) return;
            if (loaded.status === 'active') setView('live');
            else setStartSessionId(loaded.id);
          }}
          onTest={session => { void copilot.startTestSession(session); }}
          onArchive={copilot.archiveSession}
          onDelete={copilot.deleteSession}
          onDocuments={() => setView('documents')}
        />
      )}
      {view === 'documents' && <InterviewDocuments
        documents={documents}
        onBack={() => setView('list')}
        onSave={async document => {
          await electronService.saveInterviewDocument(document);
          await refreshDocuments();
        }}
        onDelete={async document => {
          if (!globalThis.confirm(`Excluir o documento "${document.title}"? As reuniões deixarão de usar este contexto.`)) return;
          if (await electronService.deleteInterviewDocument(document.id)) await refreshDocuments();
        }}
      />}
      {view === 'form' && (
        <InterviewSetup
          config={copilot.config}
          error={copilot.error}
          isEditing={copilot.session?.status === 'pending'}
          onConfigChange={copilot.setConfig}
          onStart={startMeeting}
          onTest={() => { void copilot.startTestSession(); }}
          onSavePending={async () => { const saved = await copilot.savePendingSession(); if (saved) setView('list'); }}
          onCancel={returnToList}
          documents={documents}
        />
      )}
      {view === 'details' && copilot.session?.status === 'completed' && (
        <InterviewDetails
          session={copilot.session}
          isSummarizing={copilot.isSummarizing}
          onBack={returnToList}
          onSummarize={copilot.summarizeSession}
          onArchive={async () => { await copilot.archiveSession(copilot.session!.id); setView('list'); }}
          onDelete={async () => { const deleted = await copilot.deleteSession(copilot.session!); if (deleted) setView('list'); }}
        />
      )}
      {view === 'live' && copilot.session?.status === 'active' && (
        <>
          {inactivityWarningAt !== null && <div className="interview-inactivity-backdrop" role="dialog" aria-modal="true" aria-labelledby="inactivity-title">
            <div className="interview-inactivity-dialog">
              <span className="interview-inactivity-icon"><Radio size={19} /></span>
              <h2 id="inactivity-title">Esta reunião ainda está ativa?</h2>
              <p>Não detectamos nenhuma fala nos últimos 5 minutos. Se não houver fala ou ação nos próximos 5 minutos, a reunião será finalizada automaticamente.</p>
              <div><button type="button" className="interview-cancel-button" onClick={() => finishAndReturnToList(true)}>Finalizar agora</button><button type="button" className="interview-primary-button" onClick={() => { copilot.markMeetingActive(); setInactivityWarningAt(null); }}>Continuar reunião</button></div>
            </div>
          </div>}
          {isContextOpen && (
            <div className="interview-context-strip">
              <span><strong>Tipo</strong>{copilot.session.config.mode === 'interview' ? 'Entrevista' : 'Reunião'}</span>
              <span><strong>Título</strong>{copilot.session.config.title || copilot.session.title}</span>
              {copilot.session.config.mode === 'interview' && (
                <span><strong>Cargo / Empresa</strong>{[copilot.session.config.role, copilot.session.config.company].filter(Boolean).join(' / ') || 'Nao informado'}</span>
              )}
              {copilot.session.config.mode === 'meeting' && copilot.session.config.company && (
                <span><strong>Empresa / pessoa</strong>{copilot.session.config.company}</span>
              )}
              <span><strong>Idioma</strong>{copilot.session.config.language}</span>
              <label className="interview-inline-style"><strong>Estilo</strong><select aria-label="Estilo da resposta" value={copilot.session.config.answerStyle} onChange={event => { void copilot.setAnswerStyle(event.target.value as typeof copilot.session.config.answerStyle); }}><option value="auto">Automático</option><option value="natural">Natural</option><option value="star">STAR</option><option value="technical">Técnica</option></select></label>
            </div>
          )}

          {copilot.error && (
            <div className="interview-error-banner">
              <span>{copilot.error}</span>
              {copilot.screenPermissionBlocked && (
                <button
                  type="button"
                  className="interview-error-action"
                  onClick={() => { void copilot.openScreenCaptureSettings(); }}
                >
                  Abrir Ajustes
                </button>
              )}
            </div>
          )}
          {copilot.session.summary && (
            <div className="interview-summary">
              <strong>Resumo da reunião</strong>
              <div>{copilot.session.summary}</div>
            </div>
          )}
          <main className="interview-workspace">
            <section className="interview-transcript-pane">
              <div className="interview-pane-heading">
                <span>Transcricao</span>
                <small>{copilot.session.transcript.length} turnos</small>
              </div>
              {copilot.session.isTestMode && <InterviewTestSimulator onAddTurn={(source, text) => { void copilot.addTestConversationTurn(source, text); }} />}
              <InterviewTranscript
                turns={copilot.session.transcript}
                selectedTurnId={copilot.selectedTurnId}
                onSelect={copilot.selectTurn}
                onAnswer={answerTranscriptTurn}
              />
            </section>

            <section className="interview-response-pane">
              <div className="interview-pane-heading">
                <span>{showConversationSuggestions ? 'Copiloto de conversa' : 'Resposta'}</span>
                {copilot.conversationCopilotActive && <div className="interview-live-format-switch" role="group" aria-label="Conteúdo do painel">
                  <button
                    type="button"
                    className={responseView === 'answer' ? 'active' : ''}
                    onClick={() => setResponseView('answer')}
                  >Resposta</button>
                  <button
                    type="button"
                    className={responseView === 'suggestions' ? 'active' : ''}
                    onClick={() => setResponseView('suggestions')}
                  >Sugestões</button>
                </div>}
              </div>
              {showConversationSuggestions ? <ConversationSuggestionsPane
                suggestions={copilot.conversationSuggestions}
                selectedId={copilot.selectedConversationSuggestionId}
                expansion={copilot.conversationExpansion}
                isLoading={copilot.isLoadingConversationSuggestions}
                isExpanding={copilot.isExpandingConversationSuggestion}
                onRefresh={hint => { void copilot.requestConversationSuggestions({ hint }); }}
                onMore={hint => { void copilot.requestConversationSuggestions({ hint, excludeCurrent: true }); }}
                onSelect={suggestion => { void copilot.expandConversationSuggestion(suggestion); }}
                onBack={copilot.clearConversationSuggestion}
                onHoverChange={copilot.setConversationOptionsHovered}
              /> : <InterviewAnswerPane
                question={copilot.questionDraft}
                answer={copilot.activeAnswer}
                toolStatus={copilot.toolStatus}
                onQuestionChange={copilot.setQuestionDraft}
                onAnswer={copilot.requestAnswer}
                onStop={copilot.stopAnswer}
                onCopy={text => electronService.copyToClipboard(text)}
                screenStatus={copilot.screenStatus}
                onCaptureScreen={copilot.captureScreen}
              />}
            </section>
          </main>
        </>
      )}
    </div>
  );
};

export default InterviewCopilot;
