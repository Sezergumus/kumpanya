import { INTERRUPTION_START } from '@kumpanya/protocol';

/** Tells a bot that was stopped for a message to go on afterwards. */
export function interruptionNote(
  /** What it was working on, when it cannot remember that itself. */
  forgottenPrompt?: string,
): string {
  const note = `${INTERRUPTION_START} to send you the message below. Take it into account, then finish what you were doing unless it says otherwise. Changes you already made are still in the folder.`;
  return forgottenPrompt ? `${note}\n\nYou were working on:\n${forgottenPrompt}` : note;
}
