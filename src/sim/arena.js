import { ARENA, PHYSICS } from './constants.js';

/**
 * Shared 1v1 Arena Geometry, Collision & Raycasting
 * Used identically by Human Player, Adaptive Bot, Bullet Raycasts, and Three.js Renderer.
 */

export const MAP_LIST = ['firing_range', 'skull_pit', 'monolith', 'bunker'];

export function pickNextMapId(prevMapId = null) {
  const pool = MAP_LIST.filter((id) => id !== prevMapId);
  return pool[Math.floor(Math.random() * pool.length)] || 'firing_range';
}

const MAP_DEFS = {
  firing_range: {
    id: 'firing_range',
    name: 'FIRING RANGE',
    halfW: ARENA.HALF_W,
    halfD: ARENA.HALF_D,
    wallH: ARENA.WALL_H,
    theme: {
      sky: 0x0f1624,
      fog: 0x0f1624,
      floorBase: '#1c2433', floorLine: '#2d3b52',
      wallBase: '#182130', wallLine: '#2a3952', wallAccent: '#ff5a36',
      pillar: ['#2a3548', '#425573', '#38bdf8'],
      cover: ['#2e3848', '#46546b', '#f59e0b'],
      crate: ['#364152', '#52627a', '#ff5a36'],
      bounce: ['#1f3247', '#38bdf8', '#38bdf8'],
      deck: ['#252f40', '#3d4f6b', '#fbbf24'],
      ramp: ['#2b3648', '#4b5f7d', '#fbbf24'],
    },
    boxes: [
      { id: 'center_pillar', minX: -1.1, maxX: 1.1, minY: 0, maxY: 3.5, minZ: -1.1, maxZ: 1.1, style: 'pillar' },
      { id: 'center_wing_l', minX: -3.2, maxX: -1.1, minY: 0, maxY: 1.25, minZ: -0.65, maxZ: 0.65, style: 'cover' },
      { id: 'center_wing_r', minX: 1.1, maxX: 3.2, minY: 0, maxY: 1.25, minZ: -0.65, maxZ: 0.65, style: 'cover' },
      { id: 'crate_nw', minX: -7.5, maxX: -5.3, minY: 0, maxY: 1.18, minZ: -6.2, maxZ: -4.4, style: 'crate' },
      { id: 'crate_ne', minX: 5.3, maxX: 7.5, minY: 0, maxY: 1.18, minZ: -6.2, maxZ: -4.4, style: 'crate' },
      { id: 'crate_sw', minX: -7.5, maxX: -5.3, minY: 0, maxY: 1.18, minZ: 4.4, maxZ: 6.2, style: 'crate' },
      { id: 'crate_se', minX: 5.3, maxX: 7.5, minY: 0, maxY: 1.18, minZ: 4.4, maxZ: 6.2, style: 'crate' },
      { id: 'bounce_w', minX: -12.6, maxX: -11.4, minY: 0, maxY: 3.8, minZ: -2.4, maxZ: 2.4, style: 'bounce' },
      { id: 'bounce_e', minX: 11.4, maxX: 12.6, minY: 0, maxY: 3.8, minZ: -2.4, maxZ: 2.4, style: 'bounce' },
      { id: 'spawn_cover_s', minX: -2.0, maxX: 2.0, minY: 0, maxY: 1.22, minZ: 7.4, maxZ: 8.5, style: 'cover' },
      { id: 'spawn_cover_n', minX: -2.0, maxX: 2.0, minY: 0, maxY: 1.22, minZ: -8.5, maxZ: -7.4, style: 'cover' },
      { id: 'deck_w', minX: -16.8, maxX: -13.2, minY: 0, maxY: 1.9, minZ: -9.5, maxZ: -5.5, style: 'deck' },
      { id: 'deck_e', minX: 13.2, maxX: 16.8, minY: 0, maxY: 1.9, minZ: 5.5, maxZ: 9.5, style: 'deck' },
      { id: 'deck_w2', minX: -16.8, maxX: -13.2, minY: 0, maxY: 1.9, minZ: 5.5, maxZ: 9.5, style: 'deck' },
      { id: 'deck_e2', minX: 13.2, maxX: 16.8, minY: 0, maxY: 1.9, minZ: -9.5, maxZ: -5.5, style: 'deck' },
    ],
    ramps: [
      { id: 'ramp_nw', minX: -16.6, maxX: -13.4, minZ: -5.5, maxZ: -0.5, height: 1.9, axis: 'z', highEnd: 'min' },
      { id: 'ramp_sw', minX: -16.6, maxX: -13.4, minZ: 0.5, maxZ: 5.5, height: 1.9, axis: 'z', highEnd: 'max' },
      { id: 'ramp_ne', minX: 13.4, maxX: 16.6, minZ: -5.5, maxZ: -0.5, height: 1.9, axis: 'z', highEnd: 'min' },
      { id: 'ramp_se', minX: 13.4, maxX: 16.6, minZ: 0.5, maxZ: 5.5, height: 1.9, axis: 'z', highEnd: 'max' },
    ],
    coverSpots: [
      { x: -6.4, z: -7.1 }, { x: 6.4, z: -7.1 },
      { x: -6.4, z: 7.1 }, { x: 6.4, z: 7.1 },
      { x: -2.2, z: -1.8 }, { x: 2.2, z: -1.8 },
      { x: -2.2, z: 1.8 }, { x: 2.2, z: 1.8 },
      { x: -9.8, z: 0.0 }, { x: 9.8, z: 0.0 },
      { x: 0.0, z: -9.6 }, { x: 0.0, z: 9.6 },
    ],
  },

  skull_pit: {
    id: 'skull_pit',
    name: 'SKULL PIT',
    halfW: 16,
    halfD: 14,
    wallH: 7.0,
    theme: {
      sky: 0x1d1410,
      fog: 0x1d1410,
      floorBase: '#33251d', floorLine: '#4a362a',
      wallBase: '#2a1e18', wallLine: '#453126', wallAccent: '#f97316',
      pillar: ['#4d3528', '#6b4a38', '#f97316'],
      cover: ['#4a382c', '#634c3c', '#fbbf24'],
      crate: ['#59392a', '#784d39', '#ef4444'],
      bounce: ['#3d2b24', '#f97316', '#f97316'],
      deck: ['#443125', '#614635', '#fb923c'],
      ramp: ['#4a3529', '#6b4d3b', '#facc15'],
    },
    boxes: [
      // Raised central canyon bridge platform
      { id: 'mid_bridge', minX: -3.2, maxX: 3.2, minY: 0, maxY: 1.8, minZ: -2.2, maxZ: 2.2, style: 'deck' },
      // Inner close-quarters canyon pillars
      { id: 'pit_nw', minX: -8.6, maxX: -6.6, minY: 0, maxY: 3.2, minZ: -6.4, maxZ: -4.4, style: 'bounce' },
      { id: 'pit_ne', minX: 6.6, maxX: 8.6, minY: 0, maxY: 3.2, minZ: -6.4, maxZ: -4.4, style: 'bounce' },
      { id: 'pit_sw', minX: -8.6, maxX: -6.6, minY: 0, maxY: 3.2, minZ: 4.4, maxZ: 6.4, style: 'bounce' },
      { id: 'pit_se', minX: 6.6, maxX: 8.6, minY: 0, maxY: 3.2, minZ: 4.4, maxZ: 6.4, style: 'bounce' },
      // Flank head-glitch cover bunkers
      { id: 'bunk_w', minX: -12.8, maxX: -10.8, minY: 0, maxY: 1.2, minZ: -1.8, maxZ: 1.8, style: 'crate' },
      { id: 'bunk_e', minX: 10.8, maxX: 12.8, minY: 0, maxY: 1.2, minZ: -1.8, maxZ: 1.8, style: 'crate' },
      // Spawn lane waist-high blocks
      { id: 'sp_n1', minX: -5.5, maxX: -2.8, minY: 0, maxY: 1.18, minZ: -9.2, maxZ: -8.1, style: 'cover' },
      { id: 'sp_n2', minX: 2.8, maxX: 5.5, minY: 0, maxY: 1.18, minZ: -9.2, maxZ: -8.1, style: 'cover' },
      { id: 'sp_s1', minX: -5.5, maxX: -2.8, minY: 0, maxY: 1.18, minZ: 8.1, maxZ: 9.2, style: 'cover' },
      { id: 'sp_s2', minX: 2.8, maxX: 5.5, minY: 0, maxY: 1.18, minZ: 8.1, maxZ: 9.2, style: 'cover' },
    ],
    ramps: [
      // Twin opposing ramps onto & off the central bridge (insane slide-jump launches!)
      { id: 'bridge_n', minX: -2.8, maxX: 2.8, minZ: -6.8, maxZ: -2.2, height: 1.8, axis: 'z', highEnd: 'max' },
      { id: 'bridge_s', minX: -2.8, maxX: 2.8, minZ: 2.2, maxZ: 6.8, height: 1.8, axis: 'z', highEnd: 'min' },
    ],
    coverSpots: [
      { x: 0, z: 0 }, { x: -7.6, z: -7.4 }, { x: 7.6, z: -7.4 },
      { x: -7.6, z: 7.4 }, { x: 7.6, z: 7.4 },
      { x: -11.8, z: -3.0 }, { x: -11.8, z: 3.0 },
      { x: 11.8, z: -3.0 }, { x: 11.8, z: 3.0 },
      { x: -4.2, z: -10.2 }, { x: 4.2, z: 10.2 },
    ],
  },

  monolith: {
    id: 'monolith',
    name: 'MONOLITH',
    halfW: 19,
    halfD: 15,
    wallH: 7.5,
    theme: {
      sky: 0x0c1926,
      fog: 0x0c1926,
      floorBase: '#1d2d3d', floorLine: '#314c66',
      wallBase: '#162433', wallLine: '#2a435c', wallAccent: '#22d3ee',
      pillar: ['#2d465e', '#4b7399', '#38bdf8'],
      cover: ['#2a3f54', '#45688a', '#22d3ee'],
      crate: ['#334b63', '#527699', '#a855f7'],
      bounce: ['#1e3b52', '#22d3ee', '#22d3ee'],
      deck: ['#243a4f', '#3d6182', '#38bdf8'],
      ramp: ['#284259', '#466f94', '#38bdf8'],
    },
    boxes: [
      // 6 staggered tall wall-bounce monoliths across the arena
      { id: 'mono_c1', minX: -5.4, maxX: -4.2, minY: 0, maxY: 4.2, minZ: -3.2, maxZ: 1.0, style: 'bounce' },
      { id: 'mono_c2', minX: 4.2, maxX: 5.4, minY: 0, maxY: 4.2, minZ: -1.0, maxZ: 3.2, style: 'bounce' },
      { id: 'mono_n', minX: -1.6, maxX: 1.6, minY: 0, maxY: 3.8, minZ: -6.8, maxZ: -5.6, style: 'bounce' },
      { id: 'mono_s', minX: -1.6, maxX: 1.6, minY: 0, maxY: 3.8, minZ: 5.6, maxZ: 6.8, style: 'bounce' },
      // Center low diamond head-glitch box
      { id: 'mid_box', minX: -1.3, maxX: 1.3, minY: 0, maxY: 1.15, minZ: -1.3, maxZ: 1.3, style: 'crate' },
      // Elevated East & West Olympic flank catwalk decks
      { id: 'cat_w', minX: -17.5, maxX: -13.8, minY: 0, maxY: 2.1, minZ: -3.5, maxZ: 3.5, style: 'deck' },
      { id: 'cat_e', minX: 13.8, maxX: 17.5, minY: 0, maxY: 2.1, minZ: -3.5, maxZ: 3.5, style: 'deck' },
      // Flank crouch cover
      { id: 'flk_nw', minX: -10.5, maxX: -8.2, minY: 0, maxY: 1.2, minZ: -8.0, maxZ: -6.6, style: 'cover' },
      { id: 'flk_ne', minX: 8.2, maxX: 10.5, minY: 0, maxY: 1.2, minZ: -8.0, maxZ: -6.6, style: 'cover' },
      { id: 'flk_sw', minX: -10.5, maxX: -8.2, minY: 0, maxY: 1.2, minZ: 6.6, maxZ: 8.0, style: 'cover' },
      { id: 'flk_se', minX: 8.2, maxX: 10.5, minY: 0, maxY: 1.2, minZ: 6.6, maxZ: 8.0, style: 'cover' },
    ],
    ramps: [
      // Long downhill launch ramps off both flank catwalks
      { id: 'cat_wn', minX: -17.3, maxX: -14.0, minZ: -9.0, maxZ: -3.5, height: 2.1, axis: 'z', highEnd: 'max' },
      { id: 'cat_ws', minX: -17.3, maxX: -14.0, minZ: 3.5, maxZ: 9.0, height: 2.1, axis: 'z', highEnd: 'min' },
      { id: 'cat_en', minX: 14.0, maxX: 17.3, minZ: -9.0, maxZ: -3.5, height: 2.1, axis: 'z', highEnd: 'max' },
      { id: 'cat_es', minX: 14.0, maxX: 17.3, minZ: 3.5, maxZ: 9.0, height: 2.1, axis: 'z', highEnd: 'min' },
    ],
    coverSpots: [
      { x: -6.5, z: -1.0 }, { x: 6.5, z: 1.0 },
      { x: 0, z: -8.0 }, { x: 0, z: 8.0 },
      { x: -9.4, z: -9.0 }, { x: 9.4, z: -9.0 },
      { x: -9.4, z: 9.0 }, { x: 9.4, z: 9.0 },
      { x: -15.6, z: 0 }, { x: 15.6, z: 0 },
    ],
  },

  bunker: {
    id: 'bunker',
    name: 'BUNKER',
    halfW: 18,
    halfD: 15,
    wallH: 7.0,
    theme: {
      sky: 0x101815,
      fog: 0x101815,
      floorBase: '#202b26', floorLine: '#32423a',
      wallBase: '#18211d', wallLine: '#2b3b34', wallAccent: '#f59e0b',
      pillar: ['#2d3b34', '#475c52', '#f59e0b'],
      cover: ['#303d36', '#4a5e54', '#fb923c'],
      crate: ['#38453d', '#54695d', '#facc15'],
      bounce: ['#243830', '#4ade80', '#4ade80'],
      deck: ['#283630', '#41574e', '#f59e0b'],
      ramp: ['#2c3d35', '#496356', '#fbbf24'],
    },
    boxes: [
      // Three-lane bunker dividers forming a tight central breach corridor
      { id: 'wall_l', minX: -5.2, maxX: -4.0, minY: 0, maxY: 3.2, minZ: -5.8, maxZ: 5.8, style: 'bounce' },
      { id: 'wall_r', minX: 4.0, maxX: 5.2, minY: 0, maxY: 3.2, minZ: -5.8, maxZ: 5.8, style: 'bounce' },
      // Center corridor twin peek barriers
      { id: 'cor_n', minX: -1.8, maxX: 1.8, minY: 0, maxY: 1.18, minZ: -3.2, maxZ: -2.1, style: 'crate' },
      { id: 'cor_s', minX: -1.8, maxX: 1.8, minY: 0, maxY: 1.18, minZ: 2.1, maxZ: 3.2, style: 'crate' },
      // Outer flank tactical cover crates
      { id: 'fl_w1', minX: -11.5, maxX: -8.5, minY: 0, maxY: 1.22, minZ: -2.0, maxZ: 2.0, style: 'cover' },
      { id: 'fl_e1', minX: 8.5, maxX: 11.5, minY: 0, maxY: 1.22, minZ: -2.0, maxZ: 2.0, style: 'cover' },
      // Corner elevated sniper/AR boxes
      { id: 'bdeck_nw', minX: -16.5, maxX: -12.5, minY: 0, maxY: 1.6, minZ: -11.5, maxZ: -7.5, style: 'deck' },
      { id: 'bdeck_se', minX: 12.5, maxX: 16.5, minY: 0, maxY: 1.6, minZ: 7.5, maxZ: 11.5, style: 'deck' },
      { id: 'bdeck_ne', minX: 12.5, maxX: 16.5, minY: 0, maxY: 1.6, minZ: -11.5, maxZ: -7.5, style: 'deck' },
      { id: 'bdeck_sw', minX: -16.5, maxX: -12.5, minY: 0, maxY: 1.6, minZ: 7.5, maxZ: 11.5, style: 'deck' },
    ],
    ramps: [
      { id: 'bramp_nw', minX: -16.2, maxX: -12.8, minZ: -7.5, maxZ: -3.2, height: 1.6, axis: 'z', highEnd: 'min' },
      { id: 'bramp_sw', minX: -16.2, maxX: -12.8, minZ: 3.2, maxZ: 7.5, height: 1.6, axis: 'z', highEnd: 'max' },
      { id: 'bramp_ne', minX: 12.8, maxX: 16.2, minZ: -7.5, maxZ: -3.2, height: 1.6, axis: 'z', highEnd: 'min' },
      { id: 'bramp_se', minX: 12.8, maxX: 16.2, minZ: 3.2, maxZ: 7.5, height: 1.6, axis: 'z', highEnd: 'max' },
    ],
    coverSpots: [
      { x: 0, z: -4.4 }, { x: 0, z: 4.4 },
      { x: -7.0, z: -4.5 }, { x: 7.0, z: -4.5 },
      { x: -7.0, z: 4.5 }, { x: 7.0, z: 4.5 },
      { x: -10.0, z: -3.4 }, { x: 10.0, z: -3.4 },
      { x: -10.0, z: 3.4 }, { x: 10.0, z: 3.4 },
    ],
  },

  aim_lab: {
    id: 'aim_lab',
    name: 'FIRING RANGE LAB',
    halfW: 24,
    halfD: 48,
    wallH: 8.5,
    playerBounds: { minX: -10.1, maxX: 10.1, minZ: 42.15, maxZ: 46.8 },
    theme: {
      sky: 0x0d1522,
      fog: 0x0d1522,
      floorBase: '#1b2332', floorLine: '#2c3a52',
      wallBase: '#151e2d', wallLine: '#27364f', wallAccent: '#38bdf8',
      pillar: ['#263247', '#3f5373', '#38bdf8'],
      cover: ['#2a3548', '#475975', '#fbbf24'],
      crate: ['#333f52', '#52637d', '#ff5a36'],
      bounce: ['#1e334a', '#38bdf8', '#38bdf8'],
      deck: ['#222c3d', '#3a4b68', '#fbbf24'],
      ramp: ['#293446', '#465a78', '#fbbf24'],
    },
    boxes: [
      // Waist-low firing counter across the entire bay (0.84m tall = crystal-clear sightline standing & crouched!)
      { id: 'range_counter', minX: -24.0, maxX: 24.0, minY: 0, maxY: 0.84, minZ: 41.05, maxZ: 41.7, style: 'cover' },
      // Shooting bay left & right framing walls
      { id: 'bay_wall_l', minX: -11.6, maxX: -10.75, minY: 0, maxY: 2.8, minZ: 41.1, maxZ: 48.0, style: 'pillar' },
      { id: 'bay_wall_r', minX: 10.75, maxX: 11.6, minY: 0, maxY: 2.8, minZ: 41.1, maxZ: 48.0, style: 'pillar' },
      // 10m Close Range markers (player at z=44.5 => z=34.5)
      { id: 'mark_10_l', minX: -22.8, maxX: -21.4, minY: 0, maxY: 2.6, minZ: 33.9, maxZ: 35.1, style: 'bounce' },
      { id: 'mark_10_r', minX: 21.4, maxX: 22.8, minY: 0, maxY: 2.6, minZ: 33.9, maxZ: 35.1, style: 'bounce' },
      { id: 'curb_10', minX: -21.0, maxX: 21.0, minY: 0, maxY: 0.08, minZ: 35.5, maxZ: 35.75, style: 'bounce' },
      // 20m Mid-Close markers (z=24.5)
      { id: 'mark_20_l', minX: -22.8, maxX: -21.4, minY: 0, maxY: 3.0, minZ: 23.9, maxZ: 25.1, style: 'cover' },
      { id: 'mark_20_r', minX: 21.4, maxX: 22.8, minY: 0, maxY: 3.0, minZ: 23.9, maxZ: 25.1, style: 'cover' },
      { id: 'curb_20', minX: -21.0, maxX: 21.0, minY: 0, maxY: 0.08, minZ: 25.5, maxZ: 25.75, style: 'cover' },
      // 35m Mid-Long markers (z=9.5)
      { id: 'mark_35_l', minX: -22.8, maxX: -21.4, minY: 0, maxY: 3.5, minZ: 8.9, maxZ: 10.1, style: 'crate' },
      { id: 'mark_35_r', minX: 21.4, maxX: 22.8, minY: 0, maxY: 3.5, minZ: 8.9, maxZ: 10.1, style: 'crate' },
      { id: 'curb_35', minX: -21.0, maxX: 21.0, minY: 0, maxY: 0.08, minZ: 10.5, maxZ: 10.75, style: 'crate' },
      // 50m Long Range markers (z=-5.5)
      { id: 'mark_50_l', minX: -22.8, maxX: -21.4, minY: 0, maxY: 4.0, minZ: -6.1, maxZ: -4.9, style: 'bounce' },
      { id: 'mark_50_r', minX: 21.4, maxX: 22.8, minY: 0, maxY: 4.0, minZ: -6.1, maxZ: -4.9, style: 'bounce' },
      { id: 'curb_50', minX: -21.0, maxX: 21.0, minY: 0, maxY: 0.08, minZ: -4.5, maxZ: -4.25, style: 'bounce' },
      // 70m Marksman Range markers (z=-25.5)
      { id: 'mark_70_l', minX: -22.8, maxX: -21.4, minY: 0, maxY: 4.6, minZ: -26.1, maxZ: -24.9, style: 'cover' },
      { id: 'mark_70_r', minX: 21.4, maxX: 22.8, minY: 0, maxY: 4.6, minZ: -26.1, maxZ: -24.9, style: 'cover' },
      { id: 'curb_70', minX: -21.0, maxX: 21.0, minY: 0, maxY: 0.08, minZ: -24.5, maxZ: -24.25, style: 'cover' },
      // 85m Far Sniper Range markers (z=-40.5)
      { id: 'mark_85_l', minX: -22.8, maxX: -21.4, minY: 0, maxY: 5.2, minZ: -41.1, maxZ: -39.9, style: 'crate' },
      { id: 'mark_85_r', minX: 21.4, maxX: 22.8, minY: 0, maxY: 5.2, minZ: -41.1, maxZ: -39.9, style: 'crate' },
      { id: 'curb_85', minX: -21.0, maxX: 21.0, minY: 0, maxY: 0.08, minZ: -39.5, maxZ: -39.25, style: 'crate' },
      // Far target range backstop berms
      { id: 'backstop_l', minX: -20.5, maxX: -12.5, minY: 0, maxY: 3.0, minZ: -46.2, maxZ: -44.4, style: 'deck' },
      { id: 'backstop_r', minX: 12.5, maxX: 20.5, minY: 0, maxY: 3.0, minZ: -46.2, maxZ: -44.4, style: 'deck' },
    ],
    ramps: [],
    coverSpots: [
      { x: 0, z: 44.5 },
    ],
  },
};

export function createArena(mapId = 'firing_range') {
  const def = MAP_DEFS[mapId] || MAP_DEFS.firing_range;
  const zSpawn = def.id === 'aim_lab' ? 44.5 : (def.halfD - 3.2);
  return {
    id: def.id,
    name: def.name,
    theme: def.theme,
    halfW: def.halfW,
    halfD: def.halfD,
    wallH: def.wallH,
    playerBounds: def.playerBounds || null,
    boxes: def.boxes,
    ramps: def.ramps,
    coverSpots: def.coverSpots,
    spawns: {
      player: { x: 0, y: 0, z: zSpawn, yaw: 0 },
      bot: { x: 0, y: 0, z: -zSpawn, yaw: Math.PI },
      coopSouth: [
        { x: -4.2, y: 0, z: zSpawn, yaw: 0 },
        { x: 4.2, y: 0, z: zSpawn, yaw: 0 },
      ],
      coopNorth: [
        { x: -4.2, y: 0, z: -zSpawn, yaw: Math.PI },
        { x: 4.2, y: 0, z: -zSpawn, yaw: Math.PI },
      ],
    },
  };
}

/**
 * Compute ramp surface height and unit normal at (x, z), or null if outside ramp footprint.
 */
export function sampleRamp(ramp, x, z, pad = 0) {
  if (x < ramp.minX - pad || x > ramp.maxX + pad || z < ramp.minZ - pad || z > ramp.maxZ + pad) {
    return null;
  }
  const cx = Math.max(ramp.minX, Math.min(ramp.maxX, x));
  const cz = Math.max(ramp.minZ, Math.min(ramp.maxZ, z));
  let t = 0;
  let nx = 0, ny = 1, nz = 0;
  if (ramp.axis === 'z') {
    const len = ramp.maxZ - ramp.minZ;
    t = ramp.highEnd === 'min' ? (ramp.maxZ - cz) / len : (cz - ramp.minZ) / len;
    const slopeSign = ramp.highEnd === 'min' ? 1 : -1;
    const hyp = Math.hypot(len, ramp.height);
    ny = len / hyp;
    nz = (ramp.height / hyp) * slopeSign;
  } else {
    const len = ramp.maxX - ramp.minX;
    t = ramp.highEnd === 'min' ? (ramp.maxX - cx) / len : (cx - ramp.minX) / len;
    const slopeSign = ramp.highEnd === 'min' ? 1 : -1;
    const hyp = Math.hypot(len, ramp.height);
    ny = len / hyp;
    nx = (ramp.height / hyp) * slopeSign;
  }
  return {
    y: Math.max(0, Math.min(ramp.height, t * ramp.height)),
    nx, ny, nz,
  };
}

/**
 * Resolve cylinder/capsule collisions against floor, ramps, boxes, and arena bounds.
 * Mutates `pos` and `vel`, returns contact info `{ grounded, groundNormal, wallNormal }`.
 */
export function resolveArenaCollisions(arena, pos, vel, radius, height) {
  let grounded = false;
  const groundNormal = { x: 0, y: 1, z: 0 };
  let wallNormal = null;

  // 1. Arena outer perimeter walls
  const maxX = arena.halfW - radius;
  const maxZ = arena.halfD - radius;
  if (pos.x < -maxX) {
    pos.x = -maxX;
    if (vel.x < 0) vel.x = 0;
    wallNormal = { x: 1, y: 0, z: 0 };
  } else if (pos.x > maxX) {
    pos.x = maxX;
    if (vel.x > 0) vel.x = 0;
    wallNormal = { x: -1, y: 0, z: 0 };
  }
  if (pos.z < -maxZ) {
    pos.z = -maxZ;
    if (vel.z < 0) vel.z = 0;
    wallNormal = { x: 0, y: 0, z: 1 };
  } else if (pos.z > maxZ) {
    pos.z = maxZ;
    if (vel.z > 0) vel.z = 0;
    wallNormal = { x: 0, y: 0, z: -1 };
  }

  // 2. Ramps (solid wedges: walkable sloped top + solid vertical side & back walls)
  for (let i = 0; i < arena.ramps.length; i++) {
    const ramp = arena.ramps[i];
    if (pos.y >= ramp.height + 0.16) continue;

    // Closest point on ramp XZ footprint to player cylinder center
    const closestX = Math.max(ramp.minX, Math.min(ramp.maxX, pos.x));
    const closestZ = Math.max(ramp.minZ, Math.min(ramp.maxZ, pos.z));
    const dx = pos.x - closestX;
    const dz = pos.z - closestZ;
    const distSq = dx * dx + dz * dz;

    if (distSq >= radius * radius) continue;

    const sample = sampleRamp(ramp, closestX, closestZ, 0);
    if (!sample) continue;
    const surfY = sample.y;

    // Player is cleanly above the slope surface at this contact point
    if (pos.y > surfY + 0.16) continue;

    const centerInside =
      pos.x >= ramp.minX && pos.x <= ramp.maxX &&
      pos.z >= ramp.minZ && pos.z <= ramp.maxZ;

    // Determine whether player should walk/land on the slope OR collide with the solid side/back wall
    const topDelta = surfY - pos.y;
    const canStepOnTop =
      (centerInside && pos.y >= surfY - 0.85) ||
      topDelta <= PHYSICS.STEP_HEIGHT + 0.08;

    if (canStepOnTop) {
      if (vel.y <= 1.6 || pos.y < surfY - 0.02) {
        pos.y = surfY;
        if (vel.y < 0) vel.y = 0;
        grounded = true;
        groundNormal.x = sample.nx;
        groundNormal.y = sample.ny;
        groundNormal.z = sample.nz;
      }
      continue;
    }

    // Solid vertical side wall or back wall push-out
    if (distSq > 1e-8) {
      const dist = Math.sqrt(distSq);
      const nx = dx / dist;
      const nz = dz / dist;
      const pen = radius - dist;
      pos.x += nx * pen;
      pos.z += nz * pen;
      const vn = vel.x * nx + vel.z * nz;
      if (vn < 0) {
        vel.x -= vn * nx;
        vel.z -= vn * nz;
      }
      if (surfY >= 1.2) {
        wallNormal = { x: nx, y: 0, z: nz };
      }
    } else {
      // Safety net: if center somehow ended up deep inside wedge, pop cleanly onto top surface
      pos.y = surfY;
      if (vel.y < 0) vel.y = 0;
      grounded = true;
      groundNormal.x = sample.nx;
      groundNormal.y = sample.ny;
      groundNormal.z = sample.nz;
    }
  }

  // 3. Solid AABB boxes
  for (let i = 0; i < arena.boxes.length; i++) {
    const b = arena.boxes[i];
    // Quick vertical overlap check
    if (pos.y + height <= b.minY || pos.y >= b.maxY + 0.08) continue;

    // Closest point on box XZ to cylinder center
    const closestX = Math.max(b.minX, Math.min(b.maxX, pos.x));
    const closestZ = Math.max(b.minZ, Math.min(b.maxZ, pos.z));
    const dx = pos.x - closestX;
    const dz = pos.z - closestZ;
    const distSq = dx * dx + dz * dz;

    if (distSq < radius * radius) {
      // Check if standing on top of or stepping onto the box
      const topDelta = b.maxY - pos.y;
      if (topDelta <= PHYSICS.STEP_HEIGHT && vel.y <= 1.2) {
        pos.y = b.maxY;
        if (vel.y < 0) vel.y = 0;
        grounded = true;
        groundNormal.x = 0;
        groundNormal.y = 1;
        groundNormal.z = 0;
        continue;
      }

      // Check head bonk from underneath
      const bottomDelta = (pos.y + height) - b.minY;
      if (bottomDelta < 0.25 && vel.y > 0) {
        pos.y = b.minY - height;
        vel.y = 0;
        continue;
      }

      // Horizontal push-out
      let nx = 0, nz = 0, pen = 0;
      if (distSq > 1e-8) {
        const dist = Math.sqrt(distSq);
        nx = dx / dist;
        nz = dz / dist;
        pen = radius - dist;
      } else {
        // Center is inside box XZ; push out along shortest axis
        const penL = Math.abs(pos.x - b.minX);
        const penR = Math.abs(b.maxX - pos.x);
        const penN = Math.abs(pos.z - b.minZ);
        const penS = Math.abs(b.maxZ - pos.z);
        const m = Math.min(penL, penR, penN, penS);
        if (m === penL) { nx = -1; pen = penL + radius; }
        else if (m === penR) { nx = 1; pen = penR + radius; }
        else if (m === penN) { nz = -1; pen = penN + radius; }
        else { nz = 1; pen = penS + radius; }
      }

      pos.x += nx * pen;
      pos.z += nz * pen;
      const vn = vel.x * nx + vel.z * nz;
      if (vn < 0) {
        vel.x -= vn * nx;
        vel.z -= vn * nz;
      }
      // Record wall normal for wall bounce / climb if wall is tall enough
      if (b.maxY - b.minY >= 1.5) {
        wallNormal = { x: nx, y: 0, z: nz };
      }
    }
  }

  // 4. Proximity wall check for easier wall-bouncing (slight grace margin of 0.16m)
  if (!wallNormal && !grounded) {
    wallNormal = findNearbyWallNormal(arena, pos, radius + 0.18, height);
  }

  // 5. Ground floor
  if (pos.y <= 0) {
    pos.y = 0;
    if (vel.y < 0) vel.y = 0;
    grounded = true;
    groundNormal.x = 0;
    groundNormal.y = 1;
    groundNormal.z = 0;
  }

  return { grounded, groundNormal, wallNormal };
}

function findNearbyWallNormal(arena, pos, probeRadius, height) {
  if (pos.x - probeRadius <= -arena.halfW) return { x: 1, y: 0, z: 0 };
  if (pos.x + probeRadius >= arena.halfW) return { x: -1, y: 0, z: 0 };
  if (pos.z - probeRadius <= -arena.halfD) return { x: 0, y: 0, z: 1 };
  if (pos.z + probeRadius >= arena.halfD) return { x: 0, y: 0, z: -1 };

  for (let i = 0; i < arena.boxes.length; i++) {
    const b = arena.boxes[i];
    if (b.maxY < 1.5) continue;
    if (pos.y + height * 0.7 <= b.minY || pos.y >= b.maxY) continue;
    const cx = Math.max(b.minX, Math.min(b.maxX, pos.x));
    const cz = Math.max(b.minZ, Math.min(b.maxZ, pos.z));
    const dx = pos.x - cx;
    const dz = pos.z - cz;
    const dSq = dx * dx + dz * dz;
    if (dSq > 1e-8 && dSq <= probeRadius * probeRadius) {
      const d = Math.sqrt(dSq);
      return { x: dx / d, y: 0, z: dz / d };
    }
  }
  return null;
}

/**
 * Ray-AABB intersection returning distance t >= 0 or Infinity.
 */
function intersectRayAABB(ox, oy, oz, dx, dy, dz, b) {
  let tmin = -Infinity;
  let tmax = Infinity;

  if (Math.abs(dx) > 1e-8) {
    let tx1 = (b.minX - ox) / dx;
    let tx2 = (b.maxX - ox) / dx;
    if (tx1 > tx2) { const tmp = tx1; tx1 = tx2; tx2 = tmp; }
    tmin = Math.max(tmin, tx1);
    tmax = Math.min(tmax, tx2);
  } else if (ox < b.minX || ox > b.maxX) {
    return Infinity;
  }

  if (Math.abs(dy) > 1e-8) {
    let ty1 = (b.minY - oy) / dy;
    let ty2 = (b.maxY - oy) / dy;
    if (ty1 > ty2) { const tmp = ty1; ty1 = ty2; ty2 = tmp; }
    tmin = Math.max(tmin, ty1);
    tmax = Math.min(tmax, ty2);
  } else if (oy < b.minY || oy > b.maxY) {
    return Infinity;
  }

  if (Math.abs(dz) > 1e-8) {
    let tz1 = (b.minZ - oz) / dz;
    let tz2 = (b.maxZ - oz) / dz;
    if (tz1 > tz2) { const tmp = tz1; tz1 = tz2; tz2 = tmp; }
    tmin = Math.max(tmin, tz1);
    tmax = Math.min(tmax, tz2);
  } else if (oz < b.minZ || oz > b.maxZ) {
    return Infinity;
  }

  if (tmax < 0 || tmin > tmax) return Infinity;
  return tmin >= 0 ? tmin : tmax;
}

/**
 * Exact ray vs solid ramp wedge intersection (AABB clipped by the sloped top plane).
 */
function intersectRayRamp(ox, oy, oz, dx, dy, dz, r) {
  let tmin = -Infinity;
  let tmax = Infinity;

  if (Math.abs(dx) > 1e-8) {
    let tx1 = (r.minX - ox) / dx;
    let tx2 = (r.maxX - ox) / dx;
    if (tx1 > tx2) { const tmp = tx1; tx1 = tx2; tx2 = tmp; }
    tmin = Math.max(tmin, tx1);
    tmax = Math.min(tmax, tx2);
  } else if (ox < r.minX || ox > r.maxX) {
    return Infinity;
  }

  if (Math.abs(dy) > 1e-8) {
    let ty1 = (0 - oy) / dy;
    let ty2 = (r.height - oy) / dy;
    if (ty1 > ty2) { const tmp = ty1; ty1 = ty2; ty2 = tmp; }
    tmin = Math.max(tmin, ty1);
    tmax = Math.min(tmax, ty2);
  } else if (oy < 0 || oy > r.height) {
    return Infinity;
  }

  if (Math.abs(dz) > 1e-8) {
    let tz1 = (r.minZ - oz) / dz;
    let tz2 = (r.maxZ - oz) / dz;
    if (tz1 > tz2) { const tmp = tz1; tz1 = tz2; tz2 = tmp; }
    tmin = Math.max(tmin, tz1);
    tmax = Math.min(tmax, tz2);
  } else if (oz < r.minZ || oz > r.maxZ) {
    return Infinity;
  }

  if (tmax < 0 || tmin > tmax) return Infinity;

  // Clip against the sloped plane: y - surfY(x, z) <= 0
  let f0, fSlope;
  if (r.axis === 'z') {
    const len = r.maxZ - r.minZ;
    const k = r.height / len;
    if (r.highEnd === 'min') {
      // surfY = (maxZ - z) * k
      f0 = oy - (r.maxZ - oz) * k;
      fSlope = dy + dz * k;
    } else {
      // surfY = (z - minZ) * k
      f0 = oy - (oz - r.minZ) * k;
      fSlope = dy - dz * k;
    }
  } else {
    const len = r.maxX - r.minX;
    const k = r.height / len;
    if (r.highEnd === 'min') {
      f0 = oy - (r.maxX - ox) * k;
      fSlope = dy + dx * k;
    } else {
      f0 = oy - (ox - r.minX) * k;
      fSlope = dy - dx * k;
    }
  }

  if (Math.abs(fSlope) <= 1e-8) {
    if (f0 > 0) return Infinity;
  } else {
    const tPlane = -f0 / fSlope;
    if (fSlope > 0) tmax = Math.min(tmax, tPlane);
    else tmin = Math.max(tmin, tPlane);
  }

  if (tmax < 0 || tmin > tmax) return Infinity;
  return tmin >= 0 ? tmin : tmax;
}

/**
 * Raycast against arena geometry (floor, walls, boxes, ramps).
 * Returns { dist, point } or null if no hit within maxDist.
 */
export function raycastArena(arena, origin, dir, maxDist = 100) {
  let bestT = maxDist;
  let hit = false;

  // Floor plane y = 0
  if (dir.y < -1e-6 && origin.y > 0) {
    const t = -origin.y / dir.y;
    if (t > 0 && t < bestT) {
      bestT = t;
      hit = true;
    }
  }

  // Outer perimeter walls
  if (dir.x < -1e-6) {
    const t = (-arena.halfW - origin.x) / dir.x;
    if (t > 0 && t < bestT) { bestT = t; hit = true; }
  } else if (dir.x > 1e-6) {
    const t = (arena.halfW - origin.x) / dir.x;
    if (t > 0 && t < bestT) { bestT = t; hit = true; }
  }
  if (dir.z < -1e-6) {
    const t = (-arena.halfD - origin.z) / dir.z;
    if (t > 0 && t < bestT) { bestT = t; hit = true; }
  } else if (dir.z > 1e-6) {
    const t = (arena.halfD - origin.z) / dir.z;
    if (t > 0 && t < bestT) { bestT = t; hit = true; }
  }

  // Boxes
  for (let i = 0; i < arena.boxes.length; i++) {
    const t = intersectRayAABB(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, arena.boxes[i]);
    if (t < bestT) {
      bestT = t;
      hit = true;
    }
  }

  // Ramps (exact analytical ray vs solid wedge intersection)
  for (let i = 0; i < arena.ramps.length; i++) {
    const t = intersectRayRamp(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, arena.ramps[i]);
    if (t < bestT) {
      bestT = t;
      hit = true;
    }
  }

  if (!hit) return null;
  return {
    dist: bestT,
    point: {
      x: origin.x + dir.x * bestT,
      y: origin.y + dir.y * bestT,
      z: origin.z + dir.z * bestT,
    },
  };
}

/**
 * Raycast against a target fighter's head sphere and body capsule.
 * Returns { dist, isHead, point } or null.
 */
export function raycastFighter(origin, dir, target, maxDist = 100) {
  const height = target.currentHeight;
  const r = PHYSICS.PLAYER_RADIUS * 1.02;
  const headCenter = {
    x: target.pos.x,
    y: target.pos.y + height - 0.19,
    z: target.pos.z,
  };
  // Matches the visual 0.34x0.34x0.36 helmet silhouette cleanly (standing, crouching, sliding)
  const headR = 0.235;

  // 1. Test Head Sphere first
  const hx = origin.x - headCenter.x;
  const hy = origin.y - headCenter.y;
  const hz = origin.z - headCenter.z;
  const hb = hx * dir.x + hy * dir.y + hz * dir.z;
  const hc = hx * hx + hy * hy + hz * hz - headR * headR;
  const hDisc = hb * hb - hc;
  let headT = Infinity;
  if (hDisc >= 0) {
    const t = -hb - Math.sqrt(hDisc);
    if (t > 0.1 && t < maxDist) headT = t;
  }

  // 2. Test Body Cylinder strictly below neck/head (never blocks front-on headshots)
  const bodyTop = target.pos.y + Math.max(0.45, height - 0.35);
  const bodyBot = target.pos.y + 0.05;
  const ox = origin.x - target.pos.x;
  const oz = origin.z - target.pos.z;
  const a = dir.x * dir.x + dir.z * dir.z;
  const b = 2 * (ox * dir.x + oz * dir.z);
  const c = ox * ox + oz * oz - r * r;
  let bodyT = Infinity;
  if (a > 1e-8) {
    const disc = b * b - 4 * a * c;
    if (disc >= 0) {
      const t = (-b - Math.sqrt(disc)) / (2 * a);
      if (t > 0.1 && t < maxDist) {
        const hitY = origin.y + dir.y * t;
        if (hitY >= bodyBot && hitY <= bodyTop) {
          bodyT = t;
        }
      }
    }
  }

  if (headT < Infinity && headT <= bodyT + 0.35) {
    return {
      dist: headT,
      isHead: true,
      point: {
        x: origin.x + dir.x * headT,
        y: origin.y + dir.y * headT,
        z: origin.z + dir.z * headT,
      },
    };
  }
  if (bodyT < Infinity) {
    return {
      dist: bodyT,
      isHead: false,
      point: {
        x: origin.x + dir.x * bodyT,
        y: origin.y + dir.y * bodyT,
        z: origin.z + dir.z * bodyT,
      },
    };
  }
  return null;
}

/**
 * Simple line-of-sight check between two 3D points.
 */
export function hasLineOfSight(arena, from, to) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 1e-4) return true;
  const hit = raycastArena(arena, from, { x: dx / dist, y: dy / dist, z: dz / dist }, dist - 0.15);
  return hit === null;
}
