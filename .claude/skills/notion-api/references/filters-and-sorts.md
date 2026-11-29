# Filters and sorts (data source query)

Source: reference/post-database-query-filter and -sort (pages marked as covering up to 2022-06-28; replacements are `filter-data-source-entries` and `sort-data-source-entries`, not read). Verify against the new pages if a condition is rejected.

## Placement

`POST /v1/data_sources/{id}/query` body: `filter`, `sorts`, `start_cursor`, `page_size`, `archive_status` (`active` default | `archived` | `all`), `result_type` (`page` | `data_source`, wiki only). Query string: repeatable `filter_properties` (names or ids) to limit returned properties. With no filter, all non-archived rows return.

## Filter object

`{ "property": "<name or id>", "<type>": { <condition> } }`

The `timestamp` filter has **no** `property` key (API errors if present):
`{ "timestamp": "created_time" | "last_edited_time", "created_time": { <date condition> } }`

## Conditions by property type

| Type key | Conditions |
| --- | --- |
| `checkbox` | `equals`, `does_not_equal` (boolean) |
| `date` | `equals`, `before`, `after`, `on_or_before`, `on_or_after` (ISO 8601 string or relative); `is_empty`, `is_not_empty` (`true`); `past_week`, `past_month`, `past_year`, `this_week`, `next_week`, `next_month`, `next_year` (value `{}`) |
| `files` | `is_empty`, `is_not_empty` |
| `formula` | nested by result type: `{ formula: { string \| number \| checkbox \| date: <that type's condition> } }` |
| `multi_select` | `contains`, `does_not_contain` (string or string[], "any of"); `is_empty`, `is_not_empty` |
| `number` | `equals`, `does_not_equal`, `greater_than`, `greater_than_or_equal_to`, `less_than`, `less_than_or_equal_to`; `is_empty`, `is_not_empty` |
| `people` (also `created_by`, `last_edited_by`) | `contains`, `does_not_contain` (user UUID or `"me"`); `is_empty`, `is_not_empty`. Internal integrations: `"me"` is the bot, so `contains: "me"` matches nothing |
| `phone_number` | listed as supported; conditions not documented on that page — try the rich_text-style ones |
| `relation` | `contains`, `does_not_contain` (page UUID); `is_empty`, `is_not_empty` |
| `rich_text` | `equals`, `does_not_equal`, `contains`, `does_not_contain`, `starts_with`, `ends_with`; `is_empty`, `is_not_empty` |
| `rollup` | arrays: `{ rollup: { any \| every \| none: <condition of element type> } }`; dates: `{ rollup: { date: <date cond> } }`; numbers: `{ rollup: { number: <number cond> } }` |
| `select` | `equals`, `does_not_equal` (string or string[]); `is_empty`, `is_not_empty` |
| `status` | same as select; group names (e.g. "In progress") accepted |
| `verification` | `{ verification: { status: "verified" \| "expired" \| "none" } }` |
| `unique_id` (page calls it "ID") | number comparisons: `equals`, `does_not_equal`, `greater_than`, ... |

**Title, URL, email filters:** the filter page doesn't list them separately, but the data-source query docs and the existing code in this repo filter a title property with `title: { contains: 'x' }` / `equals`. Title and rich_text share the same condition set. If rejected, check the live docs.

Relative date strings (comparison keys only): `today`, `tomorrow`, `yesterday`, `one_week_ago`, `one_week_from_now`, `one_month_ago`, `one_month_from_now`. Timestamps compare at ms precision; no zone = UTC.

## Compound filters

`{ "and": [ f1, f2 ] }` / `{ "or": [ f1, f2 ] }`. Elements may be filters or other compounds; docs say nesting up to **two levels**. Each group array ≤ 100 items. No `not` operator — invert with the `does_not_*` conditions.

```json
{ "and": [
  { "property": "Date", "date": { "on_or_after": "2026-11-01" } },
  { "or": [
    { "property": "Category", "select": { "equals": "Food" } },
    { "property": "Name", "title": { "contains": "kopi" } }
  ] }
] }
```

## Sorts

`sorts` array; earlier entries win. Without sorts the order is not guaranteed.

- `{ "property": "Date", "direction": "ascending" | "descending" }`
- `{ "timestamp": "created_time" | "last_edited_time", "direction": "descending" }`

Search is different: it only sorts by `{ timestamp: 'last_edited_time', direction }` or `{ property: 'relevance' }`.
