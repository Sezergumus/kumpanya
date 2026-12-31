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

/** Whether a file of the project that matches one of the patterns holds this text. */
async function holds(folder: string, text: string, ...files: string[]): Promise<boolean> {
  const res = await runGit(['grep', '--quiet', '--untracked', '-I', '-E', '-e', text, '--', ...files], {
    cwd: folder,
    optionalLocks: false,
    allowFailure: true,
  });
  return res.exitCode === 0;
}

/** Scripts that run the fast tests. Ones for a browser often need more than a new folder has. */
const TEST_SCRIPTS = ['test', 'test:unit', 'test:ci'];

function scriptsIn(file: string): Record<string, unknown> {
  try {
    return JSON.parse(readText(file))?.scripts ?? {};
  } catch {
    // A file nobody can read has no tests either.
    return {};
  }
}

/** The command that runs the tests of a project, or nothing when there are none. */
async function findTestCommand(folder: string): Promise<string> {
  const has = (file: string) => fs.existsSync(path.join(folder, file));
  const read = (file: string) => readText(path.join(folder, file));
  if (has('package.json')) {
    const scripts = scriptsIn(path.join(folder, 'package.json'));
    const name = TEST_SCRIPTS.find((key) => {
      const script = scripts[key];
      // What npm writes into a new package is not a test.
      return typeof script === 'string' && script.trim() !== '' && !/no test specified/.test(script);
    });
    const manager = LOCK_FILES.find(([file]) => has(file))?.[1] ?? 'npm';
    if (name) return `${manager} run ${name}`;
  }
  // These tools also succeed without a single test, so the tests themselves have to be there.
  if (has('Cargo.toml') && (await holds(folder, '#\\[([a-z_]+::)?test', '*.rs'))) return 'cargo test';
  if (has('go.mod') && (await holds(folder, '^func Test', '*_test.go'))) return 'go test ./...';
  if (await holds(folder, 'def test_', '*.py')) {
    if (has('manage.py')) return 'python manage.py test';
    const usesPytest =
      has('pytest.ini') ||
      has('conftest.py') ||
      (await holds(folder, 'pytest', '*.py', '*.toml', '*.cfg', '*.ini', '*requirements*.txt'));
    return usesPytest ? 'python -m pytest' : 'python -m unittest';
  }
  const top = fs.existsSync(folder) ? fs.readdirSync(folder) : [];
  if (
    top.some((file) => /\.(slnx?|[cf]sproj)$/.test(file)) &&
    (await holds(folder, 'Microsoft\\.NET\\.Test\\.Sdk', '*.csproj', '*.fsproj', '*.props'))
  ) {
    return 'dotnet test';
  }
  const local = process.platform === 'win32' ? '' : './';
  const usesGradle = has('gradlew');
  if ((usesGradle || has('pom.xml')) && (await holds(folder, '@Test', '*.java', '*.kt'))) {
    if (usesGradle) return `${local}gradlew test`;
    return has('mvnw') ? `${local}mvnw test` : 'mvn test';
  }
  if (scriptsIn(path.join(folder, 'composer.json')).test) return 'composer test';
  if (has('Gemfile') && (await holds(folder, 'describe', '*_spec.rb'))) return 'bundle exec rspec';
  if (has('mix.exs') && (await holds(folder, 'test ', '*_test.exs'))) return 'mix test';
  if (has('pubspec.yaml') && (await holds(folder, 'test\\(', '*_test.dart'))) {
    return /sdk:\s*flutter/.test(read('pubspec.yaml')) ? 'flutter test' : 'dart test';
  }
  const makefile = ['Makefile', 'makefile', 'GNUmakefile'].find((file) => top.includes(file));
  if (makefile && /^test\s*:/m.test(read(makefile))) return 'make test';
  return '';
}

/** A first guess at how a project is tested. Nothing of it runs before the user agrees. */
export async function suggestChecks(folder: string, run?: ProjectRun): Promise<ProjectChecks> {
  const setup = (run ?? (await suggestRun(folder))).setup;
  return { test: await findTestCommand(folder), setup };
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
