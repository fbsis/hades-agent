const crypto = require('node:crypto');
const { DEFAULT_CONFIG } = require('./interviewPrompt');
function createQuickMeeting({ getSettings, getSessions, show, notify, now = () => new Date(), id = () => crypto.randomUUID() }) {
  let pending;
  return {
    request(workspace, context = {}, source = {}) {
      const company = getSettings().workSync?.workspaces?.find(w => w.id === workspace && !w.archived);
      if (!company) throw new Error('Empresa não disponível neste computador.');
      // Only one meeting at a time, but asking again for the company that is
      // already running must bring that meeting back instead of failing.
      const active = getSessions().find(s => s.status === 'active' && !s.isTestMode);
      if (active) {
        if (active.config?.workspaceId !== workspace) throw new Error('Já existe uma reunião em andamento ou abrindo. Encerre-a antes de iniciar outra.');
        show();
        notify({ id: active.id, sessionId: active.id, resume: true, config: active.config });
        return { queued: false, resumed: true, sessionId: active.id };
      }
      if (pending) {
        if (pending.config?.workspaceId !== workspace) throw new Error('Já existe uma reunião em andamento ou abrindo. Encerre-a antes de iniciar outra.');
        show();
        notify(pending);
        return { queued: true, reused: true };
      }
      const agendaEvent = source.agendaEvent && typeof source.agendaEvent === 'object'
        ? {
            id: String(source.agendaEvent.id || '').slice(0, 300),
            start: String(source.agendaEvent.start || '').slice(0, 40),
            end: String(source.agendaEvent.end || '').slice(0, 40),
          }
        : null;
      const contextAgendaEvent = context.agendaEvent && typeof context.agendaEvent === 'object'
        ? {
            id: String(context.agendaEvent.id || '').slice(0, 300),
            start: String(context.agendaEvent.start || '').slice(0, 40),
            end: String(context.agendaEvent.end || '').slice(0, 40),
          }
        : null;
      pending = {
        id: id(),
        agendaEvent: agendaEvent?.id ? agendaEvent : contextAgendaEvent?.id ? contextAgendaEvent : undefined,
        config: {
          ...DEFAULT_CONFIG, mode: 'meeting', workspaceId: company.id, company: company.name,
          title: String(context.title || '').slice(0, 300), description: String(context.description || '').slice(0, 20000),
          quickMeeting: true, meetingKind: context.kind === 'daily' || context.kind === 'planning' ? context.kind : 'ad_hoc', learnAfterFinish: true, syncTranscript: true,
          saveTranscript: true, retainAudio: true, transcribeMicrophone: true,
          ...(agendaEvent?.id ? {
            agendaEventId: agendaEvent.id,
            agendaEventStart: agendaEvent.start,
            agendaEventEnd: agendaEvent.end,
          } : {}),
          ...(contextAgendaEvent?.id ? {
            agendaEventId: contextAgendaEvent.id,
            agendaEventStart: contextAgendaEvent.start,
            agendaEventEnd: contextAgendaEvent.end,
          } : {}),
          contextDocumentIds: []
        }
      };
      try { show(); notify(pending); }
      catch (error) { pending = undefined; throw error; }
      return { queued: true };
    },
    peek: () => pending || null,
    acknowledge(identifier) { if (pending?.id === identifier) pending = undefined; }
  };
}
function workspaceForEvent(event, windows, baseURL) {
  if (event.senderFrame !== event.sender.mainFrame) throw new Error('Frame não autorizado.');
  const entry = [...windows].find(([, win]) => !win.isDestroyed() && win.webContents === event.sender);
  if (!entry || new URL(event.senderFrame.url).origin !== baseURL) throw new Error('Janela não autorizada.');
  return entry[0].split(':')[0];
}
function agendaWorkspaceForEvent(event, windows, baseURL) {
  if (event.senderFrame !== event.sender.mainFrame) throw new Error('Frame não autorizado.');
  const entry = [...windows].find(([, win]) => !win.isDestroyed() && win.webContents === event.sender);
  if (!entry) throw new Error('Janela de agenda não autorizada.');
  const url = new URL(event.senderFrame.url);
  if (url.protocol === 'file:' && /\/agenda\.html$/.test(url.pathname)) return 'local-agenda';
  if (url.origin !== baseURL) throw new Error('Janela de agenda não autorizada.');
  return entry[0].split(':')[0];
}
module.exports = { createQuickMeeting, workspaceForEvent, agendaWorkspaceForEvent };
