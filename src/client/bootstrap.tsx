/* eslint-disable @typescript-eslint/no-unsafe-return */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { AppsConfig, getModule } from '@scalprum/core';
import ScalprumProvider, {
  ScalprumComponent,
  ScalprumComponentProps,
} from '@scalprum/react-core';
import axios, { AxiosRequestConfig, AxiosResponse } from 'axios';
import { ComponentType, PropsWithChildren, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { IntlProvider, ReactIntlErrorCode } from 'react-intl';
import { DEFAULT_LOCALE, Locale, normalizeLocale } from '../common/locales';
import { GeneratePayload } from '../common/types';
import {
  ServiceNames,
  IntegrationEndpointsMap,
} from '../integration/endpoints';
import { resolveInternalRouteKey } from '../common/integrationEndpoints';
import FetchErrorFallback from './FetchErrorFallback';
import { PDF_LOADING_ATTR, markPdfReady } from './pdfReady';
import { renderStatically, usesStaticRender } from './staticRender';
import {
  LoadMessages,
  TemplateMessages,
  loadTemplateMessages,
} from './templateMessages';

import 'react/jsx-runtime';

declare global {
  interface Window {
    __initialState__: GeneratePayload;
    __endpoints__: IntegrationEndpointsMap;
    IS_PRODUCTION: boolean;
  }
}

const state = window.__initialState__;
if (typeof state.fetchDataParams === 'string') {
  state.fetchDataParams = JSON.parse(state.fetchDataParams);
}
if (typeof state.additionalData === 'string') {
  state.additionalData = JSON.parse(state.additionalData);
}

const locale = normalizeLocale(state.locale);
// As in the console: the language asked for. `lang` is set once the template's
// messages are in, to the language the document is actually written in.
document.documentElement.dataset.consoleLanguage = locale;

const isLightwellBrand = state.additionalData?.headerBrand === 'lightwell';

const config: AppsConfig = {
  [state.scope]: {
    name: state.scope,
    manifestLocation: state.manifestLocation,
  },
  ...(isLightwellBrand && {
    frontendAssets: {
      name: 'frontendAssets',
      manifestLocation: '/apps/frontend-assets/fed-mods.json',
    },
  }),
};

type CreateAxiosRequestConfig = AxiosRequestConfig & {
  clowderDeploymentName?: string;
};

type CreateAxiosRequest = (
  service: ServiceNames,
  config: CreateAxiosRequestConfig,
) => Promise<unknown>;

const createAxiosRequest: CreateAxiosRequest = (service, config) => {
  const { clowderDeploymentName, ...axiosConfig } = config;
  const routeKey = resolveInternalRouteKey(
    service,
    window.__endpoints__,
    clowderDeploymentName,
  );

  if (window.IS_PRODUCTION && !routeKey) {
    const message = `createAxiosRequest: internal route for "${service}" not found${
      clowderDeploymentName
        ? ` (clowderDeploymentName: ${clowderDeploymentName})`
        : ''
    }. Known keys: ${Object.keys(window.__endpoints__).join(
      ', ',
    )}. For apps with multiple Clowder deployments pass clowderDeploymentName (e.g. manager-service).`;
    throw new Error(message);
  }

  if (!axiosConfig.url) {
    throw new Error('createAxiosRequest: URL is required!');
  }
  const resolvedKey = routeKey ?? service;
  axiosConfig.url = `/internal/${resolvedKey}${axiosConfig.url}`;
  return axios(axiosConfig)
    .then((response: AxiosResponse) => response.data)
    .catch((error) => {
      console.error(error);
      throw error;
    });
};

type FetchData = (
  createAsyncRequest: CreateAxiosRequest,
  options?: GeneratePayload['fetchDataParams'],
) => Promise<unknown>;

type TemplateProps = {
  asyncData: { data: unknown };
  additionalData: Record<string, unknown> | undefined;
  locale: Locale;
};

type AsyncState = {
  loading: boolean;
  error: unknown;
  data: unknown;
  messages?: TemplateMessages;
  /** The template as static DOM; unset when it is mounted instead. */
  rendered?: HTMLElement;
};

/**
 * The react-intl context of a template. Static render builds the template in a
 * root of its own, which sees no provider on this page, so this wraps the
 * template itself. The messages are loaded before it renders: only the first
 * render is printed.
 */
const TemplateIntl = ({
  messages,
  children,
}: PropsWithChildren<{ messages?: TemplateMessages }>) => (
  <IntlProvider
    locale={locale}
    defaultLocale={DEFAULT_LOCALE}
    messages={messages}
    onError={(error) => {
      // A message without a translation renders its English default.
      if (error.code !== ReactIntlErrorCode.MISSING_TRANSLATION) {
        console.error(error);
      }
    }}
  >
    {children}
  </IntlProvider>
);

async function renderTemplateStatically(
  data: unknown,
  messages?: TemplateMessages,
) {
  if (!usesStaticRender(state.additionalData)) {
    return undefined;
  }
  try {
    const Template = await getModule<ComponentType<TemplateProps>>(
      state.scope,
      state.module,
      state.importName,
    );
    return renderStatically(
      <TemplateIntl messages={messages}>
        <Template
          asyncData={{ data }}
          additionalData={state.additionalData}
          locale={locale}
        />
      </TemplateIntl>,
    );
  } catch (error) {
    // Mounting reports a template that cannot load, as it always has.
    console.error(error);
    return undefined;
  }
}

const MetadataWrapper = () => {
  const [asyncState, setAsyncState] = useState<AsyncState>({
    loading: true,
    error: null,
    data: null,
  });
  async function getFetchMetadata() {
    try {
      const fn = await getModule<FetchData | undefined>(
        state.scope,
        state.module,
        'fetchData',
      );
      const fetchParams = state.fetchDataParams;
      const fetchParamsRecord =
        fetchParams &&
        typeof fetchParams === 'object' &&
        !Array.isArray(fetchParams)
          ? fetchParams
          : undefined;
      console.log(
        `[crc-pdf-generator] after getModule(fetchData): ${JSON.stringify({
          module: state.module,
          importName: state.importName,
          hasFetchDataExport: Boolean(fn),
          fetchDataParamKeys: fetchParamsRecord
            ? Object.keys(fetchParamsRecord)
            : [],
          fetchDataParamsClowderDeploymentName:
            fetchParamsRecord?.clowderDeploymentName ??
            '(not on fetchDataParams)',
        })}`,
      );
      const loadMessages = await getModule<LoadMessages | undefined>(
        state.scope,
        state.module,
        'loadMessages',
      );
      const [data, messages] = await Promise.all([
        fn ? fn(createAxiosRequest, state.fetchDataParams) : null,
        loadTemplateMessages(loadMessages, locale),
      ]);
      document.documentElement.lang = messages ? locale : DEFAULT_LOCALE;
      const rendered = await renderTemplateStatically(data, messages);

      setAsyncState({ loading: false, error: null, data, messages, rendered });
    } catch (error) {
      setAsyncState({ loading: false, error, data: null });
    }
  }
  useEffect(() => {
    getFetchMetadata();
  }, []);

  const { error, loading, data, messages, rendered } = asyncState;

  // Data (or an error) is in. The generator takes it from here: it waits for
  // the template to mount and settle. Loading placeholders carry
  // PDF_LOADING_ATTR so it cannot print while one is showing.
  useEffect(() => {
    if (!loading) {
      markPdfReady();
    }
  }, [loading]);

  if (error) {
    return <FetchErrorFallback error={error} />;
  }

  if (loading) {
    return <div {...{ [PDF_LOADING_ATTR]: '' }}>Loading...</div>;
  }

  if (rendered) {
    // React owns only this element; the static DOM is moved into it once.
    return (
      <div
        className={state.scope}
        ref={(scopeElement) => {
          if (scopeElement && rendered.hasChildNodes()) {
            scopeElement.replaceChildren(...rendered.childNodes);
          }
        }}
      />
    );
  }

  const props: ScalprumComponentProps<Record<string, any>, TemplateProps> = {
    asyncData: { data },
    additionalData: state.additionalData,
    locale,
    scope: state.scope,
    module: state.module,
    importName: state.importName,
    ErrorComponent: <FetchErrorFallback />,
    fallback: <div {...{ [PDF_LOADING_ATTR]: '' }}>Loading...</div>,
  };
  return (
    // ensure CSS scope is applied
    <div className={state.scope}>
      <TemplateIntl messages={messages}>
        <ScalprumComponent {...props} />
      </TemplateIntl>
    </div>
  );
};

const App = () => {
  return (
    <ScalprumProvider
      config={config}
      pluginSDKOptions={{
        pluginLoaderOptions: {
          transformPluginManifest: (manifest) => {
            const newManifest = {
              ...manifest,
            };
            // Adjust the base URL to manifest location public path
            if (manifest.baseURL === 'auto') {
              const manifestLocation = config[manifest.name]?.manifestLocation;
              if (manifestLocation) {
                const fragments = state.manifestLocation.split('/');
                fragments.pop();
                const baseURL = fragments.join('/') + '/';
                newManifest.baseURL = baseURL;
                newManifest.loadScripts = manifest.loadScripts.map(
                  (script) => `${baseURL}${script}`,
                );
              }
            }
            return newManifest;
          },
        },
      }}
    >
      <MetadataWrapper />
      {isLightwellBrand && (
        <div id="pdf-header-logo-source" style={{ display: 'none' }}>
          <ScalprumComponent
            scope="frontendAssets"
            module="./LightwellLogomarkIcon"
            svgProps={{ width: 28, height: 28 }}
            ErrorComponent={<span />}
            fallback={<span {...{ [PDF_LOADING_ATTR]: '' }} />}
          />
        </div>
      )}
    </ScalprumProvider>
  );
};

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('Root element not found');

const root = createRoot(rootElement);
root.render(<App />);
