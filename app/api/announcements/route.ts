import { NextResponse } from 'next/server';
import { engine } from '@/lib/server/backend';
import { recentAnnouncements } from '@/lib/server/engine';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Public winners ticker: the latest wins (username, game, type, score, prize). No sign-in needed. */
export async function GET() {
  try {
    const rows = await recentAnnouncements(engine().store, 20);
    return NextResponse.json({ rows }, { headers: { 'Cache-Control': 'public, s-maxage=15, stale-while-revalidate=60' } });
  } catch {
    return NextResponse.json({ rows: [] }, { headers: { 'Cache-Control': 'no-store' } });
  }
}
