'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { userStore, useUserStore } from '@/lib/user-store';
import PushToggle from './PushToggle';
import { Bell, Swords, UserPlus, TrendingUp, Award, X, Loader2, Radio, ShieldAlert, Gift, Flame, Trophy } from 'lucide-react';

interface Note {
  id: string;
  type: string;
  title: string;
  body: string;
  at: number;
  read: boolean;
  ref?: string;
}
const ICON: Record<string, React.ReactNode> = {
  match: <Swords className="w-4 h-4 text-cyan-300" />,
  friend: <UserPlus className="w-4 h-4 text-emerald-300" />,
  rank: <TrendingUp className="w-4 h-4 text-[var(--ra-gold)]" />,
  level: <Award className="w-4 h-4 text-pink-300" />,
  challenge: <Swords className="w-4 h-4 text-[var(--ra-gold)]" />,
  room: <Radio className="w-4 h-4 text-rose-400" />,
  security: <ShieldAlert className="w-4 h-4 text-amber-300" />,
  spin: <Gift className="w-4 h-4 text-amber-300" />,
  streak: <Flame className="w-4 h-4 text-orange-400" />,
  cup: <Trophy className="w-4 h-4 text-amber-300" />,
  referral: <UserPlus className="w-4 h-4 text-emerald-300" />,
  clan: <UserPlus className="w-4 h-4 text-cyan-300" />,
  bracket: <Trophy className="w-4 h-4 text-cyan-300" />,
};
/** Reminder notes open the right screen (handled by the app shell's "ra:route" listener). */
const OPENS: Record<string, [string, string]> = { spin: ['/?open=spin', 'Spin'], streak: ['/?open=rewards', 'Claim'], cup: ['/?open=cups', 'Play'], bracket: ['/?open=knockout', 'View'], clan: ['/?open=crews', 'View'] };
const ago = (t: number, now: number) => {
  const m = Math.max(1, Math.round((now - t) / 60000));
  return m < 60 ? `${m}m` : m < 1440 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`;
};

/** Header bell + notification center (server-stored; polled every 60 s while open in the app). */
export default function NotificationBell() {
  const s = useUserStore();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<{ rows: Note[]; unread: number } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const load = useCallback(async () => {
    try {
      setData(await userStore.social<{ rows: Note[]; unread: number }>('notifications'));
      setNow(Date.now());
    } catch {
      /* offline: keep what we have */
    }
  }, []);
  useEffect(() => {
    if (s.guest || s.phase !== 'ready') return;
    void load();
    const t = setInterval(() => void load(), 60_000);
    return () => clearInterval(t);
  }, [s.guest, s.phase, load]);
  if (s.guest) return null;

  const openPanel = async () => {
    setOpen(true);
    await load();
  };
  const markAll = async () => {
    await userStore.social('notificationsRead', { ids: 'all' });
    await load();
  };
  const clear = async () => {
    await userStore.social('notificationsClear');
    await load();
  };

  return (
    <>
      <button onClick={openPanel} className="relative w-11 h-11 rounded-full bg-black/50 ring-1 ring-white/10 flex items-center justify-center text-white/80 hover:text-white" aria-label={`Notifications${data?.unread ? `, ${data.unread} unread` : ''}`} data-testid="bell">
        <Bell className="w-5 h-5" />
        {!!data?.unread && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-[10px] font-black text-white flex items-center justify-center ring-2 ring-[var(--ra-ink)]" data-testid="bell-count">
            {data.unread > 9 ? '9+' : data.unread}
          </span>
        )}
      </button>
      {open && (
        <div className="fixed inset-0 z-[90] bg-black/60" onClick={() => setOpen(false)}>
          <div className="absolute right-2 top-[calc(env(safe-area-inset-top)+64px)] w-[min(380px,calc(100vw-16px))] max-h-[70dvh] overflow-y-auto rounded-2xl bg-[#121217] border border-white/10 shadow-2xl" onClick={(e) => e.stopPropagation()} data-testid="notifications">
            <div className="sticky top-0 bg-[#121217] flex items-center justify-between px-4 py-3 border-b border-white/5">
              <span className="font-black text-white">Notifications</span>
              <span className="flex items-center gap-3 text-xs font-bold">
                <button onClick={markAll} className="text-white/60 hover:text-white" data-testid="notes-read">
                  Mark all read
                </button>
                <button onClick={clear} className="text-white/60 hover:text-white" data-testid="notes-clear">
                  Clear
                </button>
                <button onClick={() => setOpen(false)} aria-label="Close" className="text-white/60" data-testid="notes-close">
                  <X className="w-4 h-4" />
                </button>
              </span>
            </div>
            <PushToggle compact />
            {!data ? (
              <div className="py-8 flex justify-center">
                <Loader2 className="w-5 h-5 text-white/40 animate-spin" />
              </div>
            ) : data.rows.length === 0 ? (
              <p className="py-8 text-center text-sm text-white/45">You’re all caught up.</p>
            ) : (
              data.rows.map((n) => (
                <div key={n.id} className={`flex gap-3 px-4 py-3 border-b border-white/[0.04] ${n.read ? 'opacity-60' : ''}`} data-testid="note">
                  <span className="mt-0.5">{ICON[n.type] ?? <Bell className="w-4 h-4 text-white/50" />}</span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-black text-white">{n.title}</span>
                    <span className="block text-xs text-white/55">{n.body}</span>
                  </span>
                  {n.type === 'room' && n.ref && (
                    <button
                      onClick={() => {
                        setOpen(false);
                        window.dispatchEvent(new CustomEvent('ra:open-room', { detail: n.ref }));
                      }}
                      className="self-center h-7 px-3 rounded-full ra-gold-btn text-[11px] font-black shrink-0"
                      data-testid="note-join-room"
                    >
                      Join
                    </button>
                  )}
                  {OPENS[n.type] && (
                    <button
                      onClick={() => {
                        setOpen(false);
                        window.dispatchEvent(new CustomEvent('ra:route', { detail: OPENS[n.type][0] }));
                      }}
                      className="self-center h-7 px-3 rounded-full ra-gold-btn text-[11px] font-black shrink-0"
                      data-testid={`note-open-${n.type}`}
                    >
                      {OPENS[n.type][1]}
                    </button>
                  )}
                  <span className="text-[10px] text-white/35 shrink-0">{ago(n.at, now)}</span>
                  {!n.read && <span className="w-2 h-2 rounded-full bg-[var(--ra-gold)] mt-1.5 shrink-0" aria-label="unread" />}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </>
  );
}
