# Blocks, search, comments, users, auth

## Blocks

Block: `{ object: "block", id, parent, type, <type>: {...}, has_children, in_trash, created_time, last_edited_time, created_by, last_edited_by }`. The payload sits under a key named after `type`. `archived` was removed in `2026-03-11` — use `in_trash`.

Types: paragraph, heading_1..4, bulleted_list_item, numbered_list_item, to_do, toggle, quote, callout, code, divider, table_of_contents, breadcrumb, equation, bookmark, embed, image, video, audio, file, pdf, link_preview (read-only), link_to_page, child_page, child_database, column_list, column, table, table_row, synced_block, tab, template (no longer creatable), meeting_notes (was `transcription`; not creatable via general block endpoints), unsupported.

Simple paragraph:
```json
{ "type": "paragraph", "paragraph": { "rich_text": [{ "type": "text", "text": { "content": "Hello" } }] } }
```

Write rules:
- `rich_text` ≤ 100 items; `text.content` ≤ 2000 chars.
- `column_list` needs ≥ 2 columns, each ≥ 1 child; `width_ratio` each in (0,1).
- `table`: `table_width` fixed at creation; needs ≥ 1 `table_row` with `cells.length == table_width`.
- `synced_block` duplicate: `synced_from: { block_id }`; synced content can't be updated via API.
- `image` external URLs must be direct links to bmp/gif/heic/jpeg/jpg/png/svg/tif/tiff. `embed` takes `url` or `file_upload.id`, not both. Uploaded-file URLs are temporary — refetch.
- Children allowed on: paragraph, bulleted/numbered list items, to_do, toggle, quote, callout, column, table, synced_block, heading_N (only if `is_toggleable`), child_page/database. `column_list` children must be columns; `tab` children must be paragraphs.
- Read children: `GET /v1/blocks/{id}/children?page_size&start_cursor` returns **first level only** — recurse where `has_children`.
- Update block `PATCH /v1/blocks/{id}`; delete/trash via `in_trash: true`.

### Append children

`PATCH /v1/blocks/{block_id}/children` — `children` ≤ 100 (required), `position`: `{ type: "end" }` (default) | `{ type: "start" }` | `{ type: "after_block", after_block: { id } }`, `notifications: { mode: "default" | "silent" }`. Old `after` is deprecated. Cannot move existing blocks. A page id works as `block_id`. Payload ≤ 1000 blocks / 500 KB. Nesting depth per request: docs say two levels but schemas are ambiguous — test.

## Page content as markdown

Pages can be created with `markdown` (+ `markdown_version: "v2"`; v1 deprecated) instead of `children` (mutually exclusive); `allow_async: true` returns 202 with an `async_task`. SDK: `notion.pages.retrieveMarkdown({ page_id, markdown_version })`. Create page also accepts `template`, `icon`, `cover`, `position`, `notifications`.

## Search

`POST /v1/search`. Body (all optional): `query`, `filter` (`{ property: "object", value: "page" | "data_source", in_trash? }` or `{ in_trash }`), `sort` (`{ timestamp: "last_edited_time", direction }` or `{ property: "relevance" }`), `start_cursor`, `page_size`. Query string `filter_properties`. There is **no** `value: "database"` (use `data_source`) and no `created_time` sort. Searches titles; only returns objects shared with the integration; linked databases are excluded; check results' `request_status` for incomplete. Not a reliable full inventory — read the search-limitations page before treating it as one.

## Comments

`POST /v1/comments`: target exactly one of `parent.page_id`, `parent.block_id`, `discussion_id`; body exactly one of `rich_text` (≤100) or `markdown` (inline formatting/mentions only; `markdown_version` `v2`). `attachments` ≤ 3 (`{ type: "file_upload", file_upload_id }`, status must be `uploaded`). `display_name`: `{ type: "integration" | "user" }` or `{ type: "custom", custom: { name } }`. Requires **insert comment** capability (off by default → 403); reading needs **read comment**. Cannot start a new discussion anchored to selected text. `GET /v1/comments/{id}` retrieves one. List comments endpoint not read.

## Users

`GET /v1/users/me` → bot user (`bot.owner` is `{ type: "workspace" }` for internal integrations, `{ type: "user" }` for OAuth). SDK `notion.users.list({})`. Person users: `person.email` may be absent. (Retrieve-user / list-users reference pages were not readable when this was written.)

## Auth

1. **Internal connection**: create in the developer portal (workspace owner), copy token from Configuration, send as Bearer. Share each page/database with it.
2. **Personal access token**: acts as the creating user with their permissions; business/enterprise may need an owner to enable.
3. **OAuth (public)**: `https://api.notion.com/v1/oauth/authorize?owner=user&client_id=...&redirect_uri=...&response_type=code`; exchange at `POST /v1/oauth/token` with Basic auth `client_id:client_secret` and `{ grant_type: "authorization_code", code, redirect_uri }`; refresh with `grant_type: "refresh_token"`. Response includes `access_token`, `refresh_token`, `bot_id`, `workspace_id`.

Capabilities seen in the docs: read content, insert content, update content, read comments, insert comments. Missing capability → 403 `restricted_resource`.

## Webhooks (events renamed with 2025-09-03)

`data_source.created|moved|deleted|undeleted|content_updated|schema_updated` replace `database.*`; page events carry `data.parent.data_source_id`.
