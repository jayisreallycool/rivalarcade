import { Social, socialDispatch } from '@/lib/server/social';
import { SESSION_HOURS, adminGate, adminRole, isAdminFn } from '@/lib/server/admin-security';
import { after } from 'next/server';
import { AppError, CONFIG, notify, post, pushQueue, putUser, type UserDoc } from '@/lib/server/engine';
import { deviceCount, flushPush, pushConfigured, subscribe, unsubscribe, vapidPublicKey, webPushSender, type Sender } from '@/lib/server/push';
import type { Store } from '@/lib/server/store';
import { gameDispatch, int, str } from '@/lib/server/dispatch';
import { serverEvent } from '@/lib/server/insights';
import { afterCall, sweepReminders, sweepSoon } from '@/lib/server/reminders';
import { referralProgress } from '@/lib/server/referrals';
import { Brackets } from '@/lib/server/brackets';
import { caller, cashMode, clock, engine, errorResponse, geo, json, siteOrigin, stripe, testBackend, vetPhone } from '@/lib/server/backend';

const CALLS = new Map<string, number[]>();
const PUSH_TESTS = new Map<string, number>();
const g = globalThis as unknown as { __raPushSent?: { uid: string; endpoint: string; title: string; body: string; url: string }[] };

/** Test backend: record pushes instead of sending them. */
const testSender: Sender = async (sub, p) => {
  (g.__raPushSent ??= []).push({ uid: sub.id, endpoint: sub.endpoint, title: p.title, body: p.body, url: p.url });
};
async function sendQueuedPushes(store: Store) {
  try {
    await flushPush(store, testBackend() ? testSender : await webPushSender());
  } catch (e) {
    console.error('[push flush]', e);
  }
}
let lastSweep = 0;
let lastBracketSweep = 0;

/** Successful calls that count as product events (Admin → Insights). */
const SERVER_EVENT_OF: Record<string, string> = {
  completeProfile: 'signup',
  claimGuestProgress: 'guest_saved',
  buyItem: 'purchase_item',
  submitPractice: 'run_submitted',
  submitContestScore: 'run_submitted',
  joinCup: 'cup_join',
  joinContest: 'cup_join',
  spin: 'spin',
  quickMatch: 'quick_match_paired',
};

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';


/**
 * Single endpoint for everything the app does. Every call is authenticated with the player's
 * Firebase ID token; the player's location for cash play comes from Vercel's edge headers.
 */
export async function POST(req: Request) {
  try {
    if (!(req.headers.get('content-type') ?? '').includes('application/json')) throw new AppError('bad_request', 415);
    const raw = await req.text();
    // Small bodies only — except an admin artwork upload (a ~500 KB image).
    if (raw.length > 800_000 || (raw.length > 16_000 && !raw.startsWith('{"fn":"adminCatalogImage"'))) throw new AppError('too_large', 413);
    const body = JSON.parse(raw || '{}') as { fn?: unknown; args?: unknown };
    const fn = typeof body.fn === 'string' && /^[A-Za-z_]{1,40}$/.test(body.fn) ? body.fn : '';
    const args = (body.args && typeof body.args === 'object' && !Array.isArray(body.args) ? body.args : {}) as Record<string, unknown>;
    if (!fn) throw new AppError('unknown_fn', 404);
    const who = await caller(req);
    const eng = engine();
    const where = geo(req);
    const cash = cashMode();
    const cashOpts = { ...where, cashEnabled: cash !== 'off' };
    const uid = who.uid;
    // Per-player burst limit on every call (per server instance), on top of the per-action limits
    // the engine enforces in the database.
    if (!testBackend()) {
      const t = Date.now();
      const recent = (CALLS.get(uid) ?? []).filter((x) => x > t - 60_000);
      if (recent.length >= 240) throw new AppError('rate_limited', 429);
      recent.push(t);
      CALLS.set(uid, recent);
      if (CALLS.size > 5000) CALLS.clear();
    }

    // Admin calls: role, recent sign-in, same origin, optional IP allowlist and admin rate limits.
    if (isAdminFn(fn)) {
      const gate = adminGate(req, who, fn, siteOrigin(req));
      if (fn === 'adminMe') return json({ uid, role: gate.role, sessionAgeMs: gate.sessionAgeMs, sessionLeftMs: Math.max(0, SESSION_HOURS() * 3_600_000 - gate.sessionAgeMs), ip: gate.ip });
      if (fn === 'adminSecurity') return json(await new Social(eng).adminSecurity(uid, gate.sessionAgeMs));
    }

    // Keep cups rotating and expired matches settled without waiting for the daily cron:
    // the first cups/history call each minute (per server instance) runs the sweep.
    if ((fn === 'cups' || fn === 'history') && Date.now() - lastSweep > 60_000) {
      lastSweep = Date.now();
      await Promise.race([eng.tick(), new Promise((r) => setTimeout(r, 8000))]).catch((e) => console.error('[sweep]', e));
    }

    // Presence: every signed-in call keeps the player "online" (after the response; at most one read per 2 min).
    after(() => new Social(eng).touch(uid).catch(() => {}));

    // Reminders that came due (spin ready, streak ending, cup closing) — at most once a minute per instance.
    if (sweepSoon(Date.now()))
      after(async () => {
        const r = await sweepReminders(eng.store, Date.now()).catch((e) => console.error('[reminders]', e));
        if (r && r.sent) await sendQueuedPushes(eng.store);
      });

    // Anything this call queued for players' devices goes out once the response is sent.
    after(() => {
      if (!pushQueue.pending) return;
      pushQueue.pending = false;
      return sendQueuedPushes(eng.store);
    });

    switch (fn) {
      case 'pushStatus':
        return json({ configured: pushConfigured() || testBackend(), publicKey: vapidPublicKey() || (testBackend() ? 'test' : ''), devices: await deviceCount(eng.store, uid) });
      case 'pushSubscribe':
        return json(await subscribe(eng.store, uid, args.subscription, req.headers.get('user-agent') ?? '', Date.now()));
      case 'pushUnsubscribe':
        return json(await unsubscribe(eng.store, uid, args.endpoint));
      case 'pushTest': {
        const last = PUSH_TESTS.get(uid) ?? 0;
        if (Date.now() - last < 20_000) throw new AppError('rate_limited', 429);
        PUSH_TESTS.set(uid, Date.now());
        const now = Date.now();
        await eng.store.run(async (tx) => notify(tx, uid, { type: 'test', title: 'Notifications are on', body: 'You’ll hear about challenges, invites and results here.', push: true }, now, `pushtest_${now}`));
        pushQueue.pending = false;
        await sendQueuedPushes(eng.store);
        return json({ ok: true });
      }
      case 'pushDebug':
        if (!testBackend()) break;
        return json({ sent: g.__raPushSent ?? [] });
      case 'me': {
        if (!who.phone) return json({ status: 'needs_phone' });
        await eng.ensureUser(uid, who.phone, who.email, vetPhone);
        let me = await eng.me(uid);
        // Pick up Stripe payout onboarding the moment the player comes back from it.
        const s = stripe();
        if (s && me && !me.payoutsEnabled && args.refreshPayouts) {
          const { user } = await eng.depositAllowance(uid).catch(() => ({ user: null }));
          if (user?.stripeAccountId) {
            const acct = await s.accounts.retrieve(user.stripeAccountId);
            if (acct.payouts_enabled) {
              await eng.setStripe(uid, { payoutsEnabled: true });
              me = await eng.me(uid);
            }
          }
        }
        const cashAllowed = cash !== 'off' && !!where.country && CONFIG.allowedCountries.includes(where.country) && !!where.region && !CONFIG.blockedRegions.includes(where.region);
        return json({
          status: me?.username ? 'ready' : 'needs_profile',
          me: me ? { ...me, isAdmin: adminRole(uid) !== null, adminRole: adminRole(uid) } : me,
          cash: { mode: cash, allowed: cashAllowed, region: where.region, entries: CONFIG.cashEntries, minWithdrawalCents: CONFIG.minWithdrawalCents },
          coinEntries: CONFIG.coinEntries,
          vipCost: CONFIG.vipCost,
        });
      }
      default: {
        const out = (await gameDispatch(eng, uid, fn, args, cashOpts)) ?? (await socialDispatch(eng, uid, fn, args));
        if (out !== undefined) {
          const ev = SERVER_EVENT_OF[fn];
          if (ev) after(() => serverEvent(eng.store, ev, typeof args.game === 'string' ? args.game : undefined));
          if (fn === 'spin' || fn === 'claimLogin' || fn === 'joinCup') after(() => afterCall(eng.store, uid, fn, args, Date.now()));
          if (fn === 'submitPractice' || fn === 'submitContestScore')
            after(async () => {
              if (fn === 'submitContestScore' && Date.now() - lastBracketSweep > 10_000) {
                lastBracketSweep = Date.now();
                if (await new Brackets(eng).sweep().catch(() => 0)) await sendQueuedPushes(eng.store);
              }
              const r = await referralProgress(eng.store, uid, Date.now());
              if (r?.rewarded) {
                await serverEvent(eng.store, 'referral');
                await sendQueuedPushes(eng.store);
              }
            });
          return json(out);
        }
        break;
      }
      // ------------------------------------------------- coin packs (real money → Rival Coins)
      // Separate from cash play: works whenever Stripe is configured. Coins can't be cashed out.
      case 'buyCoins': {
        const { pack, user, firstBonus } = await eng.coinPackAllowed(uid, str(args.packId, 'pack', 20));
        const s = stripe();
        if (!s) {
          if (!testBackend()) throw new AppError('payments_unavailable', 503);
          // Test builds without Stripe: pretend checkout succeeded so the flow can be exercised.
          const sid = `test_${uid}_${Date.now()}`;
          await eng.creditCoinPack(uid, pack.id, sid, pack.cents);
          return json({ url: `/?coins=success&session=${encodeURIComponent(sid)}`, test: true });
        }
        let customer = user.stripeCustomerId;
        if (!customer) {
          customer = (await s.customers.create({ phone: user.phone, metadata: { uid } }, { idempotencyKey: `cust-${uid}` })).id;
          await eng.setStripe(uid, { customerId: customer });
        }
        const origin = siteOrigin(req);
        const meta = { uid, kind: 'coins', pack: pack.id };
        const session = await s.checkout.sessions.create({
          mode: 'payment',
          customer,
          client_reference_id: uid,
          metadata: meta,
          payment_intent_data: { metadata: meta, description: `RivalArcade ${pack.name}` },
          line_items: [
            {
              quantity: 1,
              price_data: {
                currency: 'usd',
                unit_amount: pack.cents,
                product_data: { name: `${pack.name} — ${pack.coins.toLocaleString('en-US')} Rival Coins${firstBonus ? ' (+50% first-purchase bonus)' : ''}`, description: 'Virtual coins for cosmetics and in-game items. Not redeemable for cash.' },
              },
            },
          ],
          success_url: `${origin}/?coins=success&session={CHECKOUT_SESSION_ID}`,
          cancel_url: `${origin}/?coins=cancelled`,
        });
        return json({ url: session.url });
      }
      case 'coinPackStatus': {
        const sid = str(args.session, 'session', 200);
        const p = await eng.store.get<{ uid: string; coins: number; pack: string; status: string; item: string | null }>(`purchases/${sid}`);
        if (p && p.uid !== uid) throw new AppError('not_found', 404);
        return json(p ? { status: p.status, coins: p.coins, pack: p.pack, item: p.item } : { status: 'pending' });
      }
      case 'coinPurchases':
        return json({ rows: await eng.coinPurchases(uid) });
      // ------------------------------------------------------------- cash (Stripe)
      case 'deposit': {
        const s = stripe();
        if (cash === 'off' || !s) throw new AppError('cash_disabled', 403);
        const cents = int(args.cents, 'amount');
        if (cents < 500 || cents > 50_000) throw new AppError('bad_amount');
        const { remaining, user } = await eng.depositAllowance(uid);
        if (user.selfExcludedUntil && user.selfExcludedUntil > Date.now()) throw new AppError('self_excluded', 403);
        if (!user.dob || !(await eng.me(uid))?.adult) throw new AppError('underage', 403);
        if (!cashOpts.country || !CONFIG.allowedCountries.includes(cashOpts.country) || !cashOpts.region || CONFIG.blockedRegions.includes(cashOpts.region)) throw new AppError('region_blocked', 403);
        if (cents > remaining) throw new AppError('deposit_limit', 403);
        let customer = user.stripeCustomerId;
        if (!customer) {
          customer = (await s.customers.create({ phone: user.phone, metadata: { uid } }, { idempotencyKey: `cust-${uid}` })).id;
          await eng.setStripe(uid, { customerId: customer });
        }
        const origin = siteOrigin(req);
        const session = await s.checkout.sessions.create({
          mode: 'payment',
          customer,
          client_reference_id: uid,
          metadata: { uid, kind: 'deposit' },
          payment_intent_data: { metadata: { uid, kind: 'deposit' } },
          line_items: [{ quantity: 1, price_data: { currency: 'usd', unit_amount: cents, product_data: { name: 'RivalArcade cash balance' } } }],
          success_url: `${origin}/?wallet=deposited`,
          cancel_url: `${origin}/?wallet=cancelled`,
        });
        return json({ url: session.url });
      }
      case 'kycStart': {
        const s = stripe();
        if (cash === 'off' || !s) throw new AppError('cash_disabled', 403);
        const v = await s.identity.verificationSessions.create({
          type: 'document',
          metadata: { uid },
          options: { document: { require_matching_selfie: true, require_live_capture: true, allowed_types: ['driving_license', 'id_card', 'passport'] } },
          return_url: `${siteOrigin(req)}/?wallet=kyc`,
        });
        await eng.setKyc(uid, 'pending', null);
        return json({ url: v.url });
      }
      case 'payoutsOnboard': {
        const s = stripe();
        if (cash === 'off' || !s) throw new AppError('cash_disabled', 403);
        const { user } = await eng.depositAllowance(uid);
        let account = user.stripeAccountId;
        if (!account) {
          account = (
            await s.accounts.create(
              { type: 'express', country: 'US', business_type: 'individual', capabilities: { transfers: { requested: true } }, metadata: { uid } },
              { idempotencyKey: `acct-${uid}` },
            )
          ).id;
          await eng.setStripe(uid, { accountId: account });
        }
        const origin = siteOrigin(req);
        const link = await s.accountLinks.create({ account, type: 'account_onboarding', refresh_url: `${origin}/?wallet=payouts`, return_url: `${origin}/?wallet=payouts` });
        return json({ url: link.url });
      }
      case 'withdraw': {
        const s = stripe();
        if (cash === 'off' || !s) throw new AppError('cash_disabled', 403);
        const cents = int(args.cents, 'amount');
        const id = await eng.requestWithdrawal(uid, cents);
        const { user } = await eng.depositAllowance(uid);
        try {
          const tr = await s.transfers.create({ amount: cents, currency: 'usd', destination: user.stripeAccountId!, metadata: { uid, withdrawal: id } }, { idempotencyKey: `wd-${id}` });
          await eng.finishWithdrawal(id, true, tr.id, null);
          return json({ ok: true, id });
        } catch (e) {
          await eng.finishWithdrawal(id, false, null, e instanceof Error ? e.message.slice(0, 200) : 'transfer_failed');
          throw new AppError('payout_failed', 502);
        }
      }

      case 'deleteAccount': {
        const confirm = typeof args.confirm === 'string' ? args.confirm : '';
        await new Social(eng).deleteAccount(uid, confirm, async (id) => {
          if (testBackend()) return;
          const { adminAuth } = await import('@/lib/server/firestore-store');
          await adminAuth().deleteUser(id);
        });
        return json({ ok: true });
      }

      // ------------------------------------------------------------- local test runs only
      case '__test': {
        if (!testBackend()) throw new AppError('unknown_fn', 404);
        if (args.credit) await eng.creditDeposit(uid, int(args.credit), `test-${Date.now()}-${Math.random()}`);
        if (args.advanceMs) clock().offset += int(args.advanceMs);
        if (args.coins)
          await eng.store.run(async (tx) => {
            const u = (await tx.get<UserDoc>(`users/${uid}`))!;
            post(tx, u, 'coins', int(args.coins), 'test', `${Date.now()}-${Math.random()}`, Date.now());
            putUser(tx, u, Date.now());
          });
        if (args.tick) await eng.tick();
        if (args.kyc) {
          await eng.setKyc(uid, 'verified', '1990-01-01');
          await eng.setStripe(uid, { accountId: 'acct_test', payoutsEnabled: true });
        }
        return json({ ok: true });
      }
    }
    throw new AppError('unknown_fn', 404);
  } catch (e) {
    return errorResponse(e);
  }
}
