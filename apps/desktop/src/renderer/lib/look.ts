import { useSyncExternalStore } from 'react';
import { DEFAULT_THEME_OPTIONS, THEME_IDS, type ThemeId, type ThemeOptions } from '@kumpanya/protocol';
import alpsPainted from '../assets/scenes/alps-painted.webp?inline';
import alpsPhoto from '../assets/scenes/alps-photo.webp?inline';
import blossom from '../assets/scenes/blossom.webp?inline';
import circuit from '../assets/scenes/circuit.webp?inline';
import dunes from '../assets/scenes/dunes.webp?inline';
import harbour from '../assets/scenes/harbour.webp?inline';
import hills from '../assets/scenes/hills.webp?inline';
import newyear from '../assets/scenes/newyear.webp?inline';
import orbit from '../assets/scenes/orbit.webp?inline';
import peaks from '../assets/scenes/peaks.webp?inline';
import pines from '../assets/scenes/pines.webp?inline';
import spooky from '../assets/scenes/spooky.webp?inline';

export interface ThemeInfo {
  label: string;
  mode: 'light' | 'dark';
  accent: string;
  /** Same values as --bg and --sd in tokens.css. */
  bg: string;
  side: string;
  /** Inline, because a canvas may not read back pictures loaded from a file. */
  scene?: string;
}

export const THEMES: Record<ThemeId, ThemeInfo> = {
  light: { label: 'Light', mode: 'light', accent: '#2a62e4', bg: '#ffffff', side: '#f3f3f4' },
  dark: { label: 'Dark', mode: 'dark', accent: '#2a62e4', bg: '#141517', side: '#0e0f10' },
  peaks: { label: 'Peaks', mode: 'dark', accent: '#d39084', bg: '#0f1219', side: '#11141d', scene: peaks },
  'alps-painted': { label: 'Alps, painted', mode: 'dark', accent: '#d39084', bg: '#0f1219', side: '#11141d', scene: alpsPainted },
  'alps-photo': { label: 'Alps, photo', mode: 'dark', accent: '#d39084', bg: '#0f1219', side: '#11141d', scene: alpsPhoto },
  harbour: { label: 'Harbour', mode: 'dark', accent: '#e08a4f', bg: '#0f0d17', side: '#120f1b', scene: harbour },
  pines: { label: 'Pines', mode: 'dark', accent: '#6fa26c', bg: '#080d0b', side: '#0a100d', scene: pines },
  hills: { label: 'Hills', mode: 'light', accent: '#2f7d5b', bg: '#fbf8f1', side: '#f4efe4', scene: hills },
  dunes: { label: 'Dunes', mode: 'light', accent: '#b4632a', bg: '#fdf8ee', side: '#f7eedd', scene: dunes },
  blossom: { label: 'Blossom', mode: 'light', accent: '#b8456e', bg: '#fff9f9', side: '#fbeff1', scene: blossom },
  newyear: { label: 'New Year', mode: 'dark', accent: '#e0a84a', bg: '#0d1328', side: '#101731', scene: newyear },
  spooky: { label: 'Spooky', mode: 'dark', accent: '#e8833a', bg: '#130c1b', side: '#170f20', scene: spooky },
  circuit: { label: 'Circuit', mode: 'dark', accent: '#2fb6cf', bg: '#07111b', side: '#091520', scene: circuit },
  orbit: { label: 'Orbit', mode: 'dark', accent: '#a183f0', bg: '#0b0b1c', side: '#0e0e22', scene: orbit },
};

/** The order of the page with all themes. */
export const THEME_GROUPS: readonly { title: string; ids: readonly ThemeId[] }[] = [
  { title: 'Plain', ids: ['light', 'dark'] },
  { title: 'Places', ids: ['alps-painted', 'alps-photo', 'peaks', 'harbour', 'pines', 'hills', 'dunes', 'blossom'] },
  { title: 'Seasons', ids: ['newyear', 'spooky'] },
  { title: 'Technology', ids: ['circuit', 'orbit'] },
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
}

let shown: Shown = { look: readLastLook(), picture: null };
const listeners = new Set<() => void>();

/** Puts a look on the window. The settings dialog also uses it to show choices before saving. */
export function applyLook(look: Look, ownPicture: string | null): void {
  const info = THEMES[look.theme];
  const picture =
    look.picture === 'none'
      ? null
      : look.picture === 'own'
        ? ownPicture
        : (info.scene ?? null);

  const root = document.documentElement;
  root.dataset.theme = info.mode;
  root.dataset.look = look.theme;
  root.toggleAttribute('data-picture', picture !== null);
  root.style.setProperty('--picture-strength', String(look.strength / 100));
  root.style.setProperty('--picture-chat-strength', String(look.chatStrength / 100));
  root.style.setProperty('--side-tint', `${look.sidebarTint}%`);

  void window.kumpanyaHost?.setTransparency(look.transparency);

  const accentVars = ['--ac', '--ac-fg', '--ac-on'];
  if (!look.accent && !info.scene) {
    // The plain themes have hand-picked accent shades in tokens.css.
    for (const name of accentVars) root.style.removeProperty(name);
  } else {
    const accent = look.accent ?? info.accent;
    const text = readableAccent(accent, info.bg, info.mode);
    const onAccent = contrast(accent, '#ffffff') >= 3.4 ? '#ffffff' : '#15171a';
    [accent, text, onAccent].forEach((value, i) => root.style.setProperty(accentVars[i]!, value));
  }

  shown = { look, picture };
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
