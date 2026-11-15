import { json, testBackend } from '@/lib/server/backend';
import { memSig, memVideo } from '@/lib/server/replays';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Test builds only: serves recordings kept in memory (with byte ranges, which Safari needs). */
export async function GET(req: Request) {
  if (!testBackend()) return json({ error: 'not_found' }, 404);
  const u = new URL(req.url);
  const k = u.searchParams.get('k') ?? '';
  if (u.searchParams.get('s') !== memSig(k)) return json({ error: 'forbidden' }, 403);
  const v = memVideo(k);
  if (!v) return json({ error: 'not_found' }, 404);
  const total = v.bytes.length;
  const m = /bytes=(\d+)-(\d*)/.exec(req.headers.get('range') ?? '');
  if (m) {
    const start = Number(m[1]);
    const end = Math.min(total - 1, m[2] ? Number(m[2]) : total - 1);
    return new Response(new Uint8Array(v.bytes.subarray(start, end + 1)), { status: 206, headers: { 'content-type': v.mime, 'content-range': `bytes ${start}-${end}/${total}`, 'accept-ranges': 'bytes', 'content-length': String(end - start + 1) } });
  }
  return new Response(new Uint8Array(v.bytes), { headers: { 'content-type': v.mime, 'accept-ranges': 'bytes', 'content-length': String(total) } });
}
