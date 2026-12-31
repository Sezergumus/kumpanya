import fs from 'node:fs';
import net from 'node:net';
import type { RunPlan } from '@kumpanya/protocol';
import type { TaskTerminals } from './terminal';

const FIRST_PORT = 4100;
const LAST_PORT = 4999;
const CHECK_EVERY_MS = 400;
/** A project that prints another address may still open the port it was given. */
const OTHER_PORT_WAIT_MS = 4000;
const MAX_OUTPUT_CHARS = 6000;
/** Titles of windows and links. */
const OTHER_CODES = /\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g;
const ANSI_CODES = /\u001b\[[0-9;?]*[A-Za-z]/g;
const LOCAL_ADDRESS = /(https?):\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):(\d{2,5})/g;

export interface DevServerState {
  taskId: string;
  /** `failed` and `stopped` keep their output until the next start. */
  status: 'starting' | 'ready' | 'stopped' | 'failed';
  /** Grows with every start. */
  start: number;
  port: number;
  url?: string;
}

/** Names the output in the side panel. */
export const outputId = (taskId: string) => `${taskId}~run`;

function canConnect(port: number, host: string): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host });
    const finish = (ok: boolean) => {
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(1000, () => finish(false));
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
  });
}

async function isOpen(port: number): Promise<boolean> {
  return (await Promise.all([canConnect(port, '127.0.0.1'), canConnect(port, '::1')])).includes(true);
}

function canListen(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.listen(port, () => server.close(() => resolve(true)));
  });
}

/** The last local address in the output for each port, with its protocol. */
export function findAddresses(output: string): Map<number, string> {
  const found = new Map<number, string>();
  for (const [, protocol, port] of output.replace(ANSI_CODES, '').matchAll(LOCAL_ADDRESS)) {
    found.set(Number(port), `${protocol}://localhost:${port}`);
  }
  return found;
}

export function buildCommand(plan: RunPlan, port: number, isWindows: boolean): string {
  const command = plan.command.replaceAll('{port}', String(port));
  if (!plan.setup) return command;
  const setup = plan.setup.replaceAll('{port}', String(port));
  if (!plan.marker) return `${setup} && ${command}`;
  return isWindows
    ? `${setup} && type nul>"${plan.marker}" && ${command}`
    : `{ ${setup}\n} && : > '${plan.marker.replaceAll("'", "'\\''")}' && ${command}`;
}

/** Runs the project of each task on a port of its own. */
export class DevServers {
  private readonly states = new Map<string, DevServerState>();
  /** One start picks its port at a time, so that two tasks never get the same one. */
  private picking: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly terminals: TaskTerminals,
    private readonly onState: (state: DevServerState) => void,
  ) {}

  list(): DevServerState[] {
    return [...this.states.values()];
  }

  async start(taskId: string, plan: RunPlan): Promise<void> {
    if (!fs.existsSync(plan.folder)) throw new Error('The folder of this task no longer exists.');
    await this.stop(taskId);
    const pick = this.picking.then(async () => {
      const port = await this.pickPort(taskId);
      const start = (this.states.get(taskId)?.start ?? 0) + 1;
      const next: DevServerState = { taskId, status: 'starting', start, port };
      this.states.set(taskId, next);
      return next;
    });
    this.picking = pick.catch(() => {});
    const state = await pick;
    try {
      await this.terminals.run(
        outputId(taskId),
        plan.folder,
        buildCommand(plan, state.port, process.platform === 'win32'),
        // Create React App would open the user's own browser.
        { PORT: String(state.port), BROWSER: 'none' },
        (code, stopped) => {
          if (this.states.get(taskId) !== state) return;
          this.change(state, { status: stopped || code === 0 ? 'stopped' : 'failed', url: undefined });
        },
      );
    } catch (err) {
      this.states.delete(taskId);
      throw err;
    }
    this.change(state, {});
    void this.waitForPage(state);
  }

  /** The end of what a program wrote, as plain text. */
  getOutput(taskId: string): string {
    const text = this.terminals.getOutput(outputId(taskId)).replace(OTHER_CODES, '').replace(ANSI_CODES, '');
    return text.replace(/\r+\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(-MAX_OUTPUT_CHARS);
  }

  async stop(taskId: string): Promise<void> {
    await this.terminals.close(outputId(taskId));
  }

  /** Forgets a task whose folder goes away. */
  forget(taskId: string): void {
    this.states.delete(taskId);
  }

  private change(state: DevServerState, patch: Partial<DevServerState>): void {
    Object.assign(state, patch);
    this.onState({ ...state });
  }

  private async pickPort(taskId: string): Promise<number> {
    const taken = new Set(this.list().filter((s) => s.taskId !== taskId).map((s) => s.port));
    const last = this.states.get(taskId)?.port;
    // The same port as last time keeps logins and open pages working.
    if (last && !(await isOpen(last)) && (await canListen(last))) return last;
    for (let port = FIRST_PORT; port <= LAST_PORT; port += 1) {
      if (taken.has(port) || (await isOpen(port)) || !(await canListen(port))) continue;
      return port;
    }
    throw new Error('No free port was found.');
  }

  private async waitForPage(state: DevServerState): Promise<void> {
    let otherSince = 0;
    const isWaiting = () => state.status === 'starting' && this.states.get(state.taskId) === state;
    while (isWaiting()) {
      const addresses = findAddresses(this.terminals.getOutput(outputId(state.taskId)));
      let url: string | undefined;
      if (await isOpen(state.port)) {
        url = addresses.get(state.port) ?? `http://localhost:${state.port}`;
      } else {
        for (const [port, address] of addresses) {
          if (!(await isOpen(port))) continue;
          otherSince ||= Date.now();
          if (Date.now() - otherSince > OTHER_PORT_WAIT_MS) url = address;
          break;
        }
      }
      if (url && isWaiting()) this.change(state, { status: 'ready', url });
      else await new Promise((resolve) => setTimeout(resolve, CHECK_EVERY_MS));
    }
  }
}
