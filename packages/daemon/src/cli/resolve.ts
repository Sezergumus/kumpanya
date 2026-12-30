import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  PROVIDER_LABELS,
  PROVIDER_ORDER,
  type DetectedCli,
  type ProviderId,
} from '@kumpanya/protocol';
import { getAdapter } from './adapters/index.js';
import { discoverFastCliModels, discoverSlowCliModels } from './models.js';

export interface ResolvedCommand {
  command: string;
  prefixArgs: string[];
  originalPath: string;
}

const VERSION_PROBE_TIMEOUT_MS = 4000;
const VERSION_REGEX = /\bv?(\d+\.\d+\.\d+(?:[-+][\w.]+)?)\b/;

function isWindowsPath(p: string): boolean {
  return p.includes('\\') || /^[a-zA-Z]:/.test(p);
}

function getPathApi(p: string): path.PlatformPath {
  return isWindowsPath(p) ? path.win32 : path;
}

function expandDp0(raw: string, dp0: string, pathApi: path.PlatformPath): string {
  const cleanDp0 = dp0.replace(/[\\/]+$/, '');
  const expanded = raw.replace(/%~dp0|%dp0%/gi, cleanDp0);
  if (pathApi.isAbsolute(expanded)) {
    return pathApi.normalize(expanded);
  }
  return pathApi.resolve(cleanDp0, expanded);
}

function stripQuotes(token: string): string {
  if (
    (token.startsWith('"') && token.endsWith('"')) ||
    (token.startsWith("'") && token.endsWith("'"))
  ) {
    return token.slice(1, -1);
  }
  return token;
}

function tokenizeCmdSegment(segment: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < segment.length; i++) {
    const ch = segment[i]!;
    if (ch === '"') {
      inQuotes = !inQuotes;
      current += ch;
    } else if (!inQuotes && /\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current);
        current = '';
      }
    } else {
      current += ch;
    }
  }
  if (current.length > 0) {
    tokens.push(current);
  }
  return tokens;
}

function splitUnquotedAmpersands(line: string): string[] {
  const segments: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (ch === '"') {
      inQuotes = !inQuotes;
      current += ch;
    } else if (!inQuotes && ch === '&') {
      segments.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  segments.push(current.trim());
  return segments.filter((s) => s.length > 0);
}

function isFileExisting(filePath: string): boolean {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function getPathEnvDirs(): string[] {
  const raw = process.env['PATH'] ?? process.env['Path'] ?? '';
  return raw
    .split(path.delimiter)
    .map((entry) => stripQuotes(entry.trim()))
    .filter((entry) => entry.length > 0);
}

function defaultFindNodeExe(existsFn: (p: string) => boolean): string | null {
  const exeName = process.platform === 'win32' ? 'node.exe' : 'node';
  for (const dir of getPathEnvDirs()) {
    const candidate = path.join(dir, exeName);
    if (existsFn(candidate)) {
      return candidate;
    }
  }
  return null;
}

function isNodeProgramToken(token: string): boolean {
  const unquoted = stripQuotes(token).toLowerCase();
  return (
    unquoted === '%_prog%' ||
    unquoted === 'node' ||
    unquoted === 'node.exe' ||
    unquoted.endsWith('\\node.exe') ||
    unquoted.endsWith('/node.exe')
  );
}

function isJsEntrypoint(filePath: string): boolean {
  const lower = filePath.toLowerCase();
  return lower.endsWith('.js') || lower.endsWith('.mjs') || lower.endsWith('.cjs');
}

export function unwrapWindowsCmd(
  cmdPath: string,
  cmdContents?: string,
  existsFn: (p: string) => boolean = isFileExisting,
  findNodeExe: () => string | null = () => defaultFindNodeExe(existsFn),
): ResolvedCommand | null {
  let contents = cmdContents;
  if (contents === undefined) {
    try {
      contents = fs.readFileSync(cmdPath, 'utf8');
    } catch {
      return null;
    }
  }

  const pathApi = getPathApi(cmdPath);
  const dp0 = pathApi.dirname(cmdPath);
  const lines = contents.split(/\r?\n/);

  // Prefer lines invoking with %*
  const candidateLines = lines
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && l.includes('%*'));

  for (const line of candidateLines) {
    const segments = splitUnquotedAmpersands(line);
    const invSegment = [...segments].reverse().find((seg) => seg.includes('%*'));
    if (!invSegment) continue;

    const beforeArgs = invSegment.slice(0, invSegment.indexOf('%*')).trim();
    const tokens = tokenizeCmdSegment(beforeArgs).map(stripQuotes).filter(Boolean);
    if (tokens.length === 0) continue;

    const first = tokens[0]!;

    // Case 1: Node JS wrapper ("%_prog%" "%dp0%\...\foo.js" %*)
    if (isNodeProgramToken(first) && tokens.length >= 2) {
      const rawScript = tokens[1]!;
      const resolvedScript = expandDp0(rawScript, dp0, pathApi);
      if (!isJsEntrypoint(resolvedScript) || !existsFn(resolvedScript)) {
        return null;
      }

      let nodeExe: string | null = null;
      if (first.toLowerCase() !== '%_prog%' && first.toLowerCase() !== 'node' && first.toLowerCase() !== 'node.exe') {
        const explicitNode = expandDp0(first, dp0, pathApi);
        if (existsFn(explicitNode)) {
          nodeExe = explicitNode;
        }
      }

      if (!nodeExe) {
        const siblingNode = pathApi.join(dp0, 'node.exe');
        if (existsFn(siblingNode)) {
          nodeExe = siblingNode;
        }
      }

      if (!nodeExe) {
        nodeExe = findNodeExe();
      }

      if (!nodeExe) {
        return null;
      }

      const extraArgs = tokens.slice(2);
      return {
        command: nodeExe,
        prefixArgs: [resolvedScript, ...extraArgs],
        originalPath: cmdPath,
      };
    }

    // Case 2: Native executable wrapper ("%dp0%\...\foo.exe" %* or "C:\path\foo.exe" %*)
    if (first.toLowerCase().endsWith('.exe')) {
      const resolvedExe = expandDp0(first, dp0, pathApi);
      if (!existsFn(resolvedExe)) {
        return null;
      }
      return {
        command: resolvedExe,
        prefixArgs: tokens.slice(1),
        originalPath: cmdPath,
      };
    }
  }

  return null;
}

function isExecutablePosix(filePath: string): boolean {
  try {
    if (!fs.statSync(filePath).isFile()) return false;
    fs.accessSync(filePath, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export function resolveExecutable(
  binName: string,
  overridePath?: string,
): ResolvedCommand | null {
  const isWin = process.platform === 'win32';
  const trimmedOverride = overridePath?.trim();

  if (trimmedOverride) {
    if (isWin && /\.ps1$/i.test(trimmedOverride)) {
      return null;
    }
    if (isWin && /\.(cmd|bat)$/i.test(trimmedOverride)) {
      return unwrapWindowsCmd(trimmedOverride);
    }
    const exists = isWin ? isFileExisting(trimmedOverride) : isExecutablePosix(trimmedOverride);
    if (!exists) {
      return null;
    }
    return {
      command: trimmedOverride,
      prefixArgs: [],
      originalPath: trimmedOverride,
    };
  }

  const dirs = getPathEnvDirs();

  if (isWin) {
    for (const dir of dirs) {
      const exePath = path.join(dir, `${binName}.exe`);
      if (isFileExisting(exePath)) {
        return {
          command: exePath,
          prefixArgs: [],
          originalPath: exePath,
        };
      }

      const cmdPath = path.join(dir, `${binName}.cmd`);
      if (isFileExisting(cmdPath)) {
        const unwrapped = unwrapWindowsCmd(cmdPath);
        if (unwrapped) {
          return unwrapped;
        }
      }
      // Intentionally never check .ps1
    }
    return null;
  }

  for (const dir of dirs) {
    const candidate = path.join(dir, binName);
    if (isExecutablePosix(candidate)) {
      return {
        command: candidate,
        prefixArgs: [],
        originalPath: candidate,
      };
    }
  }
  return null;
}

function extractVersion(output: string): string | undefined {
  const match = VERSION_REGEX.exec(output);
  if (match?.[1]) {
    return match[1];
  }
  const firstLine = output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0);
  return firstLine ? firstLine.slice(0, 80) : undefined;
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

function probeVersion(
  resolved: ResolvedCommand,
): Promise<{ ok: boolean; version?: string; timedOut?: boolean; error?: string }> {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let settled = false;

    const finish = (result: {
      ok: boolean;
      version?: string;
      timedOut?: boolean;
      error?: string;
    }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };

    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(resolved.command, [...resolved.prefixArgs, '--version'], {
        shell: false,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: buildProbeEnv(),
      });
    } catch (err) {
      finish({ ok: false, error: err instanceof Error ? err.message : String(err) });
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
      finish({ ok: false, timedOut: true, error: 'Version check timed out' });
    }, VERSION_PROBE_TIMEOUT_MS);
    timer.unref?.();

    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => {
      if (stdout.length < 4096) stdout += chunk;
    });

    child.stderr?.setEncoding('utf8');
    child.stderr?.on('data', (chunk: string) => {
      if (stderr.length < 4096) stderr += chunk;
    });

    child.on('error', (err) => {
      finish({ ok: false, error: err.message });
    });

    child.on('close', (code) => {
      const combined = `${stdout}\n${stderr}`.trim();
      const version = extractVersion(combined);
      if (code === 0) {
        finish({ ok: true, version });
      } else {
        finish({
          ok: false,
          version,
          error: combined.slice(0, 200) || `Exited with code ${code ?? 'unknown'}`,
        });
      }
    });
  });
}

export interface DetectClisOptions {
  includeSlowModels?: boolean;
}

async function detectOneCli(
  id: ProviderId,
  overridePath?: string,
  options: DetectClisOptions = {},
): Promise<DetectedCli> {
  const adapter = getAdapter(id);
  const label = adapter.label || PROVIDER_LABELS[id];
  const cleanOverride = overridePath?.trim() || undefined;
  const resolved = resolveExecutable(id, cleanOverride);

  if (!resolved) {
    return {
      id,
      label,
      installed: false,
      overridePath: cleanOverride,
      supportsResume: adapter.supportsResume,
      supportsVerify: adapter.supportsVerify,
      models: [],
      modelsSource: 'none',
      modelsLoading: false,
      error: cleanOverride
        ? `Executable not found or invalid: ${cleanOverride}`
        : 'Not found on PATH',
    };
  }

  const probe = await probeVersion(resolved);
  if (!probe.ok) {
    return {
      id,
      label,
      installed: false,
      version: probe.version,
      resolvedPath: resolved.originalPath,
      overridePath: cleanOverride,
      supportsResume: adapter.supportsResume,
      supportsVerify: adapter.supportsVerify,
      models: [],
      modelsSource: 'none',
      modelsLoading: false,
      error: probe.error,
    };
  }

  const fast = discoverFastCliModels(id);
  if (fast) {
    return {
      id,
      label,
      installed: true,
      version: probe.version,
      resolvedPath: resolved.originalPath,
      overridePath: cleanOverride,
      supportsResume: adapter.supportsResume,
      supportsVerify: adapter.supportsVerify,
      models: fast.models,
      modelsSource: fast.source,
      modelsLoading: false,
    };
  }

  if (options.includeSlowModels) {
    const slow = await discoverSlowCliModels(id, resolved);
    return {
      id,
      label,
      installed: true,
      version: probe.version,
      resolvedPath: resolved.originalPath,
      overridePath: cleanOverride,
      supportsResume: adapter.supportsResume,
      supportsVerify: adapter.supportsVerify,
      models: slow.models,
      modelsSource: slow.source,
      modelsLoading: false,
    };
  }

  return {
    id,
    label,
    installed: true,
    version: probe.version,
    resolvedPath: resolved.originalPath,
    overridePath: cleanOverride,
    supportsResume: adapter.supportsResume,
    supportsVerify: adapter.supportsVerify,
    models: [],
    modelsSource: 'none',
    modelsLoading: id !== 'codex',
  };
}

export async function detectInstalledClis(
  overrides?: Partial<Record<ProviderId, string>>,
  options?: DetectClisOptions,
): Promise<DetectedCli[]> {
  return Promise.all(
    PROVIDER_ORDER.map((id) => detectOneCli(id, overrides?.[id], options)),
  );
}

export async function enrichCliModels(
  clis: DetectedCli[],
  overrides?: Partial<Record<ProviderId, string>>,
  onUpdate?: (updated: DetectedCli[]) => void,
): Promise<DetectedCli[]> {
  let current = [...clis];
  const pending = clis.filter((cli) => cli.installed && cli.modelsLoading);

  await Promise.all(
    pending.map(async (cli) => {
      const cleanOverride = overrides?.[cli.id]?.trim() || cli.overridePath || undefined;
      const resolved = resolveExecutable(cli.id, cleanOverride);
      const discovered = resolved
        ? await discoverSlowCliModels(cli.id, resolved)
        : { models: [], source: 'none' as const };

      current = current.map((item) =>
        item.id === cli.id
          ? {
              ...item,
              models: discovered.models,
              modelsSource: discovered.source,
              modelsLoading: false,
            }
          : item,
      );
      onUpdate?.(current);
    }),
  );

  return current;
}
