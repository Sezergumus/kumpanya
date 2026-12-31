export type ProviderId = 'claude' | 'codex' | 'agy' | 'opencode' | 'copilot';

export type ToolKind =
  | 'shell'
  | 'file_read'
  | 'file_write'
  | 'search'
  | 'web'
  | 'mcp'
  | 'other';

export type PermissionMode = 'plan' | 'auto' | 'turbo';

export const PERMISSION_MODE_ORDER: readonly PermissionMode[] = [
  'plan',
  'auto',
  'turbo',
];

export const PERMISSION_MODE_LABELS: Record<PermissionMode, string> = {
  plan: 'Plan',
  auto: 'Auto-edit',
  turbo: 'Turbo',
};

export const PERMISSION_MODE_DESCRIPTIONS: Record<PermissionMode, string> = {
  plan: 'Read-only, no file writes or shell commands',
  auto: 'Edit files inside the working directory',
  turbo: 'Full access including shell commands and tests',
};

export type EffortLevel =
  | 'none'
  | 'minimal'
  | 'low'
  | 'medium'
  | 'high'
  | 'xhigh'
  | 'max'
  | 'ultra'
  | 'persistent';

export const EFFORT_LABELS: Record<EffortLevel, string> = {
  none: 'None',
  minimal: 'Minimal',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Very high',
  max: 'Max',
  ultra: 'Ultra',
  persistent: 'Persistent',
};

export const PROVIDER_DEFAULT_EFFORTS: Record<ProviderId, readonly EffortLevel[]> = {
  claude: ['low', 'medium', 'high', 'xhigh', 'max'],
  codex: ['low', 'medium', 'high', 'xhigh', 'max'],
  agy: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
  opencode: ['low', 'medium', 'high', 'max'],
  copilot: ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'],
};

export type ModelsDiscoverySource = 'cli' | 'cache' | 'help' | 'none';

export interface ModelPreset {
  id: string;
  label: string;
  group?: string;
  description?: string;
  effortLevels?: EffortLevel[];
  defaultEffort?: EffortLevel;
}

export interface DetectedCli {
  id: ProviderId;
  label: string;
  installed: boolean;
  version?: string;
  resolvedPath?: string;
  overridePath?: string;
  supportsResume: boolean;
  supportsVerify: boolean;
  models: ModelPreset[];
  modelsSource?: ModelsDiscoverySource;
  modelsLoading?: boolean;
  error?: string;
}

export interface CliQuotaWindow {
  id: string;
  label: string;
  usedPercent: number;
  remainingPercent: number;
  resetsAt?: string;
  windowReset?: boolean;
}

export interface CliUsageMetrics {
  periodLabel: string;
  sessions?: number;
  requests?: number;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  aiCredits?: number;
  costUsd?: number;
}

export type CliUsageSource =
  | 'quota_cache'
  | 'session_log'
  | 'local_db'
  | 'cli_stats'
  | 'none';

export interface CliUsageSummary {
  provider: ProviderId;
  plan?: string;
  source: CliUsageSource;
  windows: CliQuotaWindow[];
  metrics?: CliUsageMetrics;
  updatedAt?: string;
  note?: string;
}

export const PROVIDER_ORDER: readonly ProviderId[] = [
  'claude',
  'codex',
  'agy',
  'opencode',
  'copilot',
];

export const PROVIDER_LABELS: Record<ProviderId, string> = {
  claude: 'Claude Code',
  codex: 'Codex',
  agy: 'Antigravity',
  opencode: 'OpenCode',
  copilot: 'Copilot CLI',
};

export const PROVIDER_SHORT_LABELS: Record<ProviderId, string> = {
  claude: 'Claude',
  codex: 'Codex',
  agy: 'Antigravity',
  opencode: 'OpenCode',
  copilot: 'Copilot',
};
