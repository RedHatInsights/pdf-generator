import { Cluster } from 'puppeteer-cluster';
import config from '../common/config';
import { BROWSER_TIMEOUT } from '../common/constants';
import { CHROMIUM_PATH } from '../browser/helpers';
import { apiLogger } from '../common/logging';
import { handleTaskError } from './handleTaskError';
import { getPuppeteerOptions } from '../common/browserClusterOptions';

export const GetPupCluster = async () => {
  const CONCURRENCY_DEFAULT = 2;
  const concurrency =
    Number(process.env.MAX_CONCURRENCY) || CONCURRENCY_DEFAULT;
  apiLogger.debug(`Starting cluster with ${concurrency} workers`);
  const cluster = await Cluster.launch({
    concurrency: Cluster.CONCURRENCY_CONTEXT,
    maxConcurrency: concurrency,
    // If a queued task fails, how many times will it retry before returning an error
    retryLimit: 2,
    timeout: BROWSER_TIMEOUT,
    puppeteerOptions: getPuppeteerOptions({
      isProduction: config?.IS_PRODUCTION,
      executablePath: CHROMIUM_PATH,
    }),
  });

  cluster.on('taskerror', handleTaskError);

  return cluster;
};

export const cluster = await GetPupCluster();
