# Process a document: request and response

Source: docs.veryfi.com/api/receipts-invoices/process-a-document (partially read; remainder from a summary), FAQ articles on file requirements, boost mode, confidence scores, bounding boxes, categories.

## Request: `POST /api/v8/partner/documents`

Optional header `Idempotency-Key` (string ≤ 255). Use a new UUID per upload; reuse only when retrying the same upload (a retry then returns the original document).

### Input (choose one)

| Name | Where | Notes |
| --- | --- | --- |
| `file` | multipart | binary; fastest; a zip counts as one document |
| `file_data` | JSON | base64, raw or data URI; "least effective" |
| `file_url` | JSON | public URL |
| `file_urls` | JSON | array of public URLs |
| `package_path` + `bucket` | JSON | S3 object |
| `file_name` | both | non-empty; helps detect file type |

### Options

| Name | Type | Default | Notes |
| --- | --- | --- | --- |
| `external_id` | string | — | your id for mapping |
| `categories` | string[] | `[]` | custom category list; incompatible with `boost_mode` |
| `tags` | string[] | `[]` | user tags |
| `boost_mode` | bool | false | skip enrichment steps for speed |
| `confidence_details` | bool | — | return `score` / `ocr_score` per field |
| `bounding_boxes` | bool | — | return `bounding_box` / `bounding_region` per field |
| `async` | bool | false | process via webhooks; response is `{ "id": N }` |
| `max_pages_to_process` | int | 15 | schema text elsewhere says `max_processed_pages` — discrepancy |
| `parse_address` | bool | false | adds `parsed_address` |
| `compute` | bool | true | enrichments to fill missing fields |
| `crop_document` | bool | on | set false to disable cropping |
| `country` | ISO-3166 enum | — | hint for currency/locale (e.g. `ID`) |
| `allowed_async_enrichments` | enum[] | account default | `duplicates`, `similar_documents`, `line_item_expansion`, `line_item_categorization`, `line_item_custom_categorization`, `xero_line_coding`, `address_parsing`, `fraud`, `rules`, `vendor_resolution`; `[]` = none |
| `detailed` | bool | — | **deprecated 2023-08-20** |
| `detect_blur` | bool | false | **deprecated** — use `meta.pages.is_blurry` |

SDK READMEs also mention a `thinking: "light" | "deep"` option on process calls (must be enabled on the account) — not seen in the REST parameter table **[unverified]**.

### Response

201 → Document (sync). 400, 403, 404, 409, 413, 429, 499, 500, 503, 504 as errors.

## Document fields

Top level (verbatim from schema): `id` (int), `external_id`, `created_date`, `updated_date`, `pdf_url`, `img_url`, `img_thumbnail_url` (signed, expire 15 min), `img_file_name`, `accounting_entry_type` (`debit|credit`), `custom_fields`, `duplicate_of`, `exch_rate`, `is_approved`, `is_document`, `is_duplicate`, `model`, `notes`, `ocr_text`, `payment_links[]`, `status` (`processed|reviewed|archived`), `tags[]`, `line_items[]`.

From a summary **[unverified verbatim]**: `meta` (`total_pages`, `processed_pages`, `pages[]` incl. `is_blurry`, `source_documents`, `fraud`, `owner`, `duplicates`), `warnings`, `language` (BCP-47, by confidence), `ocr_score`, `original_file_name`, `source` (default `api`), `device_id`.

Receipt-relevant fields **[from summary; names are standard Veryfi but field-by-field shape was not verified]**: `vendor` (`name`, `address`, `email`, `country_code`, `lat`, `lng`, `logo`, ...), `total`, `subtotal`, `tax`, `tip`, `discount`, `rounding`, `date`, `currency_code`, `country_code`, `document_type`, `category`, `payment` (`type`, `card_number`, `display_name`, ...), `reference_number` (deprecated).

### Detailed field object (when `confidence_details` / `bounding_boxes` set)

`{ value (nullable), score 0–1, ocr_score 0–1, enriched?, rotation 0|90|180|270, bounding_region [x1,y1..x4,y4], bounding_box [page,x1,y1,x2,y2] }`. `value: null` = nothing extracted. `line_items` and `tax_lines` carry no scores; scores are in `line_items_with_scores` / `tax_lines_with_scores`. Fields changed by PUT or business rules lose scores. Suggested confidence cutoff: 0.7–0.9 depending on tolerance. Bounding coords are normalized 0–1 against `img_url` before rotation; `bounding_region` has no page number, use `bounding_box[0]` on multi-page.

### Line item

Required: `id`, `order`, `text` (≤1000), `type`, `description` (≤1000). `type` ∈ room, tax, parking, service, fee, delivery, product, food, alcohol, tobacco, transportation, fuel, refund, discount, payment, giftcard, donation, toll, lottery.
Optional: `tags`, `full_description`, `normalized_description`, `price`, `quantity`, `total`, `subtotal`, `gross_total`, `net_total`, `discount`, `discount_price`, `discount_rate`, `tax`, `tax_rate`, `tax_lines[]` (`name`, `rate`, `total`, `base`, `order`, `code`, `total_inclusive`), `sku`, `upc`, `reference`, `section`, `unit_of_measure`, `category`, `country_of_origin`, `custom_fields`, `custom_categories[]`, `date`, `start_date`, `end_date`, `hsn`, `lot`, `tax_code`, `manufacturer`, `weight`, `product_info` (`brand`, `expanded_description`, `category[]`), `product_details[]`.

### Document types (enum in schema)

`check, credit_note, invoice, long_receipt, other, packing_slip, purchase_order, receipt, statement, w2, w8, w9, remittance_advice, contract`. There is no dedicated "document types" page; classification lives under `/api/classify/classify-a-document/` (not read).

## File requirements

- Types: see SKILL.md rule 5. Errors: "The file type is not enabled for your client." (account setting) vs "The file type is not supported for this endpoint."
- Size 20 MB max via API (10 MB web uploader). Min 250 bytes per docs / 1 KB per FAQ (except txt/csv).
- Images ≥ 100×100 px; ~1000 px short side recommended; 300 DPI for PDFs; heavy compression reduces accuracy.
- Multiple pages as one document: zip them. PDFs containing several documents: use split-and-process / Document Splitting.

## Features

- **boost_mode** skips: vendor address/VAT checks, field enrichment (`compute`), logo search, auto-rotation, blur and barcode detection, duplicate detection, PDF conversion, categorization, fraud fields.
- **Categories**: default smart categorization uses a list managed in the web portal (Data Transformations → Categories). Response: `category`, `default_category`, `line_items[].category`; `custom_categories` only when a custom taxonomy exists.
- **Currency/locale**: `currency_code` ISO 4217 (includes `IDR`); `country` hint enum includes `ID`; landing page claims 91 currencies and 38 languages.
- **Idempotency & duplicates**: `is_duplicate` / `duplicate_of` come from duplicate detection (disabled in boost mode).
