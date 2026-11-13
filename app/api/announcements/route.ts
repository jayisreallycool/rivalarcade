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
  if (!eng) return NextResponse.json({ rows: [], online: null, notice: null }, { headers: { 'Cache-Control': 'no-store' } });
  const [rows, online, n] = await Promise.all([
    recentAnnouncements(eng.store, 20).catch(() => []),
    playersOnline(eng.store, Date.now()).catch(() => null),
    eng.store.get<{ text: string; level: string; until: number }>('config/notice').catch(() => null),
  ]);
  // Site notice set from Admin → Broadcast (only text and level are public).
  const notice = n && n.until > Date.now() ? { text: n.text, level: n.level } : null;
  return NextResponse.json({ rows, online, notice }, { headers: { 'Cache-Control': 'public, s-maxage=15, stale-while-revalidate=60' } });
}
