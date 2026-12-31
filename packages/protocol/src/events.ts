import type { ProviderId, ToolKind } from './providers.js';

export interface AgentEventBase {
  seq: number;
  ts: string;
  runId: string;
  taskId: string;
  provider: ProviderId;
}

export interface ChangedFileEntry {
  path: string;
  kind: 'add' | 'update' | 'delete';
}

export type AgentEventPayload =
  | {
      type: 'session.started';
      sessionId: string;
      model?: string;
      cwd?: string;
      resumed: boolean;
    }
  | { type: 'turn.started'; turnIndex: number }
  | {
      type: 'text.delta';
      messageId: string;
      delta: string;
      parentCallId?: string;
    }
  | {
      type: 'text.completed';
      messageId: string;
      text: string;
      parentCallId?: string;
    }
  | { type: 'thinking.delta'; blockId: string; delta: string }
  | { type: 'thinking.completed'; blockId: string; text: string }
  | {
      type: 'tool.started';
      callId: string;
      toolName: string;
      kind: ToolKind;
      input?: unknown;
      parentCallId?: string;
    }
  | {
      type: 'tool.updated';
      callId: string;
      outputDelta?: string;
      status?: string;
    }
  | {
      type: 'tool.completed';
      callId: string;
      toolName: string;
      status: 'ok' | 'error' | 'denied';
      output?: string;
      exitCode?: number;
      error?: string;
      changedFiles?: ChangedFileEntry[];
    }
  | {
      type: 'usage.reported';
      inputTokens?: number;
      cachedInputTokens?: number;
      outputTokens?: number;
      costUsd?: number;
    }
  | { type: 'stderr.line'; line: string }
  | {
      type: 'error';
      severity: 'warning' | 'fatal';
      code?: string;
      message: string;
      /** The command the user has to allow, when `code` is `COMMAND_NOT_ALLOWED`. */
      command?: string;
    }
  | {
      type: 'run.completed';
      status: 'success' | 'error' | 'cancelled';
      exitCode: number | null;
      signal?: string;
      sessionId?: string;
      finalText?: string;
    };

export type AgentEvent = AgentEventBase & AgentEventPayload;

/** The last thing an agent said in a run. */
export function getFinalText(events: readonly AgentEvent[]): string {
  let text = '';
  for (const event of events) {
    if (event.type === 'text.completed' && !event.parentCallId) text = event.text;
    else if (event.type === 'run.completed' && event.finalText) text = event.finalText;
  }
  return text.trim();
}
