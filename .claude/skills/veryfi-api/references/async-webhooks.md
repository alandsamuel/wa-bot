# Async processing and webhooks

Source: docs.veryfi.com getting-started/sync-vs-async-processing and webhook pages (via a summary; the webhook page itself was not read in full — verify signature handling against a real payload).

## Flow

1. `POST /api/v8/partner/documents` with `"async": true` → immediate `{ "id": 123456789 }`.
2. Veryfi POSTs your webhook: `{ "event": "document.created", "data": { "id": 123456789, "created": "2021-10-20 15:27:26" } }`. Failure event: `document.failed`.
3. Your handler calls `GET /api/v8/partner/documents/{id}` for the result.

## Signature

Header `x-veryfi-signature` = base64(HMAC-SHA256(payload, `CLIENT_SECRET`)). The docs' three validation samples serialize the payload differently (Python `str(dict)`, JSON with replacements, PHP) — validate against a captured raw body before trusting your implementation, and compare in constant time.

## Delivery

Success = response status < 400. Connection timeout 5 s, response timeout 60 s (respond within ~10 s). Four attempts total; first retry after 5 min with geometric back-off. Not exactly-once → make handlers idempotent (key by document id). After all attempts fail, two admin emails are sent.

## Registering a webhook (Partner API)

1. `POST /api/v8/partner/settings/webhooks` `{ "url": "https://..." }` → Veryfi sends `{ "event": "subscription", "data": { "secret": "...", "created": "..." } }` to that URL.
2. `POST /api/v8/partner/settings/webhooks/confirm` `{ "url": "...", "secret": "..." }` → 204.
3. `GET /api/v8/partner/settings/webhooks` lists `pending` and `confirmed`.

URL rules: HTTPS, public address, not on `veryfi.com`. Pending secret expires after 1 day. A Bearer API key can carry its own webhook URL that overrides the account-level one.

## When to use async

Long/multi-page documents, bulk processing, or when a request might exceed the 120 s sync limit (504). For a single-user chat bot, sync is simpler, but you need a timeout above 120 s or an `Idempotency-Key`-guarded retry.
