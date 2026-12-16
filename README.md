# FARMORIA — Telegram farming game

FARMORIA is a cozy virtual garden game for Telegram. Players buy seeds with in-game currency, plant crops, wait for them to grow (including while offline), harvest, sell produce, collect daily rewards, and use temporary boosters.

## Current features

- Private-chat Telegram bot with inline menu.
- 2 garden beds with 20 plots each (40 plots total).
- Twelve crops with different prices, growth times, and rarities, including pattypan squash, eggplant, and kiwi.
- Offline crop growth.
- Bulk planting and bulk harvesting.
- Inventory for seeds, produce, and potions.
- Random harvest events: cold and drought reduce sale price by 15%; starlight mutation increases it by 20%.
- Daily reward cycle, player profile, and leaderboard.
- Game currency only. Real-money payments and Telegram Stars are not implemented.

## Architecture

- **Telegram Bot API** receives messages and callback button presses.
- **Cloudflare Worker** runs the game logic and sends replies.
- **Cloudflare D1** stores player balances, plots, inventory, rewards, sales, and effects.
- **GitHub** stores source code; Cloudflare deploys updates from the repository.

The bot uses a Telegram webhook at `/webhook`. The Worker requires the `BOT_TOKEN` and `WEBHOOK_SECRET` secrets and a D1 binding named `DB`.

## Commands

- `/start` or `/menu` — welcome message and main menu.
- `/garden` — open the garden.
- `/shop` — open the shop.
- `/inventory` — open the warehouse.
- `/profile` — player stats.
- `/rating` — leaderboard.
- `/help` — game instructions.
- `/cancel` — cancel seed quantity input.

## Deployment

The repository is connected to Cloudflare Workers. Keep bot credentials in Cloudflare Secrets only; never commit them to this repository or share them in chat.

The D1 database binding is configured in `wrangler.toml` as `DB`. The Worker creates the Farmoria tables on first request. The public health endpoint is `/health`.

## Before a wider public launch

- Test the full game loop with several Telegram accounts.
- Test simultaneous purchases, planting, harvesting, and selling.
- Webhook update IDs are claimed before processing to block concurrent duplicates; failed processing releases the claim and returns HTTP 500 so Telegram can retry. Duplicate gameplay actions are guarded by conditional database updates.
- Bulk harvest is processed as a set-based D1 batch rather than sequential per-plot database calls.
- Webhook update IDs are deduplicated for seven days.
- Seed planting, harvest claims, potion activation, and daily rewards use conditional transactional batches to prevent duplicate or partial grants.
- Continue testing simultaneous purchases, planting, harvesting, and selling; review any remaining edge cases.
- Add a privacy notice and a support contact.
- Review Cloudflare usage/limits and set up database backups.
- If digital goods are introduced later, implement Telegram Stars using invoices, pre-checkout validation, successful-payment confirmation, transaction records, refunds, and support. Never grant a paid item merely because a checkout was opened.
