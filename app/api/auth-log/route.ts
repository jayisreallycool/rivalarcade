import { NextResponse } from 'next/server';
import { firestoreDb } from '@/lib/server/firestore-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Sign-in problems reported by the app (error code + Firebase's message, phone numbers stripped),
 * so setup issues can be diagnosed from /api/health without asking players for screenshots.
 */
let windowStart = 0;
let count = 0;
const clean = (v: unknown, n: number) => String(v ?? '').replace(/\+?\d[\d\s().-]{6,}\d/g, '[number]').slice(0, n);

export async function POST(req: Request) {
  const now = Date.now();
  if (now - windowStart > 60_000) {
    windowStart = now;
    count = 0;
  }
  if (++count > 30) return NextResponse.json({ ok: false }, { status: 429 });
  try {
    const raw = await req.text();
    if (raw.length > 4000) return NextResponse.json({ ok: false }, { status: 413 });
    const b = JSON.parse(raw) as Record<string, unknown>;
    await firestoreDb()
      .collection('_authlog')
      .add({ at: now, step: clean(b.step, 40), code: clean(b.code, 80), message: clean(b.message, 400), ua: clean(req.headers.get('user-agent'), 140), host: clean(req.headers.get('host'), 80) });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
}
