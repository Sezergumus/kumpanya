import { paintColor, toHex, toRgb, type Rgb } from './color';

/**
 * The colors of a picture on the sidebar: a soft run from top to bottom, never the picture itself.
 * Only the hue changes. The lightness stays that of the sidebar, so its text can be read as before.
 */

const BANDS = 3;
/** Shares of the picture's width, seen from the left. */
const EDGE = 0.3;
/** Stronger colors than this look like paint, not like light. A light sidebar shows them sooner. */
const MOST_COLOR = { dark: 0.09, light: 0.035 };

type Lab = [number, number, number];

function toLab(hex: string): Lab {
  const [r, g, b] = toRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function fromLab([light, a, b]: Lab): string {
  const l = (light + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (light - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (light - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const linear = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  return toHex(linear.map((c) => 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)) as Rgb);
}

const edges = new WeakMap<HTMLImageElement, string[]>();

/** The average colors at the left edge of a picture, from top to bottom. */
function readEdge(image: HTMLImageElement): string[] {
  const known = edges.get(image);
  if (known) return known;
  const canvas = document.createElement('canvas');
  canvas.width = 8;
  canvas.height = BANDS * 8;
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, 0, 0, image.naturalWidth * EDGE, image.naturalHeight, 0, 0, canvas.width, canvas.height);
  const colors = Array.from({ length: BANDS }, (_, band) => {
    const { data } = context.getImageData(0, band * 8, 8, 8);
    const sum: Rgb = [0, 0, 0];
    for (let i = 0; i < data.length; i += 4) for (let c = 0; c < 3; c += 1) sum[c]! += data[i + c]!;
    return toHex(sum.map((v) => v / 64) as Rgb);
  });
  edges.set(image, colors);
  return colors;
}

/** Puts the light on the sidebar, or takes it away. `share` goes from 0 to 1. */
export function lightSidebar(image: HTMLImageElement | null, share: number): void {
  const root = document.documentElement;
  const base = paintColor(getComputedStyle(root).getPropertyValue('--sd')).hex;
  // A theme with its own CSS can give the sidebar another color. That one stays as it was written.
  const sidebar = document.querySelector('.kumpanya-sidebar');
  const isOwnColor = sidebar && paintColor(getComputedStyle(sidebar).backgroundColor).hex !== base;
  if (!image || share <= 0 || isOwnColor) {
    root.style.removeProperty('--side-light');
    return;
  }
  const [light, a, b] = toLab(base);
  const most = light > 0.6 ? MOST_COLOR.light : MOST_COLOR.dark;
  const colors = readEdge(image).map((hex) => {
    const [, x, y] = toLab(hex);
    const pull = Math.min(1, most / (Math.hypot(x, y) || 1));
    return fromLab([light, a + (x * pull - a) * share, b + (y * pull - b) * share]);
  });
  root.style.setProperty('--side-light', `linear-gradient(${colors.join(', ')})`);
}
