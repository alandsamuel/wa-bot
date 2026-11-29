// Drives the real message listener registered in index.js with stubbed collaborators.
jest.mock('../../NotionService', () => ({
    getCategories: jest.fn().mockResolvedValue(['Food']),
    addExpense: jest.fn()
}));
jest.mock('../../receipt', () => {
    class ReceiptError extends Error {
        constructor(message, cause) {
            super(message);
            this.cause = cause;
        }
    }
    return {
        ReceiptError,
        handleReceiptMessage: jest.fn(),
        isImageMessage: jest.fn()
    };
});
jest.mock('../../config/featureConfig', () => ({
    isEnabled: jest.fn().mockReturnValue(true),
    getHelpMessage: jest.fn().mockReturnValue('HELP')
}));

process.env.WHITELISTED_NUMBERS = '6281234';

const NotionService = require('../../NotionService');
const { handleReceiptMessage, isImageMessage, ReceiptError } = require('../../receipt');
const { isEnabled } = require('../../config/featureConfig');
const { client } = require('../../index');
const handler = require('../../handler');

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

describe('ignored messages are explained in the log', () => {
    let log;
    beforeEach(() => {
        log = jest.spyOn(console, 'log').mockImplementation(() => {});
    });
    afterEach(() => log.mockRestore());

    test('a sender that does not contain WHITELISTED_NUMBERS is ignored and logged with its id', async () => {
        const message = stubMessage('!help', { from: '999@lid' });

        await dispatch(message);

        expect(message.reply).not.toHaveBeenCalled();
        expect(log).toHaveBeenCalledWith(expect.stringContaining('"999@lid" does not contain WHITELISTED_NUMBERS'));
    });

    test('a missing WHITELISTED_NUMBERS is reported instead of silently dropping everything', async () => {
        const original = process.env.WHITELISTED_NUMBERS;
        delete process.env.WHITELISTED_NUMBERS;
        try {
            const message = stubMessage('!help');
            await dispatch(message);

            expect(message.reply).not.toHaveBeenCalled();
            expect(log).toHaveBeenCalledWith(expect.stringContaining('WHITELISTED_NUMBERS is not set'));
        } finally {
            process.env.WHITELISTED_NUMBERS = original;
        }
    });

    test('a whitelisted sender gets a reply', async () => {
        const message = stubMessage('!help');
        await dispatch(message);
        expect(message.reply).toHaveBeenCalledWith('HELP');
    });

    test('a message sent by the bot account itself is ignored and logged', async () => {
        const message = stubMessage('!help', { fromMe: true });
        await dispatch(message);
        expect(message.reply).not.toHaveBeenCalled();
        expect(log).toHaveBeenCalledWith(expect.stringContaining('sent by the bot account itself'));
    });
});

describe('debug mode', () => {
    const logger = require('../../logger');
    let log;

    beforeEach(() => {
        log = jest.spyOn(console, 'log').mockImplementation(() => {});
    });
    afterEach(() => {
        logger.setLevel(null);
        log.mockRestore();
    });

    const lines = () => log.mock.calls.map(([line]) => String(line)).join('\n');

    test('explains the routing of a message: incoming summary, route, timing', async () => {
        logger.setLevel('debug');

        await dispatch(stubMessage('!help'));

        expect(lines()).toContain('Incoming message:');
        expect(lines()).toContain('Routing "!help"');
        expect(lines()).toMatch(/Finished in \d+ms/);
    });

    test('says when a feature toggle swallowed the message', async () => {
        logger.setLevel('debug');
        isEnabled.mockImplementation((key) => key !== 'list');

        const message = stubMessage('!list');
        await dispatch(message);

        expect(message.reply).not.toHaveBeenCalled();
        expect(lines()).toContain('Feature "list" is disabled');
    });

    test('the same message produces no DEBUG lines at the default level', async () => {
        await dispatch(stubMessage('!help'));
        expect(lines()).not.toContain(' DEBUG ');
    });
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

    test('a receipt failure replies with its user-facing message instead of the help text', async () => {
        isImageMessage.mockReturnValue(true);
        handleReceiptMessage.mockRejectedValue(new ReceiptError('RATE LIMITED', new Error('429')));
        jest.spyOn(console, 'error').mockImplementation(() => {});
        const message = stubMessage('', { hasMedia: true, type: 'image' });

        await dispatch(message);

        expect(message.reply).toHaveBeenCalledTimes(1);
        expect(message.reply).toHaveBeenCalledWith('RATE LIMITED');
        expect(message.react).not.toHaveBeenCalledWith('✅');
        expect(handler.pendingExpenses.has(USER)).toBe(false);
        console.error.mockRestore();
    });

    test('an unexpected error from the receipt service still reaches the generic error handler', async () => {
        isImageMessage.mockReturnValue(true);
        handleReceiptMessage.mockRejectedValue(new Error('boom'));
        jest.spyOn(console, 'error').mockImplementation(() => {});
        const message = stubMessage('', { hasMedia: true, type: 'image' });

        await dispatch(message);

        expect(message.reply).toHaveBeenCalledWith('Error: boom');
        console.error.mockRestore();
    });

    test('an expense typed just after midnight in Jakarta is dated that Jakarta day, not the UTC day before', async () => {
        jest.useFakeTimers({ now: new Date('2026-11-29T17:43:00Z'), doNotFake: ['nextTick', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'queueMicrotask', 'performance'] });
        try {
            await dispatch(stubMessage('chatime 28k'));
            await dispatch(stubMessage('Food'));
        } finally {
            jest.useRealTimers();
        }

        expect(NotionService.addExpense).toHaveBeenCalledWith(expect.objectContaining({ description: 'chatime', date: '2026-11-30' }));
    });

    test('plain text is still parsed as an expense when receipts are disabled', async () => {
        isEnabled.mockImplementation((key) => key !== 'receipt');
        const message = stubMessage('makan 20k');

        await dispatch(message);

        expect(handler.pendingExpenses.get(USER)).toMatchObject({ description: 'makan', amount: 20000 });
    });
});
