import type {
  AgentEvent,
  ChangedFileEntry,
  EffortLevel,
  PermissionMode,
  ProviderId,
  ToolKind,
} from '@kumpanya/protocol';

/** Tools of Kumpanya that an agent reaches over MCP. */
export interface McpServerRef {
  name: string;
  url: string;
  token: string;
  /** Agents read the token from here, so it never shows up in a process list. */
  tokenEnv: string;
}

export function mcpTokenEnv(
  servers: readonly McpServerRef[] | undefined,
): Record<string, string> | undefined {
  if (!servers?.length) return undefined;
  return Object.fromEntries(servers.map((s) => [s.tokenEnv, s.token]));
}

export interface AdapterRunOptions {
  cwd: string;
  prompt: string;
  sessionId?: string;
  model?: string;
  effort?: EffortLevel;
  permissionMode?: PermissionMode;
  /** Folders outside cwd the agent may read, for attached files. */
  extraDirs?: string[];
  mcpServers?: readonly McpServerRef[];
  /** The user reads this run and can allow a command afterwards. */
  canAllowCommands?: boolean;
  /** The one command line the user allowed for this run. */
  allowCommand?: string;
}

export interface AdapterVerifyOptions {
  cwd: string;
  prompt: string;
  model?: string;
  schemaJson?: string;
}

export interface AdapterInvocationSpec {
  binName: string;
  args: string[];
  stdinPrompt?: string;
  env?: Record<string, string | undefined>;
}

export interface AdapterParserContext {
  runId: string;
  taskId: string;
  provider: ProviderId;
  nextSeq: () => number;
  now?: () => string;
}

export interface AdapterParser {
  pushLine(line: string): AgentEvent[];
  flush(): AgentEvent[];
}

export interface CliAdapter {
  id: ProviderId;
  label: string;
  supportsResume: boolean;
  supportsVerify: boolean;
  /** False when MCP servers cannot be passed to a single run. */
  supportsMcp: boolean;
  buildRunSpec(opts: AdapterRunOptions): AdapterInvocationSpec;
  buildVerifySpec(opts: AdapterVerifyOptions): AdapterInvocationSpec;
  createParser(ctx: AdapterParserContext): AdapterParser;
}

export function makeEventBase(ctx: AdapterParserContext) {
  return {
    seq: ctx.nextSeq(),
    ts: ctx.now ? ctx.now() : new Date().toISOString(),
    runId: ctx.runId,
    taskId: ctx.taskId,
    provider: ctx.provider,
  };
}

export function safeParseJsonRecord(line: string): Record<string, unknown> | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

export function asRecord(value: unknown): Record<string, unknown> | null {
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

export function asString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

export function asNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

export function classifyToolKind(toolName: string): ToolKind {
  const n = toolName.toLowerCase();
  if (n.startsWith('mcp__') || n.startsWith('mcp:') || n.includes('mcp_')) {
    return 'mcp';
  }
  if (
    n === 'bash' ||
    n === 'shell' ||
    n === 'run_shell_command' ||
    n === 'execute' ||
    n === 'command_execution' ||
    n === 'terminal' ||
    n.includes('shell') ||
    n.includes('command')
  ) {
    return 'shell';
  }
  if (
    n === 'read' ||
    n === 'read_file' ||
    n === 'view' ||
    n === 'read_many_files' ||
    n === 'cat' ||
    n.includes('read_file')
  ) {
    return 'file_read';
  }
  if (
    n === 'write' ||
    n === 'edit' ||
    n === 'multiedit' ||
    n === 'notebookedit' ||
    n === 'write_file' ||
    n === 'replace' ||
    n === 'patch' ||
    n === 'apply_patch' ||
    n === 'file_change' ||
    n.includes('edit') ||
    n.includes('write') ||
    n.includes('create_file')
  ) {
    return 'file_write';
  }
  if (
    n === 'grep' ||
    n === 'glob' ||
    n === 'ls' ||
    n === 'list_directory' ||
    n === 'search_file_content' ||
    n === 'find_files' ||
    n === 'find' ||
    n.includes('search')
  ) {
    return 'search';
  }
  if (
    n === 'webfetch' ||
    n === 'websearch' ||
    n === 'web_fetch' ||
    n === 'web_search' ||
    n === 'google_web_search' ||
    n.includes('web')
  ) {
    return 'web';
  }
  return 'other';
}

export function extractTextFromUnknown(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  if (Array.isArray(value)) {
    const parts: string[] = [];
    for (const entry of value) {
      if (typeof entry === 'string') {
        parts.push(entry);
      } else {
        const rec = asRecord(entry);
        if (rec && typeof rec['text'] === 'string') {
          parts.push(rec['text']);
        }
      }
    }
    return parts.join('\n');
  }
  const rec = asRecord(value);
  if (rec) {
    if (typeof rec['text'] === 'string') {
      return rec['text'];
    }
    if (typeof rec['message'] === 'string') {
      return rec['message'];
    }
    if (typeof rec['output'] === 'string') {
      return rec['output'];
    }
    try {
      return JSON.stringify(rec);
    } catch {
      return '';
    }
  }
  if (value === undefined || value === null) {
    return '';
  }
  return String(value);
}

export function normalizeChangedFiles(rawChanges: unknown): ChangedFileEntry[] {
  if (!Array.isArray(rawChanges)) {
    return [];
  }
  const result: ChangedFileEntry[] = [];
  for (const item of rawChanges) {
    const rec = asRecord(item);
    if (!rec) continue;
    const filePath = asString(rec['path']) ?? asString(rec['file']);
    if (!filePath) continue;
    const rawKind = (asString(rec['kind']) ?? asString(rec['type']) ?? 'update').toLowerCase();
    const kind: ChangedFileEntry['kind'] =
      rawKind === 'add' || rawKind === 'create' || rawKind === 'added'
        ? 'add'
        : rawKind === 'delete' || rawKind === 'remove' || rawKind === 'deleted'
          ? 'delete'
          : 'update';
    result.push({ path: filePath, kind });
  }
  return result;
}
