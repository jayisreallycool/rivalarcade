'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Download, Megaphone, ShieldCheck, ShieldAlert, KeyRound, Clock, Send, XCircle, Filter } from 'lucide-react';
import { ECONOMY, PRICE_BANDS, daysToAfford } from '@/lib/economy';
import { RARITY, RARITY_ORDER, SHOP_ITEMS } from '@/lib/cosmetics-catalog';
import { downloadCsv } from '@/components/admin/CatalogAdmin';
import { api, ago, Btn, Card, Empty, Field, inputCls, n, Pill, Rec, selectCls, Spinner, Stat, useConsole, when } from './ui';

// ------------------------------------------------------------------ moderation

const FLAG_TEXT: Record<string, string> = {
  pair_farming: 'Many matches vs the same opponent in a day',
  repeat_rejects: 'Several rejected runs in a day',
  rapid_rating: 'Unusually fast rating climb',
  shared_device: 'Shares a device with another account',
  manual: 'Flagged by a moderator',
};

export function ModerationPanel({ onOpenPlayer }: { onOpenPlayer: (uid: string) => void }) {
  const { run, ask } = useConsole();
  const [view, setView] = useState<'reports' | 'flagged' | 'resolved'>('reports');
  const [rows, setRows] = useState<Rec[] | null>(null);
  const load = useCallback(async () => {
    setRows(null);
    const r = view === 'flagged' ? await run(() => api<{ rows: Rec[] }>('adminSuspicious')) : await run(() => api<{ rows: Rec[] }>('adminReports', { status: view === 'resolved' ? 'resolved' : 'open' }));
    setRows(r?.rows ?? []);
  }, [view, run]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data from the server
    void load();
  }, [load]);
  const resolve = async (id: string) => {
    const a = await ask({ title: 'Resolve report', reason: true, confirmText: 'Resolve' });
    if (a && (await run(() => api('adminResolveReport', { id, resolution: a.reason }), 'Report resolved')) !== undefined) await load();
  };
  const moderate = async (uid: string, action: string, title: string) => {
    const a = await ask({ title, reason: true });
    if (a && (await run(() => api('adminModerate', { uid, action, reason: a.reason }), 'Updated')) !== undefined) await load();
  };
  return (
    <div className="space-y-4">
      <div className="flex gap-1 p-1 rounded-xl bg-white/[0.04] w-fit">
        {(
          [
            ['reports', 'Open reports'],
            ['flagged', 'Flagged accounts'],
            ['resolved', 'Resolved'],
          ] as const
        ).map(([id, label]) => (
          <button key={id} onClick={() => setView(id)} className={`h-8 px-3 rounded-lg text-xs font-black ${view === id ? 'bg-white text-black' : 'text-white/60'}`} data-testid={`mod-${id}`}>
            {label}
          </button>
        ))}
      </div>
      {rows === null ? (
        <Spinner />
      ) : rows.length === 0 ? (
        <Card>
          <Empty>{view === 'flagged' ? 'No flagged accounts. Integrity checks are quiet.' : view === 'resolved' ? 'Nothing resolved yet.' : 'Inbox zero — no open reports.'}</Empty>
        </Card>
      ) : view === 'flagged' ? (
        <div className="grid gap-2 sm:grid-cols-2">
          {rows.map((r) => (
            <Card key={String(r.uid)}>
              <div className="flex items-start justify-between gap-2 pt-3">
                <button onClick={() => onOpenPlayer(String(r.uid))} className="text-left">
                  <div className="font-black text-white hover:underline">{String(r.username)}</div>
                  <div className="text-[11px] text-white/40 tabular-nums">
                    {String(r.rating)} · {String(r.wins)}W/{String(r.losses)}L · seen {ago(r.lastSeen)}
                  </div>
                </button>
                <div className="space-x-1">
                  {r.hold ? <Pill color="#fbbf24">HOLD</Pill> : null}
                  {r.banned ? <Pill color="#fb7185">SUSPENDED</Pill> : null}
                </div>
              </div>
              <ul className="mt-2 text-xs text-white/60 list-disc pl-4 space-y-0.5">
                {(r.riskFlags as string[]).map((f) => (
                  <li key={f}>{FLAG_TEXT[f] ?? (f.startsWith('run:') ? `Run rejected by anti-cheat (${f.slice(4)})` : f)}</li>
                ))}
              </ul>
              <div className="mt-3 flex flex-wrap gap-2">
                <Btn className="h-8" onClick={() => moderate(String(r.uid), r.hold ? 'release' : 'hold', r.hold ? 'Release to leaderboards' : 'Hold from leaderboards')}>
                  {r.hold ? 'Release' : 'Hold'}
                </Btn>
                <Btn className="h-8" tone="good" onClick={() => moderate(String(r.uid), 'clear', 'Clear all flags')}>
                  Clear flags
                </Btn>
              </div>
            </Card>
          ))}
        </div>
      ) : (
        <Card pad={false}>
          <div className="divide-y divide-white/[0.05]">
            {rows.map((r) => (
              <div key={String(r.id)} className="p-4 flex flex-wrap items-start gap-3" data-testid="admin-report">
                <div className="flex-1 min-w-[200px]">
                  <div className="flex items-center gap-2">
                    <button onClick={() => onOpenPlayer(String(r.target))} className="font-black text-white hover:underline">
                      {String(r.targetName ?? r.target)}
                    </button>
                    <Pill color="#f59e0b">{String(r.reason).replace('_', ' ').toUpperCase()}</Pill>
                  </div>
                  <div className="mt-1 text-xs text-white/55">
                    Reported by {String(r.reporterName ?? r.reporter)} · {ago(r.at)}
                    {r.detail ? ` — “${String(r.detail)}”` : ''}
                  </div>
                  {view === 'resolved' && <div className="mt-1 text-xs text-emerald-300">Resolved: {String(r.resolution)}</div>}
                </div>
                {view === 'reports' && (
                  <div className="flex gap-2">
                    <Btn className="h-8" onClick={() => onOpenPlayer(String(r.target))}>
                      Review player
                    </Btn>
                    <Btn className="h-8" tone="primary" onClick={() => resolve(String(r.id))}>
                      Resolve
                    </Btn>
                  </div>
                )}
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ broadcast & notice

export function BroadcastPanel() {
  const { run, ask, toast } = useConsole();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [audience, setAudience] = useState<'all' | 'active'>('active');
  const [push, setPush] = useState(false);
  const [notice, setNotice] = useState('');
  const [level, setLevel] = useState<'info' | 'warning'>('info');
  const [hours, setHours] = useState('24');
  const [hist, setHist] = useState<Rec[] | null>(null);
  const [live, setLive] = useState<{ text: string; level: string } | null>(null);
  const load = useCallback(async () => {
    const r = await run(() => api<{ rows: Rec[] }>('adminBroadcasts'));
    setHist(r?.rows ?? []);
    fetch('/api/announcements', { cache: 'no-store' })
      .then((x) => x.json())
      .then((d) => setLive(d.notice ?? null))
      .catch(() => {});
  }, [run]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data from the server
    void load();
  }, [load]);
  const send = async () => {
    const a = await ask({ title: `Send to ${audience === 'all' ? 'every player' : 'players active this week'}?`, body: push ? 'This also sends a push notification to their devices.' : 'Players see it in their notification inbox.', confirmText: 'Send', typeToConfirm: 'SEND' });
    if (!a) return;
    const r = await run(() => api<{ sent: number }>('adminBroadcast', { title, body, audience, push }));
    if (r) {
      setTitle('');
      setBody('');
      toast(`Sent to ${n(r.sent)} players`);
      await load();
    }
  };
  const setSiteNotice = async (text: string) => {
    if ((await run(() => api('adminNotice', { text, level, hours: Number(hours) }), text ? 'Notice is live' : 'Notice cleared')) !== undefined) await load();
  };
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title={<span className="flex items-center gap-2"><Megaphone className="w-4 h-4 text-[var(--ra-gold)]" /> Message players</span>}>
        <div className="space-y-3">
          <Field label="Title" hint={`${title.length}/60`}>
            <input value={title} onChange={(e) => setTitle(e.target.value.slice(0, 60))} className={inputCls} placeholder="Season 2 is live" data-testid="bc-title" />
          </Field>
          <Field label="Message" hint={`${body.length}/280`}>
            <textarea value={body} onChange={(e) => setBody(e.target.value.slice(0, 280))} rows={3} className={`${inputCls} h-auto py-2`} placeholder="53 new items just dropped in the shop." data-testid="bc-body" />
          </Field>
          <div className="flex flex-wrap gap-3 text-sm text-white/75">
            <label className="flex items-center gap-2">
              <input type="radio" checked={audience === 'active'} onChange={() => setAudience('active')} className="accent-[var(--ra-gold)]" /> Active this week
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" checked={audience === 'all'} onChange={() => setAudience('all')} className="accent-[var(--ra-gold)]" /> Everyone
            </label>
            <label className="flex items-center gap-2 ml-auto">
              <input type="checkbox" checked={push} onChange={(e) => setPush(e.target.checked)} className="accent-[var(--ra-gold)]" /> Also push
            </label>
          </div>
          <Btn tone="primary" disabled={!title.trim() || !body.trim()} onClick={send} data-testid="bc-send">
            <Send className="w-3.5 h-3.5" /> Send broadcast
          </Btn>
          <p className="text-[11px] text-white/35">One broadcast every 5 minutes. Suspended players are skipped.</p>
        </div>
      </Card>
      <Card title="Site notice strip">
        <div className="space-y-3">
          {live ? (
            <div className={`rounded-xl px-3 py-2 text-sm font-black ${live.level === 'warning' ? 'bg-amber-400 text-black' : 'bg-sky-500/90 text-white'}`}>{live.text}</div>
          ) : (
            <p className="text-xs text-white/45">No notice showing. A notice appears above the winners ticker for everyone.</p>
          )}
          <Field label="Text" hint={`${notice.length}/160`}>
            <input value={notice} onChange={(e) => setNotice(e.target.value.slice(0, 160))} className={inputCls} placeholder="Maintenance tonight 2–3am PT" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Style">
              <select value={level} onChange={(e) => setLevel(e.target.value as 'info' | 'warning')} className={inputCls}>
                <option value="info">Info (blue)</option>
                <option value="warning">Warning (amber)</option>
              </select>
            </Field>
            <Field label="Show for (hours)">
              <input value={hours} onChange={(e) => setHours(e.target.value.replace(/\D/g, ''))} className={inputCls} />
            </Field>
          </div>
          <div className="flex gap-2">
            <Btn tone="primary" disabled={!notice.trim()} onClick={() => setSiteNotice(notice.trim())}>
              Show notice
            </Btn>
            {live && (
              <Btn tone="danger" onClick={() => setSiteNotice('')}>
                <XCircle className="w-3.5 h-3.5" /> Clear
              </Btn>
            )}
          </div>
        </div>
      </Card>
      <Card title="Sent broadcasts" className="lg:col-span-2" pad={false}>
        {!hist ? (
          <Spinner />
        ) : hist.length === 0 ? (
          <Empty>Nothing sent yet.</Empty>
        ) : (
          <div className="divide-y divide-white/[0.05]">
            {hist.map((h) => (
              <div key={String(h.id)} className="px-4 py-3 flex justify-between gap-3 text-sm">
                <div className="min-w-0">
                  <div className="font-black text-white">{String(h.title)}</div>
                  <div className="text-xs text-white/55 truncate">{String(h.body)}</div>
                </div>
                <div className="text-right text-[11px] text-white/45 shrink-0">
                  {n(h.sent)} players {h.push ? '· push' : ''}
                  <br />
                  {when(h.at)}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

// ------------------------------------------------------------------ audit log

export function AuditPanel() {
  const { run } = useConsole();
  const [rows, setRows] = useState<Rec[] | null>(null);
  const [action, setAction] = useState('');
  const [target, setTarget] = useState('');
  const load = useCallback(async () => {
    setRows(null);
    const r = await run(() => api<{ rows: Rec[] }>('adminAudit', { action, target }));
    setRows(r?.rows ?? []);
  }, [run, action, target]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data from the server
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [action]);
  const tone = (a: string) => (/suspend|revoke|retire|adjust/.test(a) ? '#fb7185' : /grant|restore|resolve|clear|release/.test(a) ? '#4ade80' : /catalog|notice|broadcast/.test(a) ? '#fbbf24' : '#94a3b8');
  return (
    <Card pad={false}>
      <div className="p-3 flex flex-wrap gap-2 border-b border-white/[0.06]">
        <select value={action} onChange={(e) => setAction(e.target.value)} className={selectCls} aria-label="Action">
          <option value="">All actions</option>
          {['suspend', 'restore', 'adjust_coins', 'grant_item', 'revoke_item', 'moderate', 'resolve_report', 'catalog', 'broadcast', 'notice'].map((a) => (
            <option key={a} value={a}>
              {a.replace('_', ' ')}
            </option>
          ))}
        </select>
        <form
          className="flex gap-2 flex-1 min-w-[200px]"
          onSubmit={(e) => {
            e.preventDefault();
            void load();
          }}
        >
          <input value={target} onChange={(e) => setTarget(e.target.value)} placeholder="Target (player ID or item ID)" className={inputCls} />
          <Btn type="submit">
            <Filter className="w-3.5 h-3.5" /> Filter
          </Btn>
        </form>
        <Btn onClick={() => rows && downloadCsv('rivalarcade-audit.csv', rows.map((r) => ({ at: new Date(Number(r.at)).toISOString(), admin: r.admin, action: r.action, target: r.target, detail: JSON.stringify(r.detail) })))}>
          <Download className="w-3.5 h-3.5" /> CSV
        </Btn>
      </div>
      {!rows ? (
        <Spinner />
      ) : rows.length === 0 ? (
        <Empty>No admin actions match.</Empty>
      ) : (
        <div className="divide-y divide-white/[0.05]">
          {rows.map((r) => (
            <div key={String(r.id)} className="px-4 py-2.5 flex items-start gap-3 text-xs">
              <Pill color={tone(String(r.action))}>{String(r.action).replace(/_/g, ' ').toUpperCase()}</Pill>
              <div className="flex-1 min-w-0">
                <div className="text-white/80 truncate">
                  on <b className="text-white">{String(r.target)}</b> {r.detail && (r.detail as Rec).reason ? `— ${String((r.detail as Rec).reason)}` : ''}
                </div>
                <div className="text-white/35 font-mono truncate">
                  by {String(r.admin)} · {JSON.stringify(r.detail).slice(0, 120)}
                </div>
              </div>
              <span className="text-white/40 shrink-0" title={when(r.at)}>
                {ago(r.at)}
              </span>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

// ------------------------------------------------------------------ economy (read-only reference)

export function EconomyPanel() {
  const items = SHOP_ITEMS().filter((i) => !i.isUnlockedDefault && !i.disabled);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <Stat label="Daily earn cap" value={`${n(ECONOMY.dailyCap)} RC`} />
        <Stat label="Welcome bonus" value={`${n(ECONOMY.signupBonus)} RC`} />
        <Stat label="1v1 win / tie / played" value={`${ECONOMY.h2h.win} / ${ECONOMY.h2h.tie} / ${ECONOMY.h2h.played}`} />
        <Stat label="Cup pool" value={`${n(ECONOMY.cupPool)} RC`} hint={`Arena ${ECONOMY.arenaPool} RC`} />
      </div>
      <Card title="Price bands by rarity" pad={false}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[560px]">
            <thead>
              <tr className="text-left text-[10.5px] uppercase tracking-wider text-white/35">
                <th className="px-4 py-2">Rarity</th>
                <th className="px-4 py-2 text-right">Band</th>
                <th className="px-4 py-2 text-right">Items</th>
                <th className="px-4 py-2 text-right">Avg price</th>
                <th className="px-4 py-2 text-right">Fastest (days at cap)</th>
                <th className="px-4 py-2">Availability</th>
              </tr>
            </thead>
            <tbody>
              {RARITY_ORDER.map((r) => {
                const xs = items.filter((i) => i.rarity === r);
                const avg = xs.length ? Math.round(xs.reduce((a, i) => a + i.cost, 0) / xs.length) : 0;
                const [lo, hi] = PRICE_BANDS[r];
                return (
                  <tr key={r} className="border-t border-white/[0.05]">
                    <td className="px-4 py-2.5">
                      <Pill color={RARITY[r].color}>{RARITY[r].label.toUpperCase()}</Pill>
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-white/80">
                      {n(lo)}–{n(hi)}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-white/80">{xs.length}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-white font-black">{n(avg)}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-white/70">
                      {daysToAfford(lo, ECONOMY.dailyCap)}–{daysToAfford(hi, ECONOMY.dailyCap)}
                    </td>
                    <td className="px-4 py-2.5 text-white/55">{RARITY[r].availability}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="px-4 pb-3 text-[11px] text-white/35">Bands and rewards live in lib/economy.ts and are enforced by the unit tests. Admin price changes are always clamped into the band.</p>
      </Card>
    </div>
  );
}

// ------------------------------------------------------------------ security

export function SecurityPanel({ me }: { me: { role: string; sessionLeftMs: number; ip: string | null } }) {
  const { run } = useConsole();
  const [s, setS] = useState<Rec | null>(null);
  useEffect(() => {
    void run(() => api<Rec>('adminSecurity')).then((r) => r && setS(r));
  }, [run]);
  const h = (ms: number) => `${Math.floor(ms / 3_600_000)}h ${Math.floor((ms % 3_600_000) / 60_000)}m`;
  const checks: [string, boolean, string][] = s
    ? [
        ['Roles come from server env only (ADMIN_UIDS / MODERATOR_UIDS)', true, 'Nothing in the database or browser can grant admin.'],
        ['Every admin call re-checked on the server (route gate + handler)', true, 'Two independent role checks.'],
        ['Verified phone required', true, 'Admin accounts must sign in with a phone number.'],
        [`Recent sign-in required (${String(s.sessionHours)}h)`, true, 'Set ADMIN_SESSION_HOURS to tighten.'],
        ['Same-origin requests only', true, 'Calls from other sites are refused.'],
        ['Admin rate limits', true, '90 calls / minute, 20 changes / minute per admin.'],
        ['Reasons + audit log on every change', true, 'See the Audit log page.'],
        ['IP allowlist', Number(s.ipAllowlist) > 0, Number(s.ipAllowlist) > 0 ? `${s.ipAllowlist} address(es) allowed.` : 'Optional: set ADMIN_IP_ALLOWLIST to lock Admin to your networks.'],
      ]
    : [];
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <Stat label="Your role" value={me.role === 'owner' ? 'Owner' : 'Moderator'} tone="good" />
        <Stat label="Session left" value={h(me.sessionLeftMs)} hint="Then you’ll be asked to sign in again" tone={me.sessionLeftMs < 3_600_000 ? 'warn' : undefined} />
        <Stat label="Your IP" value={<span className="text-base font-mono">{me.ip ?? 'unknown'}</span>} />
      </div>
      {!s ? (
        <Spinner />
      ) : (
        <>
          <Card title={<span className="flex items-center gap-2"><ShieldCheck className="w-4 h-4 text-emerald-300" /> Protections</span>}>
            <ul className="space-y-2">
              {checks.map(([k, on, hint]) => (
                <li key={k} className="flex items-start gap-2.5 text-sm">
                  <span className={`mt-0.5 w-4 h-4 rounded-full flex items-center justify-center text-[10px] font-black ${on ? 'bg-emerald-500/20 text-emerald-300' : 'bg-white/10 text-white/40'}`}>{on ? '✓' : '–'}</span>
                  <span>
                    <span className="text-white/85 font-bold">{k}</span>
                    <span className="block text-[11px] text-white/40">{hint}</span>
                  </span>
                </li>
              ))}
            </ul>
          </Card>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title={<span className="flex items-center gap-2"><KeyRound className="w-4 h-4 text-[var(--ra-gold)]" /> Who has access</span>} pad={false}>
              <div className="divide-y divide-white/[0.05]">
                {(s.admins as Rec[]).map((a) => (
                  <div key={String(a.uid)} className="px-4 py-2.5 flex justify-between items-center text-sm">
                    <span>
                      <span className="font-black text-white">{String(a.username ?? 'Unnamed')}</span>
                      <span className="block text-[10.5px] font-mono text-white/35">{String(a.uid)}</span>
                    </span>
                    <Pill color={a.role === 'owner' ? '#e9b949' : '#38bdf8'}>{String(a.role).toUpperCase()}</Pill>
                  </div>
                ))}
              </div>
              <p className="px-4 pb-3 pt-2 text-[11px] text-white/35">Change access in Vercel → Settings → Environment Variables, then redeploy.</p>
            </Card>
            <Card title={<span className="flex items-center gap-2"><ShieldAlert className="w-4 h-4 text-rose-300" /> Refused admin attempts</span>} pad={false}>
              {(s.denied as Rec[]).length === 0 ? (
                <Empty>None on this server instance.</Empty>
              ) : (
                <div className="divide-y divide-white/[0.05]">
                  {(s.denied as Rec[]).map((d, i) => (
                    <div key={i} className="px-4 py-2 text-xs flex justify-between gap-3">
                      <span className="text-white/70 truncate">
                        <b className="text-rose-300">{String(d.reason)}</b> · {String(d.fn)} · <span className="font-mono">{String(d.uid).slice(0, 12)}</span>
                        {d.ip ? ` · ${String(d.ip)}` : ''}
                      </span>
                      <span className="text-white/40 shrink-0 flex items-center gap-1">
                        <Clock className="w-3 h-3" /> {ago(d.at)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
