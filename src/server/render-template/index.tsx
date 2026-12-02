import fs from 'fs';
import path from 'path';
import { GeneratePayload } from '../../common/types';
import { renderToStaticMarkup } from 'react-dom/server';
import { IntlProvider, ReactIntlErrorCode } from 'react-intl';
import Header from './Header';
import Footer from './Footer';
import instanceConfig from '../../common/config';
import { DEFAULT_LOCALE, Locale } from '../../common/locales';
import { apiLogger } from '../../common/logging';
import { getMessageCatalog } from '../../locales/messageCatalogs';
import { safeJsonStringify } from '../utils';
import { HeaderBrand, resolveHeaderBrand } from './HeaderLogo';

export type { HeaderBrand };
export { resolveHeaderBrand };

let baseTemplates: { headerBase: string; footerTemplate: string } | undefined;

// These placeholders live in HTML produced elsewhere — a bundler for index.html,
// files on disk for the header and footer — so they are not guaranteed to survive
// a toolchain change. webpack 5.110 began emitting `<script id=initial-state>`
// without quotes, and the exact-match replace below silently returned the input
// unchanged: no injected state, a page that never mounted, and a blank PDF the
// pipeline happily reported as Generated. Match either quoting, and fail loudly
// when the placeholder is gone entirely.
const INITIAL_STATE_PLACEHOLDER =
  /<script id=["']?initial-state["']?\s*>\s*<\/script>/;
const CONTENT_PLACEHOLDER = /<div id=["']?content["']?\s*>\s*<\/div>/;

function substitutePlaceholder(
  template: string,
  placeholder: RegExp,
  replacement: string,
  source: string,
): string {
  if (!placeholder.test(template)) {
    throw new Error(
      `Placeholder ${String(placeholder)} not found in ${source} — refusing to render a document with no content`,
    );
  }
  // Replacement passed as a function: the injected JSON can legitimately contain
  // `$&`, `$'` and friends, which String.replace would otherwise expand.
  return template.replace(placeholder, () => replacement);
}

// The template files and the footer never change, so they are read once.
function getBaseTemplates() {
  if (!baseTemplates) {
    const root = process.cwd();
    const headerBase = fs.readFileSync(
      path.resolve(root, 'public/templates/header-template.html'),
      { encoding: 'utf-8' },
    );
    const footerBase = fs.readFileSync(
      path.resolve(root, 'public/templates/footer-template.html'),
      { encoding: 'utf-8' },
    );
    baseTemplates = {
      headerBase,
      footerTemplate: substitutePlaceholder(
        footerBase,
        CONTENT_PLACEHOLDER,
        renderToStaticMarkup(<Footer />),
        'public/templates/footer-template.html',
      ),
    };
  }
  return baseTemplates;
}

// The header carries the time the document was prepared, in the reader's
// language, so it is rendered for every document.
export async function getHeaderAndFooterTemplates(
  brand: HeaderBrand = 'redhat',
  lightwellSvg?: string | null,
  locale: Locale = DEFAULT_LOCALE,
): Promise<{
  headerTemplate: string;
  footerTemplate: string;
}> {
  const { headerBase, footerTemplate } = getBaseTemplates();
  const messages = await getMessageCatalog(locale);

  return {
    headerTemplate: substitutePlaceholder(
      headerBase,
      CONTENT_PLACEHOLDER,
      renderToStaticMarkup(
        <IntlProvider
          locale={locale}
          defaultLocale={DEFAULT_LOCALE}
          messages={messages}
          onError={(error) => {
            // A message without a translation renders its English default.
            if (error.code !== ReactIntlErrorCode.MISSING_TRANSLATION) {
              apiLogger.warning(`PDF header: ${error.message}`);
            }
          }}
        >
          <Header brand={brand} logoSvg={lightwellSvg ?? undefined} />
        </IntlProvider>,
      ),
      'public/templates/header-template.html',
    ),
    footerTemplate,
  };
}

function renderTemplate(payload: GeneratePayload) {
  const root = process.cwd();
  const baseTemplate = fs.readFileSync(
    path.resolve(root, 'dist/public/index.html'),
    { encoding: 'utf-8' },
  );

  // Only expose endpoint keys to the browser — never leak internal hostnames/ports.
  const endpoints = instanceConfig.endpoints;
  const endpointKeys = Object.fromEntries(
    (Object.keys(endpoints) as Array<keyof typeof endpoints>).map((k) => [
      k,
      { app: endpoints[k]?.app ?? k, name: '' },
    ]),
  );

  return substitutePlaceholder(
    baseTemplate,
    INITIAL_STATE_PLACEHOLDER,
    `<script id="initial-state">window.__initialState__ = ${safeJsonStringify(payload)};
window.__endpoints__ = ${safeJsonStringify(endpointKeys)}
window.IS_PRODUCTION = ${instanceConfig.IS_PRODUCTION}</script>`,
    'dist/public/index.html',
  );
}

export default renderTemplate;
