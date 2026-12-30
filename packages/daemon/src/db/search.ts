import type { MessageMatch } from '@kumpanya/protocol';
import type { DaemonStore } from './store.js';

const MAX_RUNS = 400;
const SNIPPET_BEFORE = 40;
const SNIPPET_LENGTH = 140;

function findSnippet(text: string, needle: string): string | null {
  const flat = text.replace(/\s+/g, ' ');
  const idx = flat.toLowerCase().indexOf(needle);
  if (idx === -1) return null;
  const start = Math.max(0, idx - SNIPPET_BEFORE);
  const end = start + SNIPPET_LENGTH;
  return `${start > 0 ? '…' : ''}${flat.slice(start, end).trim()}${end < flat.length ? '…' : ''}`;
}

/** Searches prompts and replies, newest run first, with at most one match per conversation. */
export async function searchMessages(
  store: DaemonStore,
  query: string,
  limit: number,
): Promise<MessageMatch[]> {
  const needle = query.trim().replace(/\s+/g, ' ').toLowerCase();
  if (!needle) return [];
  const matches: MessageMatch[] = [];
  const seen = new Set<string>();

  for (const run of store.listRecentAuthorRuns(MAX_RUNS)) {
    if (matches.length >= limit) break;
    if (!run.taskId || seen.has(run.taskId)) continue;
    let snippet = findSnippet(run.prompt, needle);
    if (!snippet) {
      // Reading logs is synchronous, so let other requests through between files.
      await new Promise((resolve) => setImmediate(resolve));
      for (const event of store.runLog.read(run.id)) {
        if (event.type !== 'text.completed' || event.parentCallId) continue;
        snippet = findSnippet(event.text, needle);
        if (snippet) break;
      }
    }
    if (!snippet) continue;
    seen.add(run.taskId);
    matches.push({ taskId: run.taskId, runId: run.id, snippet });
  }
  return matches;
}
