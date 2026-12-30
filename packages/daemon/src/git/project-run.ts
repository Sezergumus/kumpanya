import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { ProjectChecks, ProjectRun, RunPlan, Task } from '@kumpanya/protocol';
import { runGit } from './worktree.js';

const LOCK_FILES: [file: string, manager: string][] = [
  ['pnpm-lock.yaml', 'pnpm'],
  ['yarn.lock', 'yarn'],
  ['bun.lock', 'bun'],
  ['bun.lockb', 'bun'],
];
const START_SCRIPTS = ['dev', 'start', 'serve'];

function readText(file: string): string {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}

/** Env files that Git ignores, so a new worktree does not have them. */
async function findEnvFiles(folder: string): Promise<string[]> {
  const res = await runGit(
    ['ls-files', '--others', '--ignored', '--exclude-standard', '--directory', '-z'],
    { cwd: folder, optionalLocks: false, allowFailure: true },
  );
  if (res.exitCode !== 0) return [];
  return res.stdout.split('\0').filter((file) => /(^|\/)\.env[^/]*$/.test(file));
}

/** A first guess at how a project starts. The user can change it before it is used. */
export async function suggestRun(folder: string): Promise<ProjectRun> {
  const has = (file: string) => fs.existsSync(path.join(folder, file));
  const run: ProjectRun = { command: '', setup: '', copy: await findEnvFiles(folder) };

  if (has('package.json')) {
    let manifest: Record<string, Record<string, string> | undefined> = {};
    try {
      manifest = JSON.parse(readText(path.join(folder, 'package.json'))) ?? {};
    } catch {
      // Leave the fields empty for a file nobody can read.
    }
    const manager = LOCK_FILES.find(([file]) => has(file))?.[1] ?? 'npm';
    const script = START_SCRIPTS.find((name) => manifest.scripts?.[name]);
    run.setup = `${manager} install`;
    if (script) {
      // Vite does not read PORT. Every other common dev server does.
      const usesVite = /^vite( dev| serve)?( |$)/.test(manifest.scripts?.[script] ?? '');
      const flags = manager === 'npm' ? ' -- --port {port}' : ' --port {port}';
      run.command = `${manager} run ${script}${usesVite ? flags : ''}`;
    }
  } else if (has('manage.py')) {
    run.command = 'python manage.py runserver {port}';
  } else if (has('Cargo.toml')) {
    run.command = 'cargo run';
  } else if (has('go.mod')) {
    run.command = 'go run .';
  }
  return run;
}

/** A first guess at how a project is tested. Nothing of it runs before the user agrees. */
export async function suggestChecks(folder: string, run?: ProjectRun): Promise<ProjectChecks> {
  const setup = (run ?? (await suggestRun(folder))).setup;
  const has = (file: string) => fs.existsSync(path.join(folder, file));
  if (has('package.json')) {
    let script: unknown;
    try {
      script = JSON.parse(readText(path.join(folder, 'package.json')))?.scripts?.test;
    } catch {
      // A file nobody can read has no tests either.
    }
    // What npm writes into a new package is not a test.
    if (typeof script !== 'string' || /no test specified/.test(script)) return { test: '', setup };
    const manager = LOCK_FILES.find(([file]) => has(file))?.[1] ?? 'npm';
    return { test: `${manager} run test`, setup };
  }
  if (has('Cargo.toml')) return { test: 'cargo test', setup };
  if (has('go.mod')) return { test: 'go test ./...', setup };
  if (has('manage.py')) return { test: 'python manage.py test', setup };
  if (has('pytest.ini') || has('conftest.py') || /\[tool\.pytest/.test(readText(path.join(folder, 'pyproject.toml')))) {
    return { test: 'python -m pytest', setup };
  }
  return { test: '', setup };
}

/** An empty file that says a setup went well here. Another command or other packages need another one. */
export async function findSetupMarker(folder: string, setup: string): Promise<string> {
  const key = crypto
    .createHash('sha256')
    .update(setup)
    .update(readText(path.join(folder, 'package.json')))
    .digest('hex')
    .slice(0, 12);
  const res = await runGit(['rev-parse', '--git-path', `kumpanya-setup-${key}`], { cwd: folder });
  return path.resolve(folder, res.stdout.trim());
}

/** Copies files the project has and the worktree lacks. */
async function copyFiles(from: string, to: string, files: readonly string[]): Promise<void> {
  for (const file of files) {
    const source = path.resolve(from, file);
    const target = path.resolve(to, file);
    const inside = path.relative(from, source);
    if (!inside || inside.startsWith('..') || path.isAbsolute(inside)) {
      throw new Error(`"${file}" is outside the project.`);
    }
    if (!fs.existsSync(source) || fs.existsSync(target)) continue;
    const ignored = await runGit(['check-ignore', '--quiet', '--', inside], {
      cwd: to,
      allowFailure: true,
    });
    // Such a file would be committed with the bot's work, and it often holds passwords.
    if (ignored.exitCode !== 0) {
      throw new Error(`Add "${file}" to .gitignore first, or it ends up in the commit of this task.`);
    }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.cpSync(source, target, { recursive: true });
  }
}

/** Gets the folder of a task ready and says what to start there. */
export async function prepareRun(task: Task, projectPath: string, run: ProjectRun): Promise<RunPlan> {
  const folder = task.worktreePath;
  if (!fs.existsSync(folder)) throw new Error('The folder of this task no longer exists.');
  const plan: RunPlan = { folder, command: run.command };
  // The project's own folder is the user's to set up.
  if (!task.useWorktree) return plan;

  await copyFiles(projectPath, folder, run.copy);
  if (!run.setup) return plan;

  const marker = await findSetupMarker(folder, run.setup);
  return fs.existsSync(marker) ? plan : { ...plan, setup: run.setup, marker };
}
