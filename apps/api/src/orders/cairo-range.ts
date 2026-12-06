import { BadRequestException } from '@nestjs/common';

const TZ = 'Africa/Cairo';
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const HOUR = 3_600_000;
const cairoDate = (ms: number) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(ms));

/** The instant a Cairo calendar day starts (DST aware). Throws 400 for text that is not a real YYYY-MM-DD date. */
export function cairoDayStart(day: string): Date {
  if (!DAY_RE.test(day)) throw new BadRequestException('Dates must be YYYY-MM-DD');
  const [y, m, d] = day.split('-').map(Number);
  const utc = Date.UTC(y, m - 1, d);
  if (new Date(utc).toISOString().slice(0, 10) !== day) throw new BadRequestException('Dates must be real calendar days');
  for (const offset of [3, 2, 4, 1]) {
    const cand = utc - offset * HOUR;
    if (cairoDate(cand) === day && cairoDate(cand - 1) !== day) return new Date(cand);
  }
  throw new BadRequestException('Dates must be real calendar days');
}

/** Prisma filter for `createdAt` between two Cairo days, both included. Either end may be missing. */
export function cairoCreatedAtFilter(from?: unknown, to?: unknown): { gte?: Date; lt?: Date } | undefined {
  if (from !== undefined && typeof from !== 'string') throw new BadRequestException('Dates must be YYYY-MM-DD');
  if (to !== undefined && typeof to !== 'string') throw new BadRequestException('Dates must be YYYY-MM-DD');
  if (!from && !to) return undefined;
  const filter: { gte?: Date; lt?: Date } = {};
  if (from) filter.gte = cairoDayStart(from);
  if (to) {
    const start = cairoDayStart(to);
    // the next Cairo day's start: a day is 23-25 hours, so look a little over 24 hours ahead and snap to its date
    const next = new Date(start.getTime() + 36 * HOUR);
    filter.lt = cairoDayStart(cairoDate(next.getTime()));
  }
  if (filter.gte && filter.lt && filter.gte >= filter.lt) throw new BadRequestException('"from" must not be after "to"');
  return filter;
}
