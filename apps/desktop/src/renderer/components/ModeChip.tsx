import React from 'react';
import { GitFork, Layers, ListTodo, MessageCircleQuestion, Target, X } from 'lucide-react';
import { MAX_VERSIONS } from '@kumpanya/protocol';
import { getModeLabel, type ComposerMode } from '../lib/commands';

export function ModeIcon({ mode, size = 14 }: { mode: ComposerMode; size?: number }) {
  const Icon = {
    orchestrate: Layers,
    btw: MessageCircleQuestion,
    plan: ListTodo,
    versions: GitFork,
    goal: Target,
  }[mode.name];
  return <Icon size={size} strokeWidth={1.7} className="shrink-0" />;
}

/** Says how the next message is sent. */
export function ModeChip({
  mode,
  onChange,
}: {
  mode: ComposerMode;
  onChange: (mode: ComposerMode | null) => void;
}) {
  const label = getModeLabel(mode);
  const content = (
    <>
      <ModeIcon mode={mode} />
      <span className="@max-[440px]:sr-only">{label}</span>
    </>
  );
  return (
    <span
      className="inline-flex h-7 shrink-0 items-center rounded-[8px] text-[13px] font-medium whitespace-nowrap"
      style={{ color: 'var(--ac-fg)', backgroundColor: 'var(--accent-soft)' }}
    >
      {mode.name === 'versions' ? (
        <button
          type="button"
          title="Change the number"
          onClick={() => onChange({ ...mode, count: mode.count >= MAX_VERSIONS ? 2 : mode.count + 1 })}
          className="kumpanya-press inline-flex h-7 items-center gap-1.5 rounded-l-[8px] pl-2"
        >
          {content}
        </button>
      ) : (
        <span className="inline-flex items-center gap-1.5 pl-2">{content}</span>
      )}
      <button
        type="button"
        aria-label={`Remove ${label}`}
        title="Back to a normal message"
        onClick={() => onChange(null)}
        className="kumpanya-press grid h-7 w-7 place-items-center rounded-r-[8px]"
      >
        <X size={12} strokeWidth={1.7} />
      </button>
    </span>
  );
}
