import { useSyncExternalStore } from 'react';

const KEY = 'kumpanya.panelWidths';
/** The conversation next to a panel never gets narrower than this. */
const KEEP_FOR_CHAT = 380;

/** Panels that keep their own width. Diffs, pages and shells need more than lists. */
export const PANELS = {
  overview: { initial: 'clamp(280px, 25vw, 324px)', min: 240 },
  talk: { initial: 'min(40%, 460px)', min: 300 },
  tools: { initial: '52%', min: 320 },
  diff: { initial: '54%', min: 360 },
  planChat: { initial: '360px', min: 300 },
} as const;
export type PanelName = keyof typeof PANELS;

function read(): Partial<Record<PanelName, number>> {
  try {
    return JSON.parse(window.localStorage.getItem(KEY) ?? '{}');
  } catch {
    return {};
  }
}

/** Share of the row that the user gave each panel, so it follows the window. */
let shares = read();
const listeners = new Set<() => void>();

export function savePanelShare(name: PanelName, share: number | undefined): void {
  shares = { ...shares, [name]: share };
  try {
    window.localStorage.setItem(KEY, JSON.stringify(shares));
  } catch {
    // It still holds until the window closes.
  }
  for (const listener of listeners) listener();
}

/** A width that leaves room for the conversation, whatever the size of the window. */
export function fitPanel(name: PanelName, wanted: string): string {
  return `clamp(${PANELS[name].min}px, ${wanted}, max(50%, 100% - ${KEEP_FOR_CHAT}px))`;
}

export function usePanelWidth(name: PanelName): string {
  const share = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => shares[name],
  );
  return fitPanel(name, share ? `${(share * 100).toFixed(2)}%` : PANELS[name].initial);
}
