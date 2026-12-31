import {
  OrchestrationPlanOutputSchema,
  PERMISSION_MODE_DESCRIPTIONS,
  PROVIDER_DEFAULT_EFFORTS,
  RISK_AREAS,
  RISK_LABELS,
  type Bot,
  type DetectedCli,
  type Orchestration,
  type PlanRequest,
} from '@kumpanya/protocol';
import type { z } from 'zod';

/** Some CLIs offer hundreds of models. */
const MAX_LISTED_MODELS = 25;
const MAX_BOT_TEXT = 400;
/** For the planner only. The user reads the short version. */
const FIRST_TESTS_JOB =
  'Subtask 1 sets up the usual test tool for this kind of project and writes a few good tests for what exists already, starting where a mistake would hurt most. They must run with the standard command of the project, such as the "test" script in package.json, end by themselves and need no network. It changes no behavior. If it needs a new package, name "dependencies" in its risks. Every other subtask names it in "after" and writes tests for what it adds.';

type PlanOutput = z.infer<typeof OrchestrationPlanOutputSchema>;

export interface BuildOrchestrationPlanPromptInput {
  projectName: string;
  baseBranch: string;
  goal: string;
  repoFiles: string[];
  crew: readonly Bot[];
  /** Installed CLIs only. */
  clis: readonly DetectedCli[];
  /** What was said before the user asked for a plan. */
  conversation?: string;
  /** The plan so far, when the user wants it changed. */
  current?: Pick<Orchestration, 'subtasks' | 'guests'>;
  requests?: readonly PlanRequest[];
  /** What runs the tests of the project. Left out when there are none or they should not grow. */
  testCommand?: string;
}

export interface ParsedOrchestrationPlan {
  summary: string;
  guests: NonNullable<PlanOutput['guests']>;
  /** What the planner had to guess. */
  assumptions: string[];
  subtasks: (Omit<PlanOutput['subtasks'][number], 'risks'> &
    Partial<Pick<PlanOutput['subtasks'][number], 'risks'>>)[];
  /** False when the answer could not be read and the goal became one job. */
  structured: boolean;
}

const nullable = (extra: object = {}) => ({ type: ['string', 'null'], ...extra });

export const ORCHESTRATION_PLAN_JSON_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  required: ['summary', 'assumptions', 'guests', 'subtasks'],
  properties: {
    summary: { type: 'string', minLength: 1 },
    assumptions: { type: 'array', items: { type: 'string', minLength: 1 } },
    guests: {
      type: 'array',
      maxItems: 8,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['key', 'role', 'instructions'],
        properties: {
          key: { type: 'string', minLength: 1 },
          role: { type: 'string', minLength: 1 },
          instructions: { type: 'string', minLength: 1 },
        },
      },
    },
    subtasks: {
      type: 'array',
      minItems: 1,
      maxItems: 8,
      items: {
        type: 'object',
        additionalProperties: false,
        required: [
          'title',
          'ownedPaths',
          'prompt',
          'bot',
          'provider',
          'model',
          'effort',
          'modelReason',
          'after',
          'risks',
        ],
        properties: {
          title: { type: 'string', minLength: 1 },
          ownedPaths: { type: 'array', items: { type: 'string' } },
          prompt: { type: 'string', minLength: 1 },
          bot: { type: 'string', minLength: 1 },
          provider: nullable(),
          model: nullable(),
          effort: nullable(),
          modelReason: nullable(),
          after: { type: 'array', items: { type: 'integer', minimum: 1 } },
          risks: { type: 'array', items: { type: 'string', enum: RISK_AREAS } },
        },
      },
    },
  },
});

function describeBot(bot: Bot): string {
  const about = bot.instructions.replace(/\s+/g, ' ').trim().slice(0, MAX_BOT_TEXT);
  const usual = [bot.provider, bot.model ?? 'default model', bot.effort].filter(Boolean).join(', ');
  return `- "${bot.name}"${bot.role ? ` (${bot.role})` : ''}: ${about || 'no instructions'}\n  Usual CLI: ${usual}. Rights: ${PERMISSION_MODE_DESCRIPTIONS[bot.permissionMode]}.`;
}

function describeCli(cli: DetectedCli): string {
  const models = cli.models.slice(0, MAX_LISTED_MODELS).map((model) => {
    const about = model.description ? `: ${model.description.slice(0, 100)}` : '';
    return `  - ${model.id}${about}`;
  });
  return [
    `- ${cli.id}. Effort levels: ${PROVIDER_DEFAULT_EFFORTS[cli.id].join(', ')}. Models:`,
    ...(models.length > 0 ? models : ['  - unknown, use null']),
  ].join('\n');
}

function describePlan({ subtasks, guests }: Pick<Orchestration, 'subtasks' | 'guests'>, crew: readonly Bot[]): string {
  const keyOf = (id: string | undefined) => {
    const guest = guests.findIndex((g) => g.id === id);
    return guest >= 0 ? `guest-${guest + 1}` : (crew.find((b) => b.id === id)?.name ?? null);
  };
  return JSON.stringify({
    guests: guests.map((g, i) => ({ key: `guest-${i + 1}`, role: g.role, instructions: g.instructions })),
    subtasks: subtasks.map((s) => ({
      title: s.title,
      ownedPaths: s.ownedPaths,
      prompt: s.prompt,
      bot: keyOf(s.botId),
      provider: s.provider,
      model: s.model ?? null,
      effort: s.effort ?? null,
      after: (s.dependsOn ?? []).map((id) => subtasks.findIndex((o) => o.id === id) + 1),
      risks: s.risks ?? [],
    })),
  });
}

export function buildOrchestrationPlanPrompt(
  input: BuildOrchestrationPlanPromptInput,
): string {
  const filesPreview =
    input.repoFiles.length > 0
      ? input.repoFiles.slice(0, 160).join('\n')
      : '(Repository file list is empty or unavailable.)';

  return [
    'You are the Lead Planner for a multi-agent coding orchestrator.',
    'This step is strictly READ-ONLY. Do NOT edit, create, or delete any files.',
    'Inspect the repository structure and split the goal below into subtasks for workers in separate Git worktrees. Use as few as make sense and at most 8.',
    '',
    `## Repository: ${input.projectName} (base branch: ${input.baseBranch})`,
    '',
    '## Goal',
    input.goal.trim(),
    '',
    ...(input.goal.includes('Attached files:')
      ? ['Every worker gets the attached files. If you cannot read them, tell the workers to look at them.', '']
      : []),
    ...(input.conversation ? ['## What was said before', input.conversation, ''] : []),
    ...(input.current && input.current.subtasks.length > 0
      ? [
          '## Your plan so far',
          describePlan(input.current, input.crew),
          'Return the whole plan again with the changes below. Keep everything they do not touch word for word, guests included. The user may have edited it.',
          '',
        ]
      : []),
    ...(input.requests && input.requests.length > 0
      ? ['## Changes the user asked for, oldest first', ...input.requests.map((r) => `- ${r.text}${r.kind === 'tests' ? ` ${FIRST_TESTS_JOB}` : ''}`), '']
      : []),
    '## Bots of the user',
    input.crew.length > 0 ? input.crew.map(describeBot).join('\n') : '(None yet.)',
    '',
    '## Installed CLIs',
    input.clis.map(describeCli).join('\n'),
    '',
    '## Order',
    '- Number the subtasks from 1 in the order you list them. Subtasks run at the same time unless "after" names earlier ones that must finish first.',
    '- A subtask with "after" starts with the finished changes of those subtasks in its folder. Use it when one needs the code of another, such as tests for new code. Do not use it only for tidiness, because it makes the user wait.',
    '- Subtasks that can run at the same time must own STRICTLY DISJOINT files, so that their work can be combined without conflicts. They cannot see each other, so write down any interface they share in both prompts.',
    '',
    ...(input.testCommand
      ? [
          '## Tests',
          `- The project has tests, run with \`${input.testCommand}\`. A subtask that adds or changes behavior also adds or updates the tests for it, so put those files into its "ownedPaths" and say in its prompt what to test.`,
          '- Do not make a subtask of its own for them, unless they cover several subtasks together.',
          '',
        ]
      : []),
    '## Who does what',
    '- Give every subtask the bot whose role and instructions fit best, by its exact name. One bot may take several subtasks at the same time.',
    '- Never give a read-only bot a subtask that must change files.',
    '- If no bot fits, describe a new one in "guests" with a short key, a role of a few words and reusable instructions, and use the key as "bot". Do not name it. Do not add guests nobody needs.',
    '- Keep the usual CLI, model and effort of a bot by leaving "provider", "model" and "effort" null. Choose others from the list above only when the subtask clearly calls for it, such as a cheap fast model for a small text change or a strong one for hard logic, and say why in "modelReason" in one short sentence.',
    '- For a guest, choose a model that fits the difficulty of the subtask.',
    '',
    '## What the user must know first',
    '- "risks" of a subtask: every area below that it changes, also through a command that acts outside its folder, such as on a real database or a live site. Usually empty.',
    ...RISK_AREAS.map((area) => `  - ${area}: ${RISK_LABELS[area]}`),
    '- "assumptions": what you had to guess about the goal, one short sentence each in the language of the goal. Only guesses that would change the work if they are wrong, not details a developer decides alone. Usually empty.',
    '',
    '## Tracked Files (sample)',
    filesPreview,
    '',
    '## Output Format',
    'Return ONLY a single valid JSON object (no surrounding commentary or markdown fences):',
    '{"summary":"concise coordination plan","assumptions":[],"guests":[{"key":"guest-1","role":"Database expert","instructions":"how this bot works, not tied to this goal"}],"subtasks":[{"title":"short imperative title","ownedPaths":["path/or/dir/**"],"prompt":"self-contained instructions for this worker including owned files and expected verification","bot":"exact bot name or guest key","provider":null,"model":null,"effort":null,"modelReason":null,"after":[],"risks":[]}]}',
  ].join('\n');
}

function tryValidatePlan(candidate: string): ParsedOrchestrationPlan | null {
  try {
    const parsed = OrchestrationPlanOutputSchema.safeParse(JSON.parse(candidate));
    if (!parsed.success) return null;
    return {
      ...parsed.data,
      guests: parsed.data.guests ?? [],
      assumptions: parsed.data.assumptions ?? [],
      structured: true,
    };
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
      start = foundEnd + 1;
    } else {
      break;
    }
  }
  return candidates;
}

export function parseOrchestrationPlan(
  rawText: string,
  fallbackGoal: string,
): ParsedOrchestrationPlan {
  const trimmed = rawText.trim();

  if (trimmed) {
    const direct = tryValidatePlan(trimmed);
    if (direct) return direct;

    const fenceRe = /```(?:json)?\s*([\s\S]*?)```/gi;
    let match: RegExpExecArray | null;
    while ((match = fenceRe.exec(trimmed)) !== null) {
      const inner = match[1]?.trim();
      if (!inner) continue;
      const valid = tryValidatePlan(inner);
      if (valid) return valid;
    }

    const objects = extractBalancedObjects(trimmed);
    for (let i = objects.length - 1; i >= 0; i--) {
      const obj = objects[i];
      if (!obj) continue;
      const valid = tryValidatePlan(obj);
      if (valid) return valid;
    }
  }

  return {
    summary:
      trimmed.slice(0, 400) ||
      'Planner did not return structured JSON; created a single editable subtask.',
    guests: [],
    assumptions: [],
    structured: false,
    subtasks: [
      {
        title: fallbackGoal.split(/\r?\n/)[0]?.trim().slice(0, 64) || 'Execute goal',
        ownedPaths: [],
        prompt: fallbackGoal,
      },
    ],
  };
}
