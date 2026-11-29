// Timezone used for dates, cron jobs and receipt fallbacks
const TIMEZONE = 'Asia/Jakarta';

// Value that lets the user skip an optional flow question
const SKIP_KEYWORD = 'skip';

// Commands
const COMMANDS = {
    LIST: '!list',
    TODAY: '!today',
    CANCEL: 'cancel',
    NOTION_LINK: '!notionlink',
    PO: '!po',
    PO_LIST: '!po list',
    WISHLIST: '!wishlist',
    WISHLIST_LIST: '!wishlist list',
    SUMMARIZE: '!summarize',
    TEST_CRON: '!testcron',
    SEARCH: '!search',
    RECENT: '!recent',
    TOP: '!top',
    BUDGET: '!budget',
    HELP: '!help'
};

// Reactions
const REACTIONS = {
    WATCHING: '👀'
};

// Notion Database Properties
const NOTION_PROPERTIES = {
    NAME: 'Name',
    AMOUNT: 'Amount',
    CATEGORY: 'Category',
    DATE: 'Date'
};

// PO Tracker Database Properties
const PO_PROPERTIES = {
    NAME: 'Name',
    TOKO: 'Toko',
    LINKS: 'Links',
    RELEASE_DATE: 'Release Date',
    FULL_PRICE: 'Price',
    DP: 'DP',
    PELUNAS: 'Pelunas',
    STATUS_LUNAS: 'Status Lunas',
    ARRIVED: 'Arrived ?'
};

// Wishlist Database Properties
const WISHLIST_PROPERTIES = {
    NAME: 'Name',
    PRICE: 'Price',
    URL: 'URL',
    ATTACHMENT: 'Attachment',
    NOTE: 'Note',
    PRIORITY: 'Priority',
    CATEGORY: 'Category',
    LAST_EDITED: 'Last Edited'
};

// Date Locale
const DATE_LOCALE = 'en-US';

// Messages and Prompts
const MESSAGES = {
    // System messages
    BOT_READY: 'Client is Ready! Bot is running...',
    BOT_PHONE: 'Bot phone number:',
    BOT_PLATFORM: 'Bot platform:',
    LISTENING: '✅ Bot is now LISTENING for incoming messages...',
    AUTH_FAILURE: 'AUTHENTICATION FAILURE:',
    DISCONNECTED: 'Bot Disconnected:',
    MESSAGE_RECEIVED: '=== MESSAGE RECEIVED ===',
    IGNORED_NO_WHITELIST: 'Message ignored: WHITELISTED_NUMBERS is not set in the environment',
    IGNORED_NOT_WHITELISTED: 'Message ignored: sender "{from}" does not contain WHITELISTED_NUMBERS',
    IGNORED_FROM_ME: 'Message ignored: sent by the bot account itself',
    TEST_CRON_START: '🧪 Testing daily summary...',
    TEST_CRON_DONE: '✅ Daily summary test complete!',
    NOTION_LINK_HEADER: 'Here are your Notion links:',
    NOTION_LINK_ITEM: '{label}: {url}',
    NOTION_LINK_NONE: 'No Notion database is configured (set NOTION_DATABASE_ID, PO_DATABASE_ID or WISHLIST_DATABASE_ID).',

    // Expense handling
    HANDLING_LIST: 'Handling expense list command',
    HANDLING_CATEGORY: 'Handling category input for pending expense',
    EXPENSE_DETECTED: 'Expense detected:',
    CATEGORIES_FETCHED: 'Available categories:',
    INVALID_CATEGORY: 'Invalid category entered:',
    ADDING_EXPENSE: 'Adding expense with category:',
    NO_EXPENSE_DETECTED: 'No expense pattern detected, showing help',

    // User responses
    EXPENSE_CANCELLED: '❌ Expense addition cancelled.',
    INVALID_CATEGORY_RESPONSE: '❌ Invalid category!\n\nAvailable categories:\n{categories}\n\nPlease enter a valid category:\n\nor type \'cancel\' to abort.',
    EXPENSE_ADDED: '✅ Expense added: {amount} - {description}\n📁 Category: {category}',
    EXPENSE_DETECTED_PROMPT: '📝 Expense detected: {description}\n💰 Amount: {amount}\n\nAvailable categories:\n{categories}\n\nPlease enter the category: \n or type \'cancel\' to abort.',

    // Wishlist
    WISHLIST_WELCOME: '🛍️ Welcome to Wishlist!\n\nPlease provide the following details:\n\n1️⃣ Item Name: ',
    WISHLIST_ASKING_PRICE: '2️⃣ Price (e.g., 500000 or 500k): ',
    WISHLIST_ASKING_URL: '3️⃣ Product URL (or type "skip"): ',
    WISHLIST_ASKING_NOTE: '4️⃣ Note (or type "skip"): ',
    WISHLIST_ASKING_PRIORITY: '5️⃣ Priority (or type "skip"): ',
    WISHLIST_ASKING_CATEGORY: '6️⃣ Category (or type "skip"): ',
    WISHLIST_ADDED: '✅ Wishlist item added successfully!\n\n🛍️ Item: {name}\n💰 Price: Rp. {price}',
    WISHLIST_CANCELLED: '❌ Wishlist addition cancelled.',
    WISHLIST_DUPLICATE: '❌ An item with the name "{name}" already exists in your wishlist. Please use a different name.',
    WISHLIST_INVALID_PRICE: '❌ Please enter a valid number for Price (e.g., 500000 or 500k)',
    NO_WISHLIST_ITEMS_FOUND: 'No wishlist items found.',
    WISHLIST_ITEMS_HEADER: 'Here are your wishlist items:',
    WISHLIST_ITEM: '🛍️ {name}\n💰 Price: Rp. {price}\n{optionalFields}',
    FAILED_RETRIEVE_WISHLIST: 'Failed to retrieve wishlist items from Notion',
    FAILED_ADD_WISHLIST: 'Failed to add wishlist item to Notion',
    FAILED_CHECK_DUPLICATE_WISHLIST: 'Failed to check for duplicate wishlist names',

    // List expenses
    NO_EXPENSES_FOUND: 'No expenses found.',
    EXPENSES_HEADER: 'Here are your recent expenses:',
    EXPENSES_FOR_MONTH: '📊 Expenses for monthly pay cycle {monthYear}',
    EXPENSES_FOR_TODAY: '📊 Expenses for today ({date})',
    EXPENSE_ITEM: '- {name}: Rp. {amount} on {date}',
    TOTAL_EXPENSES: '\n💰 Total: Rp. {total}',
    EXPENSE_REMINDER: '📝 Reminder: Please input your expenses for today!',
    SEARCH_RESULTS: '🔍 Search results for "{term}":',
    NO_SEARCH_RESULTS: 'No expenses found matching "{term}".',

    // Receipt handling
    RECEIPT_ASKING_DESCRIPTION: '📝 What will we call this transaction are :\n(or type \'cancel\' to abort)',
    RECEIPT_PROCESSING: '⏳ Processing receipt...',
    RECEIPT_PROCESSED: '✅ Receipt processed successfully!',
    RECEIPT_ERROR: '❌ Error processing receipt:',
    RECEIPT_DOWNLOAD_FAILED: '❌ I could not download that image from WhatsApp. Please send it again.',
    RECEIPT_NOT_CONFIGURED: '❌ Receipt scanning is not set up correctly (Veryfi credentials were rejected or are missing). Please check the bot configuration.',
    RECEIPT_RATE_LIMITED: '❌ Receipt scanning is busy right now. Please try again in a minute.',
    RECEIPT_IMAGE_TOO_LARGE: '❌ That image is too large to scan. Please send a smaller or compressed photo.',
    RECEIPT_UNREADABLE: '❌ The scanner could not read that image. Please send a clearer photo of the receipt.',
    RECEIPT_UNAVAILABLE: '❌ The receipt scanner timed out or is unavailable. Please try again in a moment.',
    RECEIPT_NO_TOTAL: '❌ I could not read a total amount from that receipt. Please send a clearer photo, or enter the expense manually (e.g. "makan 20k").',
    RECEIPT_CURRENCY_WARNING: '⚠️ This receipt is in {currency}, not IDR. The amount will be saved as-is, so please check it.',
    RECEIPT_FAILED:'❌ Something went wrong while scanning the receipt. Please try again, or enter the expense manually.',
    RECEIPT_STORED: '✅ Receipt stored: {vendor} - Rp. {amount}\n📁 Category: {category}',

    // Errors
    ERROR_MESSAGE: 'Error: {error}',
    ERROR_HANDLER: 'Error in message handler:',
    FAILED_RETRIEVE_EXPENSES: 'Failed to retrieve expenses from Notion',
    FAILED_ADD_EXPENSE: 'Failed to add expense to Notion',
    FAILED_FETCH_CATEGORIES: 'Failed to fetch categories from Notion',

    // PO Tracker
    PO_WELCOME: '📦 Welcome to PO Tracker!\n\nPlease provide the following details:\n\n1️⃣ Item Name: ',
    PO_ASKING_TOKO: '2️⃣ Store/Toko: ',
    PO_ASKING_LINKS: '3️⃣ Product Links (or type "skip"): ',
    PO_ASKING_RELEASE_DATE: '4️⃣ Release Date (YYYY-MM-DD, Q1 2026 or type "skip"): ',
    PO_ASKING_FULL_PRICE: '5️⃣ Full Price (e.g., 500000 or 500k): ',
    PO_ASKING_DP: '6️⃣ Down Payment/DP (e.g., 100000 or 100k): ',
    PO_ADDED: '✅ Pre-order added successfully!\n\n📦 Item: {name}\n🏪 Toko: {toko}\n💰 Full Price: Rp. {fullPrice}',
    PO_CANCELLED: '❌ Pre-order addition cancelled.',
    PO_INVALID_FULL_PRICE: '❌ Please enter a valid number for Full Price (e.g., 500000 or 500k)',
    PO_INVALID_DP: '❌ Please enter a valid number for DP (e.g., 100000 or 100k)',
    NO_POS_FOUND: 'No pre-orders found.',
    POS_HEADER: 'Here are your ongoing pre-orders:',
    PO_ITEM: '📦 {name}\n🏪 {toko}\n💰 Full: Rp. {fullPrice} | DP: Rp. {dp} | Pelunas: Rp. {pelunas}\n📅 Release: {releaseDate}\n✈️ Arrived: {arrived}\n',
    FAILED_RETRIEVE_POS: 'Failed to retrieve pre-orders from Notion',
    FAILED_ADD_PO: 'Failed to add pre-order to Notion',

    // Recent expenses
    RECENT_HEADER: '📋 Your {count} most recent expenses:',
    NO_RECENT_EXPENSES: 'No recent expenses found.',

    // Top categories
    TOP_CATEGORIES_HEADER: '🏆 Top spending categories this month:',
    NO_CATEGORIES_FOUND: 'No expense data found for this month.',

    // Budget
    BUDGET_WELCOME: '💰 Welcome to Budget Manager!\n\nPlease enter your monthly budget (e.g., 5000000 or 5m):',
    BUDGET_SET: '✅ Monthly budget set to: Rp. {budget}\n\nYou will receive alerts when you reach 80% and 100% of your budget.',
    BUDGET_SHOW: '💰 Current Budget: Rp. {budget}\n💸 Spent: Rp. {spent}\n📊 Progress: {percent}%\n{alert}',
    BUDGET_ALERT_80: '⚠️ Warning: You\'ve used {percent}% of your monthly budget!',
    BUDGET_ALERT_100: '🚨 Alert: You\'ve exceeded your monthly budget!',
    BUDGET_NO_BUDGET: 'No budget set. Use !budget <amount> to set a monthly budget.',
    BUDGET_INVALID: '❌ Please enter a valid number for budget (e.g., 5000000 or 5m)',
    BUDGET_CANCELLED: '❌ Budget setup cancelled.'
};

// Date Format Options
// timeZone UTC: the value formatted is a date-only string (YYYY-MM-DD), which JS parses as UTC midnight.
const DATE_FORMAT_OPTIONS = {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC'
};

module.exports = {
    TIMEZONE,
    SKIP_KEYWORD,
    COMMANDS,
    REACTIONS,
    NOTION_PROPERTIES,
    PO_PROPERTIES,
    WISHLIST_PROPERTIES,
    DATE_LOCALE,
    MESSAGES,
    DATE_FORMAT_OPTIONS
};
