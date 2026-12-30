import type { AgentEvent, PermissionMode } from '@kumpanya/protocol';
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

function permissionArgs(mode?: PermissionMode): string[] {
  switch (mode) {
    case 'plan':
      return ['--permission-mode', 'plan', '--restricted'];
    case 'turbo':
      return ['--permission-mode', 'bypassPermissions', '--allow-dangerously-skip-permissions'];
    case 'auto':
    default:
      return ['--permission-mode', 'acceptEdits'];
  }
}

function createClaudeParser(ctx: AdapterParserContext): AdapterParser {
  const toolNameById = new Map<string, string>();
  const emittedToolIds = new Set<string>();
  const streamBlockTypes = new Map<number, string>();
  const streamBlockIds = new Map<number, string>();
  const streamedTextByBlock = new Map<number, string>();
  const streamedThinkingByBlock = new Map<number, string>();

  let messageCounter = 0;
  let currentMessageId = 'msg-0';
  let currentMessageHadTextDeltas = false;
  let currentMessageHadThinkingDeltas = false;
  let sessionId: string | undefined;
  let lastText: string | undefined;
  let completed = false;

  const resetStreamState = () => {
    currentMessageHadTextDeltas = false;
    currentMessageHadThinkingDeltas = false;
    streamBlockTypes.clear();
    streamBlockIds.clear();
    streamedTextByBlock.clear();
    streamedThinkingByBlock.clear();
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

      if (type === 'system' && asString(obj['subtype']) === 'init') {
        const sid = asString(obj['session_id']);
        if (sid) {
          sessionId = sid;
          events.push({
            ...makeEventBase(ctx),
            type: 'session.started',
            sessionId: sid,
            model: asString(obj['model']),
            cwd: asString(obj['cwd']),
            resumed: false,
          });
        }
        return events;
      }

      if (type === 'stream_event') {
        const ev = asRecord(obj['event']);
        if (!ev) return events;
        const evType = asString(ev['type']);
        const parentCallId = asString(obj['parent_tool_use_id']);

        if (evType === 'message_start') {
          messageCounter++;
          const msg = asRecord(ev['message']);
          currentMessageId = asString(msg?.['id']) ?? `msg-${messageCounter}`;
          resetStreamState();
          return events;
        }

        if (evType === 'content_block_start') {
          const index = asNumber(ev['index']) ?? 0;
          const block = asRecord(ev['content_block']);
          const blockType = asString(block?.['type']);
          if (blockType) {
            streamBlockTypes.set(index, blockType);
            const blockId = asString(block?.['id']) ?? `${currentMessageId}-block-${index}`;
            streamBlockIds.set(index, blockId);
          }
          return events;
        }

        if (evType === 'content_block_delta') {
          const index = asNumber(ev['index']) ?? 0;
          const delta = asRecord(ev['delta']);
          const deltaType = asString(delta?.['type']);

          if (deltaType === 'text_delta') {
            const textDelta = asString(delta?.['text']);
            if (textDelta) {
              currentMessageHadTextDeltas = true;
              streamedTextByBlock.set(
                index,
                (streamedTextByBlock.get(index) ?? '') + textDelta,
              );
              events.push({
                ...makeEventBase(ctx),
                type: 'text.delta',
                messageId: currentMessageId,
                delta: textDelta,
                ...(parentCallId ? { parentCallId } : {}),
              });
            }
          } else if (deltaType === 'thinking_delta') {
            const thinkingDelta = asString(delta?.['thinking']);
            if (thinkingDelta) {
              currentMessageHadThinkingDeltas = true;
              const blockId =
                streamBlockIds.get(index) ?? `${currentMessageId}-thinking-${index}`;
              streamedThinkingByBlock.set(
                index,
                (streamedThinkingByBlock.get(index) ?? '') + thinkingDelta,
              );
              events.push({
                ...makeEventBase(ctx),
                type: 'thinking.delta',
                blockId,
                delta: thinkingDelta,
              });
            }
          }
          return events;
        }

        return events;
      }

      if (type === 'assistant') {
        const msg = asRecord(obj['message']);
        const msgId = asString(msg?.['id']) ?? currentMessageId;
        const parentCallId = asString(obj['parent_tool_use_id']);
        const content = Array.isArray(msg?.['content']) ? msg['content'] : [];

        const textParts: string[] = [];
        const thinkingEntries: Array<{ blockId: string; text: string }> = [];

        for (let i = 0; i < content.length; i++) {
          const block = asRecord(content[i]);
          if (!block) continue;
          const blockType = asString(block['type']);

          if (blockType === 'text') {
            const text = asString(block['text']);
            if (text !== undefined) {
              textParts.push(text);
            }
          } else if (blockType === 'thinking') {
            const thinking = asString(block['thinking']);
            if (thinking !== undefined && thinking.length > 0) {
              const blockId = streamBlockIds.get(i) ?? `${msgId}-thinking-${i}`;
              thinkingEntries.push({ blockId, text: thinking });
            }
          } else if (blockType === 'tool_use') {
            const callId = asString(block['id']) ?? `${msgId}-tool-${i}`;
            const toolName = asString(block['name']) ?? 'tool';
            toolNameById.set(callId, toolName);
            if (!emittedToolIds.has(callId)) {
              emittedToolIds.add(callId);
              events.push({
                ...makeEventBase(ctx),
                type: 'tool.started',
                callId,
                toolName,
                kind: classifyToolKind(toolName),
                input: block['input'],
                ...(parentCallId ? { parentCallId } : {}),
              });
            }
          }
        }

        for (const entry of thinkingEntries) {
          if (!currentMessageHadThinkingDeltas) {
            events.push({
              ...makeEventBase(ctx),
              type: 'thinking.delta',
              blockId: entry.blockId,
              delta: entry.text,
            });
          }
          events.push({
            ...makeEventBase(ctx),
            type: 'thinking.completed',
            blockId: entry.blockId,
            text: entry.text,
          });
        }

        const combinedText = textParts.join('');
        if (combinedText.length > 0) {
          if (!currentMessageHadTextDeltas) {
            events.push({
              ...makeEventBase(ctx),
              type: 'text.delta',
              messageId: msgId,
              delta: combinedText,
              ...(parentCallId ? { parentCallId } : {}),
            });
          }
          events.push({
            ...makeEventBase(ctx),
            type: 'text.completed',
            messageId: msgId,
            text: combinedText,
            ...(parentCallId ? { parentCallId } : {}),
          });
          lastText = combinedText;
        }

        resetStreamState();
        return events;
      }

      if (type === 'user') {
        const msg = asRecord(obj['message']);
        const content = Array.isArray(msg?.['content']) ? msg['content'] : [];
        for (const rawBlock of content) {
          const block = asRecord(rawBlock);
          if (!block || asString(block['type']) !== 'tool_result') continue;
          const callId = asString(block['tool_use_id']) ?? 'unknown';
          const toolName = toolNameById.get(callId) ?? 'tool';
          const isError = block['is_error'] === true;
          const output = extractTextFromUnknown(block['content']);
          events.push({
            ...makeEventBase(ctx),
            type: 'tool.completed',
            callId,
            toolName,
            status: isError ? 'error' : 'ok',
            output,
            ...(isError ? { error: output || 'Tool execution failed' } : {}),
          });
        }
        return events;
      }

      if (type === 'result') {
        const usage = asRecord(obj['usage']);
        const inputTokens = asNumber(usage?.['input_tokens']);
        const cacheRead = asNumber(usage?.['cache_read_input_tokens']);
        const cacheCreate = asNumber(usage?.['cache_creation_input_tokens']);
        const cachedInputTokens =
          cacheRead !== undefined || cacheCreate !== undefined
            ? (cacheRead ?? 0) + (cacheCreate ?? 0)
            : undefined;
        const outputTokens = asNumber(usage?.['output_tokens']);
        const costUsd = asNumber(obj['total_cost_usd']);
        const durationMs = asNumber(obj['duration_ms']);

        if (
          inputTokens !== undefined ||
          cachedInputTokens !== undefined ||
          outputTokens !== undefined ||
          costUsd !== undefined ||
          durationMs !== undefined
        ) {
          events.push({
            ...makeEventBase(ctx),
            type: 'usage.reported',
            inputTokens,
            cachedInputTokens,
            outputTokens,
            costUsd,
            durationMs,
          });
        }

        const subtype = asString(obj['subtype']);
        const isError =
          obj['is_error'] === true ||
          subtype === 'error_max_turns' ||
          subtype === 'error_during_execution';
        const sid = asString(obj['session_id']) ?? sessionId;
        if (sid) sessionId = sid;
        const finalText = asString(obj['result']) ?? lastText;

        events.push({
          ...makeEventBase(ctx),
          type: 'run.completed',
          status: isError ? 'error' : 'success',
          exitCode: isError ? 1 : 0,
          sessionId: sid,
          finalText,
        });
        completed = true;
        return events;
      }

      if (type === 'error') {
        const errObj = asRecord(obj['error']);
        const message =
          asString(errObj?.['message']) ??
          asString(obj['message']) ??
          'Claude CLI error';
        events.push({
          ...makeEventBase(ctx),
          type: 'error',
          severity: 'fatal',
          code: asString(errObj?.['type']),
          message,
        });
        return events;
      }

      return events;
    },

    flush(): AgentEvent[] {
      const events: AgentEvent[] = [];
      if (currentMessageHadThinkingDeltas && streamedThinkingByBlock.size > 0) {
        for (const [index, text] of streamedThinkingByBlock.entries()) {
          if (text.length > 0) {
            events.push({
              ...makeEventBase(ctx),
              type: 'thinking.completed',
              blockId: streamBlockIds.get(index) ?? `${currentMessageId}-thinking-${index}`,
              text,
            });
          }
        }
      }
      if (currentMessageHadTextDeltas && streamedTextByBlock.size > 0) {
        const text = Array.from(streamedTextByBlock.values()).join('');
        if (text.length > 0) {
          events.push({
            ...makeEventBase(ctx),
            type: 'text.completed',
            messageId: currentMessageId,
            text,
          });
          lastText = text;
        }
      }
      resetStreamState();
      if (!completed) {
        // Leave exit status completion to the runner when stream ended without a result event.
      }
      return events;
    },
  };
}

export const claudeAdapter: CliAdapter = {
  id: 'claude',
  label: 'Claude Code',
  supportsResume: true,
  supportsVerify: true,
  supportsMcp: true,

  buildRunSpec(opts: AdapterRunOptions): AdapterInvocationSpec {
    const args = [
      '-p',
      '--output-format',
      'stream-json',
      '--verbose',
      '--include-partial-messages',
      '--permission-prompts',
      'none',
      ...permissionArgs(opts.permissionMode),
    ];
    const model = opts.model?.trim();
    if (model) {
      args.push('--model', model);
    }
    if (opts.effort) {
      args.push('--effort', opts.effort);
    }
    if (opts.mcpServers?.length) {
      const mcpServers = Object.fromEntries(
        opts.mcpServers.map(({ name, url, tokenEnv }) => [
          name,
          { type: 'http', url, headers: { Authorization: `Bearer \${${tokenEnv}}` } },
        ]),
      );
      args.push(
        '--mcp-config',
        JSON.stringify({ mcpServers }),
        '--allowedTools',
        opts.mcpServers.map((s) => `mcp__${s.name}`).join(','),
      );
    }
    for (const dir of opts.extraDirs ?? []) {
      args.push('--add-dir', dir);
    }
    if (opts.sessionId) {
      args.push('--resume', opts.sessionId);
    }
    return {
      binName: 'claude',
      args,
      stdinPrompt: opts.prompt,
      env: mcpTokenEnv(opts.mcpServers),
    };
  },

  buildVerifySpec(opts: AdapterVerifyOptions): AdapterInvocationSpec {
    const args = [
      '-p',
      '--output-format',
      'stream-json',
      '--verbose',
      '--permission-mode',
      'plan',
      '--permission-prompts',
      'none',
      '--restricted',
      '--no-session-persistence',
    ];
    const model = opts.model?.trim();
    if (model) {
      args.push('--model', model);
    }
    if (opts.schemaJson) {
      args.push('--json-schema', opts.schemaJson);
    }
    return {
      binName: 'claude',
      args,
      stdinPrompt: opts.prompt,
    };
  },

  createParser: createClaudeParser,
};
