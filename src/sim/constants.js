// Shared simulation constants tuned for Apex-style movement & gunplay

export const FIXED_DT = 1 / 60;

export const PHYSICS = {
  GRAVITY: 22.5,
  WALK_SPEED: 5.6,
  STRAFE_SPEED_MULT: 1.16, // Crisp, faster Apex-style lateral A/D strafing (+16%)
  STRAFE_ACCEL_MULT: 1.15, // Snappy counter-strafe direction changes
  SPRINT_SPEED: 7.7,
  CROUCH_SPEED: 3.1,
  SLIDE_INITIAL_BOOST: 11.4,
  SLIDE_MIN_ENTRY_SPEED: 5.4,
  SLIDE_EXIT_SPEED: 3.6,
  SLIDE_FRICTION: 1.45,
  SLIDE_SLOPE_ACCEL: 19.5,
  SLIDE_BOOST_COOLDOWN: 1.55,
  GROUND_ACCEL: 13.5,
  GROUND_FRICTION: 7.8,
  STOP_SPEED: 1.8,
  AIR_ACCEL: 24.0,
  AIR_WISH_CAP: 1.45, // Source-style low wish cap enables crisp air-strafing
  JUMP_SPEED: 8.15,
  SLIDE_JUMP_BONUS: 1.15,
  WALL_BOUNCE_UP: 8.4,
  WALL_BOUNCE_OUT: 7.6,
  WALL_BOUNCE_COOLDOWN: 0.45,
  WALL_CLIMB_SPEED: 4.8,
  WALL_CLIMB_MAX_TIME: 0.95,
  PLAYER_RADIUS: 0.42,
  STAND_HEIGHT: 1.8,
  CROUCH_HEIGHT: 1.12,
  STAND_EYE_HEIGHT: 1.62,
  CROUCH_EYE_HEIGHT: 0.96,
  HEAD_RADIUS: 0.22,
  STEP_HEIGHT: 0.36,
};

export const HEALTH = {
  MAX_HP: 100,
  MAX_SHIELD: 100,
  CELL_AMOUNT: 50,
  CELL_DURATION: 2.3,
  CELL_MOVE_MULT: 0.52,
};

export const ARENA = {
  HALF_W: 18,
  HALF_D: 15,
  WALL_H: 7.0,
};

// Iconic 11-pellet 5-point star spread (normalized offsets in [-1..1])
export const STAR_PELLET_PATTERN = [
  [0.0, 0.0],          // Center
  [0.0, 0.44],         // Inner star
  [0.42, 0.14],
  [0.26, -0.36],
  [-0.26, -0.36],
  [-0.42, 0.14],
  [0.0, 0.96],         // Outer star
  [0.91, 0.30],
  [0.56, -0.78],
  [-0.56, -0.78],
  [-0.91, 0.30],
];

export const SCOPES = {
  '1x': { id: '1x', label: '1x HCOG', shortLabel: '1x', fovMult: 0.84, adsSensScale: 1.00 },
  '2x': { id: '2x', label: '2x Bruiser', shortLabel: '2x', fovMult: 0.56, adsSensScale: 0.78 },
  '3x': { id: '3x', label: '3x Ranger', shortLabel: '3x', fovMult: 0.38, adsSensScale: 0.60 },
};

export function normalizeScopeId(id) {
  return SCOPES[id] ? id : '1x';
}

// Map legacy internal weapon IDs seamlessly so saved loadouts & profiles never break
const LEGACY_WEAPON_MAP = {
  v99: 'viper9',
  m301: 'pulse30',
  flatline: 'anvil47',
  prowler: 'stalker5',
};

export function normalizeWeaponId(id) {
  const mapped = LEGACY_WEAPON_MAP[id] || id;
  return WEAPONS[mapped] ? mapped : 'viper9';
}

export const WEAPONS = {
  viper9: {
    id: 'viper9',
    name: 'Viper-9 SMG',
    shortName: 'VIPER-9',
    classLabel: 'RAPID SMG',
    damage: 12,
    headMult: 1.5,
    rpm: 960,
    semiAuto: false,
    pellets: 1,
    burstSize: 0,
    burstDelay: 0,
    magSize: 27,
    reloadTime: 1.75,
    hipSpreadDeg: 2.35,
    adsSpreadDeg: 0.28,
    adsMoveMult: 0.86,
    adsFovMult: 0.86,
    recoilScale: 1.76,
    recoilHorizSmooth: 0.88,
    recoilVertSmooth: 0.62,
    recoilRecoverRatio: 0.32,
    recoilResetTime: 0.20,
    recoilJitterDeg: 0.20,
    cameraPunch: 1.70,
    tracerColor: 0xffb347,
    accentColor: 0xff8c38,
    modelStyle: 'smg',
    barrelScale: 0.9,
    range: 110,
    // Fast mostly-vertical opening climb, then quick tight left-right zig-zag (Apex R-99 feel)
    pattern: [
      [-0.08, 0.86], [-0.12, 0.92], [-0.14, 0.94], [-0.10, 0.88], [-0.06, 0.80],
      [-0.04, 0.72], [0.12, 0.66], [0.34, 0.60], [0.44, 0.54], [0.38, 0.48],
      [0.24, 0.44], [0.06, 0.40], [-0.18, 0.36], [-0.38, 0.34], [-0.46, 0.32],
      [-0.40, 0.30], [-0.26, 0.28], [-0.08, 0.26], [0.18, 0.26], [0.36, 0.25],
      [0.40, 0.24], [0.20, 0.24], [-0.16, 0.23], [-0.36, 0.22], [-0.24, 0.22],
      [0.14, 0.21], [0.28, 0.21],
    ],
  },
  pulse30: {
    id: 'pulse30',
    name: 'Pulse-30 Carbine',
    shortName: 'PULSE-30',
    classLabel: 'CARBINE',
    damage: 14,
    headMult: 1.65,
    rpm: 720,
    semiAuto: false,
    pellets: 1,
    burstSize: 0,
    burstDelay: 0,
    magSize: 28,
    reloadTime: 2.0,
    hipSpreadDeg: 3.1,
    adsSpreadDeg: 0.15,
    adsMoveMult: 0.62,
    adsFovMult: 0.72,
    recoilScale: 1.52,
    recoilHorizSmooth: 0.90,
    recoilVertSmooth: 0.66,
    recoilRecoverRatio: 0.36,
    recoilResetTime: 0.18,
    recoilJitterDeg: 0.12,
    cameraPunch: 1.36,
    tracerColor: 0x7ce8ff,
    accentColor: 0x38bdf8,
    modelStyle: 'carbine',
    barrelScale: 1.55,
    range: 140,
    // Gentle, predictable laser-beam climb: smooth up-right, slight left, gentle right-left tail (Apex R-301 feel)
    pattern: [
      [-0.08, 0.62], [-0.12, 0.68], [-0.15, 0.70], [-0.16, 0.66], [-0.12, 0.60],
      [-0.04, 0.54], [0.14, 0.48], [0.28, 0.44], [0.34, 0.40], [0.30, 0.36],
      [0.20, 0.33], [0.06, 0.30], [-0.10, 0.28], [-0.26, 0.26], [-0.34, 0.24],
      [-0.36, 0.23], [-0.28, 0.22], [-0.18, 0.20], [-0.06, 0.20], [0.08, 0.19],
      [0.20, 0.18], [0.28, 0.18], [0.26, 0.17], [0.16, 0.17], [0.04, 0.16],
      [-0.08, 0.16], [-0.16, 0.16], [-0.12, 0.16],
    ],
  },
  anvil47: {
    id: 'anvil47',
    name: 'Anvil-47 Heavy',
    shortName: 'ANVIL-47',
    classLabel: 'HEAVY AR',
    damage: 19,
    headMult: 1.75,
    rpm: 600,
    semiAuto: false,
    pellets: 1,
    burstSize: 0,
    burstDelay: 0,
    magSize: 25,
    reloadTime: 2.2,
    hipSpreadDeg: 2.0,
    adsSpreadDeg: 0.22,
    adsMoveMult: 0.58,
    adsFovMult: 0.74,
    recoilScale: 2.18,
    recoilHorizSmooth: 0.84,
    recoilVertSmooth: 0.58,
    recoilRecoverRatio: 0.30,
    recoilResetTime: 0.22,
    recoilJitterDeg: 0.24,
    cameraPunch: 2.24,
    tracerColor: 0xff6b6b,
    accentColor: 0xe63946,
    modelStyle: 'heavy_ar',
    barrelScale: 1.32,
    range: 135,
    // Iconic Flatline heavy horizontal S-wave with moderate vertical rise to balance 19 dmg
    pattern: [
      [0.22, 0.88], [0.40, 0.94], [0.52, 0.88], [0.44, 0.80], [0.22, 0.72],
      [-0.32, 0.66], [-0.64, 0.58], [-0.74, 0.52], [-0.68, 0.46], [-0.46, 0.40],
      [-0.14, 0.36], [0.30, 0.33], [0.62, 0.30], [0.72, 0.28], [0.60, 0.26],
      [0.36, 0.24], [0.06, 0.23], [-0.36, 0.22], [-0.64, 0.21], [-0.58, 0.20],
      [-0.30, 0.20], [0.18, 0.19], [0.50, 0.19], [0.38, 0.18], [0.10, 0.18],
    ],
  },
  stalker5: {
    id: 'stalker5',
    name: 'Stalker-5 PDW',
    shortName: 'STALKER-5',
    classLabel: '5-BURST SMG',
    damage: 15,
    headMult: 1.5,
    rpm: 1180,
    semiAuto: false,
    pellets: 1,
    burstSize: 5,
    burstDelay: 0.22,
    magSize: 35,
    reloadTime: 1.95,
    hipSpreadDeg: 1.6,
    adsSpreadDeg: 0.22,
    adsMoveMult: 0.86,
    adsFovMult: 0.85,
    recoilScale: 1.60,
    recoilHorizSmooth: 0.86,
    recoilVertSmooth: 0.62,
    recoilRecoverRatio: 0.48,
    recoilResetTime: 0.11,
    recoilJitterDeg: 0.16,
    cameraPunch: 1.56,
    tracerColor: 0xc084fc,
    accentColor: 0xa855f7,
    modelStyle: 'pdw',
    barrelScale: 0.78,
    range: 105,
    // Crisp, mostly-vertical 5-round bursts with minimal horizontal wander & smooth inter-burst settle (Apex Prowler feel)
    pattern: [
      [-0.05, 0.72], [-0.08, 0.78], [0.04, 0.80], [0.10, 0.74], [0.06, 0.64],
      [0.05, 0.68], [0.10, 0.74], [-0.03, 0.74], [-0.10, 0.66], [-0.08, 0.58],
      [-0.06, 0.64], [-0.10, 0.68], [0.04, 0.68], [0.12, 0.62], [0.08, 0.54],
    ],
  },
  hawk45: {
    id: 'hawk45',
    name: 'Hawk-45 Revolver',
    shortName: 'HAWK-45',
    classLabel: 'HAND CANNON',
    damage: 45,
    headMult: 2.0, // 90 headshot!
    rpm: 156,      // ~0.385s between shots
    semiAuto: true,
    pellets: 1,
    burstSize: 0,
    burstDelay: 0,
    magSize: 6,
    reloadTime: 2.1,
    hipSpreadDeg: 1.55,
    adsSpreadDeg: 0.08, // Pinpoint ADS hand cannon
    adsMoveMult: 0.96,  // Near-100% strafe speed while ADS!
    adsFovMult: 0.84,
    recoilScale: 1.58,
    recoilHorizSmooth: 0.55,
    recoilVertSmooth: 0.35,
    recoilRecoverRatio: 0.78,
    recoilResetTime: 0.10,
    recoilJitterDeg: 0.24,
    cameraPunch: 3.30,
    tracerColor: 0xfde047,
    accentColor: 0xfacc15,
    modelStyle: 'revolver',
    barrelScale: 0.68,
    range: 150,
    // Snappy hand-cannon kick that recovers ~78% before the next shot (Apex Wingman feel)
    pattern: [
      [0.0, 2.35], [-0.16, 2.45], [0.18, 2.45], [-0.14, 2.50], [0.16, 2.50], [0.0, 2.55],
    ],
  },
  shatter11: {
    id: 'shatter11',
    name: 'Shatter-11 Shotgun',
    shortName: 'SHATTER-11',
    classLabel: 'LEVER SHOTGUN',
    damage: 9,          // 9 × 11 pellets = 99 max body!
    headMult: 1.25,     // up to ~121 headshot pump
    rpm: 58,            // ~1.03s lever-action cycle
    semiAuto: true,
    pellets: 11,
    chokeDuration: 1.1, // Precision choke tightens star spread while ADS!
    chokeMinSpreadDeg: 1.35,
    burstSize: 0,
    burstDelay: 0,
    magSize: 5,
    reloadTime: 2.45,
    hipSpreadDeg: 4.4,
    adsSpreadDeg: 3.9,
    adsMoveMult: 0.85,
    adsFovMult: 0.88,
    recoilScale: 1.68,
    recoilHorizSmooth: 0.35,
    recoilVertSmooth: 0.25,
    recoilRecoverRatio: 0.82,
    recoilResetTime: 0.14,
    recoilJitterDeg: 0.44,
    cameraPunch: 4.50,
    tracerColor: 0x38bdf8,
    accentColor: 0x0ea5e9,
    modelStyle: 'shotgun',
    barrelScale: 1.15,
    range: 65,
    // Punchy shotgun kick that settles smoothly during the lever cycle (Apex Peacekeeper feel)
    pattern: [
      [0.0, 3.2], [-0.22, 3.3], [0.22, 3.3], [-0.18, 3.4], [0.18, 3.4],
    ],
  },
  talon70: {
    id: 'talon70',
    name: 'Talon-70 DMR',
    shortName: 'TALON-70',
    classLabel: 'SNIPER DMR',
    damage: 55,
    headMult: 2.15, // 118 headshot! (1-shot shield crack + 2-tap headshot elim, Apex Longbow DMR feel)
    rpm: 78,        // ~0.77s semi-auto DMR cadence
    semiAuto: true,
    pellets: 1,
    burstSize: 0,
    burstDelay: 0,
    magSize: 6,
    reloadTime: 2.45,
    hipSpreadDeg: 4.8,
    adsSpreadDeg: 0.03, // Razor-sharp ADS sniper precision
    adsMoveMult: 0.50,
    adsFovMult: 0.62,
    recoilScale: 1.72,
    recoilHorizSmooth: 0.40,
    recoilVertSmooth: 0.28,
    recoilRecoverRatio: 0.85, // Recovers cleanly between semi-auto DMR shots
    recoilResetTime: 0.14,
    recoilJitterDeg: 0.16,
    cameraPunch: 4.10,
    tracerColor: 0x86efac,
    accentColor: 0x22c55e,
    modelStyle: 'dmr',
    barrelScale: 2.05,
    range: 180,
    // Heavy vertical sniper DMR kick that settles smoothly back on target between shots
    pattern: [
      [0.0, 3.1], [-0.14, 3.2], [0.14, 3.2], [-0.12, 3.25], [0.12, 3.25], [0.0, 3.3],
    ],
  },
};

export const WEAPON_LIST = ['viper9', 'pulse30', 'anvil47', 'stalker5', 'hawk45', 'shatter11', 'talon70'];
