// Shared simulation constants tuned for Apex Legends / Source-engine feel

export const FIXED_DT = 1 / 60;

export const PHYSICS = {
  GRAVITY: 22.5,
  WALK_SPEED: 5.6,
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
  CELL_AMOUNT: 25,
  CELL_DURATION: 2.3,
  CELL_MOVE_MULT: 0.52,
};

export const ARENA = {
  HALF_W: 18, // 36m wide (X)
  HALF_D: 15, // 30m deep (Z)
  WALL_H: 7.0,
};

export const WEAPONS = {
  v99: {
    id: 'v99',
    name: 'V-99 SMG',
    shortName: 'V-99',
    slot: 1,
    damage: 12,
    headMult: 1.5,
    rpm: 960,
    magSize: 27,
    reloadTime: 1.75,
    hipSpreadDeg: 2.4,
    adsSpreadDeg: 0.28,
    adsMoveMult: 0.86, // Fast SMG strafe
    adsFovMult: 0.86,
    recoilScale: 1.28,
    recoilHorizSmooth: 0.80, // Apex recoil smoothing flattens horizontal kick while tracking
    recoilVertSmooth: 0.52,  // Apex recoil smoothing also reduces vertical climb while tracking
    recoilJitterDeg: 0.16,   // Tiny organic per-shot randomness
    cameraPunch: 1.15,
    tracerColor: 0xffb347,
    range: 60,
    // Authentic R-99 inspired recoil pattern (yaw deg: +left / -right, pitch deg: +up)
    // Phase 1 (1-7): Fast climb UP & slightly RIGHT
    // Phase 2 (8-13): Sharp whip LEFT while climbing
    // Phase 3 (14-20): Snap back RIGHT
    // Phase 4 (21-27): Fast tight top-of-mag horizontal sway
    pattern: [
      [-0.18, 1.15], [-0.26, 1.24], [-0.32, 1.28], [-0.22, 1.18], [-0.14, 1.08],
      [-0.10, 0.96], [0.18, 0.88], [0.58, 0.82], [0.76, 0.74], [0.68, 0.68],
      [0.52, 0.62], [0.34, 0.56], [-0.12, 0.52], [-0.56, 0.50], [-0.74, 0.46],
      [-0.68, 0.44], [-0.52, 0.42], [-0.28, 0.38], [0.16, 0.36], [0.54, 0.36],
      [0.62, 0.34], [0.34, 0.32], [-0.24, 0.32], [-0.56, 0.30], [-0.42, 0.28],
      [0.18, 0.28], [0.46, 0.28],
    ],
  },
  m301: {
    id: 'm301',
    name: 'M-301 Carbine',
    shortName: 'M-301',
    slot: 2,
    damage: 14,
    headMult: 1.65,
    rpm: 720,
    magSize: 28,
    reloadTime: 2.0,
    hipSpreadDeg: 3.1,
    adsSpreadDeg: 0.16,
    adsMoveMult: 0.62, // Slower AR ADS strafe
    adsFovMult: 0.72,
    recoilScale: 1.25,
    recoilHorizSmooth: 0.82,
    recoilVertSmooth: 0.56,
    recoilJitterDeg: 0.11,
    cameraPunch: 1.25,
    tracerColor: 0x7ce8ff,
    range: 85,
    // Authentic R-301 inspired inverted-question-mark / S-curve recoil pattern
    // Phase 1 (1-6): Steady climb UP & RIGHT
    // Phase 2 (7-13): Smooth sweep UP & LEFT
    // Phase 3 (14-21): Classic R-301 horizontal sweep RIGHT
    // Phase 4 (22-28): Gentle return LEFT near top of mag
    pattern: [
      [-0.14, 0.96], [-0.24, 1.06], [-0.30, 1.08], [-0.34, 1.02], [-0.26, 0.94],
      [-0.12, 0.86], [0.22, 0.78], [0.48, 0.72], [0.62, 0.66], [0.58, 0.60],
      [0.44, 0.54], [0.24, 0.48], [-0.08, 0.44], [-0.42, 0.40], [-0.62, 0.36],
      [-0.66, 0.34], [-0.58, 0.32], [-0.44, 0.30], [-0.26, 0.28], [-0.06, 0.26],
      [0.24, 0.25], [0.46, 0.24], [0.52, 0.24], [0.42, 0.22], [0.26, 0.22],
      [0.08, 0.20], [-0.14, 0.20], [-0.26, 0.20],
    ],
  },
};

export const WEAPON_LIST = ['v99', 'm301'];
