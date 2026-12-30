import React, { useState } from 'react';
import { Button } from './Button';

/** The answers a bot suggests to its question, the first one being its own favorite. */
export function QuestionAnswers({
  options,
  onAnswer,
  onWrite,
}: {
  options: readonly string[];
  /** Resolves to false when the answer could not be sent. */
  onAnswer: (text: string) => Promise<boolean>;
  /** Opens the place to write another answer. Left out when that is already in view. */
  onWrite?: () => void;
}) {
  const [sending, setSending] = useState(false);
  const answer = async (text: string) => {
    setSending(true);
    await onAnswer(text);
    setSending(false);
  };
  if (options.length === 0 && !onWrite) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((option, idx) => (
        <Button
          key={option}
          size="sm"
          variant={idx === 0 ? 'primary' : 'secondary'}
          disabled={sending}
          onClick={() => void answer(option)}
        >
          {option}
        </Button>
      ))}
      {onWrite && (
        <Button size="sm" disabled={sending} onClick={onWrite}>
          {options.length > 0 ? 'Write' : 'Write an answer'}
        </Button>
      )}
    </div>
  );
}
