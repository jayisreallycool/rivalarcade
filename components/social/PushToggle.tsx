'use client';

import React, { useEffect, useState } from 'react';
import { BellRing } from 'lucide-react';
import { enablePush, disablePush, pushState, PUSH_HELP, type PushState } from '@/lib/client/push';
import { userStore, errorText } from '@/lib/user-store';

/** Device notifications on/off for this browser or phone. `compact` is the soft prompt in the inbox. */
export default function PushToggle({ compact = false }: { compact?: boolean }) {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void pushState().then((s) => live && setState(s));
    return () => {
      live = false;
    };
  }, []);
  if (!state || (compact && state !== 'off' && state !== 'install-first')) return null;

  const toggle = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const next = state === 'on' ? await disablePush() : await enablePush();
      setState(next);
      if (next === 'on') {
        await userStore.social('pushTest').catch(() => {});
        setMsg('Sent a test notification.');
      }
    } catch (e) {
      setMsg(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const canToggle = state === 'on' || state === 'off';

  if (compact)
    return (
      <div className="mx-3 my-2 rounded-xl bg-white/[0.05] p-3 flex items-start gap-2" data-testid="push-prompt">
        <BellRing className="w-4 h-4 text-[var(--ra-gold)] mt-0.5 shrink-0" />
        <div className="flex-1 min-w-0 text-xs text-white/70">{PUSH_HELP[state]}</div>
        {canToggle && (
          <button onClick={toggle} disabled={busy} className="h-7 px-3 rounded-full ra-gold-btn text-[11px] font-black shrink-0" data-testid="push-prompt-on">
            Turn on
          </button>
        )}
      </div>
    );

  return (
    <div className="pt-4 border-t border-white/[0.06]" data-testid="push-settings">
      <label className="flex items-center justify-between gap-3 py-1">
        <span>
          <span className="block text-sm font-bold text-white">Notifications on this device</span>
          <span className="block text-[11px] text-white/40">{PUSH_HELP[state]}</span>
        </span>
        <input type="checkbox" className="w-5 h-5 accent-[var(--ra-gold)]" checked={state === 'on'} disabled={!canToggle || busy} onChange={toggle} data-testid="push-toggle" />
      </label>
      {msg && <p className="text-[11px] text-white/50">{msg}</p>}
    </div>
  );
}
