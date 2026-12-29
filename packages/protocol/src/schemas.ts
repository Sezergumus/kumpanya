import { z } from 'zod';

export const ProviderIdSchema = z.enum([
  'claude',
  'codex',
  'gemini',
  'opencode',
  'copilot',
]);

export const PermissionModeSchema = z.enum(['default', 'auto', 'plan']);

export const MergeStrategySchema = z.enum(['squash', 'rebase', 'merge']);

export const VerificationSeveritySchema = z.enum([
  'blocker',
  'major',
  'minor',
  'nit',
]);

export const VerificationVerdictSchema = z.enum(['pass', 'concerns', 'fail']);

export const VerificationIssueSchema = z.object({
  severity: VerificationSeveritySchema,
  file: z.string().optional(),
  line: z.number().int().positive().optional(),
  title: z.string().min(1),
  detail: z.string().min(1),
  suggestedFix: z.string().optional(),
});

export const VerificationOutputSchema = z.object({
  verdict: VerificationVerdictSchema,
  summary: z.string().min(1),
  issues: z.array(VerificationIssueSchema),
});

export const RpcParamSchemas = {
  health: z.object({}).strict(),
  'cli.detect': z.object({ rescan: z.boolean().optional() }),
  'project.list': z.object({}).strict(),
  'project.add': z.object({ path: z.string().min(1) }),
  'project.remove': z.object({ projectId: z.string().min(1) }),
  'task.list': z.object({ projectId: z.string().min(1).optional() }),
  'task.create': z.object({
    projectId: z.string().min(1),
    title: z.string().min(1).max(200),
    provider: ProviderIdSchema,
    useWorktree: z.boolean().optional(),
    baseBranch: z.string().min(1).optional(),
  }),
  'task.rename': z.object({
    taskId: z.string().min(1),
    title: z.string().min(1).max(200),
  }),
  'task.run': z.object({
    taskId: z.string().min(1),
    prompt: z.string().min(1),
    provider: ProviderIdSchema.optional(),
    permissionMode: PermissionModeSchema.optional(),
  }),
  'task.cancel': z.object({
    taskId: z.string().min(1),
    runId: z.string().min(1).optional(),
  }),
  'task.diff': z.object({ taskId: z.string().min(1) }),
  'task.commit': z.object({
    taskId: z.string().min(1),
    message: z.string().min(1).max(500),
  }),
  'task.merge': z.object({
    taskId: z.string().min(1),
    message: z.string().min(1).max(500).optional(),
    strategy: MergeStrategySchema.optional(),
    commitFirst: z.boolean().optional(),
  }),
  'task.discard': z.object({ taskId: z.string().min(1) }),
  'task.verify': z.object({
    taskId: z.string().min(1),
    verifierProvider: ProviderIdSchema,
    includeTests: z.boolean().optional(),
  }),
  'verification.list': z.object({ taskId: z.string().min(1) }),
  'run.list': z.object({ taskId: z.string().min(1) }),
  'run.events': z.object({ runId: z.string().min(1) }),
  'settings.get': z.object({}).strict(),
  'settings.update': z.object({
    theme: z.enum(['light', 'dark']).optional(),
    defaultProvider: ProviderIdSchema.optional(),
    worktreeRoot: z.string().optional(),
    cliOverrides: z.record(ProviderIdSchema, z.string()).optional(),
  }),
} as const;
