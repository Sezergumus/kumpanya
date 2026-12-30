import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Bot, SkillInfo } from '@kumpanya/protocol';

const MAX_SKILL_CONTENT_CHARS = 24_000;
const MAX_SKILLS_PER_RUN = 5;

const SKILL_TOKEN_RE = /(?:^|\s)\/([a-zA-Z0-9](?:[a-zA-Z0-9._-]*[a-zA-Z0-9])?)(?=\s|$|[.,!?;:])/g;
const BOT_MENTION_RE = /(?:^|\s)@([a-zA-Z0-9](?:[a-zA-Z0-9._-]*[a-zA-Z0-9])?)(?=\s|$|[.,!?;:])/g;

function unquoteYamlValue(raw: string): string {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2)
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function parseSkillFrontmatter(raw: string, fallbackName: string): { name: string; description: string } {
  const normalized = raw.replace(/\r\n/g, '\n');
  let body = normalized;
  let name = fallbackName;
  let description = '';

  if (normalized.startsWith('---\n')) {
    const closeIdx = normalized.indexOf('\n---', 4);
    if (closeIdx !== -1) {
      const fm = normalized.slice(4, closeIdx);
      const afterClose = normalized.indexOf('\n', closeIdx + 4);
      body = afterClose !== -1 ? normalized.slice(afterClose + 1) : '';

      const lines = fm.split('\n');
      let i = 0;
      while (i < lines.length) {
        const line = lines[i] ?? '';
        const match = /^([a-zA-Z0-9_-]+):\s*(.*)$/.exec(line);
        if (!match) {
          i += 1;
          continue;
        }
        const key = match[1]?.toLowerCase();
        const rest = (match[2] ?? '').trim();

        let value = rest;
        if (rest === '>' || rest === '|' || rest === '>-' || rest === '|-' || rest === '') {
          const contLines: string[] = [];
          let j = i + 1;
          while (j < lines.length) {
            const next = lines[j] ?? '';
            if (/^\s+/.test(next)) {
              contLines.push(next.trim());
              j += 1;
            } else if (next.trim() === '') {
              j += 1;
            } else {
              break;
            }
          }
          if (contLines.length > 0) {
            value = contLines.join(' ').trim();
            i = j;
          } else {
            value = '';
            i += 1;
          }
        } else {
          i += 1;
        }

        const cleaned = unquoteYamlValue(value);
        if (key === 'name' && cleaned) {
          name = cleaned;
        } else if (key === 'description' && cleaned) {
          description = cleaned;
        }
      }
    }
  }

  if (!description) {
    for (const line of body.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      if (trimmed.startsWith('#')) continue;
      if (trimmed.startsWith('---')) continue;
      description = trimmed.slice(0, 220);
      break;
    }
  }

  return { name, description };
}

export interface DiscoverSkillsOptions {
  projectPath?: string | null;
  kumpanyaHome: string;
  homeDir?: string;
}

export function discoverSkills(options: DiscoverSkillsOptions): SkillInfo[] {
  const homeDir = options.homeDir ?? os.homedir();
  const roots: Array<{ dir: string; source: 'project' | 'global' }> = [];

  if (options.projectPath && options.projectPath.trim()) {
    const projectRoot = path.resolve(options.projectPath);
    roots.push(
      { dir: path.join(projectRoot, '.agents', 'skills'), source: 'project' },
      { dir: path.join(projectRoot, '.claude', 'skills'), source: 'project' },
      { dir: path.join(projectRoot, '.codex', 'skills'), source: 'project' },
      { dir: path.join(projectRoot, '.kumpanya', 'skills'), source: 'project' },
    );
  }

  roots.push(
    { dir: path.join(options.kumpanyaHome, 'skills'), source: 'global' },
    { dir: path.join(homeDir, '.agents', 'skills'), source: 'global' },
    { dir: path.join(homeDir, '.claude', 'skills'), source: 'global' },
    { dir: path.join(homeDir, '.codex', 'skills'), source: 'global' },
  );

  const byName = new Map<string, SkillInfo>();

  for (const root of roots) {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(root.dir, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
      const skillFile = path.join(root.dir, entry.name, 'SKILL.md');
      let raw: string;
      try {
        if (!fs.statSync(skillFile).isFile()) continue;
        raw = fs.readFileSync(skillFile, 'utf8');
      } catch {
        continue;
      }

      const parsed = parseSkillFrontmatter(raw, entry.name);
      const key = parsed.name.toLowerCase();
      if (!key || byName.has(key)) continue;

      byName.set(key, {
        name: parsed.name,
        description: parsed.description,
        source: root.source,
        filePath: skillFile,
      });
    }
  }

  return Array.from(byName.values()).sort((a, b) => a.name.localeCompare(b.name));
}

export function readSkillContent(filePath: string, maxChars = MAX_SKILL_CONTENT_CHARS): string | null {
  try {
    const content = fs.readFileSync(filePath, 'utf8').trim();
    if (!content) return null;
    if (content.length <= maxChars) return content;
    return `${content.slice(0, maxChars)}\n\n[Truncated after ${maxChars} characters]`;
  } catch {
    return null;
  }
}

export function extractSkillInvocations(prompt: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const match of prompt.matchAll(SKILL_TOKEN_RE)) {
    const token = match[1]?.toLowerCase();
    if (!token || seen.has(token)) continue;
    seen.add(token);
    result.push(token);
    if (result.length >= MAX_SKILLS_PER_RUN) break;
  }
  return result;
}

function botMatchesToken(bot: Bot, tokenLower: string): boolean {
  if (bot.slug.toLowerCase() === tokenLower) return true;
  const trimmedName = bot.name.trim();
  if (trimmedName && !/\s/.test(trimmedName) && trimmedName.toLowerCase() === tokenLower) {
    return true;
  }
  return false;
}

export function extractBotMentions(prompt: string, bots: readonly Bot[]): Bot[] {
  const seen = new Set<string>();
  const result: Bot[] = [];
  for (const match of prompt.matchAll(BOT_MENTION_RE)) {
    const tokenLower = match[1]?.toLowerCase();
    if (!tokenLower) continue;
    const matched = bots.find((b) => botMatchesToken(b, tokenLower));
    if (!matched || seen.has(matched.id)) continue;
    seen.add(matched.id);
    result.push(matched);
  }
  return result;
}
