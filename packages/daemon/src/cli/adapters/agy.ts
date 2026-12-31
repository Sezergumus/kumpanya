import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { withModelLevel, type AgentEvent, type PermissionMode } from '@kumpanya/protocol';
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

function permissionArgs(mode?: PermissionMode): string[] {
  switch (mode) {
    case 'plan':
      return ['--mode', 'plan'];
    case 'turbo':
      return ['--dangerously-skip-permissions'];
    case 'auto':
    default:
      return ['--mode', 'accept-edits'];
  }
}

function createAgyParser(ctx: AdapterParserContext): AdapterParser {
  const toolNameById = new Map<string, string>();
  let sessionId: string | undefined;
  let messageCounter = 0;
  let currentMessageId = 'agy-msg-0';
  let assistantBuffer = '';
  let assistantHasDeltas = false;
  let thinkingCounter = 0;
  let currentThinkingId = 'agy-think-0';
  let thinkingBuffer = '';
  let lastFinalText: string | undefined;
  let completed = false;
  // The command that was denied last, as long as the model said nothing after it.
  let deniedCommand: string | undefined;

  const flushText = (events: AgentEvent[]) => {
    if (assistantHasDeltas && assistantBuffer.length > 0) {
      events.push({
        ...makeEventBase(ctx),
        type: 'text.completed',
        messageId: currentMessageId,
        text: assistantBuffer,
      });
      lastFinalText = assistantBuffer;
    }
    assistantBuffer = '';
    assistantHasDeltas = false;
  };

  const flushThinking = (events: AgentEvent[]) => {
    if (thinkingBuffer.length > 0) {
      events.push({
        ...makeEventBase(ctx),
        type: 'thinking.completed',
        blockId: currentThinkingId,
        text: thinkingBuffer,
      });
      thinkingBuffer = '';
    }
  };

  const emitUsage = (events: AgentEvent[], usageObj: Record<string, unknown> | null) => {
    const inputTokens = asNumber(usageObj?.['input_tokens']);
    const cachedInputTokens =
      asNumber(usageObj?.['cache_read_tokens']) ??
      asNumber(usageObj?.['cached_input_tokens']);
    const outputTokens = asNumber(usageObj?.['output_tokens']);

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
  };

  const handleResult = (events: AgentEvent[], res: Record<string, unknown>) => {
    flushThinking(events);
    flushText(events);

    const cid = asString(res['conversation_id']) ?? asString(res['session_id']);
    if (cid) {
      sessionId = cid;
    }

    const responseText = asString(res['response']);
    if (!lastFinalText && responseText && responseText.length > 0) {
      messageCounter++;
      currentMessageId = `agy-msg-${messageCounter}`;
      events.push({
        ...makeEventBase(ctx),
        type: 'text.delta',
        messageId: currentMessageId,
        delta: responseText,
      });
      events.push({
        ...makeEventBase(ctx),
        type: 'text.completed',
        messageId: currentMessageId,
        text: responseText,
      });
      lastFinalText = responseText;
    }

    emitUsage(events, asRecord(res['usage']));

    const rawStatus = asString(res['status'])?.toLowerCase();
    // A denied command ends the run, and the CLI still calls it a success.
    const stoppedAt = responseText?.trim() ? undefined : deniedCommand;
    const errorText =
      asString(res['error']) ??
      (stoppedAt !== undefined
        ? `Antigravity stopped at a command that needs permission.${stoppedAt ? `\n\n${stoppedAt}` : ''}`
        : undefined);
    const isError =
      (rawStatus !== undefined && rawStatus !== 'success' && rawStatus !== 'ok') ||
      Boolean(errorText);

    if (errorText) {
      events.push({
        ...makeEventBase(ctx),
        type: 'error',
        severity: 'fatal',
        message: errorText,
        ...(stoppedAt ? { code: 'COMMAND_NOT_ALLOWED', command: stoppedAt } : {}),
      });
    }

    completed = true;
    events.push({
      ...makeEventBase(ctx),
      type: 'run.completed',
      status: isError ? 'error' : 'success',
      exitCode: isError ? 1 : 0,
      sessionId,
      finalText: lastFinalText ?? responseText,
    });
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
      const eventType = asString(obj['event']);

      if (eventType === 'init') {
        const init = asRecord(obj['init']) ?? obj;
        const sid =
          asString(init['conversation_id']) ??
          asString(init['session_id']) ??
          asString(obj['conversation_id']) ??
          asString(obj['session_id']);
        if (sid) {
          sessionId = sid;
          events.push({
            ...makeEventBase(ctx),
            type: 'session.started',
            sessionId: sid,
            model: asString(init['model']),
            cwd: asString(init['cwd']),
            resumed: false,
          });
        }
        return events;
      }

      if (eventType === 'step_update') {
        const step = asRecord(obj['step_update']) ?? obj;
        const sid = asString(step['conversation_id']) ?? asString(step['session_id']);
        if (sid && !sessionId) {
          sessionId = sid;
        }

        const thinkingDelta =
          asString(step['thinking_delta']) ?? asString(step['thought_delta']);
        if (thinkingDelta && thinkingDelta.length > 0) {
          if (thinkingBuffer.length === 0) {
            thinkingCounter++;
            currentThinkingId = `agy-think-${thinkingCounter}`;
          }
          thinkingBuffer += thinkingDelta;
          events.push({
            ...makeEventBase(ctx),
            type: 'thinking.delta',
            blockId: currentThinkingId,
            delta: thinkingDelta,
          });
        }

        const textDelta =
          asString(step['text_delta']) ?? asString(step['response_delta']);
        if (textDelta && textDelta.length > 0) {
          flushThinking(events);
          deniedCommand = undefined;
          if (!assistantHasDeltas) {
            messageCounter++;
            currentMessageId = `agy-msg-${messageCounter}`;
            assistantHasDeltas = true;
            assistantBuffer = '';
          }
          assistantBuffer += textDelta;
          events.push({
            ...makeEventBase(ctx),
            type: 'text.delta',
            messageId: currentMessageId,
            delta: textDelta,
          });
        }

        const toolCallObj =
          asRecord(step['tool_call']) ?? asRecord(step['tool_use']) ?? asRecord(step['tool_info']);
        // Each step comes several times, with the state it is in.
        const stepId = asNumber(step['step_index']);
        const stepState = asString(step['state'])?.toUpperCase();
        const toolName =
          asString(toolCallObj?.['name']) ??
          asString(toolCallObj?.['tool_name']) ??
          asString(step['tool_name']);
        if (toolCallObj || toolName) {
          flushThinking(events);
          flushText(events);
          const resolvedName = toolName ?? 'tool';
          const callId =
            asString(toolCallObj?.['call_id']) ??
            asString(toolCallObj?.['tool_call_id']) ??
            asString(toolCallObj?.['id']) ??
            asString(step['call_id']) ??
            asString(step['tool_call_id']) ??
            asString(step['id']) ??
            (stepId !== undefined ? `agy-step-${stepId}` : `agy-tool-${toolNameById.size + 1}`);
          if (!toolNameById.has(callId)) {
            events.push({
              ...makeEventBase(ctx),
              type: 'tool.started',
              callId,
              toolName: resolvedName,
              kind: classifyToolKind(resolvedName),
              input:
                toolCallObj?.['input'] ??
                toolCallObj?.['arguments'] ??
                toolCallObj?.['parameters'] ??
                step['input'] ??
                step['parameters'],
            });
          }
          toolNameById.set(callId, resolvedName);
          const input = asRecord(toolCallObj?.['parameters']) ?? asRecord(toolCallObj?.['input']);
          const errorObj = asRecord(toolCallObj?.['error']);
          const errorMessage = asString(errorObj?.['message']) ?? asString(toolCallObj?.['error']);
          const denied =
            stepState === 'ERROR' &&
            classifyToolKind(resolvedName) === 'shell' &&
            /permission check failed|denied permission/i.test(errorMessage ?? '');
          deniedCommand = denied ? (asString(input?.['CommandLine']) ?? '') : undefined;
          if (stepId !== undefined && (stepState === 'DONE' || stepState === 'ERROR')) {
            const output = toolCallObj?.['output'] ?? toolCallObj?.['result'];
            events.push({
              ...makeEventBase(ctx),
              type: 'tool.completed',
              callId,
              toolName: resolvedName,
              status: denied ? 'denied' : stepState === 'DONE' ? 'ok' : 'error',
              output: output === undefined ? undefined : extractTextFromUnknown(output),
            });
          }
        }

        const toolResultObj = asRecord(step['tool_result']) ?? asRecord(step['tool_output']);
        if (toolResultObj) {
          const callId =
            asString(toolResultObj['call_id']) ??
            asString(toolResultObj['tool_call_id']) ??
            asString(toolResultObj['id']) ??
            asString(step['call_id']) ??
            'unknown';
          const resolvedName =
            asString(toolResultObj['name']) ??
            asString(toolResultObj['tool_name']) ??
            toolNameById.get(callId) ??
            'tool';
          const rawStatus = asString(toolResultObj['status'])?.toLowerCase();
          const errText =
            toolResultObj['error'] !== undefined && toolResultObj['error'] !== null
              ? extractTextFromUnknown(toolResultObj['error'])
              : undefined;
          const status: 'ok' | 'error' | 'denied' =
            rawStatus === 'denied' || rawStatus === 'cancelled'
              ? 'denied'
              : rawStatus === 'error' || Boolean(errText)
                ? 'error'
                : 'ok';
          const outputSource =
            toolResultObj['output'] !== undefined
              ? toolResultObj['output']
              : toolResultObj['result'];
          const output =
            outputSource !== undefined ? extractTextFromUnknown(outputSource) : undefined;

          events.push({
            ...makeEventBase(ctx),
            type: 'tool.completed',
            callId,
            toolName: resolvedName,
            status,
            output,
            ...(errText ? { error: errText } : {}),
          });
        }

        return events;
      }

      if (eventType === 'error') {
        const errObj = asRecord(obj['error']);
        const severity =
          asString(errObj?.['severity']) === 'warning' ||
          asString(obj['severity']) === 'warning'
            ? 'warning'
            : 'fatal';
        const message =
          asString(errObj?.['message']) ??
          asString(obj['message']) ??
          (typeof obj['error'] === 'string' ? obj['error'] : undefined) ??
          'Antigravity CLI error';
        events.push({
          ...makeEventBase(ctx),
          type: 'error',
          severity,
          message,
        });
        return events;
      }

      if (eventType === 'result') {
        handleResult(events, asRecord(obj['result']) ?? obj);
        return events;
      }

      // Fallback: top-level JSON result envelope (e.g., --output-format json).
      if (
        !eventType &&
        typeof obj['status'] === 'string' &&
        ('response' in obj || 'usage' in obj)
      ) {
        handleResult(events, obj);
        return events;
      }

      return events;
    },

    flush(): AgentEvent[] {
      const events: AgentEvent[] = [];
      flushThinking(events);
      flushText(events);
      if (!completed) {
        return events;
      }
      return events;
    },
  };
}

/** Without this the model lists the folder with a command first, and that ends the run. */
function commandsNote(opts: AdapterRunOptions): string {
  if (opts.allowCommand) {
    return `The user allows this one command in this run, exactly as written. Any other command, also a changed form of it, is denied:\n${opts.allowCommand}`;
  }
  if (opts.canAllowCommands) {
    return 'List, read and edit files with your file tools, not with commands. A command needs the permission of the user and ends your turn until they answer, so run one only when the task cannot be done without it.';
  }
  return 'Do not run commands, nobody can allow them here and a denied one ends your turn. List, read and edit files with your file tools. If a command is needed, name it in your answer.';
}

/**
 * Settings for one run that allow one command line. The CLI compares the whole line, so nothing
 * can be added to it. The user's own rules stay, above all what they deny.
 */
export function allowOneCommand(command: string, home = os.homedir()): string {
  let own: Record<string, unknown> | null = null;
  try {
    const file = path.join(home, '.gemini', 'antigravity-cli', 'settings.json');
    own = asRecord(asRecord(JSON.parse(fs.readFileSync(file, 'utf8')))?.['permissions']);
  } catch {
    // No settings of their own.
  }
  const allow = Array.isArray(own?.['allow']) ? own['allow'] : [];
  return JSON.stringify({ permissions: { ...own, allow: [...allow, `command(${command})`] } });
}

export const agyAdapter: CliAdapter = {
  id: 'agy',
  label: 'Antigravity',
  supportsResume: true,
  supportsVerify: true,
  supportsMcp: false,

  // The prompt goes through stdin alone. `--print -` would send the dash as the prompt.
  buildRunSpec(opts: AdapterRunOptions): AdapterInvocationSpec {
    const args = ['--output-format', 'stream-json', ...permissionArgs(opts.permissionMode)];
    const model = opts.model?.trim();
    // Most models have the level in their name. The CLI refuses an `--effort` that contradicts it.
    const leveled = model && opts.effort ? withModelLevel('agy', model, opts.effort) : undefined;
    if (leveled) {
      args.push('--model', leveled);
    } else {
      if (model) args.push('--model', model);
      if (opts.effort) args.push('--effort', opts.effort);
    }
    for (const dir of opts.extraDirs ?? []) {
      args.push('--add-dir', dir);
    }
    if (opts.allowCommand && opts.permissionMode !== 'turbo') {
      args.push('--settings', allowOneCommand(opts.allowCommand));
    }
    if (opts.sessionId) {
      args.push('--resume', opts.sessionId);
    }
    return {
      binName: 'agy',
      args,
      stdinPrompt:
        opts.permissionMode === 'turbo' ? opts.prompt : `${opts.prompt}\n\n${commandsNote(opts)}`,
    };
  },

  buildVerifySpec(opts: AdapterVerifyOptions): AdapterInvocationSpec {
    const args = ['--output-format', 'stream-json', '--mode', 'plan'];
    const model = opts.model?.trim();
    if (model) {
      args.push('--model', model);
    }
    if (opts.schemaJson) {
      args.push('--json-schema', opts.schemaJson);
    }
    return {
      binName: 'agy',
      args,
      // A command stops the review here, because nobody can allow it.
      stdinPrompt: `${opts.prompt}\n\nDo not run commands. Read files with your file tools.`,
    };
  },

  createParser: createAgyParser,
};
