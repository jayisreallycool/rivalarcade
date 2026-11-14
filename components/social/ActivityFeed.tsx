'use client';

import React, { useEffect, useState } from 'react';
import { Swords, TrendingUp, Trophy, Sparkles, Award, Flame, Activity } from 'lucide-react';
import { userStore, useUserStore, timeAgo } from '@/lib/user-store';
import AvatarView from '@/components/avatar/AvatarView';
import type { AvatarConfig } from '@/lib/avatar-types';

type Row = { id: string; uid: string; username: string; avatar: AvatarConfig | null; kind: 'win' | 'rank' | 'cup' | 'item' | 'level' | 'streak'; text: string; at: number };
const ICON: Record<Row['kind'], React.ReactNode> = {
  win: <Swords className="w-3.5 h-3.5 text-cyan-300" />,
  rank: <TrendingUp className="w-3.5 h-3.5 text-[var(--ra-gold)]" />,
  cup: <Trophy className="w-3.5 h-3.5 text-amber-300" />,
  item: <Sparkles className="w-3.5 h-3.5 text-pink-300" />,
  level: <Award className="w-3.5 h-3.5 text-emerald-300" />,
  streak: <Flame className="w-3.5 h-3.5 text-orange-400" />,
};

/** Friends' wins, promotions, cup podiums and big unlocks (Profile → Friends). */
export default function ActivityFeed() {
  const s = useUserStore();
  const [rows, setRows] = useState<Row[] | null>(null);
  useEffect(() => {
    if (s.guest || s.phase !== 'ready') return;
    let live = true;
    const load = () =>
      userStore
        .social<{ rows: Row[] }>('feed')
        .then((r) => live && setRows(r.rows))
        .catch(() => live && setRows((x) => x ?? []));
    void load();
    const t = setInterval(load, 90_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [s.guest, s.phase]);
  if (s.guest || !rows) return null;
  return (
    <section data-testid="activity-feed">
      <h3 className="text-[11px] font-black uppercase tracking-[0.18em] text-white/45 mb-2 flex items-center gap-1.5">
        <Activity className="w-3.5 h-3.5" /> Friends’ activity
      </h3>
      {rows.length === 0 ? (
        <p className="ra-panel rounded-2xl px-4 py-3 text-sm text-white/45">When friends win, rank up or unlock something big, it shows up here.</p>
      ) : (
        <ul className="ra-panel rounded-2xl divide-y divide-white/[0.05]">
          {rows.slice(0, 12).map((r) => (
            <li key={`${r.uid}_${r.id}`} className="flex items-center gap-3 px-3 py-2.5" data-testid="activity-row">
              <div className="w-9 h-9 shrink-0 rounded-full overflow-hidden bg-white/5">{r.avatar && <AvatarView avatar={r.avatar} size={36} />}</div>
              <p className="flex-1 min-w-0 text-[13px] text-white/75 leading-snug">
                <b className="text-white font-black">{r.username}</b> {r.text}
              </p>
              <span className="flex items-center gap-1 shrink-0 text-[10.5px] text-white/35">
                {ICON[r.kind]} {timeAgo(r.at)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
