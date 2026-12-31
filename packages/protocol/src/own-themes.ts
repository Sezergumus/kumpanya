import { z } from 'zod';
import type { ProviderId } from './providers.js';

/** Themes made by the user. They hold values and choices, and a style that `cleanStyle` checks. */

export type OwnThemeId = `own_${string}`;

const color = z.string().regex(/^#[0-9a-f]{6}$/i);
const percent = z.number().min(0).max(100);
/** 1920 pixels wide, as the app saves it. */
const MAX_PICTURE = 6_000_000;
const picture = z
  .string()
  .max(MAX_PICTURE)
  .regex(/^data:image\/(webp|png|jpeg);base64,[a-z0-9+/]+=*$/i)
  .nullable();

export const MAX_ZOOM = 300;
export const MAX_STYLE_LENGTH = 4000;

export const THEME_CORNERS = ['sharp', 'soft', 'round'] as const;
export const THEME_FONTS = ['plain', 'book', 'code'] as const;
export const THEME_EDGES = ['none', 'snow', 'key', 'kilim', 'lace', 'own'] as const;
export const THEME_FRAMES = ['thin', 'double', 'gold', 'fade', 'pixel', 'glow'] as const;
export const THEME_SURFACES = ['solid', 'glass', 'dots', 'weave'] as const;
export const THEME_BUBBLES = ['filled', 'outline', 'dashed', 'stripe', 'shadow'] as const;
export const THEME_FILLS = ['filled', 'outline'] as const;
export const THEME_MOTIONS = ['none', 'stars', 'snow', 'rain', 'mist'] as const;

export const OwnThemeSchema = z.object({
  id: z.custom<OwnThemeId>((value) => typeof value === 'string' && /^own_[a-z0-9-]{1,60}$/i.test(value)),
  name: z.string().trim().min(1).max(40),
  mode: z.enum(['light', 'dark']),
  colors: z.object({ background: color, sidebar: color, text: color, accent: color, message: color }),
  picture,
  /** The point of the picture that stays in sight, in percent. */
  focus: z.object({ x: percent, y: percent }),
  /** Percent of the size at which the picture just fills the window. */
  zoom: z.number().min(100).max(MAX_ZOOM).default(100),
  /** Percent of the picture that shows on the start screen and in a chat. */
  strength: percent,
  chatStrength: percent,
  corners: z.enum(THEME_CORNERS),
  font: z.enum(THEME_FONTS),
  edge: z.enum(THEME_EDGES),
  edgePicture: picture,
  frame: z.enum(THEME_FRAMES),
  surface: z.enum(THEME_SURFACES),
  bubble: z.enum(THEME_BUBBLES),
  buttons: z.enum(THEME_FILLS),
  code: z.enum(THEME_FILLS),
  motion: z.enum(THEME_MOTIONS),
  style: z.string().max(MAX_STYLE_LENGTH),
});

export type OwnTheme = z.infer<typeof OwnThemeSchema>;
export type ThemeMotion = OwnTheme['motion'];

export const DEFAULT_OWN_THEME: Omit<OwnTheme, 'id' | 'name' | 'mode' | 'colors'> = {
  picture: null,
  focus: { x: 50, y: 30 },
  zoom: 100,
  strength: 90,
  chatStrength: 30,
  corners: 'soft',
  font: 'plain',
  edge: 'none',
  edgePicture: null,
  frame: 'thin',
  surface: 'solid',
  bubble: 'filled',
  buttons: 'filled',
  code: 'filled',
  motion: 'none',
  style: '',
};

export function isOwnThemeId(id: string): id is OwnThemeId {
  return id.startsWith('own_');
}

export const THEME_FILE_ENDING = '.kumpanya-theme';
const FILE_FORMAT = 'kumpanya-theme';

export function writeThemeFile({ id: _id, ...theme }: OwnTheme): string {
  return JSON.stringify({ format: FILE_FORMAT, version: 1, ...theme });
}

/**
 * Reads a theme somebody else made. Only known values are taken. A choice that this version does not
 * know falls back to the plain one, so files of a newer version still open.
 */
export function readThemeFile(text: string, id: OwnThemeId): OwnTheme | null {
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof file !== 'object' || file === null || (file as { format?: unknown }).format !== FILE_FORMAT) return null;
  const values = file as Record<string, unknown>;
  const theme: Record<string, unknown> = { id };
  for (const key of ['name', 'mode', 'colors'] as const) theme[key] = values[key];
  if (typeof theme['name'] === 'string') theme['name'] = theme['name'].trim().slice(0, 40).trim() || 'Theme';
  for (const [key, fallback] of Object.entries(DEFAULT_OWN_THEME)) {
    const read = OwnThemeSchema.shape[key as keyof typeof DEFAULT_OWN_THEME].safeParse(values[key]);
    theme[key] = read.success ? read.data : fallback;
  }
  const read = OwnThemeSchema.safeParse(theme);
  return read.success ? read.data : null;
}

/** Pictures of the app that the theme maker can choose, with the id of their theme. */
export const THEME_PICTURES = {
  alps: 'photo, a snowy peak at dusk over fog, blue and pink',
  rain: 'photo, a wet street at night with warm blurred lights',
  orbit: 'photo, a dark planet with rings in teal light',
  horizon: 'photo, a glowing orange black hole in a red and blue nebula',
  dunes: 'photo, dark sand dunes under stars with one lit tent',
  aurora: 'photo, green and purple northern lights over a still lake',
  volcano: 'photo, a dark volcano at night with thin red lava streams',
  library: 'photo, an old wooden library with one warm lamp',
  street: 'photo, an old Japanese street after rain with paper lanterns and pink blossoms',
  hills: 'photo, bright green grass hills under a blue sky with small clouds',
  lantern: 'photo, one round red paper lantern on a branch in the mist at dusk, violet and grey',
  grotesque: 'drawing, Renaissance ornament with small monsters on cream paper',
  lagoon: 'pixel art, Venice at night, deep blue with gold lights',
  meadow: 'pixel art, a sunny village on a green hill with a windmill',
  winter: 'pixel art, cosy lit cabins in the snow at night',
  babel: 'old painting, the tower of Babel, brown and gold',
  wave: 'woodblock print, a great blue wave on cream',
  amphora: 'Greek pottery, black and orange figures',
  iznik: 'Turkish tiles, blue and red flowers on white',
  karagoz: 'Turkish shadow play, warm light on a screen',
  kilim: 'Turkish kilim, dark red with geometric figures',
  bosphorus: 'pixel art, the Bosphorus at a purple sunset',
} as const;
export type ThemePictureId = keyof typeof THEME_PICTURES;

/** What the theme maker may change. A picture is named, never sent. */
export type ThemeChanges = Partial<Omit<OwnTheme, 'id' | 'mode' | 'colors' | 'picture' | 'edgePicture' | 'focus' | 'zoom'>> & {
  colors?: Partial<OwnTheme['colors']>;
  picture?: ThemePictureId | null;
};

const { id: _id, mode: _mode, picture: _picture, edgePicture: _edgePicture, focus: _focus, zoom: _zoom, colors: _colors, ...CHANGEABLE } =
  OwnThemeSchema.shape;

export const ThemeQuestionSchema = z.object({
  /** Names the question, so that it can be stopped. */
  requestId: z.string().regex(/^[a-z0-9-]{1,60}$/i),
  theme: OwnThemeSchema.omit({ id: true, picture: true, edgePicture: true, focus: true, zoom: true }),
  picture: z.union([z.enum(['none', 'own']), z.string().refine((id) => id in THEME_PICTURES)]),
  /** What `cleanStyle` left out and what is hard to read. */
  problems: z.array(z.string().max(300)).max(20),
  talk: z
    .array(z.object({ by: z.enum(['user', 'you']), text: z.string().max(2000) }))
    .min(1)
    .max(12),
  model: z.string().max(200).nullable(),
});
export type ThemeQuestion = z.infer<typeof ThemeQuestionSchema> & { provider: ProviderId };

export interface ThemeAnswer {
  text: string;
  changes: ThemeChanges;
}

/** Reads the changes of a model. Values that do not fit are left out. */
export function readThemeChanges(values: unknown): ThemeChanges {
  if (typeof values !== 'object' || values === null) return {};
  const given = values as Record<string, unknown>;
  const changes: Record<string, unknown> = {};
  for (const [key, schema] of Object.entries(CHANGEABLE)) {
    const read = key in given ? schema.safeParse(given[key]) : undefined;
    if (read?.success && read.data !== 'own') changes[key] = read.data;
  }
  if (typeof given['colors'] === 'object' && given['colors'] !== null) {
    const colors: Record<string, string> = {};
    for (const [name, value] of Object.entries(given['colors'])) {
      if (name in OwnThemeSchema.shape.colors.shape && color.safeParse(value).success) colors[name] = value as string;
    }
    if (Object.keys(colors).length > 0) changes['colors'] = colors;
  }
  const named = given['picture'];
  if (named === null || (typeof named === 'string' && Object.hasOwn(THEME_PICTURES, named))) changes['picture'] = named;
  return changes as ThemeChanges;
}

/** The parts of the window a style can name. The names stay the same when the app changes inside. */
export const STYLE_PARTS = ['message-box', 'message', 'answer', 'sidebar', 'code', 'button'] as const;
export type StylePart = (typeof STYLE_PARTS)[number];

export interface StyleRule {
  part: StylePart;
  state: '' | 'hover' | 'focus';
  declarations: { property: string; value: string }[];
}

export interface LeftOutLine {
  line: number;
  text: string;
  reason: string;
}

/** Allowed properties, with the largest size in pixels where one matters. */
const PROPERTIES = new Map<string, number>([
  ...['color', 'background', 'background-color', 'background-image', 'border-color', 'border-style'].map(
    (name) => [name, 400] as const,
  ),
  ...['font-weight', 'font-style', 'line-height', 'text-transform', 'text-decoration'].map((name) => [name, 0] as const),
  ...['border', 'border-width', 'border-top', 'border-right', 'border-bottom', 'border-left'].map((name) => [name, 12] as const),
  ...['padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left'].map((name) => [name, 32] as const),
  ['background-size', 400],
  ['border-radius', 40],
  ['box-shadow', 80],
  ['text-shadow', 24],
  ['font-size', 20],
  ['letter-spacing', 4],
]);

const FUNCTIONS = new Set([
  'rgb', 'rgba', 'hsl', 'hsla', 'color-mix', 'linear-gradient', 'radial-gradient', 'conic-gradient',
  'repeating-linear-gradient', 'repeating-radial-gradient',
]);

const HIDES = /position|display|visibility|opacity|transform|translate|scale|margin|width|height|inset|^top|^left|^right|^bottom|z-index|content|clip|mask|pointer|overflow|animation/;

/** What only a browser knows about a value. */
export interface StyleJudge {
  isValid: (property: string, value: string) => boolean;
  /** Text in this color could not be seen. */
  isFaint: (color: string) => boolean;
}

function judge(property: string, value: string, { isValid, isFaint }: StyleJudge): string | null {
  const limit = PROPERTIES.get(property);
  if (limit === undefined) return HIDES.test(property) ? 'could hide or move something' : 'is not allowed';
  if (/url|image-set|import|\/\/|[@\\]/i.test(value)) return 'loads a file';
  if (value.length > 400 || value.includes('!')) return 'is not allowed';
  for (const [, name] of value.matchAll(/([a-z-]+)\s*\(/gi)) {
    if (!FUNCTIONS.has(name!.toLowerCase())) return 'is not allowed';
  }
  // Colors such as #12ab34 look like numbers with a unit.
  const sizes = value.replace(/#[0-9a-f]{3,8}\b/gi, ' ');
  for (const [, size, unit] of sizes.matchAll(/(-?[\d.]+(?:e[+-]?\d+)?)([a-z]+)/gi)) {
    if (/^(deg|turn|rad)$/i.test(unit!)) continue;
    if (unit!.toLowerCase() !== 'px') return 'has to use px';
    if (Math.abs(Number(size)) > limit) return 'is too large';
  }
  if (property === 'font-size' && !(/^[\d.]+px$/.test(value) && parseFloat(value) >= 11)) return 'is too small';
  if (property === 'line-height' && !(Number(value) >= 1.2 && Number(value) <= 2)) return 'is too small or too large';
  if (property.startsWith('padding') && /[-%]/.test(value)) return 'is not allowed';
  if (!isValid(property, value)) return 'is not valid CSS';
  if (property === 'color' && isFaint(value)) return 'makes text disappear';
  return null;
}

/** Reads a style and keeps what can only change how a part looks. */
export function cleanStyle(style: string, styleJudge: StyleJudge): { rules: StyleRule[]; leftOut: LeftOutLine[] } {
  const rules: StyleRule[] = [];
  const leftOut: LeftOutLine[] = [];
  // Comments become spaces, so that the line numbers stay right.
  const text = style.slice(0, MAX_STYLE_LENGTH).replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ' '));
  const leave = (at: number, part: string, reason: string) => {
    const start = at + part.length - part.trimStart().length;
    leftOut.push({ line: text.slice(0, start).split('\n').length, text: part.trim().slice(0, 80), reason });
  };

  let end = 0;
  for (const block of text.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
    const [whole, head, body] = block as unknown as [string, string, string];
    const between = text.slice(end, block.index);
    if (between.trim()) leave(end, between, 'could not be read');
    end = block.index + whole.length;

    const name = head.trim().match(/^([a-z-]+)(?::(hover|focus))?$/);
    const part = STYLE_PARTS.find((known) => known === name?.[1]);
    if (!part) {
      leave(block.index, head, 'is not a part of the window');
      continue;
    }
    const declarations: StyleRule['declarations'] = [];
    let at = block.index + head.length + 1;
    for (const line of body.split(';')) {
      const start = at;
      at += line.length + 1;
      if (!line.trim()) continue;
      const colon = line.indexOf(':');
      const property = line.slice(0, Math.max(0, colon)).trim().toLowerCase();
      const value = line.slice(colon + 1).trim();
      const reason = colon < 0 ? 'could not be read' : judge(property, value, styleJudge);
      if (reason) leave(start, line, reason);
      else declarations.push({ property, value });
    }
    if (declarations.length > 0) rules.push({ part, state: (name?.[2] ?? '') as StyleRule['state'], declarations });
  }
  if (text.slice(end).trim()) leave(end, text.slice(end), 'could not be read');
  return { rules, leftOut };
}
