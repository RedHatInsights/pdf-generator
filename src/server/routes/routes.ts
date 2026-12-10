import 'dotenv/config';
import fs from 'fs';
import crypto from 'crypto';
import PdfCache, { PdfStatus } from '../../common/pdfCache';
import { Router, Request } from 'express';
import httpContext from 'express-http-context';
import renderTemplate from '../render-template';
import config from '../../common/config';
import { normalizeLocale } from '../../common/locales';
import {
  MANIFEST_ALLOWED_ORIGINS,
  validatePayload,
  escapeHtml,
  safeJsonStringify,
} from '../utils';
import previewPdf from '../../browser/previewPDF';
import {
  GenerateHandlerRequest,
  PdfRequestBody,
  PuppeteerBrowserRequest,
  PreviewHandlerRequest,
  GeneratePayload,
} from '../../common/types';
import { TokenManager } from '../../browser/tokenRefresh';
import { apiLogger, hpmLogger, formatLogError } from '../../common/logging';
import { getDevMockToken } from '../../common/devMockToken';
import {
  logSecurityEvent,
  getPrincipalFromContext,
} from '../../common/securityLog';
import { store } from '../../common/store';
import { generatePdf } from '../../browser/clusterTask';
import { createProxyMiddleware } from 'http-proxy-middleware';
import createInternalProxies from './createInternalProxies';

const router = Router();
const pdfCache = PdfCache.getInstance();

let hasProxy = false;

createInternalProxies().forEach((proxy) => {
  router.use(proxy);
});

function addProxy() {
  if (!hasProxy) {
    // The assets proxy serves the federated Scalprum modules the headless page
    // renders, so it is required in every environment. It depends only on
    // ASSETS_HOST — never gate it on API_HOST (which is unset in stage/prod and
    // only feeds the dev-only api proxy below).
    if (config.scalprum.assetsHost === 'blank') {
      apiLogger.warning(
        'ASSETS_HOST is not configured — assets proxy will not be created. Set ASSETS_HOST in deployment config.',
      );
      return;
    }
    const assetsProxy = createProxyMiddleware({
      target: config.scalprum.assetsHost,
      pathFilter: (path) => path.startsWith('/apps'),
      secure: false,
      changeOrigin: true,
      autoRewrite: true,
      on: {
        proxyReq: (proxyReq) => {
          if (proxyReq.headersSent) {
            return;
          }
          const strippedHost = config.scalprum.assetsHost.replace(
            /^https?:\/\//,
            '',
          );
          proxyReq.setHeader('Origin', config.scalprum.assetsHost);
          proxyReq.setHeader('Host', strippedHost);
          proxyReq.setHeader('Access-Control-Request-Method', 'GET');
          proxyReq.setHeader('x-forwarded-host', config.scalprum.assetsHost);
          proxyReq.removeHeader(config.AUTHORIZATION_CONTEXT_KEY);
        },
      },
      logger: hpmLogger,
    });
    router.use(assetsProxy);

    if (!config.IS_PRODUCTION && config.scalprum.apiHost === 'blank') {
      apiLogger.warning(
        'API_HOST is not configured — API proxy will not be created. Set API_HOST in deployment config.',
      );
    } else if (!config.IS_PRODUCTION) {
      const apiProxy = createProxyMiddleware({
        target: config.scalprum.apiHost,
        secure: false,
        changeOrigin: true,
        autoRewrite: true,
        pathFilter: (path) =>
          path.startsWith('/api') && !path.includes('crc-pdf-generator'),
        preserveHeaderKeyCase: true,
        on: {
          proxyReq: (proxyReq) => {
            if (proxyReq.headersSent) {
              return;
            }
            const authHeader = proxyReq.getHeader(
              config.AUTHORIZATION_CONTEXT_KEY,
            );

            const strippedHost = config.scalprum.apiHost.replace(
              /^https?:\/\//,
              '',
            );
            proxyReq.setHeader('Origin', config.scalprum.apiHost);
            proxyReq.setHeader('Host', strippedHost);
            proxyReq.setHeader('x-forwarded-host', config.scalprum.apiHost);

            if (authHeader) {
              proxyReq.setHeader(config.AUTHORIZATION_HEADER_KEY, authHeader);
            }
            proxyReq.removeHeader(config.AUTHORIZATION_CONTEXT_KEY);
          },
        },
        logger: hpmLogger,
      });
      router.use(apiProxy);
    }

    hasProxy = true;
  }
}

export function getPdfRequestBody(payload: GeneratePayload): PdfRequestBody {
  const {
    manifestLocation,
    module,
    scope,
    fetchDataParams,
    additionalData,
    importName,
    locale,
  } = payload;
  const uuid = crypto.randomUUID();
  const requestURL = new URL(`http://localhost:${config?.webPort}/puppeteer`);
  requestURL.searchParams.append('manifestLocation', manifestLocation);
  requestURL.searchParams.append('scope', scope);
  requestURL.searchParams.append('module', module);
  if (importName) {
    requestURL.searchParams.append('importName', importName);
  }
  if (fetchDataParams) {
    requestURL.searchParams.append(
      'fetchDataParams',
      JSON.stringify(fetchDataParams),
    );
  }
  if (additionalData) {
    requestURL.searchParams.append(
      'additionalData',
      JSON.stringify(payload.additionalData),
    );
  }
  requestURL.searchParams.append('locale', normalizeLocale(locale));

  return {
    ...payload,
    authCookie: httpContext.get(config.JWT_COOKIE_NAME),
    authHeader:
      httpContext.get(config.AUTHORIZATION_CONTEXT_KEY) ||
      getDevMockToken(config.IS_PRODUCTION),
    refreshToken: httpContext.get(config.REFRESH_TOKEN_CONTEXT_KEY),
    identity: httpContext.get(config?.IDENTITY_HEADER_KEY),
    uuid,
    url: requestURL.toString(),
  };
}

// Middleware that activates on all routes, responsible for rendering the correct
// template/component into html to the requester.
router.get('/puppeteer', (req: PuppeteerBrowserRequest, res, _next) => {
  addProxy();
  const payload = req.query;
  if (!payload) {
    apiLogger.warning('Missing template, using "demo"');
    throw new Error('Missing template metadata!');
  }
  try {
    const configHeaders: string | string[] | undefined =
      req.headers[config?.OPTIONS_HEADER_NAME];
    if (configHeaders) {
      delete req.headers[config?.OPTIONS_HEADER_NAME];
    }

    const HTMLTemplate: string = renderTemplate(payload);
    // Defense-in-depth: restrict what the headless browser page can load/execute.
    const allowedOriginsWithScheme = [...MANIFEST_ALLOWED_ORIGINS]
      .map((host) => `https://${host}`)
      .join(' ');
    res.setHeader(
      'Content-Security-Policy',
      [
        "default-src 'none'",
        `script-src 'self' 'unsafe-inline' ${allowedOriginsWithScheme}`,
        `style-src 'self' 'unsafe-inline' ${allowedOriginsWithScheme}`,
        `img-src 'self' data: blob: ${allowedOriginsWithScheme}`,
        `font-src 'self' data: ${allowedOriginsWithScheme}`,
        `connect-src 'self' ${allowedOriginsWithScheme}`,
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'none'",
      ].join('; '),
    );
    res.send(HTMLTemplate);
  } catch (error) {
    // render error to DOM to retrieve the error content from puppeteer
    const errorString = error instanceof Error ? error.message : String(error);
    apiLogger.error(`Template rendering error: ${errorString}`);
    res.send(
      `<div id="report-error" data-error="${escapeHtml(errorString)}">${escapeHtml(errorString)}</div>` +
        // Mark ready so the generator reads #report-error immediately instead of
        // waiting out the readiness-flag detection (see src/browser/pageReady.ts).
        `<script>window.__PDF_READY__ = true; console.error('[crc-pdf-generator] Template rendering error:', ${safeJsonStringify(errorString)});</script>`,
    );
  }
});

router.get(`${config?.APIPrefix}/v1/hello`, (_req, res) => {
  return res.status(200).send('<h1>Well this works!</h1>');
});

router.post(
  `${config?.APIPrefix}/v2/create`,
  async (req: GenerateHandlerRequest, res) => {
    const collectionId = crypto.randomUUID();
    if (!req.body?.payload) {
      return res.status(400).json({
        error: {
          status: 400,
          statusText: 'Bad Request',
          description: 'Missing payload in request body',
        },
      });
    }
    // for testing purposes
    const requestConfigs = Array.isArray(req.body.payload)
      ? req.body.payload
      : [req.body.payload];

    for (const payload of requestConfigs) {
      const validationError = validatePayload(payload);
      if (validationError) {
        return res.status(400).json({
          error: {
            status: 400,
            statusText: 'Bad Request',
            description: `Invalid field "${validationError.field}": ${validationError.message}`,
          },
        });
      }
    }

    addProxy();

    const configHeaders: string | string[] | undefined =
      req.headers[config?.OPTIONS_HEADER_NAME];
    if (configHeaders) {
      delete req.headers[config?.OPTIONS_HEADER_NAME];
    }

    try {
      const requiredCalls = requestConfigs.length;
      const tokenManager = new TokenManager(
        httpContext.get(config.AUTHORIZATION_CONTEXT_KEY) ||
          getDevMockToken(config.IS_PRODUCTION),
        httpContext.get(config.REFRESH_TOKEN_CONTEXT_KEY),
      );
      const authCookie: string | undefined = httpContext.get(
        config.JWT_COOKIE_NAME,
      );
      if (requiredCalls === 1) {
        const pdfDetails = getPdfRequestBody(requestConfigs[0]);
        apiLogger.debug(`Single call to generator queued for ${collectionId}`);
        pdfCache.setExpectedLength(collectionId, requiredCalls);
        generatePdf(pdfDetails, collectionId, 1, tokenManager, authCookie);
        return res.status(202).send({ statusID: collectionId });
      }
      pdfCache.setExpectedLength(collectionId, requiredCalls);
      apiLogger.debug(`Queueing ${requiredCalls} for ${collectionId}`);
      for (let x = 0; x < Number(requiredCalls); x++) {
        const pdfDetails = getPdfRequestBody(requestConfigs[x]);
        generatePdf(pdfDetails, collectionId, x + 1, tokenManager, authCookie);
      }

      logSecurityEvent({
        action: 'CREATE',
        resource_type: 'pdf_collection',
        resource_id: collectionId,
        outcome: 'success',
        principal: getPrincipalFromContext(),
      });
      return res.status(202).send({ statusID: collectionId });
    } catch (error: unknown) {
      // Only return a 500 error. 400's will be served by the status endpoint.
      // We cannot validate a payload's parameters until the browser is running
      const errorMsg = error instanceof Error ? error.message : String(error);
      apiLogger.error(`Internal Server error: ${errorMsg}`);
      pdfCache.invalidateCollection(collectionId, errorMsg);
      logSecurityEvent(
        {
          action: 'CREATE',
          resource_type: 'pdf_collection',
          resource_id: collectionId,
          outcome: 'failure',
          principal: getPrincipalFromContext(),
        },
        `Internal server error: ${errorMsg}`,
      );
      res.status(500).send({
        error: {
          status: 500,
          statusText: 'Internal server error',
          description: errorMsg,
        },
      });
    }
  },
);

router.get(
  `${config?.APIPrefix}/v2/status/:statusID`,
  async (req: Request, res) => {
    const ID = req.params.statusID;
    await pdfCache.verifyCollection(ID);
    try {
      const status = pdfCache.getCollection(ID);
      apiLogger.debug(JSON.stringify(status));
      if (!status) {
        return res.status(404).send({
          error: {
            status: 404,
            statusText:
              'PDF status could not be determined; Please check the ID',
            description: `No PDF status found for ${ID}`,
          },
        });
      }

      if (status.status === PdfStatus.Failed) {
        const errorDetail =
          status.error ||
          status.components.find((c) => c.error)?.error ||
          'Unknown error during PDF generation';
        apiLogger.error(
          `PDF generation failed for ${ID}: ${JSON.stringify(errorDetail)}`,
        );
        return res.status(500).send({
          status,
          error: {
            status: 500,
            statusText: 'PDF generation failed',
            description:
              typeof errorDetail === 'string'
                ? errorDetail
                : JSON.stringify(errorDetail),
          },
        });
      }

      return res.status(200).send({ status });
    } catch (error) {
      return res.status(400).send({
        error: {
          status: 400,
          statusText: 'PDF status could not be determined',
          description: `Error: ${error}`,
        },
      });
    }
  },
);

router.get(
  `${config?.APIPrefix}/v2/download/:ID`,
  async (req: Request, res) => {
    const ID = req.params.ID;
    try {
      apiLogger.debug(ID);
      const pdfReadable = await store.downloadPDF(ID);
      if (pdfReadable === undefined) {
        logSecurityEvent(
          {
            action: 'READ',
            resource_type: 'pdf_document',
            resource_id: ID,
            outcome: 'failure',
            principal: getPrincipalFromContext(),
          },
          'PDF not found',
        );
        return res.status(404).send({
          error: {
            status: 404,
            statusText: `No PDF found; Please check the status of this ID`,
            description: `No PDF found for ${ID}`,
          },
        });
      }
      logSecurityEvent({
        action: 'READ',
        resource_type: 'pdf_document',
        resource_id: ID,
        outcome: 'success',
        principal: getPrincipalFromContext(),
      });
      res.setHeader('Content-Disposition', `inline; filename="${ID}.pdf"`);
      res.setHeader('Content-Type', 'application/pdf');
      pdfReadable.pipe(res);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      logSecurityEvent(
        {
          action: 'READ',
          resource_type: 'pdf_document',
          resource_id: ID,
          outcome: 'failure',
          principal: getPrincipalFromContext(),
        },
        `Error: ${message}`,
      );
      res.status(500).send({
        error: {
          status: 500,
          statusText: 'PDF download failed',
          description: message,
        },
      });
    }
  },
);

router.post(
  `${config?.APIPrefix}/v1/generate`,
  async (_req: GenerateHandlerRequest, res) => {
    res.status(400).send('This endpoint is deprecated. Please use /v2/create');
  },
);

router.get(`/preview`, async (req: PreviewHandlerRequest, res) => {
  const validationError = validatePayload(req.query);
  if (validationError) {
    return res.status(400).json({
      error: {
        status: 400,
        statusText: 'Bad Request',
        description: `Invalid field "${validationError.field}": ${validationError.message}`,
      },
    });
  }
  addProxy();
  const locale = normalizeLocale(req.query.locale);
  const pdfUrl = new URL(`http://localhost:${config?.webPort}/puppeteer`);
  pdfUrl.searchParams.append('manifestLocation', req.query.manifestLocation);
  pdfUrl.searchParams.append('scope', req.query.scope);
  pdfUrl.searchParams.append('module', req.query.module);
  pdfUrl.searchParams.append(
    'identity',
    httpContext.get(config?.IDENTITY_HEADER_KEY) as string,
  );
  if (req.query.importName) {
    pdfUrl.searchParams.append('importName', req.query.importName);
  }
  if (req.query.fetchDataParams) {
    pdfUrl.searchParams.append(
      'fetchDataParams',
      JSON.stringify(req.query.fetchDataParams),
    );
  }
  pdfUrl.searchParams.append('locale', locale);

  try {
    const pdfBuffer = await previewPdf(pdfUrl.toString(), locale);
    res.set('Content-Type', 'application/pdf');
    res.status(200).send(Buffer.from(pdfBuffer.buffer));
  } catch (error: unknown) {
    if (error instanceof Error) {
      // error.code is not part of the Error definition for TS inside of Node. Choices: delete the usage of code, or, force a new definition.
      apiLogger.error(formatLogError(error));
      // res.status((error.code as number) || 500).send(error.message);
      res.status(500).send(error.message); // only here as example, we don't want to force a 500 every time.
    }
  }
});

router.get('/healthz', (_req, res, _next) => {
  return res.status(200).send('Build assets available');
});

router.get(`${config?.APIPrefix}/v1/openapi.json`, (_req, res, _next) => {
  fs.readFile('./docs/openapi.json', 'utf8', (err, data) => {
    if (err) {
      apiLogger.error(`OpenAPI spec read error: ${formatLogError(err)}`);
      return res
        .status(500)
        .send(
          `An error occurred while fetching the OpenAPI spec : ${err.message}`,
        );
    } else {
      return res.json(JSON.parse(data));
    }
  });
});

export default router;
