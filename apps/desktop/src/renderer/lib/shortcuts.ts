import type { KumpanyaPlatform } from '../env';

export function isMac(platform: KumpanyaPlatform): boolean {
  return platform === 'darwin';
}

export function modLabel(platform: KumpanyaPlatform): string {
  return isMac(platform) ? '⌘' : 'Ctrl';
}

export function formatShortcut(platform: KumpanyaPlatform, keys: string): string {
  const mac = isMac(platform);
  const parts = keys.split('+');
  const formatted = parts.map((part) => {
    switch (part) {
      case 'Mod':
        return mac ? '⌘' : 'Ctrl';
      case 'Shift':
        return mac ? '⇧' : 'Shift';
      case 'Alt':
        return mac ? '⌥' : 'Alt';
      case 'Ctrl':
        return mac ? '⌃' : 'Ctrl';
      case 'Enter':
        return mac ? '↵' : 'Enter';
      case 'Tab':
        return 'Tab';
      case 'Plus':
        return '+';
      case 'Up':
        return '↑';
      case 'Down':
        return '↓';
      default:
        return part.toUpperCase();
    }
  });
  return mac ? formatted.join('') : formatted.join('+');
}

/** What the window and the main process know about a pressed key. */
export interface KeyPress {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

export function isPrimaryMod(e: KeyPress, platform: KumpanyaPlatform): boolean {
  return isMac(platform) ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
}

/** `Mod` is Cmd on a Mac and Ctrl elsewhere. */
export const SHORTCUTS = [
  { id: 'palette', keys: 'Mod+K', label: 'Search commands, tasks and messages', group: 'Go to' },
  { id: 'newTask', keys: 'Mod+N', label: 'New task', group: 'Go to' },
  { id: 'newChat', keys: 'Mod+Shift+N', label: 'New chat without a project', group: 'Go to' },
  { id: 'previousRow', keys: 'Alt+Up', label: 'Previous in the sidebar', group: 'Go to' },
  { id: 'nextRow', keys: 'Alt+Down', label: 'Next in the sidebar', group: 'Go to' },
  { id: 'settings', keys: 'Mod+,', label: 'Settings', group: 'Go to' },
  { id: 'shortcuts', keys: 'Mod+/', label: 'Keyboard shortcuts', group: 'Go to' },
  { id: 'composer', keys: 'Mod+L', label: 'Write a message', group: 'Task' },
  { id: 'chat', keys: 'Mod+1', label: 'Show the chat', group: 'Task' },
  { id: 'changes', keys: 'Mod+2', label: 'Show the changes', group: 'Task' },
  { id: 'review', keys: 'Mod+Shift+R', label: 'AI review with another CLI', group: 'Task' },
  { id: 'stop', keys: 'Mod+.', label: 'Stop the bot', group: 'Task' },
  { id: 'sidebar', keys: 'Mod+B', label: 'Show or hide the sidebar', group: 'Panels and tabs' },
  { id: 'sidePanel', keys: 'Mod+Shift+B', label: 'Show or hide the right panel', group: 'Panels and tabs' },
  { id: 'terminal', keys: 'Mod+J', label: 'Terminal, and back to the message', group: 'Panels and tabs' },
  { id: 'browser', keys: 'Mod+T', label: 'New browser tab', group: 'Panels and tabs' },
  { id: 'nextTab', keys: 'Ctrl+Tab', label: 'Next tab', group: 'Panels and tabs' },
  { id: 'previousTab', keys: 'Ctrl+Shift+Tab', label: 'Previous tab', group: 'Panels and tabs' },
  { id: 'closeTab', keys: 'Mod+W', label: 'Close the tab', group: 'Panels and tabs' },
  { id: 'nextTheme', keys: 'F8', label: 'Next theme', group: 'Window' },
  { id: 'previousTheme', keys: 'Shift+F8', label: 'Previous theme', group: 'Window' },
] as const;

export type ShortcutId = (typeof SHORTCUTS)[number]['id'];
export type ShortcutGroup = (typeof SHORTCUTS)[number]['group'];

/** Keys that other places handle. Only for the list in the settings. */
export const FIXED_KEYS: readonly { keys: string; label: string; group: ShortcutGroup }[] = [
  { keys: 'Mod+Enter', label: 'Send, or queue while the bot works', group: 'Task' },
  { keys: 'Mod+Shift+Enter', label: 'Interrupt the bot and send now', group: 'Task' },
  { keys: 'Mod+Plus', label: 'Larger interface', group: 'Window' },
  { keys: 'Mod+-', label: 'Smaller interface', group: 'Window' },
  { keys: 'Mod+0', label: 'Normal size', group: 'Window' },
  { keys: 'F11', label: 'Full screen', group: 'Window' },
];

/** A shell needs these keys itself: Ctrl+K, Ctrl+L and others edit its line. */
const SHELL_KEYS: readonly ShortcutId[] = ['palette', 'newTask', 'sidebar', 'composer', 'browser', 'nextTheme', 'previousTheme'];
/** Editors on web pages use these for links and bold text. */
const PAGE_KEYS: readonly ShortcutId[] = ['palette', 'sidebar'];

export function matchShortcut(e: KeyPress, platform: KumpanyaPlatform): ShortcutId | null {
  const pressed = e.key.toLowerCase();
  for (const { id, keys } of SHORTCUTS) {
    const parts = keys.split('+');
    const key = parts.at(-1)!.toLowerCase();
    if (pressed !== key && pressed !== `arrow${key}`) continue;
    const modFits = parts.includes('Mod')
      ? isPrimaryMod(e, platform)
      : e.ctrlKey === parts.includes('Ctrl') && !e.metaKey;
    // Some keyboards need Shift to type a sign such as /.
    const isSign = !/^[a-z0-9]/.test(key);
    if (modFits && e.altKey === parts.includes('Alt') && (isSign || e.shiftKey === parts.includes('Shift'))) {
      return id;
    }
  }
  return null;
}

export function matchInShell(e: KeyPress, platform: KumpanyaPlatform): ShortcutId | null {
  const id = matchShortcut(e, platform);
  return id && (isMac(platform) || !SHELL_KEYS.includes(id)) ? id : null;
}

export function matchInPage(e: KeyPress, platform: KumpanyaPlatform): ShortcutId | null {
  const id = matchShortcut(e, platform);
  return id && !PAGE_KEYS.includes(id) ? id : null;
}

/** Text for a tooltip, such as "Settings (Ctrl+,)". */
export function withKeys(text: string, id: ShortcutId): string {
  const { keys } = SHORTCUTS.find((shortcut) => shortcut.id === id)!;
  return `${text} (${formatShortcut(window.kumpanyaHost?.platform ?? 'win32', keys)})`;
}
