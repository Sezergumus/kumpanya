import {
  DEFAULT_OWN_THEME,
  readThemeFile,
  THEME_FILE_ENDING,
  writeThemeFile,
  type OwnTheme,
  type ThemeId,
} from '@kumpanya/protocol';
import { isDark, mix, paintColor, readPalette } from './color';
import { getThemeInfo, readPictureFile, type AnyThemeId } from './look';
import { newThemeId } from './ownThemes';

/** Where a new theme comes from, and how it gets to somebody else. */

/** The nearest choices to what the themes of the app look like. */
const DRESS: Record<ThemeId, Partial<OwnTheme>> = {
  light: {},
  dark: {},
  alps: {},
  rain: { motion: 'rain', surface: 'glass' },
  orbit: { motion: 'stars', surface: 'glass', frame: 'glow' },
  horizon: { motion: 'stars', surface: 'glass', frame: 'fade' },
  dunes: { motion: 'stars' },
  aurora: { surface: 'glass', frame: 'glow' },
  volcano: { surface: 'glass', frame: 'glow' },
  library: { font: 'book' },
  street: { surface: 'glass' },
  hills: {},
  lantern: { surface: 'glass' },
  grotesque: { font: 'book', frame: 'double' },
  lagoon: { corners: 'sharp', frame: 'pixel', bubble: 'stripe' },
  meadow: { corners: 'sharp', frame: 'pixel', bubble: 'stripe' },
  winter: { corners: 'sharp', edge: 'snow', motion: 'snow', bubble: 'shadow' },
  babel: { font: 'book', frame: 'gold' },
  wave: {},
  amphora: { corners: 'sharp', edge: 'key' },
  iznik: {},
  karagoz: { frame: 'glow' },
  kilim: { corners: 'sharp', edge: 'kilim', surface: 'weave' },
  bosphorus: { corners: 'sharp', frame: 'pixel', bubble: 'shadow' },
  terminal: { corners: 'sharp', font: 'code', bubble: 'outline' },
  amber: { corners: 'sharp', font: 'code', bubble: 'outline' },
  blueprint: { corners: 'sharp', font: 'code', bubble: 'dashed' },
  manuscript: { font: 'book', frame: 'double', bubble: 'stripe' },
  newsprint: { corners: 'sharp', font: 'book', bubble: 'stripe' },
  ink: { bubble: 'outline', buttons: 'outline', code: 'outline' },
};

/** The colors of text and of messages are only in the styles. */
function readStyles(id: ThemeId, mode: 'light' | 'dark', background: string) {
  // For a moment the window has that theme too, or the styles of the one in use would reach in here.
  const page = document.documentElement;
  const look = page.dataset.look;
  const hadPicture = page.hasAttribute('data-picture');
  page.dataset.look = id;
  page.removeAttribute('data-picture');

  const root = document.createElement('div');
  root.dataset.theme = mode;
  root.dataset.look = id;
  root.style.cssText = 'position: fixed; visibility: hidden; color: var(--ink)';
  const message = document.createElement('div');
  message.dataset.part = 'message';
  message.style.backgroundColor = 'var(--me)';
  root.append(message);
  document.body.append(root);
  const text = paintColor(getComputedStyle(root).color).hex;
  const bubble = paintColor(getComputedStyle(message).backgroundColor);
  root.remove();
  page.dataset.look = look;
  page.toggleAttribute('data-picture', hadPicture);
  return { text, message: bubble.opacity > 0.9 ? bubble.hex : mix(background, text, 0.12) };
}

export function copyTheme(id: AnyThemeId): OwnTheme {
  const info = getThemeInfo(id);
  const name = `${info.label.slice(0, 35)} copy`;
  if (info.own) return { ...info.own, id: newThemeId(), name };
  const builtIn = id as ThemeId;
  return {
    ...DEFAULT_OWN_THEME,
    ...DRESS[builtIn],
    id: newThemeId(),
    name,
    mode: info.mode,
    colors: {
      background: info.bg,
      sidebar: info.side,
      accent: info.accent,
      ...readStyles(builtIn, info.mode, info.bg),
    },
    picture: info.scene?.picture ?? null,
    focus: { x: 50, y: Math.round((info.scene?.subjectMiddle ?? 0.3) * 100) },
  };
}

export async function createFromPicture(file: File): Promise<OwnTheme> {
  const picture = await readPictureFile(file);
  const colors = await readPalette(picture);
  const name = file.name.replace(/\.[^.]*$/, '').replace(/[-_]+/g, ' ').trim().slice(0, 40).trim() || 'My theme';
  return { ...DEFAULT_OWN_THEME, id: newThemeId(), name, mode: isDark(colors.background) ? 'dark' : 'light', colors, picture };
}

const EDGE_HEIGHT = 40;
const MAX_EDGE_WIDTH = 1600;

/** A strip for the top of the message box. It repeats, so only its height is fixed. */
export async function readEdgeFile(file: File): Promise<string> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('This file is not a picture that can be shown.');
  }
  const canvas = document.createElement('canvas');
  canvas.height = EDGE_HEIGHT;
  canvas.width = Math.max(4, Math.min(MAX_EDGE_WIDTH, Math.round((bitmap.width / bitmap.height) * EDGE_HEIGHT)));
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL('image/webp', 0.9);
}

export function exportTheme(theme: OwnTheme): void {
  const url = URL.createObjectURL(new Blob([writeThemeFile(theme)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${theme.name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'theme'}${THEME_FILE_ENDING}`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Two pictures and the text around them. */
const MAX_FILE_SIZE = 13_000_000;

async function checkPicture(picture: string | null): Promise<string | null> {
  if (!picture) return null;
  const image = new Image();
  image.src = picture;
  try {
    await image.decode();
    return picture;
  } catch {
    return null;
  }
}

export async function importTheme(file: File): Promise<OwnTheme> {
  const theme = file.size <= MAX_FILE_SIZE ? readThemeFile(await file.text(), newThemeId()) : null;
  if (!theme) {
    throw new Error(
      file.name.endsWith(THEME_FILE_ENDING)
        ? `${file.name} could not be read. It is damaged, or it was not made with Export.`
        : `${file.name} is not a theme. Choose a file that ends in ${THEME_FILE_ENDING}.`,
    );
  }
  const [picture, edgePicture] = await Promise.all([checkPicture(theme.picture), checkPicture(theme.edgePicture)]);
  return { ...theme, mode: isDark(theme.colors.background) ? 'dark' : 'light', picture, edgePicture };
}

/** Where a theme starts that the user only describes: plain, as bright as the window is now. */
export function createPlain(): OwnTheme {
  return { ...copyTheme(document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'), name: 'My theme' };
}
