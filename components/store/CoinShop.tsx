'use client';

import React, { useEffect, useState } from 'react';
import { X, Loader2, Zap, Shield, Sparkles, Lock, Plus } from 'lucide-react';
import { userStore, useUserStore, errorText } from '@/lib/user-store';
import { COIN_PACKS, FIRST_BONUS_PCT, usd, type CoinPack } from '@/lib/coin-packs';
import { RivalCoin } from '@/components/brand/RivalCoin';
import ItemImage from '@/components/items/ItemImage';
import { findItem } from '@/lib/cosmetics-catalog';
import { track } from '@/lib/client/insights';

/** Opens the coin shop from anywhere (header balance, Store tab). */
export const openCoinShop = () => window.dispatchEvent(new Event('ra:open-coins'));

const STACKS = [1, 2, 3, 4, 5];

function PackArt({ i }: { i: number }) {
  // A pile of coins that grows with the pack.
  const n = STACKS[i];
  return (
    <div className="relative h-14 w-16 shrink-0" aria-hidden>
      {Array.from({ length: n }).map((_, k) => (
        <span key={k} className="absolute" style={{ left: 4 + ((k * 13) % 34), bottom: 2 + Math.floor(k / 3) * 12 + (k % 2) * 4 }}>
          <RivalCoin size={26 + i * 2} detail="full" />
        </span>
      ))}
    </div>
  );
}

function Extras({ p }: { p: CoinPack }) {
  const item = p.item ? findItem(p.item) : null;
  return (
    <ul className="mt-1 space-y-0.5 text-[11px] text-white/60">
      {p.boosts?.map((b) => (
        <li key={b.kind} className="flex items-center gap-1">
          <Zap className="w-3 h-3 text-amber-300" /> 2× {b.kind === 'xp2x' ? 'XP' : 'Coins'} for {b.hours} h
        </li>
      ))}
      {p.shields ? (
        <li className="flex items-center gap-1">
          <Shield className="w-3 h-3 text-cyan-300" /> {p.shields} Streak Shields
        </li>
      ) : null}
      {item && (
        <li className="flex items-center gap-1">
          <Sparkles className="w-3 h-3 text-fuchsia-300" /> Exclusive {item.name} banner
        </li>
      )}
    </ul>
  );
}

/** Real-money coin packs (Stripe Checkout) + the confirmation after paying. */
export default function CoinShop() {
  const s = useUserStore();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<{ coins: number; item: string | null } | 'pending' | null>(null);
  const [firstBonus, setFirstBonus] = useState(true);

  useEffect(() => {
    const go = () => {
      setOpen(true);
      track('shop_open');
    };
    window.addEventListener('ra:open-coins', go);
    return () => window.removeEventListener('ra:open-coins', go);
  }, []);

  // Back from Stripe Checkout: wait for the payment to be confirmed, then celebrate.
  useEffect(() => {
    if (s.phase !== 'ready') return;
    const q = new URLSearchParams(window.location.search);
    const state = q.get('coins');
    if (!state) return;
    const session = q.get('session');
    window.history.replaceState(null, '', window.location.pathname);
    if (state !== 'success' || !session) return;
    let tries = 0;
    let live = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reflects the checkout return in the URL
    setDone('pending');
    const poll = async () => {
      if (!live) return;
      try {
        const r = await userStore.call<{ status: string; coins?: number; item?: string | null }>('coinPackStatus', { session });
        if (r.status === 'paid') {
          setDone({ coins: r.coins ?? 0, item: r.item ?? null });
          void userStore.refresh();
          return;
        }
      } catch {
        /* keep trying */
      }
      if (++tries < 30) setTimeout(poll, 2000);
    };
    void poll();
    return () => {
      live = false;
    };
  }, [s.phase]);

  useEffect(() => {
    if (!open || s.guest) return;
    void userStore
      .call<{ rows: unknown[] }>('coinPurchases')
      .then((r) => setFirstBonus(r.rows.length === 0))
      .catch(() => {});
  }, [open, s.guest]);

  const buy = async (p: CoinPack) => {
    setBusy(p.id);
    setErr(null);
    try {
      const r = await userStore.call<{ url: string }>('buyCoins', { packId: p.id });
      window.location.assign(r.url);
    } catch (e) {
      setErr(errorText(e));
      setBusy(null);
    }
  };

  if (done)
    return (
      <div className="fixed inset-0 z-[90] flex items-center justify-center p-4" role="dialog" aria-modal="true" data-testid="coins-done">
        <button aria-label="Close" className="absolute inset-0 bg-black/75" onClick={() => done !== 'pending' && setDone(null)} />
        <div className="relative w-full max-w-sm rounded-3xl bg-gradient-to-b from-[#2a1d05] to-[#0d0f18] border border-amber-300/30 p-6 text-center">
          {done === 'pending' ? (
            <>
              <Loader2 className="mx-auto w-10 h-10 text-amber-300 animate-spin" />
              <h2 className="mt-3 text-lg font-black text-white">Confirming your payment…</h2>
              <p className="mt-1 text-sm text-white/60">This usually takes a few seconds. Your coins arrive automatically even if you close this.</p>
              <button onClick={() => setDone(null)} className="mt-4 text-sm font-bold text-white/50">
                Close
              </button>
            </>
          ) : (
            <>
              <div className="mx-auto w-fit">
                <RivalCoin size={72} detail="full" className="ra-coin-spin" />
              </div>
              <h2 className="mt-3 text-2xl font-black text-white" data-testid="coins-done-amount">
                +{done.coins.toLocaleString()} RC
              </h2>
              <p className="mt-1 text-sm text-white/65">Added to your balance. Thanks for supporting RivalArcade!</p>
              {done.item && findItem(done.item) && (
                <div className="mt-3 flex items-center gap-3 rounded-2xl bg-white/[0.05] p-2 text-left">
                  <div className="w-12 h-12 rounded-xl overflow-hidden">
                    <ItemImage item={findItem(done.item)!} size="sm" badge={false} className="w-full h-full" />
                  </div>
                  <div className="text-sm">
                    <div className="font-black text-white">{findItem(done.item)!.name}</div>
                    <div className="text-white/50 text-xs">Exclusive banner unlocked</div>
                  </div>
                </div>
              )}
              <button onClick={() => setDone(null)} className="mt-5 w-full h-12 rounded-2xl bg-amber-400 text-black font-black">
                Go shopping
              </button>
            </>
          )}
        </div>
      </div>
    );
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center sm:p-4" role="dialog" aria-modal="true" aria-label="Get Rival Coins" data-testid="coin-shop">
      <button aria-label="Close" className="absolute inset-0 bg-black/75" onClick={() => setOpen(false)} />
      <div className="relative w-full max-w-md max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-[#0f1119] border border-white/10 p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
        <button onClick={() => setOpen(false)} aria-label="Close" className="absolute top-3 right-3 w-9 h-9 rounded-full hover:bg-white/10 flex items-center justify-center text-white/60">
          <X className="w-5 h-5" />
        </button>
        <h2 className="text-xl font-black text-white flex items-center gap-2">
          <RivalCoin size={28} detail="full" /> Get Rival Coins
        </h2>
        <p className="mt-1 text-[12.5px] text-white/55">Spend coins on outfits, trails, banners, emotes and other items. You have {s.stats.coins.toLocaleString()} RC.</p>
        {firstBonus && !s.guest && (
          <div className="mt-3 rounded-xl bg-emerald-400/10 ring-1 ring-emerald-300/30 px-3 py-2 text-[12px] text-emerald-100" data-testid="first-bonus">
            <b className="font-black">First purchase: +{FIRST_BONUS_PCT}% coins</b> on any pack.
          </div>
        )}

        {s.guest ? (
          <div className="mt-4 rounded-2xl bg-white/[0.04] p-4 text-sm text-white/65 flex gap-3">
            <Lock className="w-5 h-5 shrink-0 text-white/40" />
            <div>
              Create a free account to buy coins, so your purchases are saved to you.
              {s.canRegister && (
                <button onClick={() => userStore.saveGuestProgress()} className="mt-2 block h-10 px-4 rounded-xl bg-amber-400 text-black font-black">
                  Create account
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="mt-4 space-y-2.5">
            {COIN_PACKS.map((p, i) => {
              const bonus = firstBonus ? Math.round((p.coins * FIRST_BONUS_PCT) / 100) : 0;
              return (
                <button
                  key={p.id}
                  onClick={() => buy(p)}
                  disabled={!!busy}
                  className={`relative w-full text-left rounded-2xl p-3 flex items-center gap-3 ring-1 transition active:scale-[0.99] disabled:opacity-60 ${i === COIN_PACKS.length - 1 ? 'ring-fuchsia-400/50 bg-gradient-to-r from-fuchsia-500/15 to-amber-400/10' : 'ring-white/10 bg-white/[0.04] hover:ring-amber-300/50'}`}
                  data-testid={`pack-${p.id}`}
                >
                  {p.tag && <span className="absolute -top-2 right-3 rounded-full bg-amber-400 text-black text-[10px] font-black px-2 py-0.5">{p.tag.toUpperCase()}</span>}
                  <PackArt i={i} />
                  <div className="flex-1 min-w-0">
                    <div className="text-[11px] font-bold text-white/50">{p.name}</div>
                    <div className="text-lg font-black text-white tabular-nums leading-tight">
                      {p.coins.toLocaleString()} RC
                      {bonus > 0 && <span className="ml-1 text-[12px] text-emerald-300">+{bonus.toLocaleString()}</span>}
                    </div>
                    {p.bonusPct > 0 && <div className="text-[10.5px] font-black text-amber-300">+{p.bonusPct}% extra coins</div>}
                    <Extras p={p} />
                  </div>
                  <span className="shrink-0 h-10 min-w-[4.5rem] px-3 rounded-xl bg-amber-400 text-black font-black flex items-center justify-center">{busy === p.id ? <Loader2 className="w-4 h-4 animate-spin" /> : usd(p.cents)}</span>
                </button>
              );
            })}
          </div>
        )}
        {err && (
          <p className="mt-3 text-sm text-rose-300" role="alert">
            {err}
          </p>
        )}
        <p className="mt-4 text-[10.5px] leading-relaxed text-white/40">
          Secure checkout by Stripe. Rival Coins are a virtual currency for items in RivalArcade only: they can’t be cashed out, sold or transferred, and purchases are final except where the law requires otherwise. Spending limit: {usd(50_000)} a day. Players under 18 need a parent’s permission and are limited to {usd(5_000)} every 30 days.
        </p>
      </div>
    </div>
  );
}

/** Small "+" button next to a coin balance that opens the coin shop. */
export function AddCoinsButton({ className = '' }: { className?: string }) {
  return (
    <button onClick={openCoinShop} aria-label="Get more Rival Coins" className={`w-7 h-7 rounded-full bg-amber-400 text-black flex items-center justify-center ${className}`} data-testid="add-coins">
      <Plus className="w-4 h-4" strokeWidth={3} />
    </button>
  );
}

