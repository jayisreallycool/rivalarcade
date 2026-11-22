'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { X, Loader2 } from 'lucide-react';
import { userStore, errorText } from '@/lib/user-store';

/** Shared building blocks for the admin console (one look across every page). */

export type Rec = Record<string, unknown>;

export const api = <T = unknown,>(fn: string, args: Rec = {}) => userStore.social<T>(fn, args);
export const n = (v: unknown) => Number(v ?? 0).toLocaleString('en-US');
export const when = (t: unknown) => (t ? new Date(Number(t)).toLocaleString() : '—');
export const ago = (t: unknown) => {
  const s = Math.max(0, (Date.now() - Number(t)) / 1000);
  if (!t) return '—';
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
};

export function Card({ title, actions, children, className = '', pad = true }: { title?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; className?: string; pad?: boolean }) {
  return (
    <section className={`rounded-2xl border border-white/[0.07] bg-[#11131b] shadow-[0_1px_0_rgba(255,255,255,0.04)_inset] ${className}`}>
      {(title || actions) && (
        <header className="flex items-center justify-between gap-3 px-4 pt-3.5 pb-2">
          <h3 className="text-[13px] font-black tracking-wide text-white/85">{title}</h3>
          <div className="flex items-center gap-2">{actions}</div>
        </header>
      )}
      <div className={pad ? 'px-4 pb-4' : ''}>{children}</div>
    </section>
  );
}

export function Stat({ label, value, hint, tone }: { label: string; value: React.ReactNode; hint?: React.ReactNode; tone?: 'good' | 'warn' | 'bad' }) {
  const c = tone === 'good' ? 'text-emerald-300' : tone === 'warn' ? 'text-amber-300' : tone === 'bad' ? 'text-rose-300' : 'text-white';
  return (
    <div className="rounded-2xl border border-white/[0.07] bg-[#11131b] px-4 py-3">
      <div className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-white/40">{label}</div>
      <div className={`mt-1 text-[22px] leading-tight font-black tabular-nums ${c}`}>{value}</div>
      {hint && <div className="mt-0.5 text-[11px] text-white/40">{hint}</div>}
    </div>
  );
}

type BtnTone = 'primary' | 'ghost' | 'danger' | 'good' | 'subtle';
export function Btn({ tone = 'ghost', busy, className = '', children, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { tone?: BtnTone; busy?: boolean }) {
  const t: Record<BtnTone, string> = {
    primary: 'bg-[var(--ra-gold)] text-black hover:brightness-110',
    ghost: 'bg-white/[0.06] text-white/85 hover:bg-white/[0.1]',
    subtle: 'bg-transparent text-white/60 hover:text-white hover:bg-white/[0.05]',
    danger: 'bg-rose-500/15 text-rose-200 hover:bg-rose-500/25',
    good: 'bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25',
  };
  return (
    <button {...p} disabled={p.disabled || busy} className={`inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-xl text-[12.5px] font-black transition disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--ra-gold)] ${t[tone]} ${className}`}>
      {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
      {children}
    </button>
  );
}

const fieldBase = 'h-10 rounded-xl bg-black/30 border border-white/10 px-3 text-sm text-white placeholder:text-white/30 outline-none focus:border-[var(--ra-gold)]/70 focus:ring-2 focus:ring-[var(--ra-gold)]/20';
export const inputCls = `w-full ${fieldBase}`;
/** Compact control for filter rows (sized to its content). */
export const selectCls = `w-auto ${fieldBase}`;

export function Field({ label, hint, children }: { label: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block mb-1 text-[11px] font-bold text-white/55">{label}</span>
      {children}
      {hint && <span className="block mt-1 text-[10.5px] text-white/35">{hint}</span>}
    </label>
  );
}

export function Pill({ children, color }: { children: React.ReactNode; color?: string }) {
  return (
    <span className="inline-flex items-center h-5 px-2 rounded-full text-[10px] font-black tracking-wide" style={{ background: `${color ?? '#94a3b8'}22`, color: color ?? '#cbd5e1' }}>
      {children}
    </span>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="py-10 text-center text-sm text-white/40">{children}</div>;
}

export function Spinner() {
  return (
    <div className="py-10 flex justify-center">
      <Loader2 className="w-6 h-6 text-white/30 animate-spin" />
    </div>
  );
}

/** Slide-over panel (right on desktop, bottom sheet on phones). */
export function Drawer({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: React.ReactNode; children: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true">
      <button aria-label="Close" className="absolute inset-0 bg-black/60 backdrop-blur-[2px]" onClick={onClose} />
      <div className={`relative h-full w-full ${wide ? 'sm:max-w-2xl' : 'sm:max-w-lg'} bg-[#0d0f16] border-l border-white/10 shadow-2xl flex flex-col`}>
        <div className="flex items-center justify-between px-5 h-14 border-b border-white/[0.07] shrink-0">
          <div className="text-sm font-black text-white truncate">{title}</div>
          <button onClick={onClose} aria-label="Close" className="w-9 h-9 rounded-xl hover:bg-white/10 flex items-center justify-center text-white/60">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-5 space-y-4">{children}</div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- confirm / reason dialog + toasts

type Ask = { title: string; body?: React.ReactNode; reason?: boolean; reasonLabel?: string; reasonMax?: number; choices?: { label: string; value: string }[]; choiceLabel?: string; confirmText?: string; typeToConfirm?: string; tone?: 'danger' | 'primary' };
type AskResult = { reason: string; choice?: string } | null;
type Toast = { id: number; text: string; tone: 'ok' | 'err' };

const Ctx = createContext<{ ask: (a: Ask) => Promise<AskResult>; toast: (text: string, tone?: 'ok' | 'err') => void; run: <T>(p: () => Promise<T>, ok?: string) => Promise<T | undefined> } | null>(null);

export function useConsole() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useConsole outside ConsoleProvider');
  return c;
}

export function ConsoleProvider({ children }: { children: React.ReactNode }) {
  const [dlg, setDlg] = useState<(Ask & { resolve: (r: AskResult) => void }) | null>(null);
  const [reason, setReason] = useState('');
  const [typed, setTyped] = useState('');
  const [choice, setChoice] = useState('');
  const [toasts, setToasts] = useState<Toast[]>([]);
  const seq = useRef(0);
  const ask = useCallback(
    (a: Ask) =>
      new Promise<AskResult>((resolve) => {
        setReason('');
        setTyped('');
        setChoice(a.choices?.[0]?.value ?? '');
        setDlg({ ...a, resolve });
      }),
    [],
  );
  const toast = useCallback((text: string, tone: 'ok' | 'err' = 'ok') => {
    const id = ++seq.current;
    setToasts((t) => [...t, { id, text, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200);
  }, []);
  const run = useCallback(
    async <T,>(p: () => Promise<T>, ok?: string) => {
      try {
        const r = await p();
        if (ok) toast(ok);
        return r;
      } catch (e) {
        toast(errorText(e), 'err');
        return undefined;
      }
    },
    [toast],
  );
  const close = (r: AskResult) => {
    dlg?.resolve(r);
    setDlg(null);
  };
  const ready = (!dlg?.reason || reason.trim().length >= 3) && (!dlg?.typeToConfirm || typed.trim() === dlg.typeToConfirm);
  return (
    <Ctx.Provider value={{ ask, toast, run }}>
      {children}
      {dlg && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4" role="alertdialog" aria-modal="true" data-testid="admin-dialog">
          <button aria-label="Cancel" className="absolute inset-0 bg-black/70" onClick={() => close(null)} />
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (ready) close({ reason: reason.trim(), ...(dlg.choices ? { choice } : {}) });
            }}
            className="relative w-full max-w-md rounded-2xl border border-white/10 bg-[#11131b] p-5 space-y-3 shadow-2xl"
          >
            <div className="text-base font-black text-white">{dlg.title}</div>
            {dlg.body && <div className="text-sm text-white/65">{dlg.body}</div>}
            {dlg.choices && (
              <Field label={dlg.choiceLabel ?? 'Option'}>
                <div className="flex flex-wrap gap-1.5" data-testid="admin-choices">
                  {dlg.choices.map((c) => (
                    <button key={c.value} type="button" onClick={() => setChoice(c.value)} className={`h-8 px-3 rounded-lg text-xs font-black ${choice === c.value ? 'bg-white text-black' : 'bg-white/[0.06] text-white/70 hover:bg-white/[0.1]'}`}>
                      {c.label}
                    </button>
                  ))}
                </div>
              </Field>
            )}
            {dlg.reason && (
              <Field label={dlg.reasonLabel ?? 'Reason (saved to the audit log)'}>
                <input autoFocus value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls} maxLength={dlg.reasonMax ?? 300} data-testid="admin-reason" />
              </Field>
            )}
            {dlg.typeToConfirm && (
              <Field label={`Type ${dlg.typeToConfirm} to confirm`}>
                <input value={typed} onChange={(e) => setTyped(e.target.value)} className={inputCls} data-testid="admin-typed" />
              </Field>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <Btn type="button" tone="subtle" onClick={() => close(null)}>
                Cancel
              </Btn>
              <Btn type="submit" tone={dlg.tone === 'danger' ? 'danger' : 'primary'} disabled={!ready} data-testid="admin-confirm">
                {dlg.confirmText ?? 'Confirm'}
              </Btn>
            </div>
          </form>
        </div>
      )}
      <div className="fixed bottom-4 right-4 z-[70] flex flex-col gap-2 items-end pointer-events-none" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`pointer-events-auto max-w-sm rounded-xl px-4 py-2.5 text-sm font-bold shadow-xl border ${t.tone === 'ok' ? 'bg-emerald-950/95 border-emerald-500/30 text-emerald-100' : 'bg-rose-950/95 border-rose-500/30 text-rose-100'}`}>
            {t.text}
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}
