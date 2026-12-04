# Bitcoin payments (Coinbase Commerce)

Players can buy Rival Coin packs with Bitcoin, alongside card checkout (Stripe). Coins are
credited by the exact same engine path as card purchases (`creditCoinPack`, idempotent per
payment id) and stay virtual: they can't be withdrawn, sold back or exchanged for cash.

## How it works

1. `components/store/CoinShop.tsx` — each pack has a **BTC** button next to the card price.
   It POSTs `{ packId }` to `/api/btc/checkout` with the player's Firebase ID token.
2. `app/api/btc/checkout/route.ts` — validates the pack and spending limits via
   `engine.coinPackAllowed` (prices come from `lib/coin-packs.ts`, never the client),
   creates a Coinbase Commerce charge with metadata `{ kind: 'coins', uid, pack }`, and
   returns the hosted checkout URL. The browser redirects there to pay.
3. `app/api/btc/webhook/route.ts` — Coinbase calls this when a charge changes state. The
   signature (hex HMAC-SHA256 of the raw body) is verified against the webhook secret; on
   `charge:confirmed` the pack is credited under the Coinbase charge id, so retries and
   duplicate deliveries can't credit twice. `charge:failed` / `charge:expired` are just
   acknowledged — nothing was paid.

If `COINBASE_COMMERCE_API_KEY` is not set, checkout returns `503 not_configured` and the
shop hides the BTC button instead of erroring. If the webhook secret is not set, the
webhook returns 503 and nothing is credited.

## Setup (Jay, in the Coinbase Commerce dashboard + Vercel)

Set these env vars on the Vercel project (Production), then redeploy:

- `COINBASE_COMMERCE_API_KEY` — Commerce → Settings → API keys → create key.
- `COINBASE_COMMERCE_WEBHOOK_SECRET` — the shared secret shown when you add the webhook
  endpoint below.

Register the webhook in Commerce → Settings → Webhooks:

- URL: `https://rivalarcade.vercel.app/api/btc/webhook`
- Events: all `charge:*` events (only `charge:confirmed` credits; the rest are acknowledged).

## Settlement

Where the Bitcoin lands, whether it's auto-converted to USD, and payout timing are
**settlement settings inside the Coinbase account** — they are not controlled by this code.
Refunds of BTC payments are manual (send BTC back from the Coinbase account); unlike
Stripe, there is no automatic coin clawback on a Coinbase refund, so check the ledger
(`Admin → purchases`) before refunding a pack that was already credited.

## Note on the API version

This integration targets the **classic Coinbase Commerce Charges API**
(`api.commerce.coinbase.com/charges`, `X-CC-Version: 2018-03-22`). If the Commerce account
only offers the newer onchain checkout (no API keys / charges endpoint), the classic keys
above won't exist and this rail stays hidden (503) until the account has classic API access
or the integration is ported to the new API.
