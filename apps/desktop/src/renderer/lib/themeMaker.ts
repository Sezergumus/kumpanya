import {
  PROVIDER_ORDER,
  THEME_PICTURES,
  type DetectedCli,
  type OwnTheme,
  type ProviderId,
  type ThemeChanges,
  type ThemePictureId,
} from '@kumpanya/protocol';
import type { DaemonClient } from './client';
import { isDark } from './color';
import { THEMES } from './look';
import { addTalk, changeDraft, getDraft, setAsking, type ThemeTalk } from './themeDraft';
import { findHardToRead, readStyle } from './themeStyle';

/** The bot of the Themes page: what it is asked, and what happens with its answer. */

export interface MakerChoice {
  provider: ProviderId;
  model: string | null;
}

const CHOICE_KEY = 'kumpanya.themeMaker';
const MAX_TALK = 12;

/** The CLI and model chosen last, as long as the CLI is still there. */
export function readMakerChoice(clis: readonly DetectedCli[], fallback: ProviderId): MakerChoice {
  const isThere = (provider: unknown) => clis.some((cli) => cli.id === provider && cli.installed);
  try {
    const saved = JSON.parse(window.localStorage.getItem(CHOICE_KEY) ?? 'null') as MakerChoice | null;
    if (saved && isThere(saved.provider)) return { provider: saved.provider, model: saved.model ?? null };
  } catch {
    // The default below.
  }
  return { provider: isThere(fallback) ? fallback : (PROVIDER_ORDER.find(isThere) ?? fallback), model: null };
}

export function saveMakerChoice(choice: MakerChoice): void {
  window.localStorage.setItem(CHOICE_KEY, JSON.stringify(choice));
}

/** What is wrong with the custom style, in words. */
export function findProblems(theme: OwnTheme): string[] {
  return [
    ...readStyle(theme.style).leftOut.map(({ line, text, reason }) => `Line ${line}: "${text}" ${reason}`),
    ...findHardToRead(theme).map((part) => `The text in "${part}" is hard to read`),
  ].slice(0, 20);
}

const sceneOf = (id: ThemePictureId) => THEMES[id].scene!;

function namePicture({ picture }: OwnTheme): string {
  if (!picture) return 'none';
  const ids = Object.keys(THEME_PICTURES) as ThemePictureId[];
  return ids.find((id) => sceneOf(id).picture === picture) ?? 'own';
}

function applyChanges(theme: OwnTheme, { colors, picture, ...changes }: ThemeChanges): OwnTheme {
  const next = { ...theme, ...changes, colors: { ...theme.colors, ...colors } };
  if (picture === null) next.picture = null;
  else if (picture && sceneOf(picture).picture !== theme.picture) {
    next.picture = sceneOf(picture).picture;
    next.focus = { x: 50, y: Math.round(sceneOf(picture).subjectMiddle * 100) };
    next.zoom = 100;
  }
  next.mode = isDark(next.colors.background) ? 'dark' : 'light';
  return next;
}

const LABELS: Partial<Record<keyof OwnTheme, string>> = {
  name: 'Name',
  strength: 'Picture on a new task',
  chatStrength: 'Picture in a chat',
  corners: 'Corners',
  font: 'Letters',
  edge: 'Edge of the message box',
  frame: 'Frame of the message box',
  surface: 'Surface of the message box',
  bubble: 'Your messages',
  buttons: 'Main button',
  code: 'Code blocks',
  motion: 'Motion',
};
const COLOR_LABELS: Record<keyof OwnTheme['colors'], string> = {
  background: 'Background',
  sidebar: 'Sidebar',
  text: 'Text',
  accent: 'Accent',
  message: 'Behind your messages',
};

function describeChanges(before: OwnTheme, after: OwnTheme): NonNullable<ThemeTalk['changes']> {
  const changes: NonNullable<ThemeTalk['changes']> = [];
  for (const [key, label] of Object.entries(COLOR_LABELS) as [keyof OwnTheme['colors'], string][]) {
    if (before.colors[key] !== after.colors[key]) changes.push({ label, value: after.colors[key], isColor: true });
  }
  if (before.picture !== after.picture) {
    const id = namePicture(after);
    changes.push({ label: 'Picture', value: id === 'none' ? 'none' : THEMES[id as ThemePictureId].label });
  }
  for (const [key, label] of Object.entries(LABELS) as [keyof OwnTheme, string][]) {
    if (before[key] !== after[key]) changes.push({ label, value: `${String(after[key])}${typeof after[key] === 'number' ? '%' : ''}` });
  }
  if (before.style !== after.style) changes.push({ label: 'Custom style', value: after.style.trim() ? 'changed' : 'removed' });
  return changes;
}

export async function askThemeMaker(client: DaemonClient, { provider, model }: MakerChoice, text: string): Promise<void> {
  const draft = getDraft();
  if (!draft || draft.asking) return;
  addTalk({ by: 'user', text });
  const requestId = crypto.randomUUID();
  setAsking(requestId);

  const { id: _id, picture: _picture, edgePicture: _edge, focus: _focus, zoom: _zoom, ...theme } = draft.theme;
  // Stopped meanwhile, or the editor holds something else now.
  const isOver = () => getDraft()?.asking !== requestId;
  try {
    const answer = await client.rpc('theme.ask', {
      requestId,
      provider,
      model,
      theme: { ...theme, name: theme.name.trim() || 'My theme' },
      picture: namePicture(draft.theme),
      problems: findProblems(draft.theme),
      talk: getDraft()!
        .talk.filter((entry) => !entry.isError && entry.text)
        .slice(-MAX_TALK)
        .map(({ by, text: said }) => ({ by, text: said.slice(0, 2000) })),
    });
    if (isOver()) return;
    // The user may have changed something while it worked, so the changes go onto what is there now.
    const before = getDraft()!.theme;
    const after = applyChanges(before, answer.changes);
    const changes = describeChanges(before, after);
    if (changes.length > 0) changeDraft(after, requestId);
    addTalk({
      by: 'you',
      text: answer.text,
      ...(changes.length > 0 && { changes, after: getDraft()!.theme }),
    });
  } catch (err) {
    if (isOver()) return;
    addTalk({ by: 'you', text: err instanceof Error ? err.message : 'The theme maker gave no answer.', isError: true });
  }
  setAsking(null);
}

export function stopThemeMaker(client: DaemonClient | null, note = true): void {
  const requestId = getDraft()?.asking;
  if (!requestId) return;
  setAsking(null);
  if (note) addTalk({ by: 'you', text: 'Stopped.', isError: true });
  // Whatever it still answers is ignored.
  void client?.rpc('theme.stopAsking', { requestId }).catch(() => undefined);
}
