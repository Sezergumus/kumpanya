import React, { useEffect, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { CircleDot, LoaderCircle } from 'lucide-react';
import type { Issue } from '@kumpanya/protocol';
import { formatCompactAge } from '../lib/time';

/** Open issues of the project. Picking one writes it into the message box. */
export function IssuePicker({
  onLoad,
  onPick,
  onClose,
}: {
  onLoad: () => Promise<Issue[]>;
  /** Rejects when GitHub does not give the issue. */
  onPick: (issue: Issue) => Promise<void>;
  onClose: () => void;
}) {
  const titleId = useId();
  const [issues, setIssues] = useState<Issue[] | null>(null);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  const [picking, setPicking] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const explain = (err: unknown) => setError(err instanceof Error ? err.message : 'GitHub did not answer.');

  useEffect(() => {
    let active = true;
    onLoad().then(
      (list) => active && setIssues(list),
      (err) => active && explain(err),
    );
    return () => {
      active = false;
    };
    // Asked once for each time it opens.
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const found = (issues ?? []).filter((issue) => {
    const text = `#${issue.number} ${issue.title} ${issue.labels.join(' ')}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });

  const pick = async (issue: Issue | undefined) => {
    if (!issue || picking !== null) return;
    setPicking(issue.number);
    setError(null);
    try {
      await onPick(issue);
    } catch (err) {
      explain(err);
      setPicking(null);
    }
  };

  const status = error ? null : !issues ? 'Asking GitHub…' : found.length > 0 ? null : 'No open issues found.';

  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex items-start justify-center p-4 pt-[12vh]"
      style={{ backgroundColor: 'var(--backdrop)' }}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="kumpanya-modal flex max-h-[70vh] w-full max-w-[560px] flex-col rounded-[12px] border"
        style={{
          backgroundColor: 'var(--bg)',
          borderColor: 'var(--l2)',
          color: 'var(--ink)',
          boxShadow: 'var(--shadow-modal)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id={titleId} className="sr-only">
          Start from a GitHub issue
        </h2>
        <input
          type="text"
          autoFocus
          aria-label="Search issues"
          placeholder="Search open issues"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setSelected(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              const step = e.key === 'ArrowDown' ? 1 : -1;
              setSelected((prev) => Math.max(0, Math.min(found.length - 1, prev + step)));
            } else if (e.key === 'Enter') {
              e.preventDefault();
              void pick(found[selected]);
            }
          }}
          className="h-[46px] w-full shrink-0 border-b bg-transparent px-4 text-[14px] outline-none placeholder:text-[var(--fa)]"
          style={{ borderColor: 'var(--ln)' }}
        />
        <div className="min-h-0 overflow-y-auto p-1.5">
          {error && (
            <p role="alert" className="px-2.5 py-2 text-[13px] break-words" style={{ color: 'var(--rd)' }}>
              {error}
            </p>
          )}
          {status && (
            <p className="px-2.5 py-2 text-[13px]" style={{ color: 'var(--fa)' }}>
              {status}
            </p>
          )}
          {found.map((issue, index) => (
            <button
              key={issue.number}
              ref={(el) => {
                if (index === selected) el?.scrollIntoView({ block: 'nearest' });
              }}
              type="button"
              disabled={picking !== null}
              onMouseMove={() => setSelected(index)}
              onClick={() => void pick(issue)}
              className={`flex w-full items-center gap-2.5 rounded-[7px] px-2.5 py-[7px] text-left text-[13.5px] ${
                index === selected ? 'bg-[var(--hv)]' : ''
              }`}
            >
              {picking === issue.number ? (
                <LoaderCircle size={14} strokeWidth={1.8} className="kumpanya-spin shrink-0" />
              ) : (
                <CircleDot size={14} strokeWidth={1.7} className="shrink-0" style={{ color: 'var(--gr)' }} />
              )}
              <span className="min-w-0 flex-1 truncate">{issue.title}</span>
              {issue.labels[0] && (
                <span className="max-w-[120px] shrink-0 truncate text-[12px]" style={{ color: 'var(--mu)' }}>
                  {issue.labels[0]}
                </span>
              )}
              <span className="tabular-nums shrink-0 text-[12px]" style={{ color: 'var(--fa)' }}>
                #{issue.number} · {formatCompactAge(issue.updatedAt)}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}
