const BROWSER_TIMEOUT = 120_000;

const BROWSER_ARGS = [
  '--no-sandbox',
  '--disable-gpu',
  '--no-zygote',
  '--no-first-run',
  '--disable-dev-shm-usage',
  '--mute-audio',
  "--proxy-server='direct://'",
  '--proxy-bypass-list=*',
];

/**
 * @param {{ isProduction: boolean | undefined, executablePath?: string }} options
 * @returns {import('puppeteer').LaunchOptions}
 */
const getPuppeteerOptions = ({ isProduction, executablePath }) => ({
  headless: 'shell',
  timeout: BROWSER_TIMEOUT,
  ...(isProduction ? { executablePath } : {}),
  args: [...BROWSER_ARGS],
});

module.exports = { BROWSER_TIMEOUT, getPuppeteerOptions };
