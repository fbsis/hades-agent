import { describe, it, expect } from 'vitest';
import state from './workspaceWindowState.js';
import quick from './quickMeeting.js';

describe('agenda integration', () => {
  it('builds a workspace-scoped agenda URL and accepts its window mode', () => {
    expect(state.key('client', 'agenda')).toBe('client:agenda');
    const url = new URL(state.windowURL('https://work.example', 'client', 'agenda'));
    expect(url.searchParams.get('desktop_workspace')).toBe('client');
    expect(url.searchParams.get('workspace')).toBe('client');
    expect(url.searchParams.get('agenda')).toBe('1');
    expect(url.hash).toBe('#agenda');
  });

  it('binds agenda event identity and time to the explicit quick-meeting request', () => {
    const coordinator = quick.createQuickMeeting({
      getSettings: () => ({ workSync: { workspaces: [{ id: 'client', name: 'Client' }] } }),
      getSessions: () => [], show: () => {}, notify: () => {}, id: () => 'request-agenda',
    });
    coordinator.request('client', { title: 'Planning', description: 'Discuss roadmap' }, {
      agendaEvent: { id: 'evt-42', start: '2026-05-01T10:00:00-03:00', end: '2026-05-01T11:00:00-03:00' },
    });
    expect(coordinator.peek()).toMatchObject({
      agendaEvent: { id: 'evt-42', start: '2026-05-01T10:00:00-03:00', end: '2026-05-01T11:00:00-03:00' },
      config: { title: 'Planning', description: 'Discuss roadmap', agendaEventId: 'evt-42', agendaEventStart: '2026-05-01T10:00:00-03:00', agendaEventEnd: '2026-05-01T11:00:00-03:00' },
    });
  });
});
