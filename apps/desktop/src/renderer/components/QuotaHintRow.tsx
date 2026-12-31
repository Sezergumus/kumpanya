import React, { useState } from 'react';
import { Gauge, X } from 'lucide-react';
import {
  PROVIDER_SHORT_LABELS,
  type CliUsageSummary,
  type DetectedCli,
  type ProviderId,
} from '@kumpanya/protocol';
import { getQuotaHint } from '../lib/quota';
import { Button, IconButton } from './Button';

/** Hints the user closed. They come back with the next limit or the next start of the app. */
const closed = new Set<string>();

export function formatReset(iso: string | undefined): string {
  const ms = iso ? Date.parse(iso) : Number.NaN;
  if (!Number.isFinite(ms)) return '';
  const isSoon = ms - Date.now() < 86_400_000;
  return ` until ${new Date(ms).toLocaleString(
    undefined,
    isSoon ? { hour: '2-digit', minute: '2-digit' } : { weekday: 'long' },
  )}`;
}

/** Suggests another CLI above the message box when the chosen one is nearly used up. */
export function QuotaHintRow({
  provider,
  model,
  usage,
  clis,
  hasHistory,
  onSwitch,
  className = '',
}: {
  provider: ProviderId;
  model?: string;
  usage: readonly CliUsageSummary[];
  clis: readonly DetectedCli[];
  /** The other CLI has to be told what was said so far. */
  hasHistory: boolean;
  onSwitch: (provider: ProviderId) => void;
  className?: string;
}) {
  const [, setClosedCount] = useState(0);
  const hint = getQuotaHint(provider, model, usage, clis);
  if (!hint || closed.has(hint.id)) return null;
  const name = PROVIDER_SHORT_LABELS[hint.provider];
  const other = PROVIDER_SHORT_LABELS[hint.other];

  return (
    <div
      role="note"
      className={`kumpanya-glass flex items-center gap-2.5 rounded-[8px] py-1 pr-1 pl-3 text-[13px] ${className}`}
      style={{ color: 'var(--mu)' }}
    >
      <Gauge size={14} strokeWidth={1.7} className="shrink-0" style={{ color: 'var(--am)' }} />
      <span className="min-w-0 flex-1">
        {hint.left > 0 ? `${name} has ${hint.left}% left` : `${name} is used up`}
        {formatReset(hint.resetsAt)}. {other} has {hint.otherLeft}%
        {hasHistory ? ' and gets the conversation.' : '.'}
      </span>
      <Button size="sm" className="shrink-0" onClick={() => onSwitch(hint.other)}>
        Use {other}
      </Button>
      <IconButton
        size="sm"
        title="Stay with this one"
        aria-label={`Stay with ${name}`}
        onClick={() => {
          closed.add(hint.id);
          setClosedCount((count) => count + 1);
        }}
      >
        <X size={14} strokeWidth={1.7} />
      </IconButton>
    </div>
  );
}
