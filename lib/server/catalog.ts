import type { CosmeticItem, CosmeticCategory, Rarity } from '../avatar-types';
import { COSMETICS_CATALOG } from '../cosmetics-catalog';
import type { Store } from './store';

/**
 * Marketplace content managed from Admin (Firestore `catalog/{itemId}`), layered over the items
 * built into the app (lib/cosmetics-catalog.ts):
 *   - override a built-in item: name, description, price, rarity, collection, sale window, disabled
 *   - add a new item: a variant that reuses a built-in item's 3D model (`model`) with its own name,
 *     price, rarity and uploaded artwork (catalogAssets/{id}, served by /api/item-image/{id})
 * The server always prices and validates purchases from this merged view.
 */
export interface CatalogDoc {
  id: string;
  name?: string;
  description?: string;
  cost?: number;
  rarity?: Rarity;
  category?: CosmeticCategory;
  model?: string;
  color?: string;
  collection?: string | null;
  availableFrom?: string | null;
  availableUntil?: string | null;
  added?: string | null;
  disabled?: boolean;
  custom?: boolean;
  image?: number | null;
  updatedAt: number;
  updatedBy: string;
}

export const BUILT_IN = new Map(COSMETICS_CATALOG.map((c) => [c.id, c]));
export const CATEGORIES: CosmeticCategory[] = ['hair', 'shirt', 'pants', 'shoes', 'headwear', 'eyewear', 'back', 'trail', 'pose', 'banner'];
export const RARITIES: Rarity[] = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic'];

let cache: { at: number; rows: Map<string, CatalogDoc> } | null = null;

/** All admin entries (cached for 30 s per server instance). */
export async function loadCatalog(store: Store, fresh = false) {
  if (!fresh && cache && Date.now() - cache.at < 30_000) return cache.rows;
  const rows = await store.query<CatalogDoc>('catalog', { limit: 2000 });
  cache = { at: Date.now(), rows: new Map(rows.map((r) => [r.data.id, r.data])) };
  return cache.rows;
}
export const invalidateCatalog = () => {
  cache = null;
};

/** Built-in item with its admin override applied, or an admin-created item. Null if unknown. */
export function mergeItem(id: string, ov?: CatalogDoc | null): (CosmeticItem & { disabled?: boolean }) | null {
  const base = BUILT_IN.get(id);
  if (!base && !ov?.custom) return null;
  const b = base ?? ({ id, isUnlockedDefault: false } as CosmeticItem);
  if (!ov) return b;
  const pick = <K extends keyof CatalogDoc>(k: K) => (ov[k] === undefined || ov[k] === null ? undefined : ov[k]);
  return {
    ...b,
    ...(pick('name') !== undefined && { name: ov.name! }),
    ...(pick('description') !== undefined && { description: ov.description! }),
    ...(pick('cost') !== undefined && { cost: ov.cost! }),
    ...(pick('rarity') !== undefined && { rarity: ov.rarity! }),
    ...(pick('category') !== undefined && { category: ov.category! }),
    ...(pick('model') !== undefined && { model: ov.model! }),
    ...(pick('color') !== undefined && { color: ov.color! }),
    collection: ov.collection ?? b.collection,
    availableFrom: ov.availableFrom ?? b.availableFrom,
    availableUntil: ov.availableUntil ?? b.availableUntil,
    added: ov.added ?? b.added,
    isUnlockedDefault: ov.custom ? false : b.isUnlockedDefault,
    disabled: ov.disabled === true,
  };
}

/** Validates an admin edit. Returns the clean document to store. */
export function cleanCatalogEdit(input: Record<string, unknown>, admin: string, now: number, existing: CatalogDoc | null): CatalogDoc {
  const bad = (f: string): never => {
    throw Object.assign(new Error(`bad_${f}`), { code: `bad_${f}`, status: 400 });
  };
  const id = String(input.id ?? '').trim();
  if (!/^[a-z0-9_]{3,48}$/.test(id)) bad('id');
  const base = BUILT_IN.get(id);
  const custom = !base;
  const str = (k: string, max: number) => {
    const v = input[k];
    if (v === undefined || v === null || v === '') return undefined;
    if (typeof v !== 'string' || v.length > max) bad(k);
    return (v as string).trim();
  };
  const date = (k: string) => {
    const v = str(k, 40);
    if (v === undefined) return null;
    if (Number.isNaN(Date.parse(v))) bad(k);
    return new Date(v).toISOString();
  };
  const doc: CatalogDoc = { id, updatedAt: now, updatedBy: admin, custom, image: existing?.image ?? null };
  const name = str('name', 40);
  const description = str('description', 240);
  if (name !== undefined) doc.name = name;
  if (description !== undefined) doc.description = description;
  if (input.cost !== undefined && input.cost !== '') {
    const c = Number(input.cost);
    if (!Number.isInteger(c) || c < 0 || c > 250_000) bad('cost');
    doc.cost = c;
  }
  if (input.rarity !== undefined && input.rarity !== '') {
    if (!RARITIES.includes(input.rarity as Rarity)) bad('rarity');
    doc.rarity = input.rarity as Rarity;
  }
  const collection = str('collection', 40);
  doc.collection = collection ?? null;
  doc.availableFrom = date('availableFrom');
  doc.availableUntil = date('availableUntil');
  if (doc.availableFrom && doc.availableUntil && doc.availableUntil <= doc.availableFrom) bad('availableUntil');
  doc.added = date('added');
  doc.disabled = input.disabled === true;
  if (custom) {
    const model = str('model', 48);
    const m = model ? BUILT_IN.get(model) : undefined;
    if (!m) bad('model');
    doc.model = m!.model ?? m!.id;
    doc.category = m!.category;
    const color = str('color', 9);
    if (color && !/^#[0-9a-fA-F]{6}$/.test(color)) bad('color');
    if (color) doc.color = color;
    if (!doc.name) bad('name');
    if (doc.cost === undefined) bad('cost');
    if (!doc.rarity) bad('rarity');
    doc.description = doc.description ?? '';
  }
  return doc;
}

/** Public, client-safe catalog changes (what the app merges over its built-in list). */
export const publicCatalog = (rows: Map<string, CatalogDoc>) =>
  [...rows.values()].map(({ updatedBy: _u, ...rest }) => {
    void _u;
    return rest;
  });
