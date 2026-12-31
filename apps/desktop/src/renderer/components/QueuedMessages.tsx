import React from 'react';
import { Pencil, X, Zap } from 'lucide-react';
import { Button, IconButton } from './Button';

/** What the user can do with a message that nobody has read yet. */
export interface QueueHandlers {
  onSendNow: (messageId: string) => void;
  /** Takes the message back into the message box. */
  onEdit: (messageId: string) => void;
  onRemove: (messageId: string) => void;
}

export interface QueueRow {
  id: string;
  text: string;
  /** How it is sent, when it is not a normal message. */
  mode?: string;
  fileCount: number;
  canSendNow: boolean;
}

export const SEND_NOW_HINT = 'Stops the current step. The bot reads this first, then goes on.';

export function QueueActions({
  id,
  canSendNow,
  isRunning,
  onSendNow,
  onEdit,
  onRemove,
}: QueueHandlers & { id: string; canSendNow: boolean; isRunning: boolean }) {
  return (
    <span className="flex shrink-0 items-center gap-0.5">
      {canSendNow && (
        <Button
          variant="ghost"
          size="sm"
          title={isRunning ? SEND_NOW_HINT : 'Send this message'}
          onClick={() => onSendNow(id)}
        >
          <Zap size={12} strokeWidth={1.7} />
          <span>{isRunning ? 'Send now' : 'Send'}</span>
        </Button>
      )}
      <IconButton size="sm" title="Edit" aria-label="Edit message" onClick={() => onEdit(id)}>
        <Pencil size={12} strokeWidth={1.7} />
      </IconButton>
      <IconButton size="sm" title="Remove" aria-label="Remove message" onClick={() => onRemove(id)}>
        <X size={14} strokeWidth={1.7} />
      </IconButton>
    </span>
  );
}

/** Messages that wait until the bot is free, above the message box. */
export function QueuedMessages({
  rows,
  isRunning,
  ...handlers
}: QueueHandlers & { rows: readonly QueueRow[]; isRunning: boolean }) {
  if (rows.length === 0) return null;
  return (
    <section
      aria-label="Waiting messages"
      className="border-b px-4 pt-2 pb-1.5"
      style={{ borderColor: 'var(--ln)' }}
    >
      <p className="text-[12px]" style={{ color: isRunning ? 'var(--mu)' : 'var(--am)' }}>
        {isRunning
          ? 'Sent when the bot is done with its current work'
          : 'On hold until you send it'}
      </p>
      <ul className="max-h-[140px] overflow-y-auto">
        {rows.map((row) => (
          <li key={row.id} className="flex items-center gap-2">
            {row.mode && (
              <span className="shrink-0 text-[12px] font-medium" style={{ color: 'var(--ac-fg)' }}>
                {row.mode}
              </span>
            )}
            <span
              className="min-w-0 flex-1 truncate text-[13px]"
              style={{ color: 'var(--ink)' }}
              title={row.text}
            >
              {row.text}
            </span>
            {row.fileCount > 0 && (
              <span className="shrink-0 text-[12px]" style={{ color: 'var(--mu)' }}>
                {row.fileCount === 1 ? '1 file' : `${row.fileCount} files`}
              </span>
            )}
            <QueueActions id={row.id} canSendNow={row.canSendNow} isRunning={isRunning} {...handlers} />
          </li>
        ))}
      </ul>
    </section>
  );
}
