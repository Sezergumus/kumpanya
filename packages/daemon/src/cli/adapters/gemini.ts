import type { AgentEvent, PermissionMode } from '@stave/protocol';
import {
  asNumber,
  asRecord,
  asString,
  classifyToolKind,
  extractTextFromUnknown,
  makeEventBase,
  safeParseJsonRecord,
  type AdapterInvocationSpec,
  type AdapterParser,
  type AdapterParserContext,
  type AdapterRunOptions,
  type AdapterVerifyOptions,
  type CliAdapter,
} from './types.js';

function mapApprovalMode(mode?: PermissionMode): string {
  switch (mode) {
    case 'plan':
      return 'plan';
    case 'turbo':
      return 'yolo';
    case 'auto':
    default:
      return 'auto_edit';
  }
}

function createGeminiParser(ctx: AdapterParserContext): AdapterParser {
  const toolNameById = new Map<string, string>();
  let sessionId: string | undefined;
  let assistantMessageBuffer = '';
  let assistantMessageHasDeltas = false;
  let messageCounter = 0;
  let currentMessageId = 'gemini-msg-0';
  let lastFinalText: string | undefined;

  const flushAssistantBuffer = (events: AgentEvent[]) => {
    if (assistantMessageBuffer.length > 0 && assistantMessageHasDeltas) {
      events.push({
        ...makeEventBase(ctx),
        type: 'text.completed',
        messageId: currentMessageId,
        text: assistantMessageBuffer,
      });
      lastFinalText = assistantMessageBuffer;
    }
    assistantMessageBuffer = '';
    assistantMessageHasDeltas = false;
  };

  return {
    pushLine(line: string): AgentEvent[] {
      if (line.trim().length === 0) {
        return [];
      }

      const obj = safeParseJsonRecord(line);
      if (!obj) {
        return [{ ...makeEventBase(ctx), type: 'stderr.line', line }];
      }

      const events: AgentEvent[] = [];
      const type = asString(obj['type']);

      if (type === 'init') {
        const sid = asString(obj['session_id']);
        if (sid) {
          sessionId = sid;
          events.push({
            ...makeEventBase(ctx),
            type: 'session.started',
            sessionId: sid,
            model: asString(obj['model']),
            resumed: false,
          });
        }
        return events;
      }

      if (type === 'message') {
        const role = asString(obj['role']);
        if (role !== 'assistant') {
          // Ignore echoed user messages and non-assistant roles.
          return events;
        }
        const content = asString(obj['content']);
        if (content === undefined) {
          return events;
        }

        const isDelta = obj['delta'] === true;
        if (isDelta) {
          if (!assistantMessageHasDeltas) {
            messageCounter++;
            currentMessageId = `gemini-msg-${messageCounter}`;
            assistantMessageHasDeltas = true;
            assistantMessageBuffer = '';
          }
          if (content.length > 0) {
            assistantMessageBuffer += content;
            events.push({
              ...makeEventBase(ctx),
              type: 'text.delta',
              messageId: currentMessageId,
              delta: content,
            });
          }
        } else {
          flushAssistantBuffer(events);
          if (content.length > 0) {
            messageCounter++;
            currentMessageId = `gemini-msg-${messageCounter}`;
            events.push({
              ...makeEventBase(ctx),
              type: 'text.delta',
              messageId: currentMessageId,
              delta: content,
            });
            events.push({
              ...makeEventBase(ctx),
              type: 'text.completed',
              messageId: currentMessageId,
              text: content,
            });
            lastFinalText = content;
          }
        }
        return events;
      }

      if (type === 'tool_use') {
        flushAssistantBuffer(events);
        const toolName = asString(obj['tool_name']) ?? 'tool';
        const toolId = asString(obj['tool_id']) ?? `gemini-tool-${toolNameById.size + 1}`;
        toolNameById.set(toolId, toolName);
        events.push({
          ...makeEventBase(ctx),
          type: 'tool.started',
          callId: toolId,
          toolName,
          kind: classifyToolKind(toolName),
          input: obj['parameters'],
        });
        return events;
      }

      if (type === 'tool_result') {
        const toolId = asString(obj['tool_id']) ?? 'unknown';
        const toolName = toolNameById.get(toolId) ?? 'tool';
        const rawStatus = asString(obj['status'])?.toLowerCase();
        const errText =
          obj['error'] !== undefined && obj['error'] !== null
            ? extractTextFromUnknown(obj['error'])
            : undefined;
        const status: 'ok' | 'error' | 'denied' =
          rawStatus === 'denied' || rawStatus === 'cancelled'
            ? 'denied'
            : rawStatus === 'error' || Boolean(errText)
              ? 'error'
              : 'ok';
        const output =
          obj['output'] !== undefined ? extractTextFromUnknown(obj['output']) : undefined;

        events.push({
          ...makeEventBase(ctx),
          type: 'tool.completed',
          callId: toolId,
          toolName,
          status,
          output,
          ...(errText ? { error: errText } : {}),
        });
        return events;
      }

      if (type === 'error') {
        const severity = asString(obj['severity']) === 'warning' ? 'warning' : 'fatal';
        const message = asString(obj['message']) ?? 'Gemini CLI error';
        events.push({
          ...makeEventBase(ctx),
          type: 'error',
          severity,
          message,
        });
        return events;
      }

      if (type === 'result') {
        flushAssistantBuffer(events);
        const stats = asRecord(obj['stats']);
        if (stats) {
          const inputTokens = asNumber(stats['input_tokens']);
          const cachedInputTokens =
            asNumber(stats['cached']) ?? asNumber(stats['cached_input_tokens']);
          const outputTokens = asNumber(stats['output_tokens']);
          const durationMs = asNumber(stats['duration_ms']);

          if (
            inputTokens !== undefined ||
            cachedInputTokens !== undefined ||
            outputTokens !== undefined ||
            durationMs !== undefined
          ) {
            events.push({
              ...makeEventBase(ctx),
              type: 'usage.reported',
              inputTokens,
              cachedInputTokens,
              outputTokens,
              durationMs,
            });
          }
        }

        const rawStatus = asString(obj['status'])?.toLowerCase();
        const isError = rawStatus === 'error' || rawStatus === 'failed';
        events.push({
          ...makeEventBase(ctx),
          type: 'run.completed',
          status: isError ? 'error' : 'success',
          exitCode: isError ? 1 : 0,
          sessionId,
          finalText: lastFinalText,
        });
        return events;
      }

      return events;
    },

    flush(): AgentEvent[] {
      const events: AgentEvent[] = [];
      flushAssistantBuffer(events);
      return events;
    },
  };
}

export const geminiAdapter: CliAdapter = {
  id: 'gemini',
  label: 'Gemini CLI',
  supportsResume: true,
  supportsVerify: true,

  buildRunSpec(opts: AdapterRunOptions): AdapterInvocationSpec {
    const args = [
      '-p',
      '',
      '-o',
      'stream-json',
      '--skip-trust',
      '--approval-mode',
      mapApprovalMode(opts.permissionMode),
    ];
    const model = opts.model?.trim();
    if (model) {
      args.push('-m', model);
    }
    if (opts.sessionId) {
      args.push('--resume', opts.sessionId);
    }
    return {
      binName: 'gemini',
      args,
      stdinPrompt: opts.prompt,
    };
  },

  buildVerifySpec(opts: AdapterVerifyOptions): AdapterInvocationSpec {
    const args = ['-p', '', '-o', 'stream-json', '--skip-trust', '--approval-mode', 'plan'];
    const model = opts.model?.trim();
    if (model) {
      args.push('-m', model);
    }
    return {
      binName: 'gemini',
      args,
      stdinPrompt: opts.prompt,
    };
  },

  createParser: createGeminiParser,
};
