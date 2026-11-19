'use client';

import React, { useEffect, useState } from 'react';
import { userStore, useUserStore, errorText } from '@/lib/user-store';
import AvatarView from '@/components/avatar/AvatarView';
import { RankBadge } from '@/components/brand/RankBadge';
import { RANK_TIERS, levelFor } from '@/lib/rivalrank';
import { GAME_IDS, GAME_NAMES, type GameId } from '@/lib/game-types';
import GameModal from '@/components/games/GameModal';
import { X, Swords, UserPlus, Ban, Flag, Loader2, Lock, Check } from 'lucide-react';
import type { AvatarConfig } from '@/lib/avatar-types';

interface Profile {
  uid: string;
  username: string;
  avatar: AvatarConfig;
  rating: number;
  tier: string;
  level: number;
  wins: number;
  losses: number;
  matches: number;
  online: boolean;
  relation: 'pending_out' | 'pending_in' | 'friends' | 'blocked' | null;
  blockedYou: boolean;
  private: boolean;
  crowns?: number;
  bestStreak?: number;
  peakRating?: number;
  xp?: number;
  highScores?: Record<string, number>;
  ratedMatches?: number;
  memberSince?: number | null;
}
const REASONS = [
  ['cheating', 'Cheating'],
  ['harassment', 'Harassment'],
  ['exploit', 'Exploiting a bug'],
  ['spam', 'Spam'],
  ['suspicious_result', 'Suspicious result'],
  ['other', 'Something else'],
] as const;

/**
 * Another player's profile as a bottom sheet: rank, level, record, best scores, plus the actions
 * the server allows (add friend, challenge a friend to a free 1v1, report, block).
 */
export default function PlayerSheet({ uid, onClose }: { uid: string; onClose: () => void }) {
  const me = useUserStore();
  const [p, setP] = useState<Profile | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<'view' | 'challenge' | 'report'>('view');
  const [play, setPlay] = useState<{ contestId: string; gameId: GameId } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const self = me.session?.uid === uid;

  const load = async () => {
    try {
      setP(await userStore.social<Profile>('playerProfile', { uid }));
    } catch (e) {
      setErr(errorText(e));
    }
  };
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid]);

  const act = async (fn: string, args: Record<string, unknown>, done: string) => {
    setBusy(true);
    try {
      await userStore.social(fn, args);
      setMsg(done);
      await load();
    } catch (e) {
      setMsg(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const challenge = async (gameId: GameId) => {
    setBusy(true);
    try {
      const r = await userStore.social<{ contestId: string }>('challengeFriend', { uid, gameId });
      setPlay({ contestId: r.contestId, gameId });
    } catch (e) {
      setMsg(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  if (play)
    return (
      <GameModal
        gameId={play.gameId}
        mode="duel"
        contestId={play.contestId}
        onClose={() => {
          setPlay(null);
          void userStore.refreshHistory();
          onClose();
        }}
      />
    );

  const total = (p?.wins ?? 0) + (p?.losses ?? 0);
  const tierName = RANK_TIERS.find((t) => t.id === p?.tier)?.name ?? '';
  const placed = (p?.ratedMatches ?? 5) >= 5;
  const best = Object.entries(p?.highScores ?? {})
    .filter(([g, v]) => v > 0 && (GAME_NAMES as Record<string, string>)[g])
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);

  return (
    <div className="fixed inset-0 z-[85] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center" onClick={onClose} data-testid="player-sheet">
      <div className="w-full sm:max-w-md max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-[#121217] border border-white/10 p-5 pb-[max(env(safe-area-inset-bottom),20px)]" onClick={(e) => e.stopPropagation()}>
        <div className="flex justify-end -mt-1 -mr-1">
          <button onClick={onClose} className="w-9 h-9 rounded-full bg-white/10 flex items-center justify-center text-white/80" aria-label="Close" data-testid="player-close">
            <X className="w-4 h-4" />
          </button>
        </div>
        {!p ? (
          <div className="py-10 flex justify-center">{err ? <p className="text-sm text-rose-300">{err}</p> : <Loader2 className="w-6 h-6 text-white/40 animate-spin" />}</div>
        ) : (
          <>
            <div className="flex items-center gap-4">
              <div className="relative">
                <AvatarView avatar={p.avatar} size={84} />
                {p.online && <span className="absolute bottom-1 right-1 w-3.5 h-3.5 rounded-full bg-emerald-400 ring-2 ring-[#121217]" aria-label="online" />}
              </div>
              <div className="min-w-0">
                <div className="text-2xl font-black text-white truncate" data-testid="player-name">
                  {p.username}
                </div>
                <div className="flex items-center gap-2 text-sm">
                  <RankBadge tier={p.tier} size={22} />
                  <span className="font-black text-white">{placed ? tierName : 'In placement'}</span>
                  <span className="text-white/45 tabular-nums">{p.rating}</span>
                </div>
                <div className="text-xs text-white/45">
                  Level {p.xp != null ? levelFor(p.xp).level : p.level}
                  {p.online ? ' · online now' : ''}
                  {p.relation === 'friends' ? ' · friend' : ''}
                </div>
              </div>
            </div>

            {p.private ? (
              <div className="mt-5 ra-panel rounded-2xl p-4 flex items-center gap-3 text-sm text-white/60">
                <Lock className="w-4 h-4" /> This profile is private. Become friends to see stats and history.
              </div>
            ) : (
              <>
                <div className="mt-5 grid grid-cols-4 gap-2 text-center" data-testid="player-stats">
                  {[
                    ['Wins', p.wins],
                    ['Losses', p.losses],
                    ['Win %', total ? `${Math.round((p.wins / total) * 100)}%` : '—'],
                    ['Best streak', p.bestStreak ?? 0],
                    ['Matches', p.matches],
                    ['Peak', p.peakRating ?? p.rating],
                    ['Crowns', p.crowns ?? 0],
                    ['Since', p.memberSince ? new Date(p.memberSince).toLocaleDateString(undefined, { month: 'short', year: '2-digit' }) : '—'],
                  ].map(([k, v]) => (
                    <div key={String(k)} className="ra-panel rounded-xl py-2">
                      <div className="text-base font-black text-white tabular-nums">{v}</div>
                      <div className="text-[9px] font-black tracking-wider text-white/40 uppercase">{k}</div>
                    </div>
                  ))}
                </div>
                {best.length > 0 && (
                  <div className="mt-4">
                    <div className="text-[10px] font-black tracking-[0.2em] text-white/40 mb-1.5">BEST SCORES</div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {best.map(([g, v]) => (
                        <div key={g} className="flex justify-between text-xs bg-white/[0.03] rounded-lg px-2.5 py-1.5">
                          <span className="text-white/70 truncate">{(GAME_NAMES as Record<string, string>)[g]}</span>
                          <span className="font-black text-white tabular-nums">{v.toLocaleString()}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}

            {msg && <p className="mt-4 text-sm text-amber-300 text-center">{msg}</p>}

            {!self && !me.guest && mode === 'view' && (
              <div className="mt-5 space-y-2">
                {p.relation === 'friends' ? (
                  <button onClick={() => setMode('challenge')} className="w-full h-12 rounded-full ra-gold-btn font-black flex items-center justify-center gap-2" data-testid="challenge-btn">
                    <Swords className="w-5 h-5" /> Challenge to a 1v1
                  </button>
                ) : p.relation === 'pending_out' ? (
                  <div className="w-full h-12 rounded-full bg-white/5 text-white/60 font-black flex items-center justify-center gap-2">
                    <Check className="w-4 h-4" /> Friend request sent
                  </div>
                ) : p.relation === 'pending_in' ? (
                  <button onClick={() => act('friendRespond', { uid, accept: true }, `You and ${p.username} are friends`)} disabled={busy} className="w-full h-12 rounded-full ra-gold-btn font-black flex items-center justify-center gap-2">
                    <Check className="w-5 h-5" /> Accept friend request
                  </button>
                ) : p.relation !== 'blocked' && !p.blockedYou ? (
                  <button onClick={() => act('friendRequest', { uid }, 'Friend request sent')} disabled={busy} className="w-full h-12 rounded-full ra-gold-btn font-black flex items-center justify-center gap-2" data-testid="sheet-add">
                    <UserPlus className="w-5 h-5" /> Add friend
                  </button>
                ) : null}
                {p.relation !== 'friends' && !p.blockedYou && p.relation !== 'blocked' && <p className="text-[11px] text-white/40 text-center">Become friends to challenge {p.username} to a 1v1.</p>}
                <div className="flex gap-2">
                  <button onClick={() => setMode('report')} className="flex-1 h-10 rounded-full bg-white/[0.06] text-white/70 text-xs font-black flex items-center justify-center gap-1.5" data-testid="sheet-report">
                    <Flag className="w-3.5 h-3.5" /> Report
                  </button>
                  {p.relation === 'blocked' ? (
                    <button onClick={() => act('friendRemove', { uid }, 'Unblocked')} disabled={busy} className="flex-1 h-10 rounded-full bg-white/[0.06] text-white/70 text-xs font-black">
                      Unblock
                    </button>
                  ) : (
                    <button onClick={() => act('block', { uid }, `${p.username} blocked`)} disabled={busy} className="flex-1 h-10 rounded-full bg-white/[0.06] text-white/70 text-xs font-black flex items-center justify-center gap-1.5" data-testid="sheet-block">
                      <Ban className="w-3.5 h-3.5" /> Block
                    </button>
                  )}
                </div>
              </div>
            )}

            {mode === 'challenge' && (
              <div className="mt-5" data-testid="challenge-games">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-sm font-black text-white">Pick a game</span>
                  <button onClick={() => setMode('view')} className="text-xs text-white/50">
                    Back
                  </button>
                </div>
                <p className="text-[11px] text-white/45 mb-2">Free 1v1, same seed for both of you. You play first; {p.username} has 24 hours to answer. Winner earns Rival Coins and rating.</p>
                <div className="grid grid-cols-2 gap-2">
                  {GAME_IDS.filter((g) => g !== 'street-clash').map((g) => (
                    <button key={g} onClick={() => challenge(g)} disabled={busy} className="h-11 rounded-xl bg-white/[0.06] hover:bg-white/10 text-white text-sm font-bold" data-testid={`challenge-${g}`}>
                      {GAME_NAMES[g]}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {mode === 'report' && (
              <div className="mt-5" data-testid="report-sheet">
                <div className="text-sm font-black text-white">Report {p.username}</div>
                <p className="text-[11px] text-white/45 mt-0.5">Reports go to the moderation team. False reports may lead to action on your account.</p>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {REASONS.map(([id, label]) => (
                    <button
                      key={id}
                      onClick={async () => {
                        setMode('view');
                        await act('report', { uid, reason: id }, 'Thanks — we’ll review it');
                      }}
                      className="h-11 rounded-xl bg-white/[0.06] text-white text-sm font-bold"
                      data-testid={`reason-${id}`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <button onClick={() => setMode('view')} className="mt-2 w-full text-xs text-white/50">
                  Cancel
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
