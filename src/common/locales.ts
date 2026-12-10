/** Mirrors SUPPORTED_LANGUAGES in insights-chrome. */
export const SUPPORTED_LOCALES = ['en', 'fr', 'ja', 'ko', 'zh-CN'] as const;

export type Locale = (typeof SUPPORTED_LOCALES)[number];

export const DEFAULT_LOCALE: Locale = 'en';

/**
 * Unsupported locales fall back to English. Case and `_` are ignored, but a
 * region the console does not offer (`fr-FR`) is not matched, as in chrome.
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
