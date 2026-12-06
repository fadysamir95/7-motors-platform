import { BadRequestException } from '@nestjs/common';
import { cairoCreatedAtFilter, cairoDayStart } from './cairo-range';

describe('cairo-range', () => {
  it('starts a winter day at 22:00 UTC the day before (UTC+2)', () => {
    expect(cairoDayStart('2026-12-02').toISOString()).toBe('2026-12-01T22:00:00.000Z');
  });
  it('starts a summer day at 21:00 UTC the day before (UTC+3)', () => {
    expect(cairoDayStart('2026-07-02').toISOString()).toBe('2026-07-01T21:00:00.000Z');
  });
  it('includes the whole "to" day', () => {
    const f = cairoCreatedAtFilter('2026-12-02', '2026-12-02')!;
    expect(f.gte!.toISOString()).toBe('2026-12-01T22:00:00.000Z');
    expect(f.lt!.toISOString()).toBe('2026-12-02T22:00:00.000Z');
  });
  it('accepts one end only and nothing', () => {
    expect(cairoCreatedAtFilter('2026-12-02')).toEqual({ gte: cairoDayStart('2026-12-02') });
    expect(cairoCreatedAtFilter()).toBeUndefined();
  });
  it('rejects bad text, impossible days, arrays and reversed ranges', () => {
    for (const bad of ['yesterday', '2026-02-30', '2026-1-1']) expect(() => cairoDayStart(bad)).toThrow(BadRequestException);
    expect(() => cairoCreatedAtFilter(['2026-12-01'] as any)).toThrow(BadRequestException);
    expect(() => cairoCreatedAtFilter('2026-12-05', '2026-12-01')).toThrow(BadRequestException);
  });
});
