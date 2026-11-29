const { Client } = require('@notionhq/client');
const { NOTION_PROPERTIES, PO_PROPERTIES, WISHLIST_PROPERTIES, DATE_LOCALE, MESSAGES, DATE_FORMAT_OPTIONS } = require('./constants');
const { addThousandSeparator } = require('./helper');
const logger = require('./logger');
const {
    getMonthRange,
    getDayRange,
    dateRangeFilter,
    sortBy,
    titleProp,
    richTextProp,
    selectProp,
    numberProp,
    urlProp,
    dateProp,
    setOptionalProperty,
    toLocalDateString,
    readTitle,
    readRichText,
    readNumber,
    readSelect,
    readUrl,
    readDate,
    parseExpensePage,
    groupByCategory
} = require('./notionHelpers');
const fs = require('fs');
const path = require('path');
require('dotenv').config();

const BUDGET_FILE = path.join(__dirname, 'budget.json');

class NotionService {
    constructor() {
        this.notion = new Client({
            auth: process.env.NOTION_TOKEN
        });
        // The ids in .env may be database ids (what Notion shows in the URL / "Copy link") or data source ids;
        // resolveDataSourceId() turns either into the data source id the API needs.
        this.dataSourceId = process.env.NOTION_DATABASE_ID;
        this.poDatabaseId = process.env.PO_DATABASE_ID;
        this.wishlistDatabaseId = process.env.WISHLIST_DATABASE_ID;
        this.resolvedDataSourceIds = new Map();
    }

    // ---------- Query helpers ----------

    /**
     * Returns the data source id for an id that is either a database id or already a data source id.
     * Since API version 2025-09-03 queries and page parents need the data source id, but the id copied
     * from a Notion URL is the database id (data_source query then fails with object_not_found).
     * The lookup is cached per id; the promise is cached so concurrent calls share one request.
     */
    resolveDataSourceId(id) {
        if (!this.resolvedDataSourceIds.has(id)) {
            const lookup = this.lookupDataSourceId(id).catch((error) => {
                this.resolvedDataSourceIds.delete(id); // don't cache failures
                throw error;
            });
            this.resolvedDataSourceIds.set(id, lookup);
        }
        return this.resolvedDataSourceIds.get(id);
    }

    async lookupDataSourceId(id) {
        let database;
        try {
            database = await this.notion.databases.retrieve({ database_id: id });
        } catch (error) {
            // Not a database id (most likely already a data source id): use it as given.
            logger.debug(`Notion id is not a database id (${error.code || error.message}); using it as a data source id`);
            return id;
        }

        const dataSources = database.data_sources || [];
        if (dataSources.length === 0) {
            logger.debug('Notion database has no data_sources in the response; using the id as given');
            return id;
        }
        if (dataSources.length > 1) {
            logger.warn(`Notion database has ${dataSources.length} data sources; using the first (${dataSources[0].name || dataSources[0].id})`);
        }
        logger.debug(`Notion database ${id} resolved to data source ${dataSources[0].id}`);
        return dataSources[0].id;
    }

    /** Runs a data source query (`id` may be a database id or a data source id) and returns the raw Notion response. */
    async queryDataSource(id, params = {}) {
        const startedAt = Date.now();
        try {
            const dataSourceId = await this.resolveDataSourceId(id);
            logger.debug(`Notion query data_source_id=${dataSourceId}`, params);
            const response = await this.notion.dataSources.query({ data_source_id: dataSourceId, ...params });
            logger.debug(`Notion query returned ${response.results?.length ?? 0} row(s) in ${Date.now() - startedAt}ms (has_more=${Boolean(response.has_more)})`);
            return response;
        } catch (error) {
            logger.debug(`Notion query failed after ${Date.now() - startedAt}ms: ${error.code || ''} ${error.status || ''} ${error.message}`);
            throw error;
        }
    }

    /** Page parent for a new row: `{ data_source_id }` resolved from a database id or data source id. */
    async dataSourceParent(id) {
        return { data_source_id: await this.resolveDataSourceId(id) };
    }

    /** Creates a page under `parent` and logs the request (property payload only, never the token). */
    async createPage(label, parent, properties) {
        const startedAt = Date.now();
        logger.debug(`Notion create page (${label})`, { parent, properties });
        try {
            const page = await this.notion.pages.create({ parent, properties });
            logger.debug(`Notion create page (${label}) ok in ${Date.now() - startedAt}ms, id=${page?.id}`);
            return page;
        } catch (error) {
            logger.debug(`Notion create page (${label}) failed after ${Date.now() - startedAt}ms: ${error.code || ''} ${error.status || ''} ${error.message}`);
            throw error;
        }
    }

    /** Queries expenses between two ISO dates (inclusive) and returns parsed rows. */
    async getExpensesBetween(startDate, endDate, { sorts, pageSize } = {}) {
        const params = { filter: dateRangeFilter(startDate, endDate) };
        if (sorts) params.sorts = sorts;
        if (pageSize) params.page_size = pageSize;

        const response = await this.queryDataSource(this.dataSourceId, params);
        return response.results.map(parseExpensePage);
    }

    /** Parsed expenses for the current month. */
    getMonthExpenses(options) {
        const { startDate, endDate } = getMonthRange();
        return this.getExpensesBetween(startDate, endDate, options);
    }

    // ---------- Expenses ----------

    async getMonthlyExpenses() {
        const { startDate } = getMonthRange();

        try {
            const expenses = await this.getMonthExpenses({ sorts: sortBy(NOTION_PROPERTIES.DATE) });

            if (expenses.length === 0) {
                return MESSAGES.NO_EXPENSES_FOUND;
            }

            let message = MESSAGES.EXPENSES_HEADER + '\n';
            const monthYear = new Date(startDate).toLocaleDateString(DATE_LOCALE, DATE_FORMAT_OPTIONS);
            message += MESSAGES.EXPENSES_FOR_MONTH.replace('{monthYear}', monthYear) + '\n\n';

            let totalExpenses = 0;
            expenses.forEach(({ name, amount, date }) => {
                message += MESSAGES.EXPENSE_ITEM
                    .replace('{name}', name)
                    .replace('{amount}', addThousandSeparator(amount))
                    .replace('{date}', date || 'No date') + '\n';
                totalExpenses += amount;
            });

            message += MESSAGES.TOTAL_EXPENSES.replace('{total}', addThousandSeparator(totalExpenses));

            return message;
        } catch (error) {
            logger.error(MESSAGES.ERROR_HANDLER, error);
            throw new Error(MESSAGES.FAILED_RETRIEVE_EXPENSES);
        }
    }

    async addExpense({ amount, category, description, date }) {
        try {
            await this.createPage('expense', await this.dataSourceParent(this.dataSourceId), {
                [NOTION_PROPERTIES.NAME]: titleProp(description),
                [NOTION_PROPERTIES.AMOUNT]: numberProp(amount),
                [NOTION_PROPERTIES.CATEGORY]: selectProp(category),
                [NOTION_PROPERTIES.DATE]: dateProp(toLocalDateString(date))
            });

            return MESSAGES.EXPENSE_ADDED.replace('{amount}', amount).replace('{description}', description);
        } catch (error) {
            logger.error(MESSAGES.ERROR_HANDLER, error);
            throw new Error(MESSAGES.FAILED_ADD_EXPENSE);
        }
    }

    async getCategories() {
        try {
            const response = await this.queryDataSource(this.dataSourceId, {
                filter: {
                    property: NOTION_PROPERTIES.CATEGORY,
                    select: {
                        is_not_empty: true
                    }
                }
            });

            const categories = new Set();
            response.results.forEach((page) => {
                const category = readSelect(page.properties[NOTION_PROPERTIES.CATEGORY]);
                if (category) {
                    categories.add(category);
                }
            });

            return Array.from(categories);
        } catch (error) {
            logger.error(MESSAGES.ERROR_HANDLER, error);
            throw new Error(MESSAGES.FAILED_FETCH_CATEGORIES);
        }
    }

    async getTodayExpenses() {
        const { startDate, endDate } = getDayRange();

        try {
            const rows = await this.getExpensesBetween(startDate, endDate, { sorts: sortBy(NOTION_PROPERTIES.DATE) });
            const expenses = rows.map(({ id, amount, category, name, date }) => ({
                id,
                amount,
                category,
                description: name,
                date
            }));

            const total = expenses.reduce((sum, e) => sum + (e.amount || 0), 0);
            return {
                total,
                count: expenses.length,
                expenses
            };
        } catch (error) {
            logger.error(MESSAGES.ERROR_HANDLER, error);
            throw new Error(MESSAGES.FAILED_RETRIEVE_EXPENSES);
        }
    }

    async getMonthlySummary() {
        const { startDate } = getMonthRange();

        try {
            const expenses = await this.getMonthExpenses();
            const { total, byCategory } = groupByCategory(expenses);
            const monthYear = new Date(startDate).toLocaleDateString(DATE_LOCALE, DATE_FORMAT_OPTIONS);

            return {
                total,
                count: expenses.length,
                byCategory,
                period: monthYear
            };
        } catch (error) {
            logger.error(MESSAGES.ERROR_HANDLER, error);
            throw new Error(MESSAGES.FAILED_RETRIEVE_EXPENSES);
        }
    }

    async searchExpenses(term) {
        try {
            const response = await this.queryDataSource(this.dataSourceId, {
                filter: {
                    property: NOTION_PROPERTIES.NAME,
                    title: {
                        contains: term
                    }
                },
                sorts: sortBy(NOTION_PROPERTIES.DATE)
            });

            if (response.results.length === 0) {
                return MESSAGES.NO_SEARCH_RESULTS.replace('{term}', term);
            }

            let message = MESSAGES.SEARCH_RESULTS.replace('{term}', term) + '\n\n';

            let totalExpenses = 0;
            response.results.map(parseExpensePage).forEach(({ name, amount, category, date }) => {
                message += `${name}\n💰 Rp. ${addThousandSeparator(amount)} | 📁 ${category} | 📅 ${date || 'No date'}\n\n`;
                totalExpenses += amount;
            });

            message += MESSAGES.TOTAL_EXPENSES.replace('{total}', addThousandSeparator(totalExpenses));

            return message;
        } catch (error) {
            logger.error(MESSAGES.ERROR_HANDLER, error);
            throw new Error(MESSAGES.FAILED_RETRIEVE_EXPENSES);
        }
    }

    async getRecentExpenses(limit = 10) {
        try {
            const expenses = await this.getMonthExpenses({
                sorts: sortBy(NOTION_PROPERTIES.DATE),
                pageSize: limit
            });

            if (expenses.length === 0) {
                return MESSAGES.NO_RECENT_EXPENSES;
            }

            let message = MESSAGES.RECENT_HEADER.replace('{count}', expenses.length) + '\n\n';

            expenses.forEach(({ name, amount, category, date }) => {
                message += `• ${name}\n  💰 Rp. ${addThousandSeparator(amount)} | 📁 ${category} | 📅 ${date || 'No date'}\n\n`;
            });

            return message;
        } catch (error) {
            logger.error(MESSAGES.ERROR_HANDLER, error);
            throw new Error(MESSAGES.FAILED_RETRIEVE_EXPENSES);
        }
    }

    async getTopCategories() {
        try {
            const expenses = await this.getMonthExpenses();

            if (expenses.length === 0) {
                return MESSAGES.NO_CATEGORIES_FOUND;
            }

            const { total, byCategory } = groupByCategory(expenses);
            const sortedCategories = Object.entries(byCategory).sort((a, b) => b[1] - a[1]);

            let message = MESSAGES.TOP_CATEGORIES_HEADER + '\n\n';
            let rank = 1;

            sortedCategories.forEach(([category, amount]) => {
                const percent = total > 0 ? ((amount / total) * 100).toFixed(1) : 0;
                const bar = '█'.repeat(Math.ceil(percent / 5));
                message += `${rank}. ${category}\n   Rp. ${addThousandSeparator(amount)} (${percent}%)\n   ${bar}\n\n`;
                rank++;
            });

            message += `💰 Total: Rp. ${addThousandSeparator(total)}`;

            return message;
        } catch (error) {
            logger.error(MESSAGES.ERROR_HANDLER, error);
            throw new Error(MESSAGES.FAILED_RETRIEVE_EXPENSES);
        }
    }

    // ---------- Links ----------

    /** The databases the bot uses, from the env ids, in display order. Unset ids are left out. */
    getConfiguredDatabases() {
        return [
            { label: 'Expenses', id: this.dataSourceId },
            { label: 'Pre-orders', id: this.poDatabaseId },
            { label: 'Wishlist', id: this.wishlistDatabaseId }
        ].filter(({ id }) => id);
    }

    /** Link to one database: the `url` Notion reports, else a link built from the id (works for a database or page id). */
    async getDatabaseUrl(id) {
        try {
            const database = await this.notion.databases.retrieve({ database_id: id });
            if (database.url) return database.url;
        } catch (error) {
            logger.debug(`Notion databases.retrieve failed for the link (${error.code || error.message}); building the link from the id`);
        }
        return `https://www.notion.so/${id.replace(/-/g, '')}`;
    }

    /** One line per configured database (expenses, PO, wishlist) with its Notion link. */
    async getDatabaseLinks() {
        const databases = this.getConfiguredDatabases();
        if (databases.length === 0) return MESSAGES.NOTION_LINK_NONE;

        const urls = await Promise.all(databases.map(({ id }) => this.getDatabaseUrl(id)));
        const lines = databases.map(({ label }, index) => MESSAGES.NOTION_LINK_ITEM
            .replace('{label}', () => label)
            .replace('{url}', () => urls[index]));
        return [MESSAGES.NOTION_LINK_HEADER, ...lines].join('\n');
    }

    // ---------- Pre-orders ----------

    async getPOs() {
        try {
            const response = await this.queryDataSource(this.poDatabaseId, {
                sorts: sortBy(PO_PROPERTIES.RELEASE_DATE, 'ascending')
            });

            if (response.results.length === 0) {
                return MESSAGES.NO_POS_FOUND;
            }

            let message = MESSAGES.POS_HEADER + '\n\n';

            response.results.forEach((page) => {
                const properties = page.properties;
                const name = readTitle(properties[PO_PROPERTIES.NAME], 'Unknown');
                const toko = readRichText(properties[PO_PROPERTIES.TOKO], 'N/A');
                const fullPrice = readNumber(properties[PO_PROPERTIES.FULL_PRICE]);
                const dp = readNumber(properties[PO_PROPERTIES.DP]);
                const pelunas = readNumber(properties[PO_PROPERTIES.PELUNAS]);
                const releaseDate = readDate(properties[PO_PROPERTIES.RELEASE_DATE], 'TBD');
                const arrived = readSelect(properties[PO_PROPERTIES.ARRIVED], 'N/A');

                message += MESSAGES.PO_ITEM
                    .replace('{name}', name)
                    .replace('{toko}', toko)
                    .replace('{fullPrice}', addThousandSeparator(fullPrice))
                    .replace('{dp}', addThousandSeparator(dp))
                    .replace('{pelunas}', addThousandSeparator(pelunas))
                    .replace('{releaseDate}', releaseDate)
                    .replace('{arrived}', arrived) + '\n';
            });

            return message;
        } catch (error) {
            logger.error(MESSAGES.ERROR_HANDLER, error);
            throw new Error(MESSAGES.FAILED_RETRIEVE_POS);
        }
    }

    async addPO(poData) {
        try {
            const properties = {
                [PO_PROPERTIES.NAME]: titleProp(poData.name),
                [PO_PROPERTIES.TOKO]: selectProp(poData.toko),
                [PO_PROPERTIES.FULL_PRICE]: numberProp(Number(poData.fullPrice)),
                [PO_PROPERTIES.DP]: numberProp(Number(poData.dp))
            };

            // Optional fields (the user may answer "skip")
            setOptionalProperty(properties, PO_PROPERTIES.LINKS, poData.links, urlProp);
            setOptionalProperty(properties, PO_PROPERTIES.RELEASE_DATE, poData.releaseDate, richTextProp);

            // Note: Pelunas, Status Lunas, and Arrived are formula/calculated fields in Notion
            // They don't need to be set here as they're automatically calculated

            await this.createPage('PO', await this.dataSourceParent(this.poDatabaseId), properties);

            return MESSAGES.PO_ADDED
                .replace('{name}', poData.name)
                .replace('{toko}', poData.toko)
                .replace('{fullPrice}', poData.fullPrice);
        } catch (error) {
            logger.error(MESSAGES.ERROR_HANDLER, error);
            throw new Error(MESSAGES.FAILED_ADD_PO);
        }
    }

    // ---------- Wishlist ----------

    async checkDuplicateWishlistName(name) {
        try {
            const response = await this.queryDataSource(this.wishlistDatabaseId, {
                filter: {
                    property: WISHLIST_PROPERTIES.NAME,
                    title: {
                        equals: name
                    }
                }
            });

            return response.results.length > 0;
        } catch (error) {
            logger.error(MESSAGES.ERROR_HANDLER, error);
            throw new Error(MESSAGES.FAILED_CHECK_DUPLICATE_WISHLIST);
        }
    }

    async getWishlistItems() {
        try {
            const response = await this.queryDataSource(this.wishlistDatabaseId, {
                sorts: sortBy(WISHLIST_PROPERTIES.NAME, 'ascending')
            });

            if (response.results.length === 0) {
                return MESSAGES.NO_WISHLIST_ITEMS_FOUND;
            }

            let message = MESSAGES.WISHLIST_ITEMS_HEADER + '\n\n';

            response.results.forEach((page) => {
                const properties = page.properties;
                const name = readTitle(properties[WISHLIST_PROPERTIES.NAME], 'Unknown');
                const price = readNumber(properties[WISHLIST_PROPERTIES.PRICE]);
                const url = readUrl(properties[WISHLIST_PROPERTIES.URL]);
                const note = readRichText(properties[WISHLIST_PROPERTIES.NOTE]);
                const priority = readSelect(properties[WISHLIST_PROPERTIES.PRIORITY]);
                const category = readSelect(properties[WISHLIST_PROPERTIES.CATEGORY]);

                let optionalFields = '';
                if (url) optionalFields += `🔗 URL: ${url}\n`;
                if (note) optionalFields += `📝 Note: ${note}\n`;
                if (priority) optionalFields += `⭐ Priority: ${priority}\n`;
                if (category) optionalFields += `📁 Category: ${category}`;

                message += MESSAGES.WISHLIST_ITEM
                    .replace('{name}', name)
                    .replace('{price}', addThousandSeparator(price))
                    .replace('{optionalFields}', optionalFields.trim()) + '\n\n';
            });

            return message;
        } catch (error) {
            logger.error(MESSAGES.ERROR_HANDLER, error);
            throw new Error(MESSAGES.FAILED_RETRIEVE_WISHLIST);
        }
    }

    async addWishlistItem(wishlistData) {
        try {
            const properties = {
                [WISHLIST_PROPERTIES.NAME]: titleProp(wishlistData.name),
                [WISHLIST_PROPERTIES.PRICE]: numberProp(Number(wishlistData.price))
            };

            // Optional fields (the user may answer "skip")
            setOptionalProperty(properties, WISHLIST_PROPERTIES.URL, wishlistData.url, urlProp);
            setOptionalProperty(properties, WISHLIST_PROPERTIES.NOTE, wishlistData.note, richTextProp);
            setOptionalProperty(properties, WISHLIST_PROPERTIES.PRIORITY, wishlistData.priority, selectProp);
            setOptionalProperty(properties, WISHLIST_PROPERTIES.CATEGORY, wishlistData.category, selectProp);

            await this.createPage('wishlist item', await this.dataSourceParent(this.wishlistDatabaseId), properties);

            return MESSAGES.WISHLIST_ADDED
                .replace('{name}', wishlistData.name)
                .replace('{price}', wishlistData.price);
        } catch (error) {
            logger.error(MESSAGES.ERROR_HANDLER, error);
            throw new Error(MESSAGES.FAILED_ADD_WISHLIST);
        }
    }

    // ---------- Budget ----------

    loadBudget() {
        try {
            if (fs.existsSync(BUDGET_FILE)) {
                const data = fs.readFileSync(BUDGET_FILE, 'utf8');
                return JSON.parse(data);
            }
        } catch (error) {
            logger.error('Error loading budget:', error);
        }
        return {};
    }

    saveBudget(budgetData) {
        try {
            fs.writeFileSync(BUDGET_FILE, JSON.stringify(budgetData, null, 2));
        } catch (error) {
            logger.error('Error saving budget:', error);
            throw new Error('Failed to save budget');
        }
    }

    async setBudget(amount) {
        const budgetData = this.loadBudget();
        budgetData.monthly = amount;
        budgetData.updatedAt = new Date().toISOString();
        this.saveBudget(budgetData);
        return MESSAGES.BUDGET_SET.replace('{budget}', addThousandSeparator(amount));
    }

    async getBudgetStatus() {
        const budgetData = this.loadBudget();

        if (!budgetData.monthly) {
            return MESSAGES.BUDGET_NO_BUDGET;
        }

        const expenses = await this.getMonthExpenses();
        const spent = expenses.reduce((sum, e) => sum + e.amount, 0);

        const budget = budgetData.monthly;
        const percent = budget > 0 ? Math.round((spent / budget) * 100) : 0;

        let alert = '';
        if (percent >= 100) {
            alert = '\n' + MESSAGES.BUDGET_ALERT_100.replace('{percent}', percent);
        } else if (percent >= 80) {
            alert = '\n' + MESSAGES.BUDGET_ALERT_80.replace('{percent}', percent);
        }

        return MESSAGES.BUDGET_SHOW
            .replace('{budget}', addThousandSeparator(budget))
            .replace('{spent}', addThousandSeparator(spent))
            .replace('{percent}', percent)
            .replace('{alert}', alert);
    }
}

module.exports = new NotionService();
