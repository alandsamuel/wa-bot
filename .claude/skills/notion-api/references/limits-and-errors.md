# Limits, retries, and errors

## Rate limits

- Per connection, fixed 60 s window: **600 req/min** on Business/Enterprise (~10/s), **180 req/min** otherwise (~3/s). Bursts allowed within the window.
- Data-source **query** has its own ~3 req/s per-connection limit.
- Per-workspace shared limit across all connections: you can be throttled even when under your own budget; its `Retry-After` can exceed 60 s.
- 429 `rate_limited` body: `additional_data.rate_limit_reason` ∈ `public_api_request_rate_limit`, `public_api_space_request_rate_limit`, `public_api_endpoint_rate_limit`, `mcp_tool_rate_limit`, `collection_router_too_many_requests`, `collection_router_upstream_429`, `public_api_request_blocked` (**do not retry** — contact support). Header `Retry-After` = integer seconds.
- Requests time out after 60 s (a 503 can mean that).

## Retry policy

- Always retry 429 and 529 (honor `Retry-After`, otherwise exponential backoff + jitter, capped).
- Retry 500/502/503/504 only for idempotent requests (GET, DELETE) unless you guard against duplicate writes. **A write can be saved and still return 503**: read `additional_data.retry_guidance`; `committed_resource_id` is the created page/db id (for append: parent id, with `committed_child_ids`).
- 503 on a query: reduce `page_size`, narrow filters, back off.
- Don't retry 400/401/403/404 unchanged.
- SDK defaults: `retry: { maxRetries: 2, initialRetryDelayMs: 1000, maxRetryDelayMs: 60000 }`; retries 429/529 always, 500/503 on GET/DELETE only, never 502/504.

## Size limits (violations → 400 `validation_error`)

| Item | Limit |
| --- | --- |
| `text.content` | 2000 chars |
| `text.link.url`, any URL | 2000 |
| `equation.expression` | 1000 |
| email / phone | 200 |
| any block array or rich_text array | 100 elements |
| multi_select options / relation pages / people per request | 100 |
| request payload | 1000 block elements, 500 KB |
| data-source schema | 50 KB |
| `and`/`or` group array | 100 |
| query result cap | 10,000 rows per query |
| page_size | 1–100 |

Limits are per request, not per stored value (a relation can hold more than 100 pages).

## Errors

Body: `{ "object": "error", "status": 4xx, "code": "...", "message": "...", "additional_data": {...} }`. Include `request_id` when contacting support.

| HTTP | code | Meaning / fix |
| --- | --- | --- |
| 400 | `invalid_json`, `invalid_request_url`, `invalid_request` | malformed request |
| 400 | `missing_version` | add `Notion-Version` |
| 400 | `invalid_beta` | bad `Notion-Beta` header |
| 400 | `validation_error` | wrong property name/type/shape, read-only property written, size limit — message usually names it |
| 400 | `invalid_grant` | OAuth code/refresh token bad |
| 401 | `unauthorized` | bad token |
| 403 | `restricted_resource` | missing capability or workspace block |
| 403 | `status_change_not_allowed`, `workspace_credits_exhausted`, `agent_credit_limit_reached` | schema-only codes |
| 404 | `object_not_found` | wrong id, **or not shared with the integration**, or database id passed where a data source id is required |
| 404 | `directory_not_found` | schema-only |
| 406 | `row_limit_exceeded` | schema-only |
| 409 | `conflict_error` | collision / transient storage outage; retry later |
| 409 | `idempotency_key_reused`, `agent_deleted` | schema-only |
| 429 | `rate_limited` | see above |
| 500 | `internal_server_error` | transient |
| 502 | `bad_gateway` | transient |
| 503 | `service_unavailable`, `database_connection_unavailable` | transient; writes may have saved |
| 504 | `gateway_timeout` | transient |
| 529 | `service_overload` | back off |

## Debugging 404 `object_not_found`

1. Is the page/database shared with this integration (Connections menu)? 2. Is the id a *database* id where a *data source* id is needed (or vice versa)? Fetch `GET /v1/databases/{id}` to see `data_sources`. 3. Wrong workspace/token? 4. For relation properties, the related database must also be shared.
