import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ModelPreset, ModelsDiscoverySource, ProviderId } from '@stave/protocol';
import type { ResolvedCommand } from './resolve.js';

const MODEL_PROBE_TIMEOUT_MS = 12_000;
const COPILOT_HELP_TIMEOUT_MS = 10_000;
const MAX_PROBE_OUTPUT_BYTES = 256 * 1024;
const ANSI_ESCAPE_REGEX = /\u001b\[[0-9;]*[A-Za-z]/g;

function stripAnsi(raw: string): string {
  return raw.replace(ANSI_ESCAPE_REGEX, '');
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function nonEmptyString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function dedupePresets(presets: ModelPreset[]): ModelPreset[] {
  const seen = new Set<string>();
  const result: ModelPreset[] = [];
  for (const preset of presets) {
    if (!preset.id || seen.has(preset.id)) continue;
    seen.add(preset.id);
    result.push(preset);
  }
  return result;
}

export function parseClaudeCatalogJson(raw: string): ModelPreset[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }

  const root = asRecord(parsed);
  const catalog = asRecord(root?.['catalog']);
  const config = asRecord(catalog?.['config']);
  const models = config?.['models'];
  if (!Array.isArray(models)) {
    return [];
  }

  const main: ModelPreset[] = [];
  const more: ModelPreset[] = [];

  for (const item of models) {
    const rec = asRecord(item);
    if (!rec) continue;
    const id = nonEmptyString(rec['id']);
    if (!id) continue;

    const section = nonEmptyString(rec['section']);
    if (section === 'deprecated' || rec['hidden'] === true || rec['deprecated'] === true) {
      continue;
    }

    const label = nonEmptyString(rec['name']) ?? nonEmptyString(rec['short_name']) ?? id;
    const description = nonEmptyString(rec['description']);
    const preset: ModelPreset = {
      id,
      label,
      group: section === 'main' ? 'Recommended' : 'More',
      ...(description ? { description } : {}),
    };

    if (section === 'main') {
      main.push(preset);
    } else {
      more.push(preset);
    }
  }

  return dedupePresets([...main, ...more]);
}

export function parseClaudeHelpAliases(raw: string): ModelPreset[] {
  const clean = stripAnsi(raw);
  const match = /--model\s+<[^>]+>([\s\S]*?)(?:\r?\n\s{0,4}-|\r?\n\r?\n|$)/.exec(clean);
  const block = match?.[1] ?? '';
  if (!block) return [];

  const aliasMatch = /\(e\.g\.[^)]*\)/i.exec(block);
  const scope = aliasMatch?.[0] ?? block;
  const presets: ModelPreset[] = [];
  const quoted = /'([a-zA-Z0-9._-]+)'/g;
  let m: RegExpExecArray | null;
  while ((m = quoted.exec(scope)) !== null) {
    const alias = m[1];
    if (!alias) continue;
    const label = alias.charAt(0).toUpperCase() + alias.slice(1);
    presets.push({ id: alias, label, group: 'Aliases' });
  }
  return dedupePresets(presets);
}

export function parseCodexModelsCacheJson(raw: string): ModelPreset[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }

  const root = asRecord(parsed);
  const models = Array.isArray(parsed) ? parsed : root?.['models'];
  if (!Array.isArray(models)) {
    return [];
  }

  const ranked: Array<{ priority: number; index: number; preset: ModelPreset }> = [];

  for (let i = 0; i < models.length; i++) {
    const rec = asRecord(models[i]);
    if (!rec) continue;
    if (rec['visibility'] === 'hide') continue;

    const id = nonEmptyString(rec['slug']) ?? nonEmptyString(rec['id']);
    if (!id) continue;

    const label =
      nonEmptyString(rec['display_name']) ??
      nonEmptyString(rec['displayName']) ??
      nonEmptyString(rec['name']) ??
      id;
    const description = nonEmptyString(rec['description']);
    const rawPriority = rec['priority'];
    const priority =
      typeof rawPriority === 'number' && Number.isFinite(rawPriority)
        ? rawPriority
        : Number.MAX_SAFE_INTEGER;

    ranked.push({
      priority,
      index: i,
      preset: {
        id,
        label,
        ...(description ? { description } : {}),
      },
    });
  }

  ranked.sort((a, b) => a.priority - b.priority || a.index - b.index);
  return dedupePresets(ranked.map((r) => r.preset));
}

export function parseGeminiModelsJson(raw: string): ModelPreset[] {
  const clean = stripAnsi(raw).trim();
  if (!clean) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(clean);
  } catch {
    const start = clean.indexOf('[');
    const end = clean.lastIndexOf(']');
    if (start === -1 || end <= start) return [];
    try {
      parsed = JSON.parse(clean.slice(start, end + 1));
    } catch {
      return [];
    }
  }

  const items = Array.isArray(parsed)
    ? parsed
    : Array.isArray(asRecord(parsed)?.['models'])
      ? (asRecord(parsed)!['models'] as unknown[])
      : [];

  const presets: ModelPreset[] = [];
  for (const item of items) {
    const rec = asRecord(item);
    if (!rec) continue;
    const id = nonEmptyString(rec['modelId']) ?? nonEmptyString(rec['id']);
    if (!id) continue;
    const label =
      nonEmptyString(rec['displayName']) ?? nonEmptyString(rec['name']) ?? id;
    const description = nonEmptyString(rec['description']);
    presets.push({
      id,
      label,
      ...(description ? { description } : {}),
    });
  }
  return dedupePresets(presets);
}

export function parseGeminiModelsText(raw: string): ModelPreset[] {
  const clean = stripAnsi(raw);
  const presets: ModelPreset[] = [];
  for (const line of clean.split(/\r?\n/)) {
    const trimmed = line.trim();
    const match = /^([a-zA-Z0-9._-]+)\s+\(([^)]+)\)/.exec(trimmed);
    if (!match) continue;
    const id = match[1]!;
    const label = match[2]!.trim() || id;
    presets.push({ id, label });
  }
  return dedupePresets(presets);
}

const GEMINI_BUNDLE_PREVIEW_KEYS = [
  'PREVIEW_GEMINI_3_1_MODEL',
  'PREVIEW_GEMINI_MODEL',
  'LATEST_GEMINI_FLASH_MODEL',
  'PREVIEW_GEMINI_FLASH_MODEL',
  'LATEST_GEMINI_FLASH_LITE_MODEL',
] as const;

const GEMINI_BUNDLE_PREVIEW_REGEX =
  /(?:var|const|let)\s+(PREVIEW_GEMINI_3_1_MODEL|PREVIEW_GEMINI_MODEL|LATEST_GEMINI_FLASH_MODEL|PREVIEW_GEMINI_FLASH_MODEL|LATEST_GEMINI_FLASH_LITE_MODEL)\s*=\s*["'](gemini-[a-z0-9._-]+)["']/g;

export function parseGeminiBundlePreviewModels(text: string): ModelPreset[] {
  const found = new Map<string, string>();
  GEMINI_BUNDLE_PREVIEW_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = GEMINI_BUNDLE_PREVIEW_REGEX.exec(text)) !== null) {
    const key = match[1];
    const modelId = match[2];
    if (key && modelId && !found.has(key)) {
      found.set(key, modelId);
    }
  }

  const presets: ModelPreset[] = [];
  for (const key of GEMINI_BUNDLE_PREVIEW_KEYS) {
    const id = found.get(key);
    if (!id) continue;
    presets.push({
      id,
      label: id,
      group: 'Latest / Preview',
    });
  }
  return dedupePresets(presets);
}

function readGeminiBundlePreviewModels(resolved: ResolvedCommand): ModelPreset[] {
  const entry = resolved.prefixArgs[0];
  if (!entry) return [];
  const bundleDir = path.dirname(entry);
  let files: string[];
  try {
    files = fs.readdirSync(bundleDir);
  } catch {
    return [];
  }

  for (const file of files) {
    if (!file.endsWith('.js')) continue;
    const fullPath = path.join(bundleDir, file);
    let content: string;
    try {
      content = fs.readFileSync(fullPath, 'utf8');
    } catch {
      continue;
    }
    if (!content.includes('PREVIEW_GEMINI_MODEL =')) continue;
    const models = parseGeminiBundlePreviewModels(content);
    if (models.length > 0) {
      return models;
    }
  }
  return [];
}

export function parseOpencodeModelsOutput(raw: string): ModelPreset[] {
  const clean = stripAnsi(raw);
  const presets: ModelPreset[] = [];
  for (const line of clean.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || /\s/.test(trimmed)) continue;
    const slashIndex = trimmed.indexOf('/');
    if (slashIndex <= 0 || slashIndex === trimmed.length - 1) continue;
    const group = trimmed.slice(0, slashIndex);
    const label = trimmed.slice(slashIndex + 1);
    presets.push({ id: trimmed, label, group });
  }
  return dedupePresets(presets);
}

function copilotModelGroup(id: string): string {
  const lower = id.toLowerCase();
  if (lower.startsWith('claude-')) return 'Claude';
  if (lower.startsWith('gpt-')) return 'OpenAI';
  if (lower.startsWith('gemini-')) return 'Gemini';
  if (lower.startsWith('grok-')) return 'xAI';
  return 'Other';
}

const COPILOT_GROUP_ORDER: Record<string, number> = {
  Claude: 0,
  OpenAI: 1,
  Gemini: 2,
  xAI: 3,
  Other: 4,
};

export function parseCopilotHelpConfig(raw: string): ModelPreset[] {
  const clean = stripAnsi(raw);
  const lines = clean.split(/\r?\n/);

  let startIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*`model`:/.test(lines[i]!)) {
      startIdx = i + 1;
      break;
    }
  }

  if (startIdx === -1) {
    return [];
  }

  const extracted: Array<{ order: number; index: number; preset: ModelPreset }> = [];
  for (let i = startIdx; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.trim().length === 0) break;
    if (/^\s*`[^`]+`:/.test(line)) break;

    const match = /^\s*-\s*"([^"]+)"/.exec(line);
    const id = match?.[1]?.trim();
    if (!id) continue;

    const group = copilotModelGroup(id);
    extracted.push({
      order: COPILOT_GROUP_ORDER[group] ?? 4,
      index: extracted.length,
      preset: {
        id,
        label: id,
        group,
      },
    });
  }

  if (extracted.length === 0) {
    return [];
  }

  extracted.sort((a, b) => a.order - b.order || a.index - b.index);

  return dedupePresets([
    {
      id: 'auto',
      label: 'Auto',
      group: 'Default',
      description: 'Let Copilot pick automatically',
    },
    ...extracted.map((item) => item.preset),
  ]);
}

function readClaudeCatalogFromDisk(): ModelPreset[] {
  const configDir =
    process.env['CLAUDE_CONFIG_DIR']?.trim() || path.join(os.homedir(), '.claude');
  const catalogDir = path.join(configDir, 'cache', 'model-catalog');

  let entries: string[];
  try {
    entries = fs.readdirSync(catalogDir);
  } catch {
    return [];
  }

  const candidates: Array<{ fullPath: string; score: number }> = [];
  for (const name of entries) {
    if (!name.endsWith('.json') || name.endsWith('.badges.json')) continue;
    const fullPath = path.join(catalogDir, name);
    try {
      const stat = fs.statSync(fullPath);
      if (!stat.isFile()) continue;
      candidates.push({ fullPath, score: stat.mtimeMs });
    } catch {
      // ignore unreadable entry
    }
  }

  if (candidates.length === 0) {
    return [];
  }

  let bestModels: ModelPreset[] = [];
  let bestFetchedAt = -1;

  for (const candidate of candidates) {
    let raw: string;
    try {
      raw = fs.readFileSync(candidate.fullPath, 'utf8');
    } catch {
      continue;
    }

    const models = parseClaudeCatalogJson(raw);
    if (models.length === 0) continue;

    let fetchedAt = candidate.score;
    try {
      const parsed = asRecord(JSON.parse(raw));
      if (typeof parsed?.['fetchedAt'] === 'number' && Number.isFinite(parsed['fetchedAt'])) {
        fetchedAt = parsed['fetchedAt'];
      }
    } catch {
      // fall back to mtimeMs
    }

    if (fetchedAt > bestFetchedAt) {
      bestFetchedAt = fetchedAt;
      bestModels = models;
    }
  }

  return bestModels;
}

function readCodexCacheFromDisk(): ModelPreset[] {
  const codexHome = process.env['CODEX_HOME']?.trim() || path.join(os.homedir(), '.codex');
  const cachePath = path.join(codexHome, 'models_cache.json');
  try {
    const raw = fs.readFileSync(cachePath, 'utf8');
    return parseCodexModelsCacheJson(raw);
  } catch {
    return [];
  }
}

export function discoverFastCliModels(
  id: ProviderId,
): { models: ModelPreset[]; source: ModelsDiscoverySource } | null {
  if (id === 'claude') {
    const models = readClaudeCatalogFromDisk();
    if (models.length > 0) {
      return { models, source: 'cache' };
    }
  }
  if (id === 'codex') {
    const models = readCodexCacheFromDisk();
    if (models.length > 0) {
      return { models, source: 'cache' };
    }
  }
  return null;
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

function runModelProbe(
  resolved: ResolvedCommand,
  args: string[],
  timeoutMs = MODEL_PROBE_TIMEOUT_MS,
): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let settled = false;

    const finish = (result: { ok: boolean; stdout: string; stderr: string }) => {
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
        stdio: ['ignore', 'pipe', 'pipe'],
        env: buildProbeEnv(),
      });
    } catch {
      finish({ ok: false, stdout: '', stderr: '' });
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
      finish({ ok: false, stdout, stderr });
    }, timeoutMs);
    timer.unref?.();

    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => {
      if (stdout.length < MAX_PROBE_OUTPUT_BYTES) {
        stdout += chunk.slice(0, MAX_PROBE_OUTPUT_BYTES - stdout.length);
      }
    });

    child.stderr?.setEncoding('utf8');
    child.stderr?.on('data', (chunk: string) => {
      if (stderr.length < MAX_PROBE_OUTPUT_BYTES) {
        stderr += chunk.slice(0, MAX_PROBE_OUTPUT_BYTES - stderr.length);
      }
    });

    child.on('error', () => {
      finish({ ok: false, stdout, stderr });
    });

    child.on('close', (code) => {
      finish({ ok: code === 0, stdout, stderr });
    });
  });
}

export async function discoverSlowCliModels(
  id: ProviderId,
  resolved: ResolvedCommand,
): Promise<{ models: ModelPreset[]; source: ModelsDiscoverySource }> {
  switch (id) {
    case 'gemini': {
      let cliModels: ModelPreset[] = [];
      const jsonProbe = await runModelProbe(resolved, ['models', '-o', 'json']);
      if (jsonProbe.ok) {
        cliModels = parseGeminiModelsJson(jsonProbe.stdout);
      }
      if (cliModels.length === 0) {
        const textProbe = await runModelProbe(resolved, ['--list-models']);
        if (textProbe.ok) {
          cliModels = parseGeminiModelsText(`${textProbe.stdout}\n${textProbe.stderr}`);
        }
      }

      const defaultModels: ModelPreset[] = [];
      const standardModels: ModelPreset[] = [];
      for (const m of cliModels) {
        if (m.id === 'auto') {
          defaultModels.push({ ...m, group: 'Default' });
        } else {
          standardModels.push({ ...m, group: 'Standard' });
        }
      }
      const previewModels = readGeminiBundlePreviewModels(resolved);
      const merged = dedupePresets([...defaultModels, ...previewModels, ...standardModels]);
      if (merged.length > 0) {
        return { models: merged, source: 'cli' };
      }
      return { models: [], source: 'none' };
    }

    case 'opencode': {
      const probe = await runModelProbe(resolved, ['models']);
      if (probe.ok) {
        const models = parseOpencodeModelsOutput(probe.stdout);
        if (models.length > 0) {
          return { models, source: 'cli' };
        }
      }
      return { models: [], source: 'none' };
    }

    case 'copilot': {
      const probe = await runModelProbe(
        resolved,
        ['help', 'config'],
        COPILOT_HELP_TIMEOUT_MS,
      );
      if (probe.ok) {
        const models = parseCopilotHelpConfig(`${probe.stdout}\n${probe.stderr}`);
        if (models.length > 0) {
          return { models, source: 'help' };
        }
      }
      return { models: [], source: 'none' };
    }

    case 'claude': {
      const probe = await runModelProbe(resolved, ['--help'], COPILOT_HELP_TIMEOUT_MS);
      if (probe.ok) {
        const models = parseClaudeHelpAliases(`${probe.stdout}\n${probe.stderr}`);
        if (models.length > 0) {
          return { models, source: 'help' };
        }
      }
      return { models: [], source: 'none' };
    }

    case 'codex':
      return { models: [], source: 'none' };
  }
}
