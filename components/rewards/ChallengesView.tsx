'use client';

import React, { useState } from 'react';
import { userStore, useUserStore, errorText } from '@/lib/user-store';
import { msUntilWeekReset } from '@/lib/progression';
import { formatCountdown } from '@/lib/quests';
import { sound } from '@/lib/sound';
import { Check, Flame, CalendarCheck, CalendarRange, Medal, Sparkles } from 'lucide-react';
import { RivalCoin } from '@/components/brand/RivalCoin';

/**
 * Daily login, daily and weekly challenges, and achievements. Progress is measured by the server;
 * claiming pays Rival Coins within the daily earning limit.
 */
export default function ChallengesView() {
  const s = useUserStore();
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [now] = useState(() => Date.now());
  const flash = (m: string) => {
    setToast(m);
    setTimeout(() => setToast(null), 2600);
  };
  const run = async (key: string, fn: () => Promise<unknown>, amount: number) => {
    setBusy(key);
    try {
      await fn();
      sound.playPowerup();
      flash(`+${amount.toLocaleString()} Rival Coins`);
    } catch (e) {
      sound.playLose();
      flash(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  const w = s.wallet;
  const pct = Math.min(100, (w.earnedToday / Math.max(1, w.dailyCap)) * 100);
  const groups = [...new Set(s.achievements.map((a) => a.group))];

  return (
    <div className="w-full max-w-3xl mx-auto px-4 pb-8 space-y-6" data-testid="challenges">
      {toast && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-[80] ra-gold-btn font-black px-4 py-2 rounded-full flex items-center gap-2 text-sm" role="status">
          <Sparkles className="w-4 h-4" /> {toast}
        </div>
      )}

      {/* Today's earnings vs the daily limit */}
      <div className="ra-panel rounded-2xl p-4" data-testid="daily-earnings">
        <div className="flex items-center justify-between text-sm">
          <span className="font-black text-white">Earned today</span>
          <span className="flex items-center gap-1 font-black text-white tabular-nums">
            <RivalCoin size={16} /> {w.earnedToday.toLocaleString()} <span className="text-white/40 font-bold">/ {w.dailyCap.toLocaleString()}</span>
          </span>
        </div>
        <div className="mt-2 h-2 rounded-full bg-white/10 overflow-hidden">
          <div className="h-full rounded-full bg-gradient-to-r from-amber-300 to-[var(--ra-gold)]" style={{ width: `${pct}%` }} />
        </div>
        <p className="mt-1.5 text-[11px] text-white/45">Rewards count toward a daily limit of {w.dailyCap.toLocaleString()} RC (resets 00:00 UTC). Rewards you can’t claim today wait for tomorrow.</p>
      </div>

      {/* Daily login */}
      <div className="rounded-2xl p-4 flex items-center gap-4 border border-amber-300/20" style={{ background: 'linear-gradient(120deg, rgba(233,185,73,0.16), rgba(16,16,20,0.9) 60%)' }} data-testid="login-reward">
        <div className="w-12 h-12 rounded-2xl bg-black/40 flex items-center justify-center">
          <Flame className="w-6 h-6 text-orange-400" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="font-black text-white">Daily login</div>
          <div className="text-xs text-white/55">{s.login.streak > 0 ? `${s.login.streak}-day streak` : 'Start a streak'} · come back daily for up to 100 RC</div>
        </div>
        {s.login.claimedToday ? (
          <span className="text-xs font-black text-emerald-300 flex items-center gap-1">
            <Check className="w-4 h-4" /> Claimed
          </span>
        ) : (
          <button onClick={() => run('login', () => userStore.claimLogin(), s.login.nextReward)} disabled={busy === 'login'} className="h-10 px-4 rounded-full ra-gold-btn font-black text-sm flex items-center gap-1.5" data-testid="claim-login">
            <RivalCoin size={16} /> +{s.login.nextReward}
          </button>
        )}
      </div>

      {/* Daily challenges */}
      <Section icon={<CalendarCheck className="w-4 h-4" />} title="Daily challenges" note="New set every day.">
        {s.quests.map((q) => (
          <Row
            key={q.id}
            title={q.title}
            desc={q.description}
            progress={q.progress}
            target={q.target}
            reward={q.rewardCoins}
            completed={q.completed}
            claimed={q.claimed}
            busy={busy === q.id}
            onClaim={() => run(q.id, () => userStore.claimQuest(q.id), q.rewardCoins)}
            testid={`daily-${q.id}`}
          />
        ))}
        {s.quests.length === 0 && <p className="text-sm text-white/45">Loading…</p>}
      </Section>

      {/* Weekly challenges */}
      <Section icon={<CalendarRange className="w-4 h-4" />} title="Weekly challenges" note={`Resets in ${formatCountdown(msUntilWeekReset(now))} (Monday 00:00 UTC).`}>
        {s.weekly.challenges.map((c) => (
          <Row
            key={c.id}
            title={c.title}
            desc={c.description}
            progress={c.progress}
            target={c.target}
            reward={c.reward}
            completed={c.completed}
            claimed={c.claimed}
            busy={busy === c.id}
            onClaim={() => run(c.id, () => userStore.claimWeekly(c.id), c.reward)}
            testid={`weekly-${c.id}`}
          />
        ))}
      </Section>

      {/* Achievements */}
      <Section icon={<Medal className="w-4 h-4" />} title="Achievements" note={`${s.achievements.filter((a) => a.claimed).length} of ${s.achievements.length} earned. One-time rewards for skill and consistency.`}>
        {groups.map((g) => (
          <div key={g} className="space-y-2">
            <div className="text-[10px] font-black tracking-[0.2em] text-white/35 pt-1">{g.toUpperCase()}</div>
            {s.achievements
              .filter((a) => a.group === g)
              .map((a) => (
                <Row
                  key={a.id}
                  title={a.title}
                  desc={a.description}
                  progress={a.progress}
                  target={a.target}
                  reward={a.reward}
                  completed={a.completed}
                  claimed={a.claimed}
                  busy={busy === a.id}
                  onClaim={() => run(a.id, () => userStore.claimAchievement(a.id), a.reward)}
                  testid={`ach-${a.id}`}
                />
              ))}
          </div>
        ))}
      </Section>
    </div>
  );
}

function Section({ icon, title, note, children }: { icon: React.ReactNode; title: string; note: string; children: React.ReactNode }) {
  return (
    <section>
      <div className="flex items-center gap-2 text-white">
        <span className="text-[var(--ra-gold)]">{icon}</span>
        <h2 className="text-lg font-black">{title}</h2>
      </div>
      <p className="text-xs text-white/45 mb-3">{note}</p>
      <div className="space-y-2">{children}</div>
    </section>
  );
}

function Row(p: { title: string; desc: string; progress: number; target: number; reward: number; completed: boolean; claimed: boolean; busy: boolean; onClaim: () => void; testid: string }) {
  const pct = Math.min(100, (p.progress / Math.max(1, p.target)) * 100);
  return (
    <div className={`ra-panel rounded-xl p-3 flex items-center gap-3 ${p.claimed ? 'opacity-55' : ''}`} data-testid={p.testid}>
      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between gap-2">
          <span className="font-black text-sm text-white truncate">{p.title}</span>
          <span className="text-[11px] font-black text-amber-300 flex items-center gap-1 shrink-0">
            <RivalCoin size={12} /> {p.reward.toLocaleString()}
          </span>
        </div>
        <div className="text-[11px] text-white/50">{p.desc}</div>
        <div className="mt-1.5 flex items-center gap-2">
          <div className="flex-1 h-1.5 rounded-full bg-white/10 overflow-hidden">
            <div className={`h-full rounded-full ${p.completed ? 'bg-emerald-400' : 'bg-cyan-400'}`} style={{ width: `${pct}%` }} />
          </div>
          <span className="text-[10px] font-bold text-white/50 tabular-nums">
            {p.progress.toLocaleString()}/{p.target.toLocaleString()}
          </span>
        </div>
      </div>
      {p.claimed ? (
        <Check className="w-5 h-5 text-emerald-400 shrink-0" aria-label="Claimed" />
      ) : p.completed ? (
        <button onClick={p.onClaim} disabled={p.busy} className="h-9 px-3 rounded-full ra-gold-btn text-xs font-black shrink-0" data-testid={`${p.testid}-claim`}>
          Claim
        </button>
      ) : null}
    </div>
  );
}
