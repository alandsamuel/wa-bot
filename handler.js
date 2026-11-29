const notionService = require('./NotionService');
const { COMMANDS, MESSAGES, TIMEZONE } = require('./constants');
const logger = require('./logger');
const { parsePriceWithK, addThousandSeparator } = require('./helper');
const { getHelpMessage } = require('./config/featureConfig');

const moment = require('moment-timezone');

// Pending state per user (keyed by WhatsApp id). A flow is "in progress" while the user has an entry.
const pendingExpenses = new Map();
const pendingWishlistItems = new Map();
const pendingPOs = new Map();

// ---------- Shared helpers ----------

/** Replies with the string returned by `fetchMessage()`. Used by the simple read-only commands. */
async function replyWith(message, fetchMessage) {
    const response = await fetchMessage();
    await message.reply(response);
}

/** Parses a price answer ("500000", "500k"); returns `{ value }` or `{ error }` for use as a flow step parser. */
function priceParser(errorMessage) {
    return (text) => {
        const price = parsePriceWithK(text);
        return isNaN(price) ? { error: errorMessage } : { value: price };
    };
}

/**
 * Runs one step of a multi-question flow (PO, wishlist).
 *
 * The current step is inferred from `Object.keys(data).length`, so each step must
 * assign exactly one field, in order. A step is:
 *   { field, prompt, parse? }
 * where `prompt` is the question asked AFTER this step is answered (omit on the last step)
 * and `parse(text)` may return `{ value }` or `{ error }` (async allowed) to validate the answer.
 * On the last step `flow.complete(message, data)` runs and the pending entry is cleared.
 */
async function handleFlowInput(message, userId, text, flow) {
    const data = flow.pending.get(userId);

    if (text === COMMANDS.CANCEL) {
        logger.info(`${flow.name} addition cancelled by user`);
        await message.reply(flow.cancelMessage);
        flow.pending.delete(userId);
        return;
    }

    const stepIndex = Object.keys(data).length;
    const step = flow.steps[stepIndex];
    const isLastStep = stepIndex === flow.steps.length - 1;
    logger.debug(`${flow.name} flow: step ${stepIndex + 1}/${flow.steps.length} (field "${step.field}"), answered so far:`, Object.keys(data));

    try {
        let value = text;
        if (step.parse) {
            const result = await step.parse(text);
            if (result.error) {
                logger.debug(`${flow.name} flow: answer for "${step.field}" rejected by validation; asking again`);
                await message.reply(result.error);
                return;
            }
            value = result.value;
        }

        if (isLastStep) {
            logger.debug(`${flow.name} flow: last step answered, saving`);
            // Only record the answer once saving succeeded, so a failure can be retried on the same step.
            await flow.complete(message, { ...data, [step.field]: value });
            flow.pending.delete(userId);
            return;
        }

        data[step.field] = value;
        flow.pending.set(userId, data);
        await message.reply(step.prompt);
    } catch (error) {
        logger.error(`Error in ${flow.name} input handling:`, error);
        await message.reply(MESSAGES.ERROR_MESSAGE.replace('{error}', error.message));
    }
}

// ---------- Expense commands ----------

async function handleListCommand(message) {
    logger.debug(MESSAGES.HANDLING_LIST);
    await replyWith(message, () => notionService.getMonthlyExpenses());
}

async function handleTodayCommand(message) {
    logger.debug('Handling today command');
    const response = await notionService.getTodayExpenses();

    // If NotionService returns a pre-formatted string, send it directly
    if (typeof response === 'string') {
        await message.reply(response);
        return;
    }

    // Format structured response into a readable message
    let msg = MESSAGES.EXPENSES_HEADER + '\n';
    const dateLabel = new Date().toLocaleDateString();
    msg += MESSAGES.EXPENSES_FOR_TODAY.replace('{date}', dateLabel) + '\n\n';

    if (response.count === 0) {
        msg = MESSAGES.NO_EXPENSES_FOUND;
    } else {
        response.expenses.forEach((e) => {
            msg += MESSAGES.EXPENSE_ITEM.replace('{name}', e.description).replace('{amount}', addThousandSeparator(e.amount)).replace('{date}', e.date || '-') + '\n';
        });
        msg += MESSAGES.TOTAL_EXPENSES.replace('{total}', addThousandSeparator(response.total));
    }

    await message.reply(msg);
}

async function handleNotionLinkCommand(message) {
    logger.debug('Handling notion link command');
    await replyWith(message, () => notionService.getDatabaseLinks());
}

async function handleCategoryInput(message, userId, text) {
    const expenseData = pendingExpenses.get(userId);
    const category = `${text.substring(0, 1).toUpperCase()}${text.substring(1, text.length).trim()}`;

    if (text === COMMANDS.CANCEL) {
        logger.info('Expense addition cancelled by user');
        await message.reply(MESSAGES.EXPENSE_CANCELLED);
        pendingExpenses.delete(userId);
        return;
    }

    logger.debug(`Category input ${JSON.stringify(text)} normalized to ${JSON.stringify(category)}; known categories:`, expenseData.categories);
    if (!expenseData.categories.includes(category)) {
        logger.info(MESSAGES.INVALID_CATEGORY + category);
        await message.reply(MESSAGES.INVALID_CATEGORY_RESPONSE.replace('{categories}', expenseData.categories.join('\n')));
        return;
    }

    logger.info(MESSAGES.ADDING_EXPENSE + category);

    // Receipts keep their extracted amount/date; manual expenses are dated "now" (Jakarta)
    const { isReceipt } = expenseData;
    await notionService.addExpense({
        amount: isReceipt ? expenseData.amount : Number(expenseData.amount),
        category,
        description: expenseData.description,
        date: isReceipt ? expenseData.date : moment().tz(TIMEZONE).toISOString()
    });
    if (isReceipt) {
        logger.info('Receipt stored successfully in Notion');
    }

    const confirmMessage = isReceipt
        ? MESSAGES.RECEIPT_STORED.replace('{vendor}', expenseData.description).replace('{amount}', expenseData.amount).replace('{category}', category)
        : MESSAGES.EXPENSE_ADDED.replace('{amount}', expenseData.amount).replace('{description}', expenseData.description).replace('{category}', category);

    await message.reply(confirmMessage);
    pendingExpenses.delete(userId);
}

async function handleExpenseInput(message, userId, text) {
    const expense = parseExpense(text);
    logger.debug(`parseExpense(${JSON.stringify(text)}) ->`, expense);
    if (expense) {
        logger.info(MESSAGES.EXPENSE_DETECTED, expense);
        const categories = await notionService.getCategories();
        logger.debug(MESSAGES.CATEGORIES_FETCHED, categories);
        pendingExpenses.set(userId, { ...expense, categories });
        await message.reply(MESSAGES.EXPENSE_DETECTED_PROMPT.replace('{description}', expense.description).replace('{amount}', expense.amount).replace('{categories}', categories.join('\n')));
    } else {
        logger.info(MESSAGES.NO_EXPENSE_DETECTED);
        await message.reply(getHelpMessage());
    }
}

/** Starts the receipt flow: shows the OCR result, then asks the user to name the transaction. */
async function startReceiptFlow(message, userId, receiptResult) {
    // Show receipt details and ask to confirm description
    await message.reply(receiptResult.formattedMessage);

    // Get categories for the receipt flow
    const categories = await notionService.getCategories();

    // Store receipt data for pending confirmation
    pendingExpenses.set(userId, {
        ...receiptResult.receiptForNotion,
        categories,
        isReceipt: true,
        phase: 'confirmDescription'
    });

    // Ask user to confirm or modify the description
    await message.reply(MESSAGES.RECEIPT_ASKING_DESCRIPTION);
}

async function handleReceiptConfirmation(message, userId, text) {
    const receiptData = pendingExpenses.get(userId);

    if (text === COMMANDS.CANCEL) {
        logger.info('Receipt storage cancelled by user');
        await message.reply(MESSAGES.EXPENSE_CANCELLED);
        pendingExpenses.delete(userId);
        return;
    }

    // Text is the confirmation for description
    const confirmedDescription = text.trim();
    logger.debug('Receipt description confirmed:', confirmedDescription);

    // Update description if user provided a different one
    receiptData.description = confirmedDescription;

    // Move to category selection phase
    const categoryPrompt = MESSAGES.EXPENSE_DETECTED_PROMPT
        .replace('{description}', receiptData.description)
        .replace('{amount}', receiptData.amount)
        .replace('{categories}', receiptData.categories.join('\n'));

    // Change the phase to category selection
    receiptData.phase = 'selectCategory';

    await message.reply(categoryPrompt);
}

function parseExpense(text) {
    const match = text.match(/(.+?)\s+(\d+(?:,\d+|\.\d+)?[k|K]?)$/i);
    if (match) {
        const amount = parsePriceWithK(match[2]);
        const description = match[1].trim();
        return { description, amount };
    }
    return null;
}

async function handleSummarizeCommand(message) {
    logger.debug('Handling summarize command');
    const response = await notionService.getMonthlySummary();

    if (typeof response === 'string') {
        await message.reply(response);
        return;
    }

    let msg = `📊 Summary for ${response.period}\n\n`;
    msg += `Total: Rp. ${addThousandSeparator(response.total)}\n`;
    msg += `Count: ${response.count}\n\n`;
    msg += 'By category:\n';
    for (const [cat, amt] of Object.entries(response.byCategory)) {
        msg += `- ${cat}: Rp. ${addThousandSeparator(amt)}\n`;
    }

    await message.reply(msg);
}

async function handleSearchCommand(message, searchTerm) {
    logger.debug('Handling search command for:', searchTerm);
    await replyWith(message, () => notionService.searchExpenses(searchTerm));
}

async function handleRecentCommand(message) {
    logger.debug('Handling recent command');
    await replyWith(message, () => notionService.getRecentExpenses(10));
}

async function handleTopCommand(message) {
    logger.debug('Handling top categories command');
    await replyWith(message, () => notionService.getTopCategories());
}

async function handleBudgetCommand(message, text) {
    logger.debug('Handling budget command:', text);

    if (text && text.trim()) {
        const amount = parsePriceWithK(text.trim());
        if (isNaN(amount)) {
            await message.reply(MESSAGES.BUDGET_INVALID);
            return;
        }
        await replyWith(message, () => notionService.setBudget(amount));
    } else {
        await replyWith(message, () => notionService.getBudgetStatus());
    }
}

// ---------- Pre-order (PO) flow ----------

const PO_FLOW = {
    name: 'PO',
    pending: pendingPOs,
    cancelMessage: MESSAGES.PO_CANCELLED,
    steps: [
        { field: 'name', prompt: MESSAGES.PO_ASKING_TOKO },
        { field: 'toko', prompt: MESSAGES.PO_ASKING_LINKS },
        { field: 'links', prompt: MESSAGES.PO_ASKING_RELEASE_DATE },
        { field: 'releaseDate', prompt: MESSAGES.PO_ASKING_FULL_PRICE },
        { field: 'fullPrice', prompt: MESSAGES.PO_ASKING_DP, parse: priceParser(MESSAGES.PO_INVALID_FULL_PRICE) },
        { field: 'dp', parse: priceParser(MESSAGES.PO_INVALID_DP) }
    ],
    async complete(message, poData) {
        logger.info('Adding PO:', poData);
        await notionService.addPO(poData);
        await message.reply(MESSAGES.PO_ADDED
            .replace('{name}', poData.name)
            .replace('{toko}', poData.toko)
            .replace('{fullPrice}', poData.fullPrice));
    }
};

async function handlePOCommand(message, userId) {
    logger.debug('Handling PO command');
    pendingPOs.set(userId, {});
    await message.reply(MESSAGES.PO_WELCOME);
}

async function handlePOInput(message, userId, text) {
    await handleFlowInput(message, userId, text, PO_FLOW);
}

async function handleListPOCommand(message) {
    logger.debug('Handling list POs command');
    await replyWith(message, () => notionService.getPOs());
}

// ---------- Wishlist flow ----------

const WISHLIST_FLOW = {
    name: 'Wishlist',
    pending: pendingWishlistItems,
    cancelMessage: MESSAGES.WISHLIST_CANCELLED,
    steps: [
        {
            field: 'name',
            prompt: MESSAGES.WISHLIST_ASKING_PRICE,
            // Names must be unique in the wishlist
            async parse(text) {
                const isDuplicate = await notionService.checkDuplicateWishlistName(text);
                return isDuplicate
                    ? { error: MESSAGES.WISHLIST_DUPLICATE.replace('{name}', text) }
                    : { value: text };
            }
        },
        { field: 'price', prompt: MESSAGES.WISHLIST_ASKING_URL, parse: priceParser(MESSAGES.WISHLIST_INVALID_PRICE) },
        { field: 'url', prompt: MESSAGES.WISHLIST_ASKING_NOTE },
        { field: 'note', prompt: MESSAGES.WISHLIST_ASKING_PRIORITY },
        { field: 'priority', prompt: MESSAGES.WISHLIST_ASKING_CATEGORY },
        { field: 'category' }
    ],
    async complete(message, wishlistData) {
        logger.info('Adding wishlist item:', wishlistData);
        await notionService.addWishlistItem(wishlistData);
        await message.reply(MESSAGES.WISHLIST_ADDED
            .replace('{name}', wishlistData.name)
            .replace('{price}', wishlistData.price));
    }
};

async function handleWishlistCommand(message, userId) {
    logger.debug('Handling wishlist command');
    pendingWishlistItems.set(userId, {});
    await message.reply(MESSAGES.WISHLIST_WELCOME);
}

async function handleWishlistInput(message, userId, text) {
    await handleFlowInput(message, userId, text, WISHLIST_FLOW);
}

async function handleListWishlistCommand(message) {
    logger.debug('Handling wishlist list command');
    await replyWith(message, () => notionService.getWishlistItems());
}

module.exports = {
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
};
