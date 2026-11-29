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

describe('failures', () => {
    test('a failing query is still reported with the short user-facing message', async () => {
        mockRetrieve.mockResolvedValue({ data_sources: [{ id: 'expenses-ds' }] });
        mockQuery.mockRejectedValue(notFound());

        await expect(notionService.getCategories()).rejects.toThrow(MESSAGES.FAILED_FETCH_CATEGORIES);
    });
});
