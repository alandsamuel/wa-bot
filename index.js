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
const logger = require('./logger');

const client = new Client(config.clientOptions);

client.on('ready', () => {
    logger.info(MESSAGES.BOT_READY);
    logger.info(MESSAGES.BOT_PHONE, client.info.wid.user);
    logger.info(MESSAGES.BOT_PLATFORM, client.info.platform);
    logger.info(MESSAGES.LISTENING);

    // Initialize cron job for daily summary
    initializeCron(client);
});

client.on('auth_failure', (message) => {
    logger.info(MESSAGES.AUTH_FAILURE + ' ' + message);
});

client.on('disconnected', (reason) => {
    logger.info(MESSAGES.DISCONNECTED, reason);
    stopCron();
});

// Connection lifecycle events: only logged in debug mode, to diagnose "bot is up but never replies"
client.on('loading_screen', (percent, state) => logger.debug(`WhatsApp loading: ${percent}% ${state}`));
client.on('authenticated', () => logger.debug('WhatsApp authenticated (session accepted)'));
client.on('change_state', (state) => logger.debug(`WhatsApp connection state: ${state}`));

client.on('qr', qr => {
    qrcode.generate(qr, { small: true });
});

/** True when the feature toggle is off; says so at debug level, since a disabled command is otherwise silent. */
function isDisabled(featureKey) {
    if (isEnabled(featureKey)) return false;
    logger.debug(`Feature "${featureKey}" is disabled in config/feature.json (or unknown to featureConfig): ignoring the message`);
    return true;
}

/** One-line description of an incoming message for debug output (never includes media data). */
function describeMessage(message) {
    return {
        id: message.id?._serialized,
        from: message.from,
        type: message.type,
        hasMedia: Boolean(message.hasMedia),
        fromMe: Boolean(message.fromMe),
        bodyLength: (message.body || '').length
    };
}

/**
 * Pending flows win over commands. Returns true when the message was consumed by one.
 */
async function handlePendingFlows(message, userId, text) {
    // Pending expense: receipt description step, or category input
    if (pendingExpenses.has(userId)) {
        const expenseData = pendingExpenses.get(userId);
        logger.debug('Pending expense found:', {
            isReceipt: Boolean(expenseData.isReceipt),
            phase: expenseData.phase,
            fields: Object.keys(expenseData)
        });

        if (expenseData.isReceipt && expenseData.phase === 'confirmDescription') {
            logger.debug('Handling receipt description confirmation');
            await handleReceiptConfirmation(message, userId, text);
            return true;
        }

        // Category input (for both receipts and manual expenses)
        logger.debug(MESSAGES.HANDLING_CATEGORY);
        await handleCategoryInput(message, userId, text);
        return true;
    }

    if (pendingPOs.has(userId)) {
        logger.debug('Pending PO found; answered fields:', Object.keys(pendingPOs.get(userId)));
        logger.debug('Handling PO input for pending PO');
        await handlePOInput(message, userId, text);
        return true;
    }

    if (pendingWishlistItems.has(userId)) {
        logger.debug('Pending wishlist item found; answered fields:', Object.keys(pendingWishlistItems.get(userId)));
        logger.debug('Handling wishlist input for pending wishlist item');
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
        if (isDisabled('search')) return false;
        const searchTerm = text.substring(COMMANDS.SEARCH.length).trim();
        if (searchTerm) {
            await handleSearchCommand(message, searchTerm);
            return;
        }
    }

    // Images go to Veryfi, which is billed per document: check the toggle BEFORE processing,
    // so a disabled receipt feature never spends OCR credits.
    if (isImageMessage(message) && isDisabled('receipt')) return false;

    // Try to process as receipt if image is sent
    let receiptResult;
    try {
        receiptResult = await handleReceiptMessage(message);
    } catch (error) {
        if (!(error instanceof ReceiptError)) throw error;
        // Receipt failures carry a user-facing message; tell the user instead of
        // silently falling through to the expense parser (which would reply with the help text).
        logger.error(MESSAGES.RECEIPT_ERROR, error.cause?.message || error.message);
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
    logger.debug(`Routing "${lowerText.length > 60 ? lowerText.slice(0, 60) + '…' : lowerText}"`);

    switch (lowerText) {
        case COMMANDS.LIST:
            if (isDisabled('list')) return false;
            await handleListCommand(message);
            break;
        case COMMANDS.TODAY:
            if (isDisabled('today')) return false;
            await handleTodayCommand(message);
            break;
        case COMMANDS.NOTION_LINK:
            if (isDisabled('notionLink')) return false;
            await handleNotionLinkCommand(message);
            break;
        case COMMANDS.PO_LIST:
            if (isDisabled('poList')) return false;
            await handleListPOCommand(message);
            break;
        case COMMANDS.PO:
            if (isDisabled('po')) return false;
            await handlePOCommand(message, userId);
            break;
        case COMMANDS.WISHLIST_LIST:
            if (isDisabled('wishlistList')) return false;
            await handleListWishlistCommand(message);
            break;
        case COMMANDS.WISHLIST:
            if (isDisabled('wishlist')) return false;
            await handleWishlistCommand(message, userId);
            break;
        case COMMANDS.SUMMARIZE:
            if (isDisabled('summarize')) return false;
            await handleSummarizeCommand(message);
            break;
        case COMMANDS.RECENT:
            if (isDisabled('recent')) return false;
            await handleRecentCommand(message);
            break;
        case COMMANDS.TOP:
            if (isDisabled('top')) return false;
            await handleTopCommand(message);
            break;
        case COMMANDS.BUDGET:
            if (isDisabled('budget')) return false;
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
            logger.debug('Not an exact command: checking !search, receipt image, then expense pattern');
            return handleNonCommandMessage(message, userId, text);
    }
}

client.on('message', async (message) => {
    const startedAt = Date.now();
    logger.info(MESSAGES.MESSAGE_RECEIVED);
    logger.debug('Incoming message:', describeMessage(message));

    if (!process.env.WHITELISTED_NUMBERS) {
        logger.info(MESSAGES.IGNORED_NO_WHITELIST);
        return;
    }
    if (!message.from.includes(process.env.WHITELISTED_NUMBERS)) {
        // The sender id is shown so a mismatch (e.g. an @lid id instead of <number>@c.us) is visible
        logger.info(MESSAGES.IGNORED_NOT_WHITELISTED.replace('{from}', () => message.from));
        return;
    }

    message.react(REACTIONS.WATCHING);

    if (message.fromMe) {
        logger.info(MESSAGES.IGNORED_FROM_ME);
        return;
    }

    const text = message.body;
    const userId = message.from;
    logger.debug(`Message passed the whitelist; body: ${JSON.stringify(text)}`);

    try {
        if (await handlePendingFlows(message, userId, text)) {
            logger.debug(`Handled by a pending flow in ${Date.now() - startedAt}ms`);
            return;
        }

        logger.debug('Processing command or expense input...');
        await message.react('⏳');

        // A disabled command is silently ignored (no reply, no ✅ reaction)
        if ((await routeMessage(message, userId, text)) === false) {
            logger.debug(`Message ignored (feature disabled or receipt failure) after ${Date.now() - startedAt}ms`);
            return;
        }

        logger.debug('Finished command or expense input...');
        logger.debug(`Finished in ${Date.now() - startedAt}ms`);
        await message.react('✅');
    } catch (error) {
        logger.error(MESSAGES.ERROR_HANDLER, error);
        logger.debug(`Failed after ${Date.now() - startedAt}ms`);
        await message.reply(MESSAGES.ERROR_MESSAGE.replace('{error}', error.message));
    }
});

// Only start the client when run directly, so tests can require this module
module.exports = { client };

if (require.main === module) {
    client.initialize();
}
