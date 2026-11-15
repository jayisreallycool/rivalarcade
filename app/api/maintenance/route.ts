import { NextResponse } from 'next/server';
import { BYPASS_COOKIE, BYPASS_DAYS, makeBypass, maintenanceOn, passwordOk } from '@/lib/maintenance';
import { clientIp } from '@/lib/server/backend';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** 10 password tries per IP per 15 minutes (per server instance). */
const tries = new Map<string, { at: number; n: number }>();

/** POST { password } → sets the bypass cookie. DELETE → removes it (lock yourself out again). */
export async function POST(req: Request) {
  const origin = req.headers.get('origin');
  if (origin && origin !== new URL(req.url).origin) return NextResponse.json({ error: 'bad_origin' }, { status: 403 });
  const ip = clientIp(req) ?? 'local';
  const now = Date.now();
  if (tries.size > 10_000) tries.clear();
  let t = tries.get(ip);
  if (!t || now - t.at > 15 * 60_000) tries.set(ip, (t = { at: now, n: 0 }));
  if (++t.n > 10) return NextResponse.json({ error: 'too_many_tries' }, { status: 429, headers: { 'Retry-After': '900' } });
  const body = (await req.json().catch(() => ({}))) as { password?: unknown };
  // A little delay on every attempt slows down guessing.
  await new Promise((r) => setTimeout(r, 400));
  if (!(await passwordOk(body.password))) return NextResponse.json({ error: 'wrong_password' }, { status: 401 });
  tries.delete(ip);
  const res = NextResponse.json({ ok: true, maintenance: maintenanceOn() });
  res.cookies.set(BYPASS_COOKIE, await makeBypass(now), { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: BYPASS_DAYS * 86_400 });
  return res;
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.set(BYPASS_COOKIE, '', { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: 0 });
  return res;
}
