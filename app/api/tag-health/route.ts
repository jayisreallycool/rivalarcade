import { engine } from '@/lib/server/backend';
import { recordTagHealth } from '@/lib/server/ga';

export const dynamic = 'force-dynamic';

/**
 * One report per browser session (sent ~8 s after a page loads): did Google's tag load in this
 * visitor's browser, and did data go out to Google Analytics? Counted per hour so Admin →
 * Analytics can show whether tracking is really working for real visitors (ad blockers included).
 * Allowed while the site is under construction (that's where today's visitors are).
 */
export async function POST(req: Request) {
  try {
    const origin = req.headers.get('origin');
    if (origin && origin !== new URL(req.url).origin) return Response.json({ error: 'bad_origin' }, { status: 403 });
    const raw = await req.text();
    if (raw.length > 300) return Response.json({ error: 'too_large' }, { status: 413 });
    const b = JSON.parse(raw || '{}') as { loaded?: unknown; sent?: unknown; page?: unknown };
    await recordTagHealth(engine().store, { loaded: b.loaded === true, sent: b.sent === true, page: typeof b.page === 'string' ? b.page : '' }, Date.now());
    return new Response(null, { status: 204 });
  } catch {
    return Response.json({ error: 'bad_request' }, { status: 400 });
  }
}
