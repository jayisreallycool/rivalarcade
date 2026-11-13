'use client';

import React from 'react';
import { CloudUpload, X, Sparkles } from 'lucide-react';
import { useUserStore, userStore } from '@/lib/user-store';
import { RivalCoin } from '@/components/brand/RivalCoin';
import { findItem } from '@/lib/cosmetics-catalog';

/** Guest-mode reminders: a strip under the header, a prompt after games, and the "saved" message after signing up. */

/** Thin strip shown on every screen while playing as a guest. */
export function GuestStrip() {
  const s = useUserStore();
  if (!s.guest || !s.canRegister || s.phase !== 'ready') return null;
  return (
    <div className="w-full bg-gradient-to-r from-cyan-500/15 via-cyan-500/10 to-amber-400/15 border-b border-cyan-400/20" data-testid="guest-strip">
      <div className="max-w-5xl mx-auto px-4 py-2 flex items-center gap-3">
        <CloudUpload className="w-4 h-4 text-cyan-300 shrink-0" />
        <p className="flex-1 text-[12px] leading-snug text-cyan-50">
          <b className="font-black">Playing as a guest.</b> Your progress is only on this device — create a free account to save it.
        </p>
        <button onClick={() => userStore.saveGuestProgress()} className="shrink-0 h-8 px-3 rounded-full bg-amber-400 text-black text-[12px] font-black" data-testid="guest-save">
          Save progress
        </button>
      </div>
    </div>
  );
}

function Sheet({ children, onClose, testId }: { children: React.ReactNode; onClose: () => void; testId: string }) {
  return (
    <div className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center p-3" role="dialog" aria-modal="true" data-testid={testId}>
      <button aria-label="Close" className="absolute inset-0 bg-black/70" onClick={onClose} />
      <div className="relative w-full max-w-sm rounded-3xl bg-[#11131b] border border-white/10 p-6 text-center shadow-2xl">
        <button onClick={onClose} aria-label="Close" className="absolute top-3 right-3 w-9 h-9 rounded-full hover:bg-white/10 flex items-center justify-center text-white/50">
          <X className="w-4 h-4" />
        </button>
        {children}
      </div>
    </div>
  );
}

/** After a guest's 1st and 3rd game, then every 5th: remind them what they'd lose. */
export function GuestNudge() {
  const s = useUserStore();
  if (!s.guest || !s.canRegister || !s.guestNudge || s.nudgeHeld > 0) return null;
  const items = s.inventory.filter((id) => !findItem(id)?.isUnlockedDefault).length;
  return (
    <Sheet onClose={() => userStore.dismissGuestNudge()} testId="guest-nudge">
      <div className="mx-auto w-14 h-14 rounded-2xl bg-cyan-400/15 flex items-center justify-center mb-3">
        <CloudUpload className="w-7 h-7 text-cyan-300" />
      </div>
      <h2 className="text-xl font-black text-white">Don’t lose your progress</h2>
      <p className="mt-1.5 text-sm text-slate-400">Guest progress lives only on this device. Clear your browser or switch phones and it’s gone.</p>
      <div className="mt-4 flex justify-center gap-3">
        <div className="rounded-2xl bg-white/5 px-4 py-2.5">
          <div className="flex items-center justify-center gap-1.5 text-lg font-black text-white tabular-nums">
            <RivalCoin size={20} /> {s.stats.coins.toLocaleString()}
          </div>
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Rival Coins</div>
        </div>
        <div className="rounded-2xl bg-white/5 px-4 py-2.5">
          <div className="text-lg font-black text-white tabular-nums">Lv {s.stats.level}</div>
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            {items} item{items === 1 ? '' : 's'}
          </div>
        </div>
      </div>
      <button onClick={() => userStore.saveGuestProgress()} className="mt-5 w-full h-12 rounded-2xl bg-amber-400 text-black font-black" data-testid="guest-nudge-save">
        Create free account
      </button>
      <button onClick={() => userStore.dismissGuestNudge()} className="mt-2 w-full h-10 text-sm font-bold text-slate-400" data-testid="guest-nudge-later">
        Keep playing as guest
      </button>
      <p className="mt-2 text-[11px] text-slate-500">New accounts keep up to 5,000 RC of guest coins and items, plus your season XP. You also unlock 1v1s, cups and leaderboards.</p>
    </Sheet>
  );
}

/** Once, right after signing up: what moved over from guest play. */
export function GuestCarried() {
  const s = useUserStore();
  const c = s.guestCarry;
  if (!c || s.guest) return null;
  const parts = [c.coins ? `${c.coins.toLocaleString()} RC` : null, c.items ? `${c.items} item${c.items === 1 ? '' : 's'}` : null, c.xp ? `${c.xp.toLocaleString()} XP` : null].filter(Boolean);
  return (
    <Sheet onClose={() => userStore.dismissGuestCarry()} testId="guest-carried">
      <div className="mx-auto w-14 h-14 rounded-2xl bg-emerald-400/15 flex items-center justify-center mb-3">
        <Sparkles className="w-7 h-7 text-emerald-300" />
      </div>
      <h2 className="text-xl font-black text-white">Progress saved</h2>
      <p className="mt-1.5 text-sm text-slate-300">
        Your guest progress is now on your account: <b className="text-white">{parts.join(' · ')}</b>.
      </p>
      <button onClick={() => userStore.dismissGuestCarry()} className="mt-5 w-full h-12 rounded-2xl bg-amber-400 text-black font-black">
        Let’s play
      </button>
    </Sheet>
  );
}

/** Inline card on a guest's results screen. */
export function GuestResultCard() {
  const s = useUserStore();
  if (!s.guest || !s.canRegister) return null;
  return (
    <div className="w-full mb-3 rounded-2xl bg-cyan-500/10 ring-1 ring-cyan-400/25 px-4 py-3 flex items-center gap-3 text-left" data-testid="guest-result-card">
      <CloudUpload className="w-5 h-5 text-cyan-300 shrink-0" />
      <p className="flex-1 text-[12px] leading-snug text-cyan-50">
        <b className="font-black">Keep these rewards.</b> Guest progress is only on this device.
      </p>
      <button onClick={() => userStore.saveGuestProgress()} className="shrink-0 h-8 px-3 rounded-full bg-amber-400 text-black text-[12px] font-black">
        Save
      </button>
    </div>
  );
}
