import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import type { IPty } from 'node-pty';

const MAX_SCROLLBACK_CHARS = 200_000;
const KILL_TIMEOUT_MS = 3000;

interface Session {
  pty: IPty;
  /** Recent output, so the panel can be closed and opened again. */
  buffer: string;
  /** Characters produced so far. Tells the renderer which output it already has. */
  end: number;
  exited: Promise<void>;
  /** Set for a command. Its output stays until the next one. */
  command?: { onExit: (code: number, stopped: boolean) => void; stopped?: boolean; ended?: boolean };
}

export interface TerminalOutput {
  taskId: string;
  data: string;
  end: number;
}

export interface TerminalSnapshot {
  ok: boolean;
  error?: string;
  fresh: boolean;
  buffer: string;
  end: number;
  /** Lets xterm wrap lines the way this Windows version does. */
  windowsBuild?: number;
  /** A command that is through. Only its output is left. */
  ended?: boolean;
}

function shellCommand(): { file: string; args: string[] } {
  if (process.platform === 'win32') return { file: 'powershell.exe', args: ['-NoLogo'] };
  return { file: process.env.SHELL || '/bin/sh', args: ['-l'] };
}

function shellEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    // Kumpanya's own settings and tokens are not for programs run in the terminal.
    if (value !== undefined && !/^(KUMPANYA|ELECTRON)_/i.test(key)) env[key] = value;
  }
  return env;
}

/** A string is one command line for Windows, passed on without further quoting. */
function commandInShell(command: string): { file: string; args: string[] | string } {
  if (process.platform === 'win32') {
    return { file: process.env.ComSpec || 'cmd.exe', args: `/d /s /c "${command}"` };
  }
  return { file: process.env.SHELL || '/bin/sh', args: ['-l', '-c', command] };
}

function toSize(value: number, fallback: number): number {
  return Number.isFinite(value) ? Math.min(1000, Math.max(2, Math.floor(value))) : fallback;
}

/** Shells of the side panel, kept alive while the panel is closed. */
export class TaskTerminals {
  private readonly sessions = new Map<string, Session>();
  private readonly starting = new Map<string, Promise<Session>>();

  constructor(
    private readonly onOutput: (output: TerminalOutput) => void,
    private readonly onExit: (taskId: string) => void,
  ) {}

  async open(taskId: string, cwd: string, cols: number, rows: number): Promise<TerminalSnapshot> {
    let session = this.sessions.get(taskId);
    const fresh = !session && !this.starting.has(taskId);
    try {
      if (!session) {
        let pending = this.starting.get(taskId);
        if (!pending) {
          pending = this.start(taskId, cwd, cols, rows).finally(() => this.starting.delete(taskId));
          this.starting.set(taskId, pending);
        }
        session = await pending;
      }
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      return { ok: false, error, fresh, buffer: '', end: 0 };
    }
    this.resize(taskId, cols, rows);
    return {
      ok: true,
      fresh,
      buffer: session.buffer,
      end: session.end,
      ...(session.command?.ended ? { ended: true } : {}),
      ...(process.platform === 'win32' ? { windowsBuild: Number(os.release().split('.')[2]) } : {}),
    };
  }

  /** Runs a command in place of a shell. Resolves once it has started. */
  async run(
    id: string,
    cwd: string,
    command: string,
    env: Record<string, string>,
    onExit: (code: number, stopped: boolean) => void,
  ): Promise<void> {
    await this.start(id, cwd, 100, 30, { ...commandInShell(command), env, onExit });
  }

  getOutput(id: string): string {
    return this.sessions.get(id)?.buffer ?? '';
  }

  private async start(
    taskId: string,
    cwd: string,
    cols: number,
    rows: number,
    command?: {
      file: string;
      args: string[] | string;
      env: Record<string, string>;
      onExit: (code: number, stopped: boolean) => void;
    },
  ): Promise<Session> {
    const folder = cwd || os.homedir();
    if (!fs.existsSync(folder)) throw new Error('The folder of this task no longer exists.');
    // Loaded on first use, so a missing native build cannot stop the app from starting.
    const { spawn } = await import('node-pty');
    const { file, args } = command ?? shellCommand();
    const pty = spawn(file, args, {
      name: 'xterm-256color',
      cols: toSize(cols, 80),
      rows: toSize(rows, 24),
      cwd: folder,
      env: { ...shellEnv(), ...command?.env },
    });
    let markExited = () => {};
    const session: Session = {
      pty,
      buffer: '',
      end: 0,
      exited: new Promise((resolve) => {
        markExited = resolve;
      }),
      ...(command ? { command: { onExit: command.onExit } } : {}),
    };
    this.sessions.set(taskId, session);
    pty.onData((data) => {
      session.end += data.length;
      session.buffer += data;
      if (session.buffer.length > MAX_SCROLLBACK_CHARS * 1.5) {
        // Cut at a line start so no escape sequence is split.
        const cut = session.buffer.indexOf('\n', session.buffer.length - MAX_SCROLLBACK_CHARS);
        session.buffer = session.buffer.slice(cut + 1);
      }
      this.onOutput({ taskId, data, end: session.end });
    });
    pty.onExit(({ exitCode }) => {
      if (session.command) {
        session.command.ended = true;
        session.command.onExit(exitCode, Boolean(session.command.stopped));
      } else if (this.sessions.get(taskId) === session) {
        this.sessions.delete(taskId);
      }
      markExited();
      this.onExit(taskId);
    });
    return session;
  }

  /** The session, unless only its output is left. */
  private getLive(taskId: string): Session | undefined {
    const session = this.sessions.get(taskId);
    return session?.command?.ended ? undefined : session;
  }

  write(taskId: string, data: string): void {
    this.getLive(taskId)?.pty.write(data);
  }

  resize(taskId: string, cols: number, rows: number): void {
    const pty = this.getLive(taskId)?.pty;
    if (!pty) return;
    const nextCols = toSize(cols, pty.cols);
    const nextRows = toSize(rows, pty.rows);
    if (nextCols !== pty.cols || nextRows !== pty.rows) pty.resize(nextCols, nextRows);
  }

  /** Resolves once the shell is gone, because Windows cannot delete a folder a shell is in. */
  async close(taskId: string): Promise<void> {
    const session = this.getLive(taskId);
    if (!session) return;
    if (session.command) session.command.stopped = true;
    if (process.platform === 'win32') {
      // Ends programs started from the shell too, such as a dev server.
      execFile('taskkill', ['/pid', String(session.pty.pid), '/T', '/F'], { windowsHide: true }, () => {});
    } else {
      session.pty.kill();
    }
    await Promise.race([
      session.exited,
      new Promise((resolve) => setTimeout(resolve, KILL_TIMEOUT_MS)),
    ]);
  }

  /** Shells are named after their task: `<taskId>~terminal1`. */
  async closeTask(taskId: string): Promise<void> {
    const ids = [...this.sessions.keys()].filter((id) => id.startsWith(`${taskId}~`));
    await Promise.all(ids.map((id) => this.close(id)));
    for (const id of ids) this.sessions.delete(id);
  }

  async closeAll(): Promise<void> {
    await Promise.all([...this.sessions.keys()].map((taskId) => this.close(taskId)));
  }
}
