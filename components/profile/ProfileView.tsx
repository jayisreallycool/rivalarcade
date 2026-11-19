'use client';

import ChangePhone from '@/components/profile/ChangePhone';
import MoreSettings from './MoreSettings';
import { InstallRow } from '@/components/pwa/InstallApp';
import PushToggle from '@/components/social/PushToggle';
import React, { useState, useEffect } from 'react';
import { userStore, useUserStore, errorText } from '@/lib/user-store';
import Avatar3DView from '@/components/avatar/Avatar3DView';
import BannerBackdrop from '@/components/avatar/BannerBackdrop';
import { sound, useMuted } from '@/lib/sound';
import { formatCountdown } from '@/lib/quests';
import { PAGE_LINKS } from '@/lib/info-pages';
import { detectDeviceTier, getQualityOverride, setQualityOverride, QualityTier } from '@/lib/engine/quality';
import { Trophy, Flame, Edit2, Check, Settings, Volume2, VolumeX, MonitorSmartphone, RotateCcw, X } from 'lucide-react';
import { RivalCoin } from '@/components/brand/RivalCoin';
import { RankBadge } from '@/components/brand/RankBadge';
import { levelFor } from '@/lib/rivalrank';

type QualityChoice = 'auto' | QualityTier;

export default function ProfileView() {
  const userState = useUserStore();
  const lvl = levelFor(userState.stats.xp);
  const [isEditingName, setIsEditingName] = useState(false);
  const [nameInput, setNameInput] = useState('');
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [resetLeft, setResetLeft] = useState<number | null>(null);
  // Profile only mounts client-side (it's never the first tab), so reading storage here is safe.
  const [quality, setQuality] = useState<QualityChoice>(() => getQualityOverride() ?? 'auto');
  const [detectedTier] = useState<QualityTier>(() => detectDeviceTier());
  const [confirmReset, setConfirmReset] = useState(false);
  const [changingPhone, setChangingPhone] = useState(false);
  const isMuted = useMuted();

  // Daily quest reset countdown; also rolls quests over at local midnight while open.
  useEffect(() => {
    let day = new Date().toISOString().slice(0, 10);
    const tick = () => {
      const now = Date.now();
      setResetLeft(86_400_000 - (now % 86_400_000)); // quests reset at 00:00 UTC (server day)
      const d = new Date(now).toISOString().slice(0, 10);
      if (d !== day) {
        day = d;
        void userStore.refresh();
      }
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);

  const chooseQuality = (q: QualityChoice) => {
    sound.playTap();
    setQuality(q);
    setQualityOverride(q === 'auto' ? null : q);
    triggerToast(q === 'auto' ? 'Graphics set to automatic' : `Graphics set to ${q}`);
  };

  const triggerToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 2500);
  };

  const handleSaveName = async () => {
    const err = await userStore.setUsername(nameInput.trim());
    if (!err) {
      sound.playTap();
      setIsEditingName(false);
      triggerToast('Player handle updated!');
    } else {
      sound.playLose();
      triggerToast(err);
    }
  };

  const handleClaimQuest = async (questId: string) => {
    try {
      await userStore.claimQuest(questId);
      sound.playPowerup();
      triggerToast('Quest reward claimed!');
    } catch (e) {
      triggerToast(errorText(e));
    }
  };

  const totalMatches = userState.stats.wins + userState.stats.losses;
  const winRate = totalMatches > 0 ? Math.round((userState.stats.wins / totalMatches) * 100) : 0;

  return (
    <div className="w-full max-w-5xl mx-auto p-4 space-y-6">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed top-6 right-6 z-50 bg-cyan-400 text-black font-extrabold px-4 py-2 rounded-lg shadow-xl shadow-cyan-500/30 flex items-center gap-2 animate-in slide-in-from-top-4 duration-200">
          {toastMessage}
        </div>
      )}

      {/* Main Profile Header Card */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-[#181a29] to-[#101014] border border-white/[0.08] p-6 shadow-xl">
        <div className="flex flex-col md:flex-row items-center gap-6">
          {/* Avatar Showcase */}
          <div className="relative w-48 h-60 sm:w-52 sm:h-64 bg-[#0f0f13] rounded-2xl border border-white/[0.08] shadow-lg">
            <div className="absolute inset-0 rounded-2xl overflow-hidden">
              <BannerBackdrop bannerId={userState.avatar.bannerId} />
              <Avatar3DView avatar={userState.avatar} className="absolute inset-0" testId="profile-avatar-3d" compact />
            </div>
            <span className="absolute -bottom-2 left-1/2 -translate-x-1/2 px-2.5 py-0.5 rounded-full bg-cyan-500 text-black text-[10px] font-black uppercase tracking-wider shadow">
              LVL {userState.stats.level}
            </span>
          </div>

          {/* User Details */}
          <div className="flex-1 text-center md:text-left">
            <div className="flex items-center justify-center md:justify-start gap-2 mb-1">
              {isEditingName ? (
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={nameInput}
                    onChange={(e) => setNameInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleSaveName();
                      if (e.key === 'Escape') setIsEditingName(false);
                    }}
                    autoFocus
                    aria-label="Player name"
                    className="px-2.5 py-1 bg-black/60 border border-cyan-400 rounded-lg text-white font-bold text-lg outline-none"
                    maxLength={16}
                  />
                  <button
                    onClick={handleSaveName}
                    className="p-1.5 bg-cyan-500 text-black rounded-lg hover:bg-cyan-400"
                  >
                    <Check className="w-4 h-4 stroke-[3]" />
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <h1 className="text-2xl font-black text-white">{userState.username}</h1>
                  <button
                    onClick={() => {
                      setNameInput(userState.username);
                      setIsEditingName(true);
                    }}
                    className="text-slate-400 hover:text-white"
                    aria-label="Edit name"
                  >
                    <Edit2 className="w-4 h-4" />
                  </button>
                </div>
              )}
              <span className="text-xs font-black uppercase px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-600/50">
                {userState.stats.tier}
              </span>
            </div>

            <p className="text-xs text-slate-400 mb-4">{userState.tagline}</p>

            {/* Quick Badges */}
            <div className="flex flex-wrap items-center justify-center md:justify-start gap-4 text-xs">
              <span className="flex items-center gap-1.5 text-cyan-400 font-mono font-bold">
                <Trophy className="w-4 h-4 text-cyan-400" /> {userState.stats.rating} rating
              </span>
              <span className="text-slate-600">·</span>
              <span className="flex items-center gap-1.5 text-amber-400 font-mono font-bold">
                <RivalCoin size={16} /> {userState.stats.coins.toLocaleString()} RC
              </span>
              <span className="text-slate-600">·</span>
              <span className="flex items-center gap-1.5 text-orange-400 font-mono font-bold">
                <Flame className="w-4 h-4 text-orange-400" /> {userState.stats.streak} Streak
              </span>
              <span className="text-slate-600">·</span>
              <span className="flex items-center gap-1.5 text-emerald-400 font-mono font-bold">
                {winRate}% Win Rate
              </span>
            </div>
          </div>

          {/* Quick Baseline Switcher (for testing male / female / neutral character creation) */}
          <div className="flex flex-col items-center gap-2 p-3 bg-[#0f0f13] rounded-xl border border-white/[0.08]">
            <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">
              Base Character
            </span>
            <div className="flex items-center gap-1.5">
              {(['female', 'male', 'neutral'] as const).map((g) => (
                <button
                  key={g}
                  onClick={() => {
                    sound.playTap();
                    userStore.resetAvatarGender(g);
                    triggerToast(`Switched to ${g} base character`);
                  }}
                  className={`px-2 py-1 rounded text-[10px] font-bold capitalize transition-colors ${
                    userState.avatar.gender === g
                      ? 'bg-cyan-500 text-black'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  {g}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* RivalRank + level */}
      <div className="grid sm:grid-cols-2 gap-3" data-testid="rank-level">
        <div className="ra-panel rounded-2xl p-4 flex items-center gap-3">
          <RankBadge tier={userState.rank.tier} size={52} />
          <div className="flex-1 min-w-0">
            <div className="text-[10px] font-black tracking-[0.2em] text-white/45">RIVALRANK</div>
            <div className="text-lg font-black text-white">{userState.rank.placed ? userState.rank.tierName : `Placement ${5 - userState.rank.placementLeft}/5`}</div>
            <div className="text-xs text-white/50 tabular-nums">
              {userState.rank.rating} rating · peak {userState.rank.peak}
            </div>
            {userState.rank.seasons.length > 0 && (
              <div className="mt-1 text-[10px] text-white/40">
                Past seasons: {userState.rank.seasons.slice(-3).map((x) => `${x.season} ${x.peak}`).join(' · ')}
              </div>
            )}
          </div>
        </div>
        <div className="ra-panel rounded-2xl p-4">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black tracking-[0.2em] text-white/45">LEVEL</span>
            <span className="text-xs text-white/50 tabular-nums">{userState.stats.xp.toLocaleString()} XP lifetime</span>
          </div>
          <div className="text-lg font-black text-white">Level {lvl.level}</div>
          <div className="mt-1.5 h-2 rounded-full bg-white/10 overflow-hidden">
            <div className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-sky-300" style={{ width: `${Math.round((lvl.into / lvl.need) * 100)}%` }} />
          </div>
          <div className="mt-1 text-[10px] text-white/45 tabular-nums">
            {lvl.into.toLocaleString()} / {lvl.need.toLocaleString()} XP to level {lvl.level + 1}
          </div>
        </div>
      </div>

      {/* Career Stats Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="p-4 bg-[#16161c] rounded-xl border border-white/[0.08] text-center">
          <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1">Total Duels</span>
          <span className="text-2xl font-black text-white font-mono">{userState.stats.totalMatches}</span>
        </div>
        <div className="p-4 bg-[#16161c] rounded-xl border border-white/[0.08] text-center">
          <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1">Win / Loss</span>
          <span className="text-2xl font-black text-emerald-400 font-mono">
            {userState.stats.wins} <span className="text-slate-500 text-sm">/</span> {userState.stats.losses}
          </span>
          <span className="block text-[10px] text-white/45">{userState.stats.wins + userState.stats.losses ? `${Math.round((userState.stats.wins / (userState.stats.wins + userState.stats.losses)) * 100)}% win rate` : 'no results yet'}</span>
        </div>
        <div className="p-4 bg-[#16161c] rounded-xl border border-white/[0.08] text-center">
          <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1">Tournaments Won</span>
          <span className="text-2xl font-black text-amber-400 font-mono">{userState.stats.tournamentsWon}</span>
        </div>
        <div className="p-4 bg-[#16161c] rounded-xl border border-white/[0.08] text-center">
          <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1">Unlocked Cosmetics</span>
          <span className="text-2xl font-black text-cyan-400 font-mono">{userState.inventory.length} Items</span>
        </div>
      </div>

      {/* High Scores Across All 4 Games */}
      <div className="bg-[#16161c] border border-white/[0.08] rounded-2xl p-5 shadow-xl">
        <h2 className="text-sm font-bold uppercase tracking-wider text-slate-400 mb-4">
          PERSONAL HIGH SCORES
        </h2>
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
          {[
            { id: 'neon-dash', name: 'Neon Dash', score: userState.stats.highScores['neon-dash'], unit: 'PTS' },
            { id: 'dunk-rush', name: 'Dunk Rush', score: userState.stats.highScores['dunk-rush'], unit: 'PTS' },
            { id: 'cyber-reflex', name: 'Cyber Reflex', score: userState.stats.highScores['cyber-reflex'], unit: 'PTS' },
            { id: 'fight-night', name: 'FightNight', score: userState.stats.highScores['fight-night'], unit: 'PTS' },
            { id: 'sky-stack', name: 'Sky Stack', score: userState.stats.highScores['sky-stack'], unit: 'PTS' },
            { id: 'axe-spin', name: 'Axe Spin', score: userState.stats.highScores['axe-spin'], unit: 'PTS' },
            { id: 'beat-tiles', name: 'Beat Tiles', score: userState.stats.highScores['beat-tiles'], unit: 'PTS' },
            { id: 'slice-storm', name: 'Slice Storm', score: userState.stats.highScores['slice-storm'], unit: 'PTS' },
            { id: 'prism-hop', name: 'Prism Hop', score: userState.stats.highScores['prism-hop'], unit: 'PTS' },
            { id: 'gem-surge', name: 'Gem Surge', score: userState.stats.highScores['gem-surge'], unit: 'PTS' },
            { id: 'brick-blitz', name: 'Brick Blitz', score: userState.stats.highScores['brick-blitz'] ?? 0, unit: 'PTS' },
            { id: 'canopy-swing', name: 'Canopy Swing', score: userState.stats.highScores['canopy-swing'] ?? 0, unit: 'PTS' },
            { id: 'street-clash', name: 'Street Clash', score: userState.stats.highScores['street-clash'] ?? 0, unit: 'PTS' },
            { id: 'duck-blast', name: 'Duck Blast', score: userState.stats.highScores['duck-blast'] ?? 0, unit: 'PTS' },
            { id: 'gunner-rush', name: 'Gunner Rush', score: userState.stats.highScores['gunner-rush'] ?? 0, unit: 'PTS' },
            { id: 'strike-bowling', name: 'Strike Bowling', score: userState.stats.highScores['strike-bowling'] ?? 0, unit: 'PTS' },
            { id: 'penalty-kick', name: 'Penalty Kick', score: userState.stats.highScores['penalty-kick'] ?? 0, unit: 'PTS' },
          ].map((game) => (
            <div key={game.id} className="p-3.5 bg-[#0f0f13] rounded-xl border border-white/[0.06]">
              <span className="text-xs text-slate-400 block mb-1">{game.name}</span>
              <div className="text-xl font-black text-white font-mono">
                {game.score} <span className="text-[11px] font-normal text-slate-500">{game.unit}</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Daily Quests with Real Progress */}
      <div className="bg-[#16161c] border border-white/[0.08] rounded-2xl p-5 shadow-xl">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-sm font-bold uppercase tracking-wider text-slate-400">
            DAILY CHALLENGES & BOUNTIES
          </h2>
          <span className="text-xs text-amber-400 font-mono" data-testid="quest-reset">{resetLeft === null ? '' : `Resets in ${formatCountdown(resetLeft)}`}</span>
        </div>

        <div className="space-y-3">
          {userState.quests.map((q) => {
            const pct = Math.min(100, Math.round((q.progress / q.target) * 100));
            return (
              <div
                key={q.id}
                className="p-3.5 bg-[#0f0f13] rounded-xl border border-white/[0.06] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex-1">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="font-bold text-sm text-white">{q.title}</span>
                    <span className="text-xs text-amber-400 font-bold flex items-center gap-1 font-mono">
                      +{q.rewardCoins} <RivalCoin size={12} />
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 mb-2">{q.description}</p>
                  {/* Progress bar */}
                  <div className="w-full max-w-md h-2 bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-cyan-500 to-emerald-400 transition-all duration-300"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <span className="text-[10px] text-slate-500 font-mono mt-1 block">
                    {q.progress} / {q.target} ({pct}%)
                  </span>
                </div>

                {q.claimed ? (
                  <span className="text-xs font-bold text-slate-500 flex items-center gap-1 self-end sm:self-center">
                    <Check className="w-4 h-4" /> Claimed
                  </span>
                ) : q.completed ? (
                  <button
                    onClick={() => handleClaimQuest(q.id)}
                    data-testid={`claim-${q.id}`}
                    className="px-4 py-2 bg-emerald-500 hover:bg-emerald-400 text-black font-extrabold text-xs rounded-lg shadow-md transition-transform active:scale-95 self-end sm:self-center"
                  >
                    Claim Reward
                  </button>
                ) : (
                  <span className="text-xs text-slate-500 font-semibold self-end sm:self-center">
                    In Progress
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Settings */}
      <div className="bg-[#16161c] border border-white/[0.08] rounded-2xl p-5 shadow-xl" data-testid="settings">
        <h2 className="text-sm font-bold uppercase tracking-wider text-slate-400 mb-4 flex items-center gap-2">
          <Settings className="w-4 h-4" /> SETTINGS
        </h2>
        <div className="space-y-5">
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm font-bold text-white flex items-center gap-2">
                <MonitorSmartphone className="w-4 h-4 text-cyan-400" /> Graphics quality
              </span>
              {detectedTier && <span className="text-[11px] text-slate-500">This device: {detectedTier}</span>}
            </div>
            <div className="grid grid-cols-4 gap-2">
              {(['auto', 'low', 'medium', 'high'] as const).map((q) => (
                <button
                  key={q}
                  onClick={() => chooseQuality(q)}
                  aria-pressed={quality === q}
                  className={`py-2 rounded-lg border text-xs font-bold capitalize transition-colors ${
                    quality === q ? 'border-cyan-400 bg-cyan-950/40 text-cyan-300' : 'border-white/[0.08] bg-[#181a27] text-slate-400 hover:border-slate-600'
                  }`}
                >
                  {q}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-slate-500 mt-1.5">Low turns off glow and shadows for smoother play on older phones. Applies from the next match.</p>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-sm font-bold text-white flex items-center gap-2">
              {isMuted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4 text-cyan-400" />} Sound effects
            </span>
            <button
              role="switch"
              aria-checked={!isMuted}
              aria-label="Sound effects"
              onClick={() => sound.toggleMute()}
              className={`relative w-12 h-6 rounded-full transition-colors ${isMuted ? 'bg-slate-700' : 'bg-cyan-500'}`}
            >
              <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all ${isMuted ? 'left-0.5' : 'left-6'}`} />
            </button>
          </div>

          <MoreSettings muted={isMuted} />

          <div className="flex items-center justify-between pt-4 border-t border-white/[0.06]">
            <div>
              <span className="text-sm font-bold text-white block">Account</span>
              <span className="text-[11px] text-slate-500">{userState.guest ? (userState.canRegister ? 'Guest — progress is on this device only. Create an account to keep it.' : 'Guest mode — progress is saved on this device only.') : `Signed in with ${userState.account.phone ?? 'your phone'}. Your progress is saved to your account.`}</span>
              {!userState.guest && (
                <button onClick={() => setChangingPhone(true)} className="block mt-1 text-[11px] font-bold text-cyan-300" data-testid="change-phone-open">
                  Change phone number
                </button>
              )}
              {changingPhone && <ChangePhone current={userState.account.phone} onClose={() => setChangingPhone(false)} />}
            </div>
            {userState.guest ? (
              userState.canRegister ? (
                <button onClick={() => userStore.saveGuestProgress()} className="px-3 py-1.5 bg-amber-400 text-black font-black text-xs rounded-lg" data-testid="guest-account">
                  Save progress
                </button>
              ) : (
                <span className="text-[11px] font-bold text-cyan-300" data-testid="guest-account">Guest</span>
              )
            ) : confirmReset ? (
              <div className="flex items-center gap-2">
                <button onClick={() => userStore.signOut()} className="px-3 py-1.5 bg-rose-500 text-white font-bold text-xs rounded-lg" data-testid="confirm-signout">
                  Sign out
                </button>
                <button onClick={() => setConfirmReset(false)} aria-label="Cancel" className="p-1.5 text-slate-400 hover:text-white">
                  <X className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <button onClick={() => setConfirmReset(true)} className="px-3 py-1.5 border border-white/15 text-slate-200 font-bold text-xs rounded-lg flex items-center gap-1.5" data-testid="signout">
                <RotateCcw className="w-3.5 h-3.5" /> Sign out
              </button>
            )}
          </div>

          <InstallRow />
          {!userState.guest && <PushToggle />}

          {!userState.guest && (
            <div className="pt-4 border-t border-white/[0.06] space-y-2" data-testid="privacy-settings">
              <span className="text-sm font-bold text-white block">Privacy</span>
              {(
                [
                  ['publicProfile', 'Public profile', 'Off: only friends see your stats and history.'],
                  ['showActivity', 'Share activity with friends', 'Wins, rank-ups and new cosmetics.'],
                  ['reminders', 'Reminder notifications', 'Lucky Spin ready, login streak ending, cup closing.'],
                ] as const
              ).map(([k, label, hint]) => (
                <label key={k} className="flex items-center justify-between gap-3 py-1">
                  <span>
                    <span className="block text-sm text-white/85">{label}</span>
                    <span className="block text-[11px] text-white/40">{hint}</span>
                  </span>
                  <input type="checkbox" className="w-5 h-5 accent-[var(--ra-gold)]" checked={userState.settings[k]} onChange={(e) => void userStore.setSettings({ ...userState.settings, [k]: e.target.checked })} data-testid={`set-${k}`} />
                </label>
              ))}
              {userState.memberSince && <p className="text-[11px] text-white/35">Member since {new Date(userState.memberSince).toLocaleDateString()} · Player ID {userState.session?.uid.slice(0, 10)}</p>}
              <div className="flex flex-wrap gap-2 pt-2" data-testid="data-controls">
                <button
                  onClick={async () => {
                    try {
                      const data = await userStore.social('exportData');
                      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `rivalarcade-data-${new Date().toISOString().slice(0, 10)}.json`;
                      a.click();
                      setTimeout(() => URL.revokeObjectURL(url), 5000);
                    } catch (e) {
                      window.alert(errorText(e));
                    }
                  }}
                  className="h-9 px-3 rounded-full bg-white/[0.06] text-white/80 text-xs font-black"
                  data-testid="export-data"
                >
                  Download my data
                </button>
                <button
                  onClick={async () => {
                    const typed = window.prompt(`This permanently deletes your account, Rival Coins, items, friends and history. Type your username (${userState.username}) to confirm:`);
                    if (!typed) return;
                    try {
                      await userStore.social('deleteAccount', { confirm: typed });
                      await userStore.signOut();
                    } catch (e) {
                      window.alert(errorText(e));
                    }
                  }}
                  className="h-9 px-3 rounded-full bg-rose-500/15 text-rose-200 text-xs font-black"
                  data-testid="delete-account"
                >
                  Delete account
                </button>
              </div>
            </div>
          )}

          <div className="pt-4 border-t border-white/[0.06]" data-testid="legal-links">
            <span className="text-sm font-bold text-white block mb-2">Help & legal</span>
            <div className="grid grid-cols-2 gap-2">
              {PAGE_LINKS.map((l) => (
                <a key={l.href} href={l.href} className="h-10 px-3 rounded-lg bg-white/[0.04] border border-white/5 text-xs font-bold text-slate-300 flex items-center justify-between">
                  {l.label} <span className="text-slate-500">›</span>
                </a>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
