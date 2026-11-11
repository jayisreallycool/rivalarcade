import { CosmeticItem, SkinTone, HairColor, AvatarConfig, ItemFinish, Rarity } from './avatar-types';
import { PRICE_BANDS, formatRc } from './economy';

export const SKIN_TONES: SkinTone[] = [
  { id: 'fair', name: 'Fair Ivory', color: '#ffd1b3', shadow: '#e6b092' },
  { id: 'golden', name: 'Warm Golden', color: '#f2bd8b', shadow: '#d69d6b' },
  { id: 'olive', name: 'Sun Olive', color: '#d99f6f', shadow: '#b87f52' },
  { id: 'bronze', name: 'Deep Bronze', color: '#b3764d', shadow: '#8f5732' },
  { id: 'espresso', name: 'Rich Mocha', color: '#663d24', shadow: '#4d2a15' },
  { id: 'cyber_synth', name: 'Synth Chrome', color: '#88a0b0', shadow: '#5d7382' },
];

export const HAIR_COLORS: HairColor[] = [
  { id: 'jet_black', name: 'Obsidian Black', color: '#1a1a24', highlight: '#3a3a4d' },
  { id: 'chestnut', name: 'Chestnut Brown', color: '#4a2e1b', highlight: '#6e482f' },
  { id: 'platinum', name: 'Platinum Silver', color: '#e2e8f0', highlight: '#ffffff' },
  { id: 'cyber_cyan', name: 'Neon Cyan', color: '#00f0ff', highlight: '#b3faff' },
  { id: 'crimson_surge', name: 'Arcade Crimson', color: '#ff0055', highlight: '#ff6699' },
  { id: 'solar_gold', name: 'Solar Gold', color: '#ffb800', highlight: '#ffea80' },
  { id: 'matrix_green', name: 'Matrix Emerald', color: '#10b981', highlight: '#6ee7b7' },
  { id: 'royal_purple', name: 'Hyper Violet', color: '#9333ea', highlight: '#c084fc' },
  { id: 'riot_magenta', name: 'Riot Magenta', color: '#ff2bd6', highlight: '#ff8ae8' },
  { id: 'nova_sky', name: 'Nova Sky', color: '#38bdf8', highlight: '#bae6fd' },
];

export const COSMETICS_CATALOG: CosmeticItem[] = [
  // --- HAIRSTYLES ---
  {
    id: 'hair_short_fade',
    name: 'Precision Fade',
    category: 'hair',
    rarity: 'common',
    cost: 0,
    isUnlockedDefault: true,
    description: 'Crisp tapered athletic cut with defined edge lining.',
    color: '#1a1a24',
  },
  {
    id: 'hair_spiky_punk',
    name: 'Volt Spikes',
    category: 'hair',
    rarity: 'common',
    cost: 0,
    isUnlockedDefault: true,
    description: 'Dynamic textured spikes built for high-speed action.',
    color: '#00f0ff',
  },
  {
    id: 'hair_waves',
    name: 'Flowing Waves',
    category: 'hair',
    rarity: 'common',
    cost: 0,
    isUnlockedDefault: true,
    description: 'Sleek shoulder-length athletic waves with natural parting.',
    color: '#4a2e1b',
  },
  {
    id: 'hair_high_pony',
    name: 'Striker Ponytail',
    category: 'hair',
    rarity: 'common',
    cost: 0,
    isUnlockedDefault: true,
    description: 'Tight high-tension tactical ponytail with swept bangs.',
    color: '#9333ea',
  },
  {
    id: 'hair_afro_puff',
    name: 'Solar Puffs',
    category: 'hair',
    rarity: 'uncommon',
    cost: 2800,
    isUnlockedDefault: false,
    description: 'Dual sculpted afro puffs with edge-etched micro-fades.',
    color: '#ffb800',
  },
  {
    id: 'hair_cyber_undercut',
    name: 'Cyber Undercut',
    category: 'hair',
    rarity: 'epic',
    cost: 16000,
    isUnlockedDefault: false,
    description: 'Asymmetric sweeping crest with shaved neon circuitry.',
    color: '#ff0055',
  },
  {
    id: 'hair_dreadlocks',
    name: 'Rival Dreadlocs',
    category: 'hair',
    rarity: 'rare',
    cost: 5500,
    isUnlockedDefault: false,
    description: 'Tied dreadlocks tipped with aerodynamic alloy bands.',
    color: '#10b981',
  },

  {
    id: 'hair_neon_mohawk',
    name: 'Riot Neon Mohawk',
    category: 'hair',
    rarity: 'epic',
    cost: 18000,
    isUnlockedDefault: false,
    description: 'Razor-tall center crest with buzzed sides — loud on purpose.',
    color: '#ff2bd6',
  },
  {
    id: 'hair_space_buns',
    name: 'Twin Nova Buns',
    category: 'hair',
    rarity: 'rare',
    cost: 5000,
    isUnlockedDefault: false,
    description: 'Two tight orbit buns with a swept fringe.',
    color: '#38bdf8',
  },

  // --- SHIRTS / TOPS ---
  {
    id: 'shirt_starter_jersey',
    name: 'Rival-01 Athleisure',
    category: 'shirt',
    rarity: 'common',
    cost: 0,
    isUnlockedDefault: true,
    description: 'Official rookie tournament performance compression tee.',
    color: '#1e293b',
    accentColor: '#00f0ff',
  },
  {
    id: 'shirt_street_hoodie',
    name: 'Sub-Zero Hoodie',
    category: 'shirt',
    rarity: 'common',
    cost: 0,
    isUnlockedDefault: true,
    description: 'Breathable tech-fleece sleeveless hoodie with angled zip.',
    color: '#0f172a',
    accentColor: '#ff0055',
  },
  {
    id: 'shirt_cyber_jumpsuit',
    name: 'Vector Carbon Top',
    category: 'shirt',
    rarity: 'rare',
    cost: 6500,
    isUnlockedDefault: false,
    description: 'Woven carbon fiber mesh with illuminated conduits.',
    color: '#18181b',
    accentColor: '#10b981',
    pattern: 'carbon',
    palette: ['#18181b', '#10b981'],
  },
  {
    id: 'shirt_retro_tracksuit',
    name: 'Arcade 1989 Windbreaker',
    category: 'shirt',
    rarity: 'rare',
    cost: 8000,
    isUnlockedDefault: false,
    description: 'Color-blocked retro vaporwave zip jacket.',
    color: '#701a75',
    accentColor: '#38bdf8',
    pattern: 'colorblock',
    palette: ['#701a75', '#38bdf8', '#f472b6'],
  },
  {
    id: 'shirt_champion_jacket',
    name: 'Apex Gold Bomber',
    category: 'shirt',
    rarity: 'legendary',
    cost: 44000,
    isUnlockedDefault: false,
    description: 'Embossed golden crest bomber reserved for titleholders.',
    finish: 'gloss', // satin bomber
    color: '#ca8a04',
    accentColor: '#ffffff',
  },
  {
    id: 'shirt_neon_mech',
    name: 'Exo-Weave Vest',
    category: 'shirt',
    rarity: 'mythic',
    cost: 82500,
    isUnlockedDefault: false,
    description: 'Living holographic nanomesh with pulsating core light.',
    color: '#4c1d95',
    accentColor: '#00f0ff',
    pattern: 'hex',
    finish: 'neon',
    palette: ['#4c1d95', '#00f0ff'],
  },

  {
    id: 'shirt_checker_retro',
    name: 'Checkpoint Racer Tee',
    category: 'shirt',
    rarity: 'common',
    cost: 1000,
    isUnlockedDefault: false,
    description: 'Black-and-white flag check tee straight off the pit lane.',
    color: '#f8fafc',
    accentColor: '#ef4444',
    pattern: 'checker',
    palette: ['#f8fafc', '#111827'],
  },
  {
    id: 'shirt_circuit_tee',
    name: 'Motherboard Circuit Tee',
    category: 'shirt',
    rarity: 'rare',
    cost: 5500,
    isUnlockedDefault: false,
    description: 'Printed copper traces that light up green under arena lights.',
    color: '#052e1a',
    accentColor: '#22c55e',
    pattern: 'circuit',
    palette: ['#052e1a', '#22c55e'],
  },
  {
    id: 'shirt_camo_shell',
    name: 'Night-Ops Camo Shell',
    category: 'shirt',
    rarity: 'rare',
    cost: 7000,
    isUnlockedDefault: false,
    description: 'Digital midnight camo shell with reflective seam taping.',
    color: '#1f2a37',
    accentColor: '#a3e635',
    pattern: 'camo',
    palette: ['#1f2a37', '#334155', '#0b1220', '#475569'],
  },
  {
    id: 'shirt_inferno_jersey',
    name: 'Inferno Jersey #99',
    category: 'shirt',
    rarity: 'epic',
    cost: 19500,
    isUnlockedDefault: false,
    description: 'Hot-rod flame print rising from the hem. Number 99, always.',
    color: '#111111',
    accentColor: '#f97316',
    pattern: 'flames',
    finish: 'neon',
    palette: ['#111111', '#f97316', '#facc15', '#dc2626'],
  },
  {
    id: 'shirt_deep_space',
    name: 'Deep Space Hoodie',
    category: 'shirt',
    rarity: 'epic',
    cost: 20500,
    isUnlockedDefault: false,
    description: 'Midnight fleece scattered with hand-placed star clusters.',
    color: '#0b1035',
    accentColor: '#a78bfa',
    pattern: 'stars',
    palette: ['#0b1035', '#ffffff', '#a78bfa'],
  },
  {
    id: 'shirt_diamond_royale',
    name: 'Diamond Royale Jacket',
    category: 'shirt',
    rarity: 'legendary',
    cost: 58000,
    isUnlockedDefault: false,
    description: 'Chrome-silver varsity jacket with pinstripe diamond trim.',
    color: '#cbd5e1',
    accentColor: '#60a5fa',
    pattern: 'stripes',
    finish: 'chrome',
    palette: ['#cbd5e1', '#60a5fa'],
  },
  {
    id: 'shirt_aurora_holo',
    name: 'Aurora Holo Coat',
    category: 'shirt',
    rarity: 'mythic',
    cost: 90000,
    isUnlockedDefault: false,
    description: 'Iridescent foil coat that shifts from teal to violet as you move.',
    color: '#5eead4',
    accentColor: '#f0abfc',
    pattern: 'gradient',
    finish: 'holo',
    palette: ['#5eead4', '#818cf8', '#f0abfc'],
  },

  // --- PANTS / BOTTOMS ---
  {
    id: 'pants_cargo_joggers',
    name: 'Flex Cargo Joggers',
    category: 'pants',
    rarity: 'common',
    cost: 0,
    isUnlockedDefault: true,
    description: 'Tapered nylon joggers with reinforced knee stitching.',
    color: '#1e293b',
    accentColor: '#64748b',
  },
  {
    id: 'pants_athletic_shorts',
    name: 'Court Rush Shorts',
    category: 'pants',
    rarity: 'common',
    cost: 0,
    isUnlockedDefault: true,
    description: 'Lightweight double-layered court shorts with side split.',
    color: '#0f172a',
    accentColor: '#00f0ff',
  },
  {
    id: 'pants_cyber_greaves',
    name: 'Sub-Orbital Tech Pants',
    category: 'pants',
    rarity: 'rare',
    cost: 6000,
    isUnlockedDefault: false,
    description: 'Fitted tech pants with reactive impact plating.',
    color: '#18181b',
    accentColor: '#ff0055',
  },
  {
    id: 'pants_gold_trim',
    name: 'Champion Track Slacks',
    category: 'pants',
    rarity: 'epic',
    cost: 17500,
    isUnlockedDefault: false,
    description: 'Silken midnight black with gilded side track stripes.',
    color: '#09090b',
    accentColor: '#ffb800',
  },

  {
    id: 'pants_raw_denim',
    name: 'Indigo Raw Denim',
    category: 'pants',
    rarity: 'common',
    cost: 750,
    isUnlockedDefault: false,
    description: 'Stiff selvedge denim with contrast orange stitching.',
    color: '#1e3a8a',
    accentColor: '#f59e0b',
    pattern: 'denim',
    palette: ['#1e3a8a', '#1e40af'],
  },
  {
    id: 'pants_urban_camo',
    name: 'Urban Camo Cargos',
    category: 'pants',
    rarity: 'rare',
    cost: 6000,
    isUnlockedDefault: false,
    description: 'Concrete-grey camo cargos with six deep utility pockets.',
    color: '#475569',
    accentColor: '#e2e8f0',
    pattern: 'camo',
    palette: ['#475569', '#64748b', '#1e293b', '#94a3b8'],
  },
  {
    id: 'pants_afterburner',
    name: 'Afterburner Track Pants',
    category: 'pants',
    rarity: 'epic',
    cost: 20500,
    isUnlockedDefault: false,
    description: 'Flames licking up from the ankles. Built for top speed.',
    color: '#0c0a09',
    accentColor: '#f97316',
    pattern: 'flames',
    finish: 'neon',
    palette: ['#0c0a09', '#f97316', '#facc15', '#dc2626'],
  },
  {
    id: 'pants_prism_leggings',
    name: 'Prism Flex Leggings',
    category: 'pants',
    rarity: 'legendary',
    cost: 52000,
    isUnlockedDefault: false,
    description: 'Holographic performance leggings that split light into color.',
    color: '#7dd3fc',
    accentColor: '#f0abfc',
    pattern: 'gradient',
    finish: 'holo',
    palette: ['#7dd3fc', '#c4b5fd', '#f0abfc'],
  },

  // --- SHOES ---
  {
    id: 'shoes_high_tops',
    name: 'Vortex High-Tops',
    category: 'shoes',
    rarity: 'common',
    cost: 0,
    isUnlockedDefault: true,
    description: 'Ankle-locked court shoes with responsive bounce soles.',
    color: '#ffffff',
    accentColor: '#00f0ff',
  },
  {
    id: 'shoes_neon_runners',
    name: 'Laser-Trac Lows',
    category: 'shoes',
    rarity: 'rare',
    cost: 5000,
    isUnlockedDefault: false,
    description: 'Zero-drop running sneakers with glowing translucent outsoles.',
    color: '#0f172a',
    accentColor: '#ff0055',
  },
  {
    id: 'shoes_cyber_boots',
    name: 'Grav-Boots 3000',
    category: 'shoes',
    rarity: 'epic',
    cost: 19000,
    isUnlockedDefault: false,
    description: 'Magnetic compression boots designed for vertical leaping.',
    color: '#1e1b4b',
    accentColor: '#38bdf8',
  },
  {
    id: 'shoes_gold_cleats',
    name: 'Aureus Court Cleats',
    category: 'shoes',
    rarity: 'legendary',
    cost: 46000,
    isUnlockedDefault: false,
    description: 'Solid gold alloy lace loops and sparkling tread plate.',
    color: '#ca8a04',
    accentColor: '#ffffff',
  },

  {
    id: 'shoes_retro_canvas',
    name: 'Retro Canvas Lows',
    category: 'shoes',
    rarity: 'common',
    cost: 500,
    isUnlockedDefault: false,
    description: 'Cherry-red canvas lows with a cream rubber toe cap.',
    color: '#dc2626',
    accentColor: '#fef3c7',
  },
  {
    id: 'shoes_glacier_kicks',
    name: 'Glacier Kicks',
    category: 'shoes',
    rarity: 'rare',
    cost: 6500,
    isUnlockedDefault: false,
    description: 'Frosted white uppers on an ice-blue translucent sole.',
    color: '#f1f5f9',
    accentColor: '#7dd3fc',
    finish: 'gloss',
  },
  {
    id: 'shoes_magma_step',
    name: 'Magma Step Runners',
    category: 'shoes',
    rarity: 'epic',
    cost: 20500,
    isUnlockedDefault: false,
    description: 'Obsidian knit with molten-orange cracks glowing through.',
    color: '#1c1917',
    accentColor: '#f97316',
    pattern: 'cracks',
    palette: ['#1c1917', '#f97316', '#facc15'],
    finish: 'neon',
  },
  {
    id: 'shoes_void_walkers',
    name: 'Void Walkers',
    category: 'shoes',
    rarity: 'mythic',
    cost: 85000,
    isUnlockedDefault: false,
    description: 'Shifting holographic sneakers that look different from every angle.',
    color: '#a78bfa',
    accentColor: '#22d3ee',
    finish: 'holo',
    palette: ['#a78bfa', '#22d3ee', '#f472b6'],
  },

  // --- HEADWEAR ---
  {
    id: 'none',
    name: 'No Headwear',
    category: 'headwear',
    rarity: 'common',
    cost: 0,
    isUnlockedDefault: true,
    description: 'Bare head.',
  },
  {
    id: 'headwear_snapback',
    name: 'Rival Pro Snapback',
    category: 'headwear',
    rarity: 'common',
    cost: 0,
    isUnlockedDefault: true,
    description: 'Classic backwards flat-brim cap with embroidered emblem.',
    color: '#0f172a',
    accentColor: '#00f0ff',
  },
  {
    id: 'headwear_beanie',
    name: 'Skater Slouch Beanie',
    category: 'headwear',
    rarity: 'uncommon',
    cost: 1500,
    isUnlockedDefault: false,
    description: 'Chunky ribbed knit thermal beanie.',
    color: '#334155',
    pattern: 'knit',
    palette: ['#334155', '#0f172a'],
  },
  {
    id: 'headwear_neon_band',
    name: 'Nitro Sweatband',
    category: 'headwear',
    rarity: 'uncommon',
    cost: 3000,
    isUnlockedDefault: false,
    description: 'Absorbent microfiber headband with glowing laser line.',
    color: '#ff0055',
  },
  {
    id: 'headwear_cyber_visor',
    name: 'Gridlock HUD Visor',
    category: 'headwear',
    rarity: 'epic',
    cost: 17500,
    isUnlockedDefault: false,
    description: 'Aerodynamic cap with built-in optical readout visor.',
    color: '#09090b',
    accentColor: '#00f0ff',
  },
  {
    id: 'headwear_crown',
    name: 'Apex Crown of Glory',
    category: 'headwear',
    rarity: 'mythic',
    cost: 75000,
    isUnlockedDefault: false,
    description: 'Floating crystalline tiara radiating tournament prestige.',
    color: '#ffb800',
    accentColor: '#ffffff',
  },

  {
    id: 'headwear_frost_beanie',
    name: 'Frostbite Knit Beanie',
    category: 'headwear',
    rarity: 'rare',
    cost: 5500,
    isUnlockedDefault: false,
    description: 'Ice-blue cable knit with a fluffy snow-white pom.',
    color: '#7dd3fc',
    accentColor: '#f8fafc',
    model: 'headwear_beanie',
    pattern: 'knit',
    palette: ['#7dd3fc', '#0369a1'],
  },
  {
    id: 'headwear_lava_snapback',
    name: 'Lava Flow Snapback',
    category: 'headwear',
    rarity: 'rare',
    cost: 6000,
    isUnlockedDefault: false,
    description: 'Charcoal crown with a molten orange flat brim.',
    color: '#1c1917',
    accentColor: '#f97316',
    model: 'headwear_snapback',
    pattern: 'flames',
    palette: ['#1c1917', '#f97316', '#facc15', '#dc2626'],
  },
  {
    id: 'headwear_bassline_cans',
    name: 'Bassline Studio Cans',
    category: 'headwear',
    rarity: 'epic',
    cost: 20500,
    isUnlockedDefault: false,
    description: 'Over-ear headphones with pulsing magenta driver rings.',
    color: '#18181b',
    accentColor: '#e879f9',
    finish: 'neon',
  },
  {
    id: 'headwear_obsidian_crown',
    name: 'Obsidian Warlord Crown',
    category: 'headwear',
    rarity: 'legendary',
    cost: 65000,
    isUnlockedDefault: false,
    description: 'Volcanic-glass crown set with blood-red gemstones.',
    color: '#1e1b2e',
    accentColor: '#ef4444',
    finish: 'chrome',
  },
  {
    id: 'headwear_seraph_halo',
    name: 'Seraph Halo',
    category: 'headwear',
    rarity: 'mythic',
    cost: 90000,
    isUnlockedDefault: false,
    description: 'A floating ring of pure light that hums above your head.',
    color: '#fde68a',
    accentColor: '#ffffff',
    finish: 'neon',
  },

  // --- EYEWEAR ---
  {
    id: 'none',
    name: 'No Eyewear',
    category: 'eyewear',
    rarity: 'common',
    cost: 0,
    isUnlockedDefault: true,
    description: 'Clear eyes.',
  },
  {
    id: 'eyewear_pixel_shades',
    name: '8-Bit Pixel Shades',
    category: 'eyewear',
    rarity: 'uncommon',
    cost: 1700,
    isUnlockedDefault: false,
    description: 'Step-cut jagged pixel sunglasses for true vintage flex.',
    color: '#18181b',
  },
  {
    id: 'eyewear_cyber_hud',
    name: 'Targeting Monocle',
    category: 'eyewear',
    rarity: 'rare',
    cost: 5500,
    isUnlockedDefault: false,
    description: 'Single-eye tactical scope displaying trajectory data.',
    color: '#00f0ff',
  },
  {
    id: 'eyewear_speed_shades',
    name: 'Velocity Aviators',
    category: 'eyewear',
    rarity: 'epic',
    cost: 15000,
    isUnlockedDefault: false,
    description: 'Mirror-tinted wrap sunglasses built for hypersonic air.',
    color: '#ffb800',
  },

  {
    id: 'eyewear_round_specs',
    name: 'Scholar Round Specs',
    category: 'eyewear',
    rarity: 'common',
    cost: 750,
    isUnlockedDefault: false,
    description: 'Thin gold wire frames for the strategist in the squad.',
    color: '#d4a017',
  },
  {
    id: 'eyewear_ruby_shades',
    name: 'Ruby Laser Shades',
    category: 'eyewear',
    rarity: 'rare',
    cost: 6000,
    isUnlockedDefault: false,
    description: 'Blocky red-lens shades with a mirrored laser glint.',
    color: '#dc2626',
  },
  {
    id: 'eyewear_prism_visor',
    name: 'Prism Wrap Visor',
    category: 'eyewear',
    rarity: 'legendary',
    cost: 56000,
    isUnlockedDefault: false,
    description: 'Wraparound holographic visor that throws rainbows on the court.',
    color: '#c4b5fd',
    finish: 'holo',
    palette: ['#67e8f9', '#c4b5fd', '#f9a8d4'],
  },

  // --- BACK GEAR ---
  {
    id: 'none',
    name: 'No Back Item',
    category: 'back',
    rarity: 'common',
    cost: 0,
    isUnlockedDefault: true,
    description: 'Clear back.',
  },
  {
    id: 'back_cyber_wings',
    name: 'Plasma Light Wings',
    category: 'back',
    rarity: 'mythic',
    cost: 85000,
    isUnlockedDefault: false,
    unlockRequirement: 'Season Pass Tier 30',
    description: 'Dual hard-light wings that unfold during leaps and dunks.',
    color: '#00f0ff',
    glowColor: '#00f0ff',
  },
  {
    id: 'back_katana',
    name: 'Shadow Katana Scabbard',
    category: 'back',
    rarity: 'epic',
    cost: 23500,
    isUnlockedDefault: false,
    description: 'Ceramic edge blade slung diagonally in tactical harness.',
    color: '#09090b',
    accentColor: '#ff0055',
  },
  {
    id: 'back_skateboard',
    name: 'Grip-Tape Hoverboard',
    category: 'back',
    rarity: 'rare',
    cost: 9000,
    isUnlockedDefault: false,
    description: 'Custom art deck strapped to quick-release magnetic clips.',
    color: '#8b5cf6',
  },

  {
    id: 'back_jade_blade',
    name: 'Jade Spirit Blade',
    category: 'back',
    rarity: 'epic',
    cost: 25000,
    isUnlockedDefault: false,
    description: 'Carved jade-hilted blade with an emerald energy edge.',
    color: '#064e3b',
    accentColor: '#34d399',
  },
  {
    id: 'back_midnight_cape',
    name: 'Midnight Champion Cape',
    category: 'back',
    rarity: 'epic',
    cost: 23500,
    isUnlockedDefault: false,
    description: 'Heavy velvet cape, violet inside, clasped with gold.',
    color: '#1e1b4b',
    accentColor: '#facc15',
  },
  {
    id: 'back_ember_wings',
    name: 'Ember Phoenix Wings',
    category: 'back',
    rarity: 'legendary',
    cost: 65000,
    isUnlockedDefault: false,
    description: 'Blazing feathered light wings that leave embers when you leap.',
    color: '#f97316',
    glowColor: '#facc15',
  },
  {
    id: 'back_rocket_pack',
    name: 'Rocket Jetpack MK-II',
    category: 'back',
    rarity: 'legendary',
    cost: 65000,
    isUnlockedDefault: false,
    description: 'Twin-thruster chrome jetpack with blue afterburner glow.',
    color: '#cbd5e1',
    accentColor: '#38bdf8',
    finish: 'chrome',
  },

  // --- TRAILS (Visible in gameplay runner/dunk/reflex) ---
  {
    id: 'none',
    name: 'No Trail',
    category: 'trail',
    rarity: 'common',
    cost: 0,
    isUnlockedDefault: true,
    description: 'Standard motion.',
  },
  {
    id: 'trail_cyan_spark',
    name: 'Cyan Ion Trail',
    category: 'trail',
    rarity: 'rare',
    cost: 5500,
    isUnlockedDefault: false,
    description: 'Streams bright cyan lightning sparks behind every movement.',
    color: '#00f0ff',
  },
  {
    id: 'trail_crimson_burn',
    name: 'Phoenix Crimson Flare',
    category: 'trail',
    rarity: 'epic',
    cost: 18000,
    isUnlockedDefault: false,
    description: 'Intense fire ember trails following your jump and slide.',
    color: '#ff0055',
  },
  {
    id: 'trail_golden_dust',
    name: 'Stardust Aureum',
    category: 'trail',
    rarity: 'legendary',
    cost: 52000,
    isUnlockedDefault: false,
    description: 'Glittering golden particle vortex trailing in 60fps.',
    color: '#ffb800',
  },

  {
    id: 'trail_bubblepop',
    name: 'Bubblepop Trail',
    category: 'trail',
    rarity: 'rare',
    cost: 6000,
    isUnlockedDefault: false,
    description: 'Glossy pink bubbles that pop in your wake.',
    color: '#f472b6',
    palette: ['#f472b6', '#fbcfe8'],
  },
  {
    id: 'trail_matrix_rain',
    name: 'Matrix Rain',
    category: 'trail',
    rarity: 'epic',
    cost: 19500,
    isUnlockedDefault: false,
    description: 'Falling green code glyphs streaming off every move.',
    color: '#22c55e',
    palette: ['#22c55e', '#86efac'],
  },
  {
    id: 'trail_rainbow_rush',
    name: 'Rainbow Rush',
    category: 'trail',
    rarity: 'legendary',
    cost: 56000,
    isUnlockedDefault: false,
    description: 'A full-spectrum ribbon of light behind every sprint.',
    color: '#f43f5e',
    palette: ['#f43f5e', '#f59e0b', '#facc15', '#22c55e', '#3b82f6', '#a855f7'],
  },
  {
    id: 'trail_void_rift',
    name: 'Void Rift',
    category: 'trail',
    rarity: 'mythic',
    cost: 85000,
    isUnlockedDefault: false,
    description: 'Tears open a crackling violet rift in reality as you move.',
    color: '#7c3aed',
    palette: ['#7c3aed', '#c026d3', '#0f0524'],
  },

  // --- VICTORY EMOTES & POSES ---
  {
    id: 'pose_ready',
    name: 'Combat Ready',
    category: 'pose',
    rarity: 'common',
    cost: 0,
    isUnlockedDefault: true,
    description: 'Focused ready stance, eyes locked on the opponent.',
  },
  {
    id: 'pose_victory_flex',
    name: 'Champion Flex',
    category: 'pose',
    rarity: 'uncommon',
    cost: 2200,
    isUnlockedDefault: false,
    description: 'Muscular championship power pose with fist held high.',
  },
  {
    id: 'pose_peace_sign',
    name: 'Chill Peace',
    category: 'pose',
    rarity: 'uncommon',
    cost: 2200,
    isUnlockedDefault: false,
    description: 'Carefree victory wink and peace sign.',
  },

  // --- BANNERS / NAMEPLATES ---
  {
    id: 'banner_rookie',
    name: 'Arcade Grid',
    category: 'banner',
    rarity: 'common',
    cost: 0,
    isUnlockedDefault: true,
    description: 'Dark cyber-grid backdrop.',
    color: '#1e293b',
  },
  {
    id: 'banner_neon_city',
    name: 'Neo-Tokyo Sunset',
    category: 'banner',
    rarity: 'uncommon',
    cost: 2600,
    isUnlockedDefault: false,
    description: 'Vibrant skyline silhouette bathed in magenta and cyan.',
    color: '#701a75',
  },
  {
    id: 'banner_grandmaster',
    name: 'Grandmaster Gold',
    category: 'banner',
    rarity: 'legendary',
    cost: 40000,
    isUnlockedDefault: false,
    description: 'Golden honeycomb shield banner with animated glow.',
    color: '#ca8a04',
  },
];

// Unlock hints that mention a price always show the item's current price in Rival Coins.
for (const item of COSMETICS_CATALOG) {
  if (item.unlockRequirement && /[\d,]+ (Coins|RC)/.test(item.unlockRequirement)) {
    item.unlockRequirement = item.unlockRequirement.replace(/[\d,]+ (Coins|RC)/, formatRc(item.cost));
  }
}

/**
 * Rarity identity — one place for every screen. Each tier has its own colour, border, background,
 * glow and effect, and the store price band it sells in (see lib/economy.ts PRICE_BANDS).
 */
export interface RarityStyle {
  label: string;
  /** Main tier colour (text, pips). */
  color: string;
  /** Secondary colour for gradients and borders. */
  accent: string;
  glow: string;
  /** Card background gradient. */
  from: string;
  to: string;
  rank: number;
  finish: ItemFinish;
  price: readonly [number, number];
  /** Card border treatment: solid line, double line, gradient, animated foil. */
  border: 'solid' | 'double' | 'gradient' | 'animated';
  /** Card effect layered over the art. */
  effect: 'none' | 'sheen' | 'shimmer' | 'sparkle' | 'aurora';
  availability: string;
}

export const RARITY: Record<Rarity, RarityStyle> = {
  common: { label: 'Common', color: '#a1a1aa', accent: '#71717a', glow: 'rgba(161,161,170,0.25)', from: '#27272a', to: '#131316', rank: 0, finish: 'matte', price: PRICE_BANDS.common, border: 'solid', effect: 'none', availability: 'Very accessible' },
  uncommon: { label: 'Uncommon', color: '#4ade80', accent: '#16a34a', glow: 'rgba(74,222,128,0.3)', from: '#14321f', to: '#0e1511', rank: 1, finish: 'gloss', price: PRICE_BANDS.uncommon, border: 'solid', effect: 'sheen', availability: 'Accessible' },
  rare: { label: 'Rare', color: '#38bdf8', accent: '#0284c7', glow: 'rgba(56,189,248,0.4)', from: '#0b3a57', to: '#0a1320', rank: 2, finish: 'gloss', price: PRICE_BANDS.rare, border: 'double', effect: 'sheen', availability: 'Moderate' },
  epic: { label: 'Epic', color: '#c084fc', accent: '#9333ea', glow: 'rgba(192,132,252,0.45)', from: '#3b1670', to: '#120a22', rank: 3, finish: 'metal', price: PRICE_BANDS.epic, border: 'gradient', effect: 'shimmer', availability: 'Difficult' },
  legendary: { label: 'Legendary', color: '#fbbf24', accent: '#d97706', glow: 'rgba(251,191,36,0.5)', from: '#5c3008', to: '#1a1005', rank: 4, finish: 'chrome', price: PRICE_BANDS.legendary, border: 'gradient', effect: 'sparkle', availability: 'Very difficult' },
  mythic: { label: 'Mythic', color: '#f472b6', accent: '#a855f7', glow: 'rgba(244,114,182,0.55)', from: '#4a0f3a', to: '#100618', rank: 5, finish: 'holo', price: PRICE_BANDS.mythic, border: 'animated', effect: 'aurora', availability: 'Extremely difficult' },
};
export const RARITY_ORDER: Rarity[] = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic'];

/** Themed sets, featured one per week in the shop. */
export const COLLECTIONS: { id: string; name: string; tagline: string; match: RegExp }[] = [
  { id: 'neon-circuit', name: 'Neon Circuit', tagline: 'Wired for the grid.', match: /cyber|circuit|neon|matrix|hud|mech|visor/ },
  { id: 'inferno', name: 'Inferno', tagline: 'Bring the heat.', match: /lava|magma|inferno|crimson|ember|afterburner|rocket/ },
  { id: 'frostbite', name: 'Frostbite', tagline: 'Ice in the veins.', match: /frost|glacier|cyan|aurora|bubble/ },
  { id: 'royal-gold', name: 'Royal Gold', tagline: 'Built for champions.', match: /gold|crown|champion|grandmaster|diamond|seraph|halo|royale/ },
  { id: 'void', name: 'Void', tagline: 'From the far side.', match: /void|midnight|deep_space|obsidian|rift|katana|jade/ },
  { id: 'street', name: 'Street Classics', tagline: 'Everyday legends.', match: /snapback|denim|checker|camo|skateboard|retro|canvas|beanie|specs|tracksuit|pixel|band/ },
];
export const collectionOf = (item: CosmeticItem) => item.collection ?? COLLECTIONS.find((c) => c.match.test(item.id))?.name ?? null;

/** The base shape an item is drawn with (recolours point at their original). */
export const itemShape = (item?: CosmeticItem | null) => (item ? item.model ?? item.id : 'none');
/** Surface finish: explicit, else by rarity. */
export const itemFinish = (item?: CosmeticItem | null): ItemFinish => (item ? item.finish ?? RARITY[item.rarity].finish : 'matte');
/** Generated product image for an item (see scripts/render-items.cjs). */
const UPLOADED = new Map<string, number>();
export const itemImage = (id: string) => (UPLOADED.has(id) ? `/api/item-image/${id}?v=${UPLOADED.get(id)}` : `/items/${id}.webp`);

/**
 * Apply marketplace changes made in Admin (from the server's `catalog` call) to the built-in list:
 * edits to existing items, new items (variants of a built-in model), retired items, uploaded art.
 */
export function applyCatalogChanges(rows: Array<Partial<CosmeticItem> & { id: string; custom?: boolean; image?: number | null }>) {
  for (const r of rows) {
    if (!/^[a-z0-9_]{1,48}$/.test(r.id)) continue;
    let item = COSMETICS_CATALOG.find((c) => c.id === r.id);
    if (!item) {
      if (!r.custom || !r.category || !r.rarity || !r.name) continue;
      item = { id: r.id, name: r.name, category: r.category, rarity: r.rarity, cost: r.cost ?? 0, description: r.description ?? '', isUnlockedDefault: false } as CosmeticItem;
      COSMETICS_CATALOG.push(item);
    }
    const set = <K extends keyof CosmeticItem>(k: K, v: CosmeticItem[K] | null | undefined) => {
      if (v !== undefined && v !== null) item![k] = v;
    };
    set('name', r.name);
    set('description', r.description);
    set('cost', r.cost);
    set('rarity', r.rarity);
    set('model', r.model);
    set('color', r.color);
    set('collection', r.collection);
    set('availableFrom', r.availableFrom);
    set('availableUntil', r.availableUntil);
    set('added', r.added);
    item.disabled = r.disabled === true;
    if (r.image) UPLOADED.set(r.id, r.image);
  }
}
export const findItem = (id?: string | null) => (id && id !== 'none' ? COSMETICS_CATALOG.find((c) => c.id === id) : undefined);
/** Items that can be shown/sold as a product (excludes the "none" placeholders). */
/** The hair colour a hairstyle is shown (and first equipped) in. */
export function hairColorFor(item?: CosmeticItem | null): string {
  const hex = item?.color;
  if (!hex) return HAIR_COLORS[0].id;
  const rgb = (h: string) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16));
  const t = rgb(hex);
  let best = HAIR_COLORS[0];
  let d = Infinity;
  for (const h of HAIR_COLORS) {
    const c = rgb(h.color);
    const dd = (c[0] - t[0]) ** 2 + (c[1] - t[1]) ** 2 + (c[2] - t[2]) ** 2;
    if (dd < d) [d, best] = [dd, h];
  }
  return best.id;
}
export const SHOP_ITEMS = () => COSMETICS_CATALOG.filter((c) => c.id !== 'none');

// Helper to construct a starter avatar
export function getStarterAvatar(gender: 'male' | 'female' | 'neutral' = 'neutral'): AvatarConfig {
  if (gender === 'female') {
    return {
      gender: 'female',
      skinToneId: 'golden',
      hairStyleId: 'hair_high_pony',
      hairColorId: 'chestnut',
      eyeColor: '#00f0ff',
      expression: 'confident',
      shirtId: 'shirt_starter_jersey',
      pantsId: 'pants_athletic_shorts',
      shoesId: 'shoes_high_tops',
      headwearId: 'none',
      eyewearId: 'none',
      backId: 'none',
      trailId: 'none',
      pose: 'ready',
      bannerId: 'banner_rookie',
    };
  } else if (gender === 'male') {
    return {
      gender: 'male',
      skinToneId: 'olive',
      hairStyleId: 'hair_short_fade',
      hairColorId: 'jet_black',
      eyeColor: '#ffb800',
      expression: 'focused',
      shirtId: 'shirt_street_hoodie',
      pantsId: 'pants_cargo_joggers',
      shoesId: 'shoes_high_tops',
      headwearId: 'headwear_snapback',
      eyewearId: 'none',
      backId: 'none',
      trailId: 'none',
      pose: 'ready',
      bannerId: 'banner_rookie',
    };
  } else {
    return {
      gender: 'neutral',
      skinToneId: 'fair',
      hairStyleId: 'hair_spiky_punk',
      hairColorId: 'cyber_cyan',
      eyeColor: '#00f0ff',
      expression: 'fierce',
      shirtId: 'shirt_starter_jersey',
      pantsId: 'pants_cargo_joggers',
      shoesId: 'shoes_high_tops',
      headwearId: 'none',
      eyewearId: 'none',
      backId: 'none',
      trailId: 'none',
      pose: 'ready',
      bannerId: 'banner_rookie',
    };
  }
}
