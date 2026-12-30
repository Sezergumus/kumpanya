import type { AgentEvent } from '@kumpanya/protocol';
import {
  asNumber,
  asRecord,
  asString,
  extractTextFromUnknown,
  makeEventBase,
  normalizeChangedFiles,
  safeParseJsonRecord,
  type AdapterInvocationSpec,
  type AdapterParser,
  type AdapterParserContext,
  type AdapterRunOptions,
  type AdapterVerifyOptions,
  type CliAdapter,
  BROWSER_MCP_NAME,
  BROWSER_TOKEN_ENV,
} from './types.js';

function createCodexParser(ctx: AdapterParserContext): AdapterParser {
  const textByItem = new Map<string, string>();
  const reasoningByItem = new Map<string, string>();
  const shellOutputByItem = new Map<string, string>();
  const startedTools = new Set<string>();
  const completedTools = new Set<string>();

  let itemCounter = 0;
  let turnIndex = 0;

  const emitDeltaAndTrack = (
    map: Map<string, string>,
    id: string,
    fullText: string,
  ): string | undefined => {
    const prev = map.get(id) ?? '';
    if (fullText.length > prev.length && fullText.startsWith(prev)) {
      map.set(id, fullText);
      return fullText.slice(prev.length);
    }
    if (fullText !== prev && prev.length === 0) {
      map.set(id, fullText);
      return fullText;
    }
    map.set(id, fullText);
    return undefined;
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

      if (type === 'thread.started') {
        const threadId = asString(obj['thread_id']);
        if (threadId) {
          events.push({
            ...makeEventBase(ctx),
            type: 'session.started',
            sessionId: threadId,
            resumed: false,
          });
        }
        return events;
      }

      if (type === 'turn.started') {
        events.push({
          ...makeEventBase(ctx),
          type: 'turn.started',
          turnIndex: turnIndex++,
        });
        return events;
      }

      if (
        type === 'item.started' ||
        type === 'item.updated' ||
        type === 'item.completed'
      ) {
        const item = asRecord(obj['item']);
        if (!item) return events;

        const itemId = asString(item['id']) ?? `codex-item-${++itemCounter}`;
        const itemType = asString(item['type']);

        if (itemType === 'agent_message') {
          const text = asString(item['text']) ?? '';
          const delta = emitDeltaAndTrack(textByItem, itemId, text);
          if (delta) {
            events.push({
              ...makeEventBase(ctx),
              type: 'text.delta',
              messageId: itemId,
              delta,
            });
          }
          if (type === 'item.completed') {
            events.push({
              ...makeEventBase(ctx),
              type: 'text.completed',
              messageId: itemId,
              text,
            });
          }
          return events;
        }

        if (itemType === 'reasoning') {
          const rawSummary = item['summary'];
          const text =
            asString(item['text']) ??
            (Array.isArray(rawSummary)
              ? rawSummary.filter((s): s is string => typeof s === 'string').join('\n')
              : '');
          const delta = emitDeltaAndTrack(reasoningByItem, itemId, text);
          if (delta) {
            events.push({
              ...makeEventBase(ctx),
              type: 'thinking.delta',
              blockId: itemId,
              delta,
            });
          }
          if (type === 'item.completed' && text.length > 0) {
            events.push({
              ...makeEventBase(ctx),
              type: 'thinking.completed',
              blockId: itemId,
              text,
            });
          }
          return events;
        }

        if (itemType === 'command_execution') {
          const command = asString(item['command']) ?? '';
          const aggregatedOutput = asString(item['aggregated_output']);
          const itemStatus = asString(item['status']);

          if (!startedTools.has(itemId) && (type === 'item.started' || type === 'item.completed')) {
            startedTools.add(itemId);
            events.push({
              ...makeEventBase(ctx),
              type: 'tool.started',
              callId: itemId,
              toolName: 'shell',
              kind: 'shell',
              input: { command },
            });
          }

          if (type === 'item.updated') {
            const outputDelta =
              aggregatedOutput !== undefined
                ? emitDeltaAndTrack(shellOutputByItem, itemId, aggregatedOutput)
                : undefined;
            if (outputDelta || itemStatus) {
              events.push({
                ...makeEventBase(ctx),
                type: 'tool.updated',
                callId: itemId,
                ...(outputDelta ? { outputDelta } : {}),
                ...(itemStatus ? { status: itemStatus } : {}),
              });
            }
          }

          if (type === 'item.completed' && !completedTools.has(itemId)) {
            completedTools.add(itemId);
            const exitCode = asNumber(item['exit_code']);
            const failed =
              itemStatus === 'failed' || (exitCode !== undefined && exitCode !== 0);
            events.push({
              ...makeEventBase(ctx),
              type: 'tool.completed',
              callId: itemId,
              toolName: 'shell',
              status: failed ? 'error' : 'ok',
              output: aggregatedOutput,
              exitCode,
              ...(failed ? { error: aggregatedOutput || `Command exited with code ${exitCode ?? 'error'}` } : {}),
            });
          }
          return events;
        }

        if (itemType === 'file_change') {
          const changedFiles = normalizeChangedFiles(item['changes']);
          const itemStatus = asString(item['status']);

          if (!startedTools.has(itemId) && (type === 'item.started' || type === 'item.completed')) {
            startedTools.add(itemId);
            events.push({
              ...makeEventBase(ctx),
              type: 'tool.started',
              callId: itemId,
              toolName: 'file_change',
              kind: 'file_write',
              input: { changes: item['changes'] ?? changedFiles },
            });
          }

          if (type === 'item.completed' && !completedTools.has(itemId)) {
            completedTools.add(itemId);
            const failed = itemStatus === 'failed';
            const summary = changedFiles.map((c) => `${c.kind}: ${c.path}`).join('\n');
            events.push({
              ...makeEventBase(ctx),
              type: 'tool.completed',
              callId: itemId,
              toolName: 'file_change',
              status: failed ? 'error' : 'ok',
              output: summary || undefined,
              changedFiles,
              ...(failed ? { error: summary || 'File change failed' } : {}),
            });
          }
          return events;
        }

        if (itemType === 'mcp_tool_call') {
          const server = asString(item['server']);
          const tool = asString(item['tool']);
          const toolName = tool ? (server ? `${server}.${tool}` : tool) : 'mcp';
          const itemStatus = asString(item['status']);

          if (!startedTools.has(itemId) && (type === 'item.started' || type === 'item.completed')) {
            startedTools.add(itemId);
            events.push({
              ...makeEventBase(ctx),
              type: 'tool.started',
              callId: itemId,
              toolName,
              kind: 'mcp',
              input: item['arguments'],
            });
          }

          if (type === 'item.completed' && !completedTools.has(itemId)) {
            completedTools.add(itemId);
            const errText =
              item['error'] !== undefined ? extractTextFromUnknown(item['error']) : undefined;
            const failed = itemStatus === 'failed' || Boolean(errText);
            events.push({
              ...makeEventBase(ctx),
              type: 'tool.completed',
              callId: itemId,
              toolName,
              status: failed ? 'error' : 'ok',
              output:
                item['result'] !== undefined
                  ? extractTextFromUnknown(item['result'])
                  : undefined,
              ...(failed ? { error: errText || 'MCP tool call failed' } : {}),
            });
          }
          return events;
        }

        if (itemType === 'web_search') {
          const query = asString(item['query']);
          if (!startedTools.has(itemId) && (type === 'item.started' || type === 'item.completed')) {
            startedTools.add(itemId);
            events.push({
              ...makeEventBase(ctx),
              type: 'tool.started',
              callId: itemId,
              toolName: 'web_search',
              kind: 'web',
              input: query !== undefined ? { query } : undefined,
            });
          }
          if (type === 'item.completed' && !completedTools.has(itemId)) {
            completedTools.add(itemId);
            events.push({
              ...makeEventBase(ctx),
              type: 'tool.completed',
              callId: itemId,
              toolName: 'web_search',
              status: 'ok',
              output: query,
            });
          }
          return events;
        }

        if (itemType === 'error') {
          events.push({
            ...makeEventBase(ctx),
            type: 'error',
            severity: 'warning',
            message: asString(item['message']) ?? JSON.stringify(item),
          });
          return events;
        }

        return events;
      }

      if (type === 'turn.completed') {
        const usage = asRecord(obj['usage']);
        if (usage) {
          const inputTokens = asNumber(usage['input_tokens']);
          const cachedInputTokens = asNumber(usage['cached_input_tokens']);
          const outputTokens = asNumber(usage['output_tokens']);
          if (
            inputTokens !== undefined ||
            cachedInputTokens !== undefined ||
            outputTokens !== undefined
          ) {
            events.push({
              ...makeEventBase(ctx),
              type: 'usage.reported',
              inputTokens,
              cachedInputTokens,
              outputTokens,
            });
          }
        }
        return events;
      }

      if (type === 'turn.failed') {
        const err = asRecord(obj['error']);
        events.push({
          ...makeEventBase(ctx),
          type: 'error',
          severity: 'fatal',
          message: asString(err?.['message']) ?? asString(obj['message']) ?? 'Codex turn failed',
        });
        return events;
      }

      if (type === 'error') {
        const err = asRecord(obj['error']);
        events.push({
          ...makeEventBase(ctx),
          type: 'error',
          severity: 'fatal',
          message: asString(obj['message']) ?? asString(err?.['message']) ?? 'Codex error',
        });
        return events;
      }

      return events;
    },

    flush(): AgentEvent[] {
      return [];
    },
  };
}

export const codexAdapter: CliAdapter = {
  id: 'codex',
  label: 'Codex',
  supportsResume: true,
  supportsVerify: true,

  buildRunSpec(opts: AdapterRunOptions): AdapterInvocationSpec {
    const model = opts.model?.trim();
    const server = `mcp_servers.${BROWSER_MCP_NAME}`;
    const browserArgs = opts.browser
      ? [
          '-c',
          `${server}.url="${opts.browser.url}"`,
          '-c',
          `${server}.bearer_token_env_var="${BROWSER_TOKEN_ENV}"`,
          '-c',
          `${server}.default_tools_approval_mode="approve"`,
        ]
      : [];
    const env = opts.browser ? { [BROWSER_TOKEN_ENV]: opts.browser.token } : undefined;

    if (opts.sessionId) {
      const resumeArgs = ['exec', 'resume', '--json', '--skip-git-repo-check'];
      if (model) {
        resumeArgs.push('-m', model);
      }
      if (opts.effort) {
        resumeArgs.push('-c', `model_reasoning_effort="${opts.effort}"`);
      }
      if (opts.permissionMode === 'turbo') {
        resumeArgs.push('--dangerously-bypass-approvals-and-sandbox');
      } else {
        const sandbox = opts.permissionMode === 'plan' ? 'read-only' : 'workspace-write';
        resumeArgs.push('-c', `sandbox_mode="${sandbox}"`);
      }
      resumeArgs.push(...browserArgs, opts.sessionId, '-');
      return {
        binName: 'codex',
        args: resumeArgs,
        stdinPrompt: opts.prompt,
        env,
      };
    }

    const args = ['exec', '--json', '--skip-git-repo-check', '-C', opts.cwd];
    if (opts.permissionMode === 'plan') {
      args.push('-s', 'read-only');
    } else if (opts.permissionMode === 'turbo') {
      args.push('--dangerously-bypass-approvals-and-sandbox');
    } else {
      // --approve-for-me uses workspace-write sandbox and conflicts with -s/--sandbox.
      args.push('--approve-for-me');
    }
    if (model) {
      args.push('-m', model);
    }
    if (opts.effort) {
      args.push('-c', `model_reasoning_effort="${opts.effort}"`);
    }
    args.push(...browserArgs, '--color', 'never', '-');

    return {
      binName: 'codex',
      args,
      stdinPrompt: opts.prompt,
      env,
    };
  },

  buildVerifySpec(opts: AdapterVerifyOptions): AdapterInvocationSpec {
    const args = ['exec', '--skip-git-repo-check', '-C', opts.cwd, '-s', 'read-only'];
    const model = opts.model?.trim();
    if (model) {
      args.push('-m', model);
    }
    args.push('--json', '--ephemeral', '--color', 'never', '-');
    return {
      binName: 'codex',
      args,
      stdinPrompt: opts.prompt,
    };
  },

  createParser: createCodexParser,
};
