import {
  VerificationOutputSchema,
  type DiffResult,
  type VerificationIssue,
  type VerificationVerdict,
} from '@kumpanya/protocol';

export interface ParsedVerificationOutput {
  verdict: VerificationVerdict;
  summary: string;
  issues: VerificationIssue[];
  /** Set when the answer was not in the asked form, so nobody can say what it found. */
  isUnreadable?: boolean;
}

export interface BuildVerifyPromptInput {
  taskTitle: string;
  originalPrompt: string;
  diff: DiffResult;
  includeTests?: boolean;
  /** Test files in the diff, for a project whose tests grow with it. */
  testFiles?: readonly string[];
  /** What the review before this one found. The author has worked on it since. */
  earlierFindings?: string;
  commitContext?: {
    hash: string;
    subject: string;
    author: string;
  };
}

const MAX_PATCH_BYTES = 100 * 1024;

const LOCKFILE_BASENAMES = new Set([
  'pnpm-lock.yaml',
  'package-lock.json',
  'yarn.lock',
  'bun.lockb',
  'bun.lock',
  'cargo.lock',
  'poetry.lock',
  'uv.lock',
  'gemfile.lock',
  'composer.lock',
  'go.sum',
  'pipfile.lock',
  'flake.lock',
  'shrinkwrap.yaml',
  'npm-shrinkwrap.json',
]);

export const VERIFICATION_JSON_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  required: ['verdict', 'summary', 'issues'],
  properties: {
    verdict: {
      type: 'string',
      enum: ['pass', 'concerns', 'fail'],
    },
    summary: {
      type: 'string',
      minLength: 1,
    },
    issues: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['severity', 'title', 'detail'],
        properties: {
          severity: {
            type: 'string',
            enum: ['blocker', 'major', 'minor', 'nit'],
          },
          file: { type: 'string' },
          line: { type: 'integer', minimum: 1 },
          title: { type: 'string', minLength: 1 },
          detail: { type: 'string', minLength: 1 },
          suggestedFix: { type: 'string' },
        },
      },
    },
  },
});

function isLockfilePath(filePath: string): boolean {
  const normalized = filePath.replace(/\\/g, '/');
  const slashIdx = normalized.lastIndexOf('/');
  const base = (slashIdx >= 0 ? normalized.slice(slashIdx + 1) : normalized).toLowerCase();
  return LOCKFILE_BASENAMES.has(base);
}

interface DiffSection {
  filePath: string;
  content: string;
  isBinary: boolean;
}

function splitPatchSections(patch: string): DiffSection[] {
  if (!patch.trim()) {
    return [];
  }
  const lines = patch.split(/\r?\n/);
  const sections: DiffSection[] = [];
  let currentPath: string | null = null;
  let currentLines: string[] = [];

  const flush = () => {
    if (currentPath === null && currentLines.length === 0) return;
    const content = currentLines.join('\n');
    const isBinary =
      /^GIT binary patch$/m.test(content) || /^Binary files .+ differ$/m.test(content);
    sections.push({
      filePath: currentPath ?? 'unknown',
      content,
      isBinary,
    });
    currentPath = null;
    currentLines = [];
  };

  for (const line of lines) {
    const match = /^diff --git a\/(.+?) b\/(.+)$/.exec(line);
    if (match) {
      flush();
      currentPath = match[2] ?? match[1] ?? 'unknown';
      currentLines = [line];
    } else {
      currentLines.push(line);
    }
  }
  flush();
  return sections;
}

export function buildVerifyPrompt(input: BuildVerifyPromptInput): string {
  const { taskTitle, originalPrompt, diff, includeTests = false, testFiles, earlierFindings, commitContext } = input;
  const sections = splitPatchSections(diff.patch);

  const includedSections: string[] = [];
  const omittedLockfiles: string[] = [];
  const omittedBinary: string[] = [];
  const omittedForSize: string[] = [];
  let usedBytes = 0;

  for (const section of sections) {
    if (isLockfilePath(section.filePath)) {
      omittedLockfiles.push(section.filePath);
      continue;
    }
    if (section.isBinary) {
      omittedBinary.push(section.filePath);
      continue;
    }
    const sectionBytes = Buffer.byteLength(section.content, 'utf8') + 1;
    if (usedBytes + sectionBytes > MAX_PATCH_BYTES) {
      omittedForSize.push(section.filePath);
      continue;
    }
    includedSections.push(section.content);
    usedBytes += sectionBytes;
  }

  const parts: string[] = [
    commitContext
      ? 'You are performing a strict READ-ONLY review of an existing Git commit.'
      : 'You are performing a strict READ-ONLY code verification review.',
    'Do NOT modify, create, or delete any files. Do NOT run commands that alter git state or the workspace.',
    includeTests
      ? 'You may inspect relevant files and run read-only test commands if needed to verify behavior.'
      : 'Inspect the diff and relevant source files read-only; do not run destructive commands.',
    '',
    ...(commitContext
      ? [
          `## Commit: ${commitContext.hash.slice(0, 8)}: ${commitContext.subject}`,
          `Author: ${commitContext.author}`,
          'Review this Git commit for bugs, regressions, edge cases, and security issues.',
        ]
      : [
          `## Task: ${taskTitle}`,
          '',
          '## Original Instructions',
          originalPrompt.trim(),
        ]),
    '',
    `## Diff Summary (+${diff.totalAdded} / -${diff.totalRemoved}, ${diff.files.length} files)`,
  ];

  for (const f of diff.files) {
    parts.push(`- [${f.status}] ${f.path}${f.binary ? ' (binary)' : ` (+${f.added}/-${f.removed})`}`);
  }

  if (omittedLockfiles.length > 0) {
    parts.push('', `Omitted lockfiles (${omittedLockfiles.length}): ${omittedLockfiles.join(', ')}`);
  }
  if (omittedBinary.length > 0) {
    parts.push('', `Omitted binary files (${omittedBinary.length}): ${omittedBinary.join(', ')}`);
  }
  if (omittedForSize.length > 0) {
    parts.push(
      '',
      `Omitted due to 100KB diff cap (${omittedForSize.length}): ${omittedForSize.join(', ')}`,
    );
  }

  parts.push(
    '',
    '## How to judge',
    'Judge the work by what was asked for and by the size of this project, not by what a perfect version would have.',
    '- blocker: it does not do what was asked, breaks what worked before, loses data or opens a security hole in normal use.',
    '- major: a mistake that somebody will meet in normal use.',
    '- minor: everything that needs conditions the task does not speak of, such as a crash at the wrong moment, a full disk or several processes at once, and every improvement nobody asked for.',
  );

  if (earlierFindings) {
    parts.push(
      '',
      '## Findings of the review before this one',
      earlierFindings,
      '',
      'The author has worked on these since. First check whether each one is settled. It is also settled when the author had a good reason to leave it. Report as blocker or major only what is still open, what the fixes broke, and blockers the earlier review missed. Everything else that is new is minor.',
    );
  }

  if (testFiles) {
    parts.push(
      '',
      '## Tests',
      testFiles.length > 0
        ? `Test files in this diff: ${testFiles.join(', ')}`
        : 'No test file was added or changed.',
      'This project has tests, and what is new has to come with them. If the main behavior that the diff adds or changes has no test here or in the project, report it as a major issue with the title "Missing tests" and name the cases. The same goes for tests that would pass without the change. Further cases for behavior that has a test are minor. Text, style, settings and refactoring without new behavior need no tests.',
    );
  }

  parts.push('', '## Patch');
  if (includedSections.length > 0) {
    parts.push('```diff', includedSections.join('\n'), '```');
  } else if (diff.patch.trim().length > 0) {
    parts.push('(All patch sections were omitted above; inspect the listed files read-only if needed.)');
  } else {
    parts.push('(No diff content.)');
  }

  parts.push(
    '',
    '## Required Output Format',
    'Return ONLY a single valid JSON object (no surrounding prose or markdown fences) matching this exact schema:',
    '{"verdict":"pass"|"concerns"|"fail","summary":"concise review summary","issues":[{"severity":"blocker"|"major"|"minor"|"nit","file":"optional/path","line":123,"title":"short title","detail":"explanation","suggestedFix":"optional fix"}]}',
    '',
    'Use "pass" when there are no blocker or major issues, "concerns" for minor/moderate risks worth noting, and "fail" when correctness bugs, security issues, or unmet requirements are present.',
  );

  return parts.join('\n');
}

function tryValidateJson(candidate: string): ParsedVerificationOutput | null {
  try {
    const parsed: unknown = JSON.parse(candidate);
    const result = VerificationOutputSchema.safeParse(parsed);
    if (result.success) {
      return result.data;
    }
    return null;
  } catch {
    return null;
  }
}

function extractBalancedObjects(text: string): string[] {
  const candidates: string[] = [];
  let start = 0;

  while (start < text.length) {
    const openIdx = text.indexOf('{', start);
    if (openIdx === -1) break;

    let depth = 0;
    let inString = false;
    let escaped = false;
    let foundEnd = -1;

    for (let i = openIdx; i < text.length; i++) {
      const ch = text[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }
      if (ch === '"') {
        inString = true;
      } else if (ch === '{') {
        depth++;
      } else if (ch === '}') {
        depth--;
        if (depth === 0) {
          foundEnd = i;
          break;
        }
      }
    }

    if (foundEnd !== -1) {
      candidates.push(text.slice(openIdx, foundEnd + 1));
      start = openIdx + 1;
    } else {
      break;
    }
  }

  return candidates;
}

export function parseVerifyOutput(rawText: string): ParsedVerificationOutput {
  const trimmed = rawText.trim();

  if (trimmed.length > 0) {
    // 1. Direct JSON
    const direct = tryValidateJson(trimmed);
    if (direct) return direct;

    // 2. Fenced code block (```json ... ``` or ``` ... ```)
    const fenceRegex = /```(?:json)?\s*([\s\S]*?)```/gi;
    let match: RegExpExecArray | null;
    while ((match = fenceRegex.exec(trimmed)) !== null) {
      const inner = match[1]?.trim();
      if (!inner) continue;
      const fenced = tryValidateJson(inner);
      if (fenced) return fenced;
    }

    // 3. Embedded balanced JSON object(s)
    const objects = extractBalancedObjects(trimmed);
    for (let i = objects.length - 1; i >= 0; i--) {
      const candidate = objects[i];
      if (!candidate) continue;
      const embedded = tryValidateJson(candidate);
      if (embedded) return embedded;
    }
  }

  return {
    verdict: 'concerns',
    summary: trimmed.slice(0, 800) || 'Verifier returned unparseable output.',
    issues: [],
    isUnreadable: true,
  };
}
