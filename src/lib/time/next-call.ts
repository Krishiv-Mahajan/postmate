/**
 * The daily call time lives in the person's own timezone, so "21:00" has to be
 * turned into a real instant rather than trusted to the server's clock.
 */

function partsInZone(date: Date, timeZone: string): { year: number; month: number; day: number; hour: number; minute: number } {
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
  const parts = dtf.formatToParts(date);
  const read = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? "0");
  return { year: read("year"), month: read("month"), day: read("day"), hour: read("hour") % 24, minute: read("minute") };
}

function offsetMs(date: Date, timeZone: string): number {
  const p = partsInZone(date, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, date.getUTCSeconds());
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

export function parseClock(clock: string): { hour: number; minute: number } {
  const match = /^(\d{1,2}):(\d{2})$/.exec(clock.trim());
  if (!match) throw new Error(`Call time must look like HH:MM, got "${clock}".`);
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) throw new Error(`Call time out of range: "${clock}".`);
  return { hour, minute };
}

/** Next instant (UTC) at which the local clock reads `clock` in `timeZone`. */
export function nextOccurrence(clock: string, timeZone: string, from: Date = new Date()): Date {
  const { hour, minute } = parseClock(clock);
  const today = partsInZone(from, timeZone);

  for (let dayOffset = 0; dayOffset <= 8; dayOffset += 1) {
    const base = new Date(Date.UTC(today.year, today.month - 1, today.day + dayOffset, 12, 0, 0));
    const p = partsInZone(base, timeZone);
    const naiveUtc = Date.UTC(p.year, p.month - 1, p.day, hour, minute, 0);
    // Two passes: the offset at the guessed instant can differ across a DST edge.
    let instant = new Date(naiveUtc - offsetMs(new Date(naiveUtc), timeZone));
    instant = new Date(naiveUtc - offsetMs(instant, timeZone));
    if (instant.getTime() > from.getTime()) return instant;
  }

  throw new Error("Could not resolve the next call time.");
}

export function formatInZone(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}
