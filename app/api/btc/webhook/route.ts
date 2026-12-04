import { createHmac } from 'crypto';
import { engine, json, safeEqual } from '@/lib/server/backend';
import { packById } from '@/lib/coin-packs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface CoinbaseEvent {
  type?: string;
  data?: {
    id?: string;
    metadata?: Record<string, string>;
  };
}

/**
 * Coinbase Commerce → balances. The X-CC-Webhook-Signature header is the hex HMAC-SHA256 of
 * the RAW request body keyed with the webhook shared secret (constant-time compared).
 * Credits are idempotent per charge id — the same ledger key Stripe uses per Checkout
 * Session — so Coinbase's retries can't credit twice.
 */
export async function POST(req: Request) {
  const secret = process.env.COINBASE_COMMERCE_WEBHOOK_SECRET;
  if (!secret) return json({ error: 'not_configured' }, 503);
  const raw = await req.text();
  const signature = req.headers.get('x-cc-webhook-signature') ?? '';
  const expected = createHmac('sha256', secret).update(raw).digest('hex');
  if (!safeEqual(signature, expected)) return json({ error: 'bad_signature' }, 400);
  try {
    const payload = JSON.parse(raw) as { event?: CoinbaseEvent };
    const event: CoinbaseEvent = payload.event ?? (payload as CoinbaseEvent);
    const charge = event.data;
    // Coins are credited only once the payment is confirmed on-chain. Failed and expired
    // charges are simply acknowledged — nothing was paid, so there is nothing to undo.
    if (event.type === 'charge:confirmed' && charge?.id && charge.metadata?.kind === 'coins') {
      const pack = packById(charge.metadata.pack);
      if (charge.metadata.uid && pack) await engine().creditCoinPack(charge.metadata.uid, pack.id, charge.id, pack.cents);
    }
    return json({ received: true });
  } catch (e) {
    // The signature was valid: acknowledge anyway so Coinbase doesn't retry-storm, but log
    // it — a lost credit here has to be reconciled by hand from the Coinbase dashboard.
    console.error('[btc webhook]', e);
    return json({ received: true });
  }
}
