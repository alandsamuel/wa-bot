const { Client } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');
const config = require('./config');
const { COMMANDS, REACTIONS, MESSAGES } = require('./constants');
const { isEnabled, getHelpMessage } = require('./config/featureConfig');
const {
    pendingExpenses,
    pendingWishlistItems,
    pendingPOs,
    handleListCommand,
    handleTodayCommand,
    handleNotionLinkCommand,
    handleCategoryInput,
    handleExpenseInput,
    startReceiptFlow,
    handleSummarizeCommand,
    handleReceiptConfirmation,
    handlePOCommand,
    handlePOInput,
    handleListPOCommand,
    handleWishlistCommand,
    handleWishlistInput,
    handleListWishlistCommand,
    handleSearchCommand,
    handleRecentCommand,
    handleTopCommand,
    handleBudgetCommand
} = require('./handler');
const { initializeCron, stopCron, sendDailySummary } = require('./cron');
const { handleReceiptMessage, isImageMessage, ReceiptError } = require('./receipt');

const client = new Client(config.clientOptions);

client.on('ready', () => {
    console.log(MESSAGES.BOT_READY);
    console.log(MESSAGES.BOT_PHONE, client.info.wid.user);
    console.log(MESSAGES.BOT_PLATFORM, client.info.platform);
    console.log(MESSAGES.LISTENING);

    // Initialize cron job for daily summary
    initializeCron(client);
});

client.on('auth_failure', (message) => {
    console.log(MESSAGES.AUTH_FAILURE + ' ' + message);
});

client.on('disconnected', (reason) => {
    console.log(MESSAGES.DISCONNECTED, reason);
    stopCron();
});

client.on('qr', qr => {
    qrcode.generate(qr, { small: true });
});

/**
 * Pending flows win over commands. Returns true when the message was consumed by one.
 */
async function handlePendingFlows(message, userId, text) {
    // Pending expense: receipt description step, or category input
    if (pendingExpenses.has(userId)) {
        const expenseData = pendingExpenses.get(userId);

        if (expenseData.isReceipt && expenseData.phase === 'confirmDescription') {
            console.log('Handling receipt description confirmation');
            await handleReceiptConfirmation(message, userId, text);
            return true;
        }

        // Category input (for both receipts and manual expenses)
        console.log(MESSAGES.HANDLING_CATEGORY);
        await handleCategoryInput(message, userId, text);
        return true;
    }

    if (pendingPOs.has(userId)) {
        console.log('Handling PO input for pending PO');
        await handlePOInput(message, userId, text);
        return true;
    }

    if (pendingWishlistItems.has(userId)) {
        console.log('Handling wishlist input for pending wishlist item');
        await handleWishlistInput(message, userId, text);
        return true;
    }

    return false;
}

/**
 * Messages that are not a known command: `!search <term>`, receipt image, or free-text expense.
 * Returns false when the matching feature is disabled (see routeMessage).
 */
async function handleNonCommandMessage(message, userId, text) {
    if (text.toLowerCase().startsWith(COMMANDS.SEARCH + ' ')) {
        if (!isEnabled('search')) return false;
        const searchTerm = text.substring(COMMANDS.SEARCH.length).trim();
        if (searchTerm) {
            await handleSearchCommand(message, searchTerm);
            return;
        }
    }

    // Images go to Veryfi, which is billed per document: check the toggle BEFORE processing,
    // so a disabled receipt feature never spends OCR credits.
    if (isImageMessage(message) && !isEnabled('receipt')) return false;

    // Try to process as receipt if image is sent
    let receiptResult;
    try {
        receiptResult = await handleReceiptMessage(message);
    } catch (error) {
        if (!(error instanceof ReceiptError)) throw error;
        // Receipt failures carry a user-facing message; tell the user instead of
        // silently falling through to the expense parser (which would reply with the help text).
        console.error(MESSAGES.RECEIPT_ERROR, error.cause?.message || error.message);
        await message.reply(error.message);
        return false;
    }

    if (receiptResult) {
        await startReceiptFlow(message, userId, receiptResult);
    } else {
        // Try to parse as expense if not an image
        await handleExpenseInput(message, userId, text);
    }
}

/**
 * Routes an exact command (matched on lower-cased text), each guarded by its feature toggle.
 * Returns false when the command is disabled, otherwise undefined.
 */
async function routeMessage(message, userId, text) {
    const lowerText = text.toLowerCase();

    switch (lowerText) {
        case COMMANDS.LIST:
            if (!isEnabled('list')) return false;
            await handleListCommand(message);
            break;
        case COMMANDS.TODAY:
            if (!isEnabled('today')) return false;
            await handleTodayCommand(message);
            break;
        case COMMANDS.NOTION_LINK:
            if (!isEnabled('notionLink')) return false;
            await handleNotionLinkCommand(message);
            break;
        case COMMANDS.PO_LIST:
            if (!isEnabled('poList')) return false;
            await handleListPOCommand(message);
            break;
        case COMMANDS.PO:
            if (!isEnabled('po')) return false;
            await handlePOCommand(message, userId);
            break;
        case COMMANDS.WISHLIST_LIST:
            if (!isEnabled('wishlistList')) return false;
            await handleListWishlistCommand(message);
            break;
        case COMMANDS.WISHLIST:
            if (!isEnabled('wishlist')) return false;
            await handleWishlistCommand(message, userId);
            break;
        case COMMANDS.SUMMARIZE:
            if (!isEnabled('summarize')) return false;
            await handleSummarizeCommand(message);
            break;
        case COMMANDS.RECENT:
            if (!isEnabled('recent')) return false;
            await handleRecentCommand(message);
            break;
        case COMMANDS.TOP:
            if (!isEnabled('top')) return false;
            await handleTopCommand(message);
            break;
        case COMMANDS.BUDGET:
            if (!isEnabled('budget')) return false;
            if (lowerText.startsWith(COMMANDS.BUDGET + ' ')) {
                await handleBudgetCommand(message, text.substring(COMMANDS.BUDGET.length).trim());
            } else {
                await handleBudgetCommand(message, '');
            }
            break;
        case COMMANDS.HELP:
            await message.reply(getHelpMessage());
            break;
        case COMMANDS.TEST_CRON:
            await message.reply(MESSAGES.TEST_CRON_START);
            await sendDailySummary(client);
            await message.reply(MESSAGES.TEST_CRON_DONE);
            break;
        default:
            return handleNonCommandMessage(message, userId, text);
    }
}

client.on('message', async (message) => {
    console.log(MESSAGES.MESSAGE_RECEIVED);

    if (!process.env.WHITELISTED_NUMBERS) {
        console.log(MESSAGES.IGNORED_NO_WHITELIST);
        return;
    }
    if (!message.from.includes(process.env.WHITELISTED_NUMBERS)) {
        // The sender id is shown so a mismatch (e.g. an @lid id instead of <number>@c.us) is visible
        console.log(MESSAGES.IGNORED_NOT_WHITELISTED.replace('{from}', () => message.from));
        return;
    }

    message.react(REACTIONS.WATCHING);

    if (message.fromMe) {
        console.log(MESSAGES.IGNORED_FROM_ME);
        return;
    }

    const text = message.body;
    const userId = message.from;

    try {
        if (await handlePendingFlows(message, userId, text)) return;

        console.log('Processing command or expense input...');
        await message.react('⏳');

        // A disabled command is silently ignored (no reply, no ✅ reaction)
        if ((await routeMessage(message, userId, text)) === false) return;

        console.log('Finished command or expense input...');
        await message.react('✅');
    } catch (error) {
        console.error(MESSAGES.ERROR_HANDLER, error);
        await message.reply(MESSAGES.ERROR_MESSAGE.replace('{error}', error.message));
    }
});

// Only start the client when run directly, so tests can require this module
module.exports = { client };

if (require.main === module) {
    client.initialize();
}
