import { cleanStyle, type OwnTheme, type StylePart, type StyleRule } from '@kumpanya/protocol';
import { contrast, mix, paintColor, readable } from './color';

/** The custom style of a theme, on the window. What may be in it is decided in the protocol package. */

const SELECTORS: Record<StylePart, string> = {
  'message-box': ":is(.kumpanya-composer, [data-part='start'])",
  message: "[data-part='message']",
  answer: "[data-part='answer']",
  sidebar: '.kumpanya-sidebar',
  code: '.kumpanya-code',
  button: '.kumpanya-btn-primary:not(:disabled)',
};

const STATES = { '': '', hover: ':hover', focus: ':is(:focus, :focus-within)' };

/** Dialogs and the editor stay as they are, so that a theme can always be taken off again. */
const NOT_IN = ":not([data-plain] *, [aria-modal='true'] *, [role='alertdialog'] *)";

const isValid = (property: string, value: string) => CSS.supports(property, value);
const isFaint = (color: string) => CSS.supports('color', color) && paintColor(color).opacity < 0.7;

export const readStyle = (style: string) => cleanStyle(style, { isValid, isFaint });

let sheet: CSSStyleSheet | null = null;
let current = '';

export function setWindowStyle(style: string): void {
  if (style === current) return;
  current = style;
  if (!sheet) {
    sheet = new CSSStyleSheet();
    document.adoptedStyleSheets.push(sheet);
  }
  const { rules } = readStyle(style);
  // Important values in a layer win over the important ones of the app, which has none in layers.
  const empty = rules.map(({ part, state }) => `${SELECTORS[part]}${STATES[state]}${NOT_IN} {}`).join('\n');
  sheet.replaceSync(`@layer custom-style {\n${empty}\n}`);
  const layer = sheet.cssRules[0] as CSSLayerBlockRule;
  rules.forEach(({ part, declarations }, i) => {
    const target = (layer.cssRules[i] as CSSStyleRule).style;
    for (const { property, value } of declarations) {
      target.setProperty(property, value, 'important');
      if (property !== 'color' || part === 'button') continue;
      // The words inside a part take their color from these.
      for (const name of ['--ink', '--mu', '--text-primary', '--text-secondary']) target.setProperty(name, value, 'important');
      for (const name of ['--fa', '--text-muted']) {
        target.setProperty(name, `color-mix(in srgb, ${value} 80%, transparent)`, 'important');
      }
    }
  });
}

const COLOR_WORDS = /#[0-9a-f]{3,8}\b|(?:rgba?|hsla?)\([^()]*\)|\b[a-z]+\b/gi;

function readSurfaces(rule: StyleRule): string[] {
  return rule.declarations
    .filter(({ property }) => ['background', 'background-color', 'background-image'].includes(property))
    .flatMap(({ value }) => value.match(COLOR_WORDS) ?? [])
    .filter((word) => CSS.supports('color', word) && !/^(currentcolor|inherit|initial|unset|revert|transparent)$/i.test(word))
    .map(paintColor)
    .filter(({ opacity }) => opacity > 0.8)
    .map(({ hex }) => hex);
}

/** The parts whose text is hard to read with this style. */
export function findHardToRead(theme: OwnTheme): StylePart[] {
  const { background, sidebar, text, message, accent } = theme.colors;
  const plain: Record<StylePart, string> = {
    'message-box': background,
    message,
    answer: background,
    sidebar,
    code: background,
    button: accent,
  };
  const hard = new Set<StylePart>();
  const { rules } = readStyle(theme.style);
  for (const rule of rules) {
    const own = rule.declarations.findLast(({ property }) => property === 'color')?.value;
    const before = rules.find((r) => r.part === rule.part && r.state === '');
    const inherited = before?.declarations.findLast(({ property }) => property === 'color')?.value;
    const surfaces = readSurfaces(rule);
    if (!own && surfaces.length === 0) continue;
    const word = own ?? inherited;
    const standard = rule.part === 'button' ? (contrast(accent, '#ffffff') >= 3.4 ? '#ffffff' : '#15171a') : readable(text, plain[rule.part], 7);
    const ink = word && CSS.supports('color', word) ? paintColor(word).hex : standard;
    const behind = surfaces.length > 0 ? surfaces : before && readSurfaces(before).length > 0 ? readSurfaces(before) : [plain[rule.part]];
    // Thin lines of another color do no harm, so the colors count together.
    const average = behind.reduce((sum, color, i) => mix(sum, color, 1 / (i + 1)));
    if (contrast(ink, average) < 3) hard.add(rule.part);
  }
  return [...hard];
}
