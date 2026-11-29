// Parsing of Veryfi documents: field shapes, date normalization, missing totals, currency.
jest.mock('axios');

process.env.VERYFI_CLIENT_ID = 'client';
process.env.VERYFI_AUTHORIZATION = 'user:key';

const axios = require('axios');
const receipt = require('../../receipt');
const { MESSAGES } = require('../../constants');

function imageMessage() {
    return {
        hasMedia: true,
        type: 'image',
        react: jest.fn().mockResolvedValue(true),
        downloadMedia: jest.fn().mockResolvedValue({ data: Buffer.from('img').toString('base64') })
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

describe('normalizeReceiptDate', () => {
    test.each([
        ['2026-01-30', '2026-01-30'],
        ['2026-01-30 14:05:00', '2026-01-30'],
        ['2026-01-30T14:05:00+07:00', '2026-01-30']
    ])('%s -> %s', (input, expected) => {
        expect(receipt.normalizeReceiptDate(input)).toBe(expected);
    });

    test.each([undefined, null, '', 'yesterday', 20260130])('falls back to today for %p', (input) => {
        expect(receipt.normalizeReceiptDate(input)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });
});

describe('extractReceiptForNotion', () => {
    test('strips the time from a Veryfi datetime so Notion gets YYYY-MM-DD', () => {
        const result = receipt.extractReceiptForNotion({
            vendor: { name: { value: 'Indomaret' } },
            total: { value: 15000.4 },
            date: { value: '2026-01-30 00:00:00' }
        });
        expect(result).toEqual({ description: 'Indomaret', amount: 15000, date: '2026-01-30' });
    });

    test('accepts bare values as well as { value } objects', () => {
        const result = receipt.extractReceiptForNotion({
            vendor: { name: 'Alfamart' },
            total: 9000,
            date: '2026-02-01'
        });
        expect(result).toEqual({ description: 'Alfamart', amount: 9000, date: '2026-02-01' });
    });

    test('a missing vendor falls back to "Receipt" and a missing total to 0', () => {
        const result = receipt.extractReceiptForNotion({});
        expect(result.description).toBe('Receipt');
        expect(result.amount).toBe(0);
    });

    test('a non-numeric total becomes 0 instead of NaN', () => {
        expect(receipt.extractReceiptForNotion({ total: { value: 'abc' } }).amount).toBe(0);
    });
});

describe('formatReceiptMessage', () => {
    const base = {
        id: 7,
        vendor: { name: { value: 'Indomaret' } },
        total: { value: 15000 },
        date: { value: '2026-01-30 00:00:00' }
    };

    test('shows a normalized date', () => {
        expect(receipt.formatReceiptMessage(base)).toContain('📅 Date: 2026-01-30\n');
    });

    test('no currency warning for IDR or when the currency is missing', () => {
        const warning = MESSAGES.RECEIPT_CURRENCY_WARNING.split('{currency}')[0];
        expect(receipt.formatReceiptMessage(base)).not.toContain(warning);
        expect(receipt.formatReceiptMessage({ ...base, currency_code: { value: 'IDR' } })).not.toContain(warning);
    });

    test('warns when the receipt is not in IDR', () => {
        const message = receipt.formatReceiptMessage({ ...base, currency_code: { value: 'USD' } });
        expect(message).toContain(MESSAGES.RECEIPT_CURRENCY_WARNING.replace('{currency}', 'USD'));
        expect(message).toContain('USD 15000');
    });
});

describe('handleReceiptMessage with an unreadable total', () => {
    test.each([
        ['missing total', {}],
        ['zero total', { total: { value: 0 } }],
        ['null total', { total: { value: null } }]
    ])('%s rejects with RECEIPT_NO_TOTAL and reacts ❌', async (_name, total) => {
        axios.post.mockResolvedValueOnce({ data: { id: 1, vendor: { name: { value: 'Store' } }, ...total } });
        const message = imageMessage();

        await expect(receipt.handleReceiptMessage(message)).rejects.toMatchObject({
            name: 'ReceiptError',
            message: MESSAGES.RECEIPT_NO_TOTAL
        });
        expect(message.react).toHaveBeenCalledWith('❌');
        expect(message.react).not.toHaveBeenCalledWith('✅');
    });
});
