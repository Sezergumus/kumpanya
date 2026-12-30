const ATTACHMENTS_HEADER = '\n\nAttached files:\n';

/** Agent CLIs take plain text, so attached files travel as a list of paths under the message. */
export function joinPromptAttachments(text: string, files: readonly string[]): string {
  if (files.length === 0) return text;
  return `${text}${ATTACHMENTS_HEADER}${files.map((file) => `- ${file}`).join('\n')}`;
}

export function splitPromptAttachments(prompt: string): { text: string; files: string[] } {
  const at = prompt.lastIndexOf(ATTACHMENTS_HEADER);
  if (at === -1) return { text: prompt, files: [] };
  const lines = prompt.slice(at + ATTACHMENTS_HEADER.length).split('\n');
  if (!lines.every((line) => line.startsWith('- '))) return { text: prompt, files: [] };
  return { text: prompt.slice(0, at), files: lines.map((line) => line.slice(2)) };
}
