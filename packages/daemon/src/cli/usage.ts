import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  PROVIDER_ORDER,
  type CliQuotaWindow,
  type CliUsageSummary,
  type ProviderId,
} from '@kumpanya/protocol';
import { resolveExecutable, type ResolvedCommand } from './resolve.js';

const USAGE_PROBE_TIMEOUT_MS = 10_000;
const MAX_USAGE_OUTPUT_BYTES = 256 * 1024;
const ANSI_ESCAPE_REGEX = /\u001b\[[0-9;]*[A-Za-z]/g;

function stripAnsi(raw: string): string {
  return raw.replace(ANSI_ESCAPE_REGEX, '');
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asFiniteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function normalizePercent(raw: number): number {
  const clamped = Math.max(0, Math.min(100, raw));
  if (clamped > 0 && clamped < 10) {
    return Number(clamped.toFixed(1));
  }
  return Math.round(clamped);
}

function buildWindow(
  id: string,
  label: string,
  rawUsedPercent: number,
  resetsAtIso: string | undefined,
  nowMs: number,
): CliQuotaWindow {
  const resetMs = resetsAtIso ? Date.parse(resetsAtIso) : Number.NaN;
  const expired = Number.isFinite(resetMs) && resetMs <= nowMs;
  if (expired) {
    return {
      id,
      label,
      usedPercent: 0,
      remainingPercent: 100,
      resetsAt: resetsAtIso,
      windowReset: true,
    };
  }
  const usedPercent = normalizePercent(rawUsedPercent);
  return {
    id,
    label,
    usedPercent,
    remainingPercent: Number(Math.max(0, 100 - usedPercent).toFixed(1)),
    ...(resetsAtIso ? { resetsAt: resetsAtIso } : {}),
    windowReset: false,
  };
}

function capitalize(text: string): string {
  if (!text) return text;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function parseClaudeUsageJson(raw: string, nowMs = Date.now()): CliUsageSummary {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {
      provider: 'claude',
      source: 'none',
      windows: [],
      note: 'Unable to parse Claude usage cache',
    };
  }

  const root = asRecord(parsed);
  const cached = asRecord(root?.['cachedUsageUtilization']);
  const utilization = asRecord(cached?.['utilization']);
  if (!cached || !utilization) {
    return {
      provider: 'claude',
      source: 'none',
      windows: [],
      note: 'Run Claude Code once to populate quota cache',
    };
  }

  const candidates: Array<{ key: string; id: string; label: string }> = [
    { key: 'five_hour', id: 'five_hour', label: '5-hour session' },
    { key: 'seven_day', id: 'seven_day', label: '7-day weekly' },
    { key: 'seven_day_opus', id: 'seven_day_opus', label: '7-day Opus' },
    { key: 'seven_day_sonnet', id: 'seven_day_sonnet', label: '7-day Sonnet' },
  ];

  const windows: CliQuotaWindow[] = [];
  for (const spec of candidates) {
    const entry = asRecord(utilization[spec.key]);
    if (!entry) continue;
    const rawPct =
      asFiniteNumber(entry['utilization_precise']) ?? asFiniteNumber(entry['utilization']);
    if (rawPct === undefined) continue;
    const resetsAt = typeof entry['resets_at'] === 'string' ? entry['resets_at'] : undefined;
    windows.push(buildWindow(spec.id, spec.label, rawPct, resetsAt, nowMs));
  }

  const fetchedAtMs = asFiniteNumber(cached['fetchedAtMs']);
  const updatedAt = fetchedAtMs !== undefined ? new Date(fetchedAtMs).toISOString() : undefined;

  if (windows.length === 0) {
    return {
      provider: 'claude',
      source: 'none',
      windows: [],
      updatedAt,
      note: 'Run Claude Code once to populate quota cache',
    };
  }

  return {
    provider: 'claude',
    source: 'quota_cache',
    windows,
    updatedAt,
  };
}

function codexWindowLabel(windowMinutes: number | undefined, fallback: string): string {
  if (windowMinutes === 300) return '5-hour limit';
  if (windowMinutes === 10080) return '7-day limit';
  if (windowMinutes && windowMinutes > 0) {
    if (windowMinutes % 1440 === 0) {
      return `${windowMinutes / 1440}-day limit`;
    }
    if (windowMinutes % 60 === 0) {
      return `${windowMinutes / 60}-hour limit`;
    }
    return `${windowMinutes}-min limit`;
  }
  return fallback;
}

export function parseCodexRolloutRateLimits(
  rawJsonl: string,
  nowMs = Date.now(),
): CliUsageSummary {
  const lines = rawJsonl.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]?.trim();
    if (!line || !line.includes('rate_limits')) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      continue;
    }

    const root = asRecord(parsed);
    const payload = asRecord(root?.['payload']);
    const rateLimits = asRecord(payload?.['rate_limits']);
    if (!rateLimits) continue;

    const windows: CliQuotaWindow[] = [];
    for (const key of ['primary', 'secondary'] as const) {
      const entry = asRecord(rateLimits[key]);
      if (!entry) continue;
      const usedPct = asFiniteNumber(entry['used_percent']);
      if (usedPct === undefined) continue;
      const windowMinutes = asFiniteNumber(entry['window_minutes']);
      const resetEpochSec = asFiniteNumber(entry['resets_at']);
      const resetsAt =
        resetEpochSec !== undefined ? new Date(resetEpochSec * 1000).toISOString() : undefined;
      windows.push(
        buildWindow(
          key,
          codexWindowLabel(windowMinutes, key === 'primary' ? 'Primary limit' : 'Secondary limit'),
          usedPct,
          resetsAt,
          nowMs,
        ),
      );
    }

    if (windows.length === 0) continue;

    const rawPlan = typeof rateLimits['plan_type'] === 'string' ? rateLimits['plan_type'].trim() : '';
    const plan = rawPlan ? capitalize(rawPlan) : undefined;
    const updatedAt = typeof root?.['timestamp'] === 'string' ? root['timestamp'] : undefined;

    return {
      provider: 'codex',
      ...(plan ? { plan } : {}),
      source: 'session_log',
      windows,
      ...(updatedAt ? { updatedAt } : {}),
    };
  }

  return {
    provider: 'codex',
    source: 'none',
    windows: [],
    note: 'Run Codex once to record rate limits',
  };
}

export function parseOpencodeStatsJson(raw: string): CliUsageSummary {
  const clean = stripAnsi(raw).trim();
  if (!clean) {
    return {
      provider: 'opencode',
      source: 'none',
      windows: [],
      note: 'OpenCode stats unavailable',
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(clean);
  } catch {
    const start = clean.indexOf('{');
    const end = clean.lastIndexOf('}');
    if (start === -1 || end <= start) {
      return {
        provider: 'opencode',
        source: 'none',
        windows: [],
        note: 'OpenCode stats unavailable',
      };
    }
    try {
      parsed = JSON.parse(clean.slice(start, end + 1));
    } catch {
      return {
        provider: 'opencode',
        source: 'none',
        windows: [],
        note: 'OpenCode stats unavailable',
      };
    }
  }

  const root = asRecord(parsed);
  if (!root) {
    return {
      provider: 'opencode',
      source: 'none',
      windows: [],
      note: 'OpenCode stats unavailable',
    };
  }

  const tokens = asRecord(root['tokens']);
  const cache = asRecord(tokens?.['cache']);
  const inputTokens = asFiniteNumber(tokens?.['input']) ?? 0;
  const outputTokens = asFiniteNumber(tokens?.['output']) ?? 0;
  const reasoningTokens = asFiniteNumber(tokens?.['reasoning']) ?? 0;
  const cacheReadTokens = asFiniteNumber(cache?.['read']) ?? 0;
  const cacheWriteTokens = asFiniteNumber(cache?.['write']) ?? 0;
  const totalTokens =
    inputTokens + outputTokens + reasoningTokens + cacheReadTokens + cacheWriteTokens;
  const range = asRecord(root['range']);
  const rangeTo = asFiniteNumber(range?.['to']);

  return {
    provider: 'opencode',
    source: 'cli_stats',
    windows: [],
    metrics: {
      periodLabel: 'All time',
      sessions: asFiniteNumber(root['sessions']),
      requests: asFiniteNumber(root['prompts']),
      inputTokens,
      outputTokens,
      totalTokens,
      costUsd: asFiniteNumber(root['cost']),
    },
    ...(rangeTo !== undefined ? { updatedAt: new Date(rangeTo).toISOString() } : {}),
    note: 'Local & BYOK stats (no fixed plan quota)',
  };
}

function collectRecentFiles(rootDir: string, ext: string, limit: number): string[] {
  const entries: Array<{ filePath: string; mtimeMs: number }> = [];

  function walk(dir: string): void {
    let dirItems: fs.Dirent[];
    try {
      dirItems = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const item of dirItems) {
      const fullPath = path.join(dir, item.name);
      if (item.isDirectory()) {
        walk(fullPath);
      } else if (item.isFile() && item.name.endsWith(ext)) {
        try {
          const stat = fs.statSync(fullPath);
          entries.push({ filePath: fullPath, mtimeMs: stat.mtimeMs });
        } catch {
          // ignore unreadable entry
        }
      }
    }
  }

  walk(rootDir);
  entries.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return entries.slice(0, limit).map((e) => e.filePath);
}

function getClaudeJsonPath(): string {
  const configDir = process.env['CLAUDE_CONFIG_DIR']?.trim();
  if (configDir) {
    const sibling = path.join(path.dirname(configDir), '.claude.json');
    if (fs.existsSync(sibling)) {
      return sibling;
    }
  }
  return path.join(os.homedir(), '.claude.json');
}

function collectClaudeUsage(): CliUsageSummary {
  const filePath = getClaudeJsonPath();
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    return parseClaudeUsageJson(raw);
  } catch {
    return {
      provider: 'claude',
      source: 'none',
      windows: [],
      note: 'Run Claude Code once to populate quota cache',
    };
  }
}

function collectCodexUsage(): CliUsageSummary {
  const codexHome = process.env['CODEX_HOME']?.trim() || path.join(os.homedir(), '.codex');
  const sessionsDir = path.join(codexHome, 'sessions');
  const files = collectRecentFiles(sessionsDir, '.jsonl', 5);
  for (const filePath of files) {
    try {
      const raw = fs.readFileSync(filePath, 'utf8');
      const parsed = parseCodexRolloutRateLimits(raw);
      if (parsed.windows.length > 0) {
        return parsed;
      }
    } catch {
      // try next rollout file
    }
  }
  return {
    provider: 'codex',
    source: 'none',
    windows: [],
    note: 'Run Codex once to record rate limits',
  };
}

function shortAgyGroupName(rawName: string): string {
  const lower = rawName.toLowerCase();
  if (lower.includes('gemini')) return 'Gemini';
  if (lower.includes('claude') && lower.includes('gpt')) return 'Claude / GPT';
  return rawName;
}

export function parseAgyUsageJson(raw: string, nowMs = Date.now()): CliUsageSummary {
  const clean = stripAnsi(raw).trim();
  if (!clean) {
    return {
      provider: 'agy',
      source: 'none',
      windows: [],
      note: 'Antigravity usage unavailable',
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(clean);
  } catch {
    const start = clean.indexOf('{');
    const end = clean.lastIndexOf('}');
    if (start === -1 || end <= start) {
      return {
        provider: 'agy',
        source: 'none',
        windows: [],
        note: 'Antigravity usage unavailable',
      };
    }
    try {
      parsed = JSON.parse(clean.slice(start, end + 1));
    } catch {
      return {
        provider: 'agy',
        source: 'none',
        windows: [],
        note: 'Antigravity usage unavailable',
      };
    }
  }

  const root = asRecord(parsed);
  const command = asRecord(root?.['command']);
  const data = asRecord(command?.['data']);
  const groups = data?.['groups'];
  if (!Array.isArray(groups)) {
    return {
      provider: 'agy',
      source: 'none',
      windows: [],
      note: 'Run agy usage to check account quotas',
    };
  }

  const windows: CliQuotaWindow[] = [];
  for (const rawGroup of groups) {
    const group = asRecord(rawGroup);
    if (!group) continue;
    const rawGroupName = typeof group['name'] === 'string' ? group['name'].trim() : 'Quota';
    const shortGroup = shortAgyGroupName(rawGroupName);
    const buckets = group['buckets'];
    if (!Array.isArray(buckets)) continue;

    const parsedBuckets: Array<{ order: number; index: number; window: CliQuotaWindow }> = [];
    for (let i = 0; i < buckets.length; i++) {
      const bucket = asRecord(buckets[i]);
      if (!bucket) continue;
      const remainingFraction = asFiniteNumber(bucket['remaining_fraction']);
      if (remainingFraction === undefined) continue;

      const windowKey = typeof bucket['window'] === 'string' ? bucket['window'] : '';
      const bucketId =
        typeof bucket['id'] === 'string' && bucket['id'].trim().length > 0
          ? bucket['id'].trim()
          : `${shortGroup.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${i}`;
      const bucketName = typeof bucket['name'] === 'string' ? bucket['name'].trim() : 'limit';
      const suffix =
        windowKey === '5h' ? '5h' : windowKey === 'weekly' ? 'weekly' : bucketName;
      const label = `${shortGroup} · ${suffix}`;
      const resetsAt =
        typeof bucket['reset_time'] === 'string' && bucket['reset_time'].trim().length > 0
          ? bucket['reset_time'].trim()
          : undefined;
      const rawUsedPercent = (1 - Math.max(0, Math.min(1, remainingFraction))) * 100;
      const order = windowKey === '5h' ? 0 : windowKey === 'weekly' ? 1 : 2;

      parsedBuckets.push({
        order,
        index: i,
        window: buildWindow(bucketId, label, rawUsedPercent, resetsAt, nowMs),
      });
    }

    parsedBuckets.sort((a, b) => a.order - b.order || a.index - b.index);
    for (const item of parsedBuckets) {
      windows.push(item.window);
    }
  }

  if (windows.length === 0) {
    return {
      provider: 'agy',
      source: 'none',
      windows: [],
      note: 'Run agy usage to check account quotas',
    };
  }

  return {
    provider: 'agy',
    source: 'cli_stats',
    windows,
    updatedAt: new Date(nowMs).toISOString(),
  };
}

async function collectAgyUsage(overridePath?: string): Promise<CliUsageSummary> {
  const resolved = resolveExecutable('agy', overridePath);
  if (!resolved) {
    return {
      provider: 'agy',
      source: 'none',
      windows: [],
      note: 'Antigravity CLI not installed',
    };
  }
  const probe = await runStatsProbe(resolved, ['usage', '--json']);
  if (!probe.ok) {
    return {
      provider: 'agy',
      source: 'none',
      windows: [],
      note: 'Antigravity usage unavailable',
    };
  }
  return parseAgyUsageJson(probe.stdout);
}

function buildProbeEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env['ELECTRON_RUN_AS_NODE'];
  env['NO_COLOR'] = '1';
  env['FORCE_COLOR'] = '0';
  return env;
}

function killProbeProcess(pid: number | undefined, fallback: () => void): void {
  if (pid !== undefined && process.platform === 'win32') {
    try {
      const killer = spawn('taskkill', ['/PID', String(pid), '/T', '/F'], {
        shell: false,
        windowsHide: true,
        stdio: 'ignore',
      });
      killer.on('error', () => fallback());
      killer.unref();
      return;
    } catch {
      // fall through
    }
  }
  fallback();
}

function runStatsProbe(
  resolved: ResolvedCommand,
  args: string[],
): Promise<{ ok: boolean; stdout: string }> {
  return new Promise((resolve) => {
    let stdout = '';
    let settled = false;

    const finish = (result: { ok: boolean; stdout: string }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };

    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(resolved.command, [...resolved.prefixArgs, ...args], {
        shell: false,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore'],
        env: buildProbeEnv(),
      });
    } catch {
      finish({ ok: false, stdout: '' });
      return;
    }

    const timer = setTimeout(() => {
      killProbeProcess(child.pid, () => {
        try {
          child.kill('SIGTERM');
        } catch {
          // ignore
        }
      });
      finish({ ok: false, stdout });
    }, USAGE_PROBE_TIMEOUT_MS);
    timer.unref?.();

    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => {
      if (stdout.length < MAX_USAGE_OUTPUT_BYTES) {
        stdout += chunk.slice(0, MAX_USAGE_OUTPUT_BYTES - stdout.length);
      }
    });

    child.on('error', () => finish({ ok: false, stdout }));
    child.on('close', (code) => finish({ ok: code === 0, stdout }));
  });
}

async function collectOpencodeUsage(overridePath?: string): Promise<CliUsageSummary> {
  const resolved = resolveExecutable('opencode', overridePath);
  if (!resolved) {
    return {
      provider: 'opencode',
      source: 'none',
      windows: [],
      note: 'OpenCode stats unavailable',
    };
  }
  // Without --standalone OpenCode starts a shared server that stays after the app is closed.
  const probe = await runStatsProbe(resolved, ['stats', '--all', '--json', '--standalone']);
  if (!probe.ok) {
    return {
      provider: 'opencode',
      source: 'none',
      windows: [],
      note: 'OpenCode stats unavailable',
    };
  }
  return parseOpencodeStatsJson(probe.stdout);
}

interface CopilotAggregateRow {
  requests: number;
  input_tokens: number;
  output_tokens: number;
  total_nano_aiu: number;
  last_at: string | null;
}

function normalizeSqliteTimestamp(value: string | null): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const isoCandidate = trimmed.includes('T') ? trimmed : `${trimmed.replace(' ', 'T')}Z`;
  return Number.isFinite(Date.parse(isoCandidate)) ? isoCandidate : undefined;
}

function collectCopilotUsage(): CliUsageSummary {
  const copilotHome = process.env['COPILOT_HOME']?.trim() || path.join(os.homedir(), '.copilot');
  const dbPath = path.join(copilotHome, 'session-store.db');
  if (!fs.existsSync(dbPath)) {
    return {
      provider: 'copilot',
      source: 'none',
      windows: [],
      note: 'Plan quota % is only available inside Copilot /usage',
    };
  }

  let db: DatabaseSync | null = null;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
    const row30 = db
      .prepare(
        `
        SELECT
          COUNT(*) as requests,
          COALESCE(SUM(input_tokens), 0) as input_tokens,
          COALESCE(SUM(output_tokens), 0) as output_tokens,
          COALESCE(SUM(total_nano_aiu), 0) as total_nano_aiu,
          MAX(created_at) as last_at
        FROM assistant_usage_events
        WHERE datetime(created_at) >= datetime('now', '-30 days')
      `,
      )
      .get() as unknown as CopilotAggregateRow | undefined;

    let periodLabel = 'Last 30 days';
    let row = row30;
    if (!row || row.requests === 0) {
      row = db
        .prepare(
          `
          SELECT
            COUNT(*) as requests,
            COALESCE(SUM(input_tokens), 0) as input_tokens,
            COALESCE(SUM(output_tokens), 0) as output_tokens,
            COALESCE(SUM(total_nano_aiu), 0) as total_nano_aiu,
            MAX(created_at) as last_at
          FROM assistant_usage_events
        `,
        )
        .get() as unknown as CopilotAggregateRow | undefined;
      periodLabel = 'All time';
    }

    if (!row || row.requests === 0) {
      return {
        provider: 'copilot',
        source: 'none',
        windows: [],
        note: 'Plan quota % is only available inside Copilot /usage',
      };
    }

    return {
      provider: 'copilot',
      source: 'local_db',
      windows: [],
      metrics: {
        periodLabel,
        requests: row.requests,
        inputTokens: row.input_tokens,
        outputTokens: row.output_tokens,
        totalTokens: row.input_tokens + row.output_tokens,
        aiCredits: Number((row.total_nano_aiu / 1e9).toFixed(2)),
      },
      updatedAt: normalizeSqliteTimestamp(row.last_at),
      note: 'Plan quota % is only available inside Copilot /usage',
    };
  } catch {
    return {
      provider: 'copilot',
      source: 'none',
      windows: [],
      note: 'Plan quota % is only available inside Copilot /usage',
    };
  } finally {
    try {
      db?.close();
    } catch {
      // ignore close errors
    }
  }
}

export async function collectCliUsage(
  overrides?: Partial<Record<ProviderId, string>>,
): Promise<CliUsageSummary[]> {
  const results = await Promise.all([
    Promise.resolve(collectClaudeUsage()),
    Promise.resolve(collectCodexUsage()),
    collectAgyUsage(overrides?.agy),
    collectOpencodeUsage(overrides?.opencode),
    Promise.resolve(collectCopilotUsage()),
  ]);

  const byProvider = new Map<ProviderId, CliUsageSummary>();
  for (const item of results) {
    byProvider.set(item.provider, item);
  }
  return PROVIDER_ORDER.map((id) => byProvider.get(id)!);
}
