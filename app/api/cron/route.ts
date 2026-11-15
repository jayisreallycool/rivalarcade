import { engine, errorResponse, json, safeEqual } from '@/lib/server/backend';
import { flushPush, webPushSender } from '@/lib/server/push';
import { sweepPresence } from '@/lib/server/presence';
import { sweepInsights } from '@/lib/server/insights';
import { sweepReminders } from '@/lib/server/reminders';
import { Brackets } from '@/lib/server/brackets';
import { sweepReplays } from '@/lib/server/replays';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Scheduled sweep: settle contests whose window closed and open the next cups. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || !safeEqual(req.headers.get('authorization') ?? '', `Bearer ${secret}`)) return json({ error: 'unauthorized' }, 401);
  try {
    const eng = engine();
    const settled = await eng.tick();
    const knockouts = await new Brackets(eng).sweep().catch(() => null);
    const reminders = await sweepReminders(eng.store, Date.now(), 400).catch(() => null);
    // Send anything still queued (e.g. results settled by this sweep).
    const push = await flushPush(eng.store, await webPushSender()).catch(() => null);
    const presence = await sweepPresence(eng.store, Date.now()).catch(() => null);
    const insights = await sweepInsights(eng.store, Date.now()).catch(() => null);
    const replays = await sweepReplays(eng.store, Date.now()).catch(() => null);
    return json({ settled, knockouts, reminders, push, presence, insights, replays });
  } catch (e) {
    return errorResponse(e);
  }
}
