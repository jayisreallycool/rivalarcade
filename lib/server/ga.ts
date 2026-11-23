import { createSign } from 'node:crypto';
import type { Store } from './store';

/**
 * Google Analytics 4.
 *
 *  · Tag (page views + events in the browser): the measurement ID ("G-XXXXXXX").
 *  · Admin dashboard (realtime + reports): the GA4 Data API, read with a Google Cloud service
 *    account that has Viewer access on the property, plus the numeric property ID.
 *
 * Settings come from env vars first, then from the admin console (Analytics → Setup):
 *   GA_MEASUREMENT_ID (or NEXT_PUBLIC_GA_ID)   G-XXXXXXX
 *   GA_PROPERTY_ID                             123456789
 *   GA_SERVICE_ACCOUNT                         the service-account JSON key (raw or base64)
 * Saved in the database: settings/analytics { measurementId, propertyId } and secrets/ga { key }.
 * secrets/* is never readable from a browser (firestore.rules denies everything outside users/*)
 * and the private key is never sent back to the console.
 */

export interface GaSettings {
  measurementId: string;
  /** Google Ads tag ("AW-…"), loaded with the same gtag script */
  adsId: string;
  propertyId: string;
  /** where each value came from */
  source: { measurementId: 'env' | 'console' | 'default' | 'none'; adsId: 'env' | 'console' | 'default' | 'none'; propertyId: 'env' | 'console' | 'none'; key: 'env' | 'console' | 'none' };
  /** service account e-mail (to show in the console; never the key) */
  clientEmail: string;
}
interface SaKey {
  client_email: string;
  private_key: string;
}

export const MEASUREMENT_RE = /^G-[A-Z0-9]{4,14}$/;
export const ADS_RE = /^AW-\d{6,14}$/;
/** The site's Google Ads tag (public ID). Override with GOOGLE_ADS_ID or Admin → Analytics. */
export const DEFAULT_ADS_ID = 'AW-992993721';
/** The site's GA4 web stream (public ID). Override with GA_MEASUREMENT_ID or Admin → Analytics. */
export const DEFAULT_MEASUREMENT_ID = 'G-546HXFX1TY';
export const PROPERTY_RE = /^\d{5,14}$/;

function parseKey(raw: string | undefined | null): SaKey | null {
  if (!raw) return null;
  let txt = raw.trim();
  if (!txt.startsWith('{')) {
    try {
      txt = Buffer.from(txt, 'base64').toString('utf8');
    } catch {
      return null;
    }
  }
  try {
    const j = JSON.parse(txt) as Partial<SaKey> & { type?: string };
    if (typeof j.client_email !== 'string' || typeof j.private_key !== 'string') return null;
    if (!/BEGIN (RSA )?PRIVATE KEY/.test(j.private_key)) return null;
    return { client_email: j.client_email, private_key: j.private_key.replace(/\\n/g, '\n') };
  } catch {
    return null;
  }
}
/** Validate a pasted service-account key; returns an error code or null. */
export function checkServiceAccount(raw: string): string | null {
  const k = parseKey(raw);
  if (!k) return 'bad_service_account';
  if (!/@.*\.iam\.gserviceaccount\.com$/.test(k.client_email)) return 'bad_service_account';
  return null;
}

let cfgCache: { at: number; v: GaSettings & { key: SaKey | null } } | null = null;
export function clearGaCache() {
  cfgCache = null;
  tokenCache = null;
  dashCache.clear();
}

async function settings(store: Store, now = Date.now()): Promise<GaSettings & { key: SaKey | null }> {
  if (cfgCache && now - cfgCache.at < 60_000) return cfgCache.v;
  const envM = (process.env.GA_MEASUREMENT_ID || process.env.NEXT_PUBLIC_GA_ID || '').trim();
  const envP = (process.env.GA_PROPERTY_ID || '').trim();
  const envK = parseKey(process.env.GA_SERVICE_ACCOUNT);
  const envA = (process.env.GOOGLE_ADS_ID || '').trim();
  let doc: { measurementId?: string; propertyId?: string; adsId?: string } | null = null;
  let sec: { key?: string } | null = null;
  try {
    [doc, sec] = await Promise.all([store.get<{ measurementId?: string; propertyId?: string; adsId?: string }>('settings/analytics'), envK ? Promise.resolve(null) : store.get<{ key?: string }>('secrets/ga')]);
  } catch {
    /* database unavailable: env only */
  }
  const dbK = envK ? null : parseKey(sec?.key);
  const key = envK ?? dbK;
  const v = {
    // measurementId: env → console (an empty string saved there switches GA off) → built-in default
    measurementId: MEASUREMENT_RE.test(envM) ? envM : doc && typeof doc.measurementId === 'string' && (doc.measurementId === '' || MEASUREMENT_RE.test(doc.measurementId)) ? doc.measurementId : DEFAULT_MEASUREMENT_ID,
    propertyId: PROPERTY_RE.test(envP) ? envP : doc?.propertyId && PROPERTY_RE.test(doc.propertyId) ? doc.propertyId : '',
    // adsId: env → console (an empty string saved there switches Ads off) → built-in default
    adsId: ADS_RE.test(envA) ? envA : doc && typeof doc.adsId === 'string' ? (ADS_RE.test(doc.adsId) ? doc.adsId : '') : DEFAULT_ADS_ID,
    source: {
      measurementId: MEASUREMENT_RE.test(envM) ? 'env' : doc && typeof doc.measurementId === 'string' && (doc.measurementId === '' || MEASUREMENT_RE.test(doc.measurementId)) ? (doc.measurementId ? 'console' : 'none') : 'default',
      adsId: ADS_RE.test(envA) ? 'env' : doc && typeof doc.adsId === 'string' ? (doc.adsId ? 'console' : 'none') : 'default',
      propertyId: PROPERTY_RE.test(envP) ? 'env' : doc?.propertyId ? 'console' : 'none',
      key: envK ? 'env' : dbK ? 'console' : 'none',
    },
    clientEmail: key?.client_email ?? '',
    key,
  } as GaSettings & { key: SaKey | null };
  cfgCache = { at: now, v };
  return v;
}

/** The measurement ID for the page tag (cached; never throws). */
export async function gaMeasurementId(store: Store | null): Promise<string> {
  return (await gaTagIds(store)).ga;
}

/** Tag IDs for every page: GA4 measurement ID + Google Ads ID (cached; never throws). */
export async function gaTagIds(store: Store | null): Promise<{ ga: string; ads: string }> {
  const envM = (process.env.GA_MEASUREMENT_ID || process.env.NEXT_PUBLIC_GA_ID || '').trim();
  const envA = (process.env.GOOGLE_ADS_ID || '').trim();
  const fallback = { ga: MEASUREMENT_RE.test(envM) ? envM : DEFAULT_MEASUREMENT_ID, ads: ADS_RE.test(envA) ? envA : DEFAULT_ADS_ID };
  if (!store) return fallback;
  try {
    const s = await settings(store);
    return { ga: s.measurementId, ads: s.adsId };
  } catch {
    return fallback;
  }
}

export async function gaSettings(store: Store): Promise<GaSettings> {
  const { key: _k, ...rest } = await settings(store);
  void _k;
  return rest;
}

export async function saveGaSettings(store: Store, by: string, patch: { measurementId?: string; propertyId?: string; adsId?: string; serviceAccount?: string | null }, now: number) {
  await store.run(async (tx) => {
    const cur = (await tx.get<{ measurementId?: string; propertyId?: string; adsId?: string }>('settings/analytics')) ?? {};
    tx.set('settings/analytics', {
      ...(patch.measurementId !== undefined ? { measurementId: patch.measurementId } : cur.measurementId !== undefined ? { measurementId: cur.measurementId } : {}),
      ...(patch.adsId !== undefined ? { adsId: patch.adsId } : cur.adsId !== undefined ? { adsId: cur.adsId } : {}),
      propertyId: patch.propertyId !== undefined ? patch.propertyId : (cur.propertyId ?? ''),
      updatedAt: now,
      updatedBy: by,
    });
    if (patch.serviceAccount === null) tx.del('secrets/ga');
    else if (patch.serviceAccount) tx.set('secrets/ga', { key: patch.serviceAccount, updatedAt: now, updatedBy: by });
  });
  clearGaCache();
}

// ------------------------------------------------------------------------------------- Data API

let tokenCache: { token: string; exp: number; email: string } | null = null;
const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

async function accessToken(key: SaKey): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (tokenCache && tokenCache.email === key.client_email && tokenCache.exp - 60 > now) return tokenCache.token;
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64url(JSON.stringify({ iss: key.client_email, scope: 'https://www.googleapis.com/auth/analytics.readonly', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }));
  const signer = createSign('RSA-SHA256');
  signer.update(`${head}.${claim}`);
  const jwt = `${head}.${claim}.${b64url(signer.sign(key.private_key))}`;
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }),
    signal: AbortSignal.timeout(15_000),
  });
  const j = (await r.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string; error_description?: string };
  if (!r.ok || !j.access_token) throw new GaError('auth', j.error_description || j.error || `token_${r.status}`);
  tokenCache = { token: j.access_token, exp: now + (j.expires_in ?? 3600), email: key.client_email };
  return j.access_token;
}

export class GaError extends Error {
  constructor(
    public kind: 'auth' | 'permission' | 'api_disabled' | 'property' | 'quota' | 'other',
    msg: string,
  ) {
    super(msg);
  }
}

type Row = { dimensionValues?: { value?: string }[]; metricValues?: { value?: string }[] };
interface ReportRes {
  rows?: Row[];
  totals?: Row[];
}

async function call(key: SaKey, propertyId: string, method: 'runRealtimeReport' | 'runReport', body: object): Promise<ReportRes> {
  const token = await accessToken(key);
  const r = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:${method}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  const j = (await r.json().catch(() => ({}))) as ReportRes & { error?: { message?: string; status?: string } };
  if (!r.ok) {
    const m = j.error?.message ?? `ga_${r.status}`;
    const kind = /has not been used in project|is disabled|SERVICE_DISABLED|accessNotConfigured/i.test(m) ? 'api_disabled' : r.status === 403 ? 'permission' : r.status === 404 || /property/i.test(m) ? 'property' : r.status === 429 ? 'quota' : r.status === 401 ? 'auth' : 'other';
    throw new GaError(kind, m);
  }
  return j;
}

const rowsOf = (res: ReportRes, metrics = 1) =>
  (res.rows ?? []).map((r) => ({
    key: r.dimensionValues?.map((d) => d.value ?? '') ?? [],
    vals: Array.from({ length: metrics }, (_, i) => Number(r.metricValues?.[i]?.value ?? 0)),
  }));

export interface GaRealtime {
  active: number;
  byMinute: number[]; // 30 → 0 minutes ago
  countries: { name: string; users: number }[];
  pages: { name: string; users: number }[];
  devices: { name: string; users: number }[];
  events: { name: string; count: number }[];
}
export interface GaReport {
  days: number;
  totals: { users: number; newUsers: number; sessions: number; views: number; engagementSec: number; events: number };
  daily: { date: string; users: number; views: number }[];
  pages: { name: string; views: number; users: number }[];
  sources: { name: string; sessions: number }[];
  countries: { name: string; users: number }[];
  devices: { name: string; users: number }[];
  events: { name: string; count: number }[];
}

const dashCache = new Map<string, { at: number; v: unknown }>();
async function cached<T>(k: string, ms: number, f: () => Promise<T>): Promise<T> {
  const c = dashCache.get(k);
  if (c && Date.now() - c.at < ms) return c.v as T;
  const v = await f();
  dashCache.set(k, { at: Date.now(), v });
  return v;
}

async function realtime(key: SaKey, prop: string): Promise<GaRealtime> {
  const one = (dim: string, limit = 8) => call(key, prop, 'runRealtimeReport', { dimensions: [{ name: dim }], metrics: [{ name: 'activeUsers' }], limit, orderBys: [{ metric: { metricName: 'activeUsers' }, desc: true }] });
  const [tot, minutes, countries, pages, devices, events] = await Promise.all([
    call(key, prop, 'runRealtimeReport', { metrics: [{ name: 'activeUsers' }] }),
    call(key, prop, 'runRealtimeReport', { dimensions: [{ name: 'minutesAgo' }], metrics: [{ name: 'activeUsers' }], limit: 31 }),
    one('country'),
    one('unifiedScreenName'),
    one('deviceCategory', 4),
    call(key, prop, 'runRealtimeReport', { dimensions: [{ name: 'eventName' }], metrics: [{ name: 'eventCount' }], limit: 10, orderBys: [{ metric: { metricName: 'eventCount' }, desc: true }] }),
  ]);
  const byMinute = Array.from({ length: 30 }, () => 0);
  for (const r of rowsOf(minutes)) {
    const m = Number(r.key[0]);
    if (m >= 0 && m < 30) byMinute[29 - m] = r.vals[0];
  }
  const list = (res: ReportRes) => rowsOf(res).map((r) => ({ name: r.key[0] || '(not set)', users: r.vals[0] }));
  return {
    active: Number(tot.rows?.[0]?.metricValues?.[0]?.value ?? 0),
    byMinute,
    countries: list(countries),
    pages: list(pages),
    devices: list(devices),
    events: rowsOf(events).map((r) => ({ name: r.key[0], count: r.vals[0] })),
  };
}

async function report(key: SaKey, prop: string, days: number): Promise<GaReport> {
  const dateRanges = [{ startDate: `${days}daysAgo`, endDate: 'today' }];
  const q = (dims: string[], metrics: string[], limit = 10, order?: string) =>
    call(key, prop, 'runReport', { dateRanges, dimensions: dims.map((name) => ({ name })), metrics: metrics.map((name) => ({ name })), limit, ...(order ? { orderBys: [{ metric: { metricName: order }, desc: true }] } : {}) });
  const [tot, daily, pages, sources, countries, devices, events] = await Promise.all([
    q([], ['totalUsers', 'newUsers', 'sessions', 'screenPageViews', 'userEngagementDuration', 'eventCount']),
    call(key, prop, 'runReport', { dateRanges, dimensions: [{ name: 'date' }], metrics: [{ name: 'totalUsers' }, { name: 'screenPageViews' }], orderBys: [{ dimension: { dimensionName: 'date' } }], limit: 100 }),
    q(['unifiedScreenName'], ['screenPageViews', 'totalUsers'], 10, 'screenPageViews'),
    q(['sessionSourceMedium'], ['sessions'], 10, 'sessions'),
    q(['country'], ['totalUsers'], 10, 'totalUsers'),
    q(['deviceCategory'], ['totalUsers'], 5, 'totalUsers'),
    q(['eventName'], ['eventCount'], 12, 'eventCount'),
  ]);
  const t = tot.rows?.[0]?.metricValues?.map((m) => Number(m.value ?? 0)) ?? [];
  return {
    days,
    totals: { users: t[0] ?? 0, newUsers: t[1] ?? 0, sessions: t[2] ?? 0, views: t[3] ?? 0, engagementSec: t[4] ?? 0, events: t[5] ?? 0 },
    daily: rowsOf(daily, 2).map((r) => ({ date: r.key[0], users: r.vals[0], views: r.vals[1] })),
    pages: rowsOf(pages, 2).map((r) => ({ name: r.key[0] || '(not set)', views: r.vals[0], users: r.vals[1] })),
    sources: rowsOf(sources).map((r) => ({ name: r.key[0] || '(direct)', sessions: r.vals[0] })),
    countries: rowsOf(countries).map((r) => ({ name: r.key[0] || '(not set)', users: r.vals[0] })),
    devices: rowsOf(devices).map((r) => ({ name: r.key[0] || '(not set)', users: r.vals[0] })),
    events: rowsOf(events).map((r) => ({ name: r.key[0], count: r.vals[0] })),
  };
}

const FIX: Record<GaError['kind'], string> = {
  api_disabled: 'The Google Analytics Data API is turned off in the service account’s Google Cloud project. Open the link below, click Enable, wait 2–5 minutes, then refresh.',
  auth: 'Google rejected the service-account key. Paste a fresh JSON key (IAM → Service accounts → Keys → Add key → JSON).',
  permission: 'The service account has no access to this property. In GA: Admin → Property access management → + → add the service-account e-mail as Viewer.',
  property: 'Property not found. Use the numeric Property ID from GA Admin → Property details (not the G- measurement ID). Also enable the "Google Analytics Data API" in the service account’s Google Cloud project.',
  quota: 'Google Analytics quota reached for now; the dashboard will retry shortly.',
  other: 'Google Analytics returned an error.',
};

export interface GaDashboard {
  settings: GaSettings;
  tag: boolean;
  data: boolean;
  realtime?: GaRealtime;
  report?: GaReport;
  error?: { kind: GaError['kind']; message: string; fix: string; link?: string };
}

/** Everything the admin Analytics page shows. Realtime is cached 20 s, reports 5 min. */
export async function gaDashboard(store: Store, days: number, opts: { realtimeOnly?: boolean } = {}): Promise<GaDashboard> {
  const s = await settings(store);
  const { key, ...pub } = s;
  const out: GaDashboard = { settings: pub, tag: !!s.measurementId, data: !!(key && s.propertyId) };
  if (!key || !s.propertyId) return out;
  try {
    out.realtime = await cached(`rt:${s.propertyId}`, 20_000, () => realtime(key, s.propertyId));
    if (!opts.realtimeOnly) out.report = await cached(`rep:${s.propertyId}:${days}`, 300_000, () => report(key, s.propertyId, days));
  } catch (e) {
    const kind = e instanceof GaError ? e.kind : 'other';
    const message = String((e as Error).message ?? e).slice(0, 400);
    const proj = /project[ =](\d{6,})/.exec(message)?.[1];
    out.error = { kind, message, fix: FIX[kind], ...(kind === 'api_disabled' ? { link: `https://console.cloud.google.com/apis/library/analyticsdata.googleapis.com${proj ? `?project=${proj}` : ''}` } : {}) };
  }
  return out;
}

// ------------------------------------------------------------------------------- tag health

export interface TagHealthHour {
  hour: string; // yyyy-mm-ddThh (UTC)
  loads: number; // browser sessions that reported
  loaded: number; // Google's tag loaded
  sent: number; // data went out to Google Analytics
  lock: number; // reports from the under-construction page
}
const hourKey = (t: number) => new Date(t).toISOString().slice(0, 13);

/** Count one browser's report into its hour (taghealth/<hour>). */
export async function recordTagHealth(store: Store, r: { loaded: boolean; sent: boolean; page: string }, now: number) {
  const id = `taghealth/${hourKey(now)}`;
  await store.run(async (tx) => {
    const cur = (await tx.get<TagHealthHour>(id)) ?? { hour: hourKey(now), loads: 0, loaded: 0, sent: 0, lock: 0 };
    tx.set(id, {
      hour: hourKey(now),
      loads: cur.loads + 1,
      loaded: cur.loaded + (r.loaded ? 1 : 0),
      sent: cur.sent + (r.sent ? 1 : 0),
      lock: (cur.lock ?? 0) + (r.page === '/maintenance' || r.page === 'lock' ? 1 : 0),
    });
  });
}

/** The last 24 hours of reports, oldest first. */
export async function tagHealth(store: Store, now: number): Promise<{ hours: TagHealthHour[]; lastHour: TagHealthHour; day: Omit<TagHealthHour, 'hour'> }> {
  const keys = Array.from({ length: 24 }, (_, i) => hourKey(now - (23 - i) * 3_600_000));
  const docs = await store.run((tx) => tx.getAll<TagHealthHour>(keys.map((k) => `taghealth/${k}`)));
  const hours = keys.map((k, i) => docs[i] ?? { hour: k, loads: 0, loaded: 0, sent: 0, lock: 0 });
  const day = hours.reduce((a, h) => ({ loads: a.loads + h.loads, loaded: a.loaded + h.loaded, sent: a.sent + h.sent, lock: a.lock + (h.lock ?? 0) }), { loads: 0, loaded: 0, sent: 0, lock: 0 });
  return { hours, lastHour: hours[23], day };
}
