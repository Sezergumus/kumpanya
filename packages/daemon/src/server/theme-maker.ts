import {
  readThemeChanges,
  STYLE_PARTS,
  THEME_BUBBLES,
  THEME_CORNERS,
  THEME_EDGES,
  THEME_FILLS,
  THEME_FONTS,
  THEME_FRAMES,
  THEME_MOTIONS,
  THEME_PICTURES,
  THEME_SURFACES,
  type ThemeAnswer,
  type ThemeQuestion,
} from '@kumpanya/protocol';

/** The bot of the Themes page. It sees the settings of a theme and answers with changes to them. */

const MAX_ANSWER_CHARS = 1200;

const list = (values: readonly string[]) => values.map((value) => `"${value}"`).join(', ');

export function buildThemePrompt({ theme, picture, problems, talk }: Omit<ThemeQuestion, 'provider' | 'model' | 'requestId'>): string {
  const pictures = Object.entries(THEME_PICTURES).map(([id, text]) => `"${id}": ${text}`);
  const pictureNote = {
    none: 'The theme has no picture.',
    own: 'The theme has a picture the user chose. You cannot see it. Keep it unless the user wants another one.',
  };
  return [
    'You are the theme maker of a desktop app in which people chat with coding agents. You design the look of its window together with the user.',
    'The window has a sidebar on the left, and a conversation with a message box at the bottom. You only change the settings below. Do not use tools and do not read or write files.',
    '',
    'Settings:',
    '- "name": a short name, only when the theme is new or the user asks.',
    '- "colors": "background", "sidebar", "text", "accent" (main button, links, frames), "message" (behind the messages of the user). Each is "#rrggbb".',
    `- "picture": a picture behind the window, or null for none. You cannot make or load pictures, only these exist: ${pictures.join('; ')}.`,
    '- "strength" and "chatStrength": how much of the picture shows on the start screen and in a chat, 0 to 100. Text lies on it in a chat, so stay below 40 there.',
    `- "corners": ${list(THEME_CORNERS)}. "font": ${list(THEME_FONTS)}.`,
    `- "edge", a strip on top of the message box: ${list(THEME_EDGES.filter((edge) => edge !== 'own'))}.`,
    `- "frame" of the message box: ${list(THEME_FRAMES)}. "surface" of it: ${list(THEME_SURFACES)}.`,
    `- "bubble", the messages of the user: ${list(THEME_BUBBLES)}. "buttons" and "code": ${list(THEME_FILLS)}.`,
    `- "motion": ${list(THEME_MOTIONS)}.`,
    `- "style": CSS for what the settings above cannot do, at most 4000 characters. It replaces the whole old style. The only selectors are ${STYLE_PARTS.join(', ')}, each also with :hover or :focus. Allowed: color, background (also gradients), border, border-radius, box-shadow, text-shadow, padding, font-size, font-weight, font-style, letter-spacing, line-height, text-transform, text-decoration. Sizes only in px. No url(), var(), calc(), !important, @rules, comments or other properties.`,
    '',
    'Taste:',
    '- Choose colors that belong together, and one idea carried by a few details. Not every part needs decoration.',
    '- Text must be easy to read on the background, the sidebar and the messages. When a style changes a background, give that part a fitting color for the text too.',
    '- Glows and shadows stay subtle. People look at this window all day.',
    '- Change only what the wish needs, and keep what the user already liked.',
    '',
    `The theme now: ${JSON.stringify(theme)}`,
    THEME_PICTURES[picture as keyof typeof THEME_PICTURES] ? `The theme uses the picture "${picture}".` : pictureNote[picture as 'none' | 'own'],
    ...(problems.length > 0 ? ['Problems the app found in the style now:', ...problems.map((problem) => `- ${problem}`)] : []),
    '',
    'The conversation so far, the last message is the one to answer:',
    ...talk.map(({ by, text }) => `<${by}>\n${text}\n</${by}>`),
    '',
    'Answer in the language of the last message, in one or two short sentences without technical words. When the user only asks something, leave "changes" empty.',
    'Reply with JSON only: {"text":"","changes":{}}',
  ].join('\n');
}

/** Returns undefined when the reply cannot be read. */
export function parseThemeReply(reply: string): ThemeAnswer | undefined {
  let data: unknown;
  try {
    data = JSON.parse(reply.slice(reply.indexOf('{'), reply.lastIndexOf('}') + 1));
  } catch {
    return undefined;
  }
  if (typeof data !== 'object' || data === null) return undefined;
  const { text, changes } = data as Record<string, unknown>;
  const answer = typeof text === 'string' ? text.trim().slice(0, MAX_ANSWER_CHARS) : '';
  const read = readThemeChanges(changes);
  return answer || Object.keys(read).length > 0 ? { text: answer, changes: read } : undefined;
}
