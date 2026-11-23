import { AppError } from './engine';
import { clientIp } from './backend';

export { clientIp };

/**
 * Admin access control. Applied by /api/rpc to every `admin*` call before it reaches the
 * handlers (which check the role again themselves — two independent checks).
 *
 *   Roles come only from server env vars, never from the database or the browser:
 *     ADMIN_UIDS      comma-separated Firebase uids — owners: everything
 *     MODERATOR_UIDS  comma-separated Firebase uids — players, reports, flags, audit (read)
 *
 *   Every admin call must also pass:
 *     - a verified phone number on the signed-in account
 *     - a recent sign-in: the token's auth_time within ADMIN_SESSION_HOURS (default 12)
 *     - same-origin request (Origin header, when present, must match the site)
 *     - optional IP allowlist: ADMIN_IP_ALLOWLIST (comma-separated IPs)
 *     - rate limits: 90 admin calls / minute, 20 changes / minute per admin
 *   Large coin adjustments need a typed confirmation (see adminAdjustCoins).
 */

export type AdminRole = 'owner' | 'moderator';

const list = (v: string | undefined) =>
  (v ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

export function adminRole(uid: string): AdminRole | null {
  if (list(process.env.ADMIN_UIDS).includes(uid)) return 'owner';
  if (list(process.env.MODERATOR_UIDS).includes(uid)) return 'moderator';
  return null;
}

export const adminUids = () => ({ owners: list(process.env.ADMIN_UIDS), moderators: list(process.env.MODERATOR_UIDS) });

/** Calls a moderator may make. Anything else starting with "admin" is owner-only. */
const MODERATOR_FNS = new Set([
  'adminMe',
  'adminAnalytics',
  'adminOverview',
  'adminSearch',
  'adminUser',
  'adminSetBan',
  'adminReports',
  'adminResolveReport',
  'adminSuspicious',
  'adminModerate',
  'adminResult',
  'adminAudit',
  'adminCatalog',
  'adminBroadcasts',
  'adminInsights',
  'adminLive',
  'adminKick',
  'adminMessage',
  'adminPlayers',
]);

/** Read-only calls (everything else counts against the change limit). */
const READ_FNS = new Set([
  'adminMe',
  'adminAnalytics',
  'adminOverview',
  'adminSearch',
  'adminUser',
  'adminReports',
  'adminSuspicious',
  'adminResult',
  'adminAudit',
  'adminCatalog',
  'adminSales',
  'adminBroadcasts',
  'adminInsights',
  'adminLive',
  'adminPlayers',
]);

export const isAdminFn = (fn: string) => /^admin[A-Z]/.test(fn);
export const canCall = (role: AdminRole, fn: string) => role === 'owner' || MODERATOR_FNS.has(fn);

export const SESSION_HOURS = () => {
  const h = Number(process.env.ADMIN_SESSION_HOURS);
  return Number.isFinite(h) && h > 0 ? Math.min(h, 24 * 30) : 12;
};

const CALLS = new Map<string, number[]>();
const WRITES = new Map<string, number[]>();
/** Recent refused admin attempts (per server instance), shown on the Security page. */
export const DENIED: { at: number; uid: string; fn: string; reason: string; ip: string | null }[] = [];

function hit(map: Map<string, number[]>, key: string, max: number, now: number) {
  const recent = (map.get(key) ?? []).filter((t) => t > now - 60_000);
  if (recent.length >= max) return false;
  recent.push(now);
  map.set(key, recent);
  if (map.size > 500) map.clear();
  return true;
}


export interface AdminCaller {
  uid: string;
  phone: string | null;
  /** Seconds since epoch of the last real sign-in (Firebase auth_time). */
  authTime: number;
}

/**
 * Throws unless this caller may make this admin call right now. Returns the role and how long
 * ago they signed in. `siteOrigin` is the expected browser origin.
 */
export function adminGate(req: Request, who: AdminCaller, fn: string, siteOrigin: string, now = Date.now()) {
  const ip = clientIp(req);
  const deny = (reason: string, status = 403): never => {
    DENIED.unshift({ at: now, uid: who.uid, fn, reason, ip });
    DENIED.length = Math.min(DENIED.length, 50);
    console.warn(`[admin] denied ${fn} for ${who.uid}: ${reason}`);
    throw new AppError(reason, status);
  };
  const role = adminRole(who.uid);
  if (!role) deny('forbidden');
  if (!canCall(role!, fn)) deny('forbidden_role');
  if (!who.phone) deny('admin_needs_phone');
  const origin = req.headers.get('origin');
  if (origin && origin.replace(/\/$/, '') !== siteOrigin.replace(/\/$/, '') && origin !== new URL(req.url).origin) deny('bad_origin');
  const allow = list(process.env.ADMIN_IP_ALLOWLIST);
  if (allow.length && (!ip || !allow.includes(ip))) deny('ip_not_allowed');
  const ageMs = now - who.authTime * 1000;
  if (!(ageMs >= 0 && ageMs <= SESSION_HOURS() * 3_600_000)) deny('reauth_required', 401);
  if (!hit(CALLS, who.uid, 90, now)) deny('rate_limited', 429);
  if (!READ_FNS.has(fn) && !hit(WRITES, who.uid, 20, now)) deny('rate_limited', 429);
  return { role: role!, sessionAgeMs: ageMs, ip };
}
