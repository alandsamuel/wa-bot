# Property values and schema

Source: reference/page-property-values and reference/property-object.

## Writing page properties

`properties` on create/update is keyed by property **name or id**. On update, omitted properties are unchanged; array values replace the whole array.

| Type | Write | Read shape / notes |
| --- | --- | --- |
| `title` | `{ "title": [{ "type": "text", "text": { "content": "..." } }] }` | array of rich text; may be `[]`. One per data source, id `title` |
| `rich_text` | `{ "rich_text": [{ "text": { "content": "..." } }] }` | array |
| `number` | `{ "number": 8 }` | number or null |
| `select` | `{ "select": { "name": "High" } }` (or `{ "id" }`) | `{ id, name, color }` or null. No commas in names. Unknown name creates an option |
| `multi_select` | `{ "multi_select": [{ "name": "A" }, { "name": "B" }] }` | array of `{ id, name, color }` |
| `status` | `{ "status": { "name": "In progress" } }` | page writes cannot create options or groups |
| `date` | `{ "date": { "start": "2026-11-29", "end": null, "time_zone": null } }` | `time_zone` (IANA) only with offset-free times |
| `people` | `{ "people": [{ "id": "<user-uuid>" }] }` | responses may omit users past ~25 |
| `files` | `{ "files": [{ "name": "x.png", "type": "external", "external": { "url": "https://..." } }] }` or `{ "type": "file_upload", "file_upload": { "id": "..." } }` | read `file.url` is temporary (`expiry_time`) |
| `checkbox` | `{ "checkbox": true }` | boolean |
| `url` / `email` / `phone_number` | `{ "url": "https://..." }` | string or null; phone format not validated |
| `place` | `{ "place": { "lat": 1.0, "lon": 2.0, "name": "..." } }` | lat/lon required on write; no geocoding |
| `relation` | `{ "relation": [{ "id": "<page-uuid>" }] }` | a response shows ≤25 refs, `has_more` flag; replace semantics |
| `verification` | wiki databases only | `{ state, date, verified_by }` |

### Read-only (do not send)

`formula`, `rollup`, `created_time`, `created_by`, `last_edited_time`, `last_edited_by`, `unique_id` (`{ number, prefix }`), `button`. Formula read: `{ type, <type>: value }` (`string|number|boolean|date|unsupported`). Rollup read: `{ type: number|date|array|unsupported, function, ... }`.

### Clearing values

`[]` for title, rich_text, people, relation, multi_select, files · `null` for number, url, email, phone_number, select, date, place · `null` on status resets to default option · `false` for checkbox · `{ "state": "unverified" }` for verification. Setting a **schema** entry to `null` deletes the property.

### Truncated property values

Page responses can truncate relation, people, and long title/rich_text mentions. Use "Retrieve a page property item" (`GET /v1/pages/{page_id}/properties/{property_id}`) to page through the full list.

## Rich text object

`{ type: "text" | "mention" | "equation", text: { content, link: { url } | null }, annotations: { bold, italic, strikethrough, underline, code, color }, plain_text, href }`. On writes send only `type` + the type payload (`annotations` optional); `plain_text`/`href` are response-only. Colors: `default, gray, brown, orange, yellow, green, blue, purple, pink, red` plus `<color>_background`. Mentions: `user`, `page`, `database`, `date`, `link_preview`, `template_mention`. Limits: 2000 chars per `text.content`, 100 elements per array.

## Schema (property config) — create/update a data source

`PATCH /v1/data_sources/{id}` `properties` map: key = property name (or id), value = type config. Rename: `{ "Old": { "name": "New" } }`. Remove: `{ "Old": null }`. Schema total ≤ 50 KB.

| Type | Config |
| --- | --- |
| title / rich_text / date / people / files / checkbox / url / email / phone_number / place | `{ "<type>": {} }` |
| number | `{ "number": { "format": "number" } }` (also `number_with_commas`, `percent`, `dollar`, `euro`, ... display only) |
| select / multi_select | `{ "select": { "options": [{ "name", "color", "description"? }] } }` colors: default, gray, brown, orange, yellow, green, blue, purple, pink, red; names unique case-insensitively |
| status | `{ "status": {} }` creates Not started / In progress / Done; response has `options`, `groups`, `default_option` (read-only) |
| formula | `{ "formula": { "expression": "prop(\"Price\") * 2" } }` |
| relation | `{ "relation": { "data_source_id": "...", "single_property": {} } }` or `"dual_property": {}`; response adds `synced_property_id/name` |
| rollup | `{ "rollup": { "relation_property_name", "rollup_property_name", "function": "sum" } }` functions: count, count_values, empty, not_empty, unique, show_unique, percent_empty, percent_not_empty, sum, average, median, min, max, range, earliest_date, latest_date, date_range, checked, unchecked, percent_checked, percent_unchecked, count_per_group, percent_per_group, show_original |
| unique_id | `{ "unique_id": { "prefix": "TASK" } }` |
| created_time / created_by / last_edited_time / last_edited_by | `{}` read-only |

Constraints: the title property cannot be removed or converted, and no other property can become title. Formula and select option definitions have edit restrictions in legacy docs ("formula and select cannot be updated" via database PATCH) — if an update is rejected, check the update-data-source-properties page (not read).

## Create a database (new model)

`POST /v1/databases` with `parent` (`page_id` or workspace), `title`, `initial_data_source: { properties: {...} }`. Response includes `data_sources: [{ id, name }]`. Additional data sources: Create a data source endpoint (not read).
