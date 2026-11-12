import { NextResponse } from 'next/server';
import { engine } from '@/lib/server/backend';
import { recentAnnouncements } from '@/lib/server/engine';
import { playersOnline } from '@/lib/server/social';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Public, no sign-in: the latest wins for the ticker and how many players are online now. */
export async function GET() {
  const eng = (() => {
    try {
      return engine();
    } catch {
      return null;
    }
  })();
  if (!eng) return NextResponse.json({ rows: [], online: null }, { headers: { 'Cache-Control': 'no-store' } });
  const [rows, online] = await Promise.all([recentAnnouncements(eng.store, 20).catch(() => []), playersOnline(eng.store, Date.now()).catch(() => null)]);
  return NextResponse.json({ rows, online }, { headers: { 'Cache-Control': 'public, s-maxage=15, stale-while-revalidate=60' } });
}
