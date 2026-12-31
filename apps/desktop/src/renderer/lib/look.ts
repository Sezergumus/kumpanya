import { useSyncExternalStore } from 'react';
import {
  DEFAULT_THEME_OPTIONS,
  isOwnThemeId,
  THEME_IDS,
  type OwnTheme,
  type OwnThemeId,
  type ThemeId,
  type ThemeMode,
  type ThemeMotion,
  type ThemeOptions,
} from '@kumpanya/protocol';
import alps from '../assets/scenes/alps.webp?inline';
import amphora from '../assets/scenes/amphora.webp?inline';
import aurora from '../assets/scenes/aurora.webp?inline';
import babel from '../assets/scenes/babel.webp?inline';
import bosphorus from '../assets/scenes/bosphorus.webp?inline';
import dunesDay from '../assets/scenes/dunes-day.webp?inline';
import dunesNight from '../assets/scenes/dunes-night.webp?inline';
import grotesque from '../assets/scenes/grotesque.webp?inline';
import hills from '../assets/scenes/hills.webp?inline';
import horizon from '../assets/scenes/horizon.webp?inline';
import iznik from '../assets/scenes/iznik.webp?inline';
import karagoz from '../assets/scenes/karagoz.webp?inline';
import kilim from '../assets/scenes/kilim.webp?inline';
import lagoon from '../assets/scenes/lagoon.webp?inline';
import lantern from '../assets/scenes/lantern.webp?inline';
import library from '../assets/scenes/library.webp?inline';
import meadow from '../assets/scenes/meadow.webp?inline';
import orbit from '../assets/scenes/orbit.webp?inline';
import rain from '../assets/scenes/rain.webp?inline';
import street from '../assets/scenes/street.webp?inline';
import volcano from '../assets/scenes/volcano.webp?inline';
import wave from '../assets/scenes/wave.webp?inline';
import winter from '../assets/scenes/winter.webp?inline';
import { contrast, isDark, readable } from './color';
import { dressRoot, findOwnTheme, getOwnThemes, keepForNextStart } from './ownThemes';
import type { SceneInfo } from './scene';
import { setWindowStyle } from './themeStyle';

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
  /** The light version of a dark theme that has both. Its colors are in tokens.css under `[data-theme='light']`. */
  light?: ThemeInfo;
  /** Set for a theme of the user. */
  own?: OwnTheme;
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
    bg: '#0a0708',
    side: '#100b0d',
    scene: { picture: horizon, subjectMiddle: 0.31, motion: 'disk' },
  },
  dunes: {
    label: 'Dunes',
    mode: 'dark',
    accent: '#e0a35c',
    bg: '#0a0d14',
    side: '#0d111a',
    scene: { picture: dunesNight, subjectMiddle: 0.36, motion: 'desertNight' },
    light: {
      label: 'Dunes',
      mode: 'light',
      accent: '#a8571f',
      bg: '#fdf7ec',
      side: '#f7ead4',
      scene: { picture: dunesDay, subjectMiddle: 0.36, motion: 'sand' },
    },
  },
  aurora: {
    label: 'Aurora',
    mode: 'dark',
    accent: '#4fd08a',
    bg: '#07101a',
    side: '#09141f',
    scene: { picture: aurora, subjectMiddle: 0.36, motion: 'aurora' },
  },
  volcano: {
    label: 'Volcano',
    mode: 'dark',
    accent: '#f0623a',
    bg: '#0b0c11',
    side: '#0f1016',
    scene: { picture: volcano, subjectMiddle: 0.34, motion: 'embers' },
  },
  library: {
    label: 'Library',
    mode: 'dark',
    accent: '#d99a4e',
    bg: '#120b06',
    side: '#170e08',
    scene: { picture: library, subjectMiddle: 0.36, motion: 'dust' },
  },
  street: {
    label: 'Old Street',
    mode: 'dark',
    accent: '#e58ba4',
    bg: '#100c12',
    side: '#151017',
    scene: { picture: street, subjectMiddle: 0.34, motion: 'petals' },
  },
  hills: {
    label: 'Green Hills',
    mode: 'light',
    accent: '#2b7a1f',
    bg: '#f8fcf6',
    side: '#e9f2f8',
    scene: { picture: hills, subjectMiddle: 0.4, motion: 'cloudShadows' },
  },
  lantern: {
    label: 'Lantern',
    mode: 'dark',
    accent: '#ee5f45',
    bg: '#13131b',
    side: '#171721',
    scene: { picture: lantern, subjectMiddle: 0.31, motion: 'lantern' },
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
  { title: 'Photo', ids: ['alps', 'rain', 'orbit', 'horizon', 'dunes', 'aurora', 'volcano', 'library', 'street', 'hills', 'lantern'] },
  { title: 'Art', ids: ['babel', 'wave', 'amphora', 'iznik', 'karagoz', 'kilim', 'grotesque'] },
  { title: 'Pixel', ids: ['bosphorus', 'lagoon', 'meadow', 'winter'] },
  { title: 'Text only', ids: ['terminal', 'amber', 'blueprint', 'manuscript', 'newsprint', 'ink'] },
];

export type AnyThemeId = ThemeId | OwnThemeId;

export const THEME_FONTS: Record<OwnTheme['font'], string> = {
  plain: 'var(--font-sans)',
  book: "'Palatino Linotype', Palatino, Georgia, serif",
  code: 'var(--font-mono)',
};

const described = new WeakMap<OwnTheme, ThemeInfo>();

export function describeOwnTheme(theme: OwnTheme): ThemeInfo {
  let info = described.get(theme);
  if (!info) {
    const { background, sidebar, accent } = theme.colors;
    info = {
      label: theme.name,
      mode: isDark(background) ? 'dark' : 'light',
      accent,
      bg: background,
      side: sidebar,
      scene: theme.picture ? { picture: theme.picture, subjectMiddle: 0.34, focus: theme.focus, zoom: theme.zoom } : undefined,
      font: theme.picture ? undefined : THEME_FONTS[theme.font],
      own: theme,
    };
    described.set(theme, info);
  }
  return info;
}

const systemDark = window.matchMedia('(prefers-color-scheme: dark)');

/**
 * Also answers for a theme of the user. One that is not loaded yet looks like the plain one. A theme
 * with a light and a dark version answers with the chosen one.
 */
export function getThemeInfo(id: AnyThemeId, mode: ThemeMode = saved.look.mode): ThemeInfo {
  if (!isOwnThemeId(id)) {
    const info = THEMES[id];
    const light = mode === 'system' ? !systemDark.matches : mode === 'light';
    return light && info.light ? info.light : info;
  }
  const own = findOwnTheme(id);
  return own ? describeOwnTheme(own) : THEMES.light;
}

/** Whether the theme has a light and a dark version. */
export const hasBothModes = (id: AnyThemeId) => !isOwnThemeId(id) && THEMES[id].light !== undefined;

/** The theme before or after this one, in the order of that page. */
export function stepTheme(theme: AnyThemeId, step: 1 | -1): AnyThemeId {
  const ids: AnyThemeId[] = [...getOwnThemes().map(({ id }) => id), ...THEME_GROUPS.flatMap((group) => group.ids)];
  return ids[(ids.indexOf(theme) + step + ids.length) % ids.length]!;
}

export interface Look extends ThemeOptions {
  theme: AnyThemeId;
}

const LOOK_KEY = 'kumpanya.look';
const PICTURE_KEY = 'kumpanya.picture';
const MAX_PICTURE_WIDTH = 1920;

/** The look of the last session, so the window does not flash while settings load. */
export function readLastLook(): Look {
  const fallback: Look = { theme: 'light', ...DEFAULT_THEME_OPTIONS };
  try {
    const saved = JSON.parse(window.localStorage.getItem(LOOK_KEY) ?? '{}') as Partial<Look>;
    return { ...fallback, ...saved, theme: findOwnTheme(saved.theme ?? '')?.id ?? THEME_IDS.find((id) => id === saved.theme) ?? 'light' };
  } catch {
    return fallback;
  }
}

export function saveLastLook(look: Look): void {
  keepForNextStart(findOwnTheme(look.theme));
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

interface Shown {
  look: Look;
  /** The picture behind the window, or null for a plain one. */
  picture: string | null;
  /** Set when that picture is the theme's own. */
  scene: SceneInfo | null;
  weather: ThemeMotion;
  dark: boolean;
}

const PLAIN: Look = { theme: 'light', ...DEFAULT_THEME_OPTIONS };
let shown: Shown = { look: PLAIN, picture: null, scene: null, weather: 'none', dark: false };
const listeners = new Set<() => void>();

let saved: { look: Look; ownPicture: string | null } = { look: PLAIN, ownPicture: null };
let preview: OwnTheme | null = null;
let windowMode: ThemeInfo['mode'] | null = null;

/** Puts a look on the window. The settings dialog also uses it to show choices before saving. */
export function applyLook(look: Look, ownPicture: string | null): void {
  saved = { look, ownPicture };
  draw();
}

/** Shows a theme that is not saved, on top of whatever else is chosen. Null brings the look back. */
export function previewTheme(theme: OwnTheme | null): void {
  preview = theme;
  draw();
}

export const isPreviewing = () => preview !== null;

/** How solid the sidebar is. Its words are only readable on its own color, so a dark one stays dark in a light window. */
function getSideTint(look: Look, own: OwnTheme | undefined, picture: string | null): number {
  if (!own) return look.sidebarTint;
  if (!picture) return 100;
  const differs = isDark(own.colors.sidebar) !== isDark(own.colors.background);
  return differs ? Math.max(look.sidebarTint, 94) : look.sidebarTint;
}

function draw(): void {
  const look: Look = preview ? { ...saved.look, accent: null, picture: 'theme' } : saved.look;
  const info = preview ? describeOwnTheme(preview) : getThemeInfo(look.theme, look.mode);
  const { own } = info;
  const scene = look.picture === 'theme' ? (info.scene ?? null) : null;
  const picture = look.picture === 'own' ? saved.ownPicture : (scene?.picture ?? null);
  const weather = look.motion ? (own?.motion ?? 'none') : 'none';
  // A theme of the user brings its own strengths, but not for another picture.
  const strengths = own && scene ? own : look;

  const root = document.documentElement;
  root.dataset.theme = info.mode;
  root.dataset.look = own ? 'own' : look.theme;
  root.toggleAttribute('data-picture', picture !== null || weather !== 'none');
  root.toggleAttribute('data-solid-side', !look.sidebarPicture);
  root.toggleAttribute('data-scene', scene !== null);
  root.toggleAttribute('data-still', !look.motion);
  root.style.setProperty('--picture-strength', String(strengths.strength / 100));
  root.style.setProperty('--picture-chat-strength', String(strengths.chatStrength / 100));
  root.style.setProperty('--side-tint', `${getSideTint(look, own, picture)}%`);
  dressRoot(own ?? null);
  setWindowStyle(own && look.customStyles ? own.style : '');

  void window.kumpanyaHost?.setTransparency(look.transparency);
  if (windowMode !== info.mode) void window.kumpanyaHost?.setTheme(info.mode);
  windowMode = info.mode;

  const accentVars = ['--ac', '--ac-fg', '--ac-on'];
  if (!look.accent && (look.theme === 'light' || look.theme === 'dark') && !own) {
    // The plain themes have hand-picked accent shades in tokens.css.
    for (const name of accentVars) root.style.removeProperty(name);
  } else {
    const accent = look.accent ?? info.accent;
    const text = readable(accent, info.bg, 5);
    const onAccent = contrast(accent, '#ffffff') >= 3.4 ? '#ffffff' : '#15171a';
    [accent, text, onAccent].forEach((value, i) => root.style.setProperty(accentVars[i]!, value));
  }

  shown = { look, picture, scene, weather, dark: info.mode === 'dark' };
  for (const listener of listeners) listener();
}

systemDark.addEventListener('change', draw);

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useShownLook(): Shown {
  return useSyncExternalStore(subscribe, () => shown);
}
