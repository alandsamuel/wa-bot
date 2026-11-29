// Receipt failures must surface as ReceiptError with an actionable, user-facing message.
jest.mock('axios');

process.env.VERYFI_CLIENT_ID = 'client';
process.env.VERYFI_AUTHORIZATION = 'user:key';

const axios = require('axios');
const receipt = require('../../receipt');
const { MESSAGES } = require('../../constants');

const { ReceiptError } = receipt;

function axiosError(status, code) {
    const error = new Error(`request failed ${status || code}`);
    if (status) error.response = { status, data: {} };
    if (code) error.code = code;
    return error;
}

function imageMessage(overrides = {}) {
    return {
        hasMedia: true,
        type: 'image',
        react: jest.fn().mockResolvedValue(true),
        downloadMedia: jest.fn().mockResolvedValue({ data: Buffer.from('img').toString('base64') }),
        ...overrides
    };
}

beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
    jest.restoreAllMocks();
});

describe('processReceiptWithVeryfi error mapping', () => {
    const cases = [
        [401, undefined, MESSAGES.RECEIPT_NOT_CONFIGURED],
        [403, undefined, MESSAGES.RECEIPT_NOT_CONFIGURED],
        [429, undefined, MESSAGES.RECEIPT_RATE_LIMITED],
        [413, undefined, MESSAGES.RECEIPT_IMAGE_TOO_LARGE],
        [400, undefined, MESSAGES.RECEIPT_UNREADABLE],
        [499, undefined, MESSAGES.RECEIPT_UNAVAILABLE],
        [503, undefined, MESSAGES.RECEIPT_UNAVAILABLE],
        [504, undefined, MESSAGES.RECEIPT_UNAVAILABLE],
        [undefined, 'ECONNABORTED', MESSAGES.RECEIPT_UNAVAILABLE],
        [undefined, 'ETIMEDOUT', MESSAGES.RECEIPT_UNAVAILABLE],
        [500, undefined, MESSAGES.RECEIPT_FAILED],
        [undefined, undefined, MESSAGES.RECEIPT_FAILED]
    ];

    test.each(cases)('status %s / code %s -> user message', async (status, code, expected) => {
        const cause = axiosError(status, code);
        axios.post.mockRejectedValueOnce(cause);

        const error = await receipt.processReceiptWithVeryfi(Buffer.from('x'), 'r.jpg').catch((e) => e);

        expect(error).toBeInstanceOf(ReceiptError);
        expect(error.message).toBe(expected);
        expect(error.cause).toBe(cause);
    });
});

describe('downloadMediaFromMessage', () => {
    test('throws a ReceiptError when the download rejects', async () => {
        const message = imageMessage({ downloadMedia: jest.fn().mockRejectedValue(new Error('gone')) });
        await expect(receipt.downloadMediaFromMessage(message)).rejects.toMatchObject({
            name: 'ReceiptError',
            message: MESSAGES.RECEIPT_DOWNLOAD_FAILED
        });
    });

    test('throws a ReceiptError when WhatsApp returns no data', async () => {
        const message = imageMessage({ downloadMedia: jest.fn().mockResolvedValue({}) });
        await expect(receipt.downloadMediaFromMessage(message)).rejects.toBeInstanceOf(ReceiptError);
    });
});

describe('handleReceiptMessage', () => {
    test('returns null for a non-image without reacting', async () => {
        const message = { hasMedia: false, type: 'chat', react: jest.fn() };
        await expect(receipt.handleReceiptMessage(message)).resolves.toBeNull();
        expect(message.react).not.toHaveBeenCalled();
    });

    test('a download failure rejects with the download message (not a truthy string) and reacts ❌', async () => {
        const message = imageMessage({ downloadMedia: jest.fn().mockResolvedValue(null) });

        await expect(receipt.handleReceiptMessage(message)).rejects.toMatchObject({
            message: MESSAGES.RECEIPT_DOWNLOAD_FAILED
        });
        expect(message.react).toHaveBeenCalledWith('❌');
        expect(message.react).not.toHaveBeenCalledWith('✅');
    });

    test('a Veryfi failure rejects with the mapped message and reacts ❌', async () => {
        axios.post.mockRejectedValueOnce(axiosError(429));
        const message = imageMessage();

        await expect(receipt.handleReceiptMessage(message)).rejects.toMatchObject({
            message: MESSAGES.RECEIPT_RATE_LIMITED
        });
        expect(message.react).toHaveBeenCalledWith('❌');
    });

    test('an unexpected error is wrapped in a generic ReceiptError', async () => {
        axios.post.mockResolvedValueOnce({ data: null });
        const message = imageMessage();

        await expect(receipt.handleReceiptMessage(message)).rejects.toMatchObject({
            name: 'ReceiptError',
            message: MESSAGES.RECEIPT_FAILED
        });
    });

    test('a successful scan resolves with the extracted data and reacts ✅', async () => {
        axios.post.mockResolvedValueOnce({
            data: {
                id: 1,
                vendor: { name: { value: 'Indomaret' } },
                total: { value: 15000 },
                date: { value: '2026-01-30' }
            }
        });
        const message = imageMessage();

        const result = await receipt.handleReceiptMessage(message);

        expect(result.receiptForNotion).toEqual({ description: 'Indomaret', amount: 15000, date: '2026-01-30' });
        expect(message.react).toHaveBeenCalledWith('✅');
    });
});
