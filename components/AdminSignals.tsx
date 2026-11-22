'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { ShieldAlert, MessageSquare, Ban } from 'lucide-react';
import { useUserStore, userStore } from '@/lib/user-store';
import type { AdminSignal } from '@/lib/client/presence';

/**
 * What admins send to a player's screen (Admin → Live players), delivered by the presence
 * heartbeat (lib/client/presence.ts):
 *   - kick:    a full-screen notice over everything (games included); OK reloads the app
 *   - ban:     the same, then signs out
 *   - message: a dismissable note from the team
 * Also blocks the app while the signed-in account is suspended (with the reason and end time).
 */
export default function AdminSignals() {
  const st = useUserStore();
  const [kick, setKick] = useState<AdminSignal | null>(null);
  const [msgs, setMsgs] = useState<AdminSignal[]>([]);

  useEffect(() => {
    const onKick = (e: Event) => setKick((e as CustomEvent<AdminSignal>).detail);
    const onMsg = (e: Event) => setMsgs((m) => [...m, (e as CustomEvent<AdminSignal>).detail].slice(-3));
    window.addEventListener('ra-kick', onKick);
    window.addEventListener('ra-admin-msg', onMsg);
    return () => {
      window.removeEventListener('ra-kick', onKick);
      window.removeEventListener('ra-admin-msg', onMsg);
    };
  }, []);

  const suspended = !st.guest && st.account?.suspended;
  const leave = async (signOut: boolean) => {
    if (signOut) await userStore.signOut().catch(() => {});
    window.location.replace('/');
  };

  if (kick) {
    return (
      <Shade testId="kicked">
        <div className="mx-auto w-14 h-14 rounded-2xl bg-rose-500/15 flex items-center justify-center">{kick.ban ? <Ban className="w-7 h-7 text-rose-300" /> : <ShieldAlert className="w-7 h-7 text-rose-300" />}</div>
        <h2 className="text-xl font-black text-white">{kick.ban ? 'Account suspended' : 'You were disconnected'}</h2>
        <p className="text-sm text-white/65">{kick.ban ? 'A moderator suspended this account.' : 'A moderator removed you from this session.'}</p>
        {kick.reason && <p className="text-sm text-white/85 rounded-xl bg-white/[0.06] px-3 py-2">Reason: {kick.reason}</p>}
        <button onClick={() => void leave(!!kick.ban)} className="w-full h-12 rounded-2xl bg-white text-black font-black" data-testid="kicked-ok">
          OK
        </button>
      </Shade>
    );
  }
  if (suspended) {
    return (
      <Shade testId="suspended">
        <div className="mx-auto w-14 h-14 rounded-2xl bg-rose-500/15 flex items-center justify-center">
          <Ban className="w-7 h-7 text-rose-300" />
        </div>
        <h2 className="text-xl font-black text-white">Account suspended</h2>
        {suspended.reason && <p className="text-sm text-white/85 rounded-xl bg-white/[0.06] px-3 py-2">Reason: {suspended.reason}</p>}
        <p className="text-sm text-white/60">{suspended.until ? `Ends ${new Date(suspended.until).toLocaleString()}.` : 'Contact support if you think this is a mistake.'}</p>
        <div className="flex gap-2">
          <Link href="/contact" className="flex-1 h-12 rounded-2xl bg-white/10 text-white font-black flex items-center justify-center">
            Contact support
          </Link>
          <button onClick={() => void leave(true)} className="flex-1 h-12 rounded-2xl bg-white text-black font-black">
            Sign out
          </button>
        </div>
      </Shade>
    );
  }
  if (!msgs.length) return null;
  const m = msgs[0];
  return (
    <div className="fixed inset-x-0 top-[calc(env(safe-area-inset-top)+12px)] z-[9998] flex justify-center px-4 pointer-events-none" role="alert" data-testid="admin-msg">
      <div className="pointer-events-auto w-full max-w-md rounded-2xl border border-[var(--ra-gold)]/40 bg-[#14161f]/95 backdrop-blur-xl shadow-2xl p-4 space-y-2.5">
        <div className="flex items-center gap-2 text-[11px] font-black uppercase tracking-[0.16em] text-[var(--ra-gold)]">
          <MessageSquare className="w-4 h-4" /> Message from the RivalArcade team
        </div>
        <p className="text-[15px] font-bold text-white whitespace-pre-wrap break-words">{m.reason}</p>
        <button onClick={() => setMsgs((x) => x.slice(1))} className="w-full h-10 rounded-xl bg-white text-black text-sm font-black" data-testid="admin-msg-ok">
          Got it
        </button>
      </div>
    </div>
  );
}

function Shade({ children, testId }: { children: React.ReactNode; testId: string }) {
  return (
    <div className="fixed inset-0 z-[9999] bg-black/85 backdrop-blur-md flex items-center justify-center p-6" role="alertdialog" aria-modal="true" data-testid={testId}>
      <div className="w-full max-w-sm rounded-3xl border border-white/10 bg-[#11131b] p-6 text-center space-y-3.5 shadow-2xl">{children}</div>
    </div>
  );
}
