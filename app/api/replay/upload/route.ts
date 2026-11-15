import { caller, engine, errorResponse, json, siteOrigin } from '@/lib/server/backend';
import { MAX_VIDEO_BYTES, saveVideo } from '@/lib/server/replays';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/**
 * POST the screen recording of a finished coin match.
 * Headers: Authorization (Firebase ID token), X-Run-Token, Content-Type video/mp4 | video/webm.
 * Body: the raw video (≤ 4.2 MB). Checks ownership, match type and file type on the server.
 */
export async function POST(req: Request) {
  try {
    const origin = req.headers.get('origin');
    if (origin && origin !== siteOrigin(req) && origin !== new URL(req.url).origin) return json({ error: 'bad_origin' }, 403);
    const len = Number(req.headers.get('content-length') ?? 0);
    if (len > MAX_VIDEO_BYTES) return json({ error: 'video_too_large' }, 413);
    const who = await caller(req);
    const bytes = Buffer.from(await req.arrayBuffer());
    if (bytes.length > MAX_VIDEO_BYTES) return json({ error: 'video_too_large' }, 413);
    const eng = engine();
    return json(await saveVideo(eng.store, who.uid, req.headers.get('x-run-token') ?? '', bytes, req.headers.get('content-type') ?? '', eng.time()));
  } catch (e) {
    return errorResponse(e);
  }
}
