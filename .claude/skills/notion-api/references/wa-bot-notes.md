# How wa-bot uses Notion (project-specific)

Only relevant inside this repository. See `AGENT.md` for the full architecture.

- All Notion access goes through `NotionService.js` (singleton). Property names live in `constants.js` (`NOTION_PROPERTIES`, `PO_PROPERTIES`, `WISHLIST_PROPERTIES`) — use them, don't inline strings.
- Reads use `this.notion.dataSources.query({ data_source_id: ... })`. Writes to expenses use `pages.create({ parent: { data_source_id } })`; writes to PO and wishlist use `parent: { database_id }`.
- Env vars: `NOTION_DATABASE_ID` is passed as the **data source id** for expenses (name is misleading). `PO_DATABASE_ID` and `WISHLIST_DATABASE_ID` are passed to `dataSources.query` as `data_source_id` **and** to `pages.create` as `database_id`. Per the Notion model those are different IDs; it only works for both calls if the value is accepted in both roles. **Verify** with `GET /v1/databases/{id}` which id each env var actually holds before changing either call.
- Categories are derived from existing rows (`getCategories`), which reads at most one page (100 rows) of results — no pagination. A category used only in older rows may be missing. Use `iteratePaginatedAPI` or `select` options from `dataSources.retrieve` (properties.Category.select.options) for a complete list.
- Most list/summary queries also read only the first 100 rows (no `next_cursor` loop). A month with >100 expenses is silently truncated in `!list`, `!summarize`, `!top`, `!search`, budget spend. Use `collectPaginatedAPI`.
- PO schema quirks: `Toko` written as `select`, read as `rich_text`; `Release Date` written as `rich_text`, read as `date`. `Pelunas`, `Status Lunas` are formulas (never write). The arrived property is named `Arrived ?`.
- `package.json` has `@notionhq/client ^5.8.0`, which resolves to the latest 5.x; ≥ 5.30 needs Node 22, while `Dockerfile` uses `node:20-slim`. Check the installed version vs Node version in the image.
- No SDK `notionVersion` is set, so the SDK default (`2025-09-03`) applies.
- Tests mock `NotionService`; none exercise real Notion calls. Verify Notion-facing changes manually against a test workspace.
