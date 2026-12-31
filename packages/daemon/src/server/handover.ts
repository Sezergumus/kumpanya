import { getFinalText, splitPromptAttachments, type AgentEvent, type RunRecord } from '@kumpanya/protocol';

const MAX_TOTAL = 16_000;
const MAX_MESSAGE = 3000;
const MAX_SUMMARY = 10_000;

function shorten(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length <= MAX_MESSAGE) return trimmed;
  return `${trimmed.slice(0, MAX_MESSAGE / 2)}\n[...]\n${trimmed.slice(-MAX_MESSAGE / 2)}`;
}

/** Tells a CLI that joins a conversation what was said before. The newest messages win. A summary stands for all before it. */
export function handoverNote(
  runs: readonly RunRecord[],
  readEvents: (runId: string) => AgentEvent[],
  intro = 'Another assistant worked on this with the user before you. Its changes are already in the folder.',
): string | undefined {
  const parts: string[] = [];
  let length = 0;
  const last = runs.findLastIndex((r) => r.kind === 'compact' && !r.undone && r.status === 'success');
  const summary = last < 0 ? '' : getFinalText(readEvents(runs[last]!.id)).slice(0, MAX_SUMMARY);
  length += summary.length;
  const earlier = runs
    .slice(last + 1)
    .filter((r) => r.kind === 'author' && !r.undone && r.status !== 'running');
  for (const run of earlier.reverse()) {
    const answer = shorten(getFinalText(readEvents(run.id)) || '(No answer. The run was stopped or failed.)');
    const part = `User:\n${shorten(splitPromptAttachments(run.prompt).text)}\n\nAssistant:\n${answer}`;
    if (length + part.length > MAX_TOTAL) break;
    length += part.length;
    parts.unshift(part);
  }
  if (summary) parts.unshift(`Summary of the conversation up to here:\n${summary}`);
  if (parts.length === 0) return undefined;
  return `<conversation-so-far>\n${intro}\n\n${parts.join('\n\n')}\n</conversation-so-far>`;
}
