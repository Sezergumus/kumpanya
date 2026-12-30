import React, { useEffect, useState } from 'react';
import { AlertTriangle, Check, CircleAlert, CircleCheck, Info, X } from 'lucide-react';
import { IconButton } from './Button';

export type MessageTone = 'success' | 'error' | 'info';

/**
 * Says what happened. The place follows from the kind: success and info go to the header, errors to
 * the message box. With a `taskId` that is not on screen, the message becomes a corner card.
 */
export type Notify = (message: string, tone?: MessageTone, taskId?: string) => void;

export interface HeaderMessage {
  id: number;
  message: string;
  tone: 'success' | 'info';
}

export interface NewsCard {
  id: number;
  title: string;
  body: string;
  tone: MessageTone;
  target: { taskId: string } | { planId: string } | { projectId: string; commitHash: string };
}

const HEADER_MS = 4000;
const CARD_MS = 10_000;
/** Must match the transition of .kumpanya-news. */
const LEAVE_MS = 180;

/** A short line in the header, in the place of the project name. */
export function HeaderLine({ message, onDone }: { message: HeaderMessage; onDone: () => void }) {
  const { id, tone } = message;
  useEffect(() => {
    const timer = window.setTimeout(onDone, HEADER_MS);
    return () => window.clearTimeout(timer);
  }, [id, onDone]);

  const Icon = tone === 'success' ? Check : Info;
  return (
    <span
      key={id}
      role="status"
      title={message.message}
      className="kumpanya-message-in flex min-w-0 max-w-[60%] shrink-0 items-center gap-[5px] text-[13px]"
      style={{ color: tone === 'success' ? 'var(--gr)' : 'var(--mu)' }}
    >
      <Icon size={15} strokeWidth={1.8} className="shrink-0" />
      <span className="truncate">{message.message}</span>
    </span>
  );
}

/**
 * What went wrong. It stays until it is closed. By default it is tucked behind the box below it;
 * `standalone` is for screens without a message box.
 */
export function ErrorStrip({
  message,
  onClose,
  standalone = false,
  className = '',
}: {
  message: string;
  onClose: () => void;
  standalone?: boolean;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={`kumpanya-message-in flex shrink-0 items-start gap-2 text-[12.5px] leading-[1.45] ${
        standalone ? 'border-t px-4 py-2' : '-mb-2.5 rounded-t-[11px] border border-b-0 px-3 pt-[7px] pb-[17px]'
      } ${className}`}
      style={{ backgroundColor: 'var(--sd)', borderColor: 'var(--ln)', color: 'var(--ink)' }}
    >
      <CircleAlert
        size={15}
        strokeWidth={1.8}
        className="mt-[3.5px] shrink-0"
        style={{ color: 'var(--rd)' }}
      />
      <span className="max-h-[110px] min-w-0 flex-1 overflow-y-auto py-0.5 whitespace-pre-wrap [overflow-wrap:anywhere]">
        {message}
      </span>
      <IconButton size="sm" className="-my-px" title="Close" aria-label="Close error" onClick={onClose}>
        <X size={13} strokeWidth={1.8} />
      </IconButton>
    </div>
  );
}

const CARD_ICONS = {
  success: { Icon: CircleCheck, color: 'var(--gr)' },
  info: { Icon: AlertTriangle, color: 'var(--am)' },
  error: { Icon: CircleAlert, color: 'var(--rd)' },
} as const;

function News({
  card,
  onOpen,
  onRemove,
}: {
  card: NewsCard;
  onOpen: (card: NewsCard) => void;
  onRemove: (id: number) => void;
}) {
  const [held, setHeld] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const { Icon, color } = CARD_ICONS[card.tone];

  useEffect(() => {
    if (held || leaving) return;
    const timer = window.setTimeout(() => setLeaving(true), CARD_MS);
    return () => window.clearTimeout(timer);
  }, [held, leaving]);

  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(() => onRemove(card.id), LEAVE_MS);
    return () => window.clearTimeout(timer);
  }, [leaving, onRemove, card.id]);

  return (
    <div
      role="status"
      data-leaving={leaving || undefined}
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      className="kumpanya-news pointer-events-auto relative w-[270px] rounded-[11px] border"
      style={{
        backgroundColor: 'var(--in)',
        borderColor: 'var(--l2)',
        boxShadow: 'var(--shadow-popover)',
      }}
    >
      <button
        type="button"
        onClick={() => onOpen(card)}
        className="block w-full rounded-[10px] px-[13px] py-[11px] text-left text-[13px] transition-colors hover:bg-[var(--hv)]"
      >
        <span className="flex items-center gap-2 pr-6">
          <Icon size={15} strokeWidth={1.8} className="shrink-0" style={{ color }} />
          <span className="truncate font-[550]" style={{ color: 'var(--ink)' }}>
            {card.title}
          </span>
        </span>
        <span
          className="mt-0.5 line-clamp-3 pl-[23px] text-[12.5px] [overflow-wrap:anywhere]"
          style={{ color: 'var(--mu)' }}
        >
          {card.body}
        </span>
      </button>
      <IconButton
        size="sm"
        className="!absolute top-[8px] right-[8px]"
        title="Close"
        aria-label="Close message"
        onClick={() => setLeaving(true)}
      >
        <X size={13} strokeWidth={1.8} />
      </IconButton>
    </div>
  );
}

/** News from tasks that are not on screen. */
export function NewsCards({
  cards,
  onOpen,
  onRemove,
}: {
  cards: NewsCard[];
  onOpen: (card: NewsCard) => void;
  onRemove: (id: number) => void;
}) {
  if (cards.length === 0) return null;
  return (
    <div className="kumpanya-news-stack pointer-events-none fixed z-40 flex flex-col gap-2">
      {cards.map((card) => (
        <News key={card.id} card={card} onOpen={onOpen} onRemove={onRemove} />
      ))}
    </div>
  );
}
