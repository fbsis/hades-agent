import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Clock3, LoaderCircle, Mic, RefreshCw } from 'lucide-react';
import type { AgendaEvent, AgendaWorkspace } from '../types/agenda';

type ViewMode = 'day' | 'week' | 'month';
type AgendaBridge = {
  getWorkspaces: () => Promise<AgendaWorkspace[]>;
  getSchedule: (range: { start: string; end: string; workspace: string }) => Promise<AgendaEvent[]>;
  quickMeeting: (context: { title: string; description: string; workspace: string; agendaEvent: { id: string; start: string; end: string } }) => Promise<unknown>;
};
declare global { interface Window { metisAgenda?: AgendaBridge } }

function dateKey(date: Date) { return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`; }
function startOfDay(date: Date) { const value = new Date(date); value.setHours(0, 0, 0, 0); return value; }
function startOfWeek(date: Date) { const value = startOfDay(date); value.setDate(value.getDate() - ((value.getDay() + 6) % 7)); return value; }
function addDays(date: Date, days: number) { const value = new Date(date); value.setDate(value.getDate() + days); return value; }
function rangeFor(date: Date, mode: ViewMode) {
  if (mode === 'day') { const start = startOfDay(date); return { start, end: addDays(start, 1) }; }
  if (mode === 'week') { const start = startOfWeek(date); return { start, end: addDays(start, 7) }; }
  return { start: new Date(date.getFullYear(), date.getMonth(), 1), end: new Date(date.getFullYear(), date.getMonth() + 1, 1) };
}
function dateLabel(date: Date, mode: ViewMode) { return new Intl.DateTimeFormat('pt-BR', mode === 'month' ? { month: 'long', year: 'numeric' } : { dateStyle: 'full' }).format(date); }
function timeLabel(value: string) { return new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(new Date(value)); }
function asError(error: unknown) { return error instanceof Error ? error.message : String(error); }

export default function AgendaView() {
  const [workspaces, setWorkspaces] = useState<AgendaWorkspace[]>([]);
  const [workspaceId, setWorkspaceId] = useState('');
  const [allWorkspaces, setAllWorkspaces] = useState(true);
  const [date, setDate] = useState(() => new Date());
  const [mode, setMode] = useState<ViewMode>('week');
  const [events, setEvents] = useState<AgendaEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [now, setNow] = useState(() => new Date());
  const [startingId, setStartingId] = useState('');
  const bridge = window.metisAgenda || window.electron?.metisAgenda as AgendaBridge | undefined;
  const range = useMemo(() => rangeFor(date, mode), [date, mode]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!bridge) { setError('Integração da agenda indisponível: reinicie o Hades para carregar o preload atualizado.'); setLoading(false); return; }
    let active = true;
    void bridge.getWorkspaces().then(items => {
      if (!active) return;
      const scopedId = new URLSearchParams(window.location.search).get('workspace');
      const available = items.filter(item => !item.archived);
      setWorkspaces(available);
      if (scopedId && available.some(item => item.id === scopedId)) {
        setAllWorkspaces(false);
        setWorkspaceId(scopedId);
      }
    }).catch(cause => { if (active) setError(asError(cause)); });
    return () => { active = false; };
  }, [bridge]);
  const load = useCallback(async () => {
    if (!bridge) { setEvents([]); setLoading(false); return; }
    setLoading(true); setError('');
    try {
      const rows = await bridge.getSchedule({ start: range.start.toISOString(), end: range.end.toISOString(), workspace: allWorkspaces ? 'all' : workspaceId });
      setEvents(Array.isArray(rows) ? rows : []);
    } catch (cause) { setEvents([]); setError(asError(cause)); }
    finally { setLoading(false); }
  }, [allWorkspaces, bridge, range, workspaceId]);
  useEffect(() => { void load(); }, [load]);

  const visibleDays = useMemo(() => {
    if (mode === 'day') return [startOfDay(date)];
    if (mode === 'week') return Array.from({ length: 7 }, (_, index) => addDays(startOfWeek(date), index));
    const gridStart = startOfWeek(range.start);
    return Array.from({ length: 42 }, (_, index) => addDays(gridStart, index));
  }, [date, mode, range.start]);
  const selectedWorkspace = workspaces.find(item => item.id === workspaceId);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const eventStyle = (event: AgendaEvent) => ({ '--event-color': event.color || workspaces.find(item => item.id === event.workspace)?.color || selectedWorkspace?.color || '#48a58a' } as CSSProperties);
  const shift = (direction: number) => setDate(current => mode === 'day' ? addDays(current, direction) : mode === 'week' ? addDays(current, 7 * direction) : new Date(current.getFullYear(), current.getMonth() + direction, 1));
  const startMeeting = async (event: AgendaEvent) => {
    if (!bridge || startingId) return;
    const meetingWorkspace = event.workspace || workspaceId;
    setStartingId(event.id); setNotice(''); setError('');
    try {
      await bridge.quickMeeting({ title: event.title, description: event.description || '', workspace: meetingWorkspace, agendaEvent: { id: event.id, start: event.start, end: event.end } });
      setNotice('Reunião preparada. A gravação só começa após você confirmar na tela de reunião.');
    } catch (cause) { setError(asError(cause)); }
    finally { setStartingId(''); }
  };
  const itemsFor = (day: Date) => events.filter(event => new Date(event.start) < addDays(day, 1) && new Date(event.end) > day).sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  const isToday = (day: Date) => dateKey(day) === dateKey(now);
  const goToday = () => setDate(new Date());

  return <main className="agenda-view">
    <header className="agenda-header">
      <div className="agenda-heading"><span className="agenda-mark"><CalendarDays size={20} /></span><div><p>REUNIÕES E ENTREVISTAS</p><h1>Agenda</h1></div></div>
      <div className="agenda-controls">
        {workspaces.length > 1 && <label className="agenda-workspace">Workspace<select value={allWorkspaces ? 'all' : workspaceId} onChange={event => { setAllWorkspaces(event.target.value === 'all'); if (event.target.value !== 'all') setWorkspaceId(event.target.value); }}><option value="all">Todos os workspaces</option>{workspaces.map(workspace => <option key={workspace.id} value={workspace.id}>{workspace.name}</option>)}</select></label>}
        <div className="agenda-view-switch" role="group" aria-label="Visualização da agenda">{(['day', 'week', 'month'] as const).map(view => <button key={view} className={mode === view ? 'active' : ''} onClick={() => setMode(view)}>{view === 'day' ? 'Dia' : view === 'week' ? 'Semana' : 'Mês'}</button>)}</div>
        <button className="agenda-icon-button" aria-label="Atualizar agenda" onClick={() => void load()}><RefreshCw size={16} /></button>
      </div>
    </header>
    <div className="agenda-toolbar"><div className="agenda-date-nav"><button className="agenda-icon-button" aria-label="Período anterior" onClick={() => shift(-1)}><ChevronLeft size={18} /></button><button className="agenda-date-title" onClick={goToday}>{dateLabel(date, mode)}</button><button className="agenda-icon-button" aria-label="Próximo período" onClick={() => shift(1)}><ChevronRight size={18} /></button></div><button className="agenda-today" onClick={goToday}>Hoje</button><span className="agenda-count">{events.length} compromisso{events.length === 1 ? '' : 's'}</span></div>
    {error && <div className="agenda-message error" role="alert">{error}<button type="button" onClick={() => void load()}>Tentar novamente</button></div>}{notice && <div className="agenda-message success" role="status">{notice}</div>}
    {loading && <div className="agenda-loading"><LoaderCircle className="spin" size={18} />Carregando agenda…</div>}
    {!loading && mode === 'month' && <div className="agenda-month"><div className="agenda-weekdays">{['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'].map(day => <span key={day}>{day}</span>)}</div><div className="agenda-month-grid">{visibleDays.map(day => <div key={dateKey(day)} className={`agenda-month-day ${day.getMonth() !== date.getMonth() ? 'outside' : ''} ${isToday(day) ? 'today' : ''}`}><button className="agenda-day-number" onClick={() => { setDate(day); setMode('day'); }}>{day.getDate()}</button>{itemsFor(day).slice(0, 3).map(event => <button key={event.id} className="agenda-month-event" style={eventStyle(event)} title={`${timeLabel(event.start)} — ${event.title}`} onClick={() => { setDate(day); setMode('day'); }}>{timeLabel(event.start)} {event.title}</button>)}{itemsFor(day).length > 3 && <span className="agenda-more">+{itemsFor(day).length - 3} mais</span>}</div>)}</div></div>}
    {!loading && mode !== 'month' && <div className={`agenda-calendar ${mode === 'day' ? 'single-day' : ''}`}><div className="agenda-calendar-header"><div className="agenda-time-spacer" />{visibleDays.map(day => <div key={dateKey(day)} className={`agenda-day-heading ${isToday(day) ? 'today' : ''}`}><span>{new Intl.DateTimeFormat('pt-BR', { weekday: 'short' }).format(day).replace('.', '')}</span><strong>{day.getDate()}</strong></div>)}</div><div className="agenda-day-columns"><div className="agenda-time-axis">{Array.from({ length: 13 }, (_, hour) => <span key={hour}>{String(hour + 7).padStart(2, '0')}:00</span>)}</div>{visibleDays.map(day => <div key={dateKey(day)} className={`agenda-day-column ${isToday(day) ? 'today' : ''}`}><div className="agenda-grid-lines">{Array.from({ length: 13 }, (_, hour) => <span key={hour} />)}</div>{isToday(day) && nowMinutes >= 420 && nowMinutes <= 1140 && <div className="agenda-now-indicator" style={{ top: `${((nowMinutes - 420) / 60) * 54}px` }}><i /> <span>{timeLabel(now.toISOString())}</span></div>}{itemsFor(day).map(event => { const start = new Date(event.start); const top = Math.max(0, (start.getHours() * 60 + start.getMinutes() - 420) * 54 / 60); const height = Math.max(26, (Date.parse(event.end) - Date.parse(event.start)) / 60000 * 54 / 60); return <article key={event.id} className="agenda-event" style={{ ...eventStyle(event), top: `${top}px`, height: `${height}px` }}><div className="agenda-event-info"><strong>{event.title || 'Compromisso'}</strong><span><Clock3 size={12} />{timeLabel(event.start)}–{timeLabel(event.end)}</span>{event.location && <small>{event.location}</small>}</div><button className="agenda-start-button" title="Preparar reunião vinculada" aria-label={`Iniciar reunião: ${event.title}`} disabled={!!startingId} onClick={() => void startMeeting(event)}>{startingId === event.id ? <LoaderCircle className="spin" size={15} /> : <Mic size={15} />}</button></article>; })}</div>)}</div></div>}
    {!loading && !events.length && !error && <div className="agenda-empty"><CalendarDays size={30} /><strong>Nenhum compromisso neste período</strong><span>Experimente outra data ou escolha outro workspace.</span></div>}
    <footer className="agenda-footer"><span className="agenda-color-dot" style={{ background: selectedWorkspace?.color || '#48a58a' }} />{allWorkspaces ? 'Todos os workspaces' : selectedWorkspace?.name || 'Workspace'}<span>·</span>Horários no fuso local</footer>
  </main>;
}
