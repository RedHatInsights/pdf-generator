const { glob } = require('glob');

/**
 * Find the Chrome headless shell installed in the production image.
 *
 * @returns {string}
 */
function getChromiumExecutablePath() {
  const home = process.env.HOME || '/root';
  const paths = glob.sync(
    `${home}/.cache/puppeteer/chrome-headless-shell/*/chrome-headless-shell-linux64/chrome-headless-shell`,
  );
  if (paths.length > 0) {
    return paths[0];
  } else {
    throw new Error('unable to locate chromium executable');
  }
}

module.exports = { getChromiumExecutablePath };
