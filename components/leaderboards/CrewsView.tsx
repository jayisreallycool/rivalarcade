'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Users, Crown, Search, Plus, Share2, LogOut, Loader2, Lock, Globe2, RefreshCw, UserMinus, Shield } from 'lucide-react';
import { userStore, useUserStore, errorText } from '@/lib/user-store';
import AvatarView from '@/components/avatar/AvatarView';
import type { AvatarConfig } from '@/lib/avatar-types';
import { RivalCoin } from '@/components/brand/RivalCoin';

type Card = { id: string; name: string; tag: string; color: string; size: number; max: number; open: boolean; points: number };
type Member = { uid: string; username: string; avatar: AvatarConfig | null; rating: number; points: number; wins: number; owner: boolean; online: boolean };
type Info = {
  mine: string | null;
  crew: { id: string; name: string; tag: string; color: string; about: string; open: boolean; size: number; max: number; points: number; week: string; owner: string; code: string | null; isOwner: boolean; isMember: boolean } | null;
  members?: Member[];
};
const COLORS = ['#f59e0b', '#22d3ee', '#a855f7', '#ef4444', '#22c55e', '#ec4899', '#3b82f6', '#f97316'];
const CREATE_COST = 2000;

function Emblem({ tag, color, size = 44 }: { tag: string; color: string; size?: number }) {
  return (
    <span className="shrink-0 rounded-xl flex items-center justify-center font-black text-black" style={{ width: size, height: size, background: `linear-gradient(135deg, ${color}, ${color}99)`, fontSize: size * 0.3, boxShadow: `0 0 18px ${color}55` }} aria-hidden>
      {tag}
    </span>
  );
}

/** Crews: a weekly team leaderboard, your crew's page, and create / join. (Leagues → Crews) */
export default function CrewsView() {
  const s = useUserStore();
  const [info, setInfo] = useState<Info | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  const [board, setBoard] = useState<Card[] | null>(null);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Card[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ name: '', tag: '', color: COLORS[0], about: '', open: true });
  const [code, setCode] = useState('');

  const load = useCallback(async () => {
    try {
      const [i, b] = await Promise.all([userStore.social<Info>('crewInfo', viewing ? { id: viewing } : {}), userStore.social<{ rows: Card[] }>('crewBoard')]);
      setInfo(i);
      setBoard(b.rows);
    } catch (e) {
      setMsg(errorText(e));
    }
  }, [viewing]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data from the server
    if (!s.guest) void load();
  }, [s.guest, load]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- clears results for a short query
    if (q.trim().length < 2) return setFound([]);
    const t = setTimeout(() => void userStore.social<{ rows: Card[] }>('crewSearch', { q }).then((r) => setFound(r.rows)).catch(() => setFound([])), 250);
    return () => clearTimeout(t);
  }, [q]);

  const act = async (key: string, fn: string, args: Record<string, unknown> = {}, after?: () => void) => {
    setBusy(key);
    setMsg(null);
    try {
      await userStore.social(fn, args);
      after?.();
      await load();
      void userStore.refresh();
    } catch (e) {
      setMsg(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  if (s.guest)
    return (
      <div className="px-4">
        <p className="ra-panel rounded-2xl p-4 text-sm text-white/60">Create a free account to join or start a crew and climb the weekly crew leaderboard.</p>
      </div>
    );
  if (!info || !board)
    return (
      <div className="py-10 flex justify-center">
        <Loader2 className="w-6 h-6 text-white/40 animate-spin" />
      </div>
    );

  const c = info.crew;
  const share = async () => {
    if (!c?.code) return;
    const text = `Join my crew ${c.name} [${c.tag}] on RivalArcade — code ${c.code}`;
    try {
      if (navigator.share) return await navigator.share({ title: 'RivalArcade crew', text, url: window.location.origin });
      await navigator.clipboard.writeText(`${text} ${window.location.origin}`);
      setMsg('Invite copied');
    } catch {
      /* cancelled */
    }
  };
  const list = (rows: Card[], numbered: boolean) => (
    <ul className="ra-panel rounded-2xl divide-y divide-white/[0.05]">
      {rows.map((r, i) => (
        <li key={r.id}>
          <button onClick={() => setViewing(r.id)} className="w-full flex items-center gap-3 px-3 py-2.5 text-left hover:bg-white/[0.03]" data-testid="crew-row">
            {numbered && <span className={`w-6 text-center text-sm font-black tabular-nums ${i < 3 ? 'text-[var(--ra-gold)]' : 'text-white/40'}`}>{i + 1}</span>}
            <Emblem tag={r.tag} color={r.color} size={36} />
            <span className="flex-1 min-w-0">
              <span className="block text-sm font-black text-white truncate">{r.name}</span>
              <span className="block text-[11px] text-white/45">
                {r.size}/{r.max} members · {r.open ? 'Open' : 'Invite only'}
              </span>
            </span>
            <span className="text-sm font-black tabular-nums text-white">{r.points.toLocaleString()}</span>
          </button>
        </li>
      ))}
    </ul>
  );

  return (
    <div className="w-full max-w-3xl mx-auto px-4 pb-8 space-y-5" data-testid="crews">
      {msg && (
        <p className="text-sm text-amber-200 bg-amber-400/10 rounded-xl px-3 py-2" role="status">
          {msg}
        </p>
      )}

      {c ? (
        <section className="rounded-3xl p-4 ring-1 ring-white/10 bg-gradient-to-br from-white/[0.06] to-transparent" data-testid="crew-page">
          {viewing && viewing !== info.mine && (
            <button onClick={() => setViewing(null)} className="text-xs font-bold text-cyan-300 mb-2">
              ← {info.mine ? 'My crew' : 'All crews'}
            </button>
          )}
          <div className="flex items-center gap-3">
            <Emblem tag={c.tag} color={c.color} size={56} />
            <div className="flex-1 min-w-0">
              <h2 className="text-xl font-black text-white truncate" data-testid="crew-name">
                {c.name}
              </h2>
              <p className="text-[12px] text-white/50 flex items-center gap-1.5">
                {c.open ? <Globe2 className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />} {c.size}/{c.max} members · {c.points.toLocaleString()} pts this week
              </p>
            </div>
          </div>
          {c.about && <p className="mt-3 text-[13px] text-white/65">{c.about}</p>}
          <p className="mt-2 text-[11px] text-white/40">Crew points: 3 per 1v1 win + 1 per match or cup run, by every member, reset each Monday.</p>

          {c.isMember ? (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="h-10 px-3 rounded-xl bg-black/30 ring-1 ring-white/10 flex items-center gap-2 text-[12px] text-white/50">
                Invite code <b className="text-white tracking-[0.18em]" data-testid="crew-code">{c.code}</b>
              </span>
              <button onClick={share} className="h-10 px-4 rounded-xl bg-cyan-400 text-black font-black text-sm flex items-center gap-1.5">
                <Share2 className="w-4 h-4" /> Invite
              </button>
              {c.isOwner && (
                <>
                  <button onClick={() => act('open', 'crewUpdate', { open: !c.open })} className="h-10 px-3 rounded-xl bg-white/10 text-white text-xs font-bold flex items-center gap-1.5" data-testid="crew-toggle-open">
                    {c.open ? <Lock className="w-3.5 h-3.5" /> : <Globe2 className="w-3.5 h-3.5" />} {c.open ? 'Make invite-only' : 'Open to all'}
                  </button>
                  <button onClick={() => act('code', 'crewUpdate', { newCode: true })} className="h-10 px-3 rounded-xl bg-white/10 text-white text-xs font-bold flex items-center gap-1.5">
                    <RefreshCw className="w-3.5 h-3.5" /> New code
                  </button>
                </>
              )}
              <button
                onClick={() => (confirm(`Leave ${c.name}?`) ? act('leave', 'crewLeave', {}, () => setViewing(null)) : undefined)}
                className="h-10 px-3 rounded-xl bg-rose-500/15 text-rose-200 text-xs font-bold flex items-center gap-1.5 ml-auto"
                data-testid="crew-leave"
              >
                <LogOut className="w-3.5 h-3.5" /> Leave
              </button>
            </div>
          ) : (
            !info.mine &&
            (c.open || c.code) && (
              <button onClick={() => act('join', 'crewJoin', { id: c.id }, () => setViewing(null))} disabled={!!busy || c.size >= c.max} className="mt-3 w-full h-11 rounded-xl bg-amber-400 text-black font-black disabled:opacity-50" data-testid="crew-join">
                {c.size >= c.max ? 'Crew is full' : c.open ? 'Join crew' : 'Invite only'}
              </button>
            )
          )}

          <ul className="mt-4 divide-y divide-white/[0.05]" data-testid="crew-members">
            {(info.members ?? []).map((m, i) => (
              <li key={m.uid} className="flex items-center gap-3 py-2">
                <span className="w-5 text-center text-xs font-black text-white/40 tabular-nums">{i + 1}</span>
                <div className="relative w-9 h-9 rounded-full overflow-hidden bg-white/5 shrink-0">
                  {m.avatar && <AvatarView avatar={m.avatar} size={36} />}
                  {m.online && <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-[#0b0b10]" />}
                </div>
                <span className="flex-1 min-w-0">
                  <span className="text-sm font-black text-white flex items-center gap-1">
                    {m.username} {m.owner && <Crown className="w-3.5 h-3.5 text-[var(--ra-gold)]" />}
                  </span>
                  <span className="block text-[11px] text-white/45">
                    {m.rating} rating · {m.wins} wins this week
                  </span>
                </span>
                <span className="text-sm font-black tabular-nums">{m.points}</span>
                {c.isOwner && !m.owner && (
                  <button onClick={() => (confirm(`Remove ${m.username}?`) ? act(`kick-${m.uid}`, 'crewKick', { uid: m.uid }) : undefined)} aria-label={`Remove ${m.username}`} className="p-1.5 text-white/40 hover:text-rose-300">
                    <UserMinus className="w-4 h-4" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <section className="rounded-3xl p-4 ring-1 ring-amber-300/25 bg-gradient-to-br from-amber-400/10 to-transparent">
          <div className="flex items-center gap-2">
            <Shield className="w-5 h-5 text-amber-300" />
            <h2 className="text-[15px] font-black text-white">Join a crew</h2>
          </div>
          <p className="mt-1 text-[12.5px] text-white/60">Team up with up to 20 players. Every win you get scores for your crew on the weekly crew leaderboard.</p>
          <div className="mt-3 flex gap-2">
            <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase().slice(0, 6))} placeholder="INVITE CODE" className="flex-1 min-w-0 h-11 rounded-xl bg-black/30 ring-1 ring-white/10 px-3 text-white font-black tracking-[0.2em] outline-none focus:ring-amber-300/60" data-testid="crew-code-input" />
            <button onClick={() => act('code-join', 'crewJoin', { code })} disabled={code.length !== 6 || !!busy} className="h-11 px-4 rounded-xl bg-amber-400 text-black font-black disabled:opacity-40" data-testid="crew-code-join">
              Join
            </button>
          </div>
          {!creating ? (
            <button onClick={() => setCreating(true)} className="mt-3 h-10 px-4 rounded-xl bg-white/10 text-white text-sm font-bold flex items-center gap-1.5" data-testid="crew-create-open">
              <Plus className="w-4 h-4" /> Start a crew · <RivalCoin size={14} /> {CREATE_COST.toLocaleString()}
            </button>
          ) : (
            <div className="mt-3 space-y-2 rounded-2xl bg-black/25 p-3" data-testid="crew-create">
              <div className="flex gap-2">
                <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value.slice(0, 20) })} placeholder="Crew name" className="flex-1 min-w-0 h-10 rounded-lg bg-white/5 px-3 text-white text-sm outline-none" data-testid="crew-name-input" />
                <input value={form.tag} onChange={(e) => setForm({ ...form, tag: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4) })} placeholder="TAG" className="w-20 h-10 rounded-lg bg-white/5 px-3 text-white text-sm font-black tracking-wider outline-none" data-testid="crew-tag-input" />
              </div>
              <input value={form.about} onChange={(e) => setForm({ ...form, about: e.target.value.slice(0, 120) })} placeholder="About (optional)" className="w-full h-10 rounded-lg bg-white/5 px-3 text-white text-sm outline-none" />
              <div className="flex items-center gap-2">
                {COLORS.map((col) => (
                  <button key={col} onClick={() => setForm({ ...form, color: col })} aria-label={`Colour ${col}`} className={`w-7 h-7 rounded-full ${form.color === col ? 'ring-2 ring-white ring-offset-2 ring-offset-[#0b0b10]' : ''}`} style={{ background: col }} />
                ))}
              </div>
              <label className="flex items-center gap-2 text-xs text-white/70">
                <input type="checkbox" checked={form.open} onChange={(e) => setForm({ ...form, open: e.target.checked })} className="accent-amber-400" /> Anyone can join (off: invite code only)
              </label>
              <div className="flex items-center gap-2 pt-1">
                {form.tag.length >= 2 && <Emblem tag={form.tag} color={form.color} size={36} />}
                <button onClick={() => act('create', 'crewCreate', form, () => setCreating(false))} disabled={!!busy || form.name.trim().length < 3 || form.tag.length < 2 || s.stats.coins < CREATE_COST} className="flex-1 h-10 rounded-xl bg-amber-400 text-black font-black disabled:opacity-40 flex items-center justify-center gap-1.5" data-testid="crew-create-go">
                  {busy === 'create' && <Loader2 className="w-4 h-4 animate-spin" />} Create for {CREATE_COST.toLocaleString()} RC
                </button>
                <button onClick={() => setCreating(false)} className="h-10 px-3 text-white/50 text-sm font-bold">
                  Cancel
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      <section>
        <h3 className="text-[11px] font-black uppercase tracking-[0.18em] text-white/45 mb-2 flex items-center gap-1.5">
          <Users className="w-3.5 h-3.5" /> Crew leaderboard · this week
        </h3>
        <label className="ra-panel rounded-2xl px-3 flex items-center gap-2 mb-2">
          <Search className="w-4 h-4 text-white/40" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a crew" className="flex-1 bg-transparent outline-none text-white text-sm h-10" maxLength={20} data-testid="crew-search" />
        </label>
        {q.trim().length >= 2 ? (found.length ? list(found, false) : <p className="text-xs text-white/40 px-1">No crews match “{q}”.</p>) : board.length ? list(board, true) : <p className="ra-panel rounded-2xl px-4 py-3 text-sm text-white/45">No crews yet — start the first one.</p>}
      </section>
    </div>
  );
}
