import React, { useEffect, useRef } from 'react';
import { CircleHelp, MessageSquareReply } from 'lucide-react';
import { TranscriptTurn } from '../../types/interview';
import { sourceLabel } from '../../utils/interview';

interface InterviewTranscriptProps {
  turns: TranscriptTurn[];
  selectedTurnId: string | null;
  onSelect: (turn: TranscriptTurn) => void;
  onAnswer: (turn: TranscriptTurn) => void;
  readOnly?: boolean;
}

const MAX_LIVE_RENDERED_TURNS = 200;

const InterviewTurnRow = React.memo(({
  turn,
  selected,
  readOnly,
  onSelect,
  onAnswer
}: {
  turn: TranscriptTurn;
  selected: boolean;
  readOnly: boolean;
  onSelect: (turn: TranscriptTurn) => void;
  onAnswer: (turn: TranscriptTurn) => void;
}) => {
  const fullText = `${turn.text}${turn.pendingText}`.trim();
  const canAnswer = turn.source === 'interviewer' || turn.source === 'screen' || turn.source === 'manual';
  return (
    <div
      className={`interview-turn source-${turn.source} ${selected ? 'selected' : ''}`}
      onClick={() => !readOnly && onSelect(turn)}
    >
      <div className="interview-turn-meta">
        <span>{sourceLabel(turn.source)}</span>
        {turn.isQuestion && <CircleHelp size={12} aria-label="Pergunta detectada" />}
        <time>{new Date(turn.startedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time>
      </div>
      <div className="interview-turn-text">
        {fullText || <span className="interview-listening-text">Ouvindo...</span>}
      </div>
      {!readOnly && canAnswer && turn.isFinal && fullText && (
        <button
          type="button"
          className="interview-inline-answer"
          onClick={event => {
            event.stopPropagation();
            onAnswer(turn);
          }}
        >
          <MessageSquareReply size={13} />
          Responder
        </button>
      )}
    </div>
  );
});

export const InterviewTranscript: React.FC<InterviewTranscriptProps> = ({
  turns,
  selectedTurnId,
  onSelect,
  onAnswer,
  readOnly = false
}) => {
  const endRef = useRef<HTMLDivElement>(null);
  const visibleTurns = readOnly || turns.length <= MAX_LIVE_RENDERED_TURNS
    ? turns
    : turns.slice(-MAX_LIVE_RENDERED_TURNS);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      endRef.current?.scrollIntoView({ block: 'end' });
    });
    return () => cancelAnimationFrame(frame);
  }, [turns]);

  return (
    <div className="interview-transcript-scroll">
      {turns.length === 0 && (
        <div className="interview-empty-state">
          <span className="interview-live-dot" />
          A transcricao aparecera aqui.
        </div>
      )}
      {visibleTurns.map(turn => (
        <InterviewTurnRow
          key={turn.id}
          turn={turn}
          selected={selectedTurnId === turn.id}
          readOnly={readOnly}
          onSelect={onSelect}
          onAnswer={onAnswer}
        />
      ))}
      <div ref={endRef} />
    </div>
  );
};
