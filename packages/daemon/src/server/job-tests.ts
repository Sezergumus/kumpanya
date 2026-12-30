import { spawn } from 'node:child_process';
import fs from 'node:fs';
import type { ProjectChecks } from '@kumpanya/protocol';
import { findSetupMarker } from '../git/project-run.js';

const TIMEOUT_MS = 10 * 60_000;
/** The end of the output says what went wrong. */
const MAX_OUTPUT = 6000;
// eslint-disable-next-line no-control-regex
const ANSI = /\u001b\[[0-9;?]*[A-Za-z]/g;

export interface CommandResult {
  ok: boolean;
  output: string;
}

function stopTree(pid: number): void {
  if (process.platform === 'win32') {
    spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
      .on('error', () => {})
      .unref();
    return;
  }
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    // It has already ended.
  }
}

/** Runs a command of the project in a folder. Rejects only when it was aborted. */
export function runCommand(
  command: string,
  folder: string,
  signal: AbortSignal,
  timeoutMs = TIMEOUT_MS,
): Promise<CommandResult> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const env: NodeJS.ProcessEnv = { ...process.env, CI: '1', NO_COLOR: '1' };
    // The tests of a project have no business with the app that runs them.
    for (const key of Object.keys(env)) {
      if (key.startsWith('KUMPANYA_') || key === 'ELECTRON_RUN_AS_NODE') delete env[key];
    }
    const child = spawn(command, {
      cwd: folder,
      env,
      shell: true,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
    });
    let output = '';
    let timedOut = false;
    const add = (chunk: Buffer) => {
      output = (output + chunk.toString('utf8')).slice(-MAX_OUTPUT * 2);
    };
    child.stdout.on('data', add);
    child.stderr.on('data', add);
    const stop = () => child.pid && stopTree(child.pid);
    const timer = setTimeout(() => {
      timedOut = true;
      stop();
    }, timeoutMs);
    signal.addEventListener('abort', stop, { once: true });
    const end = (ok: boolean, extra = '') => {
      clearTimeout(timer);
      signal.removeEventListener('abort', stop);
      if (signal.aborted) return reject(new Error('Stopped.'));
      const text = output.replace(ANSI, '').trim().slice(-MAX_OUTPUT);
      resolve({ ok, output: [text, extra].filter(Boolean).join('\n') });
    };
    child.on('error', (err) => end(false, err.message));
    child.on('close', (code) =>
      end(
        code === 0 && !timedOut,
        timedOut ? `It did not finish within ${Math.round(timeoutMs / 60_000)} minutes.` : '',
      ),
    );
  });
}

/** Installs what the tests need, once for each folder, and runs them there. */
export async function runTests(
  folder: string,
  checks: ProjectChecks,
  signal: AbortSignal,
): Promise<CommandResult> {
  if (checks.setup) {
    const marker = await findSetupMarker(folder, checks.setup);
    if (!fs.existsSync(marker)) {
      const setup = await runCommand(checks.setup, folder, signal);
      if (!setup.ok) return { ok: false, output: `${checks.setup}\n${setup.output}` };
      fs.writeFileSync(marker, '');
    }
  }
  return runCommand(checks.test, folder, signal);
}
