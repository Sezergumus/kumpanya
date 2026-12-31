import { useSyncExternalStore } from 'react';
import { DEFAULT_THEME_OPTIONS, THEME_IDS, type ThemeId, type ThemeOptions } from '@kumpanya/protocol';
import alps from '../assets/scenes/alps.webp?inline';
import amphora from '../assets/scenes/amphora.webp?inline';
import babel from '../assets/scenes/babel.webp?inline';
import bosphorus from '../assets/scenes/bosphorus.webp?inline';
import grotesque from '../assets/scenes/grotesque.webp?inline';
import horizon from '../assets/scenes/horizon.webp?inline';
import iznik from '../assets/scenes/iznik.webp?inline';
import karagoz from '../assets/scenes/karagoz.webp?inline';
import kilim from '../assets/scenes/kilim.webp?inline';
import lagoon from '../assets/scenes/lagoon.webp?inline';
import meadow from '../assets/scenes/meadow.webp?inline';
import orbit from '../assets/scenes/orbit.webp?inline';
import rain from '../assets/scenes/rain.webp?inline';
import wave from '../assets/scenes/wave.webp?inline';
import winter from '../assets/scenes/winter.webp?inline';
import type { SceneInfo } from './scene';

export interface ThemeInfo {
  label: string;
  mode: 'light' | 'dark';
  accent: string;
  /** Same values as --bg and --sd in tokens.css. */
  bg: string;
  side: string;
  /** The pictures are inline, because a canvas may not read back pictures loaded from a file. */
  scene?: SceneInfo;
  /** The letters on the preview card of a theme without a picture. */
  font?: string;
}

export const THEMES: Record<ThemeId, ThemeInfo> = {
  light: { label: 'Light', mode: 'light', accent: '#2a62e4', bg: '#ffffff', side: '#f3f3f4' },
  dark: { label: 'Dark', mode: 'dark', accent: '#2a62e4', bg: '#141517', side: '#0e0f10' },
  alps: {
    label: 'Alps',
    mode: 'dark',
    accent: '#d39084',
    bg: '#0f1219',
    side: '#11141d',
    scene: { picture: alps, subjectMiddle: 0.31 },
  },
  rain: {
    label: 'Rain',
    mode: 'dark',
    accent: '#e0a05a',
    bg: '#070d12',
    side: '#081016',
    scene: { picture: rain, subjectMiddle: 0.4, motion: 'drops' },
  },
  orbit: {
    label: 'Orbit',
    mode: 'dark',
    accent: '#4fb3bf',
    bg: '#04090f',
    side: '#060c13',
    scene: { picture: orbit, subjectMiddle: 0.5, motion: 'stars' },
  },
  horizon: {
    label: 'Event Horizon',
    mode: 'dark',
    accent: '#f08a4b',
    bg: '#0b0914',
    side: '#0e0b19',
    scene: { picture: horizon, subjectMiddle: 0.31, motion: 'disk' },
  },
  grotesque: {
    label: 'Grotesque',
    mode: 'light',
    accent: '#8c2f3c',
    bg: '#fbf3e4',
    side: '#f5e8d2',
    scene: { picture: grotesque, subjectMiddle: 0.38 },
  },
  lagoon: {
    label: 'Lagoon',
    mode: 'dark',
    accent: '#e8a64c',
    bg: '#0b0a24',
    side: '#0e0c2b',
    scene: { picture: lagoon, pixel: 4.15, subjectMiddle: 0.34, motion: 'canal' },
  },
  meadow: {
    label: 'Meadow',
    mode: 'light',
    accent: '#bf4a2b',
    bg: '#f7fbf4',
    side: '#eaf4ea',
    scene: { picture: meadow, pixel: 4.2, subjectMiddle: 0.46, motion: 'clouds' },
  },
  winter: {
    label: 'Winter',
    mode: 'dark',
    accent: '#c8414b',
    bg: '#0a1230',
    side: '#0c1538',
    scene: { picture: winter, pixel: 4, subjectMiddle: 0.36, motion: 'snow' },
  },
  babel: {
    label: 'Babel',
    mode: 'dark',
    accent: '#cf7a4e',
    bg: '#14110c',
    side: '#18140e',
    scene: { picture: babel, subjectMiddle: 0.3 },
  },
  wave: {
    label: 'Wave',
    mode: 'light',
    accent: '#1f4a78',
    bg: '#f7f0df',
    side: '#eee4cd',
    scene: { picture: wave, subjectMiddle: 0.4 },
  },
  amphora: {
    label: 'Amphora',
    mode: 'dark',
    accent: '#e8732c',
    bg: '#1a0e09',
    side: '#1e110b',
    scene: { picture: amphora, subjectMiddle: 0.25 },
  },
  iznik: {
    label: 'Iznik',
    mode: 'light',
    accent: '#1f4fa3',
    bg: '#fafcfd',
    side: '#edf3f7',
    scene: { picture: iznik, subjectMiddle: 0.33 },
  },
  karagoz: {
    label: 'Karagöz',
    mode: 'dark',
    accent: '#e0a040',
    bg: '#120a04',
    side: '#160d05',
    scene: { picture: karagoz, subjectMiddle: 0.34, motion: 'shadowPlay' },
  },
  kilim: {
    label: 'Kilim',
    mode: 'dark',
    accent: '#e0a63a',
    bg: '#2a0a0c',
    side: '#310c0e',
    scene: { picture: kilim, subjectMiddle: 0.3 },
  },
  bosphorus: {
    label: 'Bosphorus',
    mode: 'dark',
    accent: '#ff8f66',
    bg: '#1d1038',
    side: '#221342',
    scene: { picture: bosphorus, pixel: 4, subjectMiddle: 0.34, motion: 'strait' },
  },
  terminal: {
    label: 'Terminal',
    mode: 'dark',
    accent: '#3fd35f',
    bg: '#030603',
    side: '#040904',
    font: 'var(--font-mono)',
  },
  amber: {
    label: 'Amber',
    mode: 'dark',
    accent: '#ffae2b',
    bg: '#0a0601',
    side: '#0d0802',
    font: 'var(--font-mono)',
  },
  blueprint: {
    label: 'Blueprint',
    mode: 'dark',
    accent: '#8fc7ff',
    bg: '#0d2c54',
    side: '#0a2547',
    font: 'var(--font-mono)',
  },
  manuscript: {
    label: 'Manuscript',
    mode: 'light',
    accent: '#8e2a2a',
    bg: '#f7efdc',
    side: '#efe4c9',
    font: "'Palatino Linotype', Palatino, Georgia, serif",
  },
  newsprint: {
    label: 'Newsprint',
    mode: 'light',
    accent: '#1c1c1a',
    bg: '#eeede8',
    side: '#e4e3dc',
    font: "Georgia, 'Times New Roman', serif",
  },
  ink: {
    label: 'Ink',
    mode: 'dark',
    accent: '#ffffff',
    bg: '#000000',
    side: '#000000',
    font: 'var(--font-sans)',
  },
};

/** The order of the page with all themes. */
export const THEME_GROUPS: readonly { title: string; ids: readonly ThemeId[] }[] = [
  { title: 'Plain', ids: ['light', 'dark'] },
  { title: 'Photo', ids: ['alps', 'rain', 'orbit', 'horizon'] },
  { title: 'Art', ids: ['babel', 'wave', 'amphora', 'iznik', 'karagoz', 'kilim', 'grotesque'] },
  { title: 'Pixel', ids: ['bosphorus', 'lagoon', 'meadow', 'winter'] },
  { title: 'Text only', ids: ['terminal', 'amber', 'blueprint', 'manuscript', 'newsprint', 'ink'] },
];

/** The theme before or after this one, in the order of that page. */
export function stepTheme(theme: ThemeId, step: 1 | -1): ThemeId {
  const ids = THEME_GROUPS.flatMap((group) => group.ids);
  return ids[(ids.indexOf(theme) + step + ids.length) % ids.length]!;
}

export interface Look extends ThemeOptions {
  theme: ThemeId;
}

const LOOK_KEY = 'kumpanya.look';
const PICTURE_KEY = 'kumpanya.picture';
const MAX_PICTURE_WIDTH = 1920;

/** The look of the last session, so the window does not flash while settings load. */
export function readLastLook(): Look {
  const fallback: Look = { theme: 'light', ...DEFAULT_THEME_OPTIONS };
  try {
    const saved = JSON.parse(window.localStorage.getItem(LOOK_KEY) ?? '{}') as Partial<Look>;
    return { ...fallback, ...saved, theme: THEME_IDS.find((id) => id === saved.theme) ?? 'light' };
  } catch {
    return fallback;
  }
}

export function saveLastLook(look: Look): void {
  try {
    window.localStorage.setItem(LOOK_KEY, JSON.stringify(look));
  } catch {
    // Only the first moment of the next start depends on this.
  }
}

/** The user's own picture stays on this computer, next to the other window choices. */
export function readOwnPicture(): string | null {
  return window.localStorage.getItem(PICTURE_KEY);
}

export function saveOwnPicture(picture: string): void {
  try {
    window.localStorage.setItem(PICTURE_KEY, picture);
  } catch {
    throw new Error('This picture is too large to keep. Try a smaller one.');
  }
}

/** Shrinks a chosen file to what a window needs. */
export async function readPictureFile(file: File): Promise<string> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('This file is not a picture that can be shown.');
  }
  const scale = Math.min(1, MAX_PICTURE_WIDTH / bitmap.width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL('image/webp', 0.85);
}

type Rgb = [number, number, number];

const toRgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const toHex = (rgb: Rgb) => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

function luminance(hex: string): number {
  const [r, g, b] = toRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** The accent, moved toward black or white until it can be read as text on the background. */
function readableAccent(accent: string, bg: string, mode: ThemeInfo['mode']): string {
  const end = mode === 'dark' ? 255 : 0;
  let color = accent;
  for (let step = 0; step < 20 && contrast(color, bg) < 5; step += 1) {
    color = toHex(toRgb(color).map((v) => v + (end - v) * 0.08) as Rgb);
  }
  return color;
}

interface Shown {
  look: Look;
  /** The picture behind the window, or null for a plain one. */
  picture: string | null;
  /** Set when that picture is the theme's own. */
  scene: SceneInfo | null;
}

let shown: Shown = { look: readLastLook(), picture: null, scene: null };
const listeners = new Set<() => void>();

/** Puts a look on the window. The settings dialog also uses it to show choices before saving. */
export function applyLook(look: Look, ownPicture: string | null): void {
  const info = THEMES[look.theme];
  const scene = look.picture === 'theme' ? (info.scene ?? null) : null;
  const picture = look.picture === 'own' ? ownPicture : (scene?.picture ?? null);

  const root = document.documentElement;
  root.dataset.theme = info.mode;
  root.dataset.look = look.theme;
  root.toggleAttribute('data-picture', picture !== null);
  root.toggleAttribute('data-scene', scene !== null);
  root.toggleAttribute('data-still', !look.motion);
  root.style.setProperty('--picture-strength', String(look.strength / 100));
  root.style.setProperty('--picture-chat-strength', String(look.chatStrength / 100));
  root.style.setProperty('--side-tint', `${look.sidebarTint}%`);

  void window.kumpanyaHost?.setTransparency(look.transparency);

  const accentVars = ['--ac', '--ac-fg', '--ac-on'];
  if (!look.accent && (look.theme === 'light' || look.theme === 'dark')) {
    // The plain themes have hand-picked accent shades in tokens.css.
    for (const name of accentVars) root.style.removeProperty(name);
  } else {
    const accent = look.accent ?? info.accent;
    const text = readableAccent(accent, info.bg, info.mode);
    const onAccent = contrast(accent, '#ffffff') >= 3.4 ? '#ffffff' : '#15171a';
    [accent, text, onAccent].forEach((value, i) => root.style.setProperty(accentVars[i]!, value));
  }

  shown = { look, picture, scene };
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useShownLook(): Shown {
  return useSyncExternalStore(subscribe, () => shown);
}
