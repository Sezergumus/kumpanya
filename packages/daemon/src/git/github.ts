import { spawn } from 'node:child_process';
import fs from 'node:fs';
import type { BranchInfo, Project, PullRequest, PullRequestList, PushResult } from '@kumpanya/protocol';
import { commitWorktree, hasUncommittedChanges, runGit } from './worktree.js';

const GH_TIMEOUT_MS = 60_000;

/** Never let git or gh stop and wait for a password that nobody can type. */
const NO_PROMPT_ENV = { GIT_TERMINAL_PROMPT: '0', GH_PROMPT_DISABLED: '1' };

function runGh(args: string[], cwd: string): Promise<{ code: number | null; out: string; err: string }> {
  return new Promise((resolve) => {
    const child = spawn('gh', args, {
      cwd,
      shell: false,
      windowsHide: true,
      timeout: GH_TIMEOUT_MS,
      env: { ...process.env, ...NO_PROMPT_ENV },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (chunk: Buffer) => (out += chunk.toString()));
    child.stderr.on('data', (chunk: Buffer) => (err += chunk.toString()));
    child.on('error', (error) => resolve({ code: null, out, err: error.message }));
    child.on('close', (code) => resolve({ code: code ?? 1, out, err }));
  });
}

/** Turns an https or ssh GitHub remote into its web address, or null for any other host. */
export function githubWebUrl(remoteUrl: string): string | null {
  const match = /^(?:https:\/\/(?:[^@/]+@)?|git@|ssh:\/\/git@)github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?\/?$/i.exec(
    remoteUrl.trim(),
  );
  return match ? `https://github.com/${match[1]}` : null;
}

async function getOrigin(cwd: string): Promise<string | null> {
  const res = await runGit(['remote', 'get-url', 'origin'], { cwd, allowFailure: true });
  return res.exitCode === 0 ? res.stdout.trim() || null : null;
}

export async function getBranchInfo(worktreePath: string, baseBranch: string): Promise<BranchInfo> {
  if (!fs.existsSync(worktreePath)) return { ahead: 0, hasRemote: false, isGithub: false };
  const [count, origin] = await Promise.all([
    runGit(['rev-list', '--count', `${baseBranch}..HEAD`], {
      cwd: worktreePath,
      optionalLocks: false,
      allowFailure: true,
    }),
    getOrigin(worktreePath),
  ]);
  return {
    ahead: count.exitCode === 0 ? Number.parseInt(count.stdout.trim(), 10) || 0 : 0,
    hasRemote: origin !== null,
    isGithub: origin !== null && githubWebUrl(origin) !== null,
  };
}

interface GhPullRequest {
  number: number;
  title: string;
  url: string;
  headRefName: string;
  isDraft: boolean;
  updatedAt: string;
  reviewDecision?: string;
  /** Check runs have a status and a conclusion, older commit statuses only a state. */
  statusCheckRollup?: { status?: string; conclusion?: string; state?: string }[] | null;
}

const GH_PR_FIELDS = 'number,title,url,headRefName,isDraft,updatedAt,reviewDecision,statusCheckRollup';
const OK_RESULTS = ['SUCCESS', 'NEUTRAL', 'SKIPPED'];

function summarizeChecks(checks: GhPullRequest['statusCheckRollup']): PullRequest['checks'] {
  if (!checks?.length) return null;
  const isRunning = (check: (typeof checks)[number]) =>
    check.state ? check.state === 'PENDING' || check.state === 'EXPECTED' : check.status !== 'COMPLETED';
  const finished = checks.filter((check) => !isRunning(check));
  if (finished.some((check) => !OK_RESULTS.includes(check.state || check.conclusion || ''))) return 'failed';
  return finished.length < checks.length ? 'running' : 'passed';
}

/** Reads the output of `gh pr list --json`. */
export function parsePullRequests(json: string, projectId: string): PullRequest[] {
  return (JSON.parse(json) as GhPullRequest[]).map((pr) => ({
    projectId,
    number: pr.number,
    title: pr.title,
    url: pr.url,
    branch: pr.headRefName,
    draft: pr.isDraft,
    updatedAt: pr.updatedAt,
    checks: summarizeChecks(pr.statusCheckRollup),
    review:
      pr.reviewDecision === 'APPROVED'
        ? 'approved'
        : pr.reviewDecision === 'CHANGES_REQUESTED'
          ? 'changes'
          : null,
  }));
}

export async function listPullRequests(projects: Project[]): Promise<PullRequestList> {
  const origins = await Promise.all(
    projects.map((project) => (fs.existsSync(project.path) ? getOrigin(project.path) : null)),
  );
  // Two folders of the same repository have the same pull requests.
  const byRepository = new Map<string, Project>();
  projects.forEach((project, index) => {
    const web = githubWebUrl(origins[index] ?? '');
    if (web && !byRepository.has(web)) byRepository.set(web, project);
  });

  const errors: string[] = [];
  const lists = await Promise.all(
    [...byRepository.values()].map(async (project) => {
      const res = await runGh(['pr', 'list', '--state', 'open', '--limit', '50', '--json', GH_PR_FIELDS], project.path);
      if (res.code === null) throw new Error('The GitHub CLI (gh) is not installed. Get it from cli.github.com.');
      if (res.code === 0) return parsePullRequests(res.out, project.id);
      if (res.err.includes('gh auth login')) {
        throw new Error('You are not signed in to GitHub. Run "gh auth login" in a terminal.');
      }
      errors.push(`${project.name}: ${res.err.trim().split('\n')[0] || 'GitHub did not answer.'}`);
      return [];
    }),
  );
  return {
    items: lists.flat().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    errors,
    githubProjects: byRepository.size,
  };
}

export async function pushBranch(input: {
  worktreePath: string;
  branchName: string;
  baseBranch: string;
  title: string;
  body: string;
}): Promise<PushResult> {
  const { worktreePath: cwd, branchName, baseBranch } = input;
  const origin = await getOrigin(cwd);
  if (!origin) throw new Error('This repository has no "origin" remote to push to.');

  if (await hasUncommittedChanges(cwd)) await commitWorktree(cwd, input.title);
  const { ahead } = await getBranchInfo(cwd, baseBranch);
  if (ahead === 0) throw new Error('This branch has no commits to push.');

  await runGit(['push', '--set-upstream', 'origin', `HEAD:refs/heads/${branchName}`], {
    cwd,
    env: NO_PROMPT_ENV,
  });

  const web = githubWebUrl(origin);
  if (!web) return { pushed: true };
  const compareUrl = `${web}/compare/${encodeURIComponent(baseBranch)}...${encodeURIComponent(branchName)}?expand=1`;

  const existing = await runGh(['pr', 'view', branchName, '--json', 'url,state'], cwd);
  if (existing.code === 0) {
    try {
      const pr = JSON.parse(existing.out) as { url?: string; state?: string };
      if (pr.url && pr.state === 'OPEN') return { pushed: true, prUrl: pr.url };
    } catch {
      // Fall through and try to open a new pull request.
    }
  }

  const created = await runGh(
    ['pr', 'create', '--head', branchName, '--base', baseBranch, '--title', input.title, '--body', input.body],
    cwd,
  );
  const prUrl = /https:\/\/\S+\/pull\/\d+/.exec(created.out)?.[0];
  if (created.code === 0 && prUrl) return { pushed: true, prUrl };
  return {
    pushed: true,
    compareUrl,
    note:
      created.code === null
        ? 'The GitHub CLI (gh) is not installed.'
        : created.err.trim() || 'The GitHub CLI could not open a pull request.',
  };
}
