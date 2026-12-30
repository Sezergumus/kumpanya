import { INTERRUPTION_START } from '@kumpanya/protocol';

/** Tells a bot that was stopped for a message to go on afterwards. */
export function interruptionNote(
  /** What it was working on, when it cannot remember that itself. */
  forgottenPrompt?: string,
): string {
  const note = `${INTERRUPTION_START} to send you the message below. Take it into account, then finish what you were doing unless it says otherwise. Changes you already made are still in the folder.`;
  return forgottenPrompt ? `${note}\n\nYou were working on:\n${forgottenPrompt}` : note;
}

/** Tells a bot that still remembers it that some of its work is gone. */
export function undoNote(prompt: string): string {
  return `The user took back everything you did from this message on:\n<undone-message>\n${prompt}\n</undone-message>\nThe files are as they were before it. Do not bring that work back unless you are asked to, and read files again before you edit them.`;
}
