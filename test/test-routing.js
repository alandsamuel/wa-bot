// Drives the real message listener registered in index.js with stubbed collaborators.
jest.mock('../NotionService', () => ({
    getCategories: jest.fn().mockResolvedValue(['Food']),
    addExpense: jest.fn()
}));
jest.mock('../receipt', () => ({
    handleReceiptMessage: jest.fn(),
    isImageMessage: jest.fn()
}));
jest.mock('../config/featureConfig', () => ({
    isEnabled: jest.fn().mockReturnValue(true),
    getHelpMessage: jest.fn().mockReturnValue('HELP')
}));

process.env.WHITELISTED_NUMBERS = '6281234';

const { handleReceiptMessage, isImageMessage } = require('../receipt');
const { isEnabled } = require('../config/featureConfig');
const { client } = require('../index');
const handler = require('../handler');

const USER = '6281234@c.us';

function stubMessage(body = '', extra = {}) {
    return {
        body,
        from: USER,
        fromMe: false,
        reply: jest.fn().mockResolvedValue(true),
        react: jest.fn().mockResolvedValue(true),
        ...extra
    };
}

// The 'message' listener is async; emit() would not let us await it.
const dispatch = (message) => client.listeners('message')[0](message);

beforeEach(() => {
    jest.clearAllMocks();
    isEnabled.mockReturnValue(true);
    isImageMessage.mockReturnValue(false);
    handleReceiptMessage.mockResolvedValue(null);
    handler.pendingExpenses.clear();
});

describe('receipt routing', () => {
    test('a disabled receipt feature never calls the OCR service', async () => {
        isImageMessage.mockReturnValue(true);
        isEnabled.mockImplementation((key) => key !== 'receipt');
        const message = stubMessage('', { hasMedia: true, type: 'image' });

        await dispatch(message);

        expect(handleReceiptMessage).not.toHaveBeenCalled();
        expect(message.reply).not.toHaveBeenCalled();
        expect(message.react).not.toHaveBeenCalledWith('✅');
    });

    test('an enabled receipt feature processes the image and starts the receipt flow', async () => {
        isImageMessage.mockReturnValue(true);
        handleReceiptMessage.mockResolvedValue({
            formattedMessage: 'RECEIPT DETAILS',
            receiptForNotion: { description: 'Store', amount: 1000, date: '2026-01-30' }
        });
        const message = stubMessage('', { hasMedia: true, type: 'image' });

        await dispatch(message);

        expect(handleReceiptMessage).toHaveBeenCalledTimes(1);
        expect(message.reply).toHaveBeenCalledWith('RECEIPT DETAILS');
        expect(handler.pendingExpenses.get(USER)).toMatchObject({ isReceipt: true, phase: 'confirmDescription' });
        expect(message.react).toHaveBeenCalledWith('✅');
    });

    test('plain text is still parsed as an expense when receipts are disabled', async () => {
        isEnabled.mockImplementation((key) => key !== 'receipt');
        const message = stubMessage('makan 20k');

        await dispatch(message);

        expect(handler.pendingExpenses.get(USER)).toMatchObject({ description: 'makan', amount: 20000 });
    });
});
