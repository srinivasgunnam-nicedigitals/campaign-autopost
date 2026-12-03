// The team works from India: every post time is entered and shown in this zone.
export const TIME_ZONE = 'Asia/Kolkata';
const OFFSET = '+05:30';

const DATE_TIME = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
  timeZone: TIME_ZONE,
});

/** "Thu, 3 Dec 2026, 6:30 pm". */
export const formatDateTime = (iso: string | Date) => DATE_TIME.format(new Date(iso));

/** The `yyyy-mm-ddThh:mm` a datetime-local input shows, in India time. */
export function toLocalInput(iso: string | Date): string {
  return new Date(new Date(iso).getTime() + 330 * 60_000).toISOString().slice(0, 16);
}

/** The instant a datetime-local value means in India, as ISO; null when it is not a time. */
export function fromLocalInput(value: string): string | null {
  const d = new Date(`${value}:00${OFFSET}`);
  return /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value) && !Number.isNaN(d.getTime())
    ? d.toISOString()
    : null;
}
