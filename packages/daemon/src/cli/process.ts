import { spawn, type ChildProcess } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';

export interface StartRunProcessOptions {
  runId: string;
  command: string;
  args: string[];
  cwd: string;
  stdinPrompt?: string;
  env?: Record<string, string | undefined>;
  onStdoutLine: (line: string) => void;
  onStderrLine: (line: string) => void;
  onClose: (code: number | null, signal: NodeJS.Signals | null) => void;
  onError: (err: Error) => void;
}

export interface ActiveRunHandle {
  runId: string;
  pid: number | undefined;
}

interface ActiveEntry {
  runId: string;
  child: ChildProcess;
  killTimer?: ReturnType<typeof setTimeout>;
  cancelled: boolean;
}

const UNIX_KILL_GRACE_MS = 3000;

function buildChildEnv(overrides?: Record<string, string | undefined>): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  env['NO_COLOR'] = '1';
  env['FORCE_COLOR'] = '0';

  if (overrides) {
    for (const [key, value] of Object.entries(overrides)) {
      if (value === undefined) {
        delete env[key];
      } else {
        env[key] = value;
      }
    }
  }

  delete env['ELECTRON_RUN_AS_NODE'];
  return env;
}

function createLineEmitter(onLine: (line: string) => void) {
  const decoder = new StringDecoder('utf8');
  let buffer = '';

  const drainLines = () => {
    let newlineIdx = buffer.indexOf('\n');
    while (newlineIdx !== -1) {
      let line = buffer.slice(0, newlineIdx);
      if (line.endsWith('\r')) {
        line = line.slice(0, -1);
      }
      buffer = buffer.slice(newlineIdx + 1);
      onLine(line);
      newlineIdx = buffer.indexOf('\n');
    }
  };

  return {
    push(chunk: Buffer | string) {
      buffer += typeof chunk === 'string' ? chunk : decoder.write(chunk);
      drainLines();
    },
    flush() {
      buffer += decoder.end();
      drainLines();
      if (buffer.length > 0) {
        const trailing = buffer.endsWith('\r') ? buffer.slice(0, -1) : buffer;
        buffer = '';
        onLine(trailing);
      }
    },
  };
}

export class RunProcessManager {
  private readonly active = new Map<string, ActiveEntry>();

  start(options: StartRunProcessOptions): ActiveRunHandle {
    if (this.active.has(options.runId)) {
      throw new Error(`Process for run "${options.runId}" is already running.`);
    }

    const child = spawn(options.command, options.args, {
      cwd: options.cwd,
      env: buildChildEnv(options.env),
      shell: false,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
    });

    const entry: ActiveEntry = {
      runId: options.runId,
      child,
      cancelled: false,
    };
    this.active.set(options.runId, entry);

    const stdoutEmitter = createLineEmitter(options.onStdoutLine);
    const stderrEmitter = createLineEmitter(options.onStderrLine);

    child.stdout?.on('data', (chunk: Buffer) => {
      stdoutEmitter.push(chunk);
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      stderrEmitter.push(chunk);
    });

    if (child.stdin) {
      child.stdin.on('error', () => {
        // Ignore EPIPE / stream destroyed when child exits before consuming stdin.
      });
      try {
        if (options.stdinPrompt !== undefined) {
          child.stdin.end(options.stdinPrompt, 'utf8');
        } else {
          child.stdin.end();
        }
      } catch {
        // Ignore write-after-close / EPIPE errors.
      }
    }

    let settled = false;
    const cleanup = () => {
      if (entry.killTimer) {
        clearTimeout(entry.killTimer);
        entry.killTimer = undefined;
      }
      this.active.delete(options.runId);
    };

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      stdoutEmitter.flush();
      stderrEmitter.flush();
      cleanup();
      options.onError(err);
    });

    child.on('close', (code, signal) => {
      if (settled) return;
      settled = true;
      stdoutEmitter.flush();
      stderrEmitter.flush();
      cleanup();
      options.onClose(code, signal);
    });

    return {
      runId: options.runId,
      pid: child.pid,
    };
  }

  cancel(runId: string): boolean {
    const entry = this.active.get(runId);
    if (!entry) {
      return false;
    }

    entry.cancelled = true;
    const pid = entry.child.pid;

    if (pid === undefined) {
      try {
        entry.child.kill();
      } catch {
        // ignore
      }
      return true;
    }

    if (process.platform === 'win32') {
      try {
        const killer = spawn('taskkill', ['/PID', String(pid), '/T', '/F'], {
          shell: false,
          windowsHide: true,
          stdio: 'ignore',
        });
        killer.on('error', () => {
          try {
            entry.child.kill();
          } catch {
            // ignore
          }
        });
        killer.unref();
      } catch {
        try {
          entry.child.kill();
        } catch {
          // ignore
        }
      }
      return true;
    }

    try {
      process.kill(-pid, 'SIGTERM');
    } catch {
      try {
        entry.child.kill('SIGTERM');
      } catch {
        // ignore
      }
    }

    if (!entry.killTimer) {
      entry.killTimer = setTimeout(() => {
        if (!this.active.has(runId)) return;
        try {
          process.kill(-pid, 'SIGKILL');
        } catch {
          try {
            entry.child.kill('SIGKILL');
          } catch {
            // ignore
          }
        }
      }, UNIX_KILL_GRACE_MS);
      entry.killTimer.unref?.();
    }

    return true;
  }

  cancelAll(): void {
    for (const runId of this.activeRunIds()) {
      this.cancel(runId);
    }
  }

  isRunning(runId: string): boolean {
    return this.active.has(runId);
  }

  activeRunIds(): string[] {
    return Array.from(this.active.keys());
  }
}
