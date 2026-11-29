# Errors, rate limits, retries

Source: docs.veryfi.com getting-started/errors, rate-limits, process-a-document.

## Rate limits (per client)

| Endpoint | Limit |
| --- | --- |
| `POST` process document | 60 RPS |
| `GET` list/search documents | **5 RPS** |
| everything else (GET document, PUT, POST line item, ...) | 60 RPS |
| same payload to same endpoint causing the same error | 10 RPM |

Past the limit, every call returns 429 until the rate falls below it, and 429s count toward the limit. `retry-after` header = seconds to wait.

## Errors

Body: `{ "status": "fail", "error": "<message>", "details": [...] }` (details names the bad parameter on 400).

| HTTP | Message / cause | Action |
| --- | --- | --- |
| 400 | "File is corrupted." | re-capture image |
| 400 | "The file type is not supported for this endpoint." / "The file type is not enabled for your client." | convert, or ask Veryfi support to enable the type |
| 400 | "Couldn't download file from provided url." | URL must be public |
| 400 | "Received empty or missing data." | empty, too large, or not found |
| 400 | missing/bad parameter | read `details` |
| 401 | Not Authorized | check CLIENT-ID and key format |
| 403 | "only allowed to company admins." / "This action is not allowed." (wrong verb) / key not permitted for route | permissions |
| 404 | Not found / Document Not Found | wrong id |
| 409 | listed on process endpoint, not described | treat as non-retryable until understood (Python SDK maps 409 to "rate limit"; REST uses 429) |
| 413 | Request body too large | shrink image (≤ 20 MB) |
| 429 | rate limited / "Too many bad requests." | wait `retry-after`, back off |
| 499 | client closed request / lost connection | retry with same Idempotency-Key |
| 500 | "Failed to process documents." | usually invalid file; don't hammer |
| 503 | "Service temporarily unavailable, try again later." | back off, retry |
| 504 | gateway timeout after **120 s**, no body | upload may have completed and been billed — retry **with the same Idempotency-Key** or look it up via GET list (`external_id`) |

## Retry policy

- Retry: 429 (after `retry-after`), 499, 503, 504 — only with a stable `Idempotency-Key` for POST, otherwise you create duplicate documents, duplicate charges and duplicate `document.created` webhooks.
- Don't retry: 400, 401, 403, 404, 413 unchanged.
- Client timeout must exceed 120 s if you want to see the server's own outcome (Python SDK default is 30 s — shorter than the server's limit).
- Useful trick: set `external_id` to your own id so you can find a document after a timeout with `GET /documents?external_id=...`.

## Pagination (search)

`page` (default 1), `page_size` (default 50, max 50), `order_by` (default `-created`), filters `q`, `external_id`, `status`, `tag`, `owner`, `created__gt|gte|lt|lte`, `updated__*`, `date__*`, `track_total_results`. Python SDK names the filter `created_date__gt`; REST uses `created__gt`.

## Security notes

Signed image/pdf URLs expire in 15 min. Keys belong to the account; scoped Bearer keys can be limited by route and expiry. Don't ship `CLIENT_SECRET` to clients. A retention policy and `auto_delete` behavior were not found in the docs read — confirm before assuming receipts are removed from Veryfi after processing.
