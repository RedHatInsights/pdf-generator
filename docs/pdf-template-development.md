# PDF Template development

## Prerequisites

[**All used APIs were integrated with PDF generator**](./API-integration.md)

[**Local development setup**](local-development-setup.md)

## Data fetching

Because the API works differently inside OpenShift cluster, the data fetching for the PDF templates is slightly abnormal compared to usual frontend development.

### Fetching data from within components

This is forbidden. the PDF generator can't reliably intercept and adjust according to the internal cluster network requirements. Any async requests made from the components are not supported and we do not guarantee he success of such requests.

### Fetching data from external API

Currently, only fetching data from the HCC internal OpenShift cluster is supported (APIs only hosted at console.redhat.com or it stage equivalent.).

Support for external APIs will follow.

### Defining async requests

The following types are included in the [frontend-components/types](https://github.com/RedHatInsights/frontend-components/tree/master/packages/types) package.
Import them and implement your requests as needed for your API. You can find a working example in the [Landing page's PDF module](https://github.com/RedHatInsights/landing-page-frontend/blob/master/src/moduleEntries/PdfEntry.tsx)

In the exposed PDF module define and export `fetchData` function. The name must match to correctly implement the interface.

```ts

import { AsyncState, CreateAxiosRequest, FetchData } from '@redhat-cloud-services/types';

export const fetchData: FetchData = async (createAsyncRequest: CreateAxiosRequest) => {
  // async implementation
};

```

*service*

Name of the API service. For example `chrome-service` or `ros-backend`. The service names are matching the clowder names.

This argument is used to determine what service should be used within the cluster.

*config*

The configuration of your service. It uses the axios (v1) configuration object. The `method` and `url` attributes are mandatory. The `url` has to be just a `pathname` **without a host**!

```js
  const requestWithAuth = createAsyncRequest('chrome-service', {
    method: 'GET',
    url: '/api/chrome-service/v1/user',
  });
```

#### Sample fetch data implementation

There can be asy many calls required in any order required. The PDF generator will use the return value as an input for the PDF template.

```ts
import {
  AsyncState,
  CreateAxiosRequest,
  FetchData,
} from '@redhat-cloud-services/types';

export const fetchData: FetchData = async (createAsyncRequest: CreateAsyncRequest) => {
  const requestGenerated = createAsyncRequest('chrome-service', {
    method: 'GET',
    url: '/api/chrome-service/v1/static/beta/stage/services/services-generated.json',
  });
  const requestStatic = createAsyncRequest('chrome-service', {
    method: 'GET',
    url: '/api/chrome-service/v1/static/beta/stage/services/services.json',
  });

  const requestWithAuth = createAsyncRequest('chrome-service', {
    method: 'GET',
    url: '/api/chrome-service/v1/user',
  });

  const data = await Promise.all([
    requestGenerated,
    requestStatic,
    requestWithAuth,
  ]);
  return data;
};

```

### Unwrapping the AxiosResponse

By default axios wraps any returned payload to object

```js
const response = {
  data: {
    // actual API response
  }
}
```

This means that by default data has to be accessed as response.data.

The `createAsyncRequest` **unwraps the response object**! Only the actual API response object is resolved by the returned promise.

### Splitting API requests

> NOTE: This part is critical to prevent the service crashes due to lack of resources. PDF generation is vert resource intensive and scales exponentially with the number of pages!

The `fetchData` function receives a `options` object as a second argument. This argument is used to re-use the same template with different inputs.

For example, if a table with 1000 entries is supposed to be rendered, it is recommended to split the PDF rendering into multiple tasks. Somewhere between 5 - 10 in this case. The number of tasks depends entirely on the visual complexity of the PDF.

```ts
type FetchData = (
  createAsyncRequest: CreateAxiosRequest,
  options: Record<string, any>
) => Promise<any>;
```

> NOTE the docs skips ahead in the following section, but it is critical the PDF splitting is understood. Some interaction with the API is explained later.

#### Splitting one PDF into multiple tasks

To prevent resource issues, PDF generator can split a generating task, run them in sequence, and then merge individual PDFs into a single document.

This way we can limit the complexity and resource usage and deliver the best result. However, the splitting hsa to be configured by the developers integrating with PDF generator. Each PDF is different, each API is different. Offloading the responsibility to template developers is critical to provide generic solution that can cover most use cases without the necessity of changing the data source (service API).

To leverage PDF splitting, request the PDF generator to generate multiple PDFs (using the same or different PDF template) and customize the data fetching inputs.

The example below has a sample payload. It has a separate template for initial PDF page, summary PDF page, and it re-uses a single template to "paginate" templates tat require large sum of data. It reflects for example paginated tabular. 

```js
// request payload:

const body = {
  // each entry in the array is one PDF task
  payload: [{
    manifestLocation: "/apps/landing/fed-mods.json",
    scope: "landing",
    module: "./IntroPage",
  }, {
    manifestLocation: "/apps/landing/fed-mods.json",
    scope: "landing",
    module: "./PdfEntry",
    // This object will make to the `fetchData` function as a second `options` argument
    fetchDataParams: {
      limit: 50,
      offset: 0
    }
  }, {
    manifestLocation: "/apps/landing/fed-mods.json",
    scope: "landing",
    module: "./PdfEntry",
    fetchDataParams: {
      limit: 50,
      offset: 50
    }
  }, {
    manifestLocation: "/apps/landing/fed-mods.json",
    scope: "landing",
    module: "./PdfEntry",
    fetchDataParams: {
      limit: 50,
      offset: 100
    }
  }, {
    manifestLocation: "/apps/landing/fed-mods.json",
    scope: "landing",
    module: "./PdfEntry",
    fetchDataParams: {
      limit: 50,
      offset: 150
    }
  }, {
    manifestLocation: "/apps/landing/fed-mods.json",
    scope: "landing",
    module: "./SummaryPage",
  }]
}
```

The `fetchData` function for the `./PdfEntry` then can consume the parameters accordingly:

```ts
export const fetchData: FetchData = async (createAsyncRequest, options) => {
  const paginatedData = await createAsyncRequest('chrome-service', {
    method: 'GET',
    url: '/api/chrome-service/v1/fake-tabular-data',
    params: {
      // set pagination query params to the request
      limit: options.limit,
      offset: options.offset,
    },
  });

  return paginatedData
};
```

The template itself will then only receive the **paginated** data. Some unusual values (offset 54) might be required to achieve the best visual results. Nevertheless, it should be possible to programmatically generate such splitting based on the number entries in the response for example.

### What if large PDFs are not split?

If a large PDFs are not split, the service will be degraded. Any requests that will bring down the PDF service will be disabled and prohibited from integrating until the scaling issues are resolved (PDFs generation tasks are split into multiple).

## PDF Template layout

The templates for the PDF are simple React components. Why we use React and not plain HTML/CSS with some templating system such as Mustache?

The limitation is the design system which does not provide HTML/CSS binding for some components (primarily charts). This means using React for the PDF generation is the only option.

### Preparing template

In the exposed PDF module define and add a React component as a default export:

```TSX
const PDFTemplate = () => {
  return (
    <div>
      ...
    </div>
  )
}

export default PDFTemplate;

```

Don't forget to expose the template in your module federation settings. Read more in the [**Local development setup**](local-development-setup.md).

The template receives a prop which **contains the data from your `fetchData` export**!

```TSX
const PDFTemplate = ({ asyncData }) => {
  const { data } = asyncData
  return (
    <div>
      {/** use the data */}
      {data.map((entry) => ...)}
    </div>
  )
}

export default PDFTemplate;

```

The component will not render until the fetch promise is resolved. No need to handle loading or error states.

If the promise or the component rendering fails, the whole PDF generation process fails.

Feel free to add any static elements to the template to comply with the requirements. Any valid React component is accepted. CSS is supported and properly scoped.

Only restriction is the usage of data fetching from inside the PDF template.

### Additional Data

If your template requires additional data, you can either:
- Import the object into the template file.
- Pass it through the requestPDF function with the `additionalData` prop.

```TSX
const PDFTemplate = ({ asyncData, additionalData }) => {
  const { data } = asyncData
  const { additionalData } = additionalData
  return (
    <div>
      {/** use the data */}
      {data.map((entry) => ...)}
      {additionalData}
    </div>
  )
}

export default PDFTemplate;

```

### Print layout

The generator lays your template out for print from the start: print media, with the viewport set to the printable area (A4 minus the page margins). That is 794x1015 for a portrait page and 1123x686 for landscape.

Laying the page out for a screen first would make Chrome restyle and lay out the whole document a second time when it prints, which is most of the print cost on large reports.

The PDF is the same either way unless the template sizes itself in JavaScript: reading `window.innerWidth`, `window.innerHeight` or an element's measured size, using responsive charts or anything else driven by a resize observer, or branching on `matchMedia`. Such code sees the printable area. `window.customPuppeteerParams` is unchanged.

If your template depends on the old 1108x680 screen viewport, opt out in `additionalData`:

```js
additionalData: {
  printLayout: false,
}
```

### Static render

The generator builds your template once off-screen, copies the finished elements into the page and unmounts it. React creates the elements exactly as it does when it mounts the template, but none of your components stay alive while the report prints, which is a large part of the render time and memory of a report with thousands of table cells.

Only the first render is printed. Anything that happens after it (an effect, a timer, a request, a state update) is not included, and the copy has no event handlers. Render everything from `asyncData` and `additionalData`.

The template renders on its own, so it only sees context from providers it renders itself, and the react-intl context described under [Localization](#localization). Code that measures the page sees an off-screen tree, and the contents of a `canvas` are not copied.

The template is mounted on the page as before if it throws, renders nothing, or is still showing a placeholder marked with `data-pdf-loading`.

If your template depends on something that happens after its first render, such as a lazy-loaded part or a chart that measures itself, opt out in `additionalData`:

```js
additionalData: {
  staticRender: false,
}
```

### Table cells

PatternFly positions every table cell (`position: relative`), and Chrome prints each positioned box as its own layer. On large tables that is most of the print time, so the generator leaves body cells of PatternFly tables unpositioned.

Nothing changes unless a cell holds an absolutely positioned child. If one of yours does, set `position: 'relative'` on that cell's `style`.

## Localization

Every request has a `locale`: `en`, `fr`, `ja`, `ko` or `zh-CN`. `chrome.requestPdf` sends the console language, and a `locale` you set on the payload yourself wins. Any other value renders in English.

A template that does nothing about it renders exactly as before.

### Translating a template

The generator wraps your template in a react-intl `IntlProvider` for the locale, so `useIntl`, `FormattedMessage`, `FormattedDate` and the rest work as they do in your app. Supply the translations with a `loadMessages` export next to `fetchData`:

```ts
export const loadMessages = (locale: string) =>
  import(`../locales/${locale.toLowerCase()}.json`).then((catalog) => catalog.default);
```

`loadMessages` is called with a locale other than `en`, at the same time as `fetchData` and before the template renders. It resolves to an object of messages keyed by id.

The report always renders. If `loadMessages` is missing, fails or takes longer than five seconds, every message shows its `defaultMessage`, and so does a single message that is missing from the catalog. Dates and numbers formatted with `FormattedDate`, `FormattedNumber` or the `intl.format*` functions follow the locale either way.

Do not load the messages in a provider of your own. A provider that loads its catalog in an effect renders English first, and with [static render](#static-render) the first render is the one that is printed.

### Without react-intl

The template also receives the locale as a prop:

```TSX
const PDFTemplate = ({ asyncData, locale }) => (
  <p>{new Intl.DateTimeFormat(locale, { dateStyle: 'long' }).format(asyncData.data.created)}</p>
)
```

Read the locale from this prop or from `useIntl().locale`. There is no Chrome on the PDF page, so `useChrome()` does not have it.
