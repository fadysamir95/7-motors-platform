import { phoneKey } from './phone';

describe('phoneKey', () => {
  it('gives the same key however an Egyptian mobile number is typed', () => {
    const keys = ['01012345678', '+201012345678', '00201012345678', '0101 234 5678', '(010) 1234-5678', '+20 10 1234 5678'].map(phoneKey);
    expect(new Set(keys)).toEqual(new Set(['1012345678']));
  });

  it('tells different numbers apart', () => {
    expect(phoneKey('01012345678')).not.toBe(phoneKey('01012345679'));
  });

  it('has no key for something that is not a usable number', () => {
    for (const v of ['', '   ', 'abc', '12345', null, undefined]) expect(phoneKey(v)).toBeNull();
  });
});
