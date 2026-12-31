import React, { useMemo } from 'react';
import { Gauge, RefreshCw } from 'lucide-react';
import {
  PROVIDER_LABELS,
  PROVIDER_ORDER,
  PROVIDER_SHORT_LABELS,
  type CliQuotaWindow,
  type CliUsageSummary,
  type ProviderId,
} from '@kumpanya/protocol';
import { IconButton } from './Button';
import { FooterPopover } from './FooterPopover';
import { ProviderIcon } from './ProviderIcon';

export interface UsageButtonProps {
  usage: CliUsageSummary[];
  loading: boolean;
  onRefresh: () => void;
}

const LOW_PERCENT = 25;
const OPEN_EVENT = 'kumpanya:usage';

/** Opens the panel. The sidebar has to be there. */
export const showUsage = () => window.dispatchEvent(new Event(OPEN_EVENT));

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

/** Shows how much of each CLI's limit is left. A dot marks a limit that is nearly used up. */
export function UsageButton({ usage, loading, onRefresh }: UsageButtonProps) {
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

  if (providersWithWindows.active.length === 0) return null;

  const summaryText = providersWithWindows.active
    .map(({ id, lowest }) => `${ACCESSIBLE_PROVIDER_NAMES[id]} ${lowest}%`)
    .join(', ');
  const isLow = providersWithWindows.active.some(({ lowest }) => lowest < LOW_PERCENT);

  return (
    <FooterPopover
      icon={
        <>
          <Gauge size={16} strokeWidth={1.7} />
          {isLow && (
            <span
              aria-hidden="true"
              className="absolute top-[3px] right-[3px] h-[6px] w-[6px] rounded-full"
              style={{ backgroundColor: 'var(--am)' }}
            />
          )}
        </>
      }
      label="Usage limits"
      buttonLabel={`Usage limits left: ${summaryText}`}
      title={`Limit left: ${summaryText}`}
      width={360}
      openEvent={OPEN_EVENT}
    >
      {() => (
        <>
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
                size={14}
                strokeWidth={1.7}
                className={loading ? 'kumpanya-spin' : ''}
              />
            </IconButton>
          </div>

          <div className="max-h-[min(420px,calc(100vh-100px))] overflow-y-auto">
            {providersWithWindows.active.map(({ id, summary }) => {
              const updated = formatRelativeAge(summary.updatedAt);
              return (
                <div key={id}>
                  <h3 className="mt-3 mb-1.5 flex items-center gap-2 text-[13px] font-[550]">
                    <ProviderIcon provider={id} size={16} decorative />
                    <span className="truncate">{PROVIDER_LABELS[id]}</span>
                    <span className="flex-1" />
                    {updated && (
                      <span
                        className="tabular-nums text-[12px] font-normal"
                        style={{ color: 'var(--fa)' }}
                      >
                        {updated}
                      </span>
                    )}
                  </h3>
                  {summary.windows.map((w) => {
                    const rem = Math.max(0, Math.min(100, w.windowReset ? 100 : w.remainingPercent));
                    const isLow = rem < LOW_PERCENT;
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
            <div className="mt-2.5 text-[12px]" style={{ color: 'var(--fa)' }}>
              {formatProviderList(providersWithWindows.withoutWindows)}
            </div>
          )}
        </>
      )}
    </FooterPopover>
  );
}
