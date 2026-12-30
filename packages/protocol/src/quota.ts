import type { CliQuotaWindow, CliUsageSummary, ProviderId } from './providers.js';

/** A limit is low once 80% of it is used. */
export const LOW_PERCENT = 20;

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

/** What is left of a CLI for its usual models, in percent. */
export const getQuotaLeft = (summary: CliUsageSummary) => lowest(windowsFor(summary, undefined));

export interface LowQuota {
  provider: ProviderId;
  /** In percent. */
  left: number;
  resetsAt?: string;
  /** Stays the same until the limit resets. */
  id: string;
}

/** The limit that ends first, once it is low. Null as long as there is enough, or nobody knows. */
export function getLowQuota(
  usage: readonly CliUsageSummary[],
  provider: ProviderId,
  model: string | undefined,
): LowQuota | null {
  const summary = usage.find((entry) => entry.provider === provider);
  const low = summary && windowsFor(summary, model).sort((a, b) => leftIn(a) - leftIn(b))[0];
  if (!low || leftIn(low) > LOW_PERCENT) return null;
  return {
    provider,
    left: Math.round(leftIn(low)),
    resetsAt: low.resetsAt,
    id: `${provider} ${low.id} ${low.resetsAt?.slice(0, 13)}`,
  };
}
