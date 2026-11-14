'use client';

import React, { useState, useSyncExternalStore } from 'react';
import { Music, Volume1, Vibrate, Accessibility, GraduationCap } from 'lucide-react';
import { sound } from '@/lib/sound';
import { hapticsEnabled, setHaptics, haptic } from '@/lib/haptics';
import { motionPref, setMotionPref, type MotionPref } from '@/lib/motion';
import { track } from '@/lib/client/insights';
import { restartOnboarding } from '@/components/onboarding/Onboarding';

const useVolume = () =>
  useSyncExternalStore(
    (fn) => sound.subscribe(fn),
    () => sound.volume,
    () => sound.volume,
  );

function Slider({ label, icon: Icon, value, onChange, testId, disabled }: { label: string; icon: React.ElementType; value: number; onChange: (v: number) => void; testId: string; disabled?: boolean }) {
  return (
    <label className={`flex items-center gap-3 ${disabled ? 'opacity-40' : ''}`}>
      <span className="w-28 shrink-0 text-sm font-bold text-white flex items-center gap-2">
        <Icon className="w-4 h-4 text-cyan-400" /> {label}
      </span>
      <input
        type="range"
        min={0}
        max={100}
        step={5}
        value={Math.round(value * 100)}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value) / 100)}
        className="flex-1 accent-cyan-400 h-6"
        aria-label={`${label} volume`}
        data-testid={testId}
      />
      <span className="w-9 text-right text-[11px] tabular-nums text-slate-400">{Math.round(value * 100)}%</span>
    </label>
  );
}

function Switch({ on, onClick, label, testId }: { on: boolean; onClick: () => void; label: string; testId: string }) {
  return (
    <button role="switch" aria-checked={on} aria-label={label} onClick={onClick} className={`relative w-12 h-6 rounded-full transition-colors shrink-0 ${on ? 'bg-cyan-500' : 'bg-slate-700'}`} data-testid={testId}>
      <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all ${on ? 'left-6' : 'left-0.5'}`} />
    </button>
  );
}

/** Volume, vibration, reduced motion and the tutorial (Profile → Settings). */
export default function MoreSettings({ muted }: { muted: boolean }) {
  const vol = useVolume();
  const [vibrate, setVibrate] = useState(() => (typeof window === 'undefined' ? true : hapticsEnabled()));
  const [motion, setMotion] = useState<MotionPref>(() => (typeof window === 'undefined' ? 'system' : motionPref()));
  const canVibrate = typeof navigator !== 'undefined' && 'vibrate' in navigator;

  return (
    <div className="space-y-4" data-testid="more-settings">
      <div className="space-y-2">
        <Slider label="Effects" icon={Volume1} value={vol.sfx} disabled={muted} testId="vol-sfx" onChange={(v) => sound.setVolume('sfx', v)} />
        <Slider label="Music" icon={Music} value={vol.music} disabled={muted} testId="vol-music" onChange={(v) => sound.setVolume('music', v)} />
      </div>

      {canVibrate && (
        <div className="flex items-center justify-between">
          <span className="text-sm font-bold text-white flex items-center gap-2">
            <Vibrate className="w-4 h-4 text-cyan-400" /> Vibration
          </span>
          <Switch
            on={vibrate}
            label="Vibration"
            testId="set-haptics"
            onClick={() => {
              setHaptics(!vibrate);
              setVibrate(!vibrate);
              track('settings_change');
              if (!vibrate) haptic('tap');
            }}
          />
        </div>
      )}

      <div>
        <span className="text-sm font-bold text-white flex items-center gap-2 mb-2">
          <Accessibility className="w-4 h-4 text-cyan-400" /> Reduced motion
        </span>
        <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Reduced motion">
          {(
            [
              ['system', 'Phone setting'],
              ['reduce', 'On'],
              ['full', 'Off'],
            ] as const
          ).map(([v, label]) => (
            <button
              key={v}
              role="radio"
              aria-checked={motion === v}
              onClick={() => {
                setMotion(v);
                setMotionPref(v);
                track('settings_change');
              }}
              className={`py-2 rounded-lg border text-xs font-bold transition-colors ${motion === v ? 'border-cyan-400 bg-cyan-950/40 text-cyan-300' : 'border-white/[0.08] bg-[#181a27] text-slate-400'}`}
              data-testid={`motion-${v}`}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="text-[11px] text-slate-500 mt-1.5">Cuts menu animations and softens camera shake in games.</p>
      </div>

      <button onClick={restartOnboarding} className="flex items-center gap-2 text-sm font-bold text-cyan-300" data-testid="replay-tutorial">
        <GraduationCap className="w-4 h-4" /> Replay the welcome tour
      </button>
    </div>
  );
}
