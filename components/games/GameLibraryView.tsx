'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { CoinShopBanner } from '@/components/store/CoinShop';
import { useUserStore, userStore, usd } from '@/lib/user-store';
import GameArt from './GameArt';
import GameModal, { preloadGame } from './GameModal';
import QuickMatchCard, { quickMatchLine } from './QuickMatch';
import { sound } from '@/lib/sound';
import { ARENA_SIZE, GameId, MatchMode, arenaPrizes, duelPrize } from '@/lib/game-types';
import { Swords, Users, Target, X, ChevronRight, Lock, Sparkles, DollarSign, Crosshair } from 'lucide-react';
import { RivalCoin } from '@/components/brand/RivalCoin';

interface GameTile {
  id: GameId;
  title: string;
  genre: string;
  blurb: string;
  from: string;
  to: string;
  tags: Category[];
}

type Category = 'action' | 'puzzle' | 'sports' | 'new' | 'popular';
const CHIPS: { id: 'all' | 'live' | Category; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'live', label: 'Live' },
  { id: 'action', label: 'Action' },
  { id: 'puzzle', label: 'Puzzle' },
  { id: 'sports', label: 'Sports' },
  { id: 'new', label: 'New' },
  { id: 'popular', label: 'Popular' },
];

export const TILES: Record<GameId, GameTile> = {
  'dunk-rush': { id: 'dunk-rush', title: 'Dunk Rush', genre: 'Flick Basketball', blurb: 'Drag and release to shoot. Swish for 2, light the flame ball for 6.', from: '#f97316', to: '#7c2d12', tags: ['sports', 'popular'] },
  'brick-blitz': { id: 'brick-blitz', title: 'Brick Blitz', genre: 'Aim & Launch', blurb: 'Endless volleys and power-ups. Hold back the wall as long as you can.', from: '#38bdf8', to: '#4338ca', tags: ['puzzle', 'new', 'popular'] },
  'neon-dash': { id: 'neon-dash', title: 'Neon Dash', genre: 'Swipe Runner', blurb: 'Swipe lanes, jump and slide down a neon highway.', from: '#ec4899', to: '#1e0b4b', tags: ['action', 'popular'] },
  'gem-surge': { id: 'gem-surge', title: 'Gem Surge', genre: 'Match-3', blurb: 'Build power gems, chain cascades — and never run out of moves.', from: '#c084fc', to: '#2e1065', tags: ['puzzle'] },
  'canopy-swing': { id: 'canopy-swing', title: 'Canopy Swing', genre: 'Hold & Swing', blurb: 'Hook a vine, swing, let go and fly. Keep your momentum.', from: '#4ade80', to: '#065f46', tags: ['action', 'new', 'popular'] },
  'sky-stack': { id: 'sky-stack', title: 'Sky Stack', genre: 'Tap Timing', blurb: "Tap to drop each slab. Perfect drops keep the tower wide — how high can you go?", from: '#f472b6', to: '#2a1b6e', tags: ['action', 'new'] },
  'axe-spin': { id: 'axe-spin', title: 'Axe Spin', genre: 'Tap Timing', blurb: "Throw axes into the spinning log. Hit another axe and it's over.", from: '#f59e0b', to: '#2b1709', tags: ['action', 'new'] },
  'beat-tiles': { id: 'beat-tiles', title: 'Beat Tiles', genre: 'Rhythm', blurb: "Tap the tiles to play the song. Faster and faster — don't miss a beat.", from: '#c084fc', to: '#12052b', tags: ['action', 'new'] },
  'slice-storm': { id: 'slice-storm', title: 'Slice Storm', genre: 'Swipe', blurb: "Swipe to slice flying fruit. Chain combos, dodge the bombs.", from: '#fb923c', to: '#2b1306', tags: ['action', 'new'] },
  'prism-hop': { id: 'prism-hop', title: 'Prism Hop', genre: 'Tap Timing', blurb: "Hop through spinning rings — only through your own colour.", from: '#a855f7', to: '#0b0718', tags: ['puzzle', 'new'] },
  'fight-night': { id: 'fight-night', title: 'FightNight', genre: 'Boxing', blurb: 'Jab, slip and land haymakers. Read his guard, counter his punches, go for the KO.', from: '#ef4444', to: '#1c0a0a', tags: ['sports', 'action', 'new'] },
  'street-clash': { id: 'street-clash', title: 'Street Clash', genre: 'Fighting', blurb: 'Live 1v1s against real people, or endless Arcade. Specials, combos, parries and supers.', from: '#f43f5e', to: '#3b0764', tags: ['action', 'new', 'popular'] },
  'duck-blast': { id: 'duck-blast', title: 'Duck Blast', genre: 'Shooting Gallery', blurb: 'Tap to shoot the ducks before they fly off. Hit the quota every wave.', from: '#38bdf8', to: '#14532d', tags: ['action', 'new'] },
  'gunner-rush': { id: 'gunner-rush', title: 'Gunner Rush', genre: 'Run & Gun', blurb: 'Blast soldiers, drones and tanks. Free hostages, grab the heavy gun.', from: '#f59e0b', to: '#3f1d0b', tags: ['action', 'new', 'popular'] },
  'strike-bowling': { id: 'strike-bowling', title: 'Strike Bowling', genre: 'Swipe Bowling', blurb: 'Disco lanes: read the oil, twirl your spin, swipe it into the pocket. Ten frames, chase the turkey.', from: '#a78bfa', to: '#1e1b4b', tags: ['sports', 'new'] },
  'penalty-kick': { id: 'penalty-kick', title: 'Penalty Kick', genre: 'Swipe Soccer', blurb: 'Swipe to shoot, bend it round the wall and beat the keeper.', from: '#22c55e', to: '#052e16', tags: ['sports', 'new'] },
  'cyber-reflex': { id: 'cyber-reflex', title: 'Cyber Reflex', genre: 'Tap & Slash', blurb: 'Hit targets dead-centre, chain perfects, dodge hazards.', from: '#14b8a6', to: '#042f2e', tags: ['action', 'new'] },
};
const ORDER: GameId[] = ['street-clash', 'gunner-rush', 'duck-blast', 'strike-bowling', 'penalty-kick', 'dunk-rush', 'fight-night', 'sky-stack', 'slice-storm', 'beat-tiles', 'axe-spin', 'prism-hop', 'canopy-swing', 'brick-blitz', 'neon-dash', 'gem-surge', 'cyber-reflex'];

/**
 * Standalone HTML5 title (not a native GameId game): Strikezone is a self-contained FPS
 * that runs its own bot deathmatch and doesn't report scores to the match engine, so its
 * tile links to its own page (/games/strikezone) instead of opening the match sheet.
 * Fields mirror GameTile.
 */
const STRIKEZONE_TILE: { id: string; title: string; genre: string; blurb: string; from: string; to: string; tags: Category[] } = {
  id: 'strikezone',
  title: 'Strikezone',
  genre: 'FPS Arena',
  blurb: 'Drop into the Dockside Yard, outgun 6 enemy bots and race to 30 kills.',
  from: '#b45309',
  to: '#1c0a0a',
  tags: ['action', 'new'],
};

interface ModeCard {
  mode: Exclude<MatchMode, 'tournament' | 'blitz' | 'streak'>;
  title: string;
  icon: React.ReactNode;
  color: string;
  desc: string;
  prize: (entry: number, fmt: (n: number) => string) => string;
  paid: boolean;
}

const MODES: ModeCard[] = [
  { mode: 'duel', title: '1v1', icon: <Swords className="w-5 h-5" />, color: '#22d3ee', desc: 'A real player, the same seed, one run each. Higher score wins.', prize: (e, f) => `Win ${f(duelPrize(e))} · +1 crown`, paid: true },
  { mode: 'arena', title: 'Live Arena', icon: <Users className="w-5 h-5" />, color: '#f472b6', desc: `Up to ${ARENA_SIZE} real players on one seed. Top 3 earn Rival Coins.`, prize: (e, f) => `1st ${f(arenaPrizes(e)[0])} · 2nd ${f(arenaPrizes(e)[1])} · 3rd ${f(arenaPrizes(e)[2])}`, paid: true },
  { mode: 'practice', title: 'Practice', icon: <Target className="w-5 h-5" />, color: '#94a3b8', desc: 'Solo and free on a random seed. No opponent, no stakes.', prize: () => 'Earn Rival Coins & XP', paid: false },
];

/** Street Clash: 1v1s are live, real-time fights against real people; solo play is the endless Arcade. */
const MODE_OVERRIDES: Partial<Record<GameId, Partial<Record<MatchMode, Partial<ModeCard>>>>> = {
  'street-clash': {
    duel: { title: 'Live 1v1', desc: 'Fight a real person in real time — real players only, no bots. First to 2 rounds.', prize: () => 'Win the match · +100 points · +1 crown' },
    arena: { desc: `An Arcade run against up to ${ARENA_SIZE} real players’ scores. Top 3 earn Rival Coins.` },
    practice: { title: 'Arcade', desc: 'Endless fighters, each tougher. Random stages. Play for the high score.' },
  },
};
const modesFor = (id: GameId) => MODES.map((m) => ({ ...m, ...(MODE_OVERRIDES[id]?.[m.mode] ?? {}) }));

export default function GameLibraryView() {
  const userState = useUserStore();
  const [sheet, setSheet] = useState<GameId | null>(null);
  const [currency, setCurrency] = useState<'coins' | 'usd'>('coins');
  const [entry, setEntry] = useState<number>(0);
  const [chip, setChip] = useState<(typeof CHIPS)[number]['id']>('all');
  const [activeGame, setActiveGame] = useState<{ gameId: GameId; mode: MatchMode; entry: number; currency: 'coins' | 'usd'; contestId?: string; intro?: string } | null>(null);
  const coins = userState.stats.coins;
  const cash = userState.cash;
  const cashOn = cash.mode !== 'off';
  const cashBlock = !cash.allowed ? 'Cash games aren’t available in your location.' : !userState.account.adult ? 'Cash games are 18+.' : userState.account.underReview ? 'Your account is under review.' : null;
  const balance = currency === 'usd' ? userState.cashCents : coins;
  const tiers = currency === 'usd' ? cash.entries : userState.coinEntries;
  const fmt = (n: number) => (currency === 'usd' ? usd(n) : `${n.toLocaleString()} RC`);

  // Games with a cup running right now get a LIVE badge (and the Live filter).
  useEffect(() => {
    void userStore.refreshCups();
  }, []);
  const liveGames = new Set(userState.cups.map((c) => c.gameId));

  useEffect(() => {
    if (!sheet) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setSheet(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sheet]);

  const launch = (gameId: GameId, mode: MatchMode, stake: number) => {
    sound.playTap();
    setSheet(null);
    setActiveGame({ gameId, mode, entry: mode === 'practice' ? 0 : stake, currency: mode === 'practice' ? 'coins' : currency });
  };
  // The welcome tour starts a first practice game.
  useEffect(() => {
    const play = (e: Event) => {
      const d = (e as CustomEvent<{ gameId: GameId; mode: MatchMode }>).detail;
      if (d && TILES[d.gameId]) setActiveGame({ gameId: d.gameId, mode: d.mode, entry: 0, currency: 'coins' });
    };
    window.addEventListener('ra:play', play);
    return () => window.removeEventListener('ra:play', play);
  }, []);
  const pickCurrency = (c: 'coins' | 'usd') => {
    sound.playTap();
    setCurrency(c);
    setEntry(c === 'usd' ? cash.entries[0] ?? 100 : 25);
  };

  const visible = ORDER.filter((id) => chip === 'all' || (chip === 'live' ? liveGames.has(id) : TILES[id].tags.includes(chip)));
  const tile = sheet ? TILES[sheet] : null;

  return (
    <div className="w-full max-w-5xl mx-auto pb-6" data-testid="lobby">
      {userState.guest && !userState.canRegister && (
        <div className="mx-4 mb-3 rounded-2xl bg-cyan-500/10 ring-1 ring-cyan-400/25 px-4 py-3 text-[12px] text-cyan-100" data-testid="guest-banner">
          <span className="font-black">Guest mode</span> — play every game in practice, earn Rival Coins and unlock gear. Progress is saved on this device. 1v1s, arenas and cups against real players open when sign-in goes live.
        </div>
      )}
      <QuickMatchCard onMatched={(m) => setActiveGame({ gameId: m.gameId, mode: 'duel', entry: 0, currency: 'coins', contestId: m.contestId, intro: quickMatchLine(m) })} />
      <div className="mx-4 mb-3">
        <CoinShopBanner dismissible />
      </div>
      {/* Category chips */}
      <div className="sticky top-16 z-30 -mt-1 pb-3 pt-1 bg-gradient-to-b from-[#0b0b10]/0 via-[#0b0b10]/0 to-transparent">
        <div className="flex gap-2 overflow-x-auto px-4 py-1 no-scrollbar" role="tablist" aria-label="Game categories">
          {CHIPS.map((c) => {
            const on = chip === c.id;
            return (
              <button
                key={c.id}
                role="tab"
                aria-selected={on}
                onClick={() => {
                  sound.playTap();
                  setChip(c.id);
                }}
                className={`shrink-0 h-10 px-5 rounded-full text-[15px] font-bold transition-colors flex items-center gap-1.5 ${
                  on ? 'bg-[#141420] text-white ring-2 ring-white/85' : 'bg-white/[0.07] text-white/60'
                }`}
                data-testid={`chip-${c.id}`}
              >
                {c.id === 'live' && <span className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399]" />}
                {c.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Game grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5 px-4">
        {visible.map((id) => {
          const g = TILES[id];
          return (
            <button
              key={id}
              onClick={() => {
                sound.playTap();
                preloadGame(id);
                setSheet(id);
              }}
              onPointerEnter={() => preloadGame(id)}
              className="group relative aspect-[300/430] overflow-hidden rounded-[22px] text-left shadow-[0_10px_30px_-12px_rgba(0,0,0,0.8)] ring-1 ring-white/10 active:scale-[0.97] transition-transform"
              style={{ background: `linear-gradient(160deg, ${g.from}, ${g.to})` }}
              data-testid={`tile-${id}`}
              aria-label={`${g.title} — ${g.genre}`}
            >
              <GameArt id={id} />
              <div className="absolute top-2.5 right-2.5 flex flex-col items-end gap-1">
                {liveGames.has(id) && (
                  <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/55 backdrop-blur text-[10px] font-black text-emerald-300">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" /> LIVE
                  </span>
                )}
                {g.tags.includes('new') && <span className="px-2 py-0.5 rounded-full bg-white text-black text-[10px] font-black">NEW</span>}
              </div>
            </button>
          );
        })}
        {(chip === 'all' || chip === 'action' || chip === 'new') && (
          <Link
            href="/games/strikezone"
            className="group relative aspect-[300/430] overflow-hidden rounded-[22px] text-left shadow-[0_10px_30px_-12px_rgba(0,0,0,0.8)] ring-1 ring-white/10 active:scale-[0.97] transition-transform"
            style={{ background: `linear-gradient(160deg, ${STRIKEZONE_TILE.from}, ${STRIKEZONE_TILE.to})` }}
            data-testid="tile-strikezone"
            aria-label={`${STRIKEZONE_TILE.title} — ${STRIKEZONE_TILE.genre}`}
          >
            {/* Typographic cover for now — this title has no mascot art yet. */}
            <span className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-4 text-center">
              <Crosshair className="w-14 h-14 text-white/85" />
              <span className="text-3xl text-white leading-none drop-shadow" style={{ fontFamily: "'Lilita One', system-ui" }}>
                STRIKEZONE
              </span>
              <span className="text-[11px] font-black tracking-widest text-white/70 uppercase">{STRIKEZONE_TILE.genre}</span>
            </span>
            <span className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-full bg-white text-black text-[10px] font-black">NEW</span>
          </Link>
        )}
        {chip === 'all' && (
          <div className="relative aspect-[300/430] rounded-[22px] overflow-hidden bg-gradient-to-b from-[#1b1d2a] to-[#0d0e15] ring-1 ring-white/5 flex flex-col items-center justify-center text-center p-4" aria-hidden>
            <Sparkles className="w-8 h-8 text-white/25 mb-2" />
            <span className="text-white/45 font-black text-lg" style={{ fontFamily: "'Lilita One', system-ui" }}>
              MORE GAMES
            </span>
            <span className="text-white/30 text-xs font-bold">coming soon</span>
          </div>
        )}
        {visible.length === 0 && (
          <div className="col-span-2 py-16 text-center text-white/40 text-sm font-bold">No live cups right now — check back soon.</div>
        )}
      </div>

      {/* Mode sheet */}
      {tile && (
        <div className="fixed inset-0 z-[55] flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm" onClick={() => setSheet(null)} data-testid="mode-sheet">
          <div
            className="w-full sm:max-w-md max-h-[92dvh] overflow-y-auto rounded-t-[28px] sm:rounded-[28px] bg-[#101018] border border-white/10 pb-[max(env(safe-area-inset-bottom),16px)] animate-in slide-in-from-bottom duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="relative h-44 overflow-hidden">
              <div className="absolute inset-0 [&>svg]:w-full [&>svg]:h-[260%] [&>svg]:-translate-y-[22%]">
                <GameArt id={tile.id} />
              </div>
              <div className="absolute inset-0 bg-gradient-to-t from-[#101018] via-[#101018]/30 to-transparent" />
              <button onClick={() => setSheet(null)} aria-label="Close" className="absolute top-3 right-3 w-9 h-9 rounded-full bg-black/40 backdrop-blur flex items-center justify-center text-white">
                <X className="w-5 h-5" />
              </button>
              <div className="absolute bottom-2 left-4 right-4">
                <span className="text-[10px] font-black tracking-widest text-white/70 uppercase">{tile.genre}</span>
                <h3 className="text-3xl text-white leading-none drop-shadow" style={{ fontFamily: "'Lilita One', system-ui" }}>
                  {tile.title}
                </h3>
                <p className="text-xs text-white/75 mt-1">
                  {tile.blurb}
                  {(userState.stats.highScores[tile.id] || 0) > 0 && <span className="ml-1 font-black text-amber-300">Best {userState.stats.highScores[tile.id].toLocaleString()}</span>}
                </p>
              </div>
            </div>

            <div className="p-4">
              {cashOn && (
                <div className="grid grid-cols-2 gap-1 p-1 mb-3 rounded-2xl bg-white/[0.06]" role="tablist" aria-label="Play for">
                  {(['coins', 'usd'] as const).map((c) => (
                    <button key={c} role="tab" aria-selected={currency === c} onClick={() => pickCurrency(c)} className={`h-10 rounded-xl text-sm font-black flex items-center justify-center gap-1.5 ${currency === c ? (c === 'usd' ? 'bg-emerald-400 text-black' : 'bg-amber-400 text-black') : 'text-white/60'}`} data-testid={`currency-${c}`}>
                      {c === 'usd' ? <DollarSign className="w-4 h-4" /> : <RivalCoin size={16} />} {c === 'usd' ? 'Cash' : 'Rival Coins'}
                    </button>
                  ))}
                </div>
              )}
              {currency === 'usd' && cashBlock && <p className="mb-3 text-xs font-bold text-rose-300 text-center" data-testid="cash-blocked">{cashBlock}</p>}
              {tiers.length > 1 && (<>
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-black tracking-widest text-white/50">ENTRY</span>
                <span className={`flex items-center gap-1 text-xs font-black ${currency === 'usd' ? 'text-emerald-300' : 'text-amber-300'}`} suppressHydrationWarning>
                  {currency === 'usd' ? usd(balance) : <><RivalCoin size={14} /> {coins.toLocaleString()}</>}
                </span>
              </div>
              <div className="grid grid-cols-5 gap-1.5 mb-4" role="radiogroup" aria-label="Entry fee">
                {tiers.map((s) => {
                  const afford = balance >= s;
                  const on = entry === s;
                  return (
                    <button
                      key={s}
                      role="radio"
                      aria-checked={on}
                      disabled={!afford}
                      onClick={() => {
                        sound.playTap();
                        setEntry(s);
                      }}
                      className={`h-11 rounded-xl text-sm font-black border transition-colors ${
                        on ? (currency === 'usd' ? 'bg-emerald-400 text-black border-emerald-300' : 'bg-amber-400 text-black border-amber-300') : afford ? 'bg-white/5 text-white border-white/10' : 'bg-white/5 text-white/25 border-white/5'
                      }`}
                      data-testid={`stake-${s}`}
                    >
                      {s === 0 ? 'FREE' : currency === 'usd' ? usd(s) : s}
                    </button>
                  );
                })}
              </div>
              </>)}
              {currency === 'usd' && userState.cashCents < (cash.entries[0] ?? 100) && !cashBlock && <p className="-mt-2 mb-3 text-[11px] text-white/50 text-center">Add cash in Profile → Wallet to play for real money.</p>}

              <div className="space-y-2">
                {modesFor(tile.id).map((m) => {
                  const stake = m.paid ? entry : 0;
                  const locked = m.paid && (userState.guest || stake > balance || (currency === 'usd' && !!cashBlock));
                  return (
                    <button
                      key={m.mode}
                      disabled={locked}
                      onClick={() => launch(tile.id, m.mode, stake)}
                      className="w-full flex items-center gap-3 p-3 rounded-2xl bg-white/[0.05] border border-white/10 text-left active:scale-[0.98] transition-transform disabled:opacity-40"
                      data-testid={`mode-${m.mode}`}
                    >
                      <span className="w-11 h-11 shrink-0 rounded-xl flex items-center justify-center text-black" style={{ background: m.color }}>
                        {m.icon}
                      </span>
                      <span className="flex-1 min-w-0">
                        <span className="flex items-center gap-2">
                          <span className="text-base font-black text-white">{m.title}</span>
                          {m.paid && <span className={`px-1.5 py-0.5 rounded bg-black/40 text-[10px] font-black ${currency === 'usd' ? 'text-emerald-300' : 'text-amber-300'}`}>{stake === 0 ? 'FREE' : `${fmt(stake)} ENTRY`}</span>}
                        </span>
                        <span className="block text-[11px] text-white/55 leading-snug">{m.paid && userState.guest ? (userState.canRegister ? 'Create a free account to play real rivals.' : 'Real-player matches unlock when sign-in goes live.') : m.desc}</span>
                        <span className="block text-[11px] font-bold mt-0.5" style={{ color: m.color }}>
                          {m.paid ? m.prize(stake, fmt) : m.prize(0, fmt)}
                        </span>
                      </span>
                      {locked ? <Lock className="w-4 h-4 text-white/40" /> : <ChevronRight className="w-5 h-5 text-white/40" />}
                    </button>
                  );
                })}
              </div>
              <p className="mt-3 text-[10px] text-white/35 text-center">
                {currency === 'usd' ? 'Skill contests between real players. 10% service fee on paid pots. 18+, void where prohibited.' : 'All Rival Coin matches are free to enter. Rival Coins are a cosmetic currency with no cash value.'} <a href="/rules" className="underline">Rules</a>
              </p>
            </div>
          </div>
        </div>
      )}

      {activeGame && <GameModal gameId={activeGame.gameId} mode={activeGame.mode} entry={activeGame.entry} currency={activeGame.currency} contestId={activeGame.contestId} intro={activeGame.intro} onClose={() => setActiveGame(null)} />}
    </div>
  );
}
