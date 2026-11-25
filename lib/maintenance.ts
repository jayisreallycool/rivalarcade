/**
 * "Under construction" mode with a password bypass for the owner.
 *
 * LOCKED in production until launch: the site shows the construction screen whatever the
 * MAINTENANCE env var says (MAINTENANCE=off is ignored while LAUNCHED is false). On launch day,
 * set LAUNCHED = true below and redeploy; after that MAINTENANCE=off / on works as a switch.
 * Local test builds skip it unless MAINTENANCE=on.
 * Password: MAINTENANCE_PASSWORD env var if set, otherwise the built-in one (stored only as a
 * SHA-256 hash). Unlocking sets an HttpOnly cookie signed with HMAC-SHA256 that lasts 30 days.
 *
 * Uses Web Crypto only, so the same code runs in the middleware (edge) and API routes (node).
 */
export const BYPASS_COOKIE = 'ra_bypass';
export const BYPASS_DAYS = 30;
/**
 * One-time page pass: the owner types the password for EVERY page load. The password sets this
 * short-lived pass (good for one full page load, then the middleware clears it) next to the bypass
 * cookie. The bypass alone keeps the game's API and in-app navigation working while the page is
 * open, but a reload or a new visit shows the construction screen again.
 */
export const PASS_COOKIE = 'ra_pass';
export const PASS_SECONDS = 60;
const DEFAULT_PASSWORD_SHA256 = '29d807300a961b0cbdb4f22cc5db866a43d20d87b1e17b7f50c91bab25089940';

/** Flip to true (and redeploy) on launch day. Until then the site stays locked in production. */
export const LAUNCHED = false;

export function maintenanceOn() {
  const m = (process.env.MAINTENANCE ?? '').toLowerCase();
  if (m === 'on' || m === '1' || m === 'true') return true;
  // Test builds (in-memory backend) skip it unless forced on.
  const test = process.env.RA_TEST_BACKEND === 'memory' && !process.env.VERCEL;
  if (test) return false;
  // Locked until launch: an env var alone can't open the site.
  if (!LAUNCHED) return true;
  return !(m === 'off' || m === '0' || m === 'false');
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

async function sign(exp: number, kind = 'bypass') {
  return hex(await crypto.subtle.sign('HMAC', await key(), enc.encode(`${kind}.${exp}`)));
}

export async function makePass(now = Date.now()) {
  const exp = now + PASS_SECONDS * 1000;
  return `${exp}.${await sign(exp, 'pass')}`;
}

export async function passOk(token: string | undefined | null, now = Date.now()) {
  if (!token || token.length > 120) return false;
  const [e, sig] = token.split('.');
  const exp = Number(e);
  if (!Number.isFinite(exp) || exp < now || !sig) return false;
  return same(sig, await sign(exp, 'pass'));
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
