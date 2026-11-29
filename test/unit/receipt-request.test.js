// The Veryfi request: idempotency, country hint, timeout, and the single safe retry.
jest.mock('axios');

process.env.VERYFI_CLIENT_ID = 'client';
process.env.VERYFI_AUTHORIZATION = 'user:key';

const axios = require('axios');
const receipt = require('../../receipt');
const { MESSAGES } = require('../../constants');

const buffer = Buffer.from('img');
const OK = { data: { id: 42 } };

function failure(status, extra = {}) {
    const error = new Error(`request failed ${status || extra.code}`);
    if (status) error.response = { status, data: {}, headers: extra.headers || {} };
    if (extra.code) error.code = extra.code;
    return error;
}

beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
    jest.restoreAllMocks();
});

describe('request shape', () => {
    test('sends the idempotency key as header and external_id, with the ID country hint', async () => {
        axios.post.mockResolvedValueOnce(OK);

        await receipt.processReceiptWithVeryfi(buffer, 'r.jpg', { idempotencyKey: 'true_6281@c.us_ABC' });

        const [url, payload, config] = axios.post.mock.calls[0];
        expect(url).toBe('https://api.veryfi.com/api/v8/partner/documents');
        expect(config.headers['Idempotency-Key']).toBe('true_6281@c.us_ABC');
        expect(payload.external_id).toBe('true_6281@c.us_ABC');
        expect(payload.country).toBe('ID');
        expect(payload.file_name).toBe('r.jpg');
        expect(config.headers['CLIENT-ID']).toBe('client');
        expect(config.headers.Authorization).toBe('apikey user:key');
    });

    test('waits longer than Veryfi\'s own 120 s limit', async () => {
        axios.post.mockResolvedValueOnce(OK);
        await receipt.processReceiptWithVeryfi(buffer, 'r.jpg');
        expect(axios.post.mock.calls[0][2].timeout).toBeGreaterThan(120000);
    });

    test('keeps working with the two-argument signature and sends no idempotency headers', async () => {
        axios.post.mockResolvedValueOnce(OK);

        await expect(receipt.processReceiptWithVeryfi(buffer, 'r.jpg')).resolves.toEqual({ id: 42 });

        const [, payload, config] = axios.post.mock.calls[0];
        expect(config.headers['Idempotency-Key']).toBeUndefined();
        expect(payload.external_id).toBeUndefined();
    });

    test('truncates the key to the 255 characters Veryfi accepts', async () => {
        axios.post.mockResolvedValueOnce(OK);
        await receipt.processReceiptWithVeryfi(buffer, 'r.jpg', { idempotencyKey: 'k'.repeat(400) });
        expect(axios.post.mock.calls[0][2].headers['Idempotency-Key']).toHaveLength(255);
    });
});

describe('retry', () => {
    const opts = { idempotencyKey: 'key-1', retryDelayMs: 0 };

    test.each([
        ['429', failure(429)],
        ['499', failure(499)],
        ['503', failure(503)],
        ['504', failure(504)],
        ['client timeout', failure(undefined, { code: 'ECONNABORTED' })],
        ['connection reset', failure(undefined, { code: 'ECONNRESET' })]
    ])('retries once on %s with the same key and succeeds', async (_name, error) => {
        axios.post.mockRejectedValueOnce(error).mockResolvedValueOnce(OK);

        await expect(receipt.processReceiptWithVeryfi(buffer, 'r.jpg', opts)).resolves.toEqual({ id: 42 });

        expect(axios.post).toHaveBeenCalledTimes(2);
        expect(axios.post.mock.calls[1][2].headers['Idempotency-Key']).toBe('key-1');
    });

    test.each([400, 401, 403, 413, 500])('does not retry %s', async (status) => {
        axios.post.mockRejectedValueOnce(failure(status));

        await expect(receipt.processReceiptWithVeryfi(buffer, 'r.jpg', opts)).rejects.toBeInstanceOf(receipt.ReceiptError);

        expect(axios.post).toHaveBeenCalledTimes(1);
    });

    test('retries only once, then reports the mapped error', async () => {
        axios.post.mockRejectedValue(failure(429));

        await expect(receipt.processReceiptWithVeryfi(buffer, 'r.jpg', opts)).rejects.toMatchObject({
            message: MESSAGES.RECEIPT_RATE_LIMITED
        });

        expect(axios.post).toHaveBeenCalledTimes(2);
    });

    test('never retries without an idempotency key (a retry could be billed twice)', async () => {
        axios.post.mockRejectedValueOnce(failure(503));

        await expect(receipt.processReceiptWithVeryfi(buffer, 'r.jpg', { retryDelayMs: 0 })).rejects.toMatchObject({
            message: MESSAGES.RECEIPT_UNAVAILABLE
        });

        expect(axios.post).toHaveBeenCalledTimes(1);
    });

    test('honours retry-after on a 429', async () => {
        jest.useFakeTimers();
        try {
            axios.post
                .mockRejectedValueOnce(failure(429, { headers: { 'retry-after': '3' } }))
                .mockResolvedValueOnce(OK);

            const promise = receipt.processReceiptWithVeryfi(buffer, 'r.jpg', { idempotencyKey: 'key-1' });
            await jest.advanceTimersByTimeAsync(2999);
            expect(axios.post).toHaveBeenCalledTimes(1);
            await jest.advanceTimersByTimeAsync(1);

            await expect(promise).resolves.toEqual({ id: 42 });
            expect(axios.post).toHaveBeenCalledTimes(2);
        } finally {
            jest.useRealTimers();
        }
    });
});

describe('handleReceiptMessage', () => {
    test('keys the upload with the WhatsApp message id', async () => {
        axios.post.mockResolvedValueOnce({ data: { id: 1, total: { value: 5000 } } });
        const message = {
            hasMedia: true,
            type: 'image',
            id: { _serialized: 'false_6281@c.us_3EB0' },
            react: jest.fn().mockResolvedValue(true),
            downloadMedia: jest.fn().mockResolvedValue({ data: buffer.toString('base64') })
        };

        await receipt.handleReceiptMessage(message);

        expect(axios.post.mock.calls[0][2].headers['Idempotency-Key']).toBe('false_6281@c.us_3EB0');
    });
});

describe('debug logging', () => {
    const logger = require('../../logger');

    afterEach(() => logger.setLevel(null));

    test('debug output summarizes the request and response without secrets, payload or OCR text', async () => {
        logger.setLevel('debug');
        axios.post.mockResolvedValueOnce({
            status: 201,
            data: {
                id: 42,
                vendor: { name: { value: 'Indomaret' } },
                total: { value: 15000, score: 0.98 },
                ocr_text: 'SECRET OCR TEXT 4111111111111111',
                img_url: 'https://private.example/receipt.jpg',
                line_items: [{}, {}]
            }
        });

        await receipt.processReceiptWithVeryfi(buffer, 'r.jpg', { idempotencyKey: 'key-1' });

        const output = JSON.stringify(console.log.mock.calls);
        expect(output).toContain('Veryfi request attempt 1');
        expect(output).toContain('Veryfi responded 201');
        expect(output).toContain('Indomaret');
        expect(output).toContain('"lineItems":2');
        expect(output).not.toContain('user:key');
        expect(output).not.toContain(buffer.toString('base64'));
        expect(output).not.toContain('SECRET OCR TEXT');
        expect(output).not.toContain('private.example');
    });

    test('nothing is logged at debug level by default', async () => {
        axios.post.mockResolvedValueOnce({ status: 201, data: { id: 1 } });

        await receipt.processReceiptWithVeryfi(buffer, 'r.jpg', { idempotencyKey: 'key-1' });

        const debugLines = console.log.mock.calls.filter(([line]) => String(line).includes(' DEBUG '));
        expect(debugLines).toEqual([]);
    });
});
