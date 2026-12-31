import React from 'react';
import { Check, LoaderCircle, Target, X } from 'lucide-react';
import type { TaskGoal } from '@kumpanya/protocol';
import { Button, IconButton } from './Button';

/** The goal a task works on, above the message box. */
export function GoalRow({
  goal,
  isRunning,
  onResume,
  onRemove,
}: {
  goal: TaskGoal;
  isRunning: boolean;
  onResume: () => void;
  onRemove: () => void;
}) {
  const { state, round, maxRounds, reason } = goal;
  const isMet = state === 'met';
  const detail =
    state === 'checking'
      ? 'Checking if it is reached…'
      : state === 'active'
        ? `Round ${round} of ${maxRounds}`
        : isMet
          ? `Reached. ${reason ?? ''}`
          : `On hold. ${reason ?? ''}`;
  return (
    <section
      aria-label="Goal"
      className="flex items-center gap-2 border-b py-1.5 pr-2 pl-4 text-[13px]"
      style={{ borderColor: 'var(--ln)' }}
    >
      <span className="shrink-0" style={{ color: isMet ? 'var(--gr)' : 'var(--ac-fg)' }}>
        {isMet ? (
          <Check size={14} strokeWidth={2} />
        ) : state === 'checking' ? (
          <LoaderCircle size={14} strokeWidth={1.7} className="kumpanya-spin" />
        ) : (
          <Target size={14} strokeWidth={1.7} />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate" style={{ color: 'var(--ink)' }} title={goal.text}>
          {goal.text}
        </p>
        <p
          className="truncate text-[12px]"
          style={{ color: state === 'held' ? 'var(--am)' : 'var(--mu)' }}
          title={reason}
        >
          {detail}
        </p>
      </div>
      {state === 'held' && !isRunning && (
        <Button size="sm" className="shrink-0" onClick={onResume}>
          Go on
        </Button>
      )}
      <IconButton
        size="sm"
        title={isMet ? 'Close' : 'Forget this goal. The current step still ends.'}
        aria-label={isMet ? 'Close the goal' : 'Forget the goal'}
        onClick={onRemove}
      >
        <X size={14} strokeWidth={1.7} />
      </IconButton>
    </section>
  );
}
