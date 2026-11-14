'use client';

import React, { useCallback, useEffect, useState } from 'react';
import InviteFriends from './InviteFriends';
import ActivityFeed from './ActivityFeed';
import { userStore, useUserStore, errorText } from '@/lib/user-store';
import AvatarView from '@/components/avatar/AvatarView';
import { RankPill } from '@/components/brand/RankBadge';
import { Empty } from '@/components/leaderboards/LeaderboardView';
import { Search, UserPlus, Check, X, Loader2, Ban, Flag, UserMinus, Swords } from 'lucide-react';
import PlayerSheet from '@/components/social/PlayerSheet';
import ChallengeInbox from '@/components/social/ChallengeInbox';
import type { AvatarConfig } from '@/lib/avatar-types';

interface Player {
  uid: string;
  username: string;
  avatar: AvatarConfig;
  tier: string;
  level: number;
  wins: number;
  losses: number;
  online: boolean;
  status?: 'pending_out' | 'pending_in' | 'friends' | 'blocked';
}
const REASONS = [
  ['cheating', 'Cheating'],
  ['harassment', 'Harassment'],
  ['exploit', 'Exploiting a bug'],
  ['spam', 'Spam'],
  ['suspicious_result', 'Suspicious result'],
  ['other', 'Something else'],
] as const;

/** Find players, manage friend requests, block and report. Everything is enforced server-side. */
export default function FriendsView() {
  const s = useUserStore();
  const [list, setList] = useState<Player[] | null>(null);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Player[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [reporting, setReporting] = useState<Player | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const flash = (m: string) => {
    setToast(m);
    setTimeout(() => setToast(null), 2500);
  };
  const load = useCallback(async () => {
    try {
      setList((await userStore.social<{ rows: Player[] }>('friends')).rows);
    } catch (e) {
      flash(errorText(e));
      setList([]);
    }
  }, []);
  useEffect(() => {
    if (s.guest) return;
    void load();
    // Keep requests and online dots fresh while the screen is open.
    const t = setInterval(() => document.visibilityState === 'visible' && void load(), 20_000);
    const onShow = () => document.visibilityState === 'visible' && void load();
    document.addEventListener('visibilitychange', onShow);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onShow);
    };
  }, [s.guest, load]);
  useEffect(() => {
    if (q.trim().length < 2 || s.guest) return setFound([]);
    const t = setTimeout(() => {
      void userStore
        .social<{ rows: Player[] }>('searchPlayers', { q })
        .then((r) => setFound(r.rows))
        .catch(() => setFound([]));
    }, 250);
    return () => clearTimeout(t);
  }, [q, s.guest]);

  const act = async (key: string, fn: string, args: Record<string, unknown>, done: string) => {
    setBusy(key);
    try {
      await userStore.social(fn, args);
      flash(done);
      await load();
      await userStore.refresh();
    } catch (e) {
      flash(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  if (s.guest) return <Empty text="Sign in to add friends, see who's online and compare ranks." />;
  const by = (st: Player['status']) => (list ?? []).filter((p) => p.status === st);
  const statusOf = (uid: string) => list?.find((p) => p.uid === uid)?.status;

  const Row = ({ p, children }: { p: Player; children: React.ReactNode }) => (
    <div className="flex items-center gap-3 py-2.5" data-testid={`player-${p.username}`}>
      <div className="relative">
        <AvatarView avatar={p.avatar} size={40} />
        {p.online && <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-400 ring-2 ring-[#16161c]" aria-label="online" />}
      </div>
      <button onClick={() => setOpen(p.uid)} className="flex-1 min-w-0 text-left" data-testid={`open-${p.username}`}>
        <div className="text-sm font-black text-white truncate">{p.username}</div>
        <div className="flex items-center gap-2 text-[11px] text-white/45">
          <RankPill tier={p.tier} className="!text-[10px]" /> Lv {p.level} · {p.wins}W {p.losses}L
        </div>
      </button>
      <div className="flex items-center gap-1.5">{children}</div>
    </div>
  );
  const Btn = ({ onClick, label, icon, gold = false, id }: { onClick: () => void; label: string; icon: React.ReactNode; gold?: boolean; id: string }) => (
    <button onClick={onClick} disabled={busy === id} aria-label={label} title={label} data-testid={id} className={`h-9 ${gold ? 'px-3 ra-gold-btn' : 'w-9 bg-white/[0.06] text-white/70 hover:text-white'} rounded-full text-xs font-black flex items-center justify-center gap-1`}>
      {busy === id ? <Loader2 className="w-4 h-4 animate-spin" /> : icon}
      {gold && label}
    </button>
  );

  return (
    <div className="w-full max-w-3xl mx-auto px-4 pb-8 space-y-5" data-testid="friends">
      <InviteFriends />
      {toast && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-[80] ra-gold-btn font-black px-4 py-2 rounded-full text-sm" role="status">
          {toast}
        </div>
      )}
      <ChallengeInbox />
      <ActivityFeed />
      {open && (
        <PlayerSheet
          uid={open}
          onClose={() => {
            setOpen(null);
            void load();
          }}
        />
      )}
      <div className="ra-panel rounded-2xl p-3">
        <label className="flex items-center gap-2">
          <Search className="w-4 h-4 text-white/40" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find players by username" className="flex-1 bg-transparent outline-none text-white text-sm h-9" data-testid="player-search" maxLength={16} />
        </label>
        {found.length > 0 && (
          <div className="divide-y divide-white/5 border-t border-white/5 mt-1">
            {found.map((p) => {
              const st = statusOf(p.uid);
              return (
                <Row key={p.uid} p={p}>
                  {st === 'friends' ? (
                    <span className="text-xs font-black text-emerald-300">Friends</span>
                  ) : st === 'pending_out' ? (
                    <span className="text-xs font-bold text-white/50">Requested</span>
                  ) : st === 'blocked' ? (
                    <span className="text-xs font-bold text-white/50">Blocked</span>
                  ) : (
                    <Btn id={`add-${p.username}`} gold label="Add" icon={<UserPlus className="w-4 h-4" />} onClick={() => act(`add-${p.username}`, 'friendRequest', { uid: p.uid }, `Request sent to ${p.username}`)} />
                  )}
                </Row>
              );
            })}
          </div>
        )}
        {q.trim().length >= 2 && found.length === 0 && <p className="text-xs text-white/40 px-1 pt-1">No players match “{q}”.</p>}
      </div>

      {list === null ? (
        <div className="py-8 flex justify-center">
          <Loader2 className="w-6 h-6 text-white/40 animate-spin" />
        </div>
      ) : (
        <>
          {by('pending_in').length > 0 && (
            <Section title={`Requests (${by('pending_in').length})`}>
              {by('pending_in').map((p) => (
                <Row key={p.uid} p={p}>
                  <Btn id={`accept-${p.username}`} gold label="Accept" icon={<Check className="w-4 h-4" />} onClick={() => act(`accept-${p.username}`, 'friendRespond', { uid: p.uid, accept: true }, `You and ${p.username} are friends`)} />
                  <Btn id={`decline-${p.username}`} label="Decline" icon={<X className="w-4 h-4" />} onClick={() => act(`decline-${p.username}`, 'friendRespond', { uid: p.uid, accept: false }, 'Request declined')} />
                </Row>
              ))}
            </Section>
          )}
          <Section title={`Friends (${by('friends').length}) · ${by('friends').filter((p) => p.online).length} online`}>
            {by('friends').length === 0 ? (
              <p className="text-sm text-white/45 py-3">No friends yet — search for a player above.</p>
            ) : (
              by('friends')
                .sort((a, b) => Number(b.online) - Number(a.online))
                .map((p) => (
                  <Row key={p.uid} p={p}>
                    <Btn id={`challenge-${p.username}`} gold label="1v1" icon={<Swords className="w-4 h-4" />} onClick={() => setOpen(p.uid)} />
                    <Btn id={`report-${p.username}`} label="Report" icon={<Flag className="w-4 h-4" />} onClick={() => setReporting(p)} />
                    <Btn id={`remove-${p.username}`} label="Remove friend" icon={<UserMinus className="w-4 h-4" />} onClick={() => act(`remove-${p.username}`, 'friendRemove', { uid: p.uid }, 'Friend removed')} />
                    <Btn id={`block-${p.username}`} label="Block" icon={<Ban className="w-4 h-4" />} onClick={() => act(`block-${p.username}`, 'block', { uid: p.uid }, `${p.username} blocked`)} />
                  </Row>
                ))
            )}
          </Section>
          {by('pending_out').length > 0 && (
            <Section title="Sent">
              {by('pending_out').map((p) => (
                <Row key={p.uid} p={p}>
                  <Btn id={`cancel-${p.username}`} label="Cancel request" icon={<X className="w-4 h-4" />} onClick={() => act(`cancel-${p.username}`, 'friendRemove', { uid: p.uid }, 'Request cancelled')} />
                </Row>
              ))}
            </Section>
          )}
          {by('blocked').length > 0 && (
            <Section title="Blocked">
              {by('blocked').map((p) => (
                <Row key={p.uid} p={p}>
                  <button onClick={() => act(`unblock-${p.username}`, 'friendRemove', { uid: p.uid }, 'Unblocked')} className="h-9 px-3 rounded-full bg-white/[0.06] text-white/80 text-xs font-black" data-testid={`unblock-${p.username}`}>
                    Unblock
                  </button>
                </Row>
              ))}
            </Section>
          )}
        </>
      )}

      {reporting && (
        <div className="fixed inset-0 z-[80] bg-black/75 flex items-end sm:items-center justify-center" onClick={() => setReporting(null)}>
          <div className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl bg-[#121217] border border-white/10 p-5 pb-[max(env(safe-area-inset-bottom),20px)]" onClick={(e) => e.stopPropagation()} data-testid="report-sheet">
            <div className="text-lg font-black text-white">Report {reporting.username}</div>
            <p className="text-xs text-white/50 mt-1">Reports go to the RivalArcade moderation team. False reports may lead to action on your account.</p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {REASONS.map(([id, label]) => (
                <button
                  key={id}
                  onClick={async () => {
                    const p = reporting;
                    setReporting(null);
                    await act(`report-${p.username}`, 'report', { uid: p.uid, reason: id }, 'Thanks — we’ll review it');
                  }}
                  className="h-11 rounded-xl bg-white/[0.06] text-white text-sm font-bold"
                  data-testid={`reason-${id}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="text-[11px] font-black tracking-[0.2em] text-white/45 mb-1">{title.toUpperCase()}</h2>
      <div className="ra-panel rounded-2xl px-3 divide-y divide-white/5">{children}</div>
    </section>
  );
}
