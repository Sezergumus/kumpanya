/** Colors as `#rrggbb`. */

export type Rgb = [number, number, number];

export const toRgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
export const toHex = (rgb: Rgb) => `#${rgb.map((v) => Math.min(255, Math.max(0, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;

/** The first color, moved toward the second by a share of 0 to 1. */
export function mix(from: string, to: string, share: number): string {
  const end = toRgb(to);
  return toHex(toRgb(from).map((v, i) => v + (end[i]! - v) * share) as Rgb);
}

export function luminance(hex: string): number {
  const [r, g, b] = toRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** White text is easier to read on it than black text. */
export const isDark = (hex: string) => luminance(hex) < 0.18;

/** The color, moved toward black or white until it can be read as text on the background. */
export function readable(color: string, background: string, least: number): string {
  const end = isDark(background) ? '#ffffff' : '#000000';
  let result = color;
  for (let step = 0; step < 24 && contrast(result, background) < least; step += 1) result = mix(result, end, 0.08);
  return contrast(result, background) < least ? end : result;
}

/** Any color a browser knows, as red, green, blue and opacity. The canvas also reads `color-mix`. */
export function paintColor(color: string): { hex: string; opacity: number } {
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  const context = canvas.getContext('2d')!;
  context.fillStyle = color;
  context.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
  return { hex: toHex([r!, g!, b!]), opacity: a! / 255 };
}

/** The colors of a theme that fits a picture. */
export async function readPalette(picture: string) {
  const image = new Image();
  image.src = picture;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = 60;
  canvas.height = 40;
  const context = canvas.getContext('2d')!;
  context.drawImage(image, 0, 0, 60, 40);
  const { data } = context.getImageData(0, 0, 60, 40);

  // Bright, strong colors count most. Each group holds the hues of 20 degrees.
  const groups = Array.from({ length: 18 }, () => ({ sum: [0, 0, 0] as Rgb, weight: 0 }));
  const sum: Rgb = [0, 0, 0];
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!];
    [r, g, b].forEach((v, c) => (sum[c]! += v));
    const most = Math.max(r, g, b);
    const range = most - Math.min(r, g, b);
    if (range < 12) continue;
    const hue = most === r ? (g - b) / range : most === g ? 2 + (b - r) / range : 4 + (r - g) / range;
    const weight = (range / most) ** 2 * (most / 255) ** 5;
    const group = groups[Math.floor(((hue * 60 + 360) % 360) / 20)]!;
    [r, g, b].forEach((v, c) => (group.sum[c]! += v * weight));
    group.weight += weight;
  }
  const average = toHex(sum.map((v) => v / 2400) as Rgb);
  const dark = luminance(average) < 0.3;
  const strongest = groups.reduce((best, group) => (group.weight > best.weight ? group : best));
  const background = dark ? mix(average, '#000000', 0.78) : mix(average, '#ffffff', 0.86);

  let accent = strongest.weight > 0 ? toHex(strongest.sum.map((v) => v / strongest.weight) as Rgb) : '#5b8af0';
  const parts = toRgb(accent);
  const [least, most] = [Math.min(...parts), Math.max(...parts)];
  // An average is dull. This gives it its strength back.
  const [top, floor] = dark ? [236, 0.38] : [190, 0.18];
  if (most > least) accent = toHex(parts.map((v) => top * (floor + ((1 - floor) * (v - least)) / (most - least))) as Rgb);
  accent = readable(accent, background, 4);

  return {
    background,
    sidebar: mix(background, dark ? '#000000' : average, 0.14),
    text: dark ? mix(average, '#ffffff', 0.92) : mix(average, '#000000', 0.84),
    accent,
    message: mix(background, accent, 0.24),
  };
}
