import type {
  AgentEvent,
  ChangedFileEntry,
  ProviderId,
  RunRecord,
  ToolKind,
} from '@kumpanya/protocol';

export interface ToolCallItem {
  type: 'tool';
  id: string;
  callId: string;
  toolName: string;
  kind: ToolKind;
  input?: unknown;
  status: 'running' | 'ok' | 'error' | 'denied';
  output: string;
  exitCode?: number;
  error?: string;
  changedFiles?: ChangedFileEntry[];
}

export interface ExplorationGroupItem {
  type: 'exploration';
  id: string;
  calls: ToolCallItem[];
}

export interface AssistantTextItem {
  type: 'assistant_text';
  id: string;
  text: string;
  completed: boolean;
}

export interface ThinkingItem {
  type: 'thinking';
  id: string;
  text: string;
  completed: boolean;
}

export interface ErrorItem {
  type: 'error';
  id: string;
  severity: 'warning' | 'fatal';
  message: string;
  code?: string;
}

export type RunBodyItem =
  | AssistantTextItem
  | ThinkingItem
  | ToolCallItem
  | ExplorationGroupItem
  | ErrorItem;

export interface RunUsageSummary {
  inputTokens?: number;
  cachedInputTokens?: number;
  outputTokens?: number;
  costUsd?: number;
  durationMs?: number;
}

export interface StreamRunBlock {
  run: RunRecord;
  provider: ProviderId;
  items: RunBodyItem[];
  usage: RunUsageSummary | null;
}

function isExplorationKind(kind: ToolKind): boolean {
  return kind === 'file_read' || kind === 'search';
}

export function buildRunStream(
  run: RunRecord,
  events: AgentEvent[]
): StreamRunBlock {
  const rawItems: RunBodyItem[] = [];
  const textByMsgId = new Map<string, AssistantTextItem>();
  const thinkingByBlockId = new Map<string, ThinkingItem>();
  const toolsByCallId = new Map<string, ToolCallItem>();
  const usageTotals: RunUsageSummary = {};
  let hasUsage = false;
  let hasFatalError = false;
  const stderrLines: string[] = [];
  let lastTextItem: AssistantTextItem | null = null;

  for (const ev of events) {
    switch (ev.type) {
      case 'text.delta': {
        let item = textByMsgId.get(ev.messageId);
        if (!item) {
          item = {
            type: 'assistant_text',
            id: `txt_${run.id}_${ev.messageId}`,
            text: '',
            completed: false,
          };
          textByMsgId.set(ev.messageId, item);
          rawItems.push(item);
        }
        item.text += ev.delta;
        lastTextItem = item;
        break;
      }
      case 'text.completed': {
        let item = textByMsgId.get(ev.messageId);
        if (!item) {
          item = {
            type: 'assistant_text',
            id: `txt_${run.id}_${ev.messageId}`,
            text: ev.text,
            completed: true,
          };
          textByMsgId.set(ev.messageId, item);
          rawItems.push(item);
        } else {
          item.text = ev.text || item.text;
          item.completed = true;
        }
        lastTextItem = item;
        break;
      }
      case 'thinking.delta': {
        let item = thinkingByBlockId.get(ev.blockId);
        if (!item) {
          item = {
            type: 'thinking',
            id: `thk_${run.id}_${ev.blockId}`,
            text: '',
            completed: false,
          };
          thinkingByBlockId.set(ev.blockId, item);
          rawItems.push(item);
        }
        item.text += ev.delta;
        break;
      }
      case 'thinking.completed': {
        let item = thinkingByBlockId.get(ev.blockId);
        if (!item) {
          item = {
            type: 'thinking',
            id: `thk_${run.id}_${ev.blockId}`,
            text: ev.text,
            completed: true,
          };
          thinkingByBlockId.set(ev.blockId, item);
          rawItems.push(item);
        } else {
          item.text = ev.text || item.text;
          item.completed = true;
        }
        break;
      }
      case 'tool.started': {
        let tool = toolsByCallId.get(ev.callId);
        if (!tool) {
          tool = {
            type: 'tool',
            id: `tool_${run.id}_${ev.callId}`,
            callId: ev.callId,
            toolName: ev.toolName,
            kind: ev.kind,
            input: ev.input,
            status: 'running',
            output: '',
          };
          toolsByCallId.set(ev.callId, tool);
          rawItems.push(tool);
        }
        break;
      }
      case 'tool.updated': {
        const tool = toolsByCallId.get(ev.callId);
        if (tool && ev.outputDelta) {
          tool.output += ev.outputDelta;
        }
        break;
      }
      case 'tool.completed': {
        let tool = toolsByCallId.get(ev.callId);
        if (!tool) {
          tool = {
            type: 'tool',
            id: `tool_${run.id}_${ev.callId}`,
            callId: ev.callId,
            toolName: ev.toolName,
            kind: 'other',
            status: ev.status,
            output: ev.output ?? '',
            exitCode: ev.exitCode,
            error: ev.error,
            changedFiles: ev.changedFiles,
          };
          toolsByCallId.set(ev.callId, tool);
          rawItems.push(tool);
        } else {
          tool.status = ev.status;
          if (ev.output !== undefined) tool.output = ev.output;
          if (ev.exitCode !== undefined) tool.exitCode = ev.exitCode;
          if (ev.error !== undefined) tool.error = ev.error;
          if (ev.changedFiles) tool.changedFiles = ev.changedFiles;
        }
        break;
      }
      case 'usage.reported': {
        hasUsage = true;
        if (ev.inputTokens !== undefined) {
          usageTotals.inputTokens = (usageTotals.inputTokens ?? 0) + ev.inputTokens;
        }
        if (ev.cachedInputTokens !== undefined) {
          usageTotals.cachedInputTokens =
            (usageTotals.cachedInputTokens ?? 0) + ev.cachedInputTokens;
        }
        if (ev.outputTokens !== undefined) {
          usageTotals.outputTokens = (usageTotals.outputTokens ?? 0) + ev.outputTokens;
        }
        if (ev.costUsd !== undefined) {
          usageTotals.costUsd = ev.costUsd;
        }
        if (ev.durationMs !== undefined) {
          usageTotals.durationMs = ev.durationMs;
        }
        break;
      }
      case 'stderr.line': {
        const trimmed = ev.line.trim();
        if (trimmed) {
          stderrLines.push(trimmed);
        }
        break;
      }
      case 'error': {
        if (ev.severity === 'fatal') {
          hasFatalError = true;
        }
        rawItems.push({
          type: 'error',
          id: `err_${run.id}_${ev.seq}`,
          severity: ev.severity,
          message: ev.message,
          code: ev.code,
        });
        break;
      }
      case 'run.completed': {
        if (ev.finalText && !lastTextItem) {
          rawItems.push({
            type: 'assistant_text',
            id: `final_${run.id}`,
            text: ev.finalText,
            completed: true,
          });
        }
        break;
      }
      default:
        break;
    }
  }

  if (run.status === 'error' && !hasFatalError && stderrLines.length > 0) {
    const tail = stderrLines.slice(-12).join('\n');
    const message = tail.length > 1500 ? `${tail.slice(0, 1500)}…` : tail;
    rawItems.push({
      type: 'error',
      id: `stderr_${run.id}`,
      severity: 'fatal',
      message,
    });
  }

  // Group consecutive exploration tool calls (file_read / search) when there are 2+
  const grouped: RunBodyItem[] = [];
  let pendingExplore: ToolCallItem[] = [];

  const flushExplore = () => {
    if (pendingExplore.length === 0) return;
    if (pendingExplore.length === 1 && pendingExplore[0]) {
      grouped.push(pendingExplore[0]);
    } else {
      const first = pendingExplore[0];
      grouped.push({
        type: 'exploration',
        id: `exp_${run.id}_${first?.callId ?? grouped.length}`,
        calls: [...pendingExplore],
      });
    }
    pendingExplore = [];
  };

  for (const item of rawItems) {
    if (item.type === 'thinking' && !item.text.trim()) continue;
    if (item.type === 'assistant_text' && !item.text.trim()) continue;

    if (item.type === 'tool' && isExplorationKind(item.kind)) {
      pendingExplore.push(item);
    } else {
      flushExplore();
      grouped.push(item);
    }
  }
  flushExplore();

  let usage: RunUsageSummary | null = hasUsage ? usageTotals : null;
  if (!usage && (run.costUsd !== undefined || run.durationMs !== undefined)) {
    usage = { costUsd: run.costUsd, durationMs: run.durationMs };
  }

  return {
    run,
    provider: run.provider,
    items: grouped,
    usage,
  };
}

export function formatDuration(ms?: number): string {
  if (ms === undefined || !Number.isFinite(ms) || ms < 0) return '';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)}s`;
  const mins = Math.floor(seconds / 60);
  const rem = Math.round(seconds % 60);
  return `${mins}m ${rem}s`;
}

export function summarizeToolInput(tool: ToolCallItem): string {
  const input = tool.input;
  if (!input) return '';
  if (typeof input === 'string') return input.slice(0, 140);
  if (typeof input === 'object' && input !== null) {
    const rec = input as Record<string, unknown>;
    if (tool.toolName.endsWith('ask_teammate')) return String(rec.message ?? '').slice(0, 140);
    if (tool.kind === 'mcp') return (tool.toolName.split(/__|[.:]/).pop() ?? '').replaceAll('_', ' ');
    const candidate =
      rec.command ??
      rec.cmd ??
      rec.file_path ??
      rec.path ??
      rec.file ??
      rec.pattern ??
      rec.query ??
      rec.url;
    if (typeof candidate === 'string') return candidate.slice(0, 140);
    if (Array.isArray(candidate)) return candidate.map(String).join(' ').slice(0, 140);
  }
  return '';
}

export function formatToolLabel(tool: ToolCallItem): string {
  const name = tool.toolName;
  if (name === 'Bash' || name === 'shell' || name === 'run_shell_command') return 'Ran command';
  if (name === 'Read' || name === 'read_file') return 'Read file';
  if (name === 'Edit' || name === 'Write' || name === 'replace' || name === 'write_file') {
    return 'Edited file';
  }
  if (name === 'Grep' || name === 'Glob' || name === 'search') return 'Searched';
  return name;
}
