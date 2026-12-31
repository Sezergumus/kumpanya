import { useSyncExternalStore } from 'react';
import { DEFAULT_THEME_OPTIONS, THEME_IDS, type ThemeId, type ThemeOptions } from '@kumpanya/protocol';
import alps from '../assets/scenes/alps.webp?inline';
import grotesque from '../assets/scenes/grotesque.webp?inline';
import lagoon from '../assets/scenes/lagoon.webp?inline';
import meadow from '../assets/scenes/meadow.webp?inline';
import orbit from '../assets/scenes/orbit.webp?inline';
import rain from '../assets/scenes/rain.webp?inline';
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
    scene: { picture: alps, subject: { width: 0.64, height: 0.5, middle: 0.5 }, motion: 'mist' },
  },
  rain: {
    label: 'Rain',
    mode: 'dark',
    accent: '#e0a05a',
    bg: '#070d12',
    side: '#081016',
    scene: { picture: rain, subject: { width: 0.6, height: 0.4, middle: 0.4 }, motion: 'drops' },
  },
  orbit: {
    label: 'Orbit',
    mode: 'dark',
    accent: '#4fb3bf',
    bg: '#04090f',
    side: '#060c13',
    scene: { picture: orbit, subject: { width: 0.58, height: 0.46, middle: 0.5 }, motion: 'stars' },
  },
  grotesque: {
    label: 'Grotesque',
    mode: 'light',
    accent: '#8c2f3c',
    bg: '#fbf3e4',
    side: '#f5e8d2',
    scene: { picture: grotesque, subject: { width: 0.42, height: 0.46, middle: 0.38 }, motion: 'blink' },
  },
  lagoon: {
    label: 'Lagoon',
    mode: 'dark',
    accent: '#e8a64c',
    bg: '#0b0a24',
    side: '#0e0c2b',
    scene: { picture: lagoon, pixel: 4, subject: { width: 0.64, height: 0.52, middle: 0.41 }, motion: 'canal' },
  },
  meadow: {
    label: 'Meadow',
    mode: 'light',
    accent: '#bf4a2b',
    bg: '#f7fbf4',
    side: '#eaf4ea',
    scene: { picture: meadow, pixel: 4.2, subject: { width: 0.56, height: 0.4, middle: 0.46 }, motion: 'clouds' },
  },
  winter: {
    label: 'Winter',
    mode: 'dark',
    accent: '#c8414b',
    bg: '#0a1230',
    side: '#0c1538',
    scene: { picture: winter, pixel: 6.64, subject: { width: 0.76, height: 0.44, middle: 0.44 }, motion: 'snow' },
  },
  terminal: { label: 'Terminal', mode: 'dark', accent: '#3fd35f', bg: '#030603', side: '#040904' },
};

/** The order of the page with all themes. */
export const THEME_GROUPS: readonly { title: string; ids: readonly ThemeId[] }[] = [
  { title: 'Plain', ids: ['light', 'dark'] },
  { title: 'Photo', ids: ['alps', 'rain', 'orbit'] },
  { title: 'Drawn', ids: ['grotesque', 'lagoon', 'meadow', 'winter'] },
  { title: 'Text only', ids: ['terminal'] },
];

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
