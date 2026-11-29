// Exercises the real NotionService / notionHelpers / cron formatting with the Notion client mocked.
const mockQuery = jest.fn();
const mockCreate = jest.fn().mockResolvedValue({ id: 'new-page' });

jest.mock('@notionhq/client', () => ({
    Client: jest.fn().mockImplementation(() => ({
        // The ids in these tests are data source ids already, so databases.retrieve rejects like Notion does.
        databases: { retrieve: () => Promise.reject(Object.assign(new Error('not a database'), { code: 'object_not_found' })) },
        dataSources: { query: (...args) => mockQuery(...args) },
        pages: { create: (...args) => mockCreate(...args) }
    }))
}));

process.env.NOTION_DATABASE_ID = 'expenses-ds';
process.env.PO_DATABASE_ID = 'po-ds';
process.env.WISHLIST_DATABASE_ID = 'wishlist-ds';

const notionService = require('../../NotionService');
const helpers = require('../../notionHelpers');
const { MESSAGES, NOTION_PROPERTIES, PO_PROPERTIES, WISHLIST_PROPERTIES } = require('../../constants');

const expensePage = (name, amount, category, date) => ({
    id: `id-${name}`,
    properties: {
        [NOTION_PROPERTIES.NAME]: { title: [{ text: { content: name } }] },
        [NOTION_PROPERTIES.AMOUNT]: { number: amount },
        [NOTION_PROPERTIES.CATEGORY]: { select: { name: category } },
        [NOTION_PROPERTIES.DATE]: { date: { start: date } }
    }
});

const PAGES = [
    expensePage('Lunch', 50000, 'Food', '2026-02-07'),
    expensePage('Taxi', 25000, 'Transport', '2026-02-06'),
    expensePage('Dinner', 25000, 'Food', '2026-02-05')
];

beforeEach(() => {
    mockQuery.mockReset();
    mockCreate.mockClear();
});

describe('notionHelpers', () => {
    test('getMonthRange returns the first and last day of the Jakarta month as YYYY-MM-DD', () => {
        expect(helpers.getMonthRange(new Date('2026-02-15T05:00:00Z'))).toEqual({ startDate: '2026-02-01', endDate: '2026-02-28' });
        expect(helpers.getMonthRange(new Date('2026-11-15T05:00:00Z'))).toEqual({ startDate: '2026-11-01', endDate: '2026-11-30' });
    });

    test('getMonthRange follows the Jakarta calendar, not UTC, at the month boundary', () => {
        // 2026-11-30 17:30Z is already 2026-12-01 00:30 in Jakarta (UTC+7)
        expect(helpers.getMonthRange(new Date('2026-11-30T17:30:00Z'))).toEqual({ startDate: '2026-12-01', endDate: '2026-12-31' });
        // 2026-11-30 16:30Z is still 2026-11-30 23:30 in Jakarta
        expect(helpers.getMonthRange(new Date('2026-11-30T16:30:00Z')).endDate).toBe('2026-11-30');
    });

    test('getDayRange is the single Jakarta calendar day as YYYY-MM-DD', () => {
        expect(helpers.getDayRange(new Date('2026-02-15T03:30:00Z'))).toEqual({ startDate: '2026-02-15', endDate: '2026-02-15' });
    });

    test('getTodayDate is the Jakarta date: 00:43 on the 30th is not the 29th (UTC)', () => {
        // The bug: an ISO instant (2026-11-29T17:43:00Z) was cut to its UTC date and saved as the previous day.
        expect(helpers.getTodayDate(new Date('2026-11-29T17:43:00Z'))).toBe('2026-11-30');
        expect(helpers.getTodayDate(new Date('2026-11-30T16:59:00Z'))).toBe('2026-11-30');
    });

    test('dateRangeFilter builds an and-filter on the Date property', () => {
        expect(helpers.dateRangeFilter('a', 'b')).toEqual({
            and: [
                { property: 'Date', date: { on_or_after: 'a' } },
                { property: 'Date', date: { on_or_before: 'b' } }
            ]
        });
    });

    test('isSkipped treats empty and "skip" (any case) as skipped', () => {
        expect(helpers.isSkipped('')).toBe(true);
        expect(helpers.isSkipped(undefined)).toBe(true);
        expect(helpers.isSkipped('SKIP')).toBe(true);
        expect(helpers.isSkipped('https://x')).toBe(false);
    });

    test('toLocalDateString pads month and day', () => {
        expect(helpers.toLocalDateString(new Date(2026, 0, 5))).toBe('2026-01-05');
    });

    test('toLocalDateString returns a date-only string unchanged, whatever the host timezone', () => {
        expect(helpers.toLocalDateString('2026-01-30')).toBe('2026-01-30');
        expect(helpers.toLocalDateString('2026-01-30 00:00:00')).toBe('2026-01-30');
        expect(helpers.toLocalDateString('2026-03-01T00:00:00.000Z')).toBe('2026-03-01');
    });

    test('toLocalDateString does not shift a date-only string on a host behind UTC', () => {
        const original = process.env.TZ;
        process.env.TZ = 'America/Los_Angeles';
        try {
            expect(helpers.toLocalDateString('2026-01-30')).toBe('2026-01-30');
        } finally {
            if (original === undefined) delete process.env.TZ; else process.env.TZ = original;
        }
    });

    test('parseExpensePage applies defaults for missing properties', () => {
        const parsed = helpers.parseExpensePage({ id: 'x', properties: {} });
        expect(parsed).toEqual({ id: 'x', name: 'No description', amount: 0, category: 'Uncategorized', date: null });
    });

    test('groupByCategory sums totals per category', () => {
        const rows = PAGES.map(helpers.parseExpensePage);
        expect(helpers.groupByCategory(rows)).toEqual({ total: 100000, byCategory: { Food: 75000, Transport: 25000 } });
    });
});

describe('NotionService expenses', () => {
    test('getMonthlyExpenses queries the expenses data source and formats the list', async () => {
        mockQuery.mockResolvedValue({ results: PAGES });

        const result = await notionService.getMonthlyExpenses();

        const params = mockQuery.mock.calls[0][0];
        expect(params.data_source_id).toBe('expenses-ds');
        expect(params.filter.and).toHaveLength(2);
        expect(params.sorts).toEqual([{ property: 'Date', direction: 'descending' }]);
        expect(result).toContain('- Lunch: Rp. 50,000 on 2026-02-07');
        expect(result).toContain('Total: Rp. 100,000');
    });

    test('getMonthlyExpenses returns the empty message', async () => {
        mockQuery.mockResolvedValue({ results: [] });
        expect(await notionService.getMonthlyExpenses()).toBe(MESSAGES.NO_EXPENSES_FOUND);
    });

    test('getMonthlyExpenses wraps Notion errors', async () => {
        jest.spyOn(console, 'error').mockImplementation(() => {});
        mockQuery.mockRejectedValue(new Error('boom'));
        await expect(notionService.getMonthlyExpenses()).rejects.toThrow(MESSAGES.FAILED_RETRIEVE_EXPENSES);
        console.error.mockRestore();
    });

    test('getTodayExpenses returns structured data', async () => {
        mockQuery.mockResolvedValue({ results: PAGES });
        const result = await notionService.getTodayExpenses();
        expect(result.total).toBe(100000);
        expect(result.count).toBe(3);
        expect(result.expenses[0]).toEqual({
            id: 'id-Lunch', amount: 50000, category: 'Food', description: 'Lunch', date: '2026-02-07'
        });
    });

    test('getMonthlySummary groups by category', async () => {
        mockQuery.mockResolvedValue({ results: PAGES });
        const result = await notionService.getMonthlySummary();
        expect(result).toMatchObject({ total: 100000, count: 3, byCategory: { Food: 75000, Transport: 25000 } });
        expect(typeof result.period).toBe('string');
    });

    test('getRecentExpenses passes the page size and formats entries', async () => {
        mockQuery.mockResolvedValue({ results: PAGES });
        const result = await notionService.getRecentExpenses(3);
        expect(mockQuery.mock.calls[0][0].page_size).toBe(3);
        expect(result).toContain('• Lunch');
        expect(result).toContain('Rp. 50,000 | 📁 Food | 📅 2026-02-07');
    });

    test('getTopCategories ranks categories with percentages', async () => {
        mockQuery.mockResolvedValue({ results: PAGES });
        const result = await notionService.getTopCategories();
        expect(result.indexOf('1. Food')).toBeGreaterThan(-1);
        expect(result.indexOf('1. Food')).toBeLessThan(result.indexOf('2. Transport'));
        expect(result).toContain('(75.0%)');
        expect(result).toContain('Total: Rp. 100,000');
    });

    test('searchExpenses filters by title and reports no results', async () => {
        mockQuery.mockResolvedValue({ results: [] });
        const result = await notionService.searchExpenses('zzz');
        expect(mockQuery.mock.calls[0][0].filter).toEqual({ property: 'Name', title: { contains: 'zzz' } });
        expect(result).toBe(MESSAGES.NO_SEARCH_RESULTS.replace('{term}', 'zzz'));
    });

    test('getCategories returns distinct categories', async () => {
        mockQuery.mockResolvedValue({ results: PAGES });
        expect((await notionService.getCategories()).sort()).toEqual(['Food', 'Transport']);
    });

    test('addExpense writes title, amount, category and a local YYYY-MM-DD date', async () => {
        await notionService.addExpense({ amount: 20000, category: 'Food', description: 'Nasi', date: new Date(2026, 1, 7) });
        const { parent, properties } = mockCreate.mock.calls[0][0];
        expect(parent).toEqual({ data_source_id: 'expenses-ds' });
        expect(properties.Name).toEqual({ title: [{ text: { content: 'Nasi' } }] });
        expect(properties.Amount).toEqual({ number: 20000 });
        expect(properties.Category).toEqual({ select: { name: 'Food' } });
        expect(properties.Date).toEqual({ date: { start: '2026-02-07' } });
    });

    test('getExpensesBetween (used by cron) returns parsed rows', async () => {
        mockQuery.mockResolvedValue({ results: PAGES });
        const rows = await notionService.getExpensesBetween('2026-02-01', '2026-02-28');
        expect(rows).toHaveLength(3);
        expect(rows[0]).toMatchObject({ name: 'Lunch', amount: 50000, category: 'Food' });
    });
});

describe('NotionService budget', () => {
    test('getBudgetStatus alerts at 80% and 100%', async () => {
        mockQuery.mockResolvedValue({ results: PAGES }); // spent 100,000
        const spy = jest.spyOn(notionService, 'loadBudget');

        spy.mockReturnValue({ monthly: 120000 }); // 83%
        expect(await notionService.getBudgetStatus()).toContain('83%');
        expect(await notionService.getBudgetStatus()).toContain(MESSAGES.BUDGET_ALERT_80.replace('{percent}', 83));

        spy.mockReturnValue({ monthly: 100000 }); // 100%
        expect(await notionService.getBudgetStatus()).toContain(MESSAGES.BUDGET_ALERT_100);

        spy.mockReturnValue({ monthly: 1000000 }); // 10%
        const low = await notionService.getBudgetStatus();
        expect(low).not.toContain('Warning');
        expect(low).not.toContain('Alert');

        spy.mockReturnValue({});
        expect(await notionService.getBudgetStatus()).toBe(MESSAGES.BUDGET_NO_BUDGET);
        spy.mockRestore();
    });
});

describe('NotionService PO and wishlist', () => {
    test('addPO omits skipped optional fields', async () => {
        await notionService.addPO({ name: 'Figure', toko: 'Toko X', links: 'skip', releaseDate: 'SKIP', fullPrice: 500000, dp: 100000 });
        const { parent, properties } = mockCreate.mock.calls[0][0];
        expect(parent).toEqual({ data_source_id: 'po-ds' });
        expect(properties[PO_PROPERTIES.LINKS]).toBeUndefined();
        expect(properties[PO_PROPERTIES.RELEASE_DATE]).toBeUndefined();
        expect(properties[PO_PROPERTIES.TOKO]).toEqual({ select: { name: 'Toko X' } });
        expect(properties[PO_PROPERTIES.FULL_PRICE]).toEqual({ number: 500000 });
    });

    test('addPO keeps provided optional fields', async () => {
        await notionService.addPO({ name: 'Figure', toko: 'T', links: 'https://x.test', releaseDate: '2026-05-01', fullPrice: 1, dp: 1 });
        const { properties } = mockCreate.mock.calls[0][0];
        expect(properties[PO_PROPERTIES.LINKS]).toEqual({ url: 'https://x.test' });
        expect(properties[PO_PROPERTIES.RELEASE_DATE]).toEqual({ rich_text: [{ text: { content: '2026-05-01' } }] });
    });

    test('addWishlistItem maps each optional field to the right property type', async () => {
        await notionService.addWishlistItem({
            name: 'Keyboard', price: 750000, url: 'https://k.test', note: 'tkl', priority: 'High', category: 'skip'
        });
        const { properties } = mockCreate.mock.calls[0][0];
        expect(properties[WISHLIST_PROPERTIES.URL]).toEqual({ url: 'https://k.test' });
        expect(properties[WISHLIST_PROPERTIES.NOTE]).toEqual({ rich_text: [{ text: { content: 'tkl' } }] });
        expect(properties[WISHLIST_PROPERTIES.PRIORITY]).toEqual({ select: { name: 'High' } });
        expect(properties[WISHLIST_PROPERTIES.CATEGORY]).toBeUndefined();
    });

    test('checkDuplicateWishlistName uses an equals filter on the wishlist data source', async () => {
        mockQuery.mockResolvedValue({ results: [{}] });
        expect(await notionService.checkDuplicateWishlistName('Keyboard')).toBe(true);
        const params = mockQuery.mock.calls[0][0];
        expect(params.data_source_id).toBe('wishlist-ds');
        expect(params.filter).toEqual({ property: 'Name', title: { equals: 'Keyboard' } });
    });

    test('getPOs formats entries and getWishlistItems lists optional fields', async () => {
        mockQuery.mockResolvedValueOnce({
            results: [{
                properties: {
                    [PO_PROPERTIES.NAME]: { title: [{ text: { content: 'Figure' } }] },
                    [PO_PROPERTIES.TOKO]: { rich_text: [{ text: { content: 'Toko X' } }] },
                    [PO_PROPERTIES.FULL_PRICE]: { number: 500000 },
                    [PO_PROPERTIES.DP]: { number: 100000 }
                }
            }]
        });
        const pos = await notionService.getPOs();
        expect(pos).toContain('Figure');
        expect(pos).toContain('Full: Rp. 500,000');
        expect(pos).toContain('Release: TBD');

        mockQuery.mockResolvedValueOnce({
            results: [{
                properties: {
                    [WISHLIST_PROPERTIES.NAME]: { title: [{ text: { content: 'Keyboard' } }] },
                    [WISHLIST_PROPERTIES.PRICE]: { number: 750000 },
                    [WISHLIST_PROPERTIES.URL]: { url: 'https://k.test' }
                }
            }]
        });
        const wishlist = await notionService.getWishlistItems();
        expect(wishlist).toContain('Keyboard');
        expect(wishlist).toContain('Rp. 750,000');
        expect(wishlist).toContain('🔗 URL: https://k.test');
    });
});

describe('cron getYesterdayExpenses', () => {
    test('builds a summary through NotionService.getExpensesBetween', async () => {
        mockQuery.mockResolvedValue({ results: PAGES });
        const { getYesterdayExpenses } = require('../../cron');
        const result = await getYesterdayExpenses();
        expect(result).toContain('Food: Rp. 75,000');
        expect(result).toContain('Lunch - Rp. 50,000');
        expect(result).toContain('Total Expenses Yesterday: Rp. 100,000');
    });
});
