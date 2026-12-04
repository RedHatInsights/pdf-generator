import { Locale } from '../common/locales';

export type MessageCatalog = Record<string, string>;

/**
 * Translations arrive as `<locale>.json` next to this file, named in lower
 * case. A locale whose catalog has not been delivered has no messages, and
 * renders the English default of each one.
 */
export async function getMessageCatalog(
  locale: Locale,
): Promise<MessageCatalog> {
  try {
    const catalog: { default: MessageCatalog } = await import(
      /* webpackMode: "eager" */ `./${locale.toLowerCase()}.json`
    );
    return catalog.default;
  } catch {
    return {};
  }
}
