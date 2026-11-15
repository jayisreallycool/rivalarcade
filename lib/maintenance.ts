/**
 * "Under construction" mode with a password bypass for the owner.
 *
 * ON by default in production. Turn it off with the env var MAINTENANCE=off (Vercel → Settings →
 * Environment Variables, then redeploy); MAINTENANCE=on forces it on (also in tests).
 * Password: MAINTENANCE_PASSWORD env var if set, otherwise the built-in one (stored only as a
 * SHA-256 hash). Unlocking sets an HttpOnly cookie signed with HMAC-SHA256 that lasts 30 days.
 *
 * Uses Web Crypto only, so the same code runs in the middleware (edge) and API routes (node).
 */
export const BYPASS_COOKIE = 'ra_bypass';
export const BYPASS_DAYS = 30;
const DEFAULT_PASSWORD_SHA256 = '29d807300a961b0cbdb4f22cc5db866a43d20d87b1e17b7f50c91bab25089940';

export function maintenanceOn() {
  const m = (process.env.MAINTENANCE ?? '').toLowerCase();
  if (m === 'off' || m === '0' || m === 'false') return false;
  if (m === 'on' || m === '1' || m === 'true') return true;
  // Test builds (in-memory backend) skip it unless forced on.
  const test = process.env.RA_TEST_BACKEND === 'memory' && !process.env.VERCEL;
  return !test;
}

const enc = new TextEncoder();
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

async function sha256(s: string) {
  return hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
}

/** Compare two equal-length hex strings without leaking where they differ. */
function same(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export async function passwordOk(input: unknown) {
  if (typeof input !== 'string' || !input || input.length > 200) return false;
  const want = process.env.MAINTENANCE_PASSWORD ? await sha256(process.env.MAINTENANCE_PASSWORD) : DEFAULT_PASSWORD_SHA256;
  return same(await sha256(input), want);
}

async function key() {
  // Rotating the password (or the secret) signs everyone out of the bypass.
  const secret = `${process.env.MAINTENANCE_SECRET || process.env.CRON_SECRET || 'ra-maintenance'}|${process.env.MAINTENANCE_PASSWORD ?? DEFAULT_PASSWORD_SHA256}`;
  return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
}

async function sign(exp: number) {
  return hex(await crypto.subtle.sign('HMAC', await key(), enc.encode(`bypass.${exp}`)));
}

export async function makeBypass(now = Date.now()) {
  const exp = now + BYPASS_DAYS * 86_400_000;
  return `${exp}.${await sign(exp)}`;
}

export async function bypassOk(token: string | undefined | null, now = Date.now()) {
  if (!token || token.length > 120) return false;
  const [e, sig] = token.split('.');
  const exp = Number(e);
  if (!Number.isFinite(exp) || exp < now || !sig) return false;
  return same(sig, await sign(exp));
}
