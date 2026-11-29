// Pins the exact Notion requests behind !recent, !top and !budget (the methods that were moved to
// dataSources.query), and the budget.json persistence, with the Notion client and fs mocked.
const mockQuery = jest.fn();

jest.mock('@notionhq/client', () => ({
    // databases.query is absent on purpose (any leftover call would throw); databases.retrieve rejects because
    // the ids below are data source ids already (see notion-id-resolution.test.js for database ids).
    Client: jest.fn().mockImplementation(() => ({
        databases: { retrieve: () => Promise.reject(Object.assign(new Error('not a database'), { code: 'object_not_found' })) },
        dataSources: { query: (...args) => mockQuery(...args) },
        pages: { create: jest.fn() }
    }))
}));

process.env.NOTION_DATABASE_ID = 'expenses-ds';
process.env.PO_DATABASE_ID = 'po-ds';
process.env.WISHLIST_DATABASE_ID = 'wishlist-ds';

const fs = require('fs');
const notionService = require('../../NotionService');
const { getMonthRange } = require('../../notionHelpers');
const { MESSAGES, NOTION_PROPERTIES } = require('../../constants');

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
    expensePage('Taxi', 25000, 'Transport', '2026-02-06')
];

// Pin "now" to mid-February 2026 (only Date is faked; promises and timers keep working).
const NOW = new Date(2026, 1, 15, 12, 0, 0);
const FEB = getMonthRange(NOW);

beforeEach(() => {
    jest.useFakeTimers({
        now: NOW,
        doNotFake: ['nextTick', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'queueMicrotask', 'performance']
    });
    mockQuery.mockReset();
    mockQuery.mockResolvedValue({ results: PAGES });
});

afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
});

function expectCurrentMonthQueryOnExpensesDataSource(request) {
    expect(request.data_source_id).toBe('expenses-ds');
    expect(request).not.toHaveProperty('database_id');
    expect(request.filter).toEqual({
        and: [
            { property: NOTION_PROPERTIES.DATE, date: { on_or_after: FEB.startDate } },
            { property: NOTION_PROPERTIES.DATE, date: { on_or_before: FEB.endDate } }
        ]
    });
}

describe('!recent', () => {
    test('queries the expenses data source for the current month, newest first, limited to the page size', async () => {
        await notionService.getRecentExpenses(10);

        expect(mockQuery).toHaveBeenCalledTimes(1);
        const request = mockQuery.mock.calls[0][0];
        expectCurrentMonthQueryOnExpensesDataSource(request);
        expect(request.sorts).toEqual([{ property: NOTION_PROPERTIES.DATE, direction: 'descending' }]);
        expect(request.page_size).toBe(10);
    });

    test('defaults to 10 entries', async () => {
        await notionService.getRecentExpenses();
        expect(mockQuery.mock.calls[0][0].page_size).toBe(10);
    });

    test('reports the number of entries returned, not the requested limit', async () => {
        const result = await notionService.getRecentExpenses(10);
        expect(result).toContain(MESSAGES.RECENT_HEADER.replace('{count}', 2));
    });

    test('returns the empty message when nothing was spent this month', async () => {
        mockQuery.mockResolvedValue({ results: [] });
        await expect(notionService.getRecentExpenses()).resolves.toBe(MESSAGES.NO_RECENT_EXPENSES);
    });

    test('hides Notion errors behind the short failure message', async () => {
        jest.spyOn(console, 'error').mockImplementation(() => {});
        mockQuery.mockRejectedValue(new Error('object_not_found: secret detail'));
        await expect(notionService.getRecentExpenses()).rejects.toThrow(MESSAGES.FAILED_RETRIEVE_EXPENSES);
    });
});

describe('!top', () => {
    test('queries the expenses data source for the current month with no sort or page size', async () => {
        await notionService.getTopCategories();

        const request = mockQuery.mock.calls[0][0];
        expectCurrentMonthQueryOnExpensesDataSource(request);
        expect(request).not.toHaveProperty('sorts');
        expect(request).not.toHaveProperty('page_size');
    });

    test('returns the empty message when there is no data', async () => {
        mockQuery.mockResolvedValue({ results: [] });
        await expect(notionService.getTopCategories()).resolves.toBe(MESSAGES.NO_CATEGORIES_FOUND);
    });

    test('hides Notion errors behind the short failure message', async () => {
        jest.spyOn(console, 'error').mockImplementation(() => {});
        mockQuery.mockRejectedValue(new Error('boom'));
        await expect(notionService.getTopCategories()).rejects.toThrow();
    });
});

describe('!budget', () => {
    test('queries the expenses data source for the current month and sums what was spent', async () => {
        jest.spyOn(notionService, 'loadBudget').mockReturnValue({ monthly: 150000 });

        const result = await notionService.getBudgetStatus();

        expectCurrentMonthQueryOnExpensesDataSource(mockQuery.mock.calls[0][0]);
        expect(result).toContain('Rp. 150,000'); // budget
        expect(result).toContain('Rp. 75,000'); // spent: 50,000 + 25,000
        expect(result).toContain('50%');
    });

    test('does not query Notion at all when no budget is set', async () => {
        jest.spyOn(notionService, 'loadBudget').mockReturnValue({});

        await expect(notionService.getBudgetStatus()).resolves.toBe(MESSAGES.BUDGET_NO_BUDGET);
        expect(mockQuery).not.toHaveBeenCalled();
    });

    test.each([
        [79, 'below 80% -> no alert'],
        [80, 'exactly 80% -> warning'],
        [99, '99% -> warning'],
        [100, 'exactly 100% -> alert'],
        [140, 'over budget -> alert']
    ])('spent at %i%% (%s)', async (percent) => {
        mockQuery.mockResolvedValue({ results: [expensePage('X', percent * 1000, 'Food', '2026-02-01')] });
        jest.spyOn(notionService, 'loadBudget').mockReturnValue({ monthly: 100000 });

        const result = await notionService.getBudgetStatus();

        const warning = MESSAGES.BUDGET_ALERT_80.replace('{percent}', percent);
        const alert = MESSAGES.BUDGET_ALERT_100.replace('{percent}', percent);
        expect(result.includes(warning)).toBe(percent >= 80 && percent < 100);
        expect(result.includes(alert)).toBe(percent >= 100);
    });
});

describe('budget.json persistence (fs mocked: never touches the real file)', () => {
    let store;

    beforeEach(() => {
        store = null;
        jest.spyOn(fs, 'existsSync').mockImplementation(() => store !== null);
        jest.spyOn(fs, 'readFileSync').mockImplementation(() => store);
        jest.spyOn(fs, 'writeFileSync').mockImplementation((_file, data) => {
            store = data;
        });
    });

    test('setBudget stores { monthly, updatedAt } and loadBudget reads it back', async () => {
        const reply = await notionService.setBudget(5000000);

        expect(reply).toBe(MESSAGES.BUDGET_SET.replace('{budget}', '5,000,000'));
        expect(fs.writeFileSync.mock.calls[0][0]).toMatch(/budget\.json$/);
        const saved = notionService.loadBudget();
        expect(saved.monthly).toBe(5000000);
        expect(new Date(saved.updatedAt).toISOString()).toBe(saved.updatedAt);
    });

    test('setBudget replaces the amount but keeps other stored fields', async () => {
        store = JSON.stringify({ monthly: 1000, note: 'keep me' });

        await notionService.setBudget(2000);

        expect(notionService.loadBudget()).toMatchObject({ monthly: 2000, note: 'keep me' });
    });

    test('loadBudget returns {} when no file exists', () => {
        expect(notionService.loadBudget()).toEqual({});
    });

    test('loadBudget returns {} (and logs) when the file is corrupt', () => {
        jest.spyOn(console, 'error').mockImplementation(() => {});
        store = '{not json';
        expect(notionService.loadBudget()).toEqual({});
    });

    test('saveBudget surfaces a short error when the write fails', () => {
        jest.spyOn(console, 'error').mockImplementation(() => {});
        fs.writeFileSync.mockImplementation(() => {
            throw new Error('EACCES');
        });
        expect(() => notionService.saveBudget({ monthly: 1 })).toThrow('Failed to save budget');
    });

    test('!budget end to end: set, then status uses the stored amount', async () => {
        await notionService.setBudget(150000);

        const result = await notionService.getBudgetStatus();

        expect(result).toContain('Rp. 150,000');
        expect(result).toContain('50%');
    });
});
