import { normalizeLocale } from './locales';

describe('normalizeLocale', () => {
  it.each([
    ['en', 'en'],
    ['fr', 'fr'],
    ['ja', 'ja'],
    ['ko', 'ko'],
    ['zh-CN', 'zh-CN'],
    ['zh-cn', 'zh-CN'],
    ['zh_CN', 'zh-CN'],
    [' FR ', 'fr'],
  ])('resolves %p to %p', (locale, expected) => {
    expect(normalizeLocale(locale)).toBe(expected);
  });

  it.each([
    undefined,
    null,
    '',
    'de',
    'fr-FR',
    'zh',
    '../fr',
    42,
    ['fr'],
    { locale: 'fr' },
  ])('falls back to English for %p', (locale) => {
    expect(normalizeLocale(locale)).toBe('en');
  });
});
