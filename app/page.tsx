"use client";

import React, { useEffect, useState } from "react";
import CoinShop, { AddCoinsButton } from "@/components/store/CoinShop";
import Onboarding from "@/components/onboarding/Onboarding";
import { InviteWelcome } from "@/components/social/InviteFriends";
import { SEASON_TIERS, useUserStore, userStore, usd } from "@/lib/user-store";
import AuthGate from "@/components/auth/AuthGate";
import { SplashGate, SplashMarkup } from "@/components/SplashScreen";
import WalletView from "@/components/wallet/WalletView";
import { RANK_TIERS, seasonLabel } from "@/lib/rivalrank";
import { RankBadge } from "@/components/brand/RankBadge";
import { sound } from "@/lib/sound";
import GameLibraryView from "@/components/games/GameLibraryView";
import TournamentView from "@/components/tournaments/TournamentView";
import DressingRoom from "@/components/wardrobe/DressingRoom";
import LeaderboardView from "@/components/leaderboards/LeaderboardView";
import CrewsView from "@/components/leaderboards/CrewsView";
import KnockoutView from "@/components/tournaments/KnockoutView";
import StoreView from "@/components/store/StoreView";
import SeasonView from "@/components/store/SeasonView";
import ChallengesView from "@/components/rewards/ChallengesView";
import { RivalCoin } from "@/components/brand/RivalCoin";
import NotificationBell from "@/components/social/NotificationBell";
import FriendsView from "@/components/social/FriendsView";
import AdminView from "@/components/admin/AdminView";
import ProfileView from "@/components/profile/ProfileView";
import ResultsView from "@/components/results/ResultsView";
import LiveRoom, { LiveHub } from "@/components/live/LiveRoom";
import { syncPush } from "@/lib/client/push";
import {
  GuestCarried,
  GuestNudge,
  GuestStrip,
} from "@/components/auth/GuestNotice";
import {
  BoostStrip,
  LuckySpinCard,
  useSpinStatus,
} from "@/components/rewards/LuckySpin";
import WinnersTicker from "@/components/ticker/WinnersTicker";
import { InstallBanner, useServiceWorker } from "@/components/pwa/InstallApp";
import { Trophy, Crown, Gamepad2, Gift, CircleUser } from "lucide-react";

type Tab = "results" | "leagues" | "play" | "rewards" | "profile";

const DISPLAY = { fontFamily: "'Lilita One', system-ui, sans-serif" };

function Segments<T extends string>({
  value,
  onChange,
  items,
}: {
  value: T;
  onChange: (v: T) => void;
  items: { id: T; label: string }[];
}) {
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
          className={`relative flex-1 h-10 rounded-full text-sm font-black transition-colors ${value === it.id ? "bg-white text-black" : "text-white/60 hover:text-white"}`}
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
  const [tab, setTab] = useState<Tab>("play");
  const [leagueSeg, setLeagueSeg] = useState<
    "cups" | "knockout" | "crews" | "rankings"
  >("cups");
  const [profileSeg, setProfileSeg] = useState<
    "profile" | "friends" | "wallet" | "wardrobe" | "admin"
  >("profile");
  const [rewardSeg, setRewardSeg] = useState<"shop" | "challenges" | "season">(
    "shop",
  );
  const userState = useUserStore();
  const crowns = userState.stats.crowns ?? 0;
  const rank = userState.rank;
  const tierIndex = Math.max(
    0,
    RANK_TIERS.findIndex((t) => t.id === rank.tier),
  );
  const tier = RANK_TIERS[tierIndex];

  // Live rooms: opened from the Play tab, a shared ?room=CODE link or a room invite notification.
  const [roomCode, setRoomCode] = useState<string | null>(null);
  useEffect(() => {
    const open = (e: Event) =>
      setRoomCode(
        String((e as CustomEvent).detail ?? "").toUpperCase() || null,
      );
    window.addEventListener("ra:open-room", open);
    // Tapped a device notification: ?open=results|friends, or ?room=CODE.
    const route = (url: string) => {
      const p = new URL(url, window.location.origin).searchParams;
      const room = p.get("room")?.toUpperCase();
      if (room && /^[A-HJ-NP-Z2-9]{6}$/.test(room))
        window.dispatchEvent(new CustomEvent("ra:open-room", { detail: room }));
      const o = p.get("open");
      if (o === "results") setTab("results");
      if (o === "play") setTab("play");
      if (o === "cups") {
        setTab("leagues");
        setLeagueSeg("cups");
      }
      if (o === "knockout") {
        setTab("leagues");
        setLeagueSeg("knockout");
      }
      if (o === "crews") {
        setTab("leagues");
        setLeagueSeg("crews");
      }
      if (o === "rewards") {
        setTab("rewards");
        setRewardSeg("challenges");
      }
      if (o === "spin") {
        setTab("play");
        setTimeout(() => window.dispatchEvent(new Event("ra:open-spin")), 300);
      }
      if (o === "friends") {
        setTab("profile");
        setProfileSeg("friends");
      }
    };
    const fromApp = (e: Event) =>
      typeof (e as CustomEvent).detail === "string" &&
      route((e as CustomEvent).detail);
    window.addEventListener("ra:route", fromApp);
    const fromWorker = (e: MessageEvent) => {
      if (e.data?.type === "ra-open" && typeof e.data.url === "string")
        route(e.data.url);
    };
    navigator.serviceWorker?.addEventListener("message", fromWorker);
    const first = new URLSearchParams(window.location.search).get("open");
    if (first) {
      window.history.replaceState(null, "", window.location.pathname);
      queueMicrotask(() => route(`/?open=${first}`));
    }
    const q = new URLSearchParams(window.location.search)
      .get("room")
      ?.toUpperCase();
    if (q && /^[A-HJ-NP-Z2-9]{6}$/.test(q)) {
      window.history.replaceState(null, "", window.location.pathname);
      window.dispatchEvent(new CustomEvent("ra:open-room", { detail: q }));
    }
    return () => {
      window.removeEventListener("ra:open-room", open);
      window.removeEventListener("ra:route", fromApp);
      navigator.serviceWorker?.removeEventListener("message", fromWorker);
    };
  }, []);

  useServiceWorker();

  // Keep this device's push subscription registered (never prompts).
  const signedIn = !userState.guest && !!userState.session?.uid;
  useEffect(() => {
    if (signedIn) void syncPush();
  }, [signedIn]);

  // Back from Stripe (deposit / ID check / payout setup): open the wallet and refresh.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("wallet");
    if (!q) return;
    setTab("profile");
    setProfileSeg("wallet");
    void userStore.refresh({ refreshPayouts: q === "payouts" });
    window.history.replaceState(null, "", window.location.pathname);
  }, []);

  const go = (t: Tab) => {
    sound.playTap();
    setTab(t);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const cupBadge = false;
  const resultsBadge = userState.serverMatches.some(
    (m) =>
      m.status === "settled" &&
      m.kind !== "practice" &&
      Date.now() - m.at < 3_600_000,
  );
  const spinStatus = useSpinStatus();
  const passBadge = SEASON_TIERS.some(
    (t) =>
      userState.seasonXp >= t.xpRequired &&
      !userState.claimedFreeTiers.includes(t.tier),
  );
  const questBadge =
    !userState.login.claimedToday ||
    userState.quests.some((q) => q.completed && !q.claimed) ||
    userState.weekly.challenges.some((q) => q.completed && !q.claimed) ||
    userState.achievements.some((q) => q.completed && !q.claimed);

  const NAV: {
    id: Tab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: boolean;
  }[] = [
    { id: "results", label: "Results", icon: Trophy, badge: resultsBadge },
    { id: "leagues", label: "Leagues", icon: Crown, badge: cupBadge },
    { id: "play", label: "Play", icon: Gamepad2 },
    {
      id: "rewards",
      label: "Rewards",
      icon: Gift,
      badge: passBadge || spinStatus.ready || (questBadge && !userState.guest),
    },
    { id: "profile", label: "Profile", icon: CircleUser },
  ];

  return (
    <div className="min-h-[100dvh] bg-[var(--ra-ink)] text-slate-100 flex flex-col pb-[calc(84px+env(safe-area-inset-bottom))]">
      {/* Ambient glow behind the header, like light spilling from the game art */}
      <div className="pointer-events-none fixed inset-x-0 top-0 h-56 z-0 bg-[radial-gradient(60%_80%_at_15%_0%,rgba(233,185,73,0.16),transparent_70%),radial-gradient(60%_80%_at_85%_0%,rgba(56,232,255,0.10),transparent_70%)]" />

      {/* Header: crown progress + coin balance */}
      <header className="sticky top-0 z-40 h-16 px-4 pt-[env(safe-area-inset-top)] flex items-center justify-between bg-[var(--ra-ink)]/75 backdrop-blur-xl border-b border-white/[0.06]">
        <button
          onClick={() => go("leagues")}
          className="flex items-center gap-2 min-w-0"
          aria-label={`RivalRank ${rank.placed ? rank.tierName : "placement"}, rating ${rank.rating}`}
          data-testid="hdr-rank"
        >
          <RankBadge tier={rank.tier} size={36} />
          <span className="relative w-14 sm:w-40 h-3 rounded-full bg-black/50 ring-1 ring-white/10 overflow-hidden">
            <span
              className="absolute inset-y-0 left-0 rounded-full"
              style={{
                width: `${Math.max(6, Math.round((rank.placed ? rank.progress : (5 - rank.placementLeft) / 5) * 100))}%`,
                background: tier.color,
              }}
            />
          </span>
          <span
            className="text-base font-black text-white tabular-nums"
            suppressHydrationWarning
          >
            {rank.rating}
          </span>
        </button>
        <div className="flex items-center gap-2">
          {userState.cash.mode !== "off" && (
            <button
              onClick={() => {
                go("profile");
                setProfileSeg("wallet");
              }}
              className="flex items-center gap-1 h-11 px-3 rounded-full bg-emerald-500/15 ring-1 ring-emerald-400/30"
              aria-label="Cash balance"
              data-testid="hdr-cash"
            >
              <span className="text-emerald-300 font-black">$</span>
              <span className="text-base font-black text-white tabular-nums">
                {usd(userState.cashCents).slice(1)}
              </span>
            </button>
          )}
          <button
            onClick={() => {
              go("profile");
              setProfileSeg("wallet");
            }}
            className="flex items-center gap-1.5 h-11 pl-1.5 pr-3 rounded-full bg-black/50 ring-1 ring-[var(--ra-gold)]/35 hover:ring-[var(--ra-gold)]/70 transition-shadow"
            aria-label={`Rival Coins: ${userState.stats.coins.toLocaleString()}. Open wallet`}
            data-testid="hdr-coins"
          >
            <RivalCoin size={30} detail="full" />
            <span
              className="text-lg font-black text-white tabular-nums"
              suppressHydrationWarning
            >
              {userState.stats.coins.toLocaleString()}
            </span>
            <span className="text-[10px] font-black ra-gold-text">RC</span>
          </button>
          {!userState.guest && <AddCoinsButton className="-ml-1" />}
          <NotificationBell />
        </div>
      </header>
      <GuestStrip />
      <WinnersTicker />
      <BoostStrip />
      <GuestNudge />
      <GuestCarried />
      <InviteWelcome />
      <Onboarding />
      <CoinShop />

      <main className="relative flex-1 w-full max-w-5xl mx-auto pt-2">
        {tab === "play" && (
          <>
            <div className="px-4 max-w-3xl mx-auto">
              <InstallBanner />
              <LuckySpinCard />
              <LiveHub onOpen={setRoomCode} />
            </div>
            <GameLibraryView />
          </>
        )}
        {roomCode && !userState.guest && (
          <LiveRoom
            key={roomCode}
            code={roomCode}
            onClose={() => setRoomCode(null)}
            onSwitch={setRoomCode}
          />
        )}

        {tab === "results" && <ResultsView onPlay={() => go("play")} />}

        {tab === "leagues" && (
          <div className="px-4 max-w-3xl mx-auto">
            {/* Rankings get the full screen (leaderboard first, like Triumph); the RivalRank card shows on the other tabs. */}
            {leagueSeg !== "rankings" && (
              <div
                className="relative overflow-hidden rounded-3xl p-4 mb-4 ring-1 ring-white/10"
                style={{
                  background: `radial-gradient(120% 120% at 0% 0%, ${tier.color}33, #101014 60%)`,
                }}
                data-testid="rank-card"
              >
                <div className="flex items-center gap-3">
                  <RankBadge tier={rank.tier} size={64} />
                  <div className="flex-1 min-w-0">
                    <div className="text-[10px] font-black tracking-[0.22em] text-white/45">
                      RIVALRANK
                      {rank.season
                        ? ` · ${seasonLabel(rank.season).toUpperCase()}`
                        : ""}
                    </div>
                    <div
                      className="text-2xl leading-none mt-0.5"
                      style={{ ...DISPLAY, color: tier.color }}
                      data-testid="rank-name"
                    >
                      {rank.placed
                        ? rank.tierName.toUpperCase()
                        : `PLACEMENT ${5 - rank.placementLeft}/5`}
                    </div>
                    <div className="mt-2 h-2.5 rounded-full bg-black/40 overflow-hidden">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.round((rank.placed ? rank.progress : (5 - rank.placementLeft) / 5) * 100)}%`,
                          background: tier.color,
                        }}
                      />
                    </div>
                    <div
                      className="mt-1 text-[11px] font-bold text-white/55 tabular-nums"
                      suppressHydrationWarning
                    >
                      {rank.placed
                        ? `${rank.rating} rating${rank.next ? ` · ${rank.nextAt! - rank.rating} to ${rank.next}` : " · top rank"}`
                        : `${rank.placementLeft} rated 1v1${rank.placementLeft === 1 ? "" : "s"} to your first rank`}
                      {` · ${crowns} crowns`}
                    </div>
                  </div>
                </div>
                <div className="mt-3 flex gap-0.5">
                  {RANK_TIERS.map((t, i) => (
                    <div key={t.id} className="flex-1 text-center min-w-0">
                      <div
                        className={`h-1.5 rounded-full ${i <= tierIndex ? "" : "opacity-25"}`}
                        style={{ background: t.color }}
                      />
                      <div
                        className={`mt-1 text-[8px] font-black truncate ${i === tierIndex ? "text-white" : "text-white/35"}`}
                      >
                        {t.name.toUpperCase()}
                      </div>
                    </div>
                  ))}
                </div>
                <p className="mt-3 text-[11px] text-white/50">
                  Your rank moves with rated 1v1 results (Elo): beat stronger
                  players to climb faster. Crowns count your podium finishes
                  across 1v1s, arenas and cups.
                </p>
              </div>
            )}
            <Segments
              value={leagueSeg}
              onChange={setLeagueSeg}
              items={[
                { id: "cups", label: "Cups" },
                { id: "knockout", label: "Knockout" },
                { id: "crews", label: "Crews" },
                { id: "rankings", label: "Ranks" },
              ]}
            />
          </div>
        )}
        {tab === "leagues" && leagueSeg === "cups" && <TournamentView />}
        {tab === "leagues" && leagueSeg === "knockout" && <KnockoutView />}
        {tab === "leagues" && leagueSeg === "crews" && <CrewsView />}
        {tab === "leagues" && leagueSeg === "rankings" && <LeaderboardView />}

        {tab === "rewards" && (
          <div className="px-4 max-w-3xl mx-auto">
            <LuckySpinCard />
            <Segments
              value={rewardSeg}
              onChange={setRewardSeg}
              items={[
                { id: "shop", label: "Shop" },
                { id: "challenges", label: "Challenges" },
                { id: "season", label: "Season" },
              ]}
            />
          </div>
        )}
        {tab === "rewards" && rewardSeg === "shop" && <StoreView />}
        {tab === "rewards" && rewardSeg === "challenges" && <ChallengesView />}
        {tab === "rewards" && rewardSeg === "season" && <SeasonView />}

        {tab === "profile" && (
          <div className="px-4 max-w-3xl mx-auto">
            <Segments
              value={profileSeg}
              onChange={setProfileSeg}
              items={[
                { id: "profile", label: "Profile" },
                ...(userState.guest
                  ? []
                  : [{ id: "friends" as const, label: "Friends" }]),
                { id: "wallet", label: "Wallet" },
                { id: "wardrobe", label: "Style" },
                ...(userState.isAdmin
                  ? [{ id: "admin" as const, label: "Admin" }]
                  : []),
              ]}
            />
          </div>
        )}
        {tab === "profile" && profileSeg === "profile" && <ProfileView />}
        {tab === "profile" && profileSeg === "wallet" && <WalletView />}
        {tab === "profile" && profileSeg === "wardrobe" && <DressingRoom />}
        {tab === "profile" && profileSeg === "friends" && <FriendsView />}
        {tab === "profile" && profileSeg === "admin" && userState.isAdmin && (
          <AdminView />
        )}
      </main>

      {/* Bottom tab bar */}
      <nav className="fixed bottom-0 inset-x-0 z-40 bg-[var(--ra-ink)]/95 backdrop-blur-xl border-t border-white/[0.06] pb-[env(safe-area-inset-bottom)]">
        <div className="max-w-xl mx-auto grid grid-cols-5">
          {NAV.map((item) => {
            const Icon = item.icon;
            const on = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => go(item.id)}
                className={`relative flex flex-col items-center gap-1 pt-2.5 pb-2 transition-colors ${on ? "text-[var(--ra-gold-hi)]" : "text-white/45 hover:text-white/75"}`}
                aria-current={on ? "page" : undefined}
              >
                {on && (
                  <span
                    className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-[3px] rounded-b-full bg-[var(--ra-gold)]"
                    aria-hidden
                  />
                )}
                <span className="relative">
                  <Icon
                    className={`w-7 h-7 ${on ? "stroke-[2.4]" : "stroke-[1.9]"}`}
                  />
                  {item.badge && (
                    <span
                      className="absolute -top-1.5 -right-2.5 w-4 h-4 rounded-full bg-rose-500 ring-2 ring-[var(--ra-ink)] text-[9px] font-black flex items-center justify-center text-white"
                      aria-label="new"
                    >
                      !
                    </span>
                  )}
                </span>
                <span
                  className={`text-[12px] ${on ? "font-black" : "font-semibold"}`}
                >
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
