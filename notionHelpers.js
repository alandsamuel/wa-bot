// Pure helpers shared by NotionService and its callers: date ranges, filters,
// property writers (build Notion payloads) and property readers (parse pages).
const { NOTION_PROPERTIES, SKIP_KEYWORD } = require('./constants');

// ---------- Date ranges ----------
// NOTE: bounds use the host-local Date (see "Known issues" in AGENT.md).

/** First and last day of the current month as ISO strings. */
function getMonthRange(now = new Date()) {
    return {
        startDate: new Date(now.getFullYear(), now.getMonth(), 1).toISOString(),
        endDate: new Date(now.getFullYear(), now.getMonth() + 1, 0).toISOString()
    };
}

/** Start (00:00:00) and end (23:59:59) of the current day as ISO strings. */
function getDayRange(now = new Date()) {
    return {
        startDate: new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString(),
        endDate: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59).toISOString()
    };
}

// ---------- Filters / sorts ----------

/** Filter for expenses whose Date falls within [startDate, endDate]. */
function dateRangeFilter(startDate, endDate) {
    return {
        and: [
            { property: NOTION_PROPERTIES.DATE, date: { on_or_after: startDate } },
            { property: NOTION_PROPERTIES.DATE, date: { on_or_before: endDate } }
        ]
    };
}

function sortBy(property, direction = 'descending') {
    return [{ property, direction }];
}

// ---------- Property writers ----------

const titleProp = (content) => ({ title: [{ text: { content } }] });
const richTextProp = (content) => ({ rich_text: [{ text: { content } }] });
const selectProp = (name) => ({ select: { name } });
const numberProp = (value) => ({ number: value });
const urlProp = (url) => ({ url });
const dateProp = (start) => ({ date: { start } });

/** True when an optional flow answer is empty or the literal "skip". */
function isSkipped(value) {
    return !value || String(value).toLowerCase() === SKIP_KEYWORD;
}

/** Sets properties[key] = build(value) unless the optional value was skipped. */
function setOptionalProperty(properties, key, value, build) {
    if (!isSkipped(value)) {
        properties[key] = build(value);
    }
}

/**
 * Formats a Date as local YYYY-MM-DD (what the Notion Date column stores).
 * A string that already starts with YYYY-MM-DD (e.g. a receipt date) is returned as-is:
 * `new Date('2026-01-30')` is UTC midnight, so reading it back with local getters would
 * shift the day on hosts behind UTC.
 */
function toLocalDateString(date) {
    if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(date)) {
        return date.slice(0, 10);
    }
    const d = new Date(date);
    const month = (d.getMonth() + 1).toString().padStart(2, '0');
    const day = d.getDate().toString().padStart(2, '0');
    return `${d.getFullYear()}-${month}-${day}`;
}

// ---------- Property readers ----------

const readTitle = (prop, fallback = '') => prop?.title?.[0]?.text?.content || fallback;
const readRichText = (prop, fallback = '') => prop?.rich_text?.[0]?.text?.content || fallback;
const readNumber = (prop, fallback = 0) => prop?.number || fallback;
const readSelect = (prop, fallback = '') => prop?.select?.name || fallback;
const readUrl = (prop, fallback = '') => prop?.url || fallback;
const readDate = (prop, fallback = '') => prop?.date?.start || fallback;

/** Normalises an expense page into a plain object (defaults match the old inline reads). */
function parseExpensePage(page) {
    const props = page.properties;
    return {
        id: page.id,
        name: readTitle(props[NOTION_PROPERTIES.NAME], 'No description'),
        amount: readNumber(props[NOTION_PROPERTIES.AMOUNT]),
        category: readSelect(props[NOTION_PROPERTIES.CATEGORY], 'Uncategorized'),
        date: readDate(props[NOTION_PROPERTIES.DATE], null)
    };
}

/** Sums expenses overall and per category. */
function groupByCategory(expenses) {
    const byCategory = {};
    let total = 0;
    for (const { category, amount } of expenses) {
        total += amount;
        byCategory[category] = (byCategory[category] || 0) + amount;
    }
    return { total, byCategory };
}

module.exports = {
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
    isSkipped,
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
};
