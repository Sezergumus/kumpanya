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

export interface DetectedCli {
  id: ProviderId;
  label: string;
  installed: boolean;
  version?: string;
  resolvedPath?: string;
  overridePath?: string;
  supportsResume: boolean;
  supportsVerify: boolean;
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

export interface ModelPreset {
  id: string;
  label: string;
}

export const PROVIDER_MODEL_PRESETS: Record<ProviderId, readonly ModelPreset[]> = {
  claude: [
    { id: 'sonnet', label: 'Sonnet' },
    { id: 'opus', label: 'Opus' },
    { id: 'haiku', label: 'Haiku' },
  ],
  codex: [
    { id: 'gpt-5.4', label: 'GPT-5.4' },
    { id: 'gpt-5.3-codex', label: 'GPT-5.3 Codex' },
    { id: 'o3', label: 'o3' },
  ],
  gemini: [
    { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro' },
    { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash' },
  ],
  opencode: [
    { id: 'anthropic/claude-sonnet-4-5', label: 'Claude Sonnet 4.5' },
    { id: 'openai/gpt-5', label: 'GPT-5' },
  ],
  copilot: [
    { id: 'auto', label: 'Auto' },
    { id: 'claude-sonnet-4.5', label: 'Claude Sonnet 4.5' },
    { id: 'gpt-5', label: 'GPT-5' },
  ],
};
