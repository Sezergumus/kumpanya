import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { RefreshCw } from 'lucide-react';
import {
  PROVIDER_LABELS,
  PROVIDER_ORDER,
  PROVIDER_SHORT_LABELS,
  type CliQuotaWindow,
  type CliUsageSummary,
  type ProviderId,
} from '@pergel/protocol';
import { IconButton } from './Button';
import { ProviderIcon } from './ProviderIcon';

export interface UsageBarProps {
  usage: CliUsageSummary[];
  loading: boolean;
  onRefresh: () => void;
}

interface PopoverPos {
  left: number;
  bottom: number;
  width: number;
}

const POPOVER_MARGIN = 10;
const POPOVER_GAP = 6;

function formatRelativeAge(iso: string | undefined): string | null {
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

function formatResetText(iso: string | undefined, windowReset?: boolean): string {
  if (windowReset) return 'Reset';
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const diffMs = ms - Date.now();
  if (diffMs <= 0) return 'Reset';
  const totalMins = Math.ceil(diffMs / 60_000);
  if (totalMins < 60) return `in ${totalMins}m`;
  const hours = Math.floor(totalMins / 60);
  const remMins = totalMins % 60;
  if (hours < 24) {
    return remMins > 0 ? `in ${hours}h ${remMins}m` : `in ${hours}h`;
  }
  const date = new Date(ms);
  const dayDiff = Math.floor(diffMs / 86_400_000);
  if (dayDiff < 7) {
    return `on ${date.toLocaleDateString(undefined, { weekday: 'long' })}`;
  }
  return `on ${date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
}

function formatPercent(value: number): string {
  const clamped = Math.max(0, Math.min(100, value));
  return Number.isInteger(clamped) ? `${clamped}%` : `${Math.round(clamped)}%`;
}

const ACCESSIBLE_PROVIDER_NAMES: Record<ProviderId, string> = {
  claude: 'Claude',
  codex: 'Codex',
  agy: 'Antigravity',
  opencode: 'OpenCode',
  copilot: 'Copilot',
};

function getLowestRemainingWindow(windows: readonly CliQuotaWindow[]): number {
  let lowest = 100;
  for (const w of windows) {
    const remaining = w.windowReset ? 100 : w.remainingPercent;
    if (remaining < lowest) {
      lowest = remaining;
    }
  }
  return Math.max(0, Math.min(100, Math.round(lowest)));
}

function formatProviderList(ids: readonly ProviderId[]): string {
  const names = ids.map((id) => PROVIDER_SHORT_LABELS[id]);
  if (names.length === 0) return '';
  if (names.length === 1) return `${names[0]} does not report a limit.`;
  if (names.length === 2) return `${names[0]} and ${names[1]} do not report a limit.`;
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]} do not report a limit.`;
}

export function UsageBar({ usage, loading, onRefresh }: UsageBarProps) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<PopoverPos | null>(null);
  const barRef = useRef<HTMLDivElement>(null);

  const providersWithWindows = useMemo(() => {
    const byProvider = new Map<ProviderId, CliUsageSummary>();
    for (const entry of usage) byProvider.set(entry.provider, entry);

    const active: Array<{
      id: ProviderId;
      summary: CliUsageSummary;
      lowest: number;
    }> = [];
    const withoutWindows: ProviderId[] = [];

    for (const id of PROVIDER_ORDER) {
      const entry = byProvider.get(id);
      if (entry && entry.windows.length > 0) {
        active.push({
          id,
          summary: entry,
          lowest: getLowestRemainingWindow(entry.windows),
        });
      } else {
        withoutWindows.push(id);
      }
    }

    return { active, withoutWindows };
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
      const el = barRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const width = Math.min(392, vw - POPOVER_MARGIN * 2);
      const left = POPOVER_MARGIN;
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

  // If no provider reports quota windows, keep the slim bar empty or hidden?
  // Keep a minimal 30px bar only when there are windows to show so we don't waste space.
  if (providersWithWindows.active.length === 0) {
    return null;
  }

  return (
    <>
      <div
        ref={barRef}
        className="relative flex h-[30px] shrink-0 items-center gap-1 border-t px-2.5 text-[12.5px]"
        style={{
          backgroundColor: 'var(--sd)',
          borderColor: 'var(--ln)',
          color: 'var(--mu)',
        }}
      >
        {providersWithWindows.active.map(({ id, lowest }) => {
          const isLow = lowest < 25;
          const label = `${ACCESSIBLE_PROVIDER_NAMES[id]}, ${lowest}% left`;
          return (
            <button
              key={id}
              type="button"
              data-usage-trigger=""
              aria-expanded={open}
              aria-label={label}
              title={label}
              onClick={() => setOpen((v) => !v)}
              className="tabular-nums inline-flex h-[24px] items-center gap-[7px] rounded-[6px] px-[7px] transition-colors hover:bg-[var(--hv)] hover:text-[var(--ink)]"
              style={{
                backgroundColor: open ? 'var(--hv)' : 'transparent',
                color: open ? 'var(--ink)' : 'var(--mu)',
              }}
            >
              <ProviderIcon provider={id} size={14} decorative />
              <span style={{ color: isLow ? 'var(--am)' : undefined }}>{lowest}%</span>
            </button>
          );
        })}
      </div>

      {open &&
        pos &&
        createPortal(
          <>
            <div className="fixed inset-0 z-[70]" onClick={() => setOpen(false)} />
            <div
              role="dialog"
              aria-label="Usage limits"
              className="pergel-popover-up fixed z-[80] rounded-[11px] border px-3.5 pt-2 pb-3 text-[13.5px]"
              style={
                {
                  left: `${pos.left}px`,
                  bottom: `${pos.bottom}px`,
                  width: `${pos.width}px`,
                  '--popover-origin': 'bottom left',
                  backgroundColor: 'var(--in)',
                  borderColor: 'var(--l2)',
                  color: 'var(--ink)',
                  boxShadow: 'var(--shadow-popover)',
                } as React.CSSProperties
              }
            >
              <div className="flex items-center justify-between pt-0.5">
                <span style={{ color: 'var(--mu)' }}>Limit left</span>
                <IconButton
                  size="sm"
                  disabled={loading}
                  onClick={onRefresh}
                  title="Refresh usage limits"
                  aria-label="Refresh usage limits"
                >
                  <RefreshCw
                    size={13}
                    strokeWidth={1.7}
                    className={loading ? 'pergel-spin' : ''}
                  />
                </IconButton>
              </div>

              <div className="max-h-[min(420px,calc(100vh-100px))] overflow-y-auto">
                {providersWithWindows.active.map(({ id, summary }) => {
                  const updated = formatRelativeAge(summary.updatedAt);
                  return (
                    <div key={id}>
                      <h3 className="mt-3 mb-1.5 flex items-center gap-2 text-[13.5px] font-[550]">
                        <ProviderIcon provider={id} size={15} decorative />
                        <span className="truncate">{PROVIDER_LABELS[id]}</span>
                        <span className="flex-1" />
                        {updated && (
                          <span
                            className="tabular-nums text-[11.5px] font-normal"
                            style={{ color: 'var(--fa)' }}
                          >
                            {updated}
                          </span>
                        )}
                      </h3>
                      {summary.windows.map((w) => {
                        const rem = Math.max(0, Math.min(100, w.windowReset ? 100 : w.remainingPercent));
                        const isLow = rem < 25;
                        const resetText = formatResetText(w.resetsAt, w.windowReset);
                        return (
                          <div key={w.id} className="space-y-1 py-1">
                            <div className="flex items-baseline justify-between gap-3 text-[13px]">
                              <span
                                className="min-w-0 break-words"
                                style={{ color: 'var(--mu)' }}
                              >
                                {w.label}
                              </span>
                              <span className="tabular-nums flex shrink-0 items-baseline gap-2.5 whitespace-nowrap">
                                <span style={{ color: isLow ? 'var(--am)' : 'var(--ink)' }}>
                                  {formatPercent(rem)}
                                </span>
                                {resetText && (
                                  <span style={{ color: 'var(--fa)' }}>{resetText}</span>
                                )}
                              </span>
                            </div>
                            <div
                              className="block h-[4px] w-full overflow-hidden rounded-[2px]"
                              style={{ backgroundColor: 'var(--l2)' }}
                            >
                              <div
                                className="block h-full rounded-[2px]"
                                style={{
                                  width: `${rem}%`,
                                  backgroundColor: isLow ? 'var(--am)' : 'var(--mu)',
                                }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>

              {providersWithWindows.withoutWindows.length > 0 && (
                <div className="mt-2.5 text-[12.5px]" style={{ color: 'var(--fa)' }}>
                  {formatProviderList(providersWithWindows.withoutWindows)}
                </div>
              )}
            </div>
          </>,
          document.body,
        )}
    </>
  );
}
