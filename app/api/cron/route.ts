import { engine, errorResponse, json, safeEqual } from '@/lib/server/backend';
import { flushPush, webPushSender } from '@/lib/server/push';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Scheduled sweep: settle contests whose window closed and open the next cups. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || !safeEqual(req.headers.get('authorization') ?? '', `Bearer ${secret}`)) return json({ error: 'unauthorized' }, 401);
  try {
    const eng = engine();
    const settled = await eng.tick();
    // Send anything still queued (e.g. results settled by this sweep).
    const push = await flushPush(eng.store, await webPushSender()).catch(() => null);
    return json({ settled, push });
  } catch (e) {
    return errorResponse(e);
  }
}
