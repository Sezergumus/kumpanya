import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, ShieldCheck } from 'lucide-react';
import {
  PROVIDER_LABELS,
  PROVIDER_ORDER,
  type DetectedCli,
  type ProviderId,
  type Task,
} from '@kumpanya/protocol';
import { anchorRect } from '../lib/anchorRect';
import { Button, IconButton } from './Button';
import { ProviderIcon } from './ProviderIcon';

export type RunReview = (reviewer: ProviderId, includeTests: boolean) => void;

interface ReviewMenuProps {
  task: Task;
  clis: DetectedCli[];
  running: boolean;
  onRun: RunReview;
  /** Shows only an arrow, for use next to a row that already says "AI review". */
  compact?: boolean;
}

/** Button that picks which CLI reviews the changes. */
export function ReviewMenu({ task, clis, running, onRun, compact = false }: ReviewMenuProps) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; right: number; width: number } | null>(null);
  const [includeTests, setIncludeTests] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const disabled = running || task.status === 'running';
  const orderedReviewers = [...PROVIDER_ORDER.filter((id) => id !== task.provider), task.provider];

  useEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return;
    const updatePosition = () => {
      const el = buttonRef.current;
      if (!el) return;
      const rect = anchorRect(el);
      const vw = window.innerWidth;
      const width = Math.min(256, vw - 20);
      const right = Math.max(10, Math.min(vw - rect.right, vw - width - 10));
      setPos({ top: rect.bottom + 6, right, width });
    };
    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open]);

  const trigger = {
    ref: buttonRef,
    disabled,
    'aria-expanded': open,
    title: 'Choose a CLI to review the changes',
    onClick: () => setOpen((v) => !v),
  };

  return (
    <>
      {compact ? (
        <IconButton size="sm" className="-mr-[5px]" aria-label="Choose a reviewer" {...trigger}>
          <ChevronDown size={14} strokeWidth={1.7} />
        </IconButton>
      ) : (
        <Button variant="secondary" size="sm" {...trigger}>
          <ShieldCheck size={14} strokeWidth={1.7} />
          <span>{running ? 'Reviewing…' : 'AI review'}</span>
        </Button>
      )}

      {open &&
        pos &&
        createPortal(
          <>
            <div className="fixed inset-0 z-[70]" onClick={() => setOpen(false)} />
            <div
              className="kumpanya-popover fixed z-[80] rounded-[12px] border p-1.5"
              style={
                {
                  top: `${pos.top}px`,
                  right: `${pos.right}px`,
                  width: `${pos.width}px`,
                  backgroundColor: 'var(--in)',
                  borderColor: 'var(--l2)',
                  boxShadow: 'var(--shadow-popover)',
                } as React.CSSProperties
              }
            >
              <div
                className="px-2.5 pt-1 pb-1.5 text-[12px] font-medium"
                style={{ color: 'var(--mu)' }}
              >
                Review with another CLI
              </div>

              <div className="space-y-0.5">
                {orderedReviewers.map((id) => {
                  const cli = clis.find((c) => c.id === id);
                  const installed = Boolean(cli?.installed);
                  const isAuthor = id === task.provider;
                  return (
                    <button
                      key={id}
                      type="button"
                      disabled={!installed}
                      onClick={() => {
                        setOpen(false);
                        onRun(id, includeTests);
                      }}
                      className="flex w-full items-center justify-between rounded-[8px] px-2.5 py-1.5 text-left text-[13px] hover:bg-[var(--hv)] disabled:cursor-not-allowed disabled:opacity-45"
                      style={{ color: isAuthor ? 'var(--mu)' : 'var(--ink)' }}
                    >
                      <span className="flex items-center gap-2">
                        <ProviderIcon provider={id} size={14} decorative />
                        <span className={!isAuthor && installed ? 'font-medium' : ''}>
                          {PROVIDER_LABELS[id]}
                        </span>
                      </span>
                      <span className="text-[12px]" style={{ color: 'var(--fa)' }}>
                        {!installed ? 'Missing' : isAuthor ? 'Author' : 'Independent'}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div
                className="mt-1.5 border-t pt-1.5"
                style={{ borderColor: 'var(--ln)' }}
              >
                <button
                  type="button"
                  onClick={() => setIncludeTests((v) => !v)}
                  className="flex w-full items-center justify-between rounded-[8px] px-2.5 py-1.5 text-[12px] hover:bg-[var(--hv)]"
                  style={{ color: 'var(--mu)' }}
                >
                  <span>{includeTests ? 'Diff + run tests' : 'Uncommitted diff only'}</span>
                  <span
                    className="inline-flex h-4 w-4 items-center justify-center rounded-[4px] border"
                    style={{
                      borderColor: includeTests ? 'var(--ac)' : 'var(--l2)',
                      backgroundColor: includeTests ? 'var(--ac)' : 'transparent',
                      color: 'var(--ac-on)',
                    }}
                  >
                    {includeTests && <Check size={12} strokeWidth={2.5} />}
                  </span>
                </button>
              </div>
            </div>
          </>,
          document.body,
        )}
    </>
  );
}
