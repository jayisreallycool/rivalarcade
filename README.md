# RivalArcade

Competitive skill games for the phone browser (17 games, including Street Clash, Duck Blast, Gunner Rush, Strike Bowling and Penalty Kick): 1v1 duels, live arenas and cups, the **RivalRank** ladder, **Rival Coins (RC)** and collectible cosmetics. No pay-to-win.

**Street Clash** is the fighting game. Its 1v1s are **live, real-time fights against real people** (no bots, no async). The two phones connect peer-to-peer over WebRTC; the game server handles matchmaking and connection setup, and relays the fight if a direct connection can't be made. Solo play is the endless **Arcade** mode. See `components/games/street-clash/`.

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
| `ADMIN_UIDS` | for admin | Comma-separated Firebase uids of **owners** (full Admin Console at `/admin`). Checked server-side on every admin call. |
| `MODERATOR_UIDS` | optional | Comma-separated uids of **moderators**: players, reports, flags, audit (no coins, items, pricing or broadcasts). |
| `ADMIN_SESSION_HOURS` | optional | Admins must have signed in within this many hours (default 12). |
| `ADMIN_IP_ALLOWLIST` | optional | Comma-separated IPs; when set, admin calls from anywhere else are refused. |
| `ANTHROPIC_API_KEY` | optional | Admin → AI item studio designs items with Claude (`AI_ITEM_MODEL`, default `claude-opus-5-5`). |
| `GEMINI_API_KEY` | optional | Used by the AI item studio when there's no Anthropic key (`GEMINI_ITEM_MODEL`, default `gemini-2.5-pro`). With neither key the studio uses its built-in designer. |
| `CRON_SECRET` | yes | Authorizes the daily `/api/cron` sweep and the detailed `/api/health` diagnostics (`x-health-key` header). Cups and expired matches also rotate lazily on traffic. |
| `NEXT_PUBLIC_SITE_URL` | optional | Canonical URL for SEO (defaults to rivalarcade.vercel.app). |
| `NEXT_PUBLIC_FIRESTORE_DATABASE_ID` | optional | Defaults to `rivalarcade`. |
| `NEXT_PUBLIC_RECAPTCHA_SITE_KEY` + `NEXT_PUBLIC_APP_CHECK=1` | optional | Firebase App Check (leave unenforced until verified). |
| `TWILIO_ACCOUNT_SID` / `TWILIO_AUTH_TOKEN` | optional | Blocks VoIP numbers at sign-up. |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` + `VAPID_PRIVATE_KEY` | for device notifications | Web Push keys. Generate once with `npx web-push generate-vapid-keys`; keep the private key secret. Without them the app works and notifications stay in-app. |
| `VAPID_SUBJECT_EMAIL` | optional | Contact address sent to push services (defaults to support@rivalarcade.app). |

| `MAINTENANCE` | optional | Under-construction mode is **locked on** in production until launch: every page shows the construction screen and the game API is closed, and `MAINTENANCE=off` is ignored while `LAUNCHED` is `false` in `lib/maintenance.ts` (flip it on launch day and redeploy). Unlock it for yourself with "Admin access" at the bottom of the page; Admin → "Lock this browser" locks it again. |
| `MAINTENANCE_PASSWORD` | recommended | Replaces the built-in unlock password. Changing it signs every unlocked browser out. |
| `BLOB_READ_WRITE_TOKEN` | for replay videos | Vercel Blob store for match recordings (Vercel → Storage → Create → Blob, connect it to the project; the token is added for you). Without it, matches still get score timelines and analytics, just no video. |
| `STRIPE_SECRET_KEY` + `STRIPE_WEBHOOK_SECRET` | for coin packs | Sells Rival Coin packs ($0.99–$99.99, `lib/coin-packs.ts`) through Stripe Checkout. Webhook endpoint: `https://<your-domain>/api/stripe/webhook` with events `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `charge.refunded`, `charge.dispute.created`. Without these keys the coin shop shows "not available". |

Real-money *play* (cash entries and prizes) is switched off in code (`cashMode()` returns `off` outside tests). Coin packs are separate: coins are a virtual currency for items only and can never be cashed out.

## Testing

```sh
npm run test:unit                      # 16 unit + 43 game-server checks (economy, ranks, friends, admin…)
npm run build && npx next start -p 3000
APP_URL=http://localhost:3000 node tests/e2e-guest.cjs
# Signed-in end-to-end against a local test backend:
RA_TEST_BACKEND=memory NEXT_PUBLIC_RA_TEST_AUTH=1 CASH_MODE=test npm run build && npx next start -p 3000
APP_URL=http://localhost:3000 node tests/e2e-auth.cjs
```

`/api/health` publicly reports only whether sign-in, the database and the admin SDK are ready, plus the cash mode. Detailed diagnostics (`?selftest=1`) need the `x-health-key: $CRON_SECRET` header. Health checks never change Firebase settings.

## Deploying rules

Firestore and Storage rules live in the repo (`firestore.rules`, `storage.rules`, `firebase.json` targets the `rivalarcade` database). Deploy them with the Firebase CLI:

```sh
firebase deploy --only firestore:rules,storage --project rivalarcadedev
```

Storage is deny-all (item artwork is stored in Firestore and served by `/api/item-image/{id}`).

## Systems

**RivalRank** (`lib/rivalrank.ts`) — Elo (K=24) from rated 1v1s; 8 tiers Bronze → Rival Elite; 5 placement matches; per-game ratings; quarterly seasons with a soft reset halfway to 1200 and season history.

**Levels** — lifetime XP; level L→L+1 costs `200 + 25·(L−1)` XP.

**Rival Coins** (`lib/economy.ts`) — cosmetic-only, never staked, no transfers or cash value. All Rival Coin contests are free and house-paid. Daily earning cap 2,000 RC. Modelled earnings: 1h ≈ 370, 2h ≈ 650, 4h ≈ 1,090, 8h ≈ 1,550 RC; Mythic items (75–90K) take ~7–8 weeks of active play. Anti-farming: effort-gated practice rewards, 3 rewarded matches per opponent per day, idempotent claims, atomic purchases.

**Progression** — daily challenges, weekly challenges (ISO weeks, Monday 00:00 UTC), 29 achievements (victories, streaks, participation, cups, ranked, levels, elite ranks, social), daily login streak, season pass.

**Cosmetics** — 6 rarity tiers with distinct frames/effects, Mythic vault, daily picks (00:00 UTC), weekly collection, best sellers, rarity filters, sorting, previews, purchase confirmation. Sale windows (`availableFrom/Until`) are enforced by the server.

**Social** — player search, friend requests, accept/decline, remove, block (blocks hide you from searches and requests), private profiles, friends leaderboard, reports (rate-limited) → admin review.

**Notifications** — server-stored inbox: match results, friend requests, level-ups, rank changes; read/unread, clear.
Device notifications (Web Push, `public/sw.js`): players turn them on in Profile or from the inbox; challenges, accepted challenges, live-room invites, friend requests and 1v1/arena results are pushed (cups, level-ups and rank changes stay in-app). Pushes are queued in `pushOutbox` in the same transaction as the notification and sent right after the request (and by the cron as a backstop); dead subscriptions are removed; signing out unsubscribes the device. Tapping opens the room, Results or Friends. iPhone/iPad need the app added to the Home Screen (iOS 16.4+). The service worker has no fetch handler, so it never affects page loads or sign-in.

**Leaderboards** — season rating, all-time peak, wins, win streak, XP, this week, this month, friends, and per-game ratings, with a podium. Built only from settled results; banned players never appear.

**Competitive integrity** — every run is issued a server token and seed, timed on the server and judged against per-game score/rate limits; impossible runs are rejected. Settlement writes an immutable `results/{contestId}` record. Automatic flags: pair farming (6+ matches between two players a day), repeated rejected runs (3+/day), rapid rating gain (+250/day). Flagged players land in the Admin moderation queue; a hold hides them from leaderboards. Every signed-in call is rate-limited per player (240/min).

**Players online** — red counter pinned at the left of the strip under the header: signed-in players seen in the last 4 minutes. Every signed-in call refreshes presence (after the response, at most one read per player per 2 minutes); the number is one Firestore count query cached 20 s, returned with the ticker from `GET /api/announcements`.

**Winners ticker** — every outright win (1v1, arena, cup, live room, challenge) is announced in a red ticker scrolling right to left under the header: player, game type, game, score and the prize actually paid. Public `GET /api/announcements` (latest 20, cached 15 s, works for guests). Players under review or on hold and players with a private profile are never announced.

**Change phone number** — Profile → Change phone number: the new number is verified by SMS code (Firebase `updatePhoneNumber`); the server moves the phone index to the same account, refuses numbers owned by another player, and sends a security notification (push + inbox). Sign-in itself is unchanged.

**Installable app** — web app manifest with shortcuts (Play, Results, Friends); an Install button (Chrome/Android/desktop) or Add-to-Home-Screen steps (iPhone) in Profile and a one-time Play-tab banner; `public/sw.js` shows `/offline.html` when a page load fails offline. The worker only handles same-site page loads outside `/__/` (Firebase sign-in) and `/api/`, always network-first, and caches nothing but the offline page.

**Friend challenges** — challenge a friend from their profile or the friends list; they accept or decline from Results/Friends.

**Live rooms** — 2–4 players, private (friends + invited) or open; join by 6-letter code, share link (`/?room=CODE`) or invite notification. Ready-up lobby, host start, synchronized 5-second server countdown, live scoreboard in game (display scores clamped by the server; official results from the judged runs), early settlement when everyone finishes, rematch, friends of the host can spectate. Polling-based (≈1 s), so it works on Vercel without websockets.

**Marketplace admin** — create items (variants of built-in 3D models with uploaded artwork), edit name/price/rarity/collection/sale window, disable or revert items; the server prices every purchase from this catalog and records each sale. Sales report by date range with CSV export.

**Privacy** — players can download their data (JSON) and delete their account (removes ledger, history, friends on both sides, notifications, public profile, username/phone index and the Firebase Auth user).

**Admin Console** (`/admin`, owners in `ADMIN_UIDS`, moderators in `MODERATOR_UIDS`) — dashboard, players (give/revoke items, RC adjustments with typed confirmation over 10,000), moderation, items & pricing (filters, bulk sale %, band position, retire/restore — prices always clamped into the rarity band), sales, economy reference, broadcasts + site notice, filterable audit log, security page. Every admin call passes a server gate (role per call, verified phone, recent sign-in, same origin, optional IP allowlist, rate limits — `lib/server/admin-security.ts`). In-app admin tab: moderation queue (flag/clear/hold/release, audited), result lookup,  real metrics (players, DAU/WAU/MAU, retention, matches, RC earned/spent/circulating, cosmetics sold, reports), player search and detail, suspend/restore, RC adjustments (reason required, ledger + audit entry), report resolution, audit log.

**Live players** (Admin → Live players, owners + moderators) — everyone with the app open right now, signed-in and guests, refreshed every 5 s: name, level and rating, what they're doing (screen, game, mode, live 1v1 opponent), country / region / city (Vercel edge geo), connection latency (heartbeat round trip), device, session length and masked IP; filters by game, country and who; counts per game and per country; CSV. Actions: **Message** (pops up on their screen), **Kick** (disconnects every open session, any game in progress ends) and **Suspend** for 1 h / 24 h / 7 d / 30 d / until restored (kicks them from every device; timed suspensions lift themselves; the app shows a suspended screen with the reason and end time). Kicks and messages ride the presence heartbeat (`lib/server/presence.ts`), so they land within ~30 s, and every action is audited. **Players** lists every registered player 50 a page (last active, newest, top rated, level, matches) with country, online status and what they're doing; the player view shows their live session or where they were last seen.

**AI item studio** (Admin → AI item studio, owners) — describe an item ("neon cyber samurai hoodie, legendary") and pick a slot, rarity, how many and a collection; the server designs drafts (`lib/server/ai-items.ts`: Claude with `ANTHROPIC_API_KEY`, else Gemini with `GEMINI_API_KEY`, else a built-in designer) with name, description, base 3D shape, main / accent / glow colours, print, finish, rarity and a price inside the rarity band. Every AI answer is validated (real slots and shapes only, #rrggbb colours, fixed print / finish lists, prices clamped to the band, unique ids). Drafts render with the game's real 3D item renderer and are fully editable; **Publish** saves the item to the catalog database (`catalog/{id}`), uploads its rendered product image and marks it a New Arrival (optionally limited-time). Every open app re-syncs the shop within ~30 s (the heartbeat carries a catalog version), so it appears in the store and wardrobe without a reload, and the server prices purchases from the same record. The brief is kept server-side.

**Insights & errors** (Admin → Insights) — daily actives, games started/finished/quit per game, funnel, engagement, and grouped crash/error reports from phones and the server (`lib/server/insights.ts`, `/api/events`). Vercel Web Analytics + Speed Insights load on Vercel deployments.

**Retention** — reminder pushes (`lib/server/reminders.ts`: spin ready, streak ending, cup closing), Quick Match (`Engine.quickMatch`), invite links (`lib/server/referrals.ts`), welcome tour (`components/onboarding`), settings (volume, vibration, reduced motion).

**Competition** — Knockout brackets (`lib/server/brackets.ts`), Crews (`lib/server/crews.ts`), friends' activity feed (`users/{uid}/activity`).

## Data (Firestore)

```
users/{uid}                       account (balance, stats, rank, settings — server-only)
users/{uid}/ledger/{id}           every RC movement (balanceAfter; ids make claims idempotent)
users/{uid}/matches/{contestId}   match history
users/{uid}/friends/{otherUid}    pending_out | pending_in | friends | blocked
users/{uid}/notifications/{id}    inbox
users/{uid}/meta/reports          daily report counter
public/{uid}                      public profile + leaderboard fields
results/{contestId}               immutable settled result (create-only)
rooms/{code}, rooms/{code}/live/{uid}   live rooms + live scores
users/{uid}/push/{id}, pushOutbox/{id}   push subscriptions + queued pushes
announcements/{contestId}         winners ticker (create-only)
catalog/{itemId}, catalogAssets/{id}, sales/{id}   marketplace CMS + sales
contests/{id}, contests/{id}/entries/{uid}, runs/{token}
shopStats/{itemId}, reports/{id}, audit/{id}, support/{id}
metrics/{day}_{shard}, active/{day}_{id}, errors/{fingerprint}   analytics + crash reports
reminders/{uid}_{kind}            pending reminder pushes
refcodes/{code}, referrals/{uid}  invite codes + invited players
crews/{id}, crewNames/{lower}     crews
brackets/{id}                     knockout brackets
replays/{contestId}_{uid}         match recording: score timeline + video address (kept 30 days)
users/{uid}/activity/{id}         friends' activity feed entries
```

New fields are added lazily and older accounts are upgraded on first load (lifetime RC is rebuilt from the ledger), so no migration script is needed. Clients only ever read their own `users/{uid}` (Firestore rules); every write goes through the server.

## Known limitations

- Email/password sign-up, password recovery and email verification aren't enabled (sign-in is phone + Google). Adding them means turning on the Email provider in Firebase.
- No direct messaging or crew chat yet.
- Knockouts are 8-player single elimination; double elimination, round robin and crew-vs-crew events aren't built.
- Anti-cheat validates runs by time, score caps and rate; there's no deterministic input-replay verification yet.
- New marketplace items reuse an existing 3D model with new artwork/colour; brand-new 3D models still ship in code.
- No email notifications (device push + in-app only).
- Live rooms poll about once a second rather than using websockets.
- Leaderboards scan the top 200 by each field — fine at current scale; add aggregated boards past ~50k players.
- Player retention in Admin is "seen again N+ days after sign-up", from last-seen times — not a full cohort table.

## Google Analytics & Google Ads

The Google tag loads on every player page (not the admin console) with the request's CSP nonce.
Google Ads `AW-992993721` is built in; GA4 turns on once a measurement ID is set.

1. **Tracking:** set `GA_MEASUREMENT_ID` (or Admin → Analytics → Setup → Measurement ID).
2. **Dashboard in the admin console:** create a Google Cloud service account, enable the *Google Analytics
   Data API* in its project, download a JSON key, and add the service-account e-mail as **Viewer**
   in GA (Admin → Property access management). Paste the key + the numeric Property ID in
   Admin → Analytics → Setup (or set `GA_SERVICE_ACCOUNT` / `GA_PROPERTY_ID`).

Events: `page_view` (in-app screens), `game_start`, `game_end`, `login`, `purchase`.
