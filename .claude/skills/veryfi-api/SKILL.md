---
name: veryfi-api
description: Reference for the Veryfi OCR API (receipts, invoices and other documents) and its Node/Python SDKs. Use when writing, reviewing, or debugging code that sends images or PDFs to Veryfi — authentication headers, the process-a-document request and its parameters, the Document/line-item response shape, confidence scores, boost mode, categories, async processing and webhooks, rate limits, idempotency, and error handling. Also use when a Veryfi call returns 401/403/413/429/504 or receipt fields come back missing.
---

# Veryfi OCR API

Verified against docs.veryfi.com, faq.veryfi.com and the `veryfi-nodejs` / `veryfi-python` READMEs on 2026-11-29. The `/api/` and `/api/receipts-invoices/` index pages returned 403 to the fetcher, so some detail came from linked pages and FAQ articles. Things marked **[unverified]** were not confirmed verbatim. Trust live docs and real responses over this file.

## Basics

- Base URL `https://api.veryfi.com/`. Current partner API path prefix: `/api/v8/partner/`. (Whether v7 is retired was not verified.)
- Required header on every call: `CLIENT-ID: <client id>`. Plus **one** auth header:
  - Legacy standard key (what this repo uses): `AUTHORIZATION: apikey <username>:<api_key>`. The docs spell the header `AUTHORIZATION`; HTTP headers are case-insensitive.
  - Recommended Bearer key: `Authorization: Bearer vrfk_...` (full-access or scoped to routes, optional expiry; admins only).
- Credentials live at `https://app.veryfi.com/api/settings/keys/` (CLIENT_ID, CLIENT_SECRET, username, API key, ENVIRONMENT_URL).
- Optional request signing (HMAC-SHA256 with `CLIENT_SECRET`): headers `X-Veryfi-Request-Signature` + `X-Veryfi-Request-Timestamp` (Unix ms), valid 30 min. SDKs do it for you.
- Content: JSON (`Content-Type: application/json`) or `multipart/form-data` for file upload.

## Endpoints

| Task | Call |
| --- | --- |
| Process a document | `POST /api/v8/partner/documents` |
| Search documents | `GET /api/v8/partner/documents` (page, page_size ≤ 50, order_by, q, external_id, status, tag, created__gt/gte/lt/lte, ...) — **5 RPS limit** |
| Get a document | `GET /api/v8/partner/documents/{id}` (`bounding_boxes`, `confidence_details` query flags) |
| Update a document | `PUT /api/v8/partner/documents/{id}` (JSON; fields like `category`, `total`, `vendor`, `line_items`, `status`, `notes`) |
| Delete a document | `DELETE /api/v8/partner/documents/{id}` |
| Create line item | `POST /api/v8/partner/documents/{id}/line-items` |
| Add tag | `PUT /api/v8/partner/documents/{id}/tags` body `{ "name": "..." }` |
| Webhooks | `GET/POST /api/v8/partner/settings/webhooks`, confirm at `.../webhooks/confirm` |

Other products on the same API (not covered here): checks, W-2/W-8BEN-E/W-9, business cards, bank statements, contracts, classification, document splitting, fraud detection, markdown parse.

## Process a receipt — minimal pattern

```js
const axios = require('axios');
const res = await axios.post('https://api.veryfi.com/api/v8/partner/documents', {
  file_data: base64,            // or file_url / file_urls
  file_name: 'receipt.jpg',
  document_type: 'receipt',     // see "Gaps": not confirmed as a request param
  categories: ['Food', 'Transport'],
  confidence_details: true,     // fields come back as { value, score, ocr_score, ... }
  bounding_boxes: false,
}, {
  headers: {
    'CLIENT-ID': process.env.VERYFI_CLIENT_ID,
    'Authorization': `apikey ${process.env.VERYFI_AUTHORIZATION}`, // "username:api_key"
    'Idempotency-Key': crypto.randomUUID(), // same key on retry => no duplicate/charge
  },
  timeout: 125000,              // server may take up to 120 s before 504
});
const doc = res.data;           // 201 -> Document
```

Fastest/cheapest upload path: `multipart/form-data` with a `file` part (a zip is treated as one document). `file_data` (base64) is documented as the least efficient.

## Rules that cause the most bugs

1. **Field shape depends on flags.** With `confidence_details` or `bounding_boxes` true, extracted fields are objects (`{ value, score, ocr_score, enriched, rotation, bounding_box, bounding_region }`) and `value` may be `null`. Without them, the plain shape (bare values) is **[unverified]**. Code must read `field?.value ?? field` or always set `confidence_details: true`. Never assume a field exists — `null` means nothing was extracted.
2. **Currency is not IDR by default.** Check `currency_code` (ISO 4217); `exch_rate` is document/account-default rate. Pass `country: 'ID'` as a hint for local receipts.
3. **Retries cause duplicate documents and charges** unless you send `Idempotency-Key` (≤255 chars). A 504 (after ~120 s, no body) often means the upload still completed and was billed — retry with the **same** key.
4. **Rate limits:** POST documents 60 RPS, GET list 5 RPS, others 60 RPS, per client; identical payload + same error 10 RPM. After a 429 everything 429s until the rate drops (429s count). Honor the `retry-after` header (seconds).
5. **Limits:** file 250 B–20 MB (FAQ says min 1 KB), images ≥100×100 px (≈1000 px short side recommended; 300 DPI for PDFs), 15 pages per call by default (`max_pages_to_process`). Enabled types: avif bmp csv eml gif heic heif htm html jpeg jpg ofd pdf png webp xls xlsx (+zip on new accounts; doc/docx/odt/rtf/txt on request). Stored URLs `img_url`, `pdf_url`, `img_thumbnail_url` expire in 15 min — re-GET the document for fresh ones.
6. **`boost_mode: true`** skips enrichment (address checks, categorization, auto-rotate, blur/duplicate/fraud detection, PDF conversion) for speed. It is incompatible with `categories` and fraud fields.
7. **`categories`** is a JSON array of strings in the REST docs (the FAQ says comma-separated for some contexts). The response gives `category` and `line_items[].category`. Treat the result as a suggestion; validate it against your own list.
8. **Dates** come as ISO-like strings, often `"2018-10-17 09:03:00"` (space, no `T`). Accepted range: 50 years back, 3 months forward. Timestamp filters are UTC.
9. **Deprecated:** `detailed` (use `confidence_details`/`bounding_boxes`), `detect_blur` (use `meta.pages.is_blurry`), top-level `total_pages`/`img_blur`/`is_blurry`/`reference_number` (use `meta.*` / `id`).
10. **Secrets:** never log or commit `CLIENT_ID`, `CLIENT_SECRET`, username or api key; don't log `ocr_text` or image URLs (receipts are personal data).

## Error quick map

400 corrupted/unsupported/missing params (message names the cause) · 401 Not Authorized · 403 admin-only or wrong verb or key not permitted for route · 404 Document Not Found · 413 body too large · 429 rate limited (use `retry-after`) · 499 client closed · 500 failed to process (bad file) · 503 maintenance, retry · 504 after 120 s — **may have succeeded**. Body: `{ "status": "fail", "error": "...", "details": [...] }`. Full table: `references/errors-limits.md`.

## References (load only what you need)

- `references/process-and-response.md` — every request parameter with defaults, input methods, the Document response fields, line item fields and types.
- `references/async-webhooks.md` — async mode, webhook registration, payload, signature, retry behavior.
- `references/errors-limits.md` — rate limits, error table, retry guidance, file requirements.
- `references/sdk.md` — Node and Python SDK constructors and methods, REST mapping, doc discrepancies.
- `references/wa-bot-notes.md` — how `receipt.js` in this repo uses Veryfi and what to verify (project-specific; ignore in other repos).

## Gaps (not verified)

Plain (non-detailed) response shape; whether `document_type` and `auto_delete` are accepted request parameters on v8 (neither appeared in the parameter table that was read); `compute_line_confidence`; v7 status; data retention and pricing; line-item/tag endpoint paths other than create-line-item and add-tag; update-document full field list; Indonesian-language support specifics (docs say 38 languages / 91 currencies; `IDR` and country `ID` exist in the enums). Check the live docs before relying on any of these.
