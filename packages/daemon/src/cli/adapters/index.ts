import { PROVIDER_ORDER, type ProviderId } from '@stave/protocol';
import { claudeAdapter } from './claude.js';
import { codexAdapter } from './codex.js';
import { copilotAdapter } from './copilot.js';
import { geminiAdapter } from './gemini.js';
import { opencodeAdapter } from './opencode.js';
import type { CliAdapter } from './types.js';

const ADAPTERS: Record<ProviderId, CliAdapter> = {
  claude: claudeAdapter,
  codex: codexAdapter,
  gemini: geminiAdapter,
  opencode: opencodeAdapter,
  copilot: copilotAdapter,
};

export function getAdapter(id: ProviderId): CliAdapter {
  return ADAPTERS[id];
}

export function listAdapters(): CliAdapter[] {
  return PROVIDER_ORDER.map((id) => ADAPTERS[id]);
}

export type {
  AdapterInvocationSpec,
  AdapterParser,
  AdapterParserContext,
  AdapterRunOptions,
  AdapterVerifyOptions,
  CliAdapter,
} from './types.js';

export {
  buildVerifyPrompt,
  parseVerifyOutput,
  VERIFICATION_JSON_SCHEMA,
  type BuildVerifyPromptInput,
  type ParsedVerificationOutput,
} from './verify-prompt.js';

export {
  buildOrchestrationPlanPrompt,
  parseOrchestrationPlan,
  ORCHESTRATION_PLAN_JSON_SCHEMA,
  type BuildOrchestrationPlanPromptInput,
  type ParsedOrchestrationPlan,
} from './orchestrate-prompt.js';
