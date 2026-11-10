'use client';

import React, { useEffect, useState } from 'react';
import { SEASON_TIERS, useUserStore, userStore, usd } from '@/lib/user-store';
import AuthGate from '@/components/auth/AuthGate';
import { SplashGate, SplashMarkup } from '@/components/SplashScreen';
import WalletView from '@/components/wallet/WalletView';
import { leagueFor, LEAGUES } from '@/lib/game-types';
import { sound } from '@/lib/sound';
import GameLibraryView from '@/components/games/GameLibraryView';
import TournamentView from '@/components/tournaments/TournamentView';
import DressingRoom from '@/components/wardrobe/DressingRoom';
import LeaderboardView from '@/components/leaderboards/LeaderboardView';
import StoreView from '@/components/store/StoreView';
import SeasonView from '@/components/store/SeasonView';
import ChallengesView from '@/components/rewards/ChallengesView';
import { RivalCoin } from '@/components/brand/RivalCoin';
import NotificationBell from '@/components/social/NotificationBell';
import FriendsView from '@/components/social/FriendsView';
import AdminView from '@/components/admin/AdminView';
import ProfileView from '@/components/profile/ProfileView';
import ResultsView from '@/components/results/ResultsView';
import AvatarView from '@/components/avatar/AvatarView';
import { Trophy, Crown, Gamepad2, Gift, CircleUser } from 'lucide-react';

type Tab = 'results' | 'leagues' | 'play' | 'rewards' | 'profile';

const DISPLAY = { fontFamily: "'Lilita One', system-ui, sans-serif" };

/** Gold crown with a soft highlight (header badge). */
function CrownBadge() {
  return (
    <svg viewBox="0 0 48 40" className="w-11 h-9 drop-shadow-[0_2px_6px_rgba(250,204,21,0.35)]" aria-hidden>
      <defs>
        <linearGradient id="hdr-crown" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fde68a" />
          <stop offset="1" stopColor="#f59e0b" />
        </linearGradient>
      </defs>
      <path d="M4 14 L14 22 L24 4 L34 22 L44 14 L40 34 H8 Z" fill="url(#hdr-crown)" stroke="#92400e" strokeWidth="2" strokeLinejoin="round" />
      <rect x="8" y="31" width="32" height="6" rx="2" fill="#f59e0b" stroke="#92400e" strokeWidth="2" />
      <circle cx="24" cy="4" r="3" fill="#fef3c7" />
      <circle cx="4" cy="14" r="2.6" fill="#fef3c7" />
      <circle cx="44" cy="14" r="2.6" fill="#fef3c7" />
    </svg>
  );
}

function Segments<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: { id: T; label: string }[] }) {
  return (
    <div className="flex p-1 rounded-full bg-white/[0.07] mb-4" role="tablist">
      {items.map((it) => (
        <button
          key={it.id}
          role="tab"
          aria-selected={value === it.id}
          onClick={() => {
            sound.playTap();
            onChange(it.id);
          }}
          className={`relative flex-1 h-10 rounded-full text-sm font-black transition-colors ${value === it.id ? 'bg-white text-black' : 'text-white/60 hover:text-white'}`}
          data-testid={`seg-${it.id}`}
        >
          {it.label}
        </button>
      ))}
    </div>
  );
}

export default function Home() {
  return (
    <>
      <SplashMarkup />
      <SplashGate />
      <AuthGate>
        <App />
      </AuthGate>
    </>
  );
}

function App() {
  const [tab, setTab] = useState<Tab>('play');
  const [leagueSeg, setLeagueSeg] = useState<'cups' | 'rankings'>('cups');
  const [profileSeg, setProfileSeg] = useState<'profile' | 'friends' | 'wallet' | 'wardrobe' | 'admin'>('profile');
  const [rewardSeg, setRewardSeg] = useState<'shop' | 'challenges' | 'season'>('shop');
  const userState = useUserStore();
  const crowns = userState.stats.crowns ?? 0;
  const league = leagueFor(crowns);

  // Back from Stripe (deposit / ID check / payout setup): open the wallet and refresh.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get('wallet');
    if (!q) return;
    setTab('profile');
    setProfileSeg('wallet');
    void userStore.refresh({ refreshPayouts: q === 'payouts' });
    window.history.replaceState(null, '', window.location.pathname);
  }, []);

  const go = (t: Tab) => {
    sound.playTap();
    setTab(t);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const cupBadge = false;
  const resultsBadge = userState.serverMatches.some((m) => m.status === 'settled' && m.kind !== 'practice' && Date.now() - m.at < 3_600_000);
  const passBadge = SEASON_TIERS.some((t) => userState.seasonXp >= t.xpRequired && !userState.claimedFreeTiers.includes(t.tier));
  const questBadge =
    !userState.login.claimedToday ||
    userState.quests.some((q) => q.completed && !q.claimed) ||
    userState.weekly.challenges.some((q) => q.completed && !q.claimed) ||
    userState.achievements.some((q) => q.completed && !q.claimed);

  const NAV: { id: Tab; label: string; icon: React.ComponentType<{ className?: string }>; badge?: boolean }[] = [
    { id: 'results', label: 'Results', icon: Trophy, badge: resultsBadge },
    { id: 'leagues', label: 'Leagues', icon: Crown, badge: cupBadge },
    { id: 'play', label: 'Play', icon: Gamepad2 },
    { id: 'rewards', label: 'Rewards', icon: Gift, badge: passBadge || (questBadge && !userState.guest) },
    { id: 'profile', label: 'Profile', icon: CircleUser },
  ];

  return (
    <div className="min-h-[100dvh] bg-[var(--ra-ink)] text-slate-100 flex flex-col pb-[calc(84px+env(safe-area-inset-bottom))]">
      {/* Ambient glow behind the header, like light spilling from the game art */}
      <div className="pointer-events-none fixed inset-x-0 top-0 h-56 z-0 bg-[radial-gradient(60%_80%_at_15%_0%,rgba(233,185,73,0.16),transparent_70%),radial-gradient(60%_80%_at_85%_0%,rgba(56,232,255,0.10),transparent_70%)]" />

      {/* Header: crown progress + coin balance */}
      <header className="sticky top-0 z-40 h-16 px-4 pt-[env(safe-area-inset-top)] flex items-center justify-between bg-[var(--ra-ink)]/75 backdrop-blur-xl border-b border-white/[0.06]">
        <button onClick={() => go('leagues')} className="flex items-center gap-2 min-w-0" aria-label={`${league.name} league, ${crowns} crowns`} data-testid="hdr-crowns">
          <CrownBadge />
          <span className="relative w-16 sm:w-40 h-3.5 rounded-full bg-black/50 ring-1 ring-white/10 overflow-hidden">
            <span className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-sky-500 to-cyan-300 shadow-[0_0_10px_rgba(56,189,248,0.6)]" style={{ width: `${Math.max(6, Math.round(league.progress * 100))}%` }} />
          </span>
          <span className="text-xl font-black text-white tabular-nums" suppressHydrationWarning>
            {crowns}
          </span>
        </button>
        <div className="flex items-center gap-2">
          {userState.cash.mode !== 'off' && (
            <button
              onClick={() => {
                go('profile');
                setProfileSeg('wallet');
              }}
              className="flex items-center gap-1 h-11 px-3 rounded-full bg-emerald-500/15 ring-1 ring-emerald-400/30"
              aria-label="Cash balance"
              data-testid="hdr-cash"
            >
              <span className="text-emerald-300 font-black">$</span>
              <span className="text-base font-black text-white tabular-nums">{usd(userState.cashCents).slice(1)}</span>
            </button>
          )}
          <button
            onClick={() => {
              go('profile');
              setProfileSeg('wallet');
            }}
            className="flex items-center gap-1.5 h-11 pl-1.5 pr-3 rounded-full bg-black/50 ring-1 ring-[var(--ra-gold)]/35 hover:ring-[var(--ra-gold)]/70 transition-shadow"
            aria-label={`Rival Coins: ${userState.stats.coins.toLocaleString()}. Open wallet`}
            data-testid="hdr-coins"
          >
            <RivalCoin size={30} detail="full" />
            <span className="text-lg font-black text-white tabular-nums" suppressHydrationWarning>
              {userState.stats.coins.toLocaleString()}
            </span>
            <span className="text-[10px] font-black ra-gold-text">RC</span>
          </button>
          <NotificationBell />
        </div>
      </header>

      <main className="relative flex-1 w-full max-w-5xl mx-auto pt-2">
        {tab === 'play' && <GameLibraryView />}

        {tab === 'results' && <ResultsView onPlay={() => go('play')} />}

        {tab === 'leagues' && (
          <div className="px-4 max-w-3xl mx-auto">
            <div className="relative overflow-hidden rounded-3xl p-4 mb-4 ring-1 ring-white/10" style={{ background: `radial-gradient(120% 120% at 0% 0%, ${league.color}40, #12121b 60%)` }} data-testid="league-card">
              <div className="flex items-center gap-3">
                <div className="w-16 h-16 rounded-2xl bg-black/40 flex items-center justify-center ring-1 ring-white/10">
                  <AvatarView avatar={userState.avatar} size={70} animate={false} />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-2xl leading-none" style={{ ...DISPLAY, color: league.color }} data-testid="league-name">
                    {league.name.toUpperCase()} LEAGUE
                  </div>
                  <div className="mt-2 h-2.5 rounded-full bg-black/40 overflow-hidden">
                    <div className="h-full rounded-full" style={{ width: `${Math.round(league.progress * 100)}%`, background: league.color }} />
                  </div>
                  <div className="mt-1 text-[11px] font-bold text-white/55" suppressHydrationWarning>
                    {crowns} crowns{league.next ? ` · ${league.next.crowns - crowns} to ${league.next.name}` : ' · top league'}
                  </div>
                </div>
              </div>
              <div className="mt-3 flex gap-1">
                {LEAGUES.map((l, i) => (
                  <div key={l.name} className="flex-1 text-center">
                    <div className={`h-1.5 rounded-full ${i <= league.index ? '' : 'opacity-25'}`} style={{ background: l.color }} />
                    <div className={`mt-1 text-[9px] font-black ${i === league.index ? 'text-white' : 'text-white/35'}`}>{l.name.toUpperCase()}</div>
                  </div>
                ))}
              </div>
              <p className="mt-3 text-[11px] text-white/50">Earn crowns against real players: win 1v1s (+1), place 1st/2nd in Live Arenas (+2/+1), and finish top 3 in cups (+3/+2/+1).</p>
            </div>
            <Segments
              value={leagueSeg}
              onChange={setLeagueSeg}
              items={[
                { id: 'cups', label: 'Cups' },
                { id: 'rankings', label: 'Rankings' },
              ]}
            />
          </div>
        )}
        {tab === 'leagues' && leagueSeg === 'cups' && <TournamentView />}
        {tab === 'leagues' && leagueSeg === 'rankings' && <LeaderboardView />}

        {tab === 'rewards' && (
          <div className="px-4 max-w-3xl mx-auto">
            <Segments
              value={rewardSeg}
              onChange={setRewardSeg}
              items={[
                { id: 'shop', label: 'Shop' },
                { id: 'challenges', label: 'Challenges' },
                { id: 'season', label: 'Season' },
              ]}
            />
          </div>
        )}
        {tab === 'rewards' && rewardSeg === 'shop' && <StoreView />}
        {tab === 'rewards' && rewardSeg === 'challenges' && <ChallengesView />}
        {tab === 'rewards' && rewardSeg === 'season' && <SeasonView />}

        {tab === 'profile' && (
          <div className="px-4 max-w-3xl mx-auto">
            <Segments
              value={profileSeg}
              onChange={setProfileSeg}
              items={[
                { id: 'profile', label: 'Profile' },
                ...(userState.guest ? [] : [{ id: 'friends' as const, label: 'Friends' }]),
                { id: 'wallet', label: 'Wallet' },
                { id: 'wardrobe', label: 'Style' },
                ...(userState.isAdmin ? [{ id: 'admin' as const, label: 'Admin' }] : []),
              ]}
            />
          </div>
        )}
        {tab === 'profile' && profileSeg === 'profile' && <ProfileView />}
        {tab === 'profile' && profileSeg === 'wallet' && <WalletView />}
        {tab === 'profile' && profileSeg === 'wardrobe' && <DressingRoom />}
        {tab === 'profile' && profileSeg === 'friends' && <FriendsView />}
        {tab === 'profile' && profileSeg === 'admin' && userState.isAdmin && <AdminView />}
      </main>

      {/* Bottom tab bar */}
      <nav className="fixed bottom-0 inset-x-0 z-40 bg-[var(--ra-ink)]/95 backdrop-blur-xl border-t border-white/[0.06] pb-[env(safe-area-inset-bottom)]">
        <div className="max-w-xl mx-auto grid grid-cols-5">
          {NAV.map((item) => {
            const Icon = item.icon;
            const on = tab === item.id;
            return (
              <button key={item.id} onClick={() => go(item.id)} className={`relative flex flex-col items-center gap-1 pt-2.5 pb-2 transition-colors ${on ? 'text-[var(--ra-gold-hi)]' : 'text-white/45 hover:text-white/75'}`} aria-current={on ? 'page' : undefined}>
                {on && <span className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-[3px] rounded-b-full bg-[var(--ra-gold)]" aria-hidden />}
                <span className="relative">
                  <Icon className={`w-7 h-7 ${on ? 'stroke-[2.4]' : 'stroke-[1.9]'}`} />
                  {item.badge && (
                    <span className="absolute -top-1.5 -right-2.5 w-4 h-4 rounded-full bg-rose-500 ring-2 ring-[var(--ra-ink)] text-[9px] font-black flex items-center justify-center text-white" aria-label="new">
                      !
                    </span>
                  )}
                </span>
                <span className={`text-[12px] ${on ? 'font-black' : 'font-semibold'}`}>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
