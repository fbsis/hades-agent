import { describe, expect, it } from 'vitest';
import { DEFAULT_INTERVIEW_CONFIG, InterviewSession, InterviewTranscriptDelta, TranscriptTurn } from '../types/interview';
import {
  applyInterviewTranscriptDelta,
  buildCompactInterviewTranscript,
  canUseInterviewActionShortcut,
  isLikelyInterviewQuestion,
  selectScreenAnswerVariant,
  selectInterviewContextTurns,
  selectLatestQuickAnswerTurn,
  selectQuickAnswerFragments,
  selectConversationTurns,
  filterInterviewSessions,
  getMeetingInactivityState,
  normalizeInterviewConfig
} from './interview';

describe('interview configuration', () => {
  it('normalizes legacy sessions to automatic language and the traditional format', () => {
    expect(normalizeInterviewConfig({ mode: 'interview', language: 'en-US' }).language).toBe('auto');
    expect(normalizeInterviewConfig({ mode: 'interview' }).interviewFormat).toBe('standard');
    expect(normalizeInterviewConfig({ interviewFormat: 'whiteboard' } as never).interviewFormat).toBe('standard');
  });
});

describe('conversation copilot context', () => {
  it('keeps recent speech from both sides within the character budget', () => {
    const turns = [
      turn('old', 'fala antiga longa', { source: 'interviewer' }),
      turn('screen', 'texto da tela', { source: 'screen' }),
      turn('user', 'minha resposta', { source: 'candidate' }),
      turn('other', 'pergunta atual', { source: 'interviewer' })
    ];
    expect(selectConversationTurns(turns, 2, 100).map(item => item.id)).toEqual(['user', 'other']);
  });

  it('includes the latest pending hypothesis once', () => {
    const result = selectConversationTurns([
      turn('live', '', { source: 'candidate', isFinal: false, pendingText: 'ainda estou falando' })
    ]);
    expect(result[0]).toMatchObject({ text: 'ainda estou falando', pendingText: '' });
  });
});

describe('interview test sessions', () => {
  it('never exposes temporary test copies in the regular session list', () => {
    const testSession = {
      id: 'test-session',
      isTestMode: true,
      sourceSessionId: 'pending-session',
      status: 'active',
      title: 'Teste',
      updatedAt: '2026-08-28T12:00:00.000Z',
      config: { ...DEFAULT_INTERVIEW_CONFIG, mode: 'interview' },
      transcript: [],
      answers: []
    } satisfies InterviewSession;

    expect(filterInterviewSessions([testSession], {})).toEqual([]);
  });
});

const turn = (id: string, text: string, overrides: Partial<TranscriptTurn> = {}): TranscriptTurn => ({
  id,
  sessionId: 'session-1',
  source: 'interviewer',
  text,
  pendingText: '',
  startedAt: '2026-07-21T10:00:00.000Z',
  endedAt: '2026-07-21T10:00:01.000Z',
  isFinal: true,
  isQuestion: false,
  ...overrides
});

const delta = (sequence: number, text: string, isFinal = false): InterviewTranscriptDelta => ({
  sessionId: 'session-1',
  source: 'interviewer',
  turnId: 'turn-live',
  sequence,
  text,
  isFinal,
  timestamp: `2026-07-21T10:00:0${sequence}.000Z`
});

describe('isLikelyInterviewQuestion', () => {
  it.each([
    'Como voce lidou com um conflito no time',
    'Conte sobre uma vez em que voce falhou',
    'Qual e a complexidade desse algoritmo?',
    'Walk me through your most recent project',
    'Tell me about your biggest challenge'
  ])('detecta perguntas de entrevista sem depender de ponto de interrogacao: %s', text => {
    expect(isLikelyInterviewQuestion(text)).toBe(true);
  });

  it.each([
    'Obrigado pela resposta.',
    'A entrevista comecara agora.',
    'We will send the next steps tomorrow.'
  ])('nao marca afirmacoes comuns: %s', text => {
    expect(isLikelyInterviewQuestion(text)).toBe(false);
  });
});

describe('selectScreenAnswerVariant', () => {
  it('always applies the coding prompt to images captured during interviews', () => {
    expect(selectScreenAnswerVariant('interview', false)).toBe('code');
    expect(selectScreenAnswerVariant('interview', true)).toBe('code');
  });

  it('keeps automatic technical detection for regular meetings', () => {
    expect(selectScreenAnswerVariant('meeting', false)).toBe('answer');
    expect(selectScreenAnswerVariant('meeting', true)).toBe('code');
  });
});

describe('interview keyboard shortcuts', () => {
  it('allows global interview actions only during an active interview', () => {
    expect(canUseInterviewActionShortcut('active', 'interview')).toBe(true);
    expect(canUseInterviewActionShortcut('active', 'meeting')).toBe(true);
    expect(canUseInterviewActionShortcut('pending', 'interview')).toBe(false);
    expect(canUseInterviewActionShortcut('pending', 'meeting')).toBe(false);
    expect(canUseInterviewActionShortcut('completed', 'interview')).toBe(false);
  });
});

describe('applyInterviewTranscriptDelta', () => {
  it('constroi um unico turno incremental e o finaliza sem duplicar texto', () => {
    let turns: TranscriptTurn[] = [];
    turns = applyInterviewTranscriptDelta(turns, delta(1, 'Como '));
    turns = applyInterviewTranscriptDelta(turns, delta(2, 'voce trabalha'));
    turns = applyInterviewTranscriptDelta(turns, delta(3, ' sob pressao?', true));

    expect(turns).toHaveLength(1);
    expect(turns[0]).toMatchObject({
      text: 'Como voce trabalha sob pressao?',
      pendingText: '',
      isFinal: true,
      isQuestion: true,
      lastSequence: 3
    });
  });

  it('ignora deltas repetidos ou fora de ordem', () => {
    let turns = applyInterviewTranscriptDelta([], delta(2, 'primeiro'));
    turns = applyInterviewTranscriptDelta(turns, delta(1, 'duplicado'));
    turns = applyInterviewTranscriptDelta(turns, delta(2, 'duplicado'));
    expect(turns[0].pendingText).toBe('primeiro');
  });

  it('compoe blocos periodicos no mesmo turno ate a pausa real', () => {
    let turns: TranscriptTurn[] = [];
    turns = applyInterviewTranscriptDelta(turns, delta(1, 'Esta e uma '));
    turns = applyInterviewTranscriptDelta(turns, delta(2, 'pergunta longa que '));
    turns = applyInterviewTranscriptDelta(turns, delta(3, 'continua sendo falada'));

    expect(turns).toHaveLength(1);
    expect(turns[0]).toMatchObject({
      text: '',
      pendingText: 'Esta e uma pergunta longa que continua sendo falada',
      isFinal: false,
      fragments: ['Esta e uma', 'pergunta longa que', 'continua sendo falada']
    });

    turns = applyInterviewTranscriptDelta(turns, delta(4, '', true));
    expect(turns[0]).toMatchObject({
      text: 'Esta e uma pergunta longa que continua sendo falada',
      pendingText: '',
      isFinal: true
    });
  });

  it('mantem somente os cinco fragmentos mais recentes para resposta rapida', () => {
    let turns: TranscriptTurn[] = [];
    for (let sequence = 1; sequence <= 7; sequence += 1) {
      turns = applyInterviewTranscriptDelta(turns, delta(sequence, `fragmento ${sequence} `));
    }

    expect(turns[0].fragments).toEqual([
      'fragmento 3',
      'fragmento 4',
      'fragmento 5',
      'fragmento 6',
      'fragmento 7'
    ]);

    turns = applyInterviewTranscriptDelta(turns, delta(8, '', true));
    expect(turns[0].fragments).toHaveLength(5);
  });

  it('substitui a hipotese intermediaria sem duplicar palavras', () => {
    let turns: TranscriptTurn[] = [];
    turns = applyInterviewTranscriptDelta(turns, {
      ...delta(1, 'como voce'),
      replacePending: true
    });
    turns = applyInterviewTranscriptDelta(turns, {
      ...delta(2, 'como voce resolveu esse problema'),
      replacePending: true
    });

    expect(turns[0].pendingText).toBe('como voce resolveu esse problema');
    expect(turns[0].fragments).toEqual([
      'como voce',
      'como voce resolveu esse problema'
    ]);

    turns = applyInterviewTranscriptDelta(turns, {
      ...delta(3, 'Como voce resolveu esse problema?'),
      replacePending: true,
      isFinal: true
    });
    expect(turns[0]).toMatchObject({
      text: 'Como voce resolveu esse problema?',
      pendingText: '',
      isFinal: true,
      isQuestion: true
    });
  });
});

describe('quick answer conversation context', () => {
  it('merges the latest five fragments from interviewer and candidate chronologically', () => {
    const turns = [
      turn('interviewer-live', '', {
        source: 'interviewer',
        isFinal: false,
        pendingText: 'How would you design it?',
        fragments: ['Tell me about the API', 'How would you design it?'],
        fragmentTimestamps: ['2026-07-21T10:00:01.000Z', '2026-07-21T10:00:04.000Z']
      }),
      turn('candidate-live', '', {
        source: 'candidate',
        isFinal: false,
        pendingText: 'Do you mean the public API?',
        fragments: ['I would start with REST', 'Do you mean the public API?'],
        fragmentTimestamps: ['2026-07-21T10:00:02.000Z', '2026-07-21T10:00:03.000Z']
      })
    ];

    expect(selectQuickAnswerFragments(turns)).toEqual([
      'Interviewer: Tell me about the API',
      'Candidate: I would start with REST',
      'Candidate: Do you mean the public API?',
      'Interviewer: How would you design it?'
    ]);
    expect(selectLatestQuickAnswerTurn(turns)?.id).toBe('interviewer-live');
  });

  it('keeps only the five most recent fragments across both speakers', () => {
    const turns = [
      turn('interviewer-live', '', {
        source: 'interviewer',
        isFinal: false,
        pendingText: 'interviewer latest',
        fragments: ['interviewer old', 'interviewer middle', 'interviewer latest'],
        fragmentTimestamps: [
          '2026-07-21T10:00:01.000Z',
          '2026-07-21T10:00:03.000Z',
          '2026-07-21T10:00:05.000Z'
        ]
      }),
      turn('candidate-live', '', {
        source: 'candidate',
        isFinal: false,
        pendingText: 'candidate latest',
        fragments: ['candidate old', 'candidate middle', 'candidate latest'],
        fragmentTimestamps: [
          '2026-07-21T10:00:02.000Z',
          '2026-07-21T10:00:04.000Z',
          '2026-07-21T10:00:06.000Z'
        ]
      })
    ];

    expect(selectQuickAnswerFragments(turns)).toEqual([
      'Candidate: candidate old',
      'Interviewer: interviewer middle',
      'Candidate: candidate middle',
      'Interviewer: interviewer latest',
      'Candidate: candidate latest'
    ]);
    expect(selectLatestQuickAnswerTurn(turns)?.id).toBe('candidate-live');
  });
});

describe('compact interview context', () => {
  it('envia no maximo seis turnos e remove a pergunta selecionada', () => {
    const turns = Array.from({ length: 9 }, (_, index) => turn(`turn-${index}`, `fala ${index}`));
    const selected = turns[8];
    const context = selectInterviewContextTurns(turns, selected.id);

    expect(context).toHaveLength(6);
    expect(context.map(item => item.id)).toEqual([
      'turn-2', 'turn-3', 'turn-4', 'turn-5', 'turn-6', 'turn-7'
    ]);
    expect(buildCompactInterviewTranscript(turns, selected.id)).not.toContain('fala 8');
  });

  it('ignora turnos pendentes', () => {
    const turns = [
      turn('final', 'contexto anterior'),
      turn('pending', '', { isFinal: false, pendingText: 'ainda falando' })
    ];
    expect(selectInterviewContextTurns(turns)).toEqual([turns[0]]);
  });
});

describe('filterInterviewSessions', () => {
  const session = (id: string, title: string, overrides: Partial<InterviewSession> = {}): InterviewSession => ({
    id, title, status: 'completed', updatedAt: '2026-08-18T10:00:00.000Z',
    config: { ...DEFAULT_INTERVIEW_CONFIG }, transcript: [], answers: [], ...overrides
  });

  it('combina busca, tipo e status e ignora arquivadas', () => {
    const sessions = [
      session('1', 'Daily Acme', { status: 'active', config: { ...DEFAULT_INTERVIEW_CONFIG, company: 'Acme' } }),
      session('2', 'Entrevista backend', { status: 'pending', config: { ...DEFAULT_INTERVIEW_CONFIG, mode: 'interview', role: 'Backend' } }),
      session('3', 'Antiga', { status: 'archived' })
    ];
    expect(filterInterviewSessions(sessions, { query: 'backend', mode: 'interview', status: 'pending' }).map(item => item.id)).toEqual(['2']);
    expect(filterInterviewSessions(sessions, {}).map(item => item.id)).toEqual(['1', '2']);
  });
});

describe('meeting inactivity watchdog', () => {
  const minute = 60 * 1000;

  it('warns after five silent minutes and finishes five minutes after the warning', () => {
    expect(getMeetingInactivityState(0, null, 5 * minute)).toBe('warning');
    expect(getMeetingInactivityState(0, 5 * minute, 9 * minute)).toBe('warning');
    expect(getMeetingInactivityState(0, 5 * minute, 10 * minute)).toBe('finish');
  });

  it('returns to active when speech happens after the warning', () => {
    expect(getMeetingInactivityState(6 * minute, 5 * minute, 9 * minute)).toBe('active');
  });
});
