import {
  OrchestrationPlanOutputSchema,
  type ProviderId,
} from '@stave/protocol';

export interface BuildOrchestrationPlanPromptInput {
  projectName: string;
  baseBranch: string;
  goal: string;
  repoFiles: string[];
  availableProviders: ProviderId[];
}

export interface ParsedOrchestrationPlan {
  summary: string;
  subtasks: Array<{
    title: string;
    ownedPaths: string[];
    prompt: string;
    suggestedProvider: ProviderId;
  }>;
}

export const ORCHESTRATION_PLAN_JSON_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  required: ['summary', 'subtasks'],
  properties: {
    summary: { type: 'string', minLength: 1 },
    subtasks: {
      type: 'array',
      minItems: 1,
      maxItems: 8,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['title', 'ownedPaths', 'prompt'],
        properties: {
          title: { type: 'string', minLength: 1 },
          ownedPaths: {
            type: 'array',
            items: { type: 'string' },
          },
          prompt: { type: 'string', minLength: 1 },
          suggestedProvider: {
            type: 'string',
            enum: ['claude', 'codex', 'gemini', 'opencode', 'copilot'],
          },
        },
      },
    },
  },
});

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
    'Inspect the repository structure and split the goal below into 2 to 4 parallel subtasks with STRICTLY DISJOINT file ownership so workers can run concurrently in separate Git worktrees without merge conflicts.',
    '',
    `## Repository: ${input.projectName} (base branch: ${input.baseBranch})`,
    `Available worker CLIs: ${input.availableProviders.join(', ') || 'claude'}`,
    '',
    '## Goal',
    input.goal.trim(),
    '',
    '## Tracked Files (sample)',
    filesPreview,
    '',
    '## Output Format',
    'Return ONLY a single valid JSON object (no surrounding commentary or markdown fences):',
    '{"summary":"concise coordination plan","subtasks":[{"title":"short imperative title","ownedPaths":["path/or/dir/**"],"prompt":"self-contained instructions for this worker including owned files and expected verification","suggestedProvider":"claude"}]}',
  ].join('\n');
}

function tryValidatePlan(candidate: string): ParsedOrchestrationPlan | null {
  try {
    const raw: unknown = JSON.parse(candidate);
    const parsed = OrchestrationPlanOutputSchema.safeParse(raw);
    if (!parsed.success) return null;
    return {
      summary: parsed.data.summary,
      subtasks: parsed.data.subtasks.map((s) => ({
        title: s.title,
        ownedPaths: s.ownedPaths,
        prompt: s.prompt,
        suggestedProvider: s.suggestedProvider ?? 'claude',
      })),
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
  fallbackProvider: ProviderId,
  fallbackGoal: string,
): ParsedOrchestrationPlan {
  const trimmed = rawText.trim();
  const applyFallback = (plan: ParsedOrchestrationPlan): ParsedOrchestrationPlan => ({
    summary: plan.summary,
    subtasks: plan.subtasks.map((s) => ({
      ...s,
      suggestedProvider: s.suggestedProvider || fallbackProvider,
    })),
  });

  if (trimmed) {
    const direct = tryValidatePlan(trimmed);
    if (direct) return applyFallback(direct);

    const fenceRe = /```(?:json)?\s*([\s\S]*?)```/gi;
    let match: RegExpExecArray | null;
    while ((match = fenceRe.exec(trimmed)) !== null) {
      const inner = match[1]?.trim();
      if (!inner) continue;
      const valid = tryValidatePlan(inner);
      if (valid) return applyFallback(valid);
    }

    const objects = extractBalancedObjects(trimmed);
    for (let i = objects.length - 1; i >= 0; i--) {
      const obj = objects[i];
      if (!obj) continue;
      const valid = tryValidatePlan(obj);
      if (valid) return applyFallback(valid);
    }
  }

  return {
    summary:
      trimmed.slice(0, 400) ||
      'Planner did not return structured JSON; created a single editable subtask.',
    subtasks: [
      {
        title: fallbackGoal.split(/\r?\n/)[0]?.trim().slice(0, 64) || 'Execute goal',
        ownedPaths: [],
        prompt: fallbackGoal,
        suggestedProvider: fallbackProvider,
      },
    ],
  };
}
