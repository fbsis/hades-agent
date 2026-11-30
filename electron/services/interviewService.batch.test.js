import { describe, it, expect, vi } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const source = readFileSync(new URL('./interviewService.js', import.meta.url), 'utf8');

function setup(seed = []) {
  let sessions = seed;
  const saveInterviewSessions = vi.fn(value => { sessions = value; });
  const store = {
    getSettings: () => ({ general: {} }),
    saveSettings: () => {},
    getInterviewSessions: () => sessions,
    saveInterviewSessions,
    getSusurroHistory: () => [],
    getInterviewDocuments: () => []
  };
  const dependencies = {
    '../store/jsonStore': store,
    './logger': { warn: vi.fn(), error: vi.fn() },
    './openaiResponsesService': { generateText: vi.fn() },
    './mcpClientService': { recallMemoryContext: vi.fn().mockResolvedValue({ text: '', sources: [], failures: [] }) }
  };
  const context = {
    module: { exports: {} },
    require: name => dependencies[name] || require(name),
    setTimeout: () => ({ unref() {} })
  };
  vm.runInNewContext(source, context, { filename: 'interviewService.js' });
  return { service: context.module.exports, saveInterviewSessions, current: () => sessions };
}

const turn = (id, text = id) => ({ id, source: 'interviewer', text, pendingText: '' });

describe('batch turn persistence', () => {
  it('stores every turn with a single write', () => {
    const { service, saveInterviewSessions, current } = setup();
    const session = service.createSession({ mode: 'meeting' });
    saveInterviewSessions.mockClear();

    service.upsertTurns(session.id, [turn('a'), turn('b'), turn('c')]);

    expect(saveInterviewSessions).toHaveBeenCalledTimes(1);
    expect(current()[0].transcript.map(item => item.id)).toEqual(['a', 'b', 'c']);
  });

  it('matches what saving the same turns one by one produces', () => {
    const oneByOne = setup();
    const batch = setup();
    const sequentialSession = oneByOne.service.createSession({ mode: 'meeting' });
    const batchedSession = batch.service.createSession({ mode: 'meeting' });
    const turns = [turn('a', 'primeira'), turn('b', 'segunda'), turn('c', 'terceira')];

    turns.forEach(item => oneByOne.service.upsertTurn(sequentialSession.id, item));
    batch.service.upsertTurns(batchedSession.id, turns);

    const strip = transcript => transcript.map(({ sessionId, ...rest }) => rest);
    expect(strip(batch.current()[0].transcript)).toEqual(strip(oneByOne.current()[0].transcript));
  });

  it('merges into existing turns instead of duplicating them', () => {
    const { service, current } = setup();
    const session = service.createSession({ mode: 'meeting' });
    service.upsertTurn(session.id, turn('a', 'parcial'));

    service.upsertTurns(session.id, [
      { ...turn('a'), text: 'final', answerId: 'answer-1' },
      turn('b')
    ]);

    const transcript = current()[0].transcript;
    expect(transcript).toHaveLength(2);
    expect(transcript[0]).toMatchObject({ id: 'a', text: 'final', answerId: 'answer-1' });
  });

  it('leaves other sessions untouched', () => {
    const { service, current } = setup();
    const kept = service.createSession({ mode: 'interview' });
    service.upsertTurn(kept.id, turn('keep'));
    const target = service.createSession({ mode: 'meeting' });

    service.upsertTurns(target.id, [turn('x')]);

    const stored = current().find(item => item.id === kept.id);
    expect(stored.transcript.map(item => item.id)).toEqual(['keep']);
  });

  it('rejects an unknown session without writing', () => {
    const { service, saveInterviewSessions } = setup();
    expect(() => service.upsertTurns('missing', [turn('a')])).toThrow(/nao encontrada/i);
    expect(saveInterviewSessions).not.toHaveBeenCalled();
  });

  it('does not write when nothing valid is sent', () => {
    const { service, saveInterviewSessions } = setup();
    const session = service.createSession({ mode: 'meeting' });
    saveInterviewSessions.mockClear();
    expect(service.upsertTurns(session.id, [])).toEqual([]);
    expect(saveInterviewSessions).not.toHaveBeenCalled();
  });
});

describe('session list payload', () => {
  it('drops the heavy per-turn data and keeps what the list renders', () => {
    const { service } = setup();
    const session = service.createSession({ mode: 'meeting' });
    service.upsertTurn(session.id, turn('a', 'conversa'));
    service.upsertAnswer(session.id, { id: 'answer-1', turnId: 'a', question: 'q', text: 'r', status: 'complete' });

    const [summary] = service.listSessionSummaries();

    expect(summary).not.toHaveProperty('transcript');
    expect(summary).not.toHaveProperty('answers');
    expect(summary).not.toHaveProperty('audioArtifacts');
    expect(summary).toMatchObject({ id: session.id, status: 'active', config: expect.any(Object) });
    expect(summary.title).toBe(session.title);
  });

  it('keeps the full session available on demand', () => {
    const { service } = setup();
    const session = service.createSession({ mode: 'meeting' });
    service.upsertTurn(session.id, turn('a', 'conversa'));

    const full = service.getSession(session.id);

    expect(full.transcript.map(item => item.id)).toEqual(['a']);
  });

  it('never persists the trimmed list back to disk', () => {
    const { service, current } = setup();
    const session = service.createSession({ mode: 'meeting' });
    service.upsertTurn(session.id, turn('a', 'conversa'));

    service.listSessionSummaries();
    service.upsertTurn(session.id, turn('b', 'mais conversa'));

    const stored = current().find(item => item.id === session.id);
    expect(stored.transcript.map(item => item.id)).toEqual(['a', 'b']);
  });
});
