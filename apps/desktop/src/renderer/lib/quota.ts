import {
  getLowQuota,
  getQuotaLeft,
  type CliUsageSummary,
  type DetectedCli,
  type ProviderId,
} from '@kumpanya/protocol';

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

/** Another CLI to go on with when the chosen one is nearly used up. It never switches by itself. */
export function getQuotaHint(
  provider: ProviderId,
  model: string | undefined,
  usage: readonly CliUsageSummary[],
  clis: readonly DetectedCli[],
): QuotaHint | null {
  const low = getLowQuota(usage, provider, model);
  if (!low) return null;

  const others = usage
    .filter((entry) => entry.provider !== provider && entry.windows.length > 0)
    .filter((entry) => clis.some((cli) => cli.id === entry.provider && cli.installed))
    .map((entry) => ({ id: entry.provider, left: getQuotaLeft(entry) }))
    .sort((a, b) => b.left - a.left);
  const best = others[0];
  if (!best || best.left < ENOUGH_PERCENT) return null;
  return {
    provider,
    left: low.left,
    resetsAt: low.resetsAt,
    other: best.id,
    otherLeft: Math.round(best.left),
    id: low.id,
  };
}
