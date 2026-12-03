import { describe, expect, it } from 'vitest';
import { addDays, hourSlots, movedTo, slotOf, weekDays, weekStart } from '../src/lib/week';

describe('weekStart and weekDays', () => {
  it('starts a week on Monday, including when given a Sunday', () => {
    expect(weekStart('2026-12-03')).toBe('2026-11-30');
    expect(weekStart('2026-12-06')).toBe('2026-11-30');
    expect(weekStart('2026-12-07')).toBe('2026-12-07');
  });

  it('lists seven days across a month and year end', () => {
    expect(weekDays('2026-12-28')).toEqual([
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
      '2027-01-03',
    ]);
    expect(addDays('2026-12-01', -7)).toBe('2026-11-24');
  });
});

describe('hour slots', () => {
  it('covers 8 am to 10 pm in two-hour rows, widening for earlier or later posts', () => {
    expect(hourSlots([])).toEqual([8, 10, 12, 14, 16, 18, 20, 22]);
    expect(hourSlots(['2026-12-03T05:30', '2026-12-03T23:10'])[0]).toBe(4);
    expect(hourSlots(['2026-12-03T00:15'])[0]).toBe(0);
    expect(slotOf('2026-12-03T19:45')).toBe(18);
  });
});

describe('movedTo', () => {
  it('keeps the time of day when only the day changes', () => {
    expect(movedTo('2026-12-03T19:45', '2026-12-05')).toBe('2026-12-05T19:45');
  });

  it('keeps the minutes and the place within the row when the row changes', () => {
    expect(movedTo('2026-12-03T19:45', '2026-12-05', 8)).toBe('2026-12-05T09:45');
    expect(movedTo('2026-12-03T18:00', '2026-12-03', 10)).toBe('2026-12-03T10:00');
  });
});
