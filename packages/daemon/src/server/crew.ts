import crypto from 'node:crypto';
import type { Bot, PermissionMode } from '@kumpanya/protocol';
import type { McpServerRef } from '../cli/adapters/types.js';

/** Messages bots may send each other for one message from the user. Each one is a paid run. */
export const MAX_CREW_MESSAGES = 12;
/** Agent CLIs give up on a tool call after about a minute, so longer work is waited for in parts. */
export const CREW_WAIT_MS = 50_000;
const MAX_MESSAGE_LENGTH = 20_000;
const MAX_QUESTION_LENGTH = 500;
const MAX_OPTIONS = 4;
const MAX_OPTION_LENGTH = 60;
const FALLBACK_PROTOCOL = '2025-06-18';

/** A bot at work, and what it may do with its teammates. */
export interface CrewSeat {
  runId: string;
  /** The run the user started. */
  rootRunId: string;
  taskId: string;
  bot: Bot;
  permissionMode: PermissionMode;
  /** Bots waiting for this one, itself included. Asking one of them would never end. */
  chain: readonly string[];
}

export interface CrewHost {
  /** Bots this seat can ask. */
  teammates(seat: CrewSeat): Bot[];
  /** Starts a teammate's run and returns its id. */
  ask(seat: CrewSeat, bot: Bot, message: string): string;
  /** Id of the run in which this bot is already answering in the same task. */
  busyRunId(seat: CrewSeat, bot: Bot): string | undefined;
  /** Its answer, or null when it still works after the wait. */
  answer(runId: string, waitMs: number): Promise<string | null>;
  /** True when somebody will bring the user's answer back to this seat. */
  canAskUser(seat: CrewSeat): boolean;
  /** Shows the user a question. The answer arrives as the next message to the bot. */
  askUser(seat: CrewSeat, text: string, options: string[]): void;
}

type JsonRpc = { id?: string | number; method?: string; params?: Record<string, unknown> };

const ASK_USER_TOOL = {
  name: 'ask_user',
  description:
    'Ask the user one question and get the answer as your next message. Only for a decision that is really theirs, when a wrong guess would mean doing the work again. Look into the project first, and decide small things yourself.',
  inputSchema: {
    type: 'object',
    properties: {
      question: { type: 'string', description: 'One short question in plain words' },
      options: {
        type: 'array',
        items: { type: 'string' },
        maxItems: MAX_OPTIONS,
        description: 'Up to four short answers to pick from, the one you suggest first',
      },
    },
    required: ['question'],
  },
  annotations: { readOnlyHint: true },
};

export class Crew {
  private readonly seats = new Map<string, CrewSeat>();
  private readonly sent = new Map<string, number>();
  /** Asker of each run that was started here. */
  private readonly askers = new Map<string, string>();

  constructor(
    private readonly host: CrewHost,
    private readonly waitMs = CREW_WAIT_MS,
  ) {}

  /** The token names the seat, so an agent can only speak as itself. */
  open(seat: CrewSeat, url: string): McpServerRef {
    const token = crypto.randomBytes(24).toString('hex');
    this.seats.set(token, seat);
    return { name: 'kumpanya_crew', url, token, tokenEnv: 'KUMPANYA_CREW_TOKEN' };
  }

  leave(runId: string): void {
    for (const [token, seat] of this.seats) {
      if (seat.runId === runId) this.seats.delete(token);
    }
    this.sent.delete(runId);
    this.askers.delete(runId);
  }

  /** Answers one MCP message. A missing body means there is nothing to say back. */
  async handle(token: string, message: JsonRpc): Promise<{ status: number; body?: unknown }> {
    const seat = this.seats.get(token);
    if (!seat) return { status: 401 };
    if (message.id === undefined) return { status: 202 };
    const ok = (result: unknown) => ({
      status: 200,
      body: { jsonrpc: '2.0', id: message.id, result },
    });

    switch (message.method) {
      case 'initialize':
        return ok({
          protocolVersion: message.params?.protocolVersion ?? FALLBACK_PROTOCOL,
          capabilities: { tools: {} },
          serverInfo: { name: 'kumpanya-crew', version: '1.0.0' },
        });
      case 'ping':
        return ok({});
      case 'tools/list':
        return ok({ tools: this.tools(seat) });
      case 'tools/call': {
        const args = (message.params?.arguments ?? {}) as Record<string, unknown>;
        try {
          const text = await this.call(seat, String(message.params?.name ?? ''), args);
          return ok({ content: [{ type: 'text', text }] });
        } catch (err) {
          const text = err instanceof Error ? err.message : String(err);
          return ok({ content: [{ type: 'text', text }], isError: true });
        }
      }
      default:
        return {
          status: 200,
          body: {
            jsonrpc: '2.0',
            id: message.id,
            error: { code: -32601, message: 'Method not found' },
          },
        };
    }
  }

  private tools(seat: CrewSeat) {
    return [
      ...(this.host.canAskUser(seat) ? [ASK_USER_TOOL] : []),
      ...(this.host.teammates(seat).length > 0 ? this.teammateTools(seat) : []),
    ];
  }

  private teammateTools(seat: CrewSeat) {
    const crew = this.host
      .teammates(seat)
      .map((bot) => `- ${bot.name}${bot.role ? `: ${bot.role}` : ''}`)
      .join('\n');
    return [
      {
        name: 'ask_teammate',
        description: `Ask another bot for help or hand it a piece of work, and get its answer. It works in the same folder but does not see your conversation, so say what it needs to know. Every message uses the user's quota: ask only when a teammate is better placed than you.\nTeammates:\n${crew}`,
        inputSchema: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Name of the teammate' },
            message: { type: 'string', description: 'What you want from it, short and concrete' },
          },
          required: ['name', 'message'],
        },
        annotations: { readOnlyHint: true },
      },
      {
        name: 'wait_for_teammate',
        description: 'Keep waiting for a teammate that was still working when ask_teammate returned.',
        inputSchema: {
          type: 'object',
          properties: { id: { type: 'string', description: 'The id ask_teammate gave you' } },
          required: ['id'],
        },
        annotations: { readOnlyHint: true },
      },
    ];
  }

  private async call(seat: CrewSeat, tool: string, args: Record<string, unknown>): Promise<string> {
    if (tool === 'wait_for_teammate') {
      const id = String(args.id ?? '');
      if (this.askers.get(id) !== seat.runId) throw new Error('You are not waiting for this id.');
      return this.waitFor(id);
    }
    if (tool === 'ask_user') return this.askUser(seat, args);
    if (tool !== 'ask_teammate') throw new Error(`Unknown tool: ${tool}`);

    const message = String(args.message ?? '').trim();
    if (!message) throw new Error('Write a message.');
    if (message.length > MAX_MESSAGE_LENGTH) throw new Error('The message is too long.');

    const wanted = String(args.name ?? '').trim().replace(/^@/, '').toLowerCase();
    const crew = this.host.teammates(seat);
    const bot = crew.find((b) => b.name.toLowerCase() === wanted || b.slug === wanted);
    if (!bot) {
      throw new Error(`You cannot ask "${wanted}". Teammates: ${crew.map((b) => b.name).join(', ')}`);
    }
    const busy = this.host.busyRunId(seat, bot);
    if (busy) {
      throw new Error(
        this.askers.get(busy) === seat.runId
          ? `${bot.name} is still working on your last message. Call wait_for_teammate with id ${busy}.`
          : `${bot.name} is busy with another teammate. Go on without it or try later.`,
      );
    }
    const sent = this.sent.get(seat.rootRunId) ?? 0;
    if (sent >= MAX_CREW_MESSAGES) {
      throw new Error(`The crew has used its ${MAX_CREW_MESSAGES} messages. Finish on your own.`);
    }

    const id = this.host.ask(seat, bot, message);
    this.sent.set(seat.rootRunId, sent + 1);
    this.askers.set(id, seat.runId);
    return this.waitFor(id);
  }

  private askUser(seat: CrewSeat, args: Record<string, unknown>): string {
    if (!this.host.canAskUser(seat)) throw new Error('You cannot ask the user here.');
    const question = String(args.question ?? '').trim();
    if (!question) throw new Error('Write a question.');
    if (question.length > MAX_QUESTION_LENGTH) {
      throw new Error(`Keep the question under ${MAX_QUESTION_LENGTH} characters.`);
    }
    const given = Array.isArray(args.options) ? args.options : [];
    const options = [...new Set(given.map((o) => String(o).trim()).filter(Boolean))];
    if (options.length > MAX_OPTIONS || options.some((o) => o.length > MAX_OPTION_LENGTH)) {
      throw new Error(
        `Give at most ${MAX_OPTIONS} options of at most ${MAX_OPTION_LENGTH} characters.`,
      );
    }
    this.host.askUser(seat, question, options);
    return 'The user sees your question. Finish what does not depend on it, then end your turn. Do not guess the answer and do not wait: it arrives as the next message to you.';
  }

  private async waitFor(id: string): Promise<string> {
    const answer = await this.host.answer(id, this.waitMs);
    return answer ?? `Still working. Call wait_for_teammate with id ${id} to get the answer.`;
  }
}
