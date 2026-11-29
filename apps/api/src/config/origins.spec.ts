import { parseOrigins } from './origins';

describe('parseOrigins', () => {
  it('keeps a single address as it is', () => {
    expect(parseOrigins('https://shop.example')).toEqual(['https://shop.example']);
  });

  it('reads several addresses separated by commas, ignoring spaces, trailing slashes and repeats', () => {
    expect(parseOrigins('http://192.168.1.20:3000, http://localhost:3000/ ,http://localhost:3000')).toEqual(['http://192.168.1.20:3000', 'http://localhost:3000']);
  });

  it('never accepts a wildcard or something that is not an address', () => {
    expect(parseOrigins('*')).toEqual(['http://localhost:3000']);
    expect(parseOrigins('https://*.example.com, javascript:alert(1), null, ')).toEqual(['http://localhost:3000']);
    expect(parseOrigins('https://ok.example, *')).toEqual(['https://ok.example']);
  });

  it('falls back to the local website when nothing is set', () => {
    expect(parseOrigins(undefined)).toEqual(['http://localhost:3000']);
    expect(parseOrigins('')).toEqual(['http://localhost:3000']);
  });
});
