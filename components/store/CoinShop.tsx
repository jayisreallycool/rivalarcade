'use client';

import { track as gaTrack } from '@/lib/client/analytics';

import React, { useEffect, useState } from 'react';
import { X, Loader2, Zap, Shield, Sparkles, Lock, Plus, Bitcoin } from 'lucide-react';
import { userStore, useUserStore, errorText, ApiError } from '@/lib/user-store';
import { COIN_PACKS, FIRST_BONUS_PCT, usd, type CoinPack } from '@/lib/coin-packs';
import { RivalCoin } from '@/components/brand/RivalCoin';
import ItemImage from '@/components/items/ItemImage';
import { findItem } from '@/lib/cosmetics-catalog';
import { track } from '@/lib/client/insights';

/** Opens the coin shop from anywhere. `need` = coins the player is short (highlights the pack that covers it). */
export const openCoinShop = (need?: number) => window.dispatchEvent(new CustomEvent('ra:open-coins', { detail: typeof need === 'number' ? need : null }));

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
  const [btcOff, setBtcOff] = useState(false);
  const [done, setDone] = useState<{ coins: number; item: string | null } | 'pending' | null>(null);
  const firstBonus = s.firstPackBonus;
  const [need, setNeed] = useState<number | null>(null);

  useEffect(() => {
    const go = (e: Event) => {
      setNeed((e as CustomEvent<number | null>).detail ?? null);
      setOpen(true);
      track('shop_open');
    };
    window.addEventListener('ra:open-coins', go);
    return () => window.removeEventListener('ra:open-coins', go);
  }, []);

  // Back from Stripe Checkout (or Coinbase for Bitcoin): wait for the payment to be confirmed, then celebrate.
  useEffect(() => {
    if (s.phase !== 'ready') return;
    const q = new URLSearchParams(window.location.search);
    const state = q.get('coins');
    if (!state) return;
    let session = q.get('session');
    // Bitcoin returns carry no session id in the URL — the charge id was stashed before redirect.
    if (!session) {
      try {
        session = sessionStorage.getItem('ra_btc_charge');
        sessionStorage.removeItem('ra_btc_charge');
      } catch {
        session = null;
      }
    }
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
          gaTrack('purchase', { transaction_id: session, currency: 'USD', items: [{ item_name: 'Rival Coins', quantity: r.coins ?? 0 }] });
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

  const buy = async (p: CoinPack) => {
    if (busy) return;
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

  /** Same packs, paid with Bitcoin via Coinbase Commerce. Coins arrive on the same webhook credit. */
  const buyBtc = async (p: CoinPack) => {
    if (busy) return;
    setBusy(`btc:${p.id}`);
    setErr(null);
    try {
      const token = await userStore.authToken();
      if (!token) throw new ApiError('signed_out', 401);
      const res = await fetch('/api/btc/checkout', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ packId: p.id }),
      });
      const body = (await res.json().catch(() => ({}))) as { url?: string; charge?: string; error?: string };
      // BTC isn't set up on the server yet: hide the option rather than error the whole shop.
      if (res.status === 503 && body.error === 'not_configured') {
        setBtcOff(true);
        setBusy(null);
        return;
      }
      if (!res.ok || !body.url) throw new ApiError(body.error ?? 'server_error', res.status);
      try {
        if (body.charge) sessionStorage.setItem('ra_btc_charge', body.charge);
      } catch {
        /* the coins still arrive; only the confirmation poll needs the id */
      }
      window.location.assign(body.url);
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
        {need !== null && need > 0 && (
          <p className="mt-2 text-[12.5px] font-bold text-amber-200" data-testid="coin-need">
            You need {need.toLocaleString()} more RC for that item.
          </p>
        )}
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
              const covers = need !== null && need > 0 && COIN_PACKS.find((x) => x.coins + (firstBonus ? Math.round((x.coins * FIRST_BONUS_PCT) / 100) : 0) >= need)?.id === p.id;
              return (
                <div
                  key={p.id}
                  onClick={() => buy(p)}
                  className={`relative w-full text-left rounded-2xl p-3 flex items-center gap-3 ring-1 transition active:scale-[0.99] cursor-pointer ${busy ? 'opacity-60 pointer-events-none' : ''} ${covers ? 'ring-2 ring-emerald-300 bg-emerald-400/10' : i === COIN_PACKS.length - 1 ? 'ring-fuchsia-400/50 bg-gradient-to-r from-fuchsia-500/15 to-amber-400/10' : 'ring-white/10 bg-white/[0.04] hover:ring-amber-300/50'}`}
                  data-testid={`pack-${p.id}`}
                >
                  {covers ? (
                    <span className="absolute -top-2 right-3 rounded-full bg-emerald-300 text-black text-[10px] font-black px-2 py-0.5">GETS YOU THAT ITEM</span>
                  ) : (
                    p.tag && <span className="absolute -top-2 right-3 rounded-full bg-amber-400 text-black text-[10px] font-black px-2 py-0.5">{p.tag.toUpperCase()}</span>
                  )}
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
                  <div className="shrink-0 flex flex-col items-stretch gap-1.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        buy(p);
                      }}
                      aria-label={`Buy ${p.name} with card`}
                      className="h-10 min-w-[4.5rem] px-3 rounded-xl bg-amber-400 text-black font-black flex items-center justify-center"
                      data-testid={`pack-${p.id}-card`}
                    >
                      {busy === p.id ? <Loader2 className="w-4 h-4 animate-spin" /> : usd(p.cents)}
                    </button>
                    {!btcOff && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          buyBtc(p);
                        }}
                        aria-label={`Buy ${p.name} with Bitcoin`}
                        className="h-8 min-w-[4.5rem] px-3 rounded-xl bg-[#f7931a]/15 ring-1 ring-[#f7931a]/40 text-[#f7b955] text-[11px] font-black flex items-center justify-center gap-1"
                        data-testid={`pack-${p.id}-btc`}
                      >
                        {busy === `btc:${p.id}` ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <>
                            <Bitcoin className="w-3.5 h-3.5" /> BTC
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </div>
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
          Secure checkout by Stripe{btcOff ? '' : ', or pay with Bitcoin via Coinbase'}. Rival Coins are a virtual currency for items in RivalArcade only: they can’t be cashed out, sold or transferred, and purchases are final except where the law requires otherwise. Spending limit: {usd(50_000)} a day. Players under 18 need a parent’s permission and are limited to {usd(5_000)} every 30 days.
        </p>
      </div>
    </div>
  );
}

/** Glowing "+" next to the header coin balance; shows a "+50%" flag until the first purchase. */
export function AddCoinsButton({ className = '' }: { className?: string }) {
  const s = useUserStore();
  return (
    <button onClick={() => openCoinShop()} aria-label="Get more Rival Coins" className={`relative h-9 pl-2 pr-2.5 rounded-full bg-gradient-to-b from-amber-300 to-amber-500 text-black flex items-center gap-1 font-black text-[12px] shadow-[0_0_18px_rgba(251,191,36,0.55)] ra-coin-cta ${className}`} data-testid="add-coins">
      <Plus className="w-4 h-4" strokeWidth={3.5} />
      <span className="hidden min-[400px]:inline">GET</span>
      {s.firstPackBonus && <span className="absolute -top-2 -right-1.5 rounded-full bg-emerald-400 text-black text-[9px] font-black px-1 leading-[14px] ring-2 ring-[#0b0b10]">+50%</span>}
    </button>
  );
}

/**
 * Big coin-shop promo card (Store tab and lobby). On the lobby it can be dismissed for 3 days.
 */
export function CoinShopBanner({ dismissible = false }: { dismissible?: boolean }) {
  const s = useUserStore();
  const [hidden, setHidden] = useState(() => {
    if (!dismissible || typeof window === 'undefined') return false;
    try {
      return Number(localStorage.getItem('ra_coinpromo_hide') ?? 0) > Date.now();
    } catch {
      return false;
    }
  });
  if (s.guest || s.phase !== 'ready' || hidden) return null;
  const hide = () => {
    try {
      localStorage.setItem('ra_coinpromo_hide', String(Date.now() + 3 * 86_400_000));
    } catch {
      /* ignore */
    }
    setHidden(true);
  };
  return (
    <div className="relative">
      <button
        onClick={() => openCoinShop()}
        className="relative w-full overflow-hidden rounded-3xl p-4 pr-3 flex items-center gap-3 text-left ring-1 ring-amber-300/50 active:scale-[0.99] transition"
        style={{ background: 'radial-gradient(120% 140% at 0% 0%, #7a4b06 0%, #2a1704 45%, #0f0b06 100%)' }}
        data-testid="coin-banner"
      >
        <span className="pointer-events-none absolute -right-8 -top-10 w-40 h-40 rounded-full bg-amber-400/20 blur-2xl" aria-hidden />
        <span className="relative w-20 h-16 shrink-0" aria-hidden>
          <span className="absolute left-0 bottom-0">
            <RivalCoin size={40} detail="full" />
          </span>
          <span className="absolute left-6 bottom-3">
            <RivalCoin size={44} detail="full" className="ra-coin-spin" />
          </span>
          <span className="absolute left-11 bottom-0">
            <RivalCoin size={36} detail="full" />
          </span>
        </span>
        <span className="relative flex-1 min-w-0">
          <span className="block text-[11px] font-black tracking-[0.18em] text-amber-300">COIN SHOP</span>
          <span className="block text-[17px] leading-tight font-black text-white">{s.firstPackBonus ? `+${FIRST_BONUS_PCT}% coins on your first pack` : 'Stock up on Rival Coins'}</span>
          <span className="block text-[12px] text-white/60">Packs from $0.99 · up to 140,000 RC</span>
        </span>
        <span className="relative shrink-0 h-10 px-4 rounded-xl bg-amber-400 text-black font-black flex items-center text-sm">Shop</span>
      </button>
      {dismissible && (
        <button onClick={hide} aria-label="Hide for now" className="absolute top-2 right-2 w-6 h-6 rounded-full bg-black/40 text-white/50 flex items-center justify-center">
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}
