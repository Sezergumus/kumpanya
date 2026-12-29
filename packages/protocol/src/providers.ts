export type ProviderId = 'claude' | 'codex' | 'gemini' | 'opencode' | 'copilot';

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

export type ModelsDiscoverySource = 'cli' | 'cache' | 'help' | 'none';

export interface ModelPreset {
  id: string;
  label: string;
  group?: string;
  description?: string;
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

export const PROVIDER_ORDER: readonly ProviderId[] = [
  'claude',
  'codex',
  'gemini',
  'opencode',
  'copilot',
];

export const PROVIDER_LABELS: Record<ProviderId, string> = {
  claude: 'Claude Code',
  codex: 'Codex',
  gemini: 'Gemini CLI',
  opencode: 'OpenCode',
  copilot: 'Copilot CLI',
};

export const PROVIDER_SHORT_LABELS: Record<ProviderId, string> = {
  claude: 'Claude',
  codex: 'Codex',
  gemini: 'Gemini',
  opencode: 'OpenCode',
  copilot: 'Copilot',
};
