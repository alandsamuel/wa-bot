// Covers the shared multi-step flow runner (handleFlowInput) through the PO and wishlist handlers.
jest.mock('../../NotionService', () => ({
    addPO: jest.fn().mockResolvedValue('ok'),
    addWishlistItem: jest.fn().mockResolvedValue('ok'),
    checkDuplicateWishlistName: jest.fn().mockResolvedValue(false)
}));

const notionService = require('../../NotionService');
const handler = require('../../handler');
const { MESSAGES } = require('../../constants');

const userId = 'flow-user@c.us';
const stubMessage = () => ({ reply: jest.fn().mockResolvedValue(true) });

beforeEach(() => {
    jest.clearAllMocks();
    handler.pendingPOs.clear();
    handler.pendingWishlistItems.clear();
});

describe('PO flow', () => {
    async function answer(...texts) {
        const msgs = [];
        for (const text of texts) {
            const msg = stubMessage();
            await handler.handlePOInput(msg, userId, text);
            msgs.push(msg);
        }
        return msgs;
    }

    test('asks questions in order and saves on the last answer', async () => {
        await handler.handlePOCommand(stubMessage(), userId);
        const msgs = await answer('Figure', 'Toko X', 'skip', '2026-05-01', '500k', '100k');

        expect(msgs.slice(0, 5).map((m) => m.reply.mock.calls[0][0])).toEqual([
            MESSAGES.PO_ASKING_TOKO,
            MESSAGES.PO_ASKING_LINKS,
            MESSAGES.PO_ASKING_RELEASE_DATE,
            MESSAGES.PO_ASKING_FULL_PRICE,
            MESSAGES.PO_ASKING_DP
        ]);
        expect(notionService.addPO).toHaveBeenCalledWith({
            name: 'Figure', toko: 'Toko X', links: 'skip', releaseDate: '2026-05-01', fullPrice: 500000, dp: 100000
        });
        expect(msgs[5].reply.mock.calls[0][0]).toContain('Figure');
        expect(handler.pendingPOs.has(userId)).toBe(false);
    });

    test('invalid price re-asks without advancing', async () => {
        await handler.handlePOCommand(stubMessage(), userId);
        const msgs = await answer('Figure', 'Toko X', 'skip', 'skip', 'abc');

        expect(msgs[4].reply).toHaveBeenCalledWith(MESSAGES.PO_INVALID_FULL_PRICE);
        expect(Object.keys(handler.pendingPOs.get(userId))).toEqual(['name', 'toko', 'links', 'releaseDate']);
    });

    test('cancel clears the pending entry', async () => {
        await handler.handlePOCommand(stubMessage(), userId);
        const [msg] = await answer('cancel');
        expect(msg.reply).toHaveBeenCalledWith(MESSAGES.PO_CANCELLED);
        expect(handler.pendingPOs.has(userId)).toBe(false);
    });

    test('a failed save keeps the flow on the last step so it can be retried', async () => {
        notionService.addPO.mockRejectedValueOnce(new Error('notion down'));
        jest.spyOn(console, 'error').mockImplementation(() => {});
        await handler.handlePOCommand(stubMessage(), userId);

        const msgs = await answer('Figure', 'Toko X', 'skip', 'skip', '500k', '100k');
        expect(msgs[5].reply).toHaveBeenCalledWith(MESSAGES.ERROR_MESSAGE.replace('{error}', 'notion down'));
        expect(handler.pendingPOs.has(userId)).toBe(true);
        expect(handler.pendingPOs.get(userId).dp).toBeUndefined();

        const [retry] = await answer('100k');
        expect(notionService.addPO).toHaveBeenCalledTimes(2);
        expect(retry.reply.mock.calls[0][0]).toContain('Figure');
        expect(handler.pendingPOs.has(userId)).toBe(false);
        console.error.mockRestore();
    });
});

describe('Wishlist flow', () => {
    async function answer(...texts) {
        const msgs = [];
        for (const text of texts) {
            const msg = stubMessage();
            await handler.handleWishlistInput(msg, userId, text);
            msgs.push(msg);
        }
        return msgs;
    }

    test('rejects a duplicate name and stays on the first step', async () => {
        notionService.checkDuplicateWishlistName.mockResolvedValueOnce(true);
        await handler.handleWishlistCommand(stubMessage(), userId);
        const [msg] = await answer('Keyboard');

        expect(msg.reply).toHaveBeenCalledWith(MESSAGES.WISHLIST_DUPLICATE.replace('{name}', 'Keyboard'));
        expect(handler.pendingWishlistItems.get(userId)).toEqual({});
    });

    test('collects all six answers and saves', async () => {
        await handler.handleWishlistCommand(stubMessage(), userId);
        const msgs = await answer('Keyboard', '750k', 'https://k.test', 'skip', 'High', 'Tech');

        expect(notionService.addWishlistItem).toHaveBeenCalledWith({
            name: 'Keyboard', price: 750000, url: 'https://k.test', note: 'skip', priority: 'High', category: 'Tech'
        });
        expect(msgs[5].reply.mock.calls[0][0]).toContain('Keyboard');
        expect(handler.pendingWishlistItems.has(userId)).toBe(false);
    });

    test('invalid price re-asks with the wishlist message', async () => {
        await handler.handleWishlistCommand(stubMessage(), userId);
        const msgs = await answer('Keyboard', 'free');
        expect(msgs[1].reply).toHaveBeenCalledWith(MESSAGES.WISHLIST_INVALID_PRICE);
    });
});
