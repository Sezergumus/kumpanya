import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Gauge, RefreshCw, X } from 'lucide-react';
import {
  PROVIDER_LABELS,
  PROVIDER_ORDER,
  type CliQuotaWindow,
  type CliUsageMetrics,
  type CliUsageSummary,
} from '@pergel/protocol';

interface UsagePopoverProps {
  usage: CliUsageSummary[];
  loading: boolean;
  onRefresh: () => void;
}

interface PopoverPos {
  left: number;
  bottom: number;
  width: number;
}

const POPOVER_MARGIN = 12;
const POPOVER_GAP = 8;

function formatRelativeTime(iso: string | undefined): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  const diffSec = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function formatResetCountdown(iso: string | undefined, windowReset?: boolean): string | null {
  if (!iso) return null;
  if (windowReset) return 'Reset';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  const diffMs = ms - Date.now();
  if (diffMs <= 0) return 'Reset';
  const totalMins = Math.ceil(diffMs / 60_000);
  if (totalMins < 60) return `Resets in ${totalMins}m`;
  const hours = Math.floor(totalMins / 60);
  const remMins = totalMins % 60;
  if (hours < 24) {
    return remMins > 0 ? `Resets in ${hours}h ${remMins}m` : `Resets in ${hours}h`;
  }
  const date = new Date(ms);
  return `Resets ${date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
}

function formatCompactNumber(value: number): string {
  if (value >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(value >= 100_000_000 ? 0 : 1)}M`;
  }
  if (value >= 1_000) {
    return `${(value / 1_000).toFixed(value >= 100_000 ? 0 : 1)}k`;
  }
  return String(Math.round(value));
}

function formatMetricsSummary(metrics: CliUsageMetrics): string {
  const parts: string[] = [metrics.periodLabel];
  if (metrics.requests !== undefined) {
    parts.push(`${formatCompactNumber(metrics.requests)} req`);
  } else if (metrics.sessions !== undefined) {
    parts.push(`${formatCompactNumber(metrics.sessions)} sessions`);
  }
  if (metrics.totalTokens !== undefined && metrics.totalTokens > 0) {
    parts.push(`${formatCompactNumber(metrics.totalTokens)} tokens`);
  }
  if (metrics.aiCredits !== undefined && metrics.aiCredits > 0) {
    parts.push(`${metrics.aiCredits.toFixed(2)} AIC`);
  }
  if (metrics.costUsd !== undefined && metrics.costUsd > 0) {
    parts.push(`$${metrics.costUsd.toFixed(2)}`);
  }
  return parts.join(' · ');
}

function barColor(usedPercent: number): string {
  if (usedPercent >= 90) return 'var(--status-error)';
  if (usedPercent >= 75) return 'var(--status-waiting)';
  return 'var(--accent)';
}

function QuotaBarRow({ window }: { window: CliQuotaWindow }) {
  const resetText = formatResetCountdown(window.resetsAt, window.windowReset);
  const clampedUsed = Math.max(0, Math.min(100, window.usedPercent));
  const rightText = window.windowReset
    ? 'Window reset'
    : `${Number.isInteger(window.remainingPercent) ? window.remainingPercent : window.remainingPercent.toFixed(1)}% left`;

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2 text-[11.5px]">
        <span style={{ color: 'var(--text-secondary)' }}>{window.label}</span>
        <span
          className="tabular-nums font-medium"
          style={{
            color: window.windowReset
              ? 'var(--status-verified)'
              : clampedUsed >= 90
                ? 'var(--status-error)'
                : clampedUsed >= 75
                  ? 'var(--status-waiting)'
                  : 'var(--text-primary)',
          }}
        >
          {rightText}
        </span>
      </div>
      <div
        className="h-[4px] w-full overflow-hidden rounded-full"
        style={{ backgroundColor: 'var(--bg-subtle)' }}
      >
        <div
          className="h-full rounded-full"
          style={{
            width: `${clampedUsed}%`,
            backgroundColor: barColor(clampedUsed),
            transition: 'width 200ms var(--ease-out)',
          }}
        />
      </div>
      {resetText && (
        <div className="tabular-nums text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
          {resetText}
        </div>
      )}
    </div>
  );
}

export function UsagePopover({ usage, loading, onRefresh }: UsagePopoverProps) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<PopoverPos | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const warningTone = useMemo<'error' | 'waiting' | null>(() => {
    let maxUsed = 0;
    for (const item of usage) {
      for (const w of item.windows) {
        if (w.windowReset) continue;
        if (w.usedPercent > maxUsed) maxUsed = w.usedPercent;
      }
    }
    if (maxUsed >= 90) return 'error';
    if (maxUsed >= 75) return 'waiting';
    return null;
  }, [usage]);

  useEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return;
    const updatePosition = () => {
      const el = triggerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const width = Math.min(368, vw - POPOVER_MARGIN * 2);
      const left = Math.max(
        POPOVER_MARGIN,
        Math.min(rect.left, vw - width - POPOVER_MARGIN),
      );
      const bottom = Math.max(POPOVER_MARGIN, vh - rect.top + POPOVER_GAP);
      setPos({ left, bottom, width });
    };
    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open]);

  const byProvider = useMemo(() => {
    const map = new Map<string, CliUsageSummary>();
    for (const entry of usage) {
      map.set(entry.provider, entry);
    }
    return map;
  }, [usage]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        title="CLI usage & quotas"
        aria-label="CLI usage & quotas"
        className="pergel-press relative inline-flex h-7 w-7 items-center justify-center rounded-[6px] hover:bg-[var(--bg-hover)]"
        style={{ color: open ? 'var(--text-primary)' : 'var(--text-secondary)' }}
      >
        <Gauge size={14} strokeWidth={1.6} />
        {warningTone && (
          <span
            className="absolute top-1 right-1 inline-block h-[6px] w-[6px] rounded-full"
            style={{
              backgroundColor:
                warningTone === 'error' ? 'var(--status-error)' : 'var(--status-waiting)',
            }}
          />
        )}
      </button>

      {open &&
        pos &&
        createPortal(
          <>
            <div className="fixed inset-0 z-[70]" onClick={() => setOpen(false)} />
            <div
              className="pergel-popover-up fixed z-[80] overflow-hidden rounded-[10px] border"
              style={
                {
                  left: `${pos.left}px`,
                  bottom: `${pos.bottom}px`,
                  width: `${pos.width}px`,
                  '--popover-origin': 'bottom left',
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border)',
                  boxShadow: 'var(--shadow-popover)',
                } as React.CSSProperties
              }
            >
              <div
                className="flex items-center justify-between gap-2 border-b px-3.5 py-2.5"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <span
                  className="text-[12.5px] font-semibold"
                  style={{ color: 'var(--text-primary)' }}
                >
                  CLI usage &amp; quotas
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={loading}
                    onClick={onRefresh}
                    className="pergel-press inline-flex h-6 items-center gap-1 rounded-[5px] border px-2 text-[11px] hover:bg-[var(--bg-hover)] disabled:opacity-50"
                    style={{
                      borderColor: 'var(--border)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <RefreshCw
                      size={10.5}
                      strokeWidth={1.6}
                      className={loading ? 'animate-spin' : ''}
                    />
                    <span>Refresh</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    aria-label="Close usage panel"
                    className="pergel-press inline-flex h-6 w-6 items-center justify-center rounded-[5px] hover:bg-[var(--bg-hover)]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <X size={12.5} strokeWidth={1.6} />
                  </button>
                </div>
              </div>

              <div className="max-h-[min(460px,calc(100vh-110px))] divide-y overflow-y-auto px-3.5 py-1">
                {PROVIDER_ORDER.map((id) => {
                  const entry = byProvider.get(id);
                  const updated = formatRelativeTime(entry?.updatedAt);

                  return (
                    <div
                      key={id}
                      className="space-y-2 py-3"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span
                            className="text-[12.5px] font-semibold"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            {PROVIDER_LABELS[id]}
                          </span>
                          {entry?.plan && (
                            <span
                              className="rounded-[4px] px-1.5 py-0.5 text-[10px] font-medium"
                              style={{
                                backgroundColor: 'var(--bg-subtle)',
                                color: 'var(--text-secondary)',
                              }}
                            >
                              {entry.plan}
                            </span>
                          )}
                        </div>
                        {updated && (
                          <span
                            className="tabular-nums shrink-0 text-[10.5px]"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {updated}
                          </span>
                        )}
                      </div>

                      {!entry ? (
                        <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                          {loading ? 'Loading local usage…' : 'No local usage data'}
                        </div>
                      ) : (
                        <>
                          {entry.windows.length > 0 && (
                            <div className="space-y-2">
                              {entry.windows.map((w) => (
                                <QuotaBarRow key={w.id} window={w} />
                              ))}
                            </div>
                          )}

                          {entry.metrics && (
                            <div
                              className="tabular-nums text-[11.5px]"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              {formatMetricsSummary(entry.metrics)}
                            </div>
                          )}

                          {entry.note && (
                            <div
                              className="text-[11px] leading-[1.4]"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              {entry.note}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </>,
          document.body,
        )}
    </>
  );
}
