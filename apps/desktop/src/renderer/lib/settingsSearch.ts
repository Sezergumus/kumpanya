import type { SettingsTab } from '../components/SettingsModal';

/** What the search of the settings finds, with other words people may type. */
const ENTRIES: ReadonlyArray<{ tab: SettingsTab; label: string; words?: string }> = [
  { tab: 'general', label: 'Default CLI', words: 'model provider' },
  { tab: 'general', label: 'Name chats with AI', words: 'title' },
  { tab: 'general', label: 'Find run and test commands with AI' },
  { tab: 'general', label: 'Desktop notifications', words: 'alert message' },
  { tab: 'appearance', label: 'Themes', words: 'color dark light picture background' },
  { tab: 'appearance', label: 'Transparency', words: 'opacity glass' },
  { tab: 'appearance', label: 'Interface size', words: 'zoom font scale' },
  { tab: 'layout', label: 'Parts of the window', words: 'hide show sidebar usage bots review' },
  { tab: 'shortcuts', label: 'Keyboard shortcuts', words: 'keys' },
  { tab: 'clis', label: 'Paths of the CLIs', words: 'claude codex antigravity opencode copilot models' },
  { tab: 'plans', label: 'Bots can use the browser', words: 'web' },
  { tab: 'plans', label: 'Bots can ask each other', words: 'crew talk' },
  { tab: 'plans', label: 'Ask before a plan starts', words: 'approval orchestrate' },
  { tab: 'plans', label: 'Jobs at the same time', words: 'parallel' },
  { tab: 'plans', label: 'Review each job' },
  { tab: 'tests', label: 'Test command of a project', words: 'setup checks' },
  { tab: 'storage', label: 'Free up space', words: 'disk size delete clean packages node_modules' },
  { tab: 'storage', label: 'Worktrees', words: 'folder branch archive' },
  { tab: 'storage', label: 'Folder for worktrees', words: 'path place' },
  { tab: 'about', label: 'Version and updates', words: 'check' },
  { tab: 'about', label: "What's new", words: 'changelog release' },
  { tab: 'about', label: 'Details for a bug report', words: 'help problem' },
];

export function searchSettings(query: string) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return ENTRIES.filter((entry) => {
    const text = `${entry.label} ${entry.words ?? ''} ${entry.tab}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}
