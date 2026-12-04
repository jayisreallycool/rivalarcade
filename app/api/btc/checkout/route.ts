import { caller, engine, errorResponse, json, siteOrigin } from '@/lib/server/backend';
import { AppError } from '@/lib/server/engine';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Coin packs paid with Bitcoin (Coinbase Commerce) — the Stripe `buyCoins` flow on a
 * different rail. Prices come from the server table (lib/coin-packs), never from the client;
 * the charge carries the same { kind: 'coins', uid, pack } metadata the BTC webhook credits
 * on, and `coinPackAllowed` enforces the same spending LIMITS as card checkout.
 */
export async function POST(req: Request) {
  try {
    const key = process.env.COINBASE_COMMERCE_API_KEY;
    if (!key) return json({ error: 'not_configured' }, 503);
    const who = await caller(req);
    const body = (await req.json().catch(() => ({}))) as { packId?: unknown };
    const eng = engine();
    // Same gate as card checkout: valid pack, account in good standing, spending limits.
    const { pack, firstBonus } = await eng.coinPackAllowed(who.uid, typeof body.packId === 'string' ? body.packId : '');
    const origin = siteOrigin(req);
    const res = await fetch('https://api.commerce.coinbase.com/charges', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'X-CC-Api-Key': key,
        'X-CC-Version': '2018-03-22',
      },
      body: JSON.stringify({
        name: `${pack.name} — ${pack.coins.toLocaleString('en-US')} Rival Coins${firstBonus ? ' (+50% first-purchase bonus)' : ''}`,
        description: 'Virtual coins for cosmetics and in-game items. Not redeemable for cash.',
        pricing_type: 'fixed_price',
        local_price: { amount: (pack.cents / 100).toFixed(2), currency: 'USD' },
        metadata: { kind: 'coins', uid: who.uid, pack: pack.id },
        redirect_url: `${origin}/?coins=success`,
        cancel_url: `${origin}/?coins=cancelled`,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const charge = (await res.json().catch(() => null)) as { data?: { id: string; hosted_url: string } } | null;
    if (!res.ok || !charge?.data?.hosted_url) throw new AppError('payments_unavailable', 502);
    // `charge` (the Coinbase charge id) is the idempotency key the webhook credits under —
    // the client stashes it so the post-payment confirmation can poll `coinPackStatus`.
    return json({ url: charge.data.hosted_url, charge: charge.data.id });
  } catch (e) {
    return errorResponse(e);
  }
}
