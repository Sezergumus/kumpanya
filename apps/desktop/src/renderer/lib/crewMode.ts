import type { SkillInfo } from '@kumpanya/protocol';

/** Our own action in the list behind `/`. It turns on the crew instead of going into the message. */
export const ORCHESTRATE: SkillInfo = {
  name: 'orchestrate',
  description: 'Split the work between several bots',
  source: 'global',
  filePath: '',
};

/** Finds `/orchestrate` that was typed out in full at the start of a message. */
export function takeOrchestrate(text: string): { text: string; isCrew: boolean } {
  const match = /^\s*\/orchestrate(?:\s+|$)/i.exec(text);
  return match ? { text: text.slice(match[0].length), isCrew: true } : { text, isCrew: false };
}
