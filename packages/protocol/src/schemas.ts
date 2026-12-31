import { z } from 'zod';
import {
  BOT_AVATAR_BODIES,
  BOT_AVATAR_COLORS,
  BOT_AVATAR_EYES,
  BOT_AVATAR_HEADS,
  BOT_AVATAR_MOUTHS,
} from './bots.js';
import {
  MAX_PARALLEL_JOBS,
  PICTURE_SOURCES,
  PLAN_APPROVALS,
  MAX_TRANSPARENCY,
  MAX_VERSIONS,
  THEME_IDS,
  THEME_MODES,
  UI_PARTS,
} from './domain.js';
import { OwnThemeSchema, ThemeQuestionSchema } from './own-themes.js';
import { RISK_AREAS } from './risk.js';

export const BotAvatarBodySchema = z.enum(BOT_AVATAR_BODIES);
export const BotAvatarEyesSchema = z.enum(BOT_AVATAR_EYES);
export const BotAvatarHeadSchema = z.enum(BOT_AVATAR_HEADS);
export const BotAvatarMouthSchema = z.enum(BOT_AVATAR_MOUTHS);
export const BotAvatarColorSchema = z.enum(BOT_AVATAR_COLORS);

export const BotAvatarSchema = z.object({
  body: BotAvatarBodySchema,
  eyes: BotAvatarEyesSchema,
  head: BotAvatarHeadSchema,
  mouth: BotAvatarMouthSchema,
  color: BotAvatarColorSchema,
});

export const BotScheduleSchema = z.object({
  enabled: z.boolean(),
  days: z.array(z.number().int().min(0).max(6)).min(1).max(7),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Invalid time'),
  prompt: z.string().max(8000),
  catchUp: z.boolean(),
});

export const ProviderIdSchema = z.enum([
  'claude',
  'codex',
  'agy',
  'opencode',
  'copilot',
]);

export const EffortLevelSchema = z.enum([
  'none',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
  'ultra',
  'persistent',
]);

export const PermissionModeSchema = z.preprocess(
  (value) => (value === 'default' ? 'auto' : value),
  z.enum(['plan', 'auto', 'turbo']),
);

export const TaskKindSchema = z.enum(['workspace', 'chat', 'bot']);

export const CommitHashSchema = z.string().regex(/^[0-9a-fA-F]{4,40}$/, 'Invalid commit hash');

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

export const OrchestrationPlanSubtaskSchema = z.object({
  title: z.string().min(1).max(160),
  ownedPaths: z.array(z.string().min(1)).default([]),
  prompt: z.string().min(1),
  // A wrong choice falls back to the bot's own settings instead of losing the plan.
  bot: z.string().nullish().catch(null),
  provider: ProviderIdSchema.nullish().catch(null),
  model: z.string().max(120).nullish().catch(null),
  effort: EffortLevelSchema.nullish().catch(null),
  modelReason: z.string().nullish().catch(null),
  after: z.array(z.number().int()).nullish().catch(null),
  risks: z
    .array(z.string())
    .nullish()
    .catch(null)
    .transform((areas) => RISK_AREAS.filter((area) => areas?.includes(area))),
});

export const OrchestrationPlanOutputSchema = z.object({
  summary: z.string().min(1),
  guests: z
    .array(
      z.object({
        key: z.string().min(1),
        role: z.string().min(1).transform((role) => role.slice(0, 160)),
        instructions: z.string().min(1).max(16000),
      }),
    )
    .nullish()
    .catch(null),
  assumptions: z.array(z.string().trim().min(1)).nullish().catch(null),
  subtasks: z.array(OrchestrationPlanSubtaskSchema).min(1).max(8),
});

const TimeOfDaySchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

export const ThemeOptionsSchema = z.object({
  accent: z
    .string()
    .regex(/^#[0-9a-f]{6}$/i)
    .nullable(),
  picture: z.enum(PICTURE_SOURCES),
  pixels: z.boolean(),
  strength: z.number().min(0).max(100),
  chatStrength: z.number().min(0).max(100),
  sidebarTint: z.number().min(0).max(100),
  // Settings from before these options have no value.
  mode: z.enum(THEME_MODES).default('system'),
  lightFrom: TimeOfDaySchema.default('07:00'),
  darkFrom: TimeOfDaySchema.default('19:00'),
  motion: z.boolean().default(true),
  transparency: z.number().min(0).max(MAX_TRANSPARENCY).default(0),
  customStyles: z.boolean().default(true),
  sidebarPicture: z.boolean().default(true),
});

const TaskRunSchema = z.object({
  taskId: z.string().min(1),
  prompt: z.string().min(1),
  allowCommand: z.string().min(1).max(8000).optional(),
  provider: ProviderIdSchema.optional(),
  model: z.string().max(120).optional(),
  effort: EffortLevelSchema.optional(),
  permissionMode: PermissionModeSchema.optional(),
  attachments: z.array(z.string().min(1)).max(20).optional(),
  command: z
    .discriminatedUnion('name', [
      z.object({ name: z.literal('plan') }),
      z.object({ name: z.literal('versions'), count: z.number().int().min(2).max(MAX_VERSIONS) }),
      // Later rounds are written by the daemon itself.
      z.object({ name: z.literal('goal'), round: z.literal(1) }),
    ])
    .optional(),
});

export const RpcParamSchemas = {
  health: z.object({}).strict(),
  'cli.detect': z.object({ rescan: z.boolean().optional() }),
  'cli.usage': z.object({ refresh: z.boolean().optional() }),
  'project.list': z.object({}).strict(),
  'project.add': z.object({ path: z.string().min(1) }),
  'storage.read': z.object({}),
  'storage.removePackages': z.object({ paths: z.array(z.string().min(1)).min(1).max(1000) }),
  'storage.removeWorktrees': z.object({
    worktrees: z
      .array(
        z.object({
          path: z.string().min(1),
          files: z.number().int().min(0),
          commits: z.number().int().min(0),
          unknown: z.boolean(),
        }),
      )
      .min(1)
      .max(1000),
  }),
  'project.remove': z.object({ projectId: z.string().min(1) }),
  'project.suggestRun': z.object({ projectId: z.string().min(1) }),
  'project.askCommands': z.object({
    projectId: z.string().min(1),
    failure: z
      .object({
        taskId: z.string().min(1),
        command: z.string().max(1000),
        setup: z.string().max(1000),
        output: z.string().max(20_000),
      })
      .optional(),
  }),
  'project.suggestChecks': z.object({ projectId: z.string().min(1) }),
  'project.setChecks': z.object({
    projectId: z.string().min(1),
    checks: z.object({
      test: z.string().trim().max(1000),
      setup: z.string().trim().max(1000),
    }),
  }),
  'project.setGrowTests': z.object({ projectId: z.string().min(1), grow: z.boolean() }),
  'task.lacksTests': z.object({ taskId: z.string().min(1) }),
  'project.setRun': z.object({
    projectId: z.string().min(1),
    run: z.object({
      command: z.string().trim().min(1).max(1000),
      setup: z.string().trim().max(1000),
      copy: z.array(z.string().trim().min(1).max(500)).max(50),
    }),
  }),
  'project.commits': z.object({
    projectId: z.string().min(1),
    limit: z.number().int().min(1).max(200).optional(),
  }),
  'project.commitDiff': z.object({
    projectId: z.string().min(1),
    commitHash: CommitHashSchema,
  }),
  'project.reviewCommit': z.object({
    projectId: z.string().min(1),
    commitHash: CommitHashSchema,
    verifierProvider: ProviderIdSchema,
    verifierModel: z.string().max(120).optional(),
  }),
  'bot.list': z.object({}).strict(),
  'bot.create': z.object({
    name: z.string().min(1).max(80),
    role: z.string().max(160).optional(),
    instructions: z.string().max(16000),
    provider: ProviderIdSchema,
    model: z.string().max(120).optional(),
    effort: EffortLevelSchema.optional(),
    permissionMode: PermissionModeSchema.optional(),
    projectId: z.string().min(1).nullable().optional(),
    avatar: BotAvatarSchema.optional(),
    schedule: BotScheduleSchema.nullable().optional(),
  }),
  'bot.update': z.object({
    botId: z.string().min(1),
    name: z.string().min(1).max(80).optional(),
    role: z.string().max(160).optional(),
    instructions: z.string().max(16000).optional(),
    provider: ProviderIdSchema.optional(),
    model: z.string().max(120).nullable().optional(),
    effort: EffortLevelSchema.nullable().optional(),
    permissionMode: PermissionModeSchema.optional(),
    projectId: z.string().min(1).nullable().optional(),
    avatar: BotAvatarSchema.optional(),
    schedule: BotScheduleSchema.nullable().optional(),
  }),
  'bot.delete': z.object({ botId: z.string().min(1) }),
  'skill.list': z.object({
    projectId: z.string().min(1).nullable().optional(),
    taskId: z.string().min(1).nullable().optional(),
  }),
  'task.list': z.object({
    projectId: z.string().min(1).nullable().optional(),
    kind: TaskKindSchema.optional(),
  }),
  'task.create': z.object({
    projectId: z.string().min(1).nullable(),
    kind: TaskKindSchema.optional(),
    botId: z.string().min(1).optional(),
    permissionMode: PermissionModeSchema.optional(),
    title: z.string().min(1).max(200),
    provider: ProviderIdSchema,
    model: z.string().max(120).optional(),
    effort: EffortLevelSchema.optional(),
    useWorktree: z.boolean().optional(),
    baseBranch: z.string().min(1).optional(),
  }),
  'task.updatePermission': z.object({
    taskId: z.string().min(1),
    permissionMode: PermissionModeSchema,
  }),
  'task.updateModel': z.object({
    taskId: z.string().min(1),
    model: z.string().max(120).nullable(),
  }),
  'task.updateEffort': z.object({
    taskId: z.string().min(1),
    effort: EffortLevelSchema.nullable(),
  }),
  'orchestration.list': z.object({
    projectId: z.string().min(1).optional(),
  }),
  'orchestration.plan': z.object({
    projectId: z.string().min(1),
    goal: z.string().min(1).max(16000),
    plannerProvider: ProviderIdSchema,
    plannerModel: z.string().max(120).optional(),
    attachments: z.array(z.string().min(1)).max(20).optional(),
    fromTaskId: z.string().min(1).optional(),
  }),
  'orchestration.revise': z.object({
    orchestrationId: z.string().min(1),
    text: z.string().trim().min(1).max(16000).optional(),
    kind: z.literal('tests').optional(),
  }),
  'orchestration.updateSubtasks': z.object({
    orchestrationId: z.string().min(1),
    subtasks: z.array(
      z.object({
        id: z.string().min(1),
        botId: z.string().min(1).optional(),
        title: z.string().min(1).max(160).optional(),
        prompt: z.string().min(1).optional(),
        ownedPaths: z.array(z.string()).optional(),
        provider: ProviderIdSchema.optional(),
        model: z.string().max(120).nullable().optional(),
        effort: EffortLevelSchema.nullable().optional(),
        permissionMode: PermissionModeSchema.optional(),
      }),
    ),
  }),
  'orchestration.execute': z.object({
    orchestrationId: z.string().min(1),
  }),
  'orchestration.message': z.object({
    orchestrationId: z.string().min(1),
    text: z.string().trim().min(1).max(16000),
    jobIds: z.array(z.string().min(1)).min(1).max(8).optional(),
    now: z.boolean().optional(),
  }),
  'orchestration.sendNow': z.object({
    orchestrationId: z.string().min(1),
    messageId: z.string().min(1),
  }),
  'orchestration.unsend': z.object({
    orchestrationId: z.string().min(1),
    messageId: z.string().min(1),
  }),
  'orchestration.goOn': z.object({ orchestrationId: z.string().min(1) }),
  'orchestration.keepGuest': z.object({
    orchestrationId: z.string().min(1),
    guestId: z.string().min(1),
  }),
  'orchestration.cancel': z.object({
    orchestrationId: z.string().min(1),
  }),
  'orchestration.delete': z.object({
    orchestrationId: z.string().min(1),
  }),
  'task.rename': z.object({
    taskId: z.string().min(1),
    title: z.string().min(1).max(200),
  }),
  'task.run': TaskRunSchema,
  'task.btw': z.object({
    taskId: z.string().min(1),
    question: z.string().trim().min(1).max(16000),
    provider: ProviderIdSchema.optional(),
    model: z.string().max(120).optional(),
    effort: EffortLevelSchema.optional(),
  }),
  'task.compact': z.object({ taskId: z.string().min(1) }),
  'task.goal': z.object({ taskId: z.string().min(1), action: z.enum(['resume', 'remove']) }),
  'task.queue': TaskRunSchema.extend({ now: z.boolean().optional() }),
  'task.unqueue': z.object({ taskId: z.string().min(1), messageId: z.string().min(1) }),
  'task.sendQueued': z.object({ taskId: z.string().min(1), messageId: z.string().min(1) }),
  'task.undoPreview': z.object({ taskId: z.string().min(1), runId: z.string().min(1) }),
  'task.undo': z.object({ taskId: z.string().min(1), runId: z.string().min(1) }),
  'task.redo': z.object({ taskId: z.string().min(1) }),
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
  'task.archive': z.object({
    taskIds: z.array(z.string().min(1)).min(1).max(1000),
    archived: z.boolean(),
  }),
  'task.branchInfo': z.object({ taskId: z.string().min(1) }),
  'task.push': z.object({ taskId: z.string().min(1), title: z.string().min(1).max(250) }),
  'task.prepareRun': z.object({ taskId: z.string().min(1) }),
  'pullRequest.list': z.object({}).strict(),
  'pullRequest.status': z.object({ taskId: z.string().min(1) }),
  'pullRequest.failedChecks': z.object({ taskId: z.string().min(1) }),
  'issue.list': z.object({ projectId: z.string().min(1) }),
  'issue.listAll': z.object({}).strict(),
  'issue.read': z.object({ projectId: z.string().min(1), number: z.number().int().positive() }),
  'attachment.save': z.object({
    name: z.string().min(1).max(255),
    dataBase64: z.string().min(1),
  }),
  'file.list': z.union([
    z.object({ taskId: z.string().min(1) }),
    z.object({ projectId: z.string().min(1) }),
  ]),
  'file.read': z.object({
    taskId: z.string().min(1),
    path: z.string().min(1).max(4096),
    knownVersion: z.number().optional(),
  }),
  'message.search': z.object({
    query: z.string().min(1).max(200),
    limit: z.number().int().min(1).max(50).optional(),
  }),
  'task.discard': z.object({ taskId: z.string().min(1) }),
  'task.verify': z.object({
    taskId: z.string().min(1),
    verifierProvider: ProviderIdSchema,
    verifierModel: z.string().max(120).optional(),
    includeTests: z.boolean().optional(),
  }),
  'verification.list': z.object({ taskId: z.string().min(1) }),
  'run.list': z.object({ taskId: z.string().min(1) }),
  'run.events': z.object({ runId: z.string().min(1) }),
  'theme.list': z.object({}).strict(),
  'theme.save': OwnThemeSchema,
  'theme.delete': OwnThemeSchema.pick({ id: true }),
  'theme.ask': ThemeQuestionSchema.extend({ provider: ProviderIdSchema }),
  'theme.stopAsking': ThemeQuestionSchema.pick({ requestId: true }),
  'settings.get': z.object({}).strict(),
  'settings.update': z.object({
    lightTheme: z.union([z.enum(THEME_IDS), OwnThemeSchema.shape.id]).optional(),
    darkTheme: z.union([z.enum(THEME_IDS), OwnThemeSchema.shape.id]).optional(),
    themeOptions: ThemeOptionsSchema.optional(),
    defaultProvider: ProviderIdSchema.optional(),
    defaultModels: z.partialRecord(ProviderIdSchema, z.string()).optional(),
    worktreeRoot: z.string().optional(),
    cliOverrides: z.partialRecord(ProviderIdSchema, z.string()).optional(),
    notifications: z.boolean().optional(),
    agentBrowser: z.boolean().optional(),
    botTalk: z.boolean().optional(),
    maxParallelJobs: z.number().int().min(1).max(MAX_PARALLEL_JOBS).optional(),
    planApproval: z.enum(PLAN_APPROVALS).optional(),
    reviewJobs: z.boolean().optional(),
    autoTitles: z.boolean().optional(),
    aiCommands: z.boolean().optional(),
    hiddenParts: z.array(z.enum(UI_PARTS)).optional(),
  }),
} as const;
