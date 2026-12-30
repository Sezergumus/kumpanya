export interface BotSchedule {
  enabled: boolean;
  /** Weekdays as in Date.getDay(): 0 is Sunday. */
  days: number[];
  /** Local time as HH:MM. */
  time: string;
  /** Message sent to the bot. Empty means "follow your instructions". */
  prompt: string;
  /** Run a missed start once the app is open again. */
  catchUp: boolean;
}

export const DEFAULT_SCHEDULE_PROMPT = 'Do your scheduled work now, following your instructions.';

/** A start this late still counts as on time. */
const ON_TIME_MS = 5 * 60_000;

function occurrence(schedule: BotSchedule, from: Date, dayOffset: number): Date | null {
  const [hour, minute] = schedule.time.split(':').map(Number);
  const at = new Date(from.getFullYear(), from.getMonth(), from.getDate() + dayOffset, hour, minute);
  return schedule.days.includes(at.getDay()) ? at : null;
}

/** The first start after the given moment. */
export function nextScheduledRun(schedule: BotSchedule, from: Date = new Date()): Date | null {
  for (let offset = 0; offset <= 7; offset += 1) {
    const at = occurrence(schedule, from, offset);
    if (at && at > from) return at;
  }
  return null;
}

/**
 * Decides whether a start is owed. "skip" means a start was missed and the
 * schedule does not catch up, so it should only be marked as handled.
 */
export function checkSchedule(
  schedule: BotSchedule,
  lastHandled: Date,
  now: Date = new Date(),
): 'run' | 'skip' | null {
  if (!schedule.enabled) return null;
  for (let offset = 0; offset >= -7; offset -= 1) {
    const at = occurrence(schedule, now, offset);
    if (!at || at > now) continue;
    if (at <= lastHandled) return null;
    return schedule.catchUp || now.getTime() - at.getTime() <= ON_TIME_MS ? 'run' : 'skip';
  }
  return null;
}
