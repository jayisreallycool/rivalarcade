'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, XCircle, RefreshCw, Settings2, Radio, Globe2, ExternalLink } from 'lucide-react';
import { GAME_NAMES, type GameId } from '@/lib/game-types';
import { api, Btn, Card, Empty, Field, inputCls, n, Pill, Spinner, Stat, useConsole } from './ui';
import { countryName, flag } from './LivePanel';

type List = { name: string; users: number }[];
type Health = { hour: string; loads: number; loaded: number; sent: number; lock: number };
interface Dash {
  ga: {
    settings: { measurementId: string; adsId: string; propertyId: string; clientEmail: string; source: { measurementId: string; adsId: string; propertyId: string; key: string } };
    tag: boolean;
    data: boolean;
    realtime?: { active: number; byMinute: number[]; countries: List; pages: List; devices: List; events: { name: string; count: number }[] };
    report?: {
      days: number;
      totals: { users: number; newUsers: number; sessions: number; views: number; engagementSec: number; events: number };
      daily: { date: string; users: number; views: number }[];
      pages: { name: string; views: number; users: number }[];
      sources: { name: string; sessions: number }[];
      countries: List;
      devices: List;
      events: { name: string; count: number }[];
    };
    error?: { kind: string; message: string; fix: string; link?: string };
  };
  health: { hours: Health[]; lastHour: Health; day: Omit<Health, 'hour'> };
  live: { now: number; online: number; signedIn: number; inGame: number; byGame: Record<string, number>; byCountry: Record<string, number> };
}

const dur = (s: number) => (s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.round((s % 3600) / 60)}m` : s >= 60 ? `${Math.floor(s / 60)}m ${Math.round(s % 60)}s` : `${Math.round(s)}s`);

/** Admin → Analytics: Google Analytics (realtime + reports) alongside our own live presence. */
export default function AnalyticsPanel({ owner }: { owner: boolean }) {
  const { run } = useConsole();
  const [days, setDays] = useState(7);
  const [d, setD] = useState<Dash | null>(null);
  const [setup, setSetup] = useState(false);
  const [at, setAt] = useState(0);

  const load = useCallback(
    async (realtimeOnly = false) => {
      const r = await run(() => api<Dash>('adminAnalytics', { days, realtimeOnly }));
      if (!r) return;
      setD((prev) => (realtimeOnly && prev ? { ...r, ga: { ...r.ga, report: prev.ga.report } } : r));
      setAt(Date.now());
    },
    [days, run],
  );
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on open / range change
    void load();
  }, [load]);
  // realtime refresh
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') void load(true);
    }, 20_000);
    return () => clearInterval(t);
  }, [load]);

  if (!d) return <Spinner />;
  const { ga, live } = d;
  const rt = ga.realtime;
  const rep = ga.report;
  const needsSetup = !ga.tag || !ga.data;
  const maxMin = Math.max(1, ...(rt?.byMinute ?? [0]));
  const maxDay = Math.max(1, ...(rep?.daily.map((x) => x.users) ?? [0]));

  return (
    <div className="space-y-4" data-testid="analytics">
      {/* status */}
      <Card
        title={
          <span className="inline-flex items-center gap-2">
            Google Analytics
            <Pill color={ga.tag ? '#4ade80' : '#f87171'}>{ga.tag ? `TAG ON · ${ga.settings.measurementId}` : 'GA TAG OFF'}</Pill>
            {ga.settings.adsId && <Pill color="#60a5fa">{ga.tag ? `ADS ${ga.settings.adsId} · LINK IN GOOGLE TAG` : `ADS TAG · ${ga.settings.adsId}`}</Pill>}
            <Pill color={ga.data && !ga.error ? '#4ade80' : ga.data ? '#fbbf24' : '#f87171'}>{ga.data ? (ga.error ? 'REPORTS: ERROR' : 'REPORTS CONNECTED') : 'REPORTS NOT CONNECTED'}</Pill>
          </span>
        }
        actions={
          <div className="flex gap-1.5">
            <Btn tone="subtle" onClick={() => void load()} title="Refresh">
              <RefreshCw className="w-3.5 h-3.5" />
            </Btn>
            {owner && (
              <Btn tone={needsSetup ? 'primary' : 'subtle'} onClick={() => setSetup((x) => !x)} data-testid="ga-setup-open">
                <Settings2 className="w-3.5 h-3.5" /> Setup
              </Btn>
            )}
          </div>
        }
      >
        <div className="text-xs text-white/55 space-y-1">
          <p>
            {ga.tag ? (
              <>
                <CheckCircle2 className="inline w-3.5 h-3.5 text-emerald-400 mr-1" />
                Every page loads one Google tag ({ga.settings.measurementId}, Google’s gtm.js snippet right after &lt;head&gt;) and sends page views and events (game_start, game_end, purchase, login) — including the under-construction page.
                {ga.settings.adsId && (
                  <span className="block mt-1 text-white/45">
                    Google allows one Google tag per page, so Google Ads ({ga.settings.adsId}) isn’t loaded separately. To send Ads data too, add {ga.settings.adsId} as a destination of {ga.settings.measurementId} in Google’s tag settings (Google tag → Admin → Destinations / Combine tags).
                  </span>
                )}
              </>
            ) : (
              <>
                <XCircle className="inline w-3.5 h-3.5 text-rose-400 mr-1" />
                No GA measurement ID yet, so nothing is being sent to Google Analytics{ga.settings.adsId ? ` (the Google Ads tag ${ga.settings.adsId} is live)` : ''}.
              </>
            )}
          </p>
          {ga.error && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-400/30 p-3 text-rose-100" data-testid="ga-error">
              <p className="font-black">{ga.error.fix}</p>
              {ga.error.link && (
                <a href={ga.error.link} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-rose-400 text-black text-xs font-black" data-testid="ga-fix-link">
                  Enable the Google Analytics Data API <ExternalLink className="w-3 h-3" />
                </a>
              )}
              <p className="mt-1 text-[11px] text-rose-200/70 font-mono break-all">{ga.error.message}</p>
            </div>
          )}
          {at > 0 && <p className="text-[10px] text-white/30">Updated {new Date(at).toLocaleTimeString()} · realtime refreshes every 20 s</p>}
        </div>
        {(setup || (owner && needsSetup)) && owner && <Setup d={d} onSaved={() => void load()} />}
      </Card>

      <TagCheck h={d.health} id={ga.settings.measurementId} />

      {/* realtime */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label="GA active users · 30 min" value={rt ? n(rt.active) : '—'} hint={rt ? 'Google Analytics realtime' : 'connect reports to see this'} tone={rt && rt.active > 0 ? 'good' : undefined} />
        <Stat label="Online now · in app" value={n(live.online)} hint={`${n(live.signedIn)} signed in · our own heartbeat`} tone={live.online ? 'good' : undefined} />
        <Stat label="Playing a game" value={n(live.inGame)} hint={`${live.online ? Math.round((live.inGame / live.online) * 100) : 0}% of online`} />
        <Stat label="Views (selected range)" value={rep ? n(rep.totals.views) : '—'} hint={rep ? `${n(rep.totals.users)} users · ${n(rep.totals.sessions)} sessions` : undefined} />
      </div>

      <div className="grid lg:grid-cols-3 gap-4">
        <Card
          className="lg:col-span-2"
          title={
            <span className="inline-flex items-center gap-1.5">
              <Radio className="w-4 h-4 text-emerald-400" /> Active users, last 30 minutes
            </span>
          }
        >
          {rt ? (
            <div className="flex items-end gap-[3px] h-28" data-testid="ga-minutes">
              {rt.byMinute.map((v, i) => (
                <div key={i} className="flex-1 rounded-t bg-gradient-to-t from-emerald-600 to-emerald-300" style={{ height: `${Math.max(3, (v / maxMin) * 100)}%`, opacity: v ? 1 : 0.25 }} title={`${30 - i} min ago: ${v}`} />
              ))}
            </div>
          ) : (
            <Empty>Connect Google Analytics reports (Setup) to see realtime traffic here.</Empty>
          )}
        </Card>
        <Card title="Playing right now">
          {Object.keys(live.byGame).length ? (
            <ul className="space-y-1.5 text-sm">
              {Object.entries(live.byGame)
                .sort((a, b) => b[1] - a[1])
                .map(([g, c]) => (
                  <li key={g} className="flex justify-between">
                    <span className="text-white/80">{GAME_NAMES[g as GameId] ?? g}</span>
                    <span className="font-black tabular-nums">{c}</span>
                  </li>
                ))}
            </ul>
          ) : (
            <Empty>Nobody is in a game right now.</Empty>
          )}
        </Card>
      </div>

      {rt && (
        <div className="grid md:grid-cols-3 gap-4">
          <ListCard title="Realtime · countries" rows={rt.countries.map((x) => ({ name: x.name, v: x.users }))} />
          <ListCard title="Realtime · pages" rows={rt.pages.map((x) => ({ name: x.name, v: x.users }))} />
          <ListCard title="Realtime · events" rows={rt.events.map((x) => ({ name: x.name, v: x.count }))} />
        </div>
      )}

      {/* our own live countries (always available) */}
      <Card
        title={
          <span className="inline-flex items-center gap-1.5">
            <Globe2 className="w-4 h-4 text-cyan-300" /> Online now by country (in app)
          </span>
        }
      >
        {live.online ? (
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(live.byCountry)
              .sort((a, b) => b[1] - a[1])
              .map(([c, v]) => (
                <span key={c} className="h-7 px-2.5 rounded-full bg-white/[0.05] text-xs font-bold text-white/80 inline-flex items-center gap-1.5">
                  {flag(c)} {countryName(c)} <span className="text-white font-black">{v}</span>
                </span>
              ))}
          </div>
        ) : (
          <Empty>No one online right now.</Empty>
        )}
      </Card>

      {/* reports */}
      <div className="flex items-center gap-2">
        <h3 className="text-sm font-black text-white/80 mr-auto">Traffic report</h3>
        {[1, 7, 28, 90].map((x) => (
          <Btn key={x} tone={days === x ? 'primary' : 'subtle'} onClick={() => setDays(x)}>
            {x === 1 ? 'Today' : `${x} days`}
          </Btn>
        ))}
      </div>
      {rep ? (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
            <Stat label="Users" value={n(rep.totals.users)} />
            <Stat label="New users" value={n(rep.totals.newUsers)} />
            <Stat label="Sessions" value={n(rep.totals.sessions)} />
            <Stat label="Page views" value={n(rep.totals.views)} />
            <Stat label="Avg engagement" value={dur(rep.totals.users ? rep.totals.engagementSec / rep.totals.users : 0)} hint="per user" />
            <Stat label="Events" value={n(rep.totals.events)} />
          </div>
          <Card title="Users per day">
            <div className="flex items-end gap-1 h-36" data-testid="ga-daily">
              {rep.daily.map((x) => (
                <div key={x.date} className="flex-1 flex flex-col items-center justify-end h-full" title={`${x.date}: ${x.users} users, ${x.views} views`}>
                  <div className="w-full rounded-t bg-gradient-to-t from-violet-600 to-fuchsia-400" style={{ height: `${Math.max(2, (x.users / maxDay) * 100)}%` }} />
                  {rep.daily.length <= 31 && <span className="mt-1 text-[8px] text-white/35">{x.date.slice(6)}</span>}
                </div>
              ))}
            </div>
          </Card>
          <div className="grid md:grid-cols-2 xl:grid-cols-4 gap-4">
            <ListCard title="Top pages" rows={rep.pages.map((x) => ({ name: x.name, v: x.views }))} unit="views" />
            <ListCard title="Traffic sources" rows={rep.sources.map((x) => ({ name: x.name, v: x.sessions }))} unit="sessions" />
            <ListCard title="Countries" rows={rep.countries.map((x) => ({ name: x.name, v: x.users }))} unit="users" />
            <ListCard title="Devices & events" rows={[...rep.devices.map((x) => ({ name: x.name, v: x.users })), ...rep.events.slice(0, 6).map((x) => ({ name: `⚡ ${x.name}`, v: x.count }))]} />
          </div>
        </>
      ) : (
        <Card>
          <Empty>{ga.data ? 'Loading reports…' : 'Reports appear here once Google Analytics reports are connected (Setup).'}</Empty>
        </Card>
      )}
    </div>
  );
}

function ListCard({ title, rows, unit }: { title: string; rows: { name: string; v: number }[]; unit?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.v));
  return (
    <Card title={title}>
      {rows.length ? (
        <ul className="space-y-1.5">
          {rows.map((r) => (
            <li key={r.name} className="relative text-[12.5px]">
              <div className="absolute inset-y-0 left-0 rounded bg-white/[0.05]" style={{ width: `${(r.v / max) * 100}%` }} />
              <div className="relative flex justify-between gap-2 px-1.5 py-0.5">
                <span className="truncate text-white/80">{r.name}</span>
                <span className="font-black tabular-nums" title={unit}>
                  {n(r.v)}
                </span>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <Empty>No data yet.</Empty>
      )}
    </Card>
  );
}

function Setup({ d, onSaved }: { d: Dash; onSaved: () => void }) {
  const { run, toast } = useConsole();
  const s = d.ga.settings;
  const [mid, setMid] = useState(s.measurementId);
  const [pid, setPid] = useState(s.propertyId);
  const [ads, setAds] = useState(s.adsId);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async (clearKey = false) => {
    setBusy(true);
    const r = await run(() => api('adminAnalyticsConfig', { ...(s.source.measurementId !== 'env' && mid !== s.measurementId ? { measurementId: mid } : {}), ...(s.source.propertyId !== 'env' ? { propertyId: pid } : {}), ...(s.source.adsId !== 'env' && ads !== s.adsId ? { adsId: ads } : {}), ...(key.trim() ? { serviceAccount: key } : {}), ...(clearKey ? { clearKey: true } : {}) }));
    setBusy(false);
    if (r) {
      setKey('');
      toast('Analytics settings saved');
      onSaved();
    }
  };
  return (
    <div className="mt-4 rounded-2xl border border-white/10 bg-black/20 p-4 space-y-4" data-testid="ga-setup">
      <div className="grid md:grid-cols-3 gap-3">
        <Field label="1 · Measurement ID (turns on tracking)" hint={s.source.measurementId === 'env' ? 'Set by the GA_MEASUREMENT_ID env var' : s.source.measurementId === 'default' ? 'Built in (G-546HXFX1TY). Clear it to switch GA off.' : 'GA → Admin → Data streams → your web stream → Measurement ID'}>
          <input value={mid} onChange={(e) => setMid(e.target.value)} placeholder="G-XXXXXXXXXX" disabled={s.source.measurementId === 'env'} className={inputCls} data-testid="ga-mid" />
        </Field>
        <Field label="2 · Property ID (for the dashboard)" hint={s.source.propertyId === 'env' ? 'Set by the GA_PROPERTY_ID env var' : 'GA → Admin → Property details → Property ID (numbers only)'}>
          <input value={pid} onChange={(e) => setPid(e.target.value)} placeholder="123456789" disabled={s.source.propertyId === 'env'} className={inputCls} data-testid="ga-pid" />
        </Field>
        <Field label="Google Ads tag" hint={s.source.adsId === 'env' ? 'Set by the GOOGLE_ADS_ID env var' : 'Loaded only when there’s no GA ID (one Google tag per page). Otherwise link it as a destination of your G- tag in Google.'}>
          <input value={ads} onChange={(e) => setAds(e.target.value)} placeholder="AW-…" disabled={s.source.adsId === 'env'} className={inputCls} data-testid="ga-ads" />
        </Field>
      </div>
      <Field
        label="3 · Service account key (JSON) — lets this console read your GA data"
        hint={
          s.source.key !== 'none' ? (
            <>
              Connected as <b className="text-white/80">{s.clientEmail}</b> ({s.source.key === 'env' ? 'GA_SERVICE_ACCOUNT env var' : 'saved here'}). Paste a new key to replace it. The key is stored server-side only and never shown again.
            </>
          ) : (
            'Google Cloud → IAM & Admin → Service accounts → Create → Keys → Add key → JSON. Then in GA: Admin → Property access management → add that e-mail as Viewer. Enable “Google Analytics Data API” in the same Cloud project.'
          )
        }
      >
        <textarea value={key} onChange={(e) => setKey(e.target.value)} rows={4} placeholder='{"type":"service_account","client_email":"…@….iam.gserviceaccount.com","private_key":"-----BEGIN PRIVATE KEY-----…"}' className={`${inputCls} h-auto py-2 font-mono text-[11px]`} data-testid="ga-key" />
      </Field>
      <div className="flex flex-wrap gap-2">
        <Btn tone="primary" busy={busy} onClick={() => void save()} data-testid="ga-save">
          Save &amp; test
        </Btn>
        {s.source.key === 'console' && (
          <Btn tone="danger" onClick={() => void save(true)}>
            Remove key
          </Btn>
        )}
        <a href="https://analytics.google.com/" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 h-9 px-3 rounded-xl text-xs font-bold text-white/60 hover:text-white">
          Open Google Analytics <ExternalLink className="w-3 h-3" />
        </a>
      </div>
      <p className="text-[11px] text-white/40">The measurement ID starts tracking right away (new page loads pick it up within a minute). Reports need the property ID and the service-account key.</p>
    </div>
  );
}

/** Live proof from visitors' browsers: did Google's tag load, and did data reach Google? */
function TagCheck({ h, id }: { h: Dash['health']; id: string }) {
  const day = h.day;
  const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
  const status = !id ? { t: 'TAG OFF', c: '#71717a', m: 'No Google tag is installed.' } : day.loads === 0 ? { t: 'WAITING FOR VISITS', c: '#a1a1aa', m: 'No visitor reports in the last 24 h yet. Open the site in a normal browser tab (ad blockers off) — a report arrives ~8 s later.' } : day.sent > 0 ? { t: 'WORKING', c: '#4ade80', m: `Google Analytics is receiving data from real visitors' browsers.` } : day.loaded > 0 ? { t: 'LOADED · NO DATA YET', c: '#fbbf24', m: 'The tag loads, but no hits to Google were seen. New GA streams can take a while; check the stream is for this site.' } : { t: 'BLOCKED', c: '#f87171', m: 'Browsers report the tag did not load (ad blockers, privacy browsers, or a network block).' };
  const max = Math.max(1, ...h.hours.map((x) => x.loads));
  return (
    <Card
      title={
        <span className="inline-flex items-center gap-2">
          Is the tag working? <Pill color={status.c}>{status.t}</Pill>
        </span>
      }
    >
      <div className="grid md:grid-cols-[1fr_1.4fr] gap-4" data-testid="tag-check">
        <div className="space-y-2">
          <p className="text-xs text-white/60">{status.m}</p>
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl bg-white/[0.04] p-2">
              <div className="text-lg font-black text-white tabular-nums" data-testid="tag-loads">{n(day.loads)}</div>
              <div className="text-[10px] text-white/45">visits checked · 24 h</div>
            </div>
            <div className="rounded-xl bg-white/[0.04] p-2">
              <div className="text-lg font-black text-emerald-300 tabular-nums">{pct(day.loaded, day.loads)}%</div>
              <div className="text-[10px] text-white/45">tag loaded</div>
            </div>
            <div className="rounded-xl bg-white/[0.04] p-2">
              <div className="text-lg font-black text-cyan-300 tabular-nums" data-testid="tag-sent">{pct(day.sent, day.loads)}%</div>
              <div className="text-[10px] text-white/45">data sent to Google</div>
            </div>
          </div>
          <p className="text-[10px] text-white/35">
            {n(day.lock)} of these were on the under-construction page · {n(day.loads - day.loaded)} blocked (usually ad blockers, which hide visits from Google). Each browser reports once per session.
          </p>
        </div>
        <div>
          <div className="flex items-end gap-[3px] h-24">
            {h.hours.map((x) => (
              <div key={x.hour} className="flex-1 flex flex-col justify-end h-full" title={`${x.hour.slice(11)}:00 UTC — ${x.loads} visits, ${x.loaded} tag loaded, ${x.sent} sent`}>
                <div className="w-full rounded-t bg-rose-400/50" style={{ height: `${((x.loads - x.loaded) / max) * 100}%` }} />
                <div className="w-full bg-amber-300/60" style={{ height: `${((x.loaded - x.sent) / max) * 100}%` }} />
                <div className="w-full bg-emerald-400" style={{ height: `${(x.sent / max) * 100}%`, minHeight: x.loads ? 2 : 0 }} />
              </div>
            ))}
          </div>
          <div className="mt-1 flex justify-between text-[9px] text-white/35">
            <span>24 h ago</span>
            <span>
              <span className="text-emerald-300">■</span> sent to Google · <span className="text-amber-200">■</span> loaded only · <span className="text-rose-300">■</span> blocked
            </span>
            <span>now</span>
          </div>
        </div>
      </div>
    </Card>
  );
}
