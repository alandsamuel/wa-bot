// The .env ids are usually database ids (copied from a Notion URL), but API version 2025-09-03 needs
// data source ids for queries and page parents. Pins the resolution in NotionService.
const mockRetrieve = jest.fn();
const mockQuery = jest.fn();
const mockCreate = jest.fn();

jest.mock('@notionhq/client', () => ({
    Client: jest.fn().mockImplementation(() => ({
        databases: { retrieve: (...args) => mockRetrieve(...args) },
        dataSources: { query: (...args) => mockQuery(...args) },
        pages: { create: (...args) => mockCreate(...args) }
    }))
}));

process.env.NOTION_DATABASE_ID = 'expenses-db';
process.env.PO_DATABASE_ID = 'po-db';
process.env.WISHLIST_DATABASE_ID = 'wishlist-ds';

const notionService = require('../../NotionService');
const { MESSAGES } = require('../../constants');

const notFound = () => Object.assign(new Error('not a database'), { code: 'object_not_found' });

beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
    mockRetrieve.mockReset();
    mockQuery.mockReset().mockResolvedValue({ results: [] });
    mockCreate.mockReset().mockResolvedValue({ id: 'new-page' });
    notionService.resolvedDataSourceIds.clear();
});

afterEach(() => jest.restoreAllMocks());

describe('resolving a database id', () => {
    test('queries the data source of the database instead of the database id', async () => {
        mockRetrieve.mockResolvedValue({ data_sources: [{ id: 'expenses-ds', name: 'Expenses' }] });

        await notionService.getCategories();

        expect(mockRetrieve).toHaveBeenCalledWith({ database_id: 'expenses-db' });
        expect(mockQuery.mock.calls[0][0].data_source_id).toBe('expenses-ds');
    });

    test('creates pages under the resolved data source, for expenses and PO alike', async () => {
        mockRetrieve.mockImplementation(({ database_id }) => Promise.resolve({
            data_sources: [{ id: database_id.replace('-db', '-ds') }]
        }));

        await notionService.addExpense({ amount: 1000, category: 'Food', description: 'Lunch', date: '2026-02-07' });
        await notionService.addPO({ name: 'Figure', toko: 'T', links: 'skip', releaseDate: 'skip', fullPrice: 1, dp: 1 });

        expect(mockCreate.mock.calls[0][0].parent).toEqual({ data_source_id: 'expenses-ds' });
        expect(mockCreate.mock.calls[1][0].parent).toEqual({ data_source_id: 'po-ds' });
    });

    test('looks the id up once and reuses it, even for concurrent calls', async () => {
        mockRetrieve.mockResolvedValue({ data_sources: [{ id: 'expenses-ds' }] });

        await Promise.all([notionService.getCategories(), notionService.getCategories()]);
        await notionService.getCategories();

        expect(mockRetrieve).toHaveBeenCalledTimes(1);
        expect(mockQuery).toHaveBeenCalledTimes(3);
    });

    test('uses the first data source when a database has several, and says so', async () => {
        mockRetrieve.mockResolvedValue({ data_sources: [{ id: 'first-ds', name: 'First' }, { id: 'second-ds' }] });

        await notionService.getCategories();

        expect(mockQuery.mock.calls[0][0].data_source_id).toBe('first-ds');
        expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('2 data sources'));
    });
});

describe('an id that is already a data source id', () => {
    test('is used as given when it is not a database', async () => {
        mockRetrieve.mockRejectedValue(notFound());

        await notionService.getCategories();

        expect(mockQuery.mock.calls[0][0].data_source_id).toBe('expenses-db');
    });

    test('is used as given when the response lists no data sources', async () => {
        mockRetrieve.mockResolvedValue({ data_sources: [] });

        await notionService.getCategories();

        expect(mockQuery.mock.calls[0][0].data_source_id).toBe('expenses-db');
    });
});

describe('!notionlink (getDatabaseLinks)', () => {
    test('lists the url Notion reports for each configured database', async () => {
        mockRetrieve.mockImplementation(({ database_id }) => Promise.resolve({
            url: `https://www.notion.so/${database_id}-page`
        }));

        const message = await notionService.getDatabaseLinks();

        expect(message.split('\n')).toEqual([
            MESSAGES.NOTION_LINK_HEADER,
            'Expenses: https://www.notion.so/expenses-db-page',
            'Pre-orders: https://www.notion.so/po-db-page',
            'Wishlist: https://www.notion.so/wishlist-ds-page'
        ]);
    });

    test('falls back to a link built from the id when Notion cannot retrieve it', async () => {
        const original = notionService.wishlistDatabaseId;
        notionService.wishlistDatabaseId = '12345678-1234-1234-1234-123456789abc';
        mockRetrieve.mockImplementation(({ database_id }) => (
            database_id === 'expenses-db'
                ? Promise.resolve({ url: 'https://www.notion.so/real-expenses' })
                : Promise.reject(notFound())
        ));

        try {
            const lines = (await notionService.getDatabaseLinks()).split('\n');
            expect(lines[1]).toBe('Expenses: https://www.notion.so/real-expenses');
            expect(lines[2]).toBe('Pre-orders: https://www.notion.so/podb'); // dashes are stripped from the id
            expect(lines[3]).toBe('Wishlist: https://www.notion.so/12345678123412341234123456789abc');
        } finally {
            notionService.wishlistDatabaseId = original;
        }
    });

    test('leaves out a database whose env id is not set, and says so when none are set', async () => {
        const saved = [notionService.dataSourceId, notionService.poDatabaseId, notionService.wishlistDatabaseId];
        mockRetrieve.mockResolvedValue({ url: 'https://www.notion.so/x' });
        try {
            notionService.poDatabaseId = undefined;
            expect((await notionService.getDatabaseLinks()).split('\n')).toHaveLength(3);

            notionService.dataSourceId = undefined;
            notionService.wishlistDatabaseId = undefined;
            expect(await notionService.getDatabaseLinks()).toBe(MESSAGES.NOTION_LINK_NONE);
        } finally {
            [notionService.dataSourceId, notionService.poDatabaseId, notionService.wishlistDatabaseId] = saved;
        }
    });
});

describe('failures', () => {
    test('a failing query is still reported with the short user-facing message', async () => {
        mockRetrieve.mockResolvedValue({ data_sources: [{ id: 'expenses-ds' }] });
        mockQuery.mockRejectedValue(notFound());

        await expect(notionService.getCategories()).rejects.toThrow(MESSAGES.FAILED_FETCH_CATEGORIES);
    });
});
