import type { AgentEvent } from '@kumpanya/protocol';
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
  mcpTokenEnv,
} from './types.js';

function createOpenCodeParser(ctx: AdapterParserContext): AdapterParser {
  let sessionId: string | undefined;
  let turnIndex = 0;
  let textCounter = 0;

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
      const part = asRecord(obj['part']);

      const sid =
        asString(obj['sessionID']) ??
        asString(obj['session_id']) ??
        asString(part?.['sessionID']);
      if (sid && !sessionId) {
        sessionId = sid;
        events.push({
          ...makeEventBase(ctx),
          type: 'session.started',
          sessionId: sid,
          resumed: false,
        });
      }

      if (type === 'step_start') {
        events.push({
          ...makeEventBase(ctx),
          type: 'turn.started',
          turnIndex: turnIndex++,
        });
        return events;
      }

      if (type === 'text') {
        const text = asString(part?.['text']) ?? asString(obj['text']) ?? '';
        if (text.length > 0) {
          const messageId =
            asString(part?.['id']) ?? `opencode-msg-${++textCounter}`;
          events.push({
            ...makeEventBase(ctx),
            type: 'text.delta',
            messageId,
            delta: text,
          });
          events.push({
            ...makeEventBase(ctx),
            type: 'text.completed',
            messageId,
            text,
          });
        }
        return events;
      }

      if (type === 'tool_use') {
        const state = asRecord(part?.['state']);
        const callId =
          asString(part?.['callID']) ??
          asString(part?.['id']) ??
          asString(obj['callId']) ??
          `opencode-tool-${turnIndex}`;
        const toolName =
          asString(part?.['tool']) ?? asString(obj['tool']) ?? 'tool';
        const statusRaw = asString(state?.['status'])?.toLowerCase();

        events.push({
          ...makeEventBase(ctx),
          type: 'tool.started',
          callId,
          toolName,
          kind: classifyToolKind(toolName),
          input: state?.['input'] ?? part?.['input'],
        });

        if (statusRaw === 'completed' || statusRaw === 'error') {
          const isError = statusRaw === 'error';
          const output =
            state?.['output'] !== undefined
              ? extractTextFromUnknown(state['output'])
              : undefined;
          const error =
            state?.['error'] !== undefined
              ? extractTextFromUnknown(state['error'])
              : isError
                ? output
                : undefined;
          events.push({
            ...makeEventBase(ctx),
            type: 'tool.completed',
            callId,
            toolName,
            status: isError ? 'error' : 'ok',
            output,
            ...(error ? { error } : {}),
          });
        }
        return events;
      }

      if (type === 'step_finish') {
        const tokens = asRecord(part?.['tokens']);
        const cache = asRecord(tokens?.['cache']);
        const inputTokens = asNumber(tokens?.['input']);
        const outputTokens = asNumber(tokens?.['output']);
        const cachedInputTokens = asNumber(cache?.['read']);
        const costUsd = asNumber(part?.['cost']);

        if (
          inputTokens !== undefined ||
          outputTokens !== undefined ||
          cachedInputTokens !== undefined ||
          costUsd !== undefined
        ) {
          events.push({
            ...makeEventBase(ctx),
            type: 'usage.reported',
            inputTokens,
            cachedInputTokens,
            outputTokens,
            costUsd,
          });
        }
        return events;
      }

      return events;
    },

    flush(): AgentEvent[] {
      return [];
    },
  };
}

export const opencodeAdapter: CliAdapter = {
  id: 'opencode',
  label: 'OpenCode',
  supportsResume: true,
  supportsVerify: true,
  supportsMcp: true,

  buildRunSpec(opts: AdapterRunOptions): AdapterInvocationSpec {
    const args = ['run', '--format', 'json', '--standalone'];
    if (opts.permissionMode !== 'plan') {
      args.push('--auto');
    }
    args.push('--thinking');
    const model = opts.model?.trim();
    if (model) {
      const modelArg =
        opts.effort && !model.includes('#') ? `${model}#${opts.effort}` : model;
      args.push('-m', modelArg);
    }
    if (opts.sessionId) {
      args.push('--session', opts.sessionId);
    }
    args.push(opts.prompt);
    return {
      binName: 'opencode',
      args,
      env: opts.mcpServers?.length
        ? {
            ...mcpTokenEnv(opts.mcpServers),
            OPENCODE_CONFIG_CONTENT: JSON.stringify({
              mcp: {
                servers: Object.fromEntries(
                  opts.mcpServers.map(({ name, url, tokenEnv }) => [
                    name,
                    {
                      type: 'remote',
                      url,
                      oauth: false,
                      headers: { Authorization: `Bearer {env:${tokenEnv}}` },
                    },
                  ]),
                ),
              },
            }),
          }
        : undefined,
    };
  },

  buildVerifySpec(opts: AdapterVerifyOptions): AdapterInvocationSpec {
    const args = ['run', '--format', 'json', '--standalone', '--thinking'];
    const model = opts.model?.trim();
    if (model) {
      args.push('-m', model);
    }
    args.push(opts.prompt);
    return {
      binName: 'opencode',
      args,
    };
  },

  createParser: createOpenCodeParser,
};
