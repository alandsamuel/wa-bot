# Veryfi SDKs

Source: github.com/veryfi/veryfi-nodejs, github.com/veryfi/veryfi-python, veryfi.github.io/veryfi-nodejs (JSDoc generated Dec 2024).

The repo being worked on calls the REST API directly with `axios`; the SDK is optional. The SDK builds headers, signs requests with `CLIENT_SECRET`, accepts file paths/streams/base64, and returns parsed JSON.

## Node (`@veryfi/veryfi-sdk`)

```js
const Client = require('@veryfi/veryfi-sdk');
const client = new Client(client_id, client_secret, username, api_key); // positional; no documented options
```

Methods (JSDoc): `process_document`, `process_document_from_url`, `process_document_from_base64`, `process_document_from_stream`, `get_documents`, `get_document`, `update_document`, `delete_document`, `add_tag`, `add_tags`, `get_document_tags`, `replace_tags`, `delete_tags`, plus `process_*`/`get_*`/`delete_*` for checks, W-2, W-8BEN-E, W-9, business cards, bank statements. README also shows `create_line_item`, `get_document_line_items`, `process_contract_from_url`, `process_markdown_document_from_url`, `classify_document_from_url`, `extract_document_from_url`.

```js
client.process_document(file_path, categories);
client.process_document_from_url(url, null, categories, false, false, external_id); // positional
client.process_document(file_path, categories, false, { thinking: 'light' });      // 'light' | 'deep'
client.update_document(id, { category: 'Food', total: 11.23 });
```

Caveats: README mixes Python keyword syntax into JS examples; method name `process_document_url` (README prose) vs `process_document_from_url` (JSDoc) — check `Object.getOwnPropertyNames(Client.prototype)`; the JSDoc is a Dec 2024 snapshot and lacks newer methods. No documented error handling or timeout option.

## Python (`veryfi`, Python ≥ 3.9)

```python
from veryfi import Client
client = Client(client_id="...", client_secret="...", username="...", api_key="...",
                base_url="https://api.veryfi.com/api/", api_version="v8", timeout=30)
```

Env for CLI: `VERYFI_CLIENT_ID`, `VERYFI_CLIENT_SECRET`, `VERYFI_USERNAME`, `VERYFI_API_KEY`, `VERYFI_BASE_URL`, `VERYFI_API_VERSION`, `VERYFI_TIMEOUT`.

Methods: `process_document(file_path, categories, thinking=...)`, `process_document_url(file_url, categories, boost_mode, external_id, max_pages_to_process)`, `split_and_process_pdf(_url)`, `get_documents(q, created_date__gt, ...)`, `get_document`, `update_document(id, **fields)`, `delete_document`, `get_line_items`, `add_line_item`, `update_line_item`, `delete_line_item`, `add_tag(s)`, `get_tags`, `delete_tags`, `process_any_document*`, `classify_document(_url)`.

Errors: `UnauthorizedAccessToken` (401), `BadRequest` (400), `ResourceNotFound` (404), `UnexpectedHTTPMethod` (405), `AccessLimitReached` (409 — REST says 429), `InternalError` (500), `ServiceUnavailable` (503). CLI exit codes: 0 ok, 2 bad args/credentials, 1–255 = HTTP status, 70 unexpected.

## Doc discrepancies seen

- Min file size: 250 B (API docs) vs 1 KB (FAQ).
- Pages parameter: `max_pages_to_process` vs `max_processed_pages`.
- Rate-limit status: 429 (REST) vs 409 (Python SDK mapping).
- Categories: array (REST) vs comma-separated (FAQ).
- Search filter: `created__gt` (REST) vs `created_date__gt` (Python).
- `confidence_details` marked deprecated on 2024-12-27 in one summary; the parameter table read did not show that **[unverified]**.
