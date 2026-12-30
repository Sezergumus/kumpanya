import type { CliQuotaWindow, CliUsageSummary, DetectedCli, ProviderId } from '@kumpanya/protocol';

/** A limit is low once 80% of it is used. */
export const LOW_PERCENT = 20;
/** Moving is not worth it to a CLI that runs out soon too. */
const ENOUGH_PERCENT = 40;

export interface QuotaHint {
  provider: ProviderId;
  left: number;
  resetsAt?: string;
  other: ProviderId;
  otherLeft: number;
  /** Stays the same until the limit resets, so a closed hint stays closed. */
  id: string;
}

const leftIn = (window: CliQuotaWindow) =>
  window.windowReset || (window.resetsAt && Date.parse(window.resetsAt) <= Date.now())
    ? 100
    : window.remainingPercent;

/** The limits that count for a model. Some CLIs have separate ones for groups of models. */
function windowsFor(summary: CliUsageSummary, model: string | undefined): CliQuotaWindow[] {
  const name = model?.toLowerCase() ?? '';
  if (summary.provider === 'claude') {
    return summary.windows.filter(({ id }) => {
      const only = /^seven_day_(opus|sonnet)$/.exec(id)?.[1];
      return !only || name.includes(only);
    });
  }
  const groups = new Map<string, CliQuotaWindow[]>();
  for (const window of summary.windows) {
    const split = window.label.lastIndexOf(' · ');
    const group = split < 0 ? '' : window.label.slice(0, split).toLowerCase();
    groups.set(group, [...(groups.get(group) ?? []), window]);
  }
  const own = [...groups].find(([group]) =>
    group.split(/[^a-z0-9]+/).some((word) => word.length > 2 && name.includes(word)),
  );
  if (own) return own[1];
  // Without a known group, believe the one that has the most left.
  return [...groups.values()].sort((a, b) => lowest(b) - lowest(a))[0] ?? [];
}

const lowest = (windows: readonly CliQuotaWindow[]) => Math.min(100, ...windows.map(leftIn));

/** Another CLI to go on with when the chosen one is nearly used up. It never switches by itself. */
export function getQuotaHint(
  provider: ProviderId,
  model: string | undefined,
  usage: readonly CliUsageSummary[],
  clis: readonly DetectedCli[],
): QuotaHint | null {
  const summary = usage.find((entry) => entry.provider === provider);
  if (!summary) return null;
  const low = windowsFor(summary, model).sort((a, b) => leftIn(a) - leftIn(b))[0];
  if (!low || leftIn(low) > LOW_PERCENT) return null;

  const others = usage
    .filter((entry) => entry.provider !== provider && entry.windows.length > 0)
    .filter((entry) => clis.some((cli) => cli.id === entry.provider && cli.installed))
    .map((entry) => ({ id: entry.provider, left: lowest(windowsFor(entry, undefined)) }))
    .sort((a, b) => b.left - a.left);
  const best = others[0];
  if (!best || best.left < ENOUGH_PERCENT) return null;
  return {
    provider,
    left: Math.round(leftIn(low)),
    resetsAt: low.resetsAt,
    other: best.id,
    otherLeft: Math.round(best.left),
    id: `${provider} ${low.id} ${low.resetsAt?.slice(0, 13)}`,
  };
}
