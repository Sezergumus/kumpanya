import type { Bot, SkillInfo } from '@pergel/protocol';

export type ComposerTriggerKind = 'bot' | 'skill';

export interface ComposerTrigger {
  kind: ComposerTriggerKind;
  query: string;
  start: number;
  end: number;
}

export type PromptSegment =
  | { type: 'text'; text: string }
  | { type: 'bot'; raw: string; bot: Bot }
  | { type: 'skill'; raw: string; skill: SkillInfo };

const SIMPLE_TOKEN_RE = /^[a-zA-Z0-9._-]+$/;
const BOT_TOKEN_RE = /(^|\s)(@([a-zA-Z0-9](?:[a-zA-Z0-9._-]*[a-zA-Z0-9])?))(?=\s|$|[.,!?;:])/g;
const SKILL_TOKEN_RE = /(^|\s)(\/([a-zA-Z0-9](?:[a-zA-Z0-9._-]*[a-zA-Z0-9])?))(?=\s|$|[.,!?;:])/g;
const COMBINED_TOKEN_RE =
  /(^|\s)(@([a-zA-Z0-9](?:[a-zA-Z0-9._-]*[a-zA-Z0-9])?)|\/([a-zA-Z0-9](?:[a-zA-Z0-9._-]*[a-zA-Z0-9])?))(?=\s|$|[.,!?;:])/g;

export function getBotMentionToken(bot: Bot): string {
  const trimmed = bot.name.trim();
  if (trimmed && SIMPLE_TOKEN_RE.test(trimmed)) {
    return trimmed;
  }
  return bot.slug;
}

function findBotByToken(token: string, bots: readonly Bot[]): Bot | undefined {
  const lower = token.toLowerCase();
  return bots.find((bot) => {
    if (bot.slug.toLowerCase() === lower) return true;
    const trimmed = bot.name.trim();
    return Boolean(trimmed && !/\s/.test(trimmed) && trimmed.toLowerCase() === lower);
  });
}

function findSkillByToken(token: string, skills: readonly SkillInfo[]): SkillInfo | undefined {
  const lower = token.toLowerCase();
  return skills.find((s) => s.name.toLowerCase() === lower);
}

export function detectComposerTrigger(text: string, cursor: number): ComposerTrigger | null {
  const safeCursor = Math.max(0, Math.min(cursor, text.length));
  const before = text.slice(0, safeCursor);

  const botMatch = /(?:^|\s)(@([^\s@]*))$/.exec(before);
  if (botMatch && botMatch[1] !== undefined) {
    return {
      kind: 'bot',
      query: botMatch[2] ?? '',
      start: safeCursor - botMatch[1].length,
      end: safeCursor,
    };
  }

  const skillMatch = /(?:^|\s)(\/([^\s/]*))$/.exec(before);
  if (skillMatch && skillMatch[1] !== undefined) {
    return {
      kind: 'skill',
      query: skillMatch[2] ?? '',
      start: safeCursor - skillMatch[1].length,
      end: safeCursor,
    };
  }

  return null;
}

export function applyComposerTrigger(
  text: string,
  trigger: { start: number; end: number },
  replacement: string,
): { nextText: string; nextCursor: number } {
  const after = text.slice(trigger.end);
  const needsSpace = !after.startsWith(' ') && !after.startsWith('\n');
  const inserted = needsSpace ? `${replacement} ` : replacement;
  const nextText = `${text.slice(0, trigger.start)}${inserted}${after}`;
  const nextCursor = trigger.start + inserted.length + (needsSpace ? 0 : 1);
  return { nextText, nextCursor };
}

export function insertTriggerChar(
  text: string,
  cursor: number,
  char: '@' | '/',
): { nextText: string; nextCursor: number } {
  const safeCursor = Math.max(0, Math.min(cursor, text.length));
  const before = text.slice(0, safeCursor);
  const after = text.slice(safeCursor);
  const needsLeadingSpace = before.length > 0 && !/\s$/.test(before);
  const inserted = needsLeadingSpace ? ` ${char}` : char;
  return {
    nextText: `${before}${inserted}${after}`,
    nextCursor: safeCursor + inserted.length,
  };
}

export function findActiveMentions(
  text: string,
  bots: readonly Bot[],
  skills: readonly SkillInfo[],
): { bots: Bot[]; skills: SkillInfo[] } {
  const matchedBots: Bot[] = [];
  const seenBots = new Set<string>();
  for (const match of text.matchAll(BOT_TOKEN_RE)) {
    const token = match[3];
    if (!token) continue;
    const bot = findBotByToken(token, bots);
    if (!bot || seenBots.has(bot.id)) continue;
    seenBots.add(bot.id);
    matchedBots.push(bot);
  }

  const matchedSkills: SkillInfo[] = [];
  const seenSkills = new Set<string>();
  for (const match of text.matchAll(SKILL_TOKEN_RE)) {
    const token = match[3];
    if (!token) continue;
    const skill = findSkillByToken(token, skills);
    if (!skill || seenSkills.has(skill.name.toLowerCase())) continue;
    seenSkills.add(skill.name.toLowerCase());
    matchedSkills.push(skill);
  }

  return { bots: matchedBots, skills: matchedSkills };
}

export function tokenizePrompt(
  text: string,
  bots: readonly Bot[],
  skills: readonly SkillInfo[],
): PromptSegment[] {
  const segments: PromptSegment[] = [];
  let cursor = 0;

  for (const match of text.matchAll(COMBINED_TOKEN_RE)) {
    const leadingWs = match[1] ?? '';
    const rawToken = match[2] ?? '';
    const botToken = match[3];
    const skillToken = match[4];
    const tokenStart = (match.index ?? 0) + leadingWs.length;
    const tokenEnd = tokenStart + rawToken.length;

    if (botToken) {
      const bot = findBotByToken(botToken, bots);
      if (!bot) continue;
      if (tokenStart > cursor) {
        segments.push({ type: 'text', text: text.slice(cursor, tokenStart) });
      }
      segments.push({ type: 'bot', raw: rawToken, bot });
      cursor = tokenEnd;
    } else if (skillToken) {
      const skill = findSkillByToken(skillToken, skills);
      if (!skill) continue;
      if (tokenStart > cursor) {
        segments.push({ type: 'text', text: text.slice(cursor, tokenStart) });
      }
      segments.push({ type: 'skill', raw: rawToken, skill });
      cursor = tokenEnd;
    }
  }

  if (cursor < text.length) {
    segments.push({ type: 'text', text: text.slice(cursor) });
  }

  if (segments.length === 0) {
    return [{ type: 'text', text }];
  }

  return segments;
}
