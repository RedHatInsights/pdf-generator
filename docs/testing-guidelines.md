# Testing Guidelines

## Framework

- **Jest** with `ts-jest` preset (`ts-jest/presets/js-with-ts`).
- Config: `jest.config.js`. Test timeout: 30 seconds.
- CSS/SCSS imports are mocked via `identity-obj-proxy`.
- `pdf-merger-js` is excluded from `transformIgnorePatterns` to enable ESM transform.

## Commands

- Run all tests: `npm test`
- Run specific test: `npm test -- --testPathPattern=<pattern>`
- Lint: `npm run lint`
- Lint with fixes: `npm run lint:fix`
- Circular dependency check: `npm run circular`
- Run the Chrome/PDF smoke test: `npm run smoke:chrome`

## Chrome Smoke Test

`npm run smoke:chrome` launches the same `puppeteer-cluster` browser mode and
Chrome arguments used by the service. It renders a self-contained page, creates
a PDF, and checks that the PDF can be parsed and contains one page. The script
uses `CHROMIUM_PATH` when set. In production mode it uses the same
`getChromiumExecutablePath()` resolver as the service; outside production it
uses Puppeteer's installed `chrome-headless-shell`.

The runtime image includes the script for execution with the image's Chrome
installation and production UID 1001. The check covers Chromium startup,
cluster task execution, page rendering, PDF printing, and cleanup. It does not
exercise report APIs, identity, S3, or Kafka. The current shared Konflux
pipeline does not invoke this script yet; it needs a post-build task to run it
against the image it just built.

## Test File Location

- Tests are co-located with source files using the `.spec.ts` suffix.
- Existing test files:
  - `src/server/routes/routes.spec.ts` — route handler tests
  - `src/common/kafka.spec.ts` — Kafka client tests
  - `src/common/pdfCache.spec.ts` — PDF cache logic tests
  - `src/common/store/objectStore.impl.spec.ts` — S3 object store tests

## Mocking Patterns

- Use `jest.mock()` for module-level mocks. Common mocks include:
  - `puppeteer-cluster` — mock `Cluster.launch()` and the page object
  - `../common/config` — mock config values
  - `../common/kafka` — mock `produceMessage` to avoid real Kafka connections
  - `../common/store` — mock S3 upload/download
- The `jest.setup.ts` file runs before tests — sets `process.env.ACG_CONFIG = 'fixtures/stage.json'` to enable Clowder config loading in test mode.
- When mocking async functions, always use `jest.fn().mockResolvedValue()` or `jest.fn().mockRejectedValue()`.

## Writing New Tests

- Always co-locate tests next to the module: `src/foo/bar.ts` → `src/foo/bar.spec.ts`.
- Test both success and error paths. The PDF generation pipeline has many failure modes (page load errors, render errors, S3 upload failures, Kafka failures).
- For route handler tests, use supertest or mock `Request`/`Response` objects.
- Do not leave empty `afterEach` blocks — remove scaffolding.
- Use `JSON.stringify(errorString)` not `JSON.stringify(error)` when testing error serialization — `Error` objects have non-enumerable properties.

## Coverage

- No formal coverage threshold is configured.
- Key areas needing coverage: `clusterTask.ts` (PDF generation), `pdfCache.ts` (cache state machine), `routes.ts` (API endpoints), `kafka.ts` (message handling).
