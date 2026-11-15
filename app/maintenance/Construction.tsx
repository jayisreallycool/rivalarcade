'use client';

import React, { useState } from 'react';
import { Lock, Loader2, Hammer, Swords, Trophy, Sparkles } from 'lucide-react';
import { RivalCoin } from '@/components/brand/RivalCoin';

/** Shown to everyone while the site is under construction. The owner unlocks it with the password. */
export default function Construction() {
  const [open, setOpen] = useState(false);
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const unlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch('/api/maintenance', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: pw }) });
      if (r.ok) {
        window.location.replace(window.location.pathname === '/maintenance' ? '/' : window.location.href);
        return;
      }
      setErr(r.status === 429 ? 'Too many tries. Wait 15 minutes.' : 'Wrong password.');
    } catch {
      setErr('Couldn’t reach the server.');
    }
    setBusy(false);
  };

  return (
    <main className="relative min-h-[100dvh] overflow-hidden flex flex-col items-center justify-center px-6 py-12 text-center" style={{ background: 'radial-gradient(120% 80% at 50% 0%, #2a1a05 0%, #0b0b10 55%, #050507 100%)' }} data-testid="construction">
      {/* Hazard stripes */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-3 opacity-80" style={{ background: 'repeating-linear-gradient(-45deg,#f5c542 0 18px,#111 18px 36px)' }} aria-hidden />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-3 opacity-80" style={{ background: 'repeating-linear-gradient(-45deg,#f5c542 0 18px,#111 18px 36px)' }} aria-hidden />
      <div className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-[38rem] h-[38rem] rounded-full bg-amber-400/10 blur-3xl" aria-hidden />

      <div className="relative">
        <div className="mx-auto w-24 h-24 rounded-3xl bg-gradient-to-b from-amber-300 to-amber-500 flex items-center justify-center shadow-[0_0_40px_rgba(251,191,36,0.45)] rotate-[-6deg]">
          <Hammer className="w-12 h-12 text-black" strokeWidth={2.5} />
        </div>
        <p className="mt-6 text-[11px] font-black tracking-[0.3em] text-amber-300">RIVALARCADE</p>
        <h1 className="mt-2 text-4xl sm:text-5xl text-white leading-none" style={{ fontFamily: "'Lilita One', system-ui" }}>
          Under construction
        </h1>
        <p className="mt-4 max-w-md mx-auto text-[15px] text-white/65 leading-relaxed">We’re building something big: 1v1 skill games, cups, crews and knockouts against real players. Check back soon.</p>

        <ul className="mt-7 grid grid-cols-3 gap-2 max-w-sm mx-auto text-[11px] font-bold text-white/60">
          {[
            [Swords, '1v1 duels'],
            [Trophy, 'Tournaments'],
            [Sparkles, 'Collect items'],
          ].map(([Icon, label]) => {
            const I = Icon as React.ElementType;
            return (
              <li key={label as string} className="rounded-2xl bg-white/[0.05] ring-1 ring-white/10 py-3 flex flex-col items-center gap-1.5">
                <I className="w-5 h-5 text-amber-300" />
                {label as string}
              </li>
            );
          })}
        </ul>

        <div className="mt-8 flex justify-center gap-1.5" aria-hidden>
          <RivalCoin size={26} detail="full" />
          <RivalCoin size={26} detail="full" className="ra-coin-spin" />
          <RivalCoin size={26} detail="full" />
        </div>
      </div>

      <div className="absolute bottom-8 inset-x-0 flex justify-center px-6">
        {!open ? (
          <button onClick={() => setOpen(true)} className="flex items-center gap-1.5 text-[11px] font-bold text-white/30 hover:text-white/60" data-testid="admin-unlock-open">
            <Lock className="w-3 h-3" /> Admin access
          </button>
        ) : (
          <form onSubmit={unlock} className="w-full max-w-xs flex gap-2" data-testid="admin-unlock">
            <input
              type="password"
              autoFocus
              autoComplete="current-password"
              value={pw}
              onChange={(e) => setPw(e.target.value)}
              placeholder="Password"
              aria-label="Admin password"
              className="flex-1 min-w-0 h-11 rounded-xl bg-white/[0.07] ring-1 ring-white/15 px-3 text-white outline-none focus:ring-amber-300/70"
              data-testid="admin-password"
            />
            <button disabled={busy || !pw} className="h-11 px-4 rounded-xl bg-amber-400 text-black font-black disabled:opacity-50 flex items-center gap-1.5">
              {busy && <Loader2 className="w-4 h-4 animate-spin" />} Enter
            </button>
          </form>
        )}
      </div>
      {err && (
        <p className="absolute bottom-24 inset-x-0 text-sm text-rose-300" role="alert" data-testid="admin-unlock-error">
          {err}
        </p>
      )}
    </main>
  );
}
