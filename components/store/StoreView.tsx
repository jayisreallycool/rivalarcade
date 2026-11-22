'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { CoinShopBanner, openCoinShop } from './CoinShop';
import { userStore, useUserStore, errorText } from '@/lib/user-store';
import { COLLECTIONS, RARITY, RARITY_ORDER, SHOP_ITEMS, collectionOf } from '@/lib/cosmetics-catalog';
import type { CosmeticCategory, CosmeticItem, Rarity } from '@/lib/avatar-types';
import ItemImage, { RarityTag } from '@/components/items/ItemImage';
import Avatar3DView from '@/components/avatar/Avatar3DView';
import BannerBackdrop from '@/components/avatar/BannerBackdrop';
import { equippedIn, withItem } from '@/lib/avatar-slots';
import { hashSeed, mulberry32 } from '@/lib/rng';
import { isoWeek } from '@/lib/progression';
import { formatRc } from '@/lib/economy';
import { sound } from '@/lib/sound';
import { Check, Sparkles, X, ArrowUpDown, TrendingUp, CalendarDays, Gem, Clock, Lock, Plus } from 'lucide-react';
import { Rc, RivalCoin } from '@/components/brand/RivalCoin';

const CATEGORY_LABEL: Record<CosmeticCategory, string> = {
  hair: 'Hairstyle',
  shirt: 'Top',
  pants: 'Bottoms',
  shoes: 'Shoes',
  headwear: 'Headwear',
  eyewear: 'Eyewear',
  back: 'Back gear',
  trail: 'Trail',
  pose: 'Emote',
  banner: 'Banner',
};

type Sort = 'rarity' | 'price-asc' | 'price-desc' | 'name';
const SORTS: { id: Sort; label: string }[] = [
  { id: 'rarity', label: 'Rarest first' },
  { id: 'price-asc', label: 'Price: low to high' },
  { id: 'price-desc', label: 'Price: high to low' },
  { id: 'name', label: 'Name' },
];
const DAY_MS = 86_400_000;
const utcDay = (t: number) => new Date(t).toISOString().slice(0, 10);

/** Everything sold in the shop (not default unlocks, not outside a sale window). */
function shopItems(now: number) {
  return SHOP_ITEMS().filter((c) => !c.disabled && !c.isUnlockedDefault && !c.exclusive && c.cost > 0 && !(c.availableFrom && now < Date.parse(c.availableFrom)) && !(c.availableUntil && now >= Date.parse(c.availableUntil)));
}

/** Today's six picks, the same for everyone: a spread of rarities, reshuffled at 00:00 UTC. */
function dailyPicks(items: CosmeticItem[], day: string) {
  const rng = mulberry32(hashSeed(`shop:${day}`));
  const pick = (pool: CosmeticItem[], n: number, taken: Set<string>) => {
    const p = pool.filter((i) => !taken.has(i.id));
    const out: CosmeticItem[] = [];
    while (out.length < n && p.length) out.push(p.splice(Math.floor(rng() * p.length), 1)[0]);
    out.forEach((i) => taken.add(i.id));
    return out;
  };
  const taken = new Set<string>();
  const by = (rs: Rarity[]) => items.filter((i) => rs.includes(i.rarity));
  return [...pick(by(['legendary']), 1, taken), ...pick(by(['epic']), 1, taken), ...pick(by(['rare']), 2, taken), ...pick(by(['common', 'uncommon']), 2, taken)];
}

export default function StoreView() {
  const userState = useUserStore();
  const [now] = useState(() => Date.now());
  // Rebuilt when an admin publishes or edits items (catalogVersion bumps on every catalog sync).
  const cv = userState.catalogVersion;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- cv: the catalog list changed in place
  const items = useMemo(() => shopItems(now), [now, cv]);
  const owned = (id: string) => userState.inventory.includes(id);
  const balance = userState.stats.coins;

  const [toast, setToast] = useState<string | null>(null);
  const flash = (m: string) => {
    setToast(m);
    setTimeout(() => setToast(null), 2600);
  };

  // Sections
  const mythics = items.filter((i) => i.rarity === 'mythic').sort((a, b) => b.cost - a.cost);
  const [vault, setVault] = useState(0);
  const hero = mythics[vault % Math.max(1, mythics.length)];
  const picks = useMemo(() => dailyPicks(items, utcDay(now)), [items, now]);
  const weekCollection = useMemo(() => {
    const wk = isoWeek(now);
    const c = COLLECTIONS[hashSeed(wk) % COLLECTIONS.length];
    return { ...c, items: items.filter((i) => collectionOf(i) === c.name).sort((a, b) => RARITY[b.rarity].rank - RARITY[a.rarity].rank) };
  }, [items, now]);
  const newArrivals = items.filter((i) => i.added && now - Date.parse(i.added) < 30 * DAY_MS);
  const limited = items.filter((i) => i.availableUntil);
  const [best, setBest] = useState<CosmeticItem[]>([]);
  useEffect(() => {
    let live = true;
    void userStore.bestSellers().then((rows) => {
      if (!live) return;
      setBest(rows.filter((r) => r.sold > 0).map((r) => items.find((i) => i.id === r.itemId)).filter((i): i is CosmeticItem => !!i));
    });
    return () => {
      live = false;
    };
  }, [items]);

  // Browse all
  const [rarity, setRarity] = useState<'all' | Rarity>('all');
  const [sort, setSort] = useState<Sort>('rarity');
  const [hideOwned, setHideOwned] = useState(false);
  const browse = items
    .filter((i) => rarity === 'all' || i.rarity === rarity)
    .filter((i) => !hideOwned || !owned(i.id))
    .sort((a, b) =>
      sort === 'price-asc' ? a.cost - b.cost : sort === 'price-desc' ? b.cost - a.cost : sort === 'name' ? a.name.localeCompare(b.name) : RARITY[b.rarity].rank - RARITY[a.rarity].rank || b.cost - a.cost,
    );

  // Detail + purchase confirmation
  const [detail, setDetailRaw] = useState<CosmeticItem | null>(null);
  const [view, setView] = useState<'item' | 'avatar'>('item');
  const [confirming, setConfirming] = useState(false);
  const [buying, setBuying] = useState(false);
  const open = (item: CosmeticItem | null) => {
    if (item) sound.playTap();
    setDetailRaw(item);
    setView('item');
    setConfirming(false);
  };
  const buy = async () => {
    if (!detail) return;
    if (!confirming) return setConfirming(true);
    setBuying(true);
    try {
      const ok = await userStore.unlockCosmetic(detail.id);
      if (!ok) throw new Error('purchase_failed');
      userStore.equipCosmetic(detail.category, detail.id);
      sound.playPowerup();
      flash(`${detail.name} unlocked and equipped`);
      setConfirming(false);
    } catch (e) {
      sound.playLose();
      flash(errorText(e));
    } finally {
      setBuying(false);
    }
  };

  const tryOn = detail ? withItem(userState.avatar, detail) : userState.avatar;

  return (
    <div className="w-full max-w-5xl mx-auto px-4 pb-8 space-y-7" data-testid="item-shop">
      {toast && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-[80] ra-gold-btn font-black px-4 py-2 rounded-full flex items-center gap-2 text-sm" role="status">
          <Sparkles className="w-4 h-4" /> {toast}
        </div>
      )}

      <CoinShopBanner />

      {/* Balance strip */}
      <div className="ra-panel rounded-2xl p-4 flex items-center gap-4">
        <RivalCoin size={52} detail="full" className="ra-coin-spin" />
        <div className="flex-1 min-w-0">
          <div className="text-[11px] font-black tracking-[0.2em] text-white/45">YOUR BALANCE</div>
          <div className="text-3xl font-black text-white tabular-nums leading-tight" data-testid="shop-balance">
            {balance.toLocaleString()} <span className="text-base ra-gold-text">RC</span>
          </div>
          <div className="text-[11px] text-white/45">
            {userState.wallet.remainingToday > 0 ? `${userState.wallet.remainingToday.toLocaleString()} RC left to earn today` : 'Daily earning limit reached — resets 00:00 UTC'}
          </div>
        </div>
      </div>

      {/* Mythic vault */}
      {hero && (
        <section className="relative overflow-hidden rounded-3xl p-4 sm:p-6 ra-frame ra-frame-animated" style={{ ['--r-c' as string]: RARITY.mythic.color, ['--r-a' as string]: RARITY.mythic.accent, ['--r-glow' as string]: RARITY.mythic.glow, background: 'radial-gradient(120% 90% at 20% 0%, #4a0f3a, #120617 60%, #07070a)' } as React.CSSProperties} data-testid="mythic-vault">
          <div className="flex items-center gap-2 text-[11px] font-black tracking-[0.25em] text-pink-300">
            <Gem className="w-4 h-4" /> THE MYTHIC VAULT
          </div>
          <div className="mt-3 grid sm:grid-cols-[minmax(0,260px)_1fr] gap-5 items-center">
            <button onClick={() => open(hero)} className="w-full max-w-[260px] mx-auto" aria-label={`Preview ${hero.name}`}>
              <ItemImage item={hero} size="lg" className="w-full" />
            </button>
            <div className="min-w-0">
              <RarityTag rarity="mythic" />
              <h2 className="mt-2 text-3xl sm:text-4xl leading-none text-white" style={{ fontFamily: "'Lilita One', system-ui" }}>
                {hero.name}
              </h2>
              <p className="mt-2 text-sm text-white/70">{hero.description}</p>
              <p className="mt-1 text-[11px] text-white/40 uppercase tracking-wider">
                {CATEGORY_LABEL[hero.category]} · {collectionOf(hero) ?? 'Mythic'}
              </p>
              <div className="mt-4 flex items-center gap-3">
                <Rc amount={hero.cost} size={22} className="text-2xl font-black text-white" />
                {owned(hero.id) && <span className="text-xs font-black text-emerald-300 flex items-center gap-1"><Check className="w-4 h-4" /> Owned</span>}
              </div>
              {!owned(hero.id) && (
                <div className="mt-3">
                  <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                    <div className="h-full rounded-full bg-gradient-to-r from-pink-400 via-fuchsia-400 to-amber-300" style={{ width: `${Math.min(100, (balance / hero.cost) * 100)}%` }} />
                  </div>
                  <div className="mt-1 text-[11px] text-white/50">{balance >= hero.cost ? 'You can afford this.' : `${Math.floor((balance / hero.cost) * 100)}% there · ${(hero.cost - balance).toLocaleString()} RC to go`}</div>
                </div>
              )}
              <div className="mt-4 flex gap-2 overflow-x-auto no-scrollbar">
                {mythics.map((m, i) => (
                  <button key={m.id} onClick={() => setVault(i)} className={`shrink-0 w-12 rounded-lg transition-opacity ${i === vault % mythics.length ? '' : 'opacity-50'}`} aria-label={m.name} data-testid={`vault-${m.id}`}>
                    <ItemImage item={m} size="sm" badge={false} />
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Today's picks */}
      <Shelf title="Today’s picks" icon={<CalendarDays className="w-4 h-4" />} note="New picks every day at 00:00 UTC. Every item stays in the full catalog." testid="daily-picks">
        {picks.map((i) => (
          <Card key={i.id} item={i} owned={owned(i.id)} balance={balance} onOpen={open} />
        ))}
      </Shelf>

      {/* Collection of the week */}
      {weekCollection.items.length > 0 && (
        <Shelf title={`${weekCollection.name} collection`} icon={<Sparkles className="w-4 h-4" />} note={`${weekCollection.tagline} Featured this week.`} testid="weekly-collection">
          {weekCollection.items.map((i) => (
            <Card key={i.id} item={i} owned={owned(i.id)} balance={balance} onOpen={open} />
          ))}
        </Shelf>
      )}

      {best.length > 0 && (
        <Shelf title="Best sellers" icon={<TrendingUp className="w-4 h-4" />} note="Most bought by players." testid="best-sellers">
          {best.map((i) => (
            <Card key={i.id} item={i} owned={owned(i.id)} balance={balance} onOpen={open} />
          ))}
        </Shelf>
      )}

      {newArrivals.length > 0 && (
        <Shelf title="New arrivals" icon={<Sparkles className="w-4 h-4" />} note="Added in the last 30 days." testid="new-arrivals">
          {newArrivals.map((i) => (
            <Card key={i.id} item={i} owned={owned(i.id)} balance={balance} onOpen={open} />
          ))}
        </Shelf>
      )}

      {limited.length > 0 && (
        <Shelf title="Limited time" icon={<Clock className="w-4 h-4" />} note="Sale windows are enforced by the server." testid="limited">
          {limited.map((i) => (
            <Card key={i.id} item={i} owned={owned(i.id)} balance={balance} onOpen={open} ends={i.availableUntil} />
          ))}
        </Shelf>
      )}

      {/* Browse everything */}
      <section data-testid="browse">
        <div className="flex items-end justify-between gap-3 mb-3">
          <div>
            <h2 className="text-lg font-black text-white">All cosmetics</h2>
            <p className="text-xs text-white/45">
              {items.length} items · {items.filter((i) => owned(i.id)).length} owned
            </p>
          </div>
          <label className="flex items-center gap-1.5 text-xs font-bold text-white/70">
            <ArrowUpDown className="w-3.5 h-3.5" />
            <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="bg-white/5 border border-white/10 rounded-lg h-8 px-2 text-white" data-testid="shop-sort" aria-label="Sort">
              {SORTS.map((s) => (
                <option key={s.id} value={s.id} className="bg-[#16161c]">
                  {s.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-3">
          {(['all', ...[...RARITY_ORDER].reverse()] as const).map((r) => (
            <button
              key={r}
              onClick={() => {
                sound.playTap();
                setRarity(r);
              }}
              data-testid={`rarity-${r}`}
              aria-pressed={rarity === r}
              className={`h-8 px-3 rounded-full text-xs font-black whitespace-nowrap border transition-colors ${rarity === r ? 'text-black border-transparent' : 'text-white/70 bg-white/[0.04] border-white/10'}`}
              style={rarity === r ? { background: r === 'all' ? 'var(--ra-gold)' : RARITY[r].color } : undefined}
            >
              {r === 'all' ? 'All' : RARITY[r].label}
            </button>
          ))}
          <button onClick={() => setHideOwned((v) => !v)} aria-pressed={hideOwned} className={`h-8 px-3 rounded-full text-xs font-black whitespace-nowrap border ${hideOwned ? 'bg-white text-black border-transparent' : 'text-white/70 bg-white/[0.04] border-white/10'}`} data-testid="hide-owned">
            Hide owned
          </button>
        </div>
        {rarity !== 'all' && (
          <p className="mb-3 text-[11px] text-white/45">
            <span style={{ color: RARITY[rarity].color }} className="font-black">
              {RARITY[rarity].label}
            </span>{' '}
            · {RARITY[rarity].availability} · {formatRc(RARITY[rarity].price[0])}–{formatRc(RARITY[rarity].price[1])}
          </p>
        )}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {browse.map((i) => (
            <Card key={i.id} item={i} owned={owned(i.id)} balance={balance} onOpen={open} grid />
          ))}
        </div>
        {browse.length === 0 && <p className="text-sm text-white/50 py-6 text-center">Nothing here — you own them all.</p>}
      </section>

      <p className="text-[11px] text-white/35 text-center">Rival Coins are a cosmetic currency earned by playing. They can’t be bought, sold, transferred or exchanged for cash. Cosmetics never affect gameplay.</p>

      {/* Item detail + purchase confirmation */}
      {detail && (
        <div className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center" onClick={() => open(null)} data-testid="item-detail">
          <div className="w-full sm:max-w-sm max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-[#121217] border border-white/10 p-5 pb-[max(env(safe-area-inset-bottom),20px)]" onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-end -mt-1 -mr-1">
              <button onClick={() => open(null)} className="w-9 h-9 rounded-full bg-white/10 flex items-center justify-center text-white/80" aria-label="Close">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="relative w-full max-w-[280px] mx-auto">
              {view === 'item' ? (
                <ItemImage item={detail} size="lg" className="w-full" />
              ) : (
                <div className="relative aspect-[4/5] rounded-xl overflow-hidden" style={{ boxShadow: `0 0 0 2px ${RARITY[detail.rarity].color}` }} data-testid="try-on">
                  <BannerBackdrop bannerId={tryOn.bannerId} />
                  <Avatar3DView avatar={tryOn} className="absolute inset-0" testId="try-on-3d" />
                </div>
              )}
              <div className="absolute -bottom-3 left-1/2 -translate-x-1/2 flex rounded-full bg-black/80 border border-white/10 p-0.5 text-[11px] font-black">
                {(['item', 'avatar'] as const).map((v) => (
                  <button key={v} onClick={() => setView(v)} data-testid={`view-${v}`} className={`px-3 h-7 rounded-full ${view === v ? 'bg-white text-black' : 'text-white/70'}`}>
                    {v === 'item' ? 'Item' : 'Preview on you'}
                  </button>
                ))}
              </div>
            </div>
            <div className="mt-6 flex items-center gap-2 flex-wrap">
              <RarityTag rarity={detail.rarity} />
              <span className="text-[11px] uppercase tracking-wide text-white/45">{CATEGORY_LABEL[detail.category]}</span>
              {collectionOf(detail) && <span className="text-[11px] uppercase tracking-wide text-white/30">· {collectionOf(detail)}</span>}
            </div>
            <h3 className="mt-1.5 text-2xl font-black text-white">{detail.name}</h3>
            <p className="mt-1 text-sm text-white/60">{detail.description}</p>
            {detail.unlockRequirement && !owned(detail.id) && <p className="mt-1 text-xs text-amber-300/80">{detail.unlockRequirement}</p>}
            {detail.availableUntil && <p className="mt-1 text-xs text-rose-300 font-bold">Sale ends {new Date(detail.availableUntil).toLocaleDateString()}</p>}

            {owned(detail.id) ? (
              <div className="mt-5">
                {equippedIn(userState.avatar, detail.category) === detail.id ? (
                  <span className="w-full h-12 rounded-full bg-emerald-500/15 text-emerald-300 font-black flex items-center justify-center gap-2" data-testid="item-equipped">
                    <Check className="w-4 h-4" /> Owned · equipped
                  </span>
                ) : (
                  <button
                    onClick={() => {
                      userStore.equipCosmetic(detail.category, detail.id);
                      sound.playPowerup();
                      flash(`Equipped ${detail.name}`);
                    }}
                    className="w-full h-12 rounded-full bg-white text-black font-black flex items-center justify-center gap-2"
                    data-testid="equip-item"
                  >
                    <Check className="w-4 h-4" /> Owned · equip now
                  </button>
                )}
              </div>
            ) : (
              <div className="mt-5">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-white/50 font-bold">Price</span>
                  <Rc amount={detail.cost} size={18} className="font-black text-white text-lg" />
                </div>
                {confirming && (
                  <div className="mt-2 rounded-xl bg-white/[0.04] border border-white/10 p-3 text-sm space-y-1" data-testid="confirm-purchase">
                    <div className="flex justify-between text-white/60">
                      <span>Balance now</span>
                      <span className="tabular-nums">{formatRc(balance)}</span>
                    </div>
                    <div className="flex justify-between text-white font-black">
                      <span>Balance after</span>
                      <span className="tabular-nums">{formatRc(balance - detail.cost)}</span>
                    </div>
                  </div>
                )}
                {balance < detail.cost ? (
                  <button onClick={() => openCoinShop(detail.cost - balance)} className="mt-3 w-full h-12 rounded-full bg-gradient-to-b from-amber-300 to-amber-500 text-black font-black flex items-center justify-center gap-2 shadow-[0_0_18px_rgba(251,191,36,0.4)]" data-testid="insufficient">
                    <Plus className="w-4 h-4" strokeWidth={3} /> Get {formatRc(detail.cost - balance)} more
                  </button>
                ) : (
                  <div className="mt-3 flex gap-2">
                    {confirming && (
                      <button onClick={() => setConfirming(false)} className="h-12 px-5 rounded-full bg-white/10 text-white font-bold">
                        Cancel
                      </button>
                    )}
                    <button onClick={buy} disabled={buying} className="flex-1 h-12 rounded-full ra-gold-btn font-black flex items-center justify-center gap-2" data-testid="buy-item">
                      <RivalCoin size={18} /> {confirming ? (buying ? 'Buying…' : `Confirm · ${formatRc(detail.cost)}`) : `Buy for ${formatRc(detail.cost)}`}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function Shelf({ title, icon, note, children, testid }: { title: string; icon: React.ReactNode; note: string; children: React.ReactNode; testid: string }) {
  return (
    <section data-testid={testid}>
      <div className="flex items-center gap-2 text-white">
        <span className="text-[var(--ra-gold)]">{icon}</span>
        <h2 className="text-lg font-black">{title}</h2>
      </div>
      <p className="text-xs text-white/45 mb-3">{note}</p>
      <div className="-mx-4 px-4 flex gap-3 overflow-x-auto no-scrollbar snap-x pb-1">{children}</div>
    </section>
  );
}

function Card({ item, owned, balance, onOpen, grid = false, ends }: { item: CosmeticItem; owned: boolean; balance: number; onOpen: (i: CosmeticItem) => void; grid?: boolean; ends?: string }) {
  const r = RARITY[item.rarity];
  const short = !owned && balance < item.cost;
  return (
    <button
      onClick={() => onOpen(item)}
      className={`${grid ? '' : 'snap-start shrink-0 w-[9.5rem]'} text-left rounded-2xl p-2 border transition-transform active:scale-[0.97] hover:-translate-y-0.5 hover:border-white/20`}
      style={{ background: `linear-gradient(180deg, ${r.from}66, #121217 55%)`, borderColor: `${r.color}33` }}
      data-testid={`shop-item-${item.id}`}
    >
      <ItemImage item={item} badge={false} />
      <div className="mt-2 flex items-center justify-between gap-1">
        <RarityTag rarity={item.rarity} className="!px-1 !py-0 !text-[9px]" />
        <span className="text-[9px] uppercase tracking-wide text-white/40 truncate">{CATEGORY_LABEL[item.category]}</span>
      </div>
      <span className="mt-1 block text-[13px] font-bold text-white truncate">{item.name}</span>
      <span className="mt-0.5 flex items-center justify-between text-xs font-black">
        {owned ? (
          <span className="text-emerald-400 flex items-center gap-1">
            <Check className="w-3.5 h-3.5" /> Owned
          </span>
        ) : (
          <span className={`flex items-center gap-1 tabular-nums ${short ? 'text-white/45' : 'text-amber-300'}`} title={short ? `You need ${(item.cost - balance).toLocaleString()} more RC` : undefined}>
            <RivalCoin size={14} /> {item.cost.toLocaleString()}
          </span>
        )}
        {short && <Lock className="w-3 h-3 text-white/35" aria-label="Not enough Rival Coins" />}
      </span>
      {ends && <span className="mt-0.5 block text-[10px] font-bold text-rose-300">Ends {new Date(ends).toLocaleDateString()}</span>}
    </button>
  );
}
