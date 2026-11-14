'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Gift, Copy, Share2, Check, UserPlus, X, Sparkles } from 'lucide-react';
import { userStore, useUserStore } from '@/lib/user-store';
import { inviteLink, pendingRef } from '@/lib/client/referral';
import { track } from '@/lib/client/insights';
import ItemImage from '@/components/items/ItemImage';
import { findItem } from '@/lib/cosmetics-catalog';

type Info = {
  code: string;
  invited: number;
  rewarded: number;
  friends: { username: string; status: 'pending' | 'rewarded'; games: number; at: number }[];
  rules: { welcome: number; inviter: number; games: number; allyAt: number; linkItem: string; allyItem: string };
};

/** "Invite friends" card (Profile → Friends): code, share link, progress, and the invite-only items. */
export default function InviteFriends() {
  const s = useUserStore();
  const [info, setInfo] = useState<Info | null>(null);
  const [copied, setCopied] = useState(false);
  const load = useCallback(async () => {
    try {
      setInfo(await userStore.social<Info>('referralInfo'));
    } catch {
      /* offline */
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data from the server
    if (!s.guest && s.phase === 'ready') void load();
  }, [s.guest, s.phase, load]);
  if (s.guest || !info) return null;

  const link = inviteLink(info.code);
  const text = `Play me on RivalArcade — 1v1 skill games. Sign up with my link for ${info.rules.welcome} free Rival Coins:`;
  const share = async () => {
    track('invite_share');
    try {
      if (navigator.share) return await navigator.share({ title: 'RivalArcade', text, url: link });
    } catch {
      return; // cancelled
    }
    await copy();
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${text} ${link}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard blocked */
    }
  };
  const link1 = findItem(info.rules.linkItem);
  const ally = findItem(info.rules.allyItem);
  const toAlly = Math.max(0, info.rules.allyAt - info.rewarded);

  return (
    <section className="mb-4 rounded-3xl overflow-hidden ring-1 ring-emerald-300/30 bg-gradient-to-br from-[#06281f] via-[#0d1a2b] to-[#1a1033]" data-testid="invite-card">
      <div className="p-4">
        <div className="flex items-center gap-2">
          <Gift className="w-5 h-5 text-emerald-300" />
          <h3 className="text-[15px] font-black text-white">Invite friends, get rewards</h3>
        </div>
        <p className="mt-1 text-[12.5px] text-white/65 leading-snug">
          Friends get <b className="text-white">{info.rules.welcome} RC</b> when they sign up with your link. When they’ve played {info.rules.games} games, you get <b className="text-white">{info.rules.inviter.toLocaleString('en-US')} RC</b> and you both unlock an invite-only banner.
        </p>
        <div className="mt-3 flex items-center gap-2">
          <div className="flex-1 min-w-0 h-11 rounded-xl bg-black/30 ring-1 ring-white/10 px-3 flex items-center justify-between">
            <span className="text-[11px] text-white/45 font-bold">YOUR CODE</span>
            <span className="font-black tracking-[0.2em] text-white tabular-nums" data-testid="invite-code">
              {info.code}
            </span>
          </div>
          <button onClick={copy} className="h-11 w-11 rounded-xl bg-white/10 flex items-center justify-center text-white" aria-label="Copy invite link" data-testid="invite-copy">
            {copied ? <Check className="w-5 h-5 text-emerald-300" /> : <Copy className="w-5 h-5" />}
          </button>
          <button onClick={share} className="h-11 px-4 rounded-xl bg-emerald-400 text-black font-black flex items-center gap-1.5" data-testid="invite-share">
            <Share2 className="w-4 h-4" /> Share
          </button>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          {[
            { it: link1, label: 'First friend', done: info.rewarded >= 1 },
            { it: ally, label: `${info.rules.allyAt} friends`, done: info.rewarded >= info.rules.allyAt },
          ].map(({ it, label, done }) =>
            it ? (
              <div key={it.id} className={`rounded-2xl p-2 flex items-center gap-2 ${done ? 'bg-emerald-400/15 ring-1 ring-emerald-300/40' : 'bg-white/[0.05]'}`}>
                <div className="w-11 h-11 shrink-0 rounded-xl overflow-hidden bg-black/30">
                  <ItemImage item={it} size="sm" badge={false} className="w-full h-full" />
                </div>
                <div className="min-w-0">
                  <div className="text-[12px] font-black text-white truncate">{it.name}</div>
                  <div className="text-[10.5px] text-white/50">{done ? 'Unlocked' : label}</div>
                </div>
              </div>
            ) : null,
          )}
        </div>
        <div className="mt-3 flex items-center justify-between text-[11.5px] text-white/55">
          <span>
            <b className="text-white">{info.invited}</b> joined · <b className="text-white">{info.rewarded}</b> rewarded
          </span>
          {toAlly > 0 && info.rewarded > 0 && <span>{toAlly} more for Ally Aegis</span>}
        </div>
        {info.friends.length > 0 && (
          <ul className="mt-2 divide-y divide-white/[0.06]" data-testid="invite-friends">
            {info.friends.slice(0, 8).map((f) => (
              <li key={f.username + f.at} className="py-1.5 flex items-center justify-between text-[12px]">
                <span className="text-white/85 font-bold flex items-center gap-1.5">
                  <UserPlus className="w-3.5 h-3.5 text-white/40" /> {f.username}
                </span>
                <span className={f.status === 'rewarded' ? 'text-emerald-300 font-black' : 'text-white/45'}>{f.status === 'rewarded' ? 'Rewarded ✓' : `${f.games}/${info.rules.games} games`}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

/** One-time sheet after signing up through a friend's link. */
export function InviteWelcome() {
  const s = useUserStore();
  const w = s.inviteWelcome;
  if (!w) return null;
  return (
    <div className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center p-3" role="dialog" aria-modal="true" data-testid="invite-welcome">
      <button aria-label="Close" className="absolute inset-0 bg-black/70" onClick={() => userStore.dismissInviteWelcome()} />
      <div className="relative w-full max-w-sm rounded-3xl bg-[#11131b] border border-white/10 p-6 text-center shadow-2xl">
        <button onClick={() => userStore.dismissInviteWelcome()} aria-label="Close" className="absolute top-3 right-3 w-9 h-9 rounded-full hover:bg-white/10 flex items-center justify-center text-white/50">
          <X className="w-4 h-4" />
        </button>
        <div className="mx-auto w-14 h-14 rounded-2xl bg-emerald-400/15 flex items-center justify-center mb-3">
          <Sparkles className="w-7 h-7 text-emerald-300" />
        </div>
        <h2 className="text-xl font-black text-white">+{w.coins} RC welcome bonus</h2>
        <p className="mt-1.5 text-sm text-slate-300">
          <b className="text-white">{w.inviter}</b> invited you. Play 3 games and you both unlock the invite-only <b className="text-white">Rival Link</b> banner.
        </p>
        <button onClick={() => userStore.dismissInviteWelcome()} className="mt-5 w-full h-12 rounded-2xl bg-emerald-400 text-black font-black">
          Let’s play
        </button>
      </div>
    </div>
  );
}

/** On the sign-in screen when the visitor came through an invite link. */
export function InviteBanner() {
  const [code] = useState(() => (typeof window === 'undefined' ? null : pendingRef()));
  if (!code) return null;
  return (
    <div className="mb-4 rounded-2xl bg-emerald-400/10 ring-1 ring-emerald-300/30 px-4 py-3 flex items-center gap-3 text-left" data-testid="invite-banner">
      <Gift className="w-5 h-5 text-emerald-300 shrink-0" />
      <p className="text-[12.5px] leading-snug text-emerald-50">
        <b className="font-black">A friend invited you.</b> Create your account to get 500 free Rival Coins.
      </p>
    </div>
  );
}
