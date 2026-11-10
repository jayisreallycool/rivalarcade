'use client';

import React, { useState } from 'react';
import { userStore, useUserStore, SEASON_TIERS, errorText } from '@/lib/user-store';
import { findItem } from '@/lib/cosmetics-catalog';
import ItemImage from '@/components/items/ItemImage';
import { sound } from '@/lib/sound';
import { Crown, Sparkles, Check, Lock, ShieldCheck } from 'lucide-react';

const rewardItem = (r: { type: string; value: string | number }) => (r.type === 'cosmetic' ? findItem(String(r.value)) : undefined);

/** Season pass: free and VIP reward tracks unlocked with season XP. */
export default function SeasonView() {
  const userState = useUserStore();
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [confirmVip, setConfirmVip] = useState(false);
  const triggerToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 2500);
  };
  const handleClaimTier = async (tier: number, isVip: boolean) => {
    try {
      await userStore.claimSeasonReward(tier, isVip);
      sound.playPowerup();
      triggerToast('Reward claimed!');
    } catch (e) {
      triggerToast(errorText(e));
    }
  };
  const handleActivateVip = async () => {
    if (!confirmVip) return setConfirmVip(true);
    setConfirmVip(false);
    try {
      await userStore.activateVip();
      sound.playWin();
      triggerToast('VIP Season Pass activated!');
    } catch (e) {
      triggerToast(errorText(e));
    }
  };

  return (
    <div className="w-full max-w-5xl mx-auto p-4 space-y-6" data-testid="season">
      {toastMessage && (
        <div className="fixed top-6 right-6 z-50 ra-gold-btn font-extrabold px-4 py-2 rounded-lg flex items-center gap-2">
          <Sparkles className="w-4 h-4" /> {toastMessage}
        </div>
      )}
      {/* Season Pass Banner */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-amber-950/60 via-[#17140f] to-[#101014] border border-amber-500/30 p-6 shadow-xl">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div>
            <div className="flex items-center gap-2 mb-2 text-xs font-black uppercase tracking-widest text-amber-400">
              <Crown className="w-4 h-4" /> SEASON 1: CYBER ARENA
            </div>
            <h1 className="text-2xl md:text-3xl font-black text-white italic">
              RIVAL PASS PROGRESSION
            </h1>
            <p className="text-xs md:text-sm text-slate-300 max-w-xl mt-1">
              Earn Season XP in every practice run and tournament. Unlock exclusive cosmetic armor, custom wings, and neon trails.
            </p>
            <div className="flex items-center gap-2 mt-4">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <span className="text-xs text-slate-400">
                100% Skill-based. Zero pay-to-win. Cosmetics have no impact on hitboxes or speed.
              </span>
            </div>
          </div>

          <div className="flex flex-col items-end">
            <div className="text-right mb-2">
              <span className="text-xs text-slate-400">Current Tier: </span>
              <span className="text-base font-black text-amber-400">Tier {userState.seasonTier}</span>
              <div className="text-xs text-cyan-400 font-mono mt-0.5">
                {userState.seasonXp} Season XP
              </div>
            </div>

            {!userState.isVip ? (
              <button
                onClick={handleActivateVip}
                disabled={userState.stats.coins < userState.vipCost}
                data-testid="vip-activate"
                className="disabled:opacity-40 px-6 py-2.5 bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 text-black font-extrabold text-xs rounded-xl shadow-lg shadow-amber-500/20 transition-transform active:scale-95 flex items-center gap-2"
              >
                <Crown className="w-4 h-4 fill-black" /> {confirmVip ? 'TAP AGAIN TO CONFIRM' : 'UNLOCK VIP PASS'} · {userState.vipCost.toLocaleString()} RC
              </button>
            ) : (
              <span className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-amber-500/20 text-amber-300 border border-amber-500/40 text-xs font-black">
                <Crown className="w-4 h-4" /> VIP PASS ACTIVE
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Season Pass Track (Free vs VIP Tracks) */}
      <div className="bg-[#16161c] border border-white/[0.08] rounded-2xl p-5 shadow-xl">
        <h2 className="text-sm font-bold uppercase tracking-wider text-slate-400 mb-4">
          SEASON ROAD TIERS
        </h2>

        <div className="space-y-4">
          {SEASON_TIERS.map((tier) => {
            const isUnlocked = userState.seasonXp >= tier.xpRequired;
            const freeClaimed = userState.claimedFreeTiers.includes(tier.tier);
            const vipClaimed = userState.claimedVipTiers.includes(tier.tier);

            return (
              <div
                key={tier.tier}
                className={`p-4 rounded-xl border flex flex-col md:flex-row md:items-center justify-between gap-4 transition-all ${
                  isUnlocked
                    ? 'border-white/[0.12] bg-[#18181e]'
                    : 'border-white/[0.06] bg-[#0d0d11] opacity-75'
                }`}
              >
                {/* Tier Number & XP */}
                <div className="flex items-center gap-4">
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center font-black text-sm ${
                      isUnlocked
                        ? 'bg-amber-400 text-black shadow-md shadow-amber-400/20'
                        : 'bg-slate-800 text-slate-500'
                    }`}
                  >
                    T{tier.tier}
                  </div>
                  <div>
                    <span className="font-bold text-sm text-white block">Tier {tier.tier}</span>
                    <span className="text-xs text-slate-400 font-mono">
                      {tier.xpRequired} XP required {isUnlocked ? '✓ Reached' : ''}
                    </span>
                  </div>
                </div>

                {/* Free & VIP Reward Boxes */}
                <div className="flex flex-col sm:flex-row items-center gap-3">
                  {/* Free Reward */}
                  <div className="flex items-center gap-3 p-2.5 rounded-lg bg-[#0f0f13] border border-white/[0.06] min-w-[200px] justify-between">
                    <div className="flex items-center gap-2.5">
                      {rewardItem(tier.freeReward) && <ItemImage item={rewardItem(tier.freeReward)!} size="sm" className="w-11 shrink-0" />}
                      <div>
                      <span className="text-[10px] text-slate-500 uppercase font-bold block">Free Reward</span>
                      <span className="text-xs font-bold text-slate-200">{tier.freeReward.name}</span>
                      </div>
                    </div>
                    {freeClaimed ? (
                      <span className="text-[11px] font-bold text-slate-500 flex items-center gap-1">
                        <Check className="w-3.5 h-3.5" /> Claimed
                      </span>
                    ) : isUnlocked ? (
                      <button
                        onClick={() => handleClaimTier(tier.tier, false)}
                        className="px-2.5 py-1 bg-cyan-500 hover:bg-cyan-400 text-black font-extrabold text-[11px] rounded"
                      >
                        Claim
                      </button>
                    ) : (
                      <Lock className="w-3.5 h-3.5 text-slate-600" />
                    )}
                  </div>

                  {/* VIP Reward */}
                  <div className="flex items-center gap-3 p-2.5 rounded-lg bg-[#1a1612] border border-amber-500/25 min-w-[220px] justify-between">
                    <div className="flex items-center gap-2.5">
                      {rewardItem(tier.vipReward) && <ItemImage item={rewardItem(tier.vipReward)!} size="sm" className="w-11 shrink-0" />}
                      <div>
                      <span className="text-[10px] text-amber-400 uppercase font-bold flex items-center gap-1">
                        <Crown className="w-3 h-3" /> VIP Reward
                      </span>
                      <span className="text-xs font-bold text-amber-200">{tier.vipReward.name}</span>
                      </div>
                    </div>
                    {vipClaimed ? (
                      <span className="text-[11px] font-bold text-slate-500 flex items-center gap-1">
                        <Check className="w-3.5 h-3.5" /> Claimed
                      </span>
                    ) : isUnlocked && userState.isVip ? (
                      <button
                        onClick={() => handleClaimTier(tier.tier, true)}
                        className="px-2.5 py-1 bg-amber-400 hover:bg-amber-300 text-black font-extrabold text-[11px] rounded"
                      >
                        Claim
                      </button>
                    ) : (
                      <Lock className="w-3.5 h-3.5 text-amber-600/60" />
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

    </div>
  );
}
