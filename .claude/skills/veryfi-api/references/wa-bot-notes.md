# How wa-bot uses Veryfi (project-specific)

Only relevant inside this repository. See `AGENT.md` ("Receipts") for the architecture. Code: `receipt.js`; consumer: `index.js` (`handleNonCommandMessage`) and `handler.js` (`startReceiptFlow`, `handleReceiptConfirmation`, `handleCategoryInput`).

## Current behavior

- `processReceiptWithVeryfi(buffer, fileName, { idempotencyKey, retryDelayMs })` POSTs JSON to `https://api.veryfi.com/api/v8/partner/documents` with `file_data` (base64), `file_name`, `categories: []`, `tags: ['whatsapp']`, `document_type: 'receipt'`, `auto_delete: false`, `boost_mode: false`, `confidence_details: true`, `bounding_boxes: false`, `country: 'ID'`, and `external_id` (= the idempotency key, when given). Headers: `CLIENT-ID`, `Authorization: apikey ${VERYFI_AUTHORIZATION}` (value is `username:api_key`), and `Idempotency-Key` when a key is given. axios `timeout: 130000` (Veryfi's sync limit is 120 s).
- The key is the WhatsApp `message.id._serialized` (truncated to 255 chars). **Only with a key**, one retry is made for 429/499/503/504, client timeouts and network errors, waiting `retry-after` (capped at 10 s) or `retryDelayMs` (default 2 s). 400/401/403/413/500 are never retried.
- Env: `VERYFI_CLIENT_ID`, `VERYFI_AUTHORIZATION`. They are read at module load (`receipt.js` top), so changes need a restart (and tests must set them before `require`).
- Fields are read through `fieldValue` (accepts `{ value }` or a bare value): `vendor.name`, `total`, `date`, `currency_code`, plus `line_items[]` (`description`, `quantity`, `total || unit_price`). `extractReceiptForNotion` returns `{ description: vendor, amount: Math.round(total), date }` with `date` normalized to `YYYY-MM-DD` (fallback: today in Asia/Jakarta).
- Only `message.type === 'image'` is handled (`isImageMessage`). `SUPPORTED_IMAGE_FORMATS` is defined but unused.
- Failures are `ReceiptError`s with a user-facing message (see the mapping in `toReceiptError`); a total that rounds to ≤ 0 is rejected (`RECEIPT_NO_TOTAL`); a non-IDR `currency_code` adds a warning to the receipt message. The toggle is checked before the OCR call, so a disabled feature costs nothing.

## Still open / worth verifying

1. **Currency conversion:** non-IDR receipts are only flagged, not converted; the number is stored as IDR.
2. **Unconfirmed request params:** `document_type` and `auto_delete` did not appear in the v8 parameter table that was read. They may be ignored; confirm in the live docs before relying on `auto_delete: false` for retention behavior.
3. **Categories:** `categories: []` lets Veryfi pick its own; the bot's categories come from Notion (`getCategories`). Passing the Notion category list would make the suggestion usable (and `boost_mode` must stay false). The bot currently ignores Veryfi's `category`.
4. **Idempotency semantics:** the retry relies on Veryfi deduplicating by `Idempotency-Key` as documented; this has not been exercised against the live API (tests mock `axios`). Confirm that a repeated key returns the original document and is not billed twice.
5. **Privacy:** don't log `receiptData` (contains `ocr_text`, image URLs, card digits). `receipt.js` logs only status messages and error status/body on failure.
6. **Cost:** every image a whitelisted user sends hits Veryfi (billable) when the receipt toggle is on; a user re-sending the same photo is a new message id and is billed again.
7. **Tests:** `test/test-receipt-errors.js`, `test-receipt-parsing.js` and `test-receipt-request.js` mock `axios.post`. `test/test-receipt.js` mocks `processReceiptWithVeryfi` itself. Nothing hits the real API.
