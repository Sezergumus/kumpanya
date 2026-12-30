import { checkSchedule, nextScheduledRun, type BotSchedule } from '@kumpanya/protocol';
import { describe, expect, it } from 'vitest';

const weekdays: BotSchedule = {
  enabled: true,
  days: [1, 2, 3, 4, 5],
  time: '09:00',
  prompt: '',
  catchUp: false,
};
// 2026-03-06 is a Friday.
const at = (day: number, hour: number, minute = 0) => new Date(2026, 2, day, hour, minute);

describe('bot schedule', () => {
  it('finds the next start and skips days that are not selected', () => {
    expect(nextScheduledRun(weekdays, at(6, 8))).toEqual(at(6, 9));
    expect(nextScheduledRun(weekdays, at(6, 9))).toEqual(at(9, 9));
    expect(nextScheduledRun({ ...weekdays, days: [5] }, at(6, 10))).toEqual(at(13, 9));
  });

  it('runs once per start', () => {
    expect(checkSchedule(weekdays, at(5, 9), at(6, 8, 59))).toBeNull();
    expect(checkSchedule(weekdays, at(5, 9), at(6, 9, 1))).toBe('run');
    expect(checkSchedule(weekdays, at(6, 9, 1), at(6, 9, 2))).toBeNull();
    expect(checkSchedule({ ...weekdays, enabled: false }, at(5, 9), at(6, 9, 1))).toBeNull();
  });

  it('runs a missed start only when catching up is on', () => {
    expect(checkSchedule(weekdays, at(5, 9), at(7, 12))).toBe('skip');
    expect(checkSchedule({ ...weekdays, catchUp: true }, at(5, 9), at(7, 12))).toBe('run');
  });
});
