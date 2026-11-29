---
name: notion-api
description: Reference for the Notion API and the official JavaScript SDK (@notionhq/client v5, API versions 2025-09-03 / 2026-03-11). Use when writing, reviewing, or debugging code that reads or writes Notion — querying data sources, creating or updating pages, property value shapes, filters and sorts, blocks, search, comments, pagination, rate limits, and error handling. Also use when a Notion call returns object_not_found, validation_error, or rate_limited, or when migrating from databases to data sources.
---

# Notion API

Verified against developers.notion.com and the `makenotion/notion-sdk-js` releases on 2026-11-29. Notion changes this API; when something here conflicts with a live error message or the official docs, trust the docs and say so.

## Core model (read this first)

- Base URL `https://api.notion.com`, paths `/v1/...`. Headers on every call: `Authorization: Bearer <token>`, `Notion-Version: <version>`, `Content-Type: application/json`.
- **Versions:** reference docs list `2026-03-11` as latest. The JS SDK defaults to `2025-09-03`. A missing header → 400 `missing_version`. Pin explicitly: `new Client({ auth, notionVersion: '2026-03-11' })`.
- **Database ≠ data source** (since 2025-09-03). A *database* is a container; it holds one or more *data sources*, and the data source holds the schema and rows. IDs are **not interchangeable**. Rows are queried and schemas edited through `data_source_id`.
  - Find it: `GET /v1/databases/{database_id}` → `data_sources: [{ id, name }]`, or in the app: database settings → Manage data sources → Copy data source ID.
  - Creating a page: parent `{ "type": "data_source_id", "data_source_id": "..." }` (preferred). `database_id` parents still exist but break once a database has more than one data source.
- **Access:** an integration only sees pages/databases that were explicitly shared with it (page ••• → Connections → add). Unshared and nonexistent both return **404 `object_not_found`**.
- Property names are case- and whitespace-sensitive (`"Arrived ?"` has a space and `?`). Title property is always type `title` (id `title`), exactly one per data source.

## Endpoint cheat sheet

| Task | Call | SDK v5 |
| --- | --- | --- |
| Query rows | `POST /v1/data_sources/{id}/query` | `notion.dataSources.query({ data_source_id, filter, sorts, start_cursor, page_size })` |
| Get schema | `GET /v1/data_sources/{id}` | `notion.dataSources.retrieve({ data_source_id })` |
| Edit schema | `PATCH /v1/data_sources/{id}` (`properties`: add/rename/`null`=remove) | `notion.dataSources.update(...)` |
| Get database → data source ids | `GET /v1/databases/{id}` | `notion.databases.retrieve({ database_id })` |
| Create page / row | `POST /v1/pages` | `notion.pages.create({ parent, properties, children? })` |
| Update / trash page | `PATCH /v1/pages/{id}` (`properties`, `in_trash`, `icon`, `cover`, `erase_content`) | `notion.pages.update(...)` |
| Read page | `GET /v1/pages/{id}` | `notion.pages.retrieve({ page_id })` |
| Read block children | `GET /v1/blocks/{id}/children` | `notion.blocks.children.list(...)` |
| Append blocks | `PATCH /v1/blocks/{id}/children` (≤100 children, `position`) | `notion.blocks.children.append(...)` |
| Search | `POST /v1/search` | `notion.search({ query, filter, sort })` |
| Comment | `POST /v1/comments` | `notion.comments.create(...)` |
| Any other endpoint | — | `notion.request({ path, method, body })` |

SDK names confirmed in the README: `dataSources.query`, `pages.create`, `pages.retrieveMarkdown`, `blocks.children.list/append`, `search`, `comments.create/retrieve`, `users.list`, `request`. The others (`dataSources.retrieve/update`, `pages.update/retrieve`, `databases.retrieve`) follow the same convention but were not individually confirmed — check the installed package's types if one is missing.

Query is **POST** in the current reference (the 2025-09-03 upgrade guide's prose shows PATCH; follow the reference/SDK).

## Minimal working patterns (JS, CommonJS)

```js
const { Client, iteratePaginatedAPI, isFullPage } = require('@notionhq/client');
const notion = new Client({ auth: process.env.NOTION_TOKEN });

// Query with filter + sort, all pages
const rows = [];
for await (const page of iteratePaginatedAPI(notion.dataSources.query, {
  data_source_id: DS_ID,
  filter: { and: [
    { property: 'Date', date: { on_or_after: '2026-11-01' } },
    { property: 'Category', select: { equals: 'Food' } },
  ] },
  sorts: [{ property: 'Date', direction: 'descending' }],
})) { if (isFullPage(page)) rows.push(page); }

// Create a row
await notion.pages.create({
  parent: { type: 'data_source_id', data_source_id: DS_ID },
  properties: {
    Name: { title: [{ text: { content: 'Nasi padang' } }] },
    Amount: { number: 20000 },
    Category: { select: { name: 'Food' } },
    Date: { date: { start: '2026-11-29' } },
  },
});

// Update / trash
await notion.pages.update({ page_id, properties: { Amount: { number: 25000 } } });
await notion.pages.update({ page_id, in_trash: true });
```

## Rules that cause the most bugs

1. **Arrays replace, never append.** Updating `multi_select`, `relation`, `people`, `files`, `title`, `rich_text` overwrites the whole value. Read, merge, write.
2. **Write shapes differ from read shapes.** Write `select: { name }`; reads return `{ id, name, color }`. Read rich text via `?.[0]?.plain_text` (or `.text.content`) and guard empty arrays — an empty title is `[]`.
3. **Read-only property types** cannot be written: `formula`, `rollup`, `created_time`, `created_by`, `last_edited_time`, `last_edited_by`, `unique_id`, `button`. Writing them → 400 `validation_error`. (Formula/rollup columns like a computed "Pelunas" must be omitted on create.)
4. **Pagination is mandatory.** One response ≤ 100 items, and may return fewer than `page_size` while `has_more` is still true. Loop on `next_cursor` or use `iteratePaginatedAPI` / `collectPaginatedAPI`. Keep filters/sorts identical across pages.
5. **A query returns at most 10,000 rows.** Past that, `has_more` is false and pages carry `request_status.incomplete_reason: "query_result_limit_reached"`. Partition by `created_time` windows (or SDK `iterateAllDataSourceRows`).
6. **Dates:** `date.start` is ISO 8601; date-only (`2026-11-29`) has no time. No offset → treated as UTC. Use `time_zone` (IANA) only with offset-free times. Filter comparisons are millisecond-precise, so for "all of a day" use `on_or_after` start-of-day AND `on_or_before` end-of-day in the intended zone.
7. **Select/multi_select names** may not contain commas. Writing an unknown name creates the option; `status` options cannot be created from a page write.
8. **Limits per request:** `text.content` 2000 chars, any rich-text/block array 100, URL 2000, email/phone 200, relation/people/multi_select 100, payload 1000 blocks / 500 KB. Exceeding → 400 `validation_error`.
9. **Rate limit:** ~3 req/s average per connection on most plans (180/min; 600/min Business/Enterprise), ~3/s for data-source queries specifically, plus a shared per-workspace limit. 429 → honor `Retry-After`. The SDK auto-retries 429/529 (and 500/503 for GET/DELETE) with `retry: { maxRetries: 2 }` by default; it does **not** retry writes on 5xx — a write that returned 503 may have succeeded, check `additional_data.retry_guidance` / `committed_resource_id` before repeating.
10. **Node:** `@notionhq/client` ≥ 5.30 requires Node 22+.

## Error handling

```js
const { APIErrorCode, isNotionClientError } = require('@notionhq/client');
try { await notion.pages.create(args); }
catch (e) {
  if (isNotionClientError(e) && e.code === APIErrorCode.ObjectNotFound) { /* not shared / wrong id */ }
  else if (e.code === APIErrorCode.ValidationError) { /* bad property name/shape — e.message names it */ }
  else throw e;
}
```

Quick map: 400 `validation_error` (bad shape / limits / unknown property) · 401 `unauthorized` (bad token) · 403 `restricted_resource` (missing capability, e.g. insert/read content or comments) · 404 `object_not_found` (wrong id **or not shared with the integration**) · 409 `conflict_error` · 429 `rate_limited` · 500/502/503/504/529 transient. Full table: `references/limits-and-errors.md`.

## References (load only what you need)

- `references/filters-and-sorts.md` — every filter condition per property type, compound filters, date shortcuts, sort shapes.
- `references/property-values.md` — JSON to write and read each property type, clearing values, schema (property config) shapes for creating/editing data sources.
- `references/blocks-search-comments.md` — block types and write rules, append `position`, search filter/sort, comments, users, auth/OAuth, rich text objects.
- `references/limits-and-errors.md` — rate limits, retry policy, size limits, status/error codes.
- `references/sdk-js.md` — client options, retry, pagination helpers, type guards, version notes and breaking changes.
- `references/wa-bot-notes.md` — how this repo uses Notion and what to verify (project-specific; ignore in other repos).

## Gaps (not verified when this skill was written)

Retrieve-a-user page was unreachable (404); list-users REST path unverified (SDK: `notion.users.list`). Maximum `page_size` for query/search not stated in fetched text (pagination page says 100). Block nesting depth limit in one append request is ambiguous — test it. Create-data-source, update-data-source-properties, file upload, views, and meeting-notes endpoints were not read. Check the live docs before relying on any of these.
