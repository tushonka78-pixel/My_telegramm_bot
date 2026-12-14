# DUELIX — Telegram duel bot (MVP)

DUELIX is a 1v1 simultaneous quiz/skill duel bot. Players receive the same five questions at nearly the same time, answer privately with inline buttons, and see the score after each round.

## MVP features
- Create a duel and invite a friend with a Telegram deep link.
- Five fixed logic/math questions per match.
- Both players answer independently; answers are hidden from the opponent.
- 45-second round deadline; unanswered rounds are settled by a Cloudflare Cron Trigger.
- Scores, wins/losses/draws, simple rating and top-10 leaderboard.
- No payments, Stars, subscriptions, or paid advantages in MVP.

## Stack
Cloudflare Worker + D1 + Telegram Bot API webhook. Telegram deep links use the official `?start=` parameter.

## Setup
1. Create a Telegram bot with **@BotFather** and copy its token. Never commit the token to GitHub or share it in chat.
2. Create a Cloudflare D1 database named `duelix-db`.
3. In the D1 console, run the contents of `schema.sql`.
4. Replace `PASTE_YOUR_D1_DATABASE_ID_HERE` in `wrangler.toml` with the database ID from Cloudflare.
5. Set Worker secrets/variables:
   - `BOT_TOKEN` — secret from BotFather.
   - `WEBHOOK_SECRET` — random secret string (keep private).
   - `BOT_USERNAME` — bot username without @.
6. Deploy the Worker from this repository using Cloudflare Workers. The Worker needs D1 binding `DB` and the Cron Trigger in `wrangler.toml`.
7. Set the Telegram webhook to `https://YOUR-WORKER-DOMAIN/webhook`, passing the same `WEBHOOK_SECRET` as Telegram's `secret_token`. This can be done with Telegram's `setWebhook` method. Do not paste the bot token into public files or screenshots.
8. Open the bot in Telegram and send `/start`.

## Commands
- `/start` — open the menu or accept an invite link.
- `/menu` — main menu.
- `/profile` — stats and rating.
- `/rating` — top 10.

## Notes / known MVP limitations
- The five-question set is fixed and should be expanded after playtesting.
- This is an MVP scaffold, not yet load-tested for large concurrent traffic.
- A round timeout is checked by a once-per-minute Cron Trigger, so a timed-out round may settle up to about a minute after its 45-second limit.
- Test with two Telegram accounts before sharing publicly.
- Add rate limits, moderation/support contact, analytics, more robust matchmaking, and privacy notice before a public launch.
- No payments are implemented. If digital purchases are added later, Telegram requires Stars (XTR) for digital goods inside bots; handle support/refunds and applicable age/guardian requirements separately.

## Health check
After deployment, open `/health` on the Worker domain. It should return `DUELIX is online`.
