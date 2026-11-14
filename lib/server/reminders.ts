import type { Store } from './store';
import { notify, utcDay, type UserDoc } from './engine';

/**
 * Re-engagement reminders, sent to players' devices at the right moment:
 *
 *   spin    "Your Lucky Spin is ready"           when the 5-hour cooldown ends
 *   streak  "Your login streak ends tonight"      20:00 UTC the day after a claim, if not claimed yet
 *   cup     "Your cup ends in 1 hour"             1 h before a joined cup closes, if not played yet
 *
 *   reminders/{uid}_{kind}   { uid, kind, due, ref }    (one pending reminder per kind per player)
 *
 * Scheduled right after the action (spin, daily claim, cup join) and sent by `sweepReminders`,
 * which runs from the cron route and opportunistically from heartbeats. Each is re-checked
 * before sending (already spun? already claimed? already played?) and skipped if the player
 * turned reminders off, has no devices, or already got 3 reminders today.
 */
export type ReminderKind = 'spin' | 'streak' | 'cup';
const DAILY_CAP = 3;
const LATE = 3 * 3_600_000; // older than this when found → too stale to be useful, dropped

export async function schedule(store: Store, uid: string, kind: ReminderKind, due: number, ref = '') {
  await store.run(async (tx) => {
    tx.set(`reminders/${uid}_${kind}`, { uid, kind, due, ref });
  });
}

/** Called after successful app calls (see app/api/rpc). Never throws. */
export async function afterCall(store: Store, uid: string, fn: string, args: Record<string, unknown>, now: number) {
  try {
    if (fn === 'spin') {
      const u = await store.get<UserDoc>(`users/${uid}`);
      const next = u?.spin?.free ? 0 : u?.spin?.nextAt ?? 0;
      if (next > now) await schedule(store, uid, 'spin', next);
    } else if (fn === 'claimLogin') {
      const u = await store.get<UserDoc>(`users/${uid}`);
      if ((u?.login?.streak ?? 0) >= 2) {
        const tomorrow = new Date(`${utcDay(now + 86_400_000)}T20:00:00Z`).getTime();
        await schedule(store, uid, 'streak', tomorrow, String(u!.login!.streak));
      }
    } else if (fn === 'joinCup' && typeof args.contestId === 'string') {
      const c = await store.get<{ closesAt: number }>(`contests/${args.contestId}`);
      if (c && c.closesAt - 3_600_000 > now) await schedule(store, uid, 'cup', c.closesAt - 3_600_000, args.contestId);
    }
  } catch (e) {
    console.warn('[reminders]', (e as Error).message);
  }
}

type Rem = { uid: string; kind: ReminderKind; due: number; ref: string };

async function message(store: Store, r: Rem, u: UserDoc, now: number): Promise<{ title: string; body: string; type: string; ref: string } | null> {
  switch (r.kind) {
    case 'spin':
      if (u.spin && !u.spin.free && u.spin.nextAt > now + 60_000) return null; // spun again since
      return { type: 'spin', ref: 'spin', title: 'Your Lucky Spin is ready 🎡', body: 'Spin for coins, 2× boosts and mystery items.' };
    case 'streak': {
      if (u.login?.last === utcDay(now)) return null; // already claimed today
      if (u.login?.last !== utcDay(now - 86_400_000)) return null; // streak already gone
      return { type: 'streak', ref: 'streak', title: `Keep your ${u.login.streak}-day streak 🔥`, body: 'Claim today’s login reward before midnight UTC or it resets.' };
    }
    case 'cup': {
      const [c, e] = await Promise.all([store.get<{ status: string; closesAt: number; title?: string; gameId: string }>(`contests/${r.ref}`), store.get<{ startedAt?: number | null }>(`contests/${r.ref}/entries/${r.uid}`)]);
      if (!c || c.status === 'settled' || c.status === 'cancelled' || c.closesAt <= now || !e || e.startedAt) return null;
      const mins = Math.max(1, Math.round((c.closesAt - now) / 60_000));
      return { type: 'cup', ref: r.ref, title: `${c.title ?? 'Your cup'} ends in ${mins >= 60 ? '1 hour' : `${mins} min`} ⏳`, body: 'You haven’t played your run yet — one try, best score wins.' };
    }
  }
}

/** Send every reminder that is due. Returns how many went out. */
export async function sweepReminders(store: Store, now: number, max = 100) {
  const due = await store.query<Rem>('reminders', { where: [['due', '<=', now]], limit: max });
  if (!due.length) return { sent: 0, skipped: 0 };
  // Claim them first (delete), so two servers sweeping at once can't both send.
  await store.run(async (tx) => {
    for (const r of due) tx.del(r.path);
  });
  let sent = 0;
  let skipped = 0;
  const today = utcDay(now);
  for (const { data: r } of due) {
    try {
      if (now - r.due > LATE) {
        skipped++;
        continue;
      }
      const ok = await store.run(async (tx) => {
        const u = await tx.get<UserDoc & { remindLog?: { day: string; n: number } }>(`users/${r.uid}`);
        if (!u || u.banned || u.settings?.reminders === false) return false;
        const devices = await tx.query(`users/${r.uid}/push`, { limit: 1 });
        if (!devices.length) return false;
        const log = u.remindLog?.day === today ? u.remindLog : { day: today, n: 0 };
        if (log.n >= DAILY_CAP) return false;
        const m = await message(store, r, u, now);
        if (!m) return false;
        tx.merge(`users/${r.uid}`, { remindLog: { day: today, n: log.n + 1 } });
        notify(tx, r.uid, { type: m.type, title: m.title, body: m.body, ref: m.ref, push: true }, now, `remind_${r.kind}_${today}_${m.ref}`.slice(0, 120));
        return true;
      });
      if (ok) sent++;
      else skipped++;
    } catch (e) {
      skipped++;
      console.warn('[reminders]', (e as Error).message);
    }
  }
  return { sent, skipped };
}

let lastSweep = 0;
/** At most once a minute per server instance; used from busy routes so reminders go out on time without a frequent cron. */
export function sweepSoon(now: number) {
  if (now - lastSweep < 60_000) return false;
  lastSweep = now;
  return true;
}
