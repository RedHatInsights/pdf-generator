import { Locale } from '../common/locales';

export type MessageCatalog = Record<string, string>;

// Phrase delivers lowercase `<locale>.json` files. Until one arrives, its
// messages render their English defaults.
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
