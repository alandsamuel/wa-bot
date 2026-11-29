const cron = require('node-cron');
const moment = require('moment-timezone');
const notionService = require('./NotionService');
const { MESSAGES, TIMEZONE } = require('./constants');
const { addThousandSeparator } = require('./helper');
const { groupByCategory } = require('./notionHelpers');

// Cron schedule configuration - runs every day at 00:00 (midnight) Asia/Jakarta timezone
const CRON_SCHEDULE = '0 0 * * *';
const REMINDER_CRON_SCHEDULE = '0 23 * * *';

let scheduledTask = null;
let reminderTask = null;

async function getYesterdayExpenses() {
    const yesterday = moment().tz(TIMEZONE).subtract(1, 'day');

    const startDate = yesterday.clone().startOf('day').toISOString();
    const endDate = yesterday.clone().endOf('day').toISOString();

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
        console.error(MESSAGES.ERROR_HANDLER, error);
        throw new Error(MESSAGES.FAILED_RETRIEVE_EXPENSES);
    }
}

async function sendExpenseReminder(client) {
    const message = MESSAGES.EXPENSE_REMINDER;
    const whitelistNumbers = process.env.WHITELISTED_NUMBERS.split(',');
    for (const number of whitelistNumbers) {
        const chatId = number.trim() + '@c.us';
        await client.sendMessage(chatId, message);
        console.log(`✅ Expense reminder sent to ${number}`);
    }
}

async function sendDailySummary(client) {
    console.log('⏰ Running daily summary cron job...');
    try {
        if (!process.env.WHITELISTED_NUMBERS) {
            console.error('❌ WHITELISTED_NUMBERS not set');
            return;
        }

        const yesterdayExpenses = await getYesterdayExpenses();
        console.log('📊 Daily summary message:', yesterdayExpenses);

        const whitelistNumbers = process.env.WHITELISTED_NUMBERS.split(',');
        for (const number of whitelistNumbers) {
            const chatId = number.trim() + '@c.us';
            await client.sendMessage(chatId, yesterdayExpenses);
            console.log(`✅ Daily summary sent to ${number}`);
        }
    } catch (error) {
        console.error('❌ Error in daily summary cron:', error);
    }
}

function initializeCron(client) {
    if (scheduledTask) {
        console.log('Cron job already initialized');
        return;
    }

    scheduledTask = cron.schedule(CRON_SCHEDULE, async () => {
        await sendDailySummary(client);
    }, { timezone: TIMEZONE });

    reminderTask = cron.schedule(REMINDER_CRON_SCHEDULE, async () => {
        console.log('⏰ Running expense reminder cron job...');
        try {
            await sendExpenseReminder(client);
        } catch (error) {
            console.error('❌ Error in expense reminder cron:', error);
        }
    }, { timezone: TIMEZONE });

    console.log(`✅ Daily summary cron: Runs every day at 00:00 ${TIMEZONE} timezone (${CRON_SCHEDULE})`);
    console.log(`✅ Expense reminder cron: Runs every day at 23:00 ${TIMEZONE} timezone (${REMINDER_CRON_SCHEDULE})`);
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
    console.log('Cron jobs stopped');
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
