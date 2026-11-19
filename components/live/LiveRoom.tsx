'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { userStore, useUserStore, errorText } from '@/lib/user-store';
import { GAME_IDS, GAME_NAMES, type GameId } from '@/lib/game-types';
import AvatarView from '@/components/avatar/AvatarView';
import GameModal from '@/components/games/GameModal';
import { Radio, Users, Copy, Check, X, Loader2, Eye, Crown, RotateCcw, UserPlus } from 'lucide-react';
import type { AvatarConfig } from '@/lib/avatar-types';

interface RoomPlayer {
  uid: string;
  username: string;
  avatar: AvatarConfig | null;
  ready: boolean;
  score: number | null;
  finished: boolean;
  online: boolean;
}
interface Room {
  code: string;
  host: string;
  gameId: GameId;
  size: number;
  private: boolean;
  status: 'lobby' | 'playing';
  startAt: number | null;
  contestId: string | null;
  rematch: string | null;
  now: number;
  member: boolean;
  players: RoomPlayer[];
  result: { uid: string; score: number | null; rank: number | null }[] | null;
}

/** Play tab card: create a live room or join one with a code. */
export function LiveHub({ onOpen }: { onOpen: (code: string) => void }) {
  const s = useUserStore();
  const [game, setGame] = useState<GameId>('neon-dash');
  const [size, setSize] = useState(2);
  const [priv, setPriv] = useState(true);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  if (s.guest) return null;
  const create = async () => {
    setBusy(true);
    try {
      const r = await userStore.social<Room>('roomCreate', { gameId: game, size: game === 'street-clash' ? 2 : size, private: priv });
      onOpen(r.code);
    } catch (e) {
      setMsg(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="ra-panel rounded-2xl p-4 mb-4" data-testid="live-hub">
      <div className="flex items-center gap-2 text-white">
        <Radio className="w-4 h-4 text-rose-400" />
        <h2 className="font-black">Live rooms</h2>
        <span className="text-[10px] font-black text-rose-300 bg-rose-500/15 px-1.5 py-0.5 rounded">LIVE</span>
      </div>
      <p className="text-xs text-white/50 mt-0.5">2–4 players start together on one countdown and see each other’s scores live. Free; normal Rival Coin rewards.</p>
      <div className="mt-3 grid grid-cols-[1fr_auto] gap-2">
        <select value={game} onChange={(e) => setGame(e.target.value as GameId)} className="bg-white/5 border border-white/10 rounded-lg h-10 px-2 text-sm text-white" data-testid="room-game" aria-label="Game">
          {GAME_IDS.map((g) => (
            <option key={g} value={g} className="bg-[#16161c]">
              {GAME_NAMES[g]}
            </option>
          ))}
        </select>
        <select value={game === 'street-clash' ? 2 : size} disabled={game === 'street-clash'} onChange={(e) => setSize(Number(e.target.value))} className="bg-white/5 border border-white/10 rounded-lg h-10 px-2 text-sm text-white" aria-label="Players">
          {[2, 3, 4].map((n) => (
            <option key={n} value={n} className="bg-[#16161c]">
              {n} players
            </option>
          ))}
        </select>
      </div>
      <label className="mt-2 flex items-center gap-2 text-xs text-white/70">
        <input type="checkbox" checked={priv} onChange={(e) => setPriv(e.target.checked)} className="accent-[var(--ra-gold)]" /> Friends &amp; invited players only
      </label>
      <div className="mt-3 flex gap-2">
        <button onClick={create} disabled={busy} className="flex-1 h-11 rounded-full ra-gold-btn font-black text-sm" data-testid="room-create">
          {busy ? 'Creating…' : 'Create room'}
        </button>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (code.trim().length === 6) onOpen(code.trim().toUpperCase());
          }}
          className="flex gap-1"
        >
          <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase().slice(0, 6))} placeholder="CODE" className="w-24 bg-white/5 border border-white/10 rounded-full h-11 px-3 text-sm text-white tracking-widest font-black" data-testid="room-code-input" aria-label="Room code" />
          <button className="h-11 px-4 rounded-full bg-white/10 text-white text-sm font-black" data-testid="room-join">
            Join
          </button>
        </form>
      </div>
      {msg && <p className="mt-2 text-xs text-amber-300">{msg}</p>}
    </section>
  );
}

/** A live room: lobby → countdown → play with a live scoreboard → results → rematch. */
export default function LiveRoom({ code, onClose, onSwitch }: { code: string; onClose: () => void; onSwitch: (code: string) => void }) {
  const me = useUserStore();
  const uid = me.session?.uid;
  const [room, setRoom] = useState<Room | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [played, setPlayed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [inviting, setInviting] = useState(false);
  const [friends, setFriends] = useState<{ uid: string; username: string; online: boolean; status: string }[]>([]);
  const [countdown, setCountdown] = useState<number | null>(null);
  const offset = useRef(0); // server clock − local clock
  const latest = useRef<number | null>(null);
  const roomRef = useRef<Room | null>(null);
  const flags = useRef({ playing: false, played: false });

  const apply = useCallback(
    (r: Room) => {
      offset.current = r.now - Date.now();
      roomRef.current = r;
      setRoom(r);
      // Synchronized start: open the game once the server's start time arrives.
      const left = r.status === 'playing' && r.startAt ? Math.ceil((r.startAt - (Date.now() + offset.current)) / 1000) : null;
      setCountdown(left);
      const mine = r.players.find((p) => p.uid === uid);
      if (r.member && r.contestId && left !== null && left <= 0 && !r.result && !mine?.finished && !flags.current.playing && !flags.current.played) {
        flags.current.playing = true;
        setPlaying(true);
      }
    },
    [uid],
  );

  // Join (or watch if you can't join), then poll: members pulse their live score ~1/s while
  // playing, everyone else reads the room state; a fast local tick drives the countdown.
  useEffect(() => {
    let live = true;
    let busy = false;
    const poll = async () => {
      const r0 = roomRef.current;
      if (busy || !r0) return;
      busy = true;
      try {
        const r =
          r0.member && r0.status === 'playing'
            ? await userStore.social<Room>('roomPulse', { code, score: latest.current, finished: flags.current.played })
            : await userStore.social<Room>('roomState', { code });
        if (live) apply(r);
      } catch {
        /* transient: keep the last state */
      } finally {
        busy = false;
      }
    };
    (async () => {
      await userStore.social('roomJoin', { code }).catch(() => {
        /* full, started or private: try to watch instead */
      });
      try {
        const r = await userStore.social<Room>('roomState', { code });
        if (live) apply(r);
      } catch (e) {
        if (live) setErr(errorText(e));
      }
    })();
    const slow = setInterval(() => void poll(), 1000);
    const fast = setInterval(() => {
      const r = roomRef.current;
      if (live && r?.status === 'playing' && r.startAt && r.startAt + 1000 > Date.now() + offset.current) apply(r);
    }, 250);
    return () => {
      live = false;
      clearInterval(slow);
      clearInterval(fast);
    };
  }, [code, apply]);

  const board = useMemo(
    () => (room?.players ?? []).map((p) => ({ uid: p.uid, name: p.username, score: p.score, you: p.uid === uid, finished: p.finished, online: p.online })),
    [room?.players, uid],
  );
  const liveProps = useMemo(() => ({ onLiveScore: (n: number) => (latest.current = n), liveBoard: board }), [board]);

  const act = async (fn: string, args: Record<string, unknown> = {}) => {
    try {
      const r = await userStore.social<Room | { ok: boolean }>(fn, { code, ...args });
      if ('code' in r) apply(r as Room);
      else apply(await userStore.social<Room>('roomState', { code }));
    } catch (e) {
      setErr(errorText(e));
    }
  };
  const share = async () => {
    const url = `${location.origin}/?room=${code}`;
    try {
      if (navigator.share) await navigator.share({ title: 'RivalArcade live room', text: `Join my live ${room ? GAME_NAMES[room.gameId] : ''} room: ${code}`, url });
      else await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* cancelled */
    }
  };
  const openInvite = async () => {
    setInviting(true);
    try {
      setFriends((await userStore.social<{ rows: { uid: string; username: string; online: boolean; status: string }[] }>('friends')).rows.filter((f) => f.status === 'friends'));
    } catch {
      setFriends([]);
    }
  };
  const leave = async () => {
    if (room?.member && room.status === 'lobby') await userStore.social('roomLeave', { code }).catch(() => {});
    onClose();
  };

  if (playing && room?.contestId)
    return (
      <GameModal
        gameId={room.gameId}
        mode={room.players.length === 2 ? 'duel' : 'arena'}
        contestId={room.contestId}
        roomCode={code}
        live={liveProps}
        onClose={() => {
          flags.current = { playing: false, played: true };
          setPlaying(false);
          setPlayed(true);
          void userStore.social('roomPulse', { code, score: latest.current, finished: true }).catch(() => {});
          void userStore.refreshHistory();
        }}
      />
    );

  const isHost = room?.host === uid;
  const allReady = !!room && room.players.length >= 2 && room.players.every((p) => p.ready || p.uid === room.host);
  const ranked = room?.result ? [...room.players].sort((a, b) => (room.result!.find((r) => r.uid === a.uid)?.rank ?? 99) - (room.result!.find((r) => r.uid === b.uid)?.rank ?? 99)) : null;

  return (
    <div className="fixed inset-0 z-[85] bg-[var(--ra-ink)] overflow-y-auto" data-testid="live-room">
      <div className="max-w-md mx-auto px-4 pt-[max(env(safe-area-inset-top),16px)] pb-10">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-white">
            <Radio className="w-5 h-5 text-rose-400" />
            <span className="font-black">Live room</span>
            <span className="font-black tracking-[0.25em] ra-gold-text" data-testid="room-code">
              {code}
            </span>
          </div>
          <button onClick={leave} className="w-10 h-10 rounded-full bg-white/10 flex items-center justify-center text-white/80" aria-label="Leave room" data-testid="room-close">
            <X className="w-5 h-5" />
          </button>
        </div>
        {err && <p className="mt-3 text-sm text-amber-300">{err}</p>}
        {!room ? (
          !err && (
            <div className="py-16 flex justify-center">
              <Loader2 className="w-6 h-6 text-white/40 animate-spin" />
            </div>
          )
        ) : (
          <>
            <div className="mt-3 text-sm text-white/60">
              {GAME_NAMES[room.gameId]} · {room.players.length}/{room.size} players · {room.private ? 'friends & invited' : 'open'}
              {!room.member && (
                <span className="ml-2 inline-flex items-center gap-1 text-cyan-300 font-bold">
                  <Eye className="w-3.5 h-3.5" /> Spectating
                </span>
              )}
            </div>

            {countdown !== null && countdown > 0 && (
              <div className="mt-6 text-center" data-testid="room-countdown">
                <div className="text-[11px] font-black tracking-[0.3em] text-white/50">STARTING IN</div>
                <div className="text-7xl font-black text-white tabular-nums">{countdown}</div>
              </div>
            )}

            {/* Players / live scoreboard */}
            <div className="mt-4 ra-panel rounded-2xl divide-y divide-white/5" data-testid="room-players">
              {(ranked ?? room.players).map((p, i) => {
                const res = room.result?.find((r) => r.uid === p.uid);
                return (
                  <div key={p.uid} className="flex items-center gap-3 px-3 py-2.5">
                    {ranked && <span className="w-5 text-sm font-black text-white/60">{res?.rank ?? '—'}</span>}
                    <div className="relative">{p.avatar ? <AvatarView avatar={p.avatar} size={40} /> : <Users className="w-8 h-8 text-white/30" />}</div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-black text-white truncate">
                        {p.username}
                        {p.uid === room.host && <Crown className="inline w-3.5 h-3.5 ml-1 text-[var(--ra-gold)] -mt-0.5" />}
                        {p.uid === uid && <span className="text-white/40 font-bold"> (you)</span>}
                      </div>
                      <div className="text-[11px] text-white/45">
                        {room.status === 'lobby' ? (p.ready || p.uid === room.host ? 'Ready' : 'Not ready') : p.finished ? 'Finished' : p.online ? 'Playing' : 'Reconnecting…'}
                      </div>
                    </div>
                    <span className="text-lg font-black text-white tabular-nums" data-testid="room-score">
                      {room.status === 'playing' ? (res?.score ?? p.score ?? 0).toLocaleString() : ''}
                    </span>
                    {room.status === 'lobby' && (p.ready || p.uid === room.host) && <Check className="w-4 h-4 text-emerald-400" />}
                  </div>
                );
              })}
              {room.status === 'lobby' &&
                Array.from({ length: room.size - room.players.length }, (_, i) => (
                  <div key={`e${i}`} className="px-3 py-3 text-sm text-white/30">
                    Waiting for a player…
                  </div>
                ))}
            </div>

            {/* Lobby actions */}
            {room.status === 'lobby' && room.member && (
              <div className="mt-4 space-y-2">
                {isHost ? (
                  <button onClick={() => act('roomStart')} disabled={!allReady} className="w-full h-12 rounded-full ra-gold-btn font-black" data-testid="room-start">
                    {room.players.length < 2 ? 'Waiting for players…' : allReady ? 'Start match' : 'Waiting for everyone to be ready…'}
                  </button>
                ) : (
                  <button onClick={() => act('roomReady', { ready: !room.players.find((p) => p.uid === uid)?.ready })} className="w-full h-12 rounded-full ra-gold-btn font-black" data-testid="room-ready">
                    {room.players.find((p) => p.uid === uid)?.ready ? 'Not ready' : 'I’m ready'}
                  </button>
                )}
                <div className="flex gap-2">
                  <button onClick={share} className="flex-1 h-10 rounded-full bg-white/[0.06] text-white/80 text-xs font-black flex items-center justify-center gap-1.5" data-testid="room-share">
                    {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />} {copied ? 'Copied' : 'Share link'}
                  </button>
                  <button onClick={openInvite} className="flex-1 h-10 rounded-full bg-white/[0.06] text-white/80 text-xs font-black flex items-center justify-center gap-1.5" data-testid="room-invite">
                    <UserPlus className="w-3.5 h-3.5" /> Invite friends
                  </button>
                </div>
                {inviting && (
                  <div className="ra-panel rounded-xl p-2 space-y-1">
                    {friends.length === 0 && <p className="text-xs text-white/45 p-1">No friends to invite yet.</p>}
                    {friends.map((f) => (
                      <button key={f.uid} onClick={() => act('roomInvite', { uid: f.uid })} className="w-full flex justify-between items-center text-sm text-white px-2 py-1.5 rounded-lg hover:bg-white/5" data-testid={`invite-${f.username}`}>
                        <span>
                          {f.username}
                          {f.online && <span className="ml-1 inline-block w-1.5 h-1.5 rounded-full bg-emerald-400 align-middle" />}
                        </span>
                        <span className="text-xs font-black text-[var(--ra-gold)]">Invite</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {room.status === 'playing' && !room.result && room.member && played && <p className="mt-4 text-center text-sm text-white/60">Run submitted — waiting for the others to finish…</p>}

            {room.result && (
              <div className="mt-4 space-y-2" data-testid="room-result">
                <p className="text-center text-sm text-white/70">Final — official scores checked by the server.</p>
                {room.member && (
                  <button
                    onClick={async () => {
                      try {
                        const r = await userStore.social<Room>('roomRematch', { code });
                        onSwitch(r.code);
                      } catch (e) {
                        setErr(errorText(e));
                      }
                    }}
                    className="w-full h-12 rounded-full ra-gold-btn font-black flex items-center justify-center gap-2"
                    data-testid="room-rematch"
                  >
                    <RotateCcw className="w-4 h-4" /> {room.rematch ? 'Join the rematch' : 'Rematch'}
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
