import type { Bot, SkillInfo } from '@kumpanya/protocol';
import { nameOf, type FileLinks, type FileTarget } from './fileLinks';

/** `bot` stands for everything after an @, files included. */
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
  | { type: 'skill'; raw: string; skill: SkillInfo }
  | { type: 'file'; raw: string; target: FileTarget };

const SIMPLE_TOKEN_RE = /^[a-zA-Z0-9._-]+$/;
const BOT_TOKEN_RE = /(^|\s)(@([a-zA-Z0-9](?:[a-zA-Z0-9._-]*[a-zA-Z0-9])?))(?=\s|$|[.,!?;:])/g;
const SKILL_TOKEN_RE = /(^|\s)(\/([a-zA-Z0-9](?:[a-zA-Z0-9._-]*[a-zA-Z0-9])?))(?=\s|$|[.,!?;:])/g;
const COMBINED_TOKEN_RE =
  /(^|\s)(@([a-zA-Z0-9](?:[a-zA-Z0-9._-]*[a-zA-Z0-9])?)|\/([a-zA-Z0-9](?:[a-zA-Z0-9._-]*[a-zA-Z0-9])?))(?=\s|$|[.,!?;:])/g;

const FILE_TOKEN_RE = /(^|\s)@(?:"([^"\n]+)"|([^\s"]+))/g;
const MAX_FILE_SUGGESTIONS = 20;

/** How a file is written in a message. */
export function getFileMentionToken(file: string): string {
  return /\s/.test(file) ? `@"${file}"` : `@${file}`;
}

/** Files for what was typed after the @. Without anything typed, the newest artifacts. */
export function filterFilesForQuery(links: FileLinks | null, query: string): string[] {
  if (!links) return [];
  const q = query.trim().toLowerCase().replaceAll('\\', '/');
  if (!q) return links.recent.slice(0, 5);
  return links.files
    .flatMap((file) => {
      const lower = file.toLowerCase();
      const name = nameOf(lower);
      const rank = name.startsWith(q) ? 0 : name.includes(q) ? 1 : lower.includes(q) ? 2 : -1;
      return rank < 0 ? [] : [{ file, rank }];
    })
    .sort((a, b) => a.rank - b.rank || a.file.length - b.file.length || a.file.localeCompare(b.file))
    .slice(0, MAX_FILE_SUGGESTIONS)
    .map((item) => item.file);
}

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
  links: FileLinks | null,
): PromptSegment[] {
  const segments: PromptSegment[] = [];
  let end = 0;
  for (const match of links ? text.matchAll(FILE_TOKEN_RE) : []) {
    const quoted = match[2];
    const name = quoted ?? match[3]!.replace(/[.,!?;:)]+$/, '');
    const target = links!.resolve(name);
    if (!target) continue;
    const start = match.index + match[1]!.length;
    const raw = quoted ? `@"${quoted}"` : `@${name}`;
    if (start > end) segments.push(...tokenizeNames(text.slice(end, start), bots, skills));
    segments.push({ type: 'file', raw, target });
    end = start + raw.length;
  }
  if (end < text.length) segments.push(...tokenizeNames(text.slice(end), bots, skills));
  return segments;
}

function tokenizeNames(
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

export function filterBotsForQuery(bots: readonly Bot[], query: string): Bot[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...bots];

  return bots
    .map((bot) => {
      const name = bot.name.toLowerCase();
      const slug = bot.slug.toLowerCase();
      const role = bot.role.toLowerCase();
      let rank = -1;
      if (name.startsWith(q) || slug.startsWith(q)) rank = 0;
      else if (name.includes(q) || slug.includes(q)) rank = 1;
      else if (role.includes(q)) rank = 2;
      return { bot, rank };
    })
    .filter((item) => item.rank >= 0)
    .sort((a, b) => a.rank - b.rank || a.bot.name.localeCompare(b.bot.name))
    .map((item) => item.bot);
}

export function filterSkillsForQuery(skills: readonly SkillInfo[], query: string): SkillInfo[] {
  const q = query.trim().toLowerCase();
  if (!q) {
    return [...skills].sort((a, b) => {
      if (a.source !== b.source) return a.source === 'project' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }

  return skills
    .map((skill) => {
      const name = skill.name.toLowerCase();
      const desc = skill.description.toLowerCase();
      let rank = -1;
      if (name.startsWith(q)) rank = 0;
      else if (name.includes(q)) rank = 1;
      else if (desc.includes(q)) rank = 2;
      return { skill, rank };
    })
    .filter((item) => item.rank >= 0)
    .sort((a, b) => {
      if (a.rank !== b.rank) return a.rank - b.rank;
      if (a.skill.source !== b.skill.source) return a.skill.source === 'project' ? -1 : 1;
      return a.skill.name.localeCompare(b.skill.name);
    })
    .map((item) => item.skill);
}
