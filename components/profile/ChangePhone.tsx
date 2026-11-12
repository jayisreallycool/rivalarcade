'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Smartphone, X, Loader2 } from 'lucide-react';
import { sendChangeCode, confirmChangeCode, authMessage } from '@/lib/client/auth';
import { userStore, errorText } from '@/lib/user-store';

const fmt = (d: string) => (d.length > 6 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : d.length > 3 ? `(${d.slice(0, 3)}) ${d.slice(3)}` : d);

/** Change the account's phone number: verify the new number by SMS; everything else stays. */
export default function ChangePhone({ current, onClose }: { current: string | null; onClose: () => void }) {
  const [digits, setDigits] = useState('');
  const [step, setStep] = useState<'phone' | 'code' | 'done'>('phone');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [wait, setWait] = useState(0);
  const codeRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const phone = `+1${digits}`;
  const send = async () => {
    setErr(null);
    if (digits.length !== 10) return setErr('Enter the new 10-digit mobile number.');
    setBusy(true);
    try {
      await sendChangeCode(phone, 'recaptcha-change');
      setStep('code');
      setCode('');
      setWait(30);
      setTimeout(() => codeRef.current?.focus(), 50);
    } catch (e) {
      setErr(authMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const verify = async (c = code) => {
    if (c.length !== 6 || busy) return;
    setErr(null);
    setBusy(true);
    try {
      await confirmChangeCode(c);
      await userStore.refresh();
      setStep('done');
    } catch (e) {
      setErr((e as { code?: string }).code ? authMessage(e) : errorText(e));
      setCode('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[90] bg-black/70 flex items-end sm:items-center justify-center" onClick={onClose}>
      <div className="w-full max-w-sm ra-panel rounded-t-3xl sm:rounded-3xl p-5 pb-[max(env(safe-area-inset-bottom),20px)]" onClick={(e) => e.stopPropagation()} data-testid="change-phone">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-white font-black">
            <Smartphone className="w-5 h-5 text-cyan-300" /> Change phone number
          </div>
          <button onClick={onClose} className="w-9 h-9 rounded-full bg-white/10 flex items-center justify-center text-white/70" aria-label="Close">
            <X className="w-4 h-4" />
          </button>
        </div>
        {step === 'phone' && (
          <>
            <p className="mt-2 text-xs text-white/55">Now: {current ?? '—'}. We’ll text a code to the new number. Your coins, rank, items and friends stay on your account.</p>
            <label className="mt-4 flex items-center gap-2 bg-white/5 border border-white/10 rounded-2xl h-14 px-4">
              <span className="text-white/60 font-bold">+1</span>
              <input
                value={fmt(digits)}
                onChange={(e) => setDigits(e.target.value.replace(/\D/g, '').replace(/^1(?=\d{10})/, '').slice(0, 10))}
                inputMode="tel"
                autoComplete="tel-national"
                placeholder="(555) 555-5555"
                className="flex-1 bg-transparent text-white text-lg font-bold outline-none"
                data-testid="new-phone-input"
                aria-label="New mobile number"
              />
            </label>
            <button onClick={send} disabled={busy} className="mt-4 w-full h-12 rounded-2xl bg-amber-400 text-black font-black flex items-center justify-center gap-2 disabled:opacity-50" data-testid="send-change-code">
              {busy && <Loader2 className="w-4 h-4 animate-spin" />} Text me a code
            </button>
          </>
        )}
        {step === 'code' && (
          <>
            <p className="mt-2 text-xs text-white/55">Enter the 6-digit code sent to +1 {fmt(digits)}.</p>
            <input
              ref={codeRef}
              value={code}
              onChange={(e) => {
                const v = e.target.value.replace(/\D/g, '').slice(0, 6);
                setCode(v);
                if (v.length === 6) void verify(v);
              }}
              inputMode="numeric"
              autoComplete="one-time-code"
              className="mt-4 w-full h-14 bg-white/5 border border-white/10 rounded-2xl text-center text-2xl tracking-[0.5em] font-black text-white outline-none"
              data-testid="change-code-input"
              aria-label="6-digit code"
            />
            <button onClick={() => verify()} disabled={code.length !== 6 || busy} className="mt-4 w-full h-12 rounded-2xl bg-amber-400 text-black font-black flex items-center justify-center gap-2 disabled:opacity-50" data-testid="confirm-change-code">
              {busy && <Loader2 className="w-4 h-4 animate-spin" />} Change number
            </button>
            <button onClick={send} disabled={wait > 0 || busy} className="mt-2 w-full h-10 text-sm font-bold text-cyan-300 disabled:text-slate-500">
              {wait > 0 ? `Resend code in ${wait}s` : 'Resend code'}
            </button>
          </>
        )}
        {step === 'done' && (
          <div className="mt-4 text-center" data-testid="change-phone-done">
            <p className="text-white font-black">Number changed</p>
            <p className="text-xs text-white/55 mt-1">You now sign in with +1 {fmt(digits)}.</p>
            <button onClick={onClose} className="mt-4 w-full h-12 rounded-2xl bg-white/10 text-white font-black">
              Done
            </button>
          </div>
        )}
        {err && <p className="mt-3 text-sm text-rose-300 text-center" role="alert">{err}</p>}
        <div id="recaptcha-change" />
      </div>
    </div>
  );
}
