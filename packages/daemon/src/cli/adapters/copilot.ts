import type { AgentEvent } from '@kumpanya/protocol';
import {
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

function createCopilotParser(ctx: AdapterParserContext): AdapterParser {
  const toolNameById = new Map<string, string>();
  let messageCounter = 0;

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
      const data = asRecord(obj['data']) ?? obj;

      if (type === 'session.start') {
        const sid =
          asString(data['sessionId']) ??
          asString(data['session_id']) ??
          asString(obj['sessionId']);
        if (sid) {
          events.push({
            ...makeEventBase(ctx),
            type: 'session.started',
            sessionId: sid,
            model: asString(data['selectedModel']) ?? asString(data['model']),
            resumed: false,
          });
        }
        return events;
      }

      if (type === 'assistant.message') {
        const messageId =
          asString(data['messageId']) ??
          asString(obj['id']) ??
          `copilot-msg-${++messageCounter}`;
        const content =
          asString(data['content']) ?? asString(data['deltaContent']) ?? '';
        if (content.length > 0) {
          events.push({
            ...makeEventBase(ctx),
            type: 'text.delta',
            messageId,
            delta: content,
          });
          if (data['deltaContent'] === undefined || data['content'] !== undefined) {
            events.push({
              ...makeEventBase(ctx),
              type: 'text.completed',
              messageId,
              text: content,
            });
          }
        }
        return events;
      }

      if (type === 'tool.execution_start') {
        const callId =
          asString(data['toolCallId']) ??
          asString(data['callId']) ??
          `copilot-tool-${toolNameById.size + 1}`;
        const toolName =
          asString(data['toolName']) ?? asString(data['name']) ?? 'tool';
        toolNameById.set(callId, toolName);
        events.push({
          ...makeEventBase(ctx),
          type: 'tool.started',
          callId,
          toolName,
          kind: classifyToolKind(toolName),
          input: data['arguments'] ?? data['input'],
        });
        return events;
      }

      if (type === 'tool.execution_complete') {
        const callId =
          asString(data['toolCallId']) ?? asString(data['callId']) ?? 'unknown';
        const toolName =
          asString(data['toolName']) ?? toolNameById.get(callId) ?? 'tool';
        const success = data['success'] !== false && data['error'] === undefined;
        const output =
          data['result'] !== undefined
            ? extractTextFromUnknown(data['result'])
            : data['output'] !== undefined
              ? extractTextFromUnknown(data['output'])
              : undefined;
        const error =
          data['error'] !== undefined
            ? extractTextFromUnknown(data['error'])
            : undefined;

        events.push({
          ...makeEventBase(ctx),
          type: 'tool.completed',
          callId,
          toolName,
          status: success ? 'ok' : 'error',
          output,
          ...(error ? { error } : {}),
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

export const copilotAdapter: CliAdapter = {
  id: 'copilot',
  label: 'Copilot CLI',
  supportsResume: true,
  supportsVerify: true,
  supportsMcp: true,

  buildRunSpec(opts: AdapterRunOptions): AdapterInvocationSpec {
    const args = [
      '-C',
      opts.cwd,
      '--trust-folder',
      '-p',
      opts.prompt,
      '--output-format',
      'json',
      '--stream',
      'on',
      opts.permissionMode === 'plan' ? '--plan' : '--allow-all-tools',
      '--no-color',
      '--no-auto-update',
    ];
    const model = opts.model?.trim();
    if (model) {
      args.push('--model', model);
    }
    if (opts.effort) {
      args.push('--reasoning-effort', opts.effort);
    }
    if (opts.mcpServers?.length) {
      const mcpServers = Object.fromEntries(
        opts.mcpServers.map(({ name, url, tokenEnv }) => [
          name,
          {
            type: 'http',
            url,
            headers: { Authorization: `Bearer \${${tokenEnv}}` },
            tools: ['*'],
          },
        ]),
      );
      args.push('--additional-mcp-config', JSON.stringify({ mcpServers }));
    }
    for (const dir of opts.extraDirs ?? []) {
      args.push('--add-dir', dir);
    }
    if (opts.sessionId) {
      args.push(`--resume=${opts.sessionId}`);
    }
    return {
      binName: 'copilot',
      args,
      env: mcpTokenEnv(opts.mcpServers),
    };
  },

  buildVerifySpec(opts: AdapterVerifyOptions): AdapterInvocationSpec {
    const args = [
      '-C',
      opts.cwd,
      '--trust-folder',
      '-p',
      opts.prompt,
      '--output-format',
      'json',
      '--stream',
      'on',
      '--plan',
      '--no-color',
      '--no-auto-update',
    ];
    const model = opts.model?.trim();
    if (model) {
      args.push('--model', model);
    }
    return {
      binName: 'copilot',
      args,
    };
  },

  createParser: createCopilotParser,
};
