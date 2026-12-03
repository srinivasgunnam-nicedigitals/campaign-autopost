// Calendar days are plain dates ("2026-12-03"), so all the arithmetic is in UTC: nothing shifts
// with the machine's zone. Times are the India `yyyy-mm-ddThh:mm` strings from toLocalInput.
const utc = (day: string) => new Date(`${day}T00:00:00Z`);
const two = (n: number) => String(n).padStart(2, '0');

export function addDays(day: string, by: number): string {
  const d = utc(day);
  d.setUTCDate(d.getUTCDate() + by);
  return d.toISOString().slice(0, 10);
}

/** The Monday on or before `day`. */
export const weekStart = (day: string) => addDays(day, -((utc(day).getUTCDay() + 6) % 7));

/** The seven days from Monday of the week holding `day`. */
export const weekDays = (day: string) =>
  Array.from({ length: 7 }, (_, i) => addDays(weekStart(day), i));

const SLOT = 2;
const hourOf = (local: string) => Number(local.slice(11, 13));

/** The first hour of the two-hour row a time falls in. */
export const slotOf = (local: string) => hourOf(local) - (hourOf(local) % SLOT);

/** The week view's rows: 8 am to 10 pm, widened when a post falls outside. */
export function hourSlots(times: string[]): number[] {
  const slots = times.map(slotOf);
  const first = Math.min(8, ...slots);
  const last = Math.max(22, ...slots);
  return Array.from({ length: (last - first) / SLOT + 1 }, (_, i) => first + i * SLOT);
}

/**
 * The time a dropped post moves to: the new day, at its old time of day. Dropped on a row, it
 * takes that row's hours and keeps its minutes and which of the two hours it was in.
 */
export function movedTo(local: string, day: string, slot?: number): string {
  const hour = slot === undefined ? hourOf(local) : slot + (hourOf(local) % SLOT);
  return `${day}T${two(hour)}:${local.slice(14, 16)}`;
}

const DAY = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});
const LONG_DAY = new Intl.DateTimeFormat('en-GB', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
});
const SHORT = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/** "Thu 3". */
export const dayLabel = (day: string) => DAY.format(utc(day)).replace(',', '');
/** "Thursday, 3 December". */
export const longDay = (day: string) => LONG_DAY.format(utc(day));
/** "30 Nov – 6 Dec". */
export const weekLabel = (day: string) =>
  `${SHORT.format(utc(weekStart(day)))} – ${SHORT.format(utc(addDays(weekStart(day), 6)))}`;
