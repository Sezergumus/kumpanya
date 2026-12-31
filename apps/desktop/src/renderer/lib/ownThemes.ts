import { useSyncExternalStore } from 'react';
import type { OwnTheme, OwnThemeId } from '@kumpanya/protocol';
import { contrast, isDark, mix, readable } from './color';

/** The themes the user made: which there are, and what they mean for the styles. */

const LAST_KEY = 'kumpanya.ownTheme';

/** The one in use at the last start, so that the window does not flash while the list loads. */
function readLast(): OwnTheme[] {
  try {
    const saved = JSON.parse(window.localStorage.getItem(LAST_KEY) ?? 'null') as OwnTheme | null;
    return saved?.colors ? [saved] : [];
  } catch {
    return [];
  }
}

let themes: readonly OwnTheme[] = readLast();
const listeners = new Set<() => void>();

export function setOwnThemes(next: readonly OwnTheme[]): void {
  themes = next;
  for (const listener of listeners) listener();
}

export const getOwnThemes = () => themes;
export const findOwnTheme = (id: string) => themes.find((theme) => theme.id === id);

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useOwnThemes(): readonly OwnTheme[] {
  return useSyncExternalStore(subscribe, getOwnThemes);
}

export function keepForNextStart(theme: OwnTheme | undefined): void {
  if (!theme) return window.localStorage.removeItem(LAST_KEY);
  try {
    window.localStorage.setItem(LAST_KEY, JSON.stringify(theme));
  } catch {
    // Too large with its pictures. The colors are enough for the first moment.
    try {
      window.localStorage.setItem(LAST_KEY, JSON.stringify({ ...theme, picture: null, edgePicture: null }));
    } catch {
      window.localStorage.removeItem(LAST_KEY);
    }
  }
}

export const newThemeId = (): OwnThemeId => `own_${crypto.randomUUID()}`;

/** Text in three strengths that can be read on a color. */
function inks(text: string, on: string) {
  const ink = readable(text, on, 7);
  return { ink, mu: readable(mix(ink, on, 0.28), on, 5), fa: readable(mix(ink, on, 0.42), on, 4.5) };
}

/** Values for tokens.css and the part of app.css about own themes, from the five colors. */
function getTokens({ colors }: OwnTheme): Record<string, string> {
  const { background: bg, sidebar, text, message } = colors;
  const dark = isDark(bg);
  const raise = (share: number) => mix(bg, '#ffffff', dark ? share : share * 10);
  const main = inks(text, bg);
  const side = inks(text, sidebar);
  const bubble = inks(text, message);
  const quiet = mix(bg, main.ink, dark ? 0.09 : 0.06);
  return {
    '--bg': bg,
    '--sd': sidebar,
    '--pn': raise(0.025),
    '--in': raise(0.05),
    '--bb': raise(0.08),
    '--sel': raise(0.08),
    '--me': quiet,
    '--cd': quiet,
    '--cc': 'var(--ac-fg)',
    '--ink': main.ink,
    '--mu': main.mu,
    '--fa': main.fa,
    '--ln': `${main.ink}1f`,
    '--l2': `${main.ink}38`,
    '--hv': `${main.ink}12`,
    '--sl': `${main.ink}1c`,
    '--own-ink': main.ink,
    '--own-mu': main.mu,
    '--own-fa': main.fa,
    '--own-side-ink': side.ink,
    '--own-side-mu': side.mu,
    '--own-side-fa': side.fa,
    // The same values as in tokens.css.
    '--own-side-gr': isDark(sidebar) ? '#4cc07c' : '#187740',
    '--own-side-rd': isDark(sidebar) ? '#f0728a' : '#c4314b',
    '--own-side-am': isDark(sidebar) ? '#e2a24a' : '#8f5206',
    '--own-message': message,
    '--own-message-ink': bubble.ink,
    '--own-message-mu': bubble.mu,
    '--own-message-fa': bubble.fa,
  };
}

const svg = (width: number, body: string) =>
  `url("data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns='http://www.w3.org/2000/svg' width='${width}' height='12' viewBox='0 0 ${width} 12'>${body}</svg>`,
  )}")`;

/** The strip along the top of the message box. `sink` is how far it reaches into the box. */
function getEdge({ edge, edgePicture, colors: { background, accent, message } }: OwnTheme) {
  const crisp = "shape-rendering='crispEdges'";
  switch (edge) {
    case 'snow':
      return {
        picture: svg(96, `<path fill='#f4f7ff' ${crisp} d='M0 4H12V2H32V0H52V2H64V4H76V2H88V4H96V8H84V10H72V8H56V10H48V12H40V10H28V8H16V10H8V8H0Z'/>`),
        height: 12,
        sink: 4,
      };
    case 'key':
      return {
        picture: svg(16, `<g ${crisp}><path fill='${mix(background, '#000000', 0.4)}' d='M0 0H16V12H0Z'/><path fill='${accent}' d='M0 9H3V2H14V8H7V5H9V6H12V4H5V10H16V9H16V10H0Z'/></g>`),
        height: 12,
        sink: 0,
      };
    case 'kilim':
      return {
        picture: svg(24, `<g ${crisp}><path fill='${message}' d='M0 0H24V12H0Z'/><path fill='#efe0c6' d='M0 12V10H4V8H6V6H8V4H10V2H14V4H16V6H18V8H20V10H24V12Z'/><path fill='${accent}' d='M8 12V10H10V8H14V10H16V12Z'/></g>`),
        height: 12,
        sink: 0,
      };
    case 'lace':
      return {
        picture: svg(16, `<path fill='${mix(accent, '#ffffff', 0.55)}' fill-rule='evenodd' d='M0 12V9A8 8 0 0 1 16 9V12ZM8 4a2 2 0 1 0 0 4a2 2 0 0 0 0-4ZM2.5 8a1 1 0 1 0 0 2a1 1 0 0 0 0-2ZM13.5 8a1 1 0 1 0 0 2a1 1 0 0 0 0-2Z'/>`),
        height: 12,
        sink: 0,
      };
    case 'own':
      return edgePicture ? { picture: `url("${edgePicture}")`, height: 20, sink: 0 } : null;
    case 'none':
      return null;
  }
}

const CHOICES = ['corners', 'font', 'frame', 'surface', 'bubble', 'buttons', 'code'] as const;
let setNames: string[] = [];

/** Puts what a theme changes on the root element, or takes everything back. */
export function dressRoot(theme: OwnTheme | null): void {
  const root = document.documentElement;
  for (const name of setNames) root.style.removeProperty(name);
  setNames = [];
  for (const choice of CHOICES) {
    if (theme) root.dataset[choice] = theme[choice];
    else delete root.dataset[choice];
  }
  const edge = theme && getEdge(theme);
  root.toggleAttribute('data-edge', Boolean(edge));
  if (!theme) return;

  const values = {
    ...getTokens(theme),
    ...(edge && { '--edge': edge.picture, '--edge-height': `${edge.height}px`, '--edge-sink': `${edge.sink}px` }),
  };
  for (const [name, value] of Object.entries(values)) root.style.setProperty(name, value);
  setNames = Object.keys(values);
}

/** The text color of the theme is too weak on its background, so the window uses a stronger one. */
export const isTextWeak = ({ colors }: OwnTheme) => contrast(colors.text, colors.background) < 7;
