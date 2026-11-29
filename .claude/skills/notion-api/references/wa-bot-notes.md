# How wa-bot uses Notion (project-specific)

Only relevant inside this repository. See `AGENT.md` for the full architecture.

- All Notion access goes through `NotionService.js` (singleton). Property names live in `constants.js` (`NOTION_PROPERTIES`, `PO_PROPERTIES`, `WISHLIST_PROPERTIES`) — use them, don't inline strings.
- Reads use `this.notion.dataSources.query({ data_source_id })` and every write uses `pages.create({ parent: { data_source_id } })`.
- Env vars `NOTION_DATABASE_ID`, `PO_DATABASE_ID`, `WISHLIST_DATABASE_ID` may hold a **database id** (what a Notion URL gives you) or a data source id. `NotionService.resolveDataSourceId` calls `databases.retrieve` and uses `data_sources[0].id` (cached per id; the first one wins, with a warning if there are several). When `databases.retrieve` fails, the id is assumed to be a data source id already and used as given. Before this existed, a database id in `NOTION_DATABASE_ID` made every query fail with `object_not_found` ("Could not find data_source with ID …") and the bot answered "Failed to … from Notion".
- If it still fails with `object_not_found`, the id is wrong or the integration lacks access (share the database with it via ••• → Connections). A `validation_error` saying "is a page, not a database" means the env var holds a **page** id (e.g. the page that contains the database): use the id of the database itself.
- Categories are derived from existing rows (`getCategories`), which reads at most one page (100 rows) of results — no pagination. A category used only in older rows may be missing. Use `iteratePaginatedAPI` or `select` options from `dataSources.retrieve` (properties.Category.select.options) for a complete list.
- Most list/summary queries also read only the first 100 rows (no `next_cursor` loop). A month with >100 expenses is silently truncated in `!list`, `!summarize`, `!top`, `!search`, budget spend. Use `collectPaginatedAPI`.
- PO schema quirks: `Toko` written as `select`, read as `rich_text`; `Release Date` written as `rich_text`, read as `date`. `Pelunas`, `Status Lunas` are formulas (never write). The arrived property is named `Arrived ?`.
- `package.json` has `@notionhq/client ^5.8.0`, which resolves to the latest 5.x; ≥ 5.30 needs Node 22, while `Dockerfile` uses `node:20-slim`. Check the installed version vs Node version in the image.
- No SDK `notionVersion` is set, so the SDK default (`2025-09-03`) applies.
- Tests mock `NotionService`; none exercise real Notion calls. Verify Notion-facing changes manually against a test workspace.
