# WhatsApp Expense Bot 📊

A WhatsApp bot that helps you track and manage your expenses directly through WhatsApp messages, with integration to Notion database.

## Features

- ✅ **Expense Tracking**: Send expenses in natural format (e.g., "makan nasi padang 20000")
- 📋 **List Monthly Expenses**: View monthly expenses summary with `!list` command
- 📅 **Today's Expenses**: Check today's expenses with `!today` command
- 📊 **Monthly Summary**: Breakdown expenses by category with `!summarize` command
- 🔍 **Search Expenses**: Search expenses by description with `!search <term>` command
- ⏰ **Daily Summary**: Automatic daily summary of yesterday's expenses sent at midnight
- ⏰ **Expense Reminder**: Daily reminder at 11 PM to input your expenses
- 🧾 **Receipt Processing**: Send receipt images for automatic data extraction and Notion storage
- 🔗 **Share Notion Link**: Get your Notion database link with `!notionlink` command
- 📦 **Pre-Order Tracking**: Track purchase orders with `!po` and `!po list` commands
- 🛍️ **Wishlist Management**: Manage wishlist items with `!wishlist` and `!wishlist list` commands
- 🏷️ **Category Management**: Automatically categorize expenses from predefined categories
- 💾 **Notion Integration**: All data stored in your Notion database
- 🔀 **Feature Toggles**: Enable/disable commands via config file
- 🧪 **Comprehensive Testing**: End-to-end and unit tests for all commands
- 🔐 **Whitelisted Access**: Only whitelisted phone numbers can use the bot

## Prerequisites

- Node.js 20+
- pnpm 10.26.2+
- WhatsApp account
- [Notion Integration Token](https://www.notion.so/my-integrations)
- Notion Database for storing expenses

## Installation

1. **Clone the repository**

   ```bash
   git clone <repository-url>
   cd wa-bot
   ```

2. **Install dependencies**

   ```bash
   pnpm install
   ```

3. **Setup environment variables**

   ```bash
   cp .env.example .env
   ```

4. **Configure your `.env` file**
   ```env
   WHITELISTED_NUMBERS=6281234567890
   NOTION_TOKEN=your_notion_api_key
   NOTION_DATABASE_ID=your_database_id
   PO_DATABASE_ID=your_po_database_id
   WISHLIST_DATABASE_ID=your_wishlist_database_id
   NOTION_LINK=https://www.notion.so/your-database
   VERYFI_CLIENT_ID=your_veryfi_client_id
   VERYFI_AUTHORIZATION=your_veryfi_username:your_veryfi_api_key
   LOG_LEVEL=info
   ```

## Debugging

The bot logs through `logger.js` with the levels `error`, `warn`, `info` (default) and `debug`. To see what it is doing with each message, run:

```bash
pnpm start:debug        # same as: node . --debug
# or set LOG_LEVEL=debug in .env
```

Debug mode adds, with a `HH:mm:ss.SSS LEVEL` prefix on every line:

- the incoming message summary (id, sender, type, body), and why a message was ignored (not whitelisted, from the bot itself, feature disabled)
- routing decisions, pending-flow state and step-by-step PO/wishlist/category handling
- every Notion request (data source id, filter, sorts) with row counts and timings
- Veryfi request/response digests (file size, idempotency key, status, vendor, total, line-item count) and retries
- WhatsApp connection events (`loading_screen`, `authenticated`, `change_state`)

API tokens, Veryfi credentials, image data and OCR text are never logged. Debug output includes the text of your messages, so don't share it publicly unredacted.

## Getting Your Notion Credentials

### Notion Token

1. Go to [Notion Integrations](https://www.notion.so/my-integrations)
2. Click "Create new integration"
3. Name your integration and select "Read" and "Update" capabilities
4. Copy the "Internal Integration Token"

### Database ID

1. Open your Notion expense database
2. The URL looks like: `https://www.notion.so/workspace/[DATABASE_ID]?v=...`
3. Copy the `DATABASE_ID` part

### Database Structure

Your Notion database must have these properties:

- **Name** (Title): Description of the expense
- **Amount** (Number): Expense amount
- **Category** (Select): Category of the expense
- **Date** (Date): Date of the expense

### Veryfi Credentials

1. Go to [Veryfi Dashboard](https://app.veryfi.com/api/settings/keys/)
2. Copy your **Client ID**
3. Copy your **API Key** in format: `username:api_key`

## Usage

### Start the Bot

```bash
pnpm start
```

The bot will display a QR code on first run. Scan it with WhatsApp to authenticate.

### Testing

#### Run All Tests

```bash
npm test
```

Runs the complete test suite including unit tests and end-to-end tests.

#### Run End-to-End Tests Only

```bash
npm run test:e2e
```

Runs end-to-end tests that verify all commands work correctly in isolation. Covers:

- List, today, and summarize expense commands
- Expense tracking flows (add and cancel)
- PO (pre-order) add/list flows
- Wishlist add/list flows
- Notion link command
- Cancel operations for all interactive flows

#### Notes on the test suite

All tests live in `test/` and run offline: Notion, Veryfi (`axios`), `fs` and the WhatsApp client are mocked, so no credentials, `.env` or sample image are needed. Run a single file with `npx jest test/unit/receipt-request.test.js`. `test/fixtures/test.heic` is an unused sample image.

### Commands

| Command                   | Description                 | Example                                             |
| ------------------------- | --------------------------- | --------------------------------------------------- |
| `makan nasi padang 20000` | Add expense                 | Stores expense with amount and asks for category    |
| `!list`                   | List monthly expenses       | Shows all expenses for current month with total     |
| `!today`                  | Show today's expenses       | Displays all expenses for today with daily total    |
| `!summarize`              | Monthly summary by category | Shows expenses breakdown by category                |
| `!search <term>`          | Search expenses by description | Searches expenses matching the term              |
| `!recent`                 | Show recent expenses        | Last 10 expenses this month                         |
| `!top`                    | Top spending categories     | Category ranking with percentages this month        |
| `!budget`                 | Show budget status          | Spent vs. monthly budget, alerts at 80% / 100%      |
| `!budget <amount>`        | Set monthly budget          | e.g. `!budget 5000000` or `!budget 5000k`           |
| `!help`                   | Show help                   | Lists enabled commands                              |
| `!notionlink`             | Get Notion link             | Shares your Notion database link                    |
| `!po`                     | Add pre-order (PO)          | Start interactive flow to track pre-orders          |
| `!po list`                | List all pre-orders         | Shows all pre-orders with details                   |
| `!wishlist`               | Add wishlist item           | Start interactive flow to add items to wishlist     |
| `!wishlist list`          | List all wishlist items     | Shows all wishlist items with prices                |
| `cancel`                  | Cancel pending input        | Cancels any pending operation (expense/PO/wishlist) |
| Send receipt image        | Process receipt             | Extracts data and stores in Notion                  |

### Expense Format

Send expenses in this format:

```
<description> <amount>
```

Examples:

- `makan nasi padang 20000`
- `bensin motor 50000`
- `belanja groceries 150k` (supports 'k' suffix for thousands)

The bot will ask you to select a category from your existing categories in Notion.

### Receipt Processing

Simply send a receipt image to the bot and it will:

1. Extract data using Veryfi (vendor, total amount, items, date)
2. Send you a formatted summary with extracted details
3. Ask you to confirm or modify the vendor description
4. Ask you to select a category from available categories
5. Store the receipt in your Notion database with the confirmed details

Supported image formats: JPEG, PNG, WebP, GIF, BMP

If a scan fails, the bot replies with the reason (credentials rejected, scanner busy or timed out, image too large or unreadable, no total found) instead of the generic help text. Receipts in a currency other than IDR are flagged with a warning; the amount is stored as-is.

**Flow is identical to manual expenses** - you have full control over the description and category before storing.

## Docker Support

### Build Docker Image

```bash
docker build -t wa-bot .
```

### Run with Docker

```bash
docker run --env-file .env -v wa-auth:/app/.wwebjs_auth wa-bot
```

The `-v wa-auth:/app/.wwebjs_auth` flag persists WhatsApp session data across container restarts.

## Project Structure

```
wa-bot/
├── index.js                    # Entry point: WhatsApp events + message routing only
├── handler.js                  # All command handlers, PO/wishlist/receipt flows, expense parsing
├── cron.js                     # Daily summary cron job scheduler
├── NotionService.js            # Notion database integration and queries
├── notionHelpers.js            # Date ranges, filters, Notion property readers/writers
├── constants.js                # Centralized constants and messages
├── helper.js                   # Helper utilities (price parsing, etc.)
├── receipt.js                  # Receipt processing logic
├── config/                     # Configuration directory
│   ├── index.js                # Bot configuration (client options)
│   ├── feature.json            # Feature toggle configuration
│   └── featureConfig.js        # Feature toggle module
├── Dockerfile                  # Docker configuration
├── .dockerignore               # Docker build exclusions
├── .gitignore                  # Git exclusions
├── .env.example                # Environment variables template
├── package.json                # Project dependencies
├── logger.js                   # Leveled logger (LOG_LEVEL / --debug)
├── jest.config.js              # Jest testing configuration
├── pnpm-workspace.yaml         # pnpm workspace config
├── CRON.md                     # Cron jobs documentation
├── test/                       # Test suite (*.test.js)
│   ├── unit/                   # One module or flow at a time, collaborators mocked
│   │   ├── notion-service.test.js   # NotionService / helpers / cron summary
│   │   ├── notion-queries.test.js   # Exact Notion requests for !recent, !top, !budget
│   │   ├── flows.test.js            # PO and wishlist step runner
│   │   ├── receipt.test.js          # Receipt formatting / extraction
│   │   ├── receipt-errors.test.js   # Receipt error mapping / ReceiptError contract
│   │   ├── receipt-parsing.test.js  # Receipt date, total and currency handling
│   │   ├── receipt-request.test.js  # Veryfi request: idempotency key, retry, timeout
│   │   ├── list-expenses.test.js    # Expense listing
│   │   ├── price-validation.test.js # Price parsing
│   │   └── wishlist.test.js         # Wishlist handlers
│   ├── e2e/
│   │   ├── commands.test.js         # Complete command flows
│   │   └── routing.test.js          # index.js message routing (toggles, receipt errors)
│   └── fixtures/               # Sample files (test.heic)
├── AGENT.md                    # Agent context guide (source of truth for AI agents)
├── CLAUDE.md                   # Claude Code entry point (imports AGENT.md)
├── AGENTS.md                   # Generic agent entry point (points to AGENT.md)
└── README.md                   # This file
```

## Project Features

### Clean Code Architecture

- **constants.js**: All hardcoded strings, commands, and messages centralized
- **NotionService.js**: Encapsulated Notion API interactions and data fetching
- **handler.js**: Command handlers and expense parsing; PO and wishlist share one declarative step runner
- **notionHelpers.js**: Shared date-range, filter and Notion property helpers used by `NotionService` and `cron.js`
- **cron.js**: Scheduled tasks management with configurable timing
- **index.js**: Clean entry point with command routing (`handlePendingFlows` → `routeMessage` → `handleNonCommandMessage`)
- **config/**: Feature toggles and bot configuration
- Modular design allowing easy testing and feature additions

### Error Handling

- Graceful error messages sent to WhatsApp
- Comprehensive logging for debugging
- Try-catch blocks around all async operations
- Cron job error handling with fallback messaging

### Configuration

- Environment-based configuration
- Puppeteer sandbox mode disabled for Docker compatibility
- Local authentication with WhatsApp session persistence
- Feature toggles to enable/disable commands
- Customizable cron schedule (see CRON.md)

## Feature Toggles

Each command can be enabled or disabled via `config/feature.json`:

```json
{
  "help": { "header": "...", "footer": "...", "expenseExample": "..." },
  "categories": {
    "expenses": {
      "name": "📊 Expenses",
      "commands": {
        "!list": { "description": "List monthly expenses", "enabled": true },
        "!search <term>": { "description": "Search expenses by description", "enabled": true }
      }
    }
  }
}
```

Commands are grouped by category (expenses, budget, preorder, wishlist, other). The help message is generated from this file. Restart the bot after editing. See `AGENT.md` for how toggle keys map to commands.

Disabled commands:
- Won't appear in help message
- Won't execute even if called

## Development

### Add New Command

1. Add command constant in `constants.js`
2. Add to `config/feature.json` with enabled flag and description
3. Create handler function in `handler.js`
4. Add a `case COMMANDS.X` in `routeMessage` (`index.js`) guarded by an `isEnabled()` check
5. Use `getHelpMessage()` for dynamic help text

### Add New Message

1. Add to `MESSAGES` object in `constants.js`
2. Use `{placeholder}` syntax for dynamic values
3. Replace placeholders with `.replace()` in code

### Toggle Feature

1. Edit `config/feature.json`
2. Set `enabled` to `true` or `false`
3. Changes take effect immediately (no restart needed for help message)

## Troubleshooting

### Bot not responding

- Check `.env` variables are correct
- Verify phone number is whitelisted (without + or spaces)
- Check bot logs for errors

### Can't connect to Notion

- Verify `NOTION_TOKEN` is valid
- Check database ID is correct
- Ensure integration has "Read" and "Update" permissions

### QR Code issues

- Delete `.wwebjs_auth` folder and restart bot
- Ensure WhatsApp account isn't logged in elsewhere

## License

ISC

## Support

For issues or questions, please check the bot logs and ensure all environment variables are correctly configured.
