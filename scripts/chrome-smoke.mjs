import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const puppeteer = require('puppeteer');
const { Cluster } = require('puppeteer-cluster');
const { PDFDocument } = require('pdf-lib');
const {
  getChromiumExecutablePath,
} = require('../src/common/chromiumExecutablePath.js');
const {
  BROWSER_TIMEOUT,
  getPuppeteerOptions,
} = require('../src/common/browserClusterOptions.js');

const executablePath =
  process.env.CHROMIUM_PATH ||
  (process.env.NODE_ENV === 'production'
    ? getChromiumExecutablePath()
    : await puppeteer.executablePath({ headless: 'shell' }));

const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <title>PDF Generator Chrome smoke test</title>
  </head>
  <body>
    <main>PDF Generator Chrome smoke test</main>
  </body>
</html>`;

async function main() {
  const cluster = await Cluster.launch({
    concurrency: Cluster.CONCURRENCY_CONTEXT,
    maxConcurrency: 1,
    retryLimit: 0,
    timeout: BROWSER_TIMEOUT,
    puppeteerOptions: getPuppeteerOptions({
      isProduction: true,
      executablePath,
    }),
  });

  try {
    const pageCount = await cluster.execute(async ({ page }) => {
      try {
        await page.setViewport({ width: 794, height: 1123 });
        await page.setContent(html, {
          waitUntil: 'load',
          timeout: BROWSER_TIMEOUT,
        });

        const renderedText = await page.$eval(
          'main',
          (element) => element.textContent?.trim(),
        );
        if (renderedText !== 'PDF Generator Chrome smoke test') {
          throw new Error('Smoke-test page content did not render as expected');
        }

        const pdfBytes = Buffer.from(
          await page.pdf({ format: 'A4', printBackground: true }),
        );
        if (
          pdfBytes.length < 100 ||
          !pdfBytes.subarray(0, 5).equals(Buffer.from('%PDF-'))
        ) {
          throw new Error('Chromium returned an invalid or empty PDF');
        }

        const document = await PDFDocument.load(pdfBytes);
        return document.getPageCount();
      } finally {
        await page.close();
      }
    });

    if (pageCount !== 1) {
      throw new Error(`Expected a one-page PDF, got ${pageCount} pages`);
    }

    console.info(`Chrome smoke test passed (${executablePath})`);
  } finally {
    await cluster.close();
  }
}

main().catch((error) => {
  console.error('Chrome smoke test failed:', error);
  process.exitCode = 1;
});
