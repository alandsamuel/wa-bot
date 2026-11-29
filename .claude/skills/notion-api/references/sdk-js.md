# @notionhq/client (JavaScript SDK)

Source: github.com/makenotion/notion-sdk-js README and Releases (v5.25.2–v5.32.0 reviewed; v5.0.0 notes not located).

## Install / requirements

`npm i @notionhq/client` (pnpm equivalent). **Node ≥ 22** from v5.30.0 (breaking). TypeScript ≥ 5.9 optional.

## Client

```js
const { Client, LogLevel } = require('@notionhq/client');
const notion = new Client({
  auth: process.env.NOTION_TOKEN,
  notionVersion: '2026-03-11',      // SDK default is 2025-09-03
  timeoutMs: 60000,
  logLevel: LogLevel.WARN,           // DEBUG also logs response bodies
  retry: { maxRetries: 2, initialRetryDelayMs: 1000, maxRetryDelayMs: 60000 }, // or retry: false
});
```

Other options: `baseUrl`, `logger`, `agent` (proxy), custom `fetch`, `dangerouslyAllowBrowser` (tokens are blocked in browsers by default since 5.27). `auth` can also be passed per call.

## Calling convention

Namespaces camelCase, one object argument with snake_case keys: `notion.dataSources.query({ data_source_id, ... })`, `notion.pages.create`, `notion.pages.update`, `notion.pages.retrieve`, `notion.pages.retrieveMarkdown`, `notion.blocks.children.list|append`, `notion.blocks.update`, `notion.search`, `notion.comments.create|retrieve`, `notion.users.list`, `notion.databases.retrieve`, `notion.dataSources.retrieve|update`. Escape hatch: `notion.request({ path, method, body })`.

Note: in v5 the legacy `notion.databases.query` (database_id) is the pre-2025-09-03 model. Use `dataSources.query` with a `data_source_id`.

## Pagination helpers

```js
const { iteratePaginatedAPI, collectPaginatedAPI, iterateAllDataSourceRows, collectAllDataSourceRows } = require('@notionhq/client');
for await (const block of iteratePaginatedAPI(notion.blocks.children.list, { block_id })) {}
const all = await collectPaginatedAPI(notion.dataSources.query, { data_source_id });
// Beyond the 10,000-row query cap (partitions on created_time):
for await (const row of iterateAllDataSourceRows(notion, { data_source_id })) {}
```

## Type guards

`isFullPage`, `isFullBlock`, `isFullDataSource`, `isFullPageOrDataSource`, `isFullUser`, `isFullComment` — query/search results may be partial objects (no `properties`); narrow before reading.

## Errors

```js
const { APIErrorCode, ClientErrorCode, isNotionClientError } = require('@notionhq/client');
if (isNotionClientError(e)) { e.code /* APIErrorCode.* or ClientErrorCode.RequestTimeout */ }
```

## Retries

Auto: 429 and 529 always; 500 and 503 only for GET/DELETE; honors `Retry-After` (seconds or HTTP date), capped at 60 s. Never retries 502/504 or writes on 5xx.

## Version/changelog notes

- 2025-09-03 (SDK v5.0.0+): databases split into data sources; `dataSources.*` methods added.
- 2026-03-11: `position` replaces `after` for append; `in_trash` replaces `archived`; `meeting_notes` replaces `transcription`.
- 5.27: browser tokens blocked by default. 5.28: status property config has required read-only `default_option`. 5.29: `show_data_source_title` required on database responses; `notifications.mode` and `filter_properties` on search. 5.30: **Node 22+ required**. 5.31: Markdown v1 deprecated (`markdown_version: "v2"`). 5.32: `insert_content.after` deprecated → `position: { type: "after_content", anchor }`.
