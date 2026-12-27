import { slotsWithin, slotEnd, slotHasPassed, nowInBookingZone, DEFAULT_OPEN_TIME, DEFAULT_CLOSE_TIME } from './booking-time';

describe('booking-time', () => {
  it('generates 10:00-19:00 starts for the default hours, the last ending at 20:00', () => {
    const s = slotsWithin(DEFAULT_OPEN_TIME, DEFAULT_CLOSE_TIME);
    expect(s[0]).toBe('10:00');
    expect(s[s.length - 1]).toBe('19:00');
    expect(slotEnd('19:00')).toBe('20:00');
    expect(s).toHaveLength(10);
  });
  it('trims to a narrower day and gives nothing for an empty one', () => {
    expect(slotsWithin('12:00', '14:00')).toEqual(['12:00', '13:00']);
    expect(slotsWithin('12:00', '12:30')).toEqual([]);
  });
  // 2026-12-02 is winter: Cairo is UTC+2.
  it('reads the date and time in Cairo, not UTC', () => {
    expect(nowInBookingZone(new Date('2026-12-02T22:30:00Z'))).toEqual({ date: '2026-12-03', minutes: 30 });
  });
  it('marks slots at or before now as passed only for today', () => {
    const now = new Date('2026-12-02T13:30:00Z'); // 15:30 Cairo
    expect(slotHasPassed('2026-12-02', '15:00', now)).toBe(true);
    expect(slotHasPassed('2026-12-02', '16:00', now)).toBe(false);
    expect(slotHasPassed('2026-12-01', '17:00', now)).toBe(true);
    expect(slotHasPassed('2026-12-03', '10:00', now)).toBe(false);
  });
  it('keeps the 19:00 slot open at 18:30 Cairo', () => {
    const now = new Date('2026-12-02T16:30:00Z'); // 18:30 Cairo
    expect(slotHasPassed('2026-12-02', '19:00', now)).toBe(false);
  });
  it('has no slot left at 20:00 or later', () => {
    const now = new Date('2026-12-02T18:00:00Z'); // 20:00 Cairo
    expect(slotsWithin(DEFAULT_OPEN_TIME, DEFAULT_CLOSE_TIME).every((s) => slotHasPassed('2026-12-02', s, now))).toBe(true);
  });
});
