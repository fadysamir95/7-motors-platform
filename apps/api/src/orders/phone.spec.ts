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

describe('normalizeEgyptMobile', () => {
  const { normalizeEgyptMobile } = require('./phone') as typeof import('./phone');
  it.each([
    ['01012345678', '01012345678'],
    ['+201012345678', '01012345678'],
    ['+20 10 1234 5678', '01012345678'],
    ['0020 101 234 5678', '01012345678'],
    ['201012345678', '01012345678'],
    ['1012345678', '01012345678'],
    ['(010) 1234-5678', '01012345678'],
    ['٠١٠١٢٣٤٥٦٧٨', '01012345678'],
    ['۰۱۱۱۲۳۴۵۶۷۸', '01112345678'],
    ['01212345678', '01212345678'],
    ['01512345678', '01512345678'],
  ])('reads %s as %s', (input, expected) => expect(normalizeEgyptMobile(input)).toBe(expected));
  it.each(['', '   ', '0101234567', '010123456789', '01312345678', '0223456789', '0101abc5678', 'phone', '+441012345678', '010 1234 5678 ext 5'])('refuses %p', (input) => expect(normalizeEgyptMobile(input)).toBeNull());
  it('refuses a value that is not text', () => {
    expect(normalizeEgyptMobile(undefined)).toBeNull();
    expect(normalizeEgyptMobile(1012345678)).toBeNull();
  });
});
