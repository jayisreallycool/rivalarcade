# RivalArcade

Competitive skill games for the phone browser: 1v1 duels, live arenas and cups, the **RivalRank** ladder, **Rival Coins (RC)** and collectible cosmetics. No pay-to-win.

Live: https://rivalarcade.vercel.app · Repo: `jayisreallycool/rivalarcade` · Deploys to Vercel on every push to `main`.

## Stack

| Layer | What |
|---|---|
| App | Next.js 15 (App Router), React 19, Tailwind 4, three.js for 3D avatars and games |
| Auth | Firebase Authentication — phone (SMS) and Google; every account verifies a phone number |
| Server | One authoritative API (`app/api/rpc`) → `lib/server/engine.ts` (games, economy, ranks) + `lib/server/social.ts` (friends, notifications, reports, leaderboards, admin) |
| Database | Cloud Firestore via `firebase-admin` (database id `rivalarcade`); in-memory store for tests |
| Guest mode | The same engine runs on-device (`lib/client/guest.ts`) when Firebase isn't configured |

All scoring, rewards, purchases, ranks and admin actions are computed on the server. The app never sends a balance, a reward amount or a result — only a run token and the score, which the server times and judges.

## Run locally

```sh
npm install
npm run dev                # guest mode (no Firebase needed)
```

Signed-in mode needs the Firebase web config (built in) and a service account (below).

## Environment variables (Vercel → Settings → Environment Variables)

| Name | Required | Purpose |
|---|---|---|
| `FIREBASE_SERVICE_ACCOUNT` | yes (signed-in mode) | Service-account JSON (raw or base64). Never commit it. |
| `ADMIN_UIDS` | for admin | Comma-separated Firebase uids allowed into the Admin screen. Checked server-side on every admin call. |
| `CRON_SECRET` | yes | Authorizes the daily `/api/cron` sweep (cups, expired matches). |
| `NEXT_PUBLIC_SITE_URL` | optional | Canonical URL for SEO (defaults to rivalarcade.vercel.app). |
| `NEXT_PUBLIC_FIRESTORE_DATABASE_ID` | optional | Defaults to `rivalarcade`. |
| `NEXT_PUBLIC_RECAPTCHA_SITE_KEY` + `NEXT_PUBLIC_APP_CHECK=1` | optional | Firebase App Check (leave unenforced until verified). |
| `TWILIO_ACCOUNT_SID` / `TWILIO_AUTH_TOKEN` | optional | Blocks VoIP numbers at sign-up. |

Real-money play is switched off in code (`cashMode()` returns `off` outside tests). Stripe variables are unused in production.

## Testing

```sh
npm run test:unit                      # 16 unit + 33 game-server checks (economy, ranks, friends, admin…)
npm run build && npx next start -p 3000
APP_URL=http://localhost:3000 node tests/e2e-guest.cjs
# Signed-in end-to-end against a local test backend:
RA_TEST_BACKEND=memory NEXT_PUBLIC_RA_TEST_AUTH=1 CASH_MODE=test npm run build && npx next start -p 3000
APP_URL=http://localhost:3000 node tests/e2e-auth.cjs
```

`/api/health` reports sign-in, database and payment status (no secrets).

## Systems

**RivalRank** (`lib/rivalrank.ts`) — Elo (K=24) from rated 1v1s; 8 tiers Bronze → Rival Elite; 5 placement matches; per-game ratings; quarterly seasons with a soft reset halfway to 1200 and season history.

**Levels** — lifetime XP; level L→L+1 costs `200 + 25·(L−1)` XP.

**Rival Coins** (`lib/economy.ts`) — cosmetic-only, never staked, no transfers or cash value. All Rival Coin contests are free and house-paid. Daily earning cap 2,000 RC. Modelled earnings: 1h ≈ 370, 2h ≈ 650, 4h ≈ 1,090, 8h ≈ 1,550 RC; Mythic items (75–90K) take ~7–8 weeks of active play. Anti-farming: effort-gated practice rewards, 3 rewarded matches per opponent per day, idempotent claims, atomic purchases.

**Progression** — daily challenges, weekly challenges (ISO weeks, Monday 00:00 UTC), 29 achievements (victories, streaks, participation, cups, ranked, levels, elite ranks, social), daily login streak, season pass.

**Cosmetics** — 6 rarity tiers with distinct frames/effects, Mythic vault, daily picks (00:00 UTC), weekly collection, best sellers, rarity filters, sorting, previews, purchase confirmation. Sale windows (`availableFrom/Until`) are enforced by the server.

**Social** — player search, friend requests, accept/decline, remove, block (blocks hide you from searches and requests), private profiles, friends leaderboard, reports (rate-limited) → admin review.

**Notifications** — server-stored inbox: match results, friend requests, level-ups, rank changes; read/unread, clear.

**Leaderboards** — season rating, all-time peak, wins, win streak, XP, this week, this month, friends, and per-game ratings, with a podium. Built only from settled results; banned players never appear.

**Admin** (`ADMIN_UIDS`) — real metrics (players, DAU/WAU/MAU, retention, matches, RC earned/spent/circulating, cosmetics sold, reports), player search and detail, suspend/restore, RC adjustments (reason required, ledger + audit entry), report resolution, audit log.

## Data (Firestore)

```
users/{uid}                       account (balance, stats, rank, settings — server-only)
users/{uid}/ledger/{id}           every RC movement (balanceAfter; ids make claims idempotent)
users/{uid}/matches/{contestId}   match history
users/{uid}/friends/{otherUid}    pending_out | pending_in | friends | blocked
users/{uid}/notifications/{id}    inbox
users/{uid}/meta/reports          daily report counter
public/{uid}                      public profile + leaderboard fields
contests/{id}, contests/{id}/entries/{uid}, runs/{token}
shopStats/{itemId}, reports/{id}, audit/{id}, support/{id}
```

New fields are added lazily and older accounts are upgraded on first load (lifetime RC is rebuilt from the ledger), so no migration script is needed. Clients only ever read their own `users/{uid}` (Firestore rules); every write goes through the server.

## Known limitations

- Email/password sign-up, password recovery and email verification aren't enabled (sign-in is phone + Google). Adding them means turning on the Email provider in Firebase.
- No direct messaging, teams/clans or activity feed yet.
- Tournaments are score-attack cups (one run each, top 7 paid); bracket formats (single/double elimination, round robin) aren't built.
- Private/invite-only competitions and creating custom competitions aren't built.
- Cosmetics are defined in code (`lib/cosmetics-catalog.ts`), so admins can't create or reprice items from the dashboard.
- Notifications are in-app (polled every 60 s); there are no push notifications.
- Leaderboards scan the top 200 by each field — fine at current scale; add aggregated boards past ~50k players.
- Player retention in Admin is "seen again N+ days after sign-up", from last-seen times — not a full cohort table.
