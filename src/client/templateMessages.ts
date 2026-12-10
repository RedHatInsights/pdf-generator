import { DEFAULT_LOCALE, Locale } from '../common/locales';

export type TemplateMessages = Record<string, string>;

export type LoadMessages = (
  locale: Locale,
) => TemplateMessages | Promise<TemplateMessages>;

export const LOAD_MESSAGES_TIMEOUT = 5000;

const isMessages = (messages: unknown): messages is TemplateMessages =>
  typeof messages === 'object' && messages !== null && !Array.isArray(messages);

/** Never throws: on any failure the template renders its default messages. */
export async function loadTemplateMessages(
  loadMessages: LoadMessages | undefined,
  locale: Locale,
): Promise<TemplateMessages | undefined> {
  if (!loadMessages || locale === DEFAULT_LOCALE) {
    return undefined;
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const messages = await Promise.race([
      loadMessages(locale),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(
          () => reject(new Error(`timed out after ${LOAD_MESSAGES_TIMEOUT}ms`)),
          LOAD_MESSAGES_TIMEOUT,
        );
      }),
    ]);
    if (!isMessages(messages)) {
      throw new Error('expected an object of messages');
    }
    return messages;
  } catch (error) {
    console.error(
      `[crc-pdf-generator] loadMessages('${locale}') failed; rendering the default messages`,
      error,
    );
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}
