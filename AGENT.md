# wa-bot — Agent Context Guide

Single source of truth for AI coding agents working in this repo. `CLAUDE.md` and `AGENTS.md` just point here. Keep this file in sync when you change behavior (see "Keeping docs in sync").

## What this is

A personal WhatsApp expense-tracking bot. The owner texts the bot from a whitelisted number; the bot stores data in **Notion** and replies in the same chat. It is a single-user bot (Indonesian context: IDR amounts, `Asia/Jakarta` timezone, Indonesian expense phrasing like `makan nasi padang 20000`, `k` suffix = thousands).

Capabilities: expense logging (free text + receipt image OCR), monthly/today/recent/top/summary/search views, monthly budget with alerts, pre-order (PO) tracker, wishlist, daily summary + reminder cron jobs, per-command feature toggles.

## Stack

- Node.js 20+, **CommonJS** (`require`/`module.exports`), no build step, no TypeScript, no linter/formatter config.
- pnpm 10.26.2 (`packageManager` in package.json). `pnpm-lock.yaml` is gitignored.
- `whatsapp-web.js` — installed from the GitHub fork `github:lindionez/whatsapp-web.js` (drives headless Chromium via puppeteer, `LocalAuth` session in `./.wwebjs_auth`).
- `@notionhq/client` ^5 — Notion API.
- `axios` — Veryfi receipt OCR API. `node-cron` — schedules. `moment-timezone` — dates. `dotenv`, `qrcode-terminal`.
- Jest 30 for tests.

## Commands

```bash
pnpm install        # install deps
pnpm start          # node . — starts the bot; scan QR in terminal on first run
pnpm start:debug    # node . --debug — same, with debug logging (or set LOG_LEVEL=debug)
pnpm test           # jest (every *.test.js under test/)
pnpm test:e2e       # jest test/e2e --runInBand
docker build -t wa-bot . && docker run --env-file .env -v wa-auth:/app/.wwebjs_auth wa-bot
```

There is no lint or typecheck script. Do not run `pnpm start` to "verify" a change unless asked — it launches a real WhatsApp session and needs real credentials. Verify with Jest and by reading the code.

## File map

| File | Role |
| --- | --- |
| `index.js` | Entry point. Creates the WhatsApp `Client`, registers events, and **routes every incoming message** via three small functions: `handlePendingFlows` → `routeMessage` (command `switch`) → `handleNonCommandMessage` (`!search`, receipt, expense parse). Contains no business logic. Only calls `client.initialize()` when run directly (`require.main === module`) so tests can `require` it. |
| `handler.js` | All command handlers: expense parsing (`parseExpense`), category/receipt flow (`startReceiptFlow`, `handleReceiptConfirmation`, `handleCategoryInput`), the PO and wishlist flows, and budget/recent/top/search/list handlers. Owns the `pendingExpenses`, `pendingPOs` and `pendingWishlistItems` Maps. PO and wishlist share one step runner, `handleFlowInput`, configured by `PO_FLOW` / `WISHLIST_FLOW` (ordered `steps`). `replyWith(message, fetch)` is the shared "fetch string, reply" helper. |
| `NotionService.js` | Singleton (`module.exports = new NotionService()`). All Notion reads/writes and message formatting for list/search/PO/wishlist/recent/top/budget. Also persists the budget to `budget.json`. Built on `queryDataSource`, `getExpensesBetween` and `getMonthExpenses`. |
| `notionHelpers.js` | Pure helpers for `NotionService` (and `cron.js`): date ranges (`getMonthRange`, `getDayRange`, `getTodayDate`: Jakarta calendar dates as `YYYY-MM-DD`), `dateRangeFilter`/`sortBy`, property **writers** (`titleProp`, `selectProp`, `richTextProp`, `numberProp`, `urlProp`, `dateProp`, `setOptionalProperty`, `isSkipped`) and **readers** (`readTitle`, `readSelect`, …, `parseExpensePage`, `groupByCategory`). |
| `receipt.js` | Image detection, media download, Veryfi OCR call (idempotent, one retry), formatting, and `extractReceiptForNotion`. `handleReceiptMessage` returns `null` **only** for non-image messages; every failure after an image is detected throws a `ReceiptError` whose `message` is user-facing (see "Receipts"). |
| `cron.js` | Two `node-cron` jobs + `getYesterdayExpenses` (uses `NotionService.getExpensesBetween`) + `sendToWhitelistedNumbers`. See `CRON.md`. |
| `constants.js` | `TIMEZONE` (`Asia/Jakarta`, the single definition), `SKIP_KEYWORD`, `COMMANDS`, `REACTIONS`, Notion property-name maps (`NOTION_PROPERTIES`, `PO_PROPERTIES`, `WISHLIST_PROPERTIES`), and **all** user-facing strings in `MESSAGES` (with `{placeholder}` tokens filled via `.replace()`). |
| `logger.js` | Leveled logger over `console` (`error`/`warn`/`info`/`debug`). Level from `setLevel()`, then the `--debug` flag, then `LOG_LEVEL`, default `info`. Prefixes each line with Jakarta time + level. |
| `helper.js` | `parsePriceWithK`, `addThousandSeparator` (the only thousands-separator implementation). |
| `config/index.js` | whatsapp-web.js client options (LocalAuth `clientId: 'wa-bot'`, headless, `--no-sandbox`). Loads dotenv. |
| `config/feature.json` | Feature toggles **and** help-message content (categorized). |
| `config/featureConfig.js` | `isEnabled(key)`, `getHelpMessage()`, `getCommandMap()`. |
| `test/` | Jest tests: `unit/` (one module or flow, collaborators mocked), `e2e/` (command handlers and the `index.js` message listener), `fixtures/` (sample files). See Testing. |
| `CRON.md`, `README.md` | Human docs. |

## Message routing (index.js `client.on('message')`)

Order matters:

1. Drop anything whose `message.from` doesn't `includes(process.env.WHITELISTED_NUMBERS)` (substring match, not exact). Ignore `fromMe`.
2. **Pending flows win over commands** (`handlePendingFlows`, returns `true` when it consumed the message). If the user has an entry in `pendingExpenses` → receipt-description step (`isReceipt && phase === 'confirmDescription'` → `handleReceiptConfirmation`) or `handleCategoryInput`; else `pendingPOs` → `handlePOInput`; else `pendingWishlistItems` → `handleWishlistInput`. Every flow accepts `cancel`.
3. `routeMessage`: `switch (lowerText)` over exact `COMMANDS.*` values, each guarded by `isEnabled('<key>')`. A disabled command is silently ignored: the guard returns `false`, and the message handler then skips the reply **and** the ✅ reaction. `!budget <amount>` is a `startsWith` check inside the `COMMANDS.BUDGET` case.
4. `default` → `handleNonCommandMessage`: `!search <term>` (prefix match) → else `handleReceiptMessage` (image) → `startReceiptFlow`; otherwise `handleExpenseInput` (regex parse; if no match, replies with the help message).
5. Reactions: 👀 on receipt, ⏳ while processing, ✅ when done.

Multi-step flows (PO, wishlist) are declared as ordered `steps` (`{ field, prompt, parse? }`) in `handler.js` and run by `handleFlowInput`. The runner infers the current step from `Object.keys(data).length`, so **each step assigns exactly one field, in order, and none may be skipped or pre-populated**. To reorder/add a question, edit the `steps` array (the `prompt` of a step is the question asked *after* it is answered). `parse(text)` returns `{ value }` or `{ error }` and may be async. The last step has no `prompt`; the answer is only stored after `complete()` succeeds, so a failed save can be retried by re-sending the last answer.

## Commands

| Input | Handler | Toggle key |
| --- | --- | --- |
| `<description> <amount>` (e.g. `makan 20k`) | `handleExpenseInput` → `handleCategoryInput` | — |
| receipt image | `receipt.handleReceiptMessage` → `handleReceiptConfirmation` → `handleCategoryInput` | `receipt` |
| `!list` | `handleListCommand` | `list` |
| `!today` | `handleTodayCommand` | `today` |
| `!recent` | `handleRecentCommand` (last 10 this month) | `recent` |
| `!top` | `handleTopCommand` | `top` |
| `!summarize` | `handleSummarizeCommand` | `summarize` |
| `!search <term>` | `handleSearchCommand` | `search` |
| `!budget` / `!budget <amount>` | `handleBudgetCommand` | `budget` |
| `!po` / `!po list` | `handlePOCommand` + `handlePOInput` / `handleListPOCommand` | `po` / `poList` |
| `!wishlist` / `!wishlist list` | `handleWishlistCommand` + `handleWishlistInput` / `handleListWishlistCommand` | `wishlist` / `wishlistList` |
| `!notionlink` | `handleNotionLinkCommand` → `NotionService.getDatabaseLinks` (one link per configured `*_DATABASE_ID`; the `url` from `databases.retrieve`, else built from the id) | `notionLink` |
| `!help` | replies `getHelpMessage()` (not toggleable) | — |
| `!testcron` | triggers `sendDailySummary` (dev helper, not in help, not toggleable) | — |
| `cancel` | aborts any pending flow | — |

Matching is on `lowerText` for commands, but `cancel` is compared against the **raw** `text` (case-sensitive `'cancel'`). Category input is case-normalized to Capitalized first letter and must match an existing category exactly.

## Feature toggles

`config/feature.json` shape (categorized — not flat):

```json
{
  "help": { "header": "...", "footer": "...", "expenseExample": "..." },
  "categories": {
    "expenses": { "name": "📊 Expenses", "commands": {
      "!list": { "description": "List monthly expenses", "enabled": true }
    } }
  }
}
```

- Keys under `commands` are the **display strings** (`"!search <term>"`, `"Send receipt image"`).
- `isEnabled(featureKey)` maps short keys (`list`, `poList`, `receipt`, …) to those display strings via `commandKeyMap` in `featureConfig.js`, then searches all categories. **Unknown key → `false`** (command silently disabled).
- `getHelpMessage()` is generated from enabled commands (the old hardcoded `MESSAGES.HELP_MESSAGE` was removed).
- `feature.json` is read once at module load; changes need a restart.

## Environment variables (`.env`, see `.env.example`)

| Var | Used for |
| --- | --- |
| `WHITELISTED_NUMBERS` | Comma-separated numbers, no `+`/spaces. Cron sends to each as `<n>@c.us`. Note the inbound check in `index.js` uses `from.includes(WHITELISTED_NUMBERS)` — with more than one number it only matches if the whole string is a substring of `from`. |
| `NOTION_TOKEN` | Notion integration token |
| `NOTION_DATABASE_ID` | Expenses database. Either a database id or a data source id: `NotionService.resolveDataSourceId` resolves it (see below) |
| `PO_DATABASE_ID` | Pre-orders (same: database id or data source id) |
| `WISHLIST_DATABASE_ID` | Wishlist (same). Must be the database itself, not a page that contains it |
| `LOG_LEVEL` | Optional: `error` \| `warn` \| `info` (default) \| `debug`. `node . --debug` forces debug. |
| `VERYFI_CLIENT_ID`, `VERYFI_AUTHORIZATION` (`username:api_key`) | Receipt OCR |

Notion API 2025-09-03 queries and creates pages by **data source id**, but the id copied from a Notion URL is the **database id**. `NotionService.resolveDataSourceId(id)` calls `databases.retrieve` and uses `data_sources[0].id` (cached; if the id is not a database it is used as given), and `queryDataSource` / `dataSourceParent` call it for you. Always go through those two; never pass an env id straight to `notion.dataSources.query` or `pages.create`. Symptom of a wrong id: every Notion command replies `Failed to … from Notion` and debug mode shows `object_not_found`.

Never commit `.env`, `.wwebjs_auth/`, or real IDs/tokens.

## Notion schema (property names live in `constants.js`)

- **Expenses**: `Name` (title), `Amount` (number, IDR), `Category` (select), `Date` (date, stored as `YYYY-MM-DD`).
- **PO tracker** (`PO_PROPERTIES`): `Name` (title), `Toko` (select on write; read as `rich_text` in `getPOs` — inconsistent), `Links` (url), `Release Date` (written as rich_text; read as `date` in `getPOs` — inconsistent), `Price`, `DP`, `Pelunas` (formula, never written), `Status Lunas` (formula), `Arrived ?` (select; note the `?`).
- **Wishlist**: `Name` (title, duplicate-checked with `equals`), `Price`, `URL`, `Note` (rich_text), `Priority` (select), `Category` (select). Optional fields accept the literal `skip`.
- Categories are **not hardcoded**: `getCategories()` queries expenses and collects the distinct `Category` values in use. A brand-new category can't be created from WhatsApp.

## Receipts

- `index.js` checks `isImageMessage(message) && !isEnabled('receipt')` **before** calling `handleReceiptMessage`, so a disabled feature never spends Veryfi credits.
- Failure contract: `handleReceiptMessage` reacts ❌ and throws `ReceiptError` (download failure, Veryfi error, no readable total, anything unexpected). `index.js` catches it, replies `error.message` and returns `false` (no ✅). Other errors still reach the generic `ERROR_MESSAGE` handler. Add a new failure by throwing `new ReceiptError(MESSAGES.RECEIPT_*)`; keep the message user-facing and put the raw error in `cause`.
- `toReceiptError` maps Veryfi/axios failures: 401/403 → not configured, 429 → busy, 413 → too large, 400 → unreadable, 499/503/504/timeout → unavailable, else generic.
- `processReceiptWithVeryfi(buffer, fileName, { idempotencyKey, retryDelayMs })`: the key (WhatsApp `message.id._serialized`, ≤255 chars) is sent as `Idempotency-Key` and `external_id`. **Only with a key** is one retry made (429/499/503/504, timeout, network error), honoring `retry-after` (capped 10 s). Timeout is 130 s (Veryfi's sync limit is 120 s). Never add retries without a stable key: a repeat could be billed twice.
- Parsing: read Veryfi fields through `fieldValue`; dates go through `normalizeReceiptDate` (→ `YYYY-MM-DD`, falls back to today in Jakarta); an amount that rounds to ≤ 0 is rejected with `RECEIPT_NO_TOTAL` instead of offering to save 0; a non-IDR `currency_code` adds `RECEIPT_CURRENCY_WARNING` to the receipt message.

## Budget

`!budget <amount>` stores `{ monthly, updatedAt }` in `budget.json` at the repo root (via `NotionService.loadBudget/saveBudget`), not in Notion. `!budget` reports spent vs. budget with an alert at ≥80% and ≥100%. `budget.json` is local runtime state and is gitignored — don't commit it. Under Docker it is lost on container recreation unless a volume covers it. `parsePriceWithK` only understands `k` (the prompt text mentions `5m`, which is not parsed).

## Cron (`cron.js`, details in `CRON.md`)

- Daily summary `0 0 * * *` → yesterday's expenses to every whitelisted number.
- Reminder `0 23 * * *` → `MESSAGES.EXPENSE_REMINDER`.
- Both jobs are scheduled with `{ timezone: TIMEZONE }` (`Asia/Jakarta`), so they fire at Jakarta time regardless of the host/Docker timezone.
- Started on `ready`, stopped on `disconnected`.

## Testing

- `jest.config.js` has `testMatch: ['**/test/**/*.test.js']`: only files named `*.test.js` run, so helpers/fixtures can live under `test/` without being executed. Name new tests `<subject>.test.js` in `test/unit/` or `test/e2e/`; files there `require('../../<module>')`.
- `test/e2e/commands.test.js` and `test/unit/wishlist.test.js` mock `NotionService` with `jest.mock` — no network. They call exported handlers directly with a stub message `{ body, from, reply: jest.fn(), react: jest.fn() }`.
- `test/unit/notion-service.test.js` is the opposite: it mocks `@notionhq/client` and exercises the **real** `NotionService`, `notionHelpers` and `cron.getYesterdayExpenses` (filters, property payloads, formatting, skip handling, budget alerts). Use it when changing service code.
- `test/unit/notion-queries.test.js` asserts the exact Notion requests behind `!recent`/`!top`/`!budget` (time pinned to Feb 2026 with fake timers) and the `budget.json` round trip with `fs` mocked — never write the real `budget.json` from a test.
- `test/unit/logger.test.js` covers level selection, filtering and formatting; tests that assert debug output call `logger.setLevel('debug')` and reset it with `setLevel(null)`. The logger delegates to `console.*`, so `jest.spyOn(console, 'log')` still works.
- `test/unit/notion-id-resolution.test.js` covers database id → data source id resolution (cache, several data sources, id already a data source, query and create parents). Notion client mocks in other tests must include `databases.retrieve` (rejecting `object_not_found` when their ids are data source ids).
- `test/unit/flows.test.js` covers the shared PO/wishlist step runner (ordering, validation, cancel, retry after a failed save).
- `test/e2e/routing.test.js` drives the real `message` listener from `index.js` with `NotionService`, `receipt` and `featureConfig` mocked (toggle guard before OCR, `ReceiptError` replies).
- Receipt tests (`test/unit/`): `receipt-errors.test.js` (error mapping, `handleReceiptMessage` contract), `receipt-parsing.test.js` (dates, totals, currency), `receipt-request.test.js` (idempotency headers, retry). They mock `axios` and set the Veryfi env vars before `require`, because `receipt.js` reads them at load.
- `receipt.test.js` / `list-expenses.test.js` mock their own collaborators (`list-expenses.test.js` only tests its own mock). `test/fixtures/test.heic` is an unused sample image.
- Handlers are tested by importing `../../handler`; `index.js` is safe to `require` (it exports `{ client }`) because `client.initialize()` is guarded.
- When adding a command: add a handler test with the Notion mock extended for the new service method.

## Conventions

- 4-space indentation, single quotes, semicolons, `async/await`, use `logger` (`require('./logger')`), never `console.*` directly: `logger.error`/`warn` for failures, `logger.info` for events worth seeing by default (message received, expense added, cron runs), `logger.debug` for tracing (routing, flow steps, request summaries, timings). Never log secrets or raw payloads (tokens, Veryfi credentials, base64 images, OCR text) at any level; log digests instead (see `summarizeVeryfiDocument`).
- **Naming:** `camelCase` for variables, functions, object fields and feature keys (`notionLink`, `poList`); `UPPER_SNAKE_CASE` for constants and `MESSAGES` keys; `PascalCase` for classes. Keep acronyms uppercase inside function names (`handleListPOCommand`, `getPOs`, `addPO`). snake_case is allowed **only** for keys of Notion API payloads (`data_source_id`, `on_or_after`, `rich_text`, `page_size`). Filenames: modules that export a class/singleton are `PascalCase.js` (`NotionService.js`), everything else is `camelCase.js`.
- **Method verbs on `NotionService`:** `get*` reads (`getMonthlyExpenses`, `getTodayExpenses`, `getMonthlySummary`, `getPOs`, `getWishlistItems`, `getRecentExpenses`, `getTopCategories`, `getBudgetStatus`), `add*` creates a Notion page, `set*` changes local state (`setBudget`), `check*` returns a boolean, `search*` filters by text. Handlers in `handler.js` are `handle<Thing>Command` (one-shot) or `handle<Thing>Input` (a step in a pending flow).
- User-facing text goes in `MESSAGES` (`constants.js`), with `{placeholder}` replaced via `.replace()`. Note `.replace('{x}', value)` replaces only the first occurrence and interprets `$` patterns in the value. Command strings go in `COMMANDS`; don't write `'!foo'` literals in `index.js`.
- Notion property names go through the `*_PROPERTIES` constants — don't inline strings in new code.
- Shared logic lives in one place: `TIMEZONE`/`SKIP_KEYWORD` in `constants.js`, `addThousandSeparator` in `helper.js`, month/day ranges, filters and property read/write shapes in `notionHelpers.js`. Don't re-implement them inline.
- Notion calls: go through `NotionService.queryDataSource(dataSourceId, params)` (wraps `notion.dataSources.query({ data_source_id })`). Outside `NotionService`, never reach into `notionService.notion` — add a method instead (as `getExpensesBetween` does for `cron.js`).
- Errors: services log the raw error and throw a short `MESSAGES.FAILED_*` error; `index.js` catches and replies `MESSAGES.ERROR_MESSAGE`.

## How to add a command

1. `constants.js`: add to `COMMANDS` and any strings to `MESSAGES`.
2. `config/feature.json`: add an entry in the right category (key = display string, e.g. `"!foo <x>"`).
3. `config/featureConfig.js`: add a `commandKeyMap` entry (short key → that display string).
4. `NotionService.js` (if data access is needed; reuse `notionHelpers.js`) and `handler.js`: implement and export the handler. For a read-only command that just replies with a string, use `replyWith(message, () => notionService.getX())`. For a multi-question flow, add a `*_FLOW` config with `steps` and reuse `handleFlowInput`.
5. `index.js`: import the handler and add a `case COMMANDS.X` in `routeMessage` (or a prefix check in `handleNonCommandMessage`) guarded by `if (!isEnabled('<shortKey>')) return false;`.
6. Tests: extend the `NotionService` mock and add a test in `test/e2e/commands.test.js`; add a real-service case to `test/unit/notion-service.test.js` for new service methods.
7. Update README command table, this file, and (if user-visible) the help text via `config/feature.json`.

## Known issues / traps (verify before "fixing" — some may be intentional)

- `getRecentExpenses`, `getTopCategories`, `getBudgetStatus` were switched to `notion.dataSources.query({ data_source_id })` to match the rest of the service. `test/unit/notion-queries.test.js` pins the exact requests (data source id, current-month filter, sort, page size) against a mocked client, and `getCategories`, `getMonthlyExpenses`, `getRecentExpenses` and `getPOs` were run read-only against a live workspace (after id resolution was added). `!top`, `!budget`, search, and writes (`addExpense`, `addPO`, `addWishlistItem`) were not run live, so confirm them manually.
- `getRecentExpenses` filters to the current month before taking 10, so early in the month it returns fewer than 10.
- Date bounds are **Jakarta calendar dates** (`YYYY-MM-DD`, from `getMonthRange`/`getDayRange`/`getTodayDate` and `cron.js`), never `toISOString()` instants. Notion compares a date-only filter value by day, so rows stored with or without a time both match; an instant such as `2026-11-29T17:00:00.000Z` shifted both ends of the month by a day (last day missing, previous month's last day included). A new expense is dated `getTodayDate()`: `moment().toISOString()` is UTC, and `toLocalDateString` keeps the first 10 characters, so an expense logged between 00:00 and 07:00 Jakarta used to be saved on the previous day.
- `!list`, `!today`, `!recent`, `!top`, `!summarize` and the budget only cover the **current month** (`!today`: today). Older months are not shown by any command; they exist in Notion but need a new command to be listed.
- `getPOs` read property types for `Toko` and `Release Date` differ from `addPO` (see schema above).
- `handleTodayCommand`/`handleSummarizeCommand` accept either a string or an object from the service; the e2e mock returns an object for `getMonthlyExpenses` although the real service returns a string.
- The receipt behavior (retry with `Idempotency-Key`, error mapping, `country: 'ID'`, `document_type`/`auto_delete` params) is covered by mocked-`axios` tests only; it has not been run against live Veryfi. `document_type` and `auto_delete` were not found in the v8 parameter docs and may be ignored.
- Receipt amounts are stored as IDR whatever `currency_code` says; non-IDR receipts only get a warning line (no conversion).
- `Dockerfile` runs `npm install` (comment says pnpm) and `COPY pnpm-lock.yaml`, which is gitignored; `CMD` uses `pnpm`, which isn't installed in the image.
- `.wwebjs_cache/*.html` and `test/fixtures/test.heic` are committed; they are cache/sample artifacts, not source.
- `BUDGET_WELCOME`/`BUDGET_CANCELLED` messages exist but no interactive budget flow uses them.

## Skills

- `.claude/skills/notion-api/` — Notion API + `@notionhq/client` v5 reference (data sources, filters, property shapes, limits, errors). Read `SKILL.md` before touching `NotionService.js`; `references/wa-bot-notes.md` lists Notion-related risks specific to this repo (no pagination on reads, database-id vs data-source-id resolution, Node 22 vs `node:20-slim`).

- `.claude/skills/veryfi-api/` — Veryfi OCR API reference (auth, process-a-document params, Document response shape, limits, idempotency, webhooks, errors). Read `SKILL.md` before touching `receipt.js`; `references/wa-bot-notes.md` lists project-specific notes (what is fixed — idempotency, timeout, error mapping — and what is still open: currency conversion, categories, unverified params).

## Keeping docs in sync

When you add/remove a command, env var, cron job, Notion property, or change the toggle schema, update in the same change: this file, `README.md` (command table, structure, toggle JSON — the README's toggle example is the old flat format), and `CRON.md` for schedule changes.

_Last updated: November 2026_
