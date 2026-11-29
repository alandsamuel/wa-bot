const cron = require('node-cron');
const moment = require('moment-timezone');
const notionService = require('./NotionService');
const { MESSAGES, TIMEZONE } = require('./constants');
const logger = require('./logger');
const { addThousandSeparator } = require('./helper');
const { groupByCategory } = require('./notionHelpers');

// Cron schedule configuration - runs every day at 00:00 (midnight) Asia/Jakarta timezone
const CRON_SCHEDULE = '0 0 * * *';
const REMINDER_CRON_SCHEDULE = '0 23 * * *';

let scheduledTask = null;
let reminderTask = null;

async function getYesterdayExpenses() {
    const yesterday = moment().tz(TIMEZONE).subtract(1, 'day');

    // Date-only bounds (Jakarta day): ISO instants shifted the filter by a day for date-only rows
    const startDate = yesterday.format('YYYY-MM-DD');
    const endDate = startDate;

    try {
        const expenses = await notionService.getExpensesBetween(startDate, endDate);

        if (expenses.length === 0) {
            return MESSAGES.NO_EXPENSES_FOUND;
        }

        const { total, byCategory } = groupByCategory(expenses);

        const dateStr = yesterday.format('ddd, MMM D, YYYY');
        let message = MESSAGES.EXPENSES_HEADER + '\n';
        message += `📊 Yesterday's Expenses (${dateStr})\n`;
        message += `${'='.repeat(60)}\n\n`;

        message += '📁 By Category:\n';
        for (const [category, categoryTotal] of Object.entries(byCategory)) {
            message += `   • ${category}: Rp. ${addThousandSeparator(categoryTotal)}\n`;
        }

        message += `\n📋 All Expenses:\n`;
        expenses.forEach((expense) => {
            message += `   • ${expense.name} - Rp. ${addThousandSeparator(expense.amount)}\n`;
        });

        message += `\n${'='.repeat(60)}\n`;
        message += `Total Expenses Yesterday: Rp. ${addThousandSeparator(total)}`;

        return message;
    } catch (error) {
        logger.error(MESSAGES.ERROR_HANDLER, error);
        throw new Error(MESSAGES.FAILED_RETRIEVE_EXPENSES);
    }
}

/** Sends `text` to every whitelisted number; `label` is only used for logging. */
async function sendToWhitelistedNumbers(client, text, label) {
    const numbers = process.env.WHITELISTED_NUMBERS.split(',');
    for (const number of numbers) {
        await client.sendMessage(`${number.trim()}@c.us`, text);
        logger.info(`✅ ${label} sent to ${number}`);
    }
}

async function sendExpenseReminder(client) {
    await sendToWhitelistedNumbers(client, MESSAGES.EXPENSE_REMINDER, 'Expense reminder');
}

async function sendDailySummary(client) {
    logger.info('⏰ Running daily summary cron job...');
    try {
        if (!process.env.WHITELISTED_NUMBERS) {
            logger.error('❌ WHITELISTED_NUMBERS not set');
            return;
        }

        const yesterdayExpenses = await getYesterdayExpenses();
        logger.debug('📊 Daily summary message:', yesterdayExpenses);

        await sendToWhitelistedNumbers(client, yesterdayExpenses, 'Daily summary');
    } catch (error) {
        logger.error('❌ Error in daily summary cron:', error);
    }
}

function initializeCron(client) {
    if (scheduledTask) {
        logger.warn('Cron job already initialized');
        return;
    }

    scheduledTask = cron.schedule(CRON_SCHEDULE, async () => {
        await sendDailySummary(client);
    }, { timezone: TIMEZONE });

    reminderTask = cron.schedule(REMINDER_CRON_SCHEDULE, async () => {
        logger.info('⏰ Running expense reminder cron job...');
        try {
            await sendExpenseReminder(client);
        } catch (error) {
            logger.error('❌ Error in expense reminder cron:', error);
        }
    }, { timezone: TIMEZONE });

    logger.info(`✅ Daily summary cron: Runs every day at 00:00 ${TIMEZONE} timezone (${CRON_SCHEDULE})`);
    logger.info(`✅ Expense reminder cron: Runs every day at 23:00 ${TIMEZONE} timezone (${REMINDER_CRON_SCHEDULE})`);
}

function stopCron() {
    if (scheduledTask) {
        scheduledTask.stop();
        scheduledTask.destroy();
        scheduledTask = null;
    }
    if (reminderTask) {
        reminderTask.stop();
        reminderTask.destroy();
        reminderTask = null;
    }
    logger.info('Cron jobs stopped');
}

module.exports = {
    initializeCron,
    stopCron,
    sendDailySummary,
    sendExpenseReminder,
    CRON_SCHEDULE,
    REMINDER_CRON_SCHEDULE,
    getYesterdayExpenses
};
