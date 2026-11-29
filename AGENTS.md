# AGENTS.md

This repo's agent guide lives in [AGENT.md](./AGENT.md) — read it before making changes. It covers the architecture, message routing, feature toggles, Notion schema, test setup, how to add a command, and known traps.

Skills (plain Markdown with front matter; any agent can read them directly):
- `.claude/skills/notion-api/SKILL.md` — Notion API reference. Read before changing `NotionService.js`.
- `.claude/skills/veryfi-api/SKILL.md` — Veryfi OCR API reference. Read before changing `receipt.js`.

Quick rules:

- CommonJS Node 20, pnpm, 4-space indent, single quotes. No build/lint step.
- Run `pnpm test` to verify. Do not run `pnpm start` (starts a real WhatsApp session).
- Never read, print, or commit `.env`, `.wwebjs_auth/`, or `budget.json`.
- User-facing strings go in `constants.js` `MESSAGES`; command strings in `COMMANDS`; Notion property names in the `*_PROPERTIES` constants.
- Naming: camelCase code, UPPER_SNAKE constants; snake_case only for Notion payload keys. Reuse `helper.js` / `notionHelpers.js` / `constants.js` (`TIMEZONE`) instead of re-implementing. See "Conventions" in AGENT.md.
- Keep `AGENT.md`, `README.md`, and `CRON.md` in sync with behavior changes.
