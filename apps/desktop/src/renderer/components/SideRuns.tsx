import React, { useState } from 'react';
import { ChevronDown, ChevronRight, FoldVertical, LoaderCircle, MessageCircleQuestion, Square } from 'lucide-react';
import { getFinalText, type AgentEvent, type RunRecord } from '@kumpanya/protocol';
import { MarkdownProse } from '../lib/markdown';
import { IconButton } from './Button';
import { Collapse } from './Collapse';

const Spinner = () => (
  <LoaderCircle size={14} strokeWidth={1.7} className="kumpanya-spin shrink-0" style={{ color: 'var(--ac-fg)' }} />
);

function findError(events: readonly AgentEvent[]): string {
  const error = events.findLast((e) => e.type === 'error');
  return error?.type === 'error' ? error.message : '';
}

/** A question on the side with its answer. The conversation goes on around it. */
export function SideQuestion({
  run,
  events,
  onStop,
}: {
  run: RunRecord;
  events: readonly AgentEvent[];
  onStop: () => void;
}) {
  const answer = getFinalText(events);
  const isRunning = run.status === 'running';
  return (
    <aside
      aria-label="Question on the side"
      className="mb-7 rounded-[12px] border px-4 py-2.5 last:mb-2"
      style={{ borderColor: 'var(--ln)', backgroundColor: 'var(--pn)' }}
    >
      <div className="flex min-h-6 items-center gap-2 text-[12px]" style={{ color: 'var(--mu)' }}>
        <MessageCircleQuestion size={14} strokeWidth={1.7} className="shrink-0" />
        <span className="flex-1">By the way</span>
        {isRunning && (
          <IconButton size="sm" title="Stop" aria-label="Stop this answer" onClick={onStop}>
            <Square size={10} fill="currentColor" strokeWidth={0} />
          </IconButton>
        )}
      </div>
      <p className="mt-0.5 text-[14px] leading-[1.55] font-medium whitespace-pre-wrap" style={{ color: 'var(--ink)' }}>
        {run.prompt}
      </p>
      {answer && (
        <div className="mt-1.5 text-[14px] leading-[1.6]" style={{ color: 'var(--ink)' }}>
          <MarkdownProse content={answer} folds />
        </div>
      )}
      {isRunning ? (
        <p className="mt-1.5 flex items-center gap-2 text-[13px]" style={{ color: 'var(--mu)' }}>
          <Spinner />
          Looking…
        </p>
      ) : (
        run.status !== 'success' && (
          <p className="mt-1.5 text-[13px]" style={{ color: run.status === 'error' ? 'var(--rd)' : 'var(--am)' }}>
            {run.status === 'error' ? `No answer. ${findError(events)}` : 'Stopped'}
          </p>
        )
      )}
    </aside>
  );
}

/** The place where a summary took over from the messages above it. */
export function CompactRow({ run, events }: { run: RunRecord; events: readonly AgentEvent[] }) {
  const [open, setOpen] = useState(false);
  const isDone = run.status === 'success';
  const label = {
    running: 'Summarizing the conversation…',
    success: 'Conversation summarized',
    error: `The summary failed, nothing changed. ${findError(events)}`,
    cancelled: 'Summary stopped, nothing changed',
  }[run.status];
  return (
    <div className={`mb-7 last:mb-2 ${run.undone ? 'opacity-50' : ''}`}>
      <div className="flex items-center gap-3">
        <span className="h-px flex-1" style={{ backgroundColor: 'var(--l2)' }} />
        <button
          type="button"
          disabled={!isDone}
          aria-expanded={isDone ? open : undefined}
          title={isDone ? 'The bot goes on with this summary. Your messages stay here.' : undefined}
          onClick={() => setOpen((v) => !v)}
          className="flex h-7 max-w-[80%] items-center gap-1.5 rounded-[6px] px-1.5 text-[13px] enabled:hover:bg-[var(--hv)] enabled:hover:text-[var(--ink)]"
          style={{ color: run.status === 'error' ? 'var(--rd)' : 'var(--mu)' }}
        >
          {run.status === 'running' ? <Spinner /> : <FoldVertical size={14} strokeWidth={1.7} className="shrink-0" />}
          <span className="truncate">{label}</span>
          {isDone && (open ? <ChevronDown size={14} strokeWidth={1.7} /> : <ChevronRight size={14} strokeWidth={1.7} />)}
        </button>
        <span className="h-px flex-1" style={{ backgroundColor: 'var(--l2)' }} />
      </div>
      <Collapse open={open && isDone}>
        <div
          className="mt-2 rounded-[8px] border px-4 py-2 text-[14px] leading-[1.6]"
          style={{ borderColor: 'var(--ln)', backgroundColor: 'var(--pn)', color: 'var(--ink)' }}
        >
          <MarkdownProse content={getFinalText(events)} folds />
        </div>
      </Collapse>
    </div>
  );
}
