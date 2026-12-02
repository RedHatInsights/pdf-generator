/** Locales the console supports: SUPPORTED_LANGUAGES in insights-chrome. */
export const SUPPORTED_LOCALES = ['en', 'fr', 'ja', 'ko', 'zh-CN'] as const;

export type Locale = (typeof SUPPORTED_LOCALES)[number];

export const DEFAULT_LOCALE: Locale = 'en';

/**
 * Resolves a requested locale to a supported one. Anything else is English, so
 * an unknown locale never fails a request. Case and `_` are forgiven; a region
 * the console does not offer (`fr-FR`) is not, as in insights-chrome.
 */
export function normalizeLocale(locale: unknown): Locale {
  if (typeof locale !== 'string') {
    return DEFAULT_LOCALE;
  }
  const requested = locale.trim().replace('_', '-').toLowerCase();
  return (
    SUPPORTED_LOCALES.find(
      (supported) => supported.toLowerCase() === requested,
    ) ?? DEFAULT_LOCALE
  );
}
