import type { StavePlatform } from '../env';

export function isMac(platform: StavePlatform): boolean {
  return platform === 'darwin';
}

export function modLabel(platform: StavePlatform): string {
  return isMac(platform) ? '⌘' : 'Ctrl';
}

export function formatShortcut(platform: StavePlatform, keys: string): string {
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
      case 'Enter':
        return mac ? '↵' : '↵';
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

export function isPrimaryMod(e: KeyboardEvent, platform: StavePlatform): boolean {
  return isMac(platform) ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
}
