import { codeKey, normalizeText, searchTerms } from './product-search';

describe('part search text handling', () => {
  it('treats Arabic spelling variants as the same letters', () => {
    expect(normalizeText('أمامي')).toBe(normalizeText('امامي'));
    expect(normalizeText('إمامي')).toBe(normalizeText('امامي'));
    expect(normalizeText('بطارية')).toBe(normalizeText('بطاريه'));
    expect(normalizeText('مصطفى')).toBe(normalizeText('مصطفي'));
    expect(normalizeText('مؤشر')).toBe(normalizeText('موشر'));
  });

  it('ignores diacritics and stretching', () => {
    expect(normalizeText('الزِّيت')).toBe('الزيت');
    expect(normalizeText('فلــتر')).toBe('فلتر');
  });

  it('reads Arabic-Indic digits as ordinary digits, and ignores letter case', () => {
    expect(normalizeText('٧٧٠٠٢٧٤١٧٧')).toBe('7700274177');
    expect(normalizeText('Oil FILTER')).toBe('oil filter');
  });

  it('splits a search into distinct words on any punctuation, at most six', () => {
    expect(searchTerms('7700-274  177, 7700')).toEqual(['7700', '274', '177']);
    expect(searchTerms('فلتر  الزيت/لوجان')).toEqual(['فلتر', 'الزيت', 'لوجان']);
    expect(searchTerms('a b c d e f g h')).toHaveLength(6);
  });

  it('has no words in a search made only of punctuation or wildcards', () => {
    for (const s of ['', '   ', '---', '%', '_', '%_%', '"; --']) expect(searchTerms(s)).toEqual([]);
  });

  it('keeps wildcards out of the words it builds', () => {
    expect(searchTerms('50%off_now')).toEqual(['50', 'off', 'now']);
  });

  it('compares part numbers without their separators', () => {
    expect(codeKey('7700 274 177')).toBe('7700274177');
    expect(codeKey('7700-274-177')).toBe('7700274177');
    expect(codeKey('ab/12.3')).toBe('ab123');
  });
});
