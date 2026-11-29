const axios = require('axios');
const { MESSAGES, TIMEZONE } = require('./constants');
const logger = require('./logger');
const moment = require('moment-timezone');
require('dotenv').config();

/**
 * A receipt failure whose `message` is safe to show to the user as-is.
 * `cause` keeps the original error for logging.
 */
class ReceiptError extends Error {
    constructor(userMessage, cause) {
        super(userMessage);
        this.name = 'ReceiptError';
        this.cause = cause;
    }
}

/** Maps a failed Veryfi request (axios error) to a ReceiptError with an actionable message. */
function toReceiptError(error) {
    const status = error.response?.status;
    const timedOut = error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT';

    let userMessage = MESSAGES.RECEIPT_FAILED;
    if (status === 401 || status === 403) {
        userMessage = MESSAGES.RECEIPT_NOT_CONFIGURED;
    } else if (status === 429) {
        userMessage = MESSAGES.RECEIPT_RATE_LIMITED;
    } else if (status === 413) {
        userMessage = MESSAGES.RECEIPT_IMAGE_TOO_LARGE;
    } else if (status === 400) {
        userMessage = MESSAGES.RECEIPT_UNREADABLE;
    } else if (timedOut || [499, 503, 504].includes(status)) {
        userMessage = MESSAGES.RECEIPT_UNAVAILABLE;
    }
    return new ReceiptError(userMessage, error);
}

// Veryfi API Configuration
const VERYFI_API_URL = 'https://api.veryfi.com/api/v8/partner/documents';
const VERYFI_CLIENT_ID = process.env.VERYFI_CLIENT_ID;
const VERYFI_AUTHORIZATION = process.env.VERYFI_AUTHORIZATION;

// Veryfi processes synchronously and answers 504 after 120 s, so wait slightly longer than that
// instead of giving up at 30 s on a request Veryfi may still complete (and bill).
const VERYFI_TIMEOUT_MS = 130000;
const RETRYABLE_STATUSES = [429, 499, 503, 504];
const DEFAULT_RETRY_DELAY_MS = 2000;
const MAX_RETRY_DELAY_MS = 10000;
const MAX_IDEMPOTENCY_KEY_LENGTH = 255;

// The bot tracks IDR; Veryfi reports other currencies as-is, so they are flagged to the user
const DEFAULT_CURRENCY = 'IDR';

// Supported image formats
const SUPPORTED_IMAGE_FORMATS = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/bmp'];

/**
 * Validates if the message contains an image
 * @param {Object} message - WhatsApp message object
 * @returns {boolean} True if message contains a supported image
 */
function isImageMessage(message) {
    return message.hasMedia && message.type === 'image';
}

/**
 * Downloads media from WhatsApp message
 * @param {Object} message - WhatsApp message object
 * @returns {Promise<Buffer>} Media buffer
 * @throws {ReceiptError} when the download fails or returns no data
 */
async function downloadMediaFromMessage(message) {
    try {
        const media = await message.downloadMedia();
        if (!media?.data) {
            throw new Error('WhatsApp returned no media data');
        }
        return Buffer.from(media.data, 'base64');
    } catch (error) {
        logger.error('Error downloading media from message:', error);
        throw new ReceiptError(MESSAGES.RECEIPT_DOWNLOAD_FAILED, error);
    }
}

/**
 * Converts buffer to base64 string
 * @param {Buffer} buffer - File buffer
 * @returns {string} Base64 encoded string
 */
function bufferToBase64(buffer) {
    return buffer.toString('base64');
}

/** True for failures that are worth one more try: throttling, overload/timeouts, dropped connections. */
function isRetryable(error) {
    const status = error.response?.status;
    if (status) return RETRYABLE_STATUSES.includes(status);
    return true; // no response at all: timeout or network error
}

/** Delay before retrying: Veryfi's `retry-after` on a 429 (capped), else the default. */
function retryDelayFor(error, defaultDelayMs) {
    const retryAfterSeconds = Number(error.response?.headers?.['retry-after']);
    if (retryAfterSeconds > 0) {
        return Math.min(retryAfterSeconds * 1000, MAX_RETRY_DELAY_MS);
    }
    return defaultDelayMs;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Processes receipt image with Veryfi API
 *
 * Veryfi bills per document, and a request that times out client-side may still have been
 * processed. When an `idempotencyKey` is given it is sent as the `Idempotency-Key` header, which
 * makes a retry of the same upload safe (no second charge, no duplicate document), so one retry
 * is attempted for transient failures. Without a key no retry is made.
 *
 * @param {Buffer} imageBuffer - Image file buffer
 * @param {string} fileName - Name of the file
 * @param {Object} [options]
 * @param {string} [options.idempotencyKey] - Stable per-upload key (also used as `external_id`)
 * @param {number} [options.retryDelayMs] - Delay before the retry when Veryfi gives no `retry-after`
 * @returns {Promise<Object>} Extracted receipt data from Veryfi
 * @throws {ReceiptError}
 */
async function processReceiptWithVeryfi(imageBuffer, fileName, options = {}) {
    const { retryDelayMs = DEFAULT_RETRY_DELAY_MS } = options;
    const idempotencyKey = options.idempotencyKey ? String(options.idempotencyKey).slice(0, MAX_IDEMPOTENCY_KEY_LENGTH) : undefined;

    try {
        if (!VERYFI_CLIENT_ID || !VERYFI_AUTHORIZATION) {
            logger.error('Missing Veryfi credentials in environment variables');
            throw new ReceiptError(MESSAGES.RECEIPT_NOT_CONFIGURED);
        }

        // Convert buffer to base64
        const base64Data = bufferToBase64(imageBuffer);

        // Prepare request payload
        const payload = {
            file_data: base64Data,
            file_name: fileName,
            categories: [],
            tags: ['whatsapp'],
            document_type: 'receipt',
            auto_delete: false,
            boost_mode: false,
            confidence_details: true,
            bounding_boxes: false,
            country: 'ID' // OCR hint: Indonesian receipts (IDR, DD/MM/YYYY dates)
        };
        if (idempotencyKey) {
            payload.external_id = idempotencyKey;
        }

        const headers = {
            'Content-Type': 'application/json',
            'Accept': 'application/json',
            'CLIENT-ID': VERYFI_CLIENT_ID,
            'Authorization': `apikey ${VERYFI_AUTHORIZATION}`
        };
        if (idempotencyKey) {
            headers['Idempotency-Key'] = idempotencyKey;
        }

        let attempt = 0;
        const request = () => {
            attempt += 1;
            logger.debug(`Veryfi request attempt ${attempt}: POST ${VERYFI_API_URL}`, {
                fileName,
                imageBytes: imageBuffer.length,
                idempotencyKey: idempotencyKey || null,
                timeoutMs: VERYFI_TIMEOUT_MS
            });
            return axios.post(VERYFI_API_URL, payload, { headers, timeout: VERYFI_TIMEOUT_MS });
        };
        const startedAt = Date.now();

        let response;
        try {
            response = await request();
        } catch (error) {
            if (!idempotencyKey || !isRetryable(error)) {
                throw error;
            }
            const delay = retryDelayFor(error, retryDelayMs);
            logger.warn(`Veryfi request failed (${error.response?.status || error.code || error.message}); retrying once in ${delay}ms`);
            await sleep(delay);
            response = await request();
        }

        logger.debug(`Veryfi responded ${response.status ?? '(no status)'} in ${Date.now() - startedAt}ms`, summarizeVeryfiDocument(response.data));
        return response.data;
    } catch (error) {
        if (error instanceof ReceiptError) {
            throw error;
        }
        logger.error('Error processing receipt with Veryfi:', error.message);
        if (error.response) {
            logger.error('Veryfi API error:', error.response.status, error.response.data);
        }
        throw toReceiptError(error);
    }
}

/** Non-sensitive digest of a Veryfi document for debug output (no OCR text, image URLs or card digits). */
function summarizeVeryfiDocument(data) {
    if (!data || typeof data !== 'object') return { data: data ?? null };
    return {
        id: data.id,
        vendor: fieldValue(data.vendor?.name),
        total: fieldValue(data.total),
        totalScore: data.total?.score,
        currency: fieldValue(data.currency_code),
        date: fieldValue(data.date),
        lineItems: Array.isArray(data.line_items) ? data.line_items.length : 0
    };
}

/**
 * Reads a Veryfi field, which is either `{ value, score, ... }` (confidence_details: true)
 * or a bare value. Returns undefined when the field is absent.
 */
function fieldValue(field) {
    return field !== null && typeof field === 'object' ? field.value : field;
}

/**
 * Normalizes a Veryfi date (e.g. "2026-01-30" or "2026-01-30 00:00:00") to YYYY-MM-DD,
 * which is what Notion's date property expects. Falls back to today in Jakarta.
 */
function normalizeReceiptDate(value) {
    const match = typeof value === 'string' && value.match(/^(\d{4}-\d{2}-\d{2})/);
    return match ? match[1] : moment().tz(TIMEZONE).format('YYYY-MM-DD');
}

/**
 * Formats receipt data into a readable message
 * @param {Object} receiptData - Extracted receipt data from Veryfi
 * @returns {string} Formatted receipt message
 */
function formatReceiptMessage(receiptData) {
    const vendor = fieldValue(receiptData.vendor?.name) || 'Unknown';
    const total = fieldValue(receiptData.total) || 0;
    const currency = fieldValue(receiptData.currency_code) || DEFAULT_CURRENCY;
    const receiptDate = normalizeReceiptDate(fieldValue(receiptData.date));
    const lineItems = receiptData.line_items || [];

    let message = '📄 Receipt Details\n';
    message += `${'='.repeat(50)}\n\n`;
    message += `🏪 Merchant: ${vendor}\n`;
    message += `📅 Date: ${receiptDate}\n`;
    message += `💰 Total: ${currency} ${total}\n\n`;

    if (lineItems.length > 0) {
        message += '📋 Items:\n';
        lineItems.slice(0, 10).forEach((item) => {
            const description = item.description || 'Unknown item';
            const quantity = item.quantity || 1;
            const price = item.total || item.unit_price || 0;
            message += `   • ${description} (x${quantity}) - ${currency} ${price}\n`;
        });
        if (lineItems.length > 10) {
            message += `   ... and ${lineItems.length - 10} more items\n`;
        }
    }

    if (currency !== DEFAULT_CURRENCY) {
        message += `\n${MESSAGES.RECEIPT_CURRENCY_WARNING.replace('{currency}', () => currency)}\n`;
    }

    message += `\n${'='.repeat(50)}\n`;
    message += `✅ Receipt processed successfully!\n`;
    message += `Receipt ID: ${receiptData.id || 'N/A'}`;

    return message;
}

/**
 * Extracts relevant data from receipt for Notion storage
 * @param {Object} receiptData - Extracted receipt data from Veryfi
 * @returns {Object} Formatted data for Notion
 */
function extractReceiptForNotion(receiptData) {
    // Handle both nested value structure and direct values
    const vendor = fieldValue(receiptData.vendor?.name) || 'Receipt';
    const total = Number(fieldValue(receiptData.total)) || 0;

    return {
        description: vendor,
        amount: Math.round(total),
        date: normalizeReceiptDate(fieldValue(receiptData.date))
    };
}

/**
 * Main handler for receipt processing from WhatsApp message
 * Returns extracted data without storing to Notion
 * @param {Object} message - WhatsApp message object
 * @returns {Promise<Object|null>} Extracted receipt data, or null if the message is not an image
 * @throws {ReceiptError} for any failure once an image was detected; its message is user-facing
 */
async function handleReceiptMessage(message) {
    // Check if message contains an image
    if (!isImageMessage(message)) {
        return null; // Not an image, don't process
    }

    try {
        // Send processing indicator
        await message.react('⏳');

        // Download media from message
        logger.debug('Downloading media from WhatsApp message...');
        const imageBuffer = await downloadMediaFromMessage(message);
        logger.debug(`Downloaded ${imageBuffer.length} bytes (message id ${message.id?._serialized || 'n/a'})`);

        // Get filename from message
        const fileName = message.filename || `receipt_${Date.now()}.jpg`;

        // Process receipt with Veryfi
        logger.info('Processing receipt with Veryfi API...');
        // The WhatsApp message id is stable, so it keys Veryfi's idempotency for this one upload
        const receiptData = await processReceiptWithVeryfi(imageBuffer, fileName, {
            idempotencyKey: message.id?._serialized
        });

        // Extract data for Notion
        const receiptForNotion = extractReceiptForNotion(receiptData);
        logger.debug('Extracted for Notion:', receiptForNotion);
        if (!(receiptForNotion.amount > 0)) {
            // Saving a 0 expense silently would corrupt the monthly totals and budget alerts
            throw new ReceiptError(MESSAGES.RECEIPT_NO_TOTAL);
        }

        await message.react('✅');
        logger.info('Receipt extracted successfully from Veryfi');

        // Return extracted data for further processing
        return {
            receiptData,
            receiptForNotion,
            formattedMessage: formatReceiptMessage(receiptData)
        };
    } catch (error) {
        logger.error('Error in handleReceiptMessage:', error);
        await message.react('❌');
        throw error instanceof ReceiptError ? error : new ReceiptError(MESSAGES.RECEIPT_FAILED, error);
    }
}

module.exports = {
    ReceiptError,
    toReceiptError,
    handleReceiptMessage,
    isImageMessage,
    downloadMediaFromMessage,
    processReceiptWithVeryfi,
    formatReceiptMessage,
    extractReceiptForNotion,
    normalizeReceiptDate,
    bufferToBase64
};
