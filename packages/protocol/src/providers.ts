export type ProviderId = 'claude' | 'codex' | 'gemini' | 'opencode' | 'copilot';

export type ToolKind =
  | 'shell'
  | 'file_read'
  | 'file_write'
  | 'search'
  | 'web'
  | 'mcp'
  | 'other';

export type PermissionMode = 'default' | 'auto' | 'plan';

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
