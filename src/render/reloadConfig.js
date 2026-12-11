/**
 * Centralized first-person reload animation configuration.
 * Lengths are in gun/camera-viewmodel metres; angles are in degrees.
 * Standard 2.00s reference timeline:
 *   0.00 - 0.20s : Phase 1 - Weapon tilt & reload initiation
 *   0.20 - 0.45s : Phase 2 - Existing magazine ejection
 *   0.45 - 0.95s : Phase 3 - New magazine retrieval
 *   0.95 - 1.35s : Phase 4 - New magazine insertion
 *   1.35 - 1.65s : Phase 5a - Magazine seating & cosmetic mechanical movement
 *   1.65 - 2.00s : Phase 5b - Return to firing position
 */

export const RELOAD_DEFAULTS = Object.freeze({
  // Base durations (seconds)
  totalDuration: 2.00,
  tacticalDuration: 1.60,
  emptyDuration: 2.15,

  // Individual phase durations (reference seconds; normalized to active total duration)
  phase1Dur: 0.20, // Weapon tilt & reload initiation
  phase2Dur: 0.25, // Existing magazine ejection
  phase3Dur: 0.50, // New magazine retrieval
  phase4Dur: 0.40, // New magazine insertion
  phase5SeatDur: 0.30, // Magazine seating & mechanical action (compressed on tactical reload)
  phase5ReturnDur: 0.35, // Return to firing position
  tacticalMechScale: 0.28, // Tactical reload shortens the mechanical bolt-rack phase

  // Easing curve name: 'smoothstep' | 'cubicInOut' | 'quinticOut' | 'apexSnap'
  easing: 'apexSnap',

  // Normalized animation event timings (0..1)
  magDetachedNorm: 0.115,
  magRetrievedNorm: 0.34,
  magInsertedNorm: 0.675,
  ammoCommitNorm: 0.725,
  weaponReadyNorm: 0.94,

  // Sound event normalized timings (0..1)
  soundMagReleaseNorm: 0.085,
  soundMagEjectNorm: 0.125,
  soundMagRetrieveNorm: 0.31,
  soundMagInsertNorm: 0.58,
  soundMagSeatNorm: 0.69,
  soundMechActionNorm: 0.76,

  // Weapon reload pose offsets (camera-space metres & degrees relative to hipfire pose)
  weaponPosX: -0.16,
  weaponPosY: 0.078,
  weaponPosZ: -0.18,
  weaponRotX: -14.0,  // Pitch down slightly relative to hipfire so side & mag well face player
  weaponRotY: 28.0,   // Yaw inward toward screen center
  weaponRotZ: 17.0,   // Tilt inward (~15-25 deg)

  // Secondary micro-motion on magazine seat & mechanical rack
  seatBumpPosY: 0.022,
  seatBumpPosZ: 0.015,
  seatBumpRotX: 5.0,
  seatBumpRotZ: -4.0,
  mechRackPullDist: 0.09,
  mechRackBumpZ: 0.020,
  mechRackTiltZ: -5.0,

  // Magazine ejection trajectory (root-space velocity & angular spin)
  magEjectVelX: -0.20,
  magEjectVelY: -0.42,
  magEjectVelZ: 0.05,
  magEjectGravity: 2.8,
  magEjectSpinX: 140,
  magEjectSpinY: -80,
  magEjectSpinZ: 190,

  // Magazine retrieval & insertion offsets (root space for retrieval, gun space for insertion)
  magRetrieveX: -0.34,
  magRetrieveY: -0.18,
  magRetrieveZ: -0.02,
  magInsertEntryX: 0.0,
  magInsertEntryY: -0.13,
  magInsertEntryZ: 0.022,
  magHoldRotX: -12,
  magHoldRotY: 18,
  magHoldRotZ: -8,

  // Hand & shoulder tuning offsets (root space)
  rightHandOffX: 0.0,
  rightHandOffY: 0.0,
  rightHandOffZ: 0.0,
  leftSupportOffX: 0.0,
  leftSupportOffY: 0.0,
  leftSupportOffZ: 0.0,
  leftRetrieveX: -0.34,
  leftRetrieveY: -0.22,
  leftRetrieveZ: -0.02,
  leftMagGripOffX: -0.020,
  leftMagGripOffY: -0.012,
  leftMagGripOffZ: 0.010,
  leftMagGripRotX: 12,
  leftMagGripRotY: -68,
  leftMagGripRotZ: 18,
  leftShoulderX: -0.46,
  leftShoulderY: -0.16,
  leftShoulderZ: 0.28,
  rightShoulderX: 0.06,
  rightShoulderY: -0.18,
  rightShoulderZ: 0.34,
});

export const WEAPON_RELOAD_OVERRIDES = Object.freeze({
  viper9: {
    totalDuration: 1.75,
    tacticalDuration: 1.42,
    emptyDuration: 1.88,
    weaponPosX: -0.155,
    weaponPosY: 0.078,
    weaponPosZ: -0.17,
    weaponRotX: -14.0,
    weaponRotY: 26.0,
    weaponRotZ: 17.0,
    mechRackPullDist: 0.075,
    magType: 'smg',
  },
  pulse30: {
    totalDuration: 2.00,
    tacticalDuration: 1.60,
    emptyDuration: 2.15,
    weaponPosX: -0.16,
    weaponPosY: 0.078,
    weaponPosZ: -0.18,
    weaponRotX: -14.0,
    weaponRotY: 28.0,
    weaponRotZ: 17.0,
    mechRackPullDist: 0.09,
    magType: 'rifle',
  },
  anvil47: {
    totalDuration: 2.20,
    tacticalDuration: 1.78,
    emptyDuration: 2.38,
    weaponPosX: -0.17,
    weaponPosY: 0.074,
    weaponPosZ: -0.19,
    weaponRotX: -12.0,
    weaponRotY: 29.0,
    weaponRotZ: 19.0,
    seatBumpPosY: 0.024,
    seatBumpRotX: 5.5,
    mechRackPullDist: 0.105,
    magType: 'heavy',
  },
  stalker5: {
    totalDuration: 1.95,
    tacticalDuration: 1.56,
    emptyDuration: 2.08,
    weaponPosX: -0.16,
    weaponPosY: 0.078,
    weaponPosZ: -0.175,
    weaponRotX: -14.0,
    weaponRotY: 27.0,
    weaponRotZ: 17.5,
    mechRackPullDist: 0.08,
    magType: 'pdw',
  },
  hawk45: {
    totalDuration: 2.10,
    tacticalDuration: 1.72,
    emptyDuration: 2.24,
    weaponPosX: -0.15,
    weaponPosY: 0.082,
    weaponPosZ: -0.16,
    weaponRotX: -12.0,
    weaponRotY: 28.0,
    weaponRotZ: 21.0,
    mechRackPullDist: 0.06,
    magType: 'revolver',
  },
  shatter11: {
    totalDuration: 2.45,
    tacticalDuration: 1.96,
    emptyDuration: 2.60,
    weaponPosX: -0.17,
    weaponPosY: 0.074,
    weaponPosZ: -0.19,
    weaponRotX: -12.0,
    weaponRotY: 28.0,
    weaponRotZ: 18.0,
    seatBumpPosY: 0.025,
    mechRackPullDist: 0.11,
    magType: 'shotgun',
  },
});

export function createReloadConfig(weaponId = 'pulse30') {
  return {
    ...RELOAD_DEFAULTS,
    ...(WEAPON_RELOAD_OVERRIDES[weaponId] || {}),
  };
}

export function getReloadDuration(cfg, variant = 'empty') {
  const base = variant === 'tactical'
    ? (cfg.tacticalDuration ?? cfg.totalDuration * 0.8)
    : (cfg.emptyDuration ?? cfg.totalDuration);
  return Math.max(0.4, base);
}

/**
 * Computes normalized [0..1] phase boundaries and event timings from the config's phase durations.
 */
export function computeTimeline(cfg, variant = 'empty') {
  const p1 = Math.max(0.02, cfg.phase1Dur);
  const p2 = Math.max(0.02, cfg.phase2Dur);
  const p3 = Math.max(0.02, cfg.phase3Dur);
  const p4 = Math.max(0.02, cfg.phase4Dur);
  const mechScale = variant === 'tactical' ? Math.max(0.1, Math.min(1, cfg.tacticalMechScale ?? 0.28)) : 1.0;
  const p5Seat = Math.max(0.02, cfg.phase5SeatDur * mechScale);
  const p5Ret = Math.max(0.02, cfg.phase5ReturnDur);
  const sum = p1 + p2 + p3 + p4 + p5Seat + p5Ret;

  const t1 = p1 / sum;
  const t2 = (p1 + p2) / sum;
  const t3 = (p1 + p2 + p3) / sum;
  const t4 = (p1 + p2 + p3 + p4) / sum;
  const t5 = (p1 + p2 + p3 + p4 + p5Seat) / sum;

  // Map ammo commit and ready relative to insertion/seating unless manually overridden.
  const seatMid = t4 + (t5 - t4) * 0.22;
  const ammoCommitNorm = Math.max(t4, Math.min(0.98, Math.max(cfg.ammoCommitNorm ?? 0.725, seatMid)));
  const weaponReadyNorm = Math.max(ammoCommitNorm + 0.02, Math.min(1.0, cfg.weaponReadyNorm ?? 0.94));

  return {
    t1, // End of Phase 1 (Initiation)
    t2, // End of Phase 2 (Ejection)
    t3, // End of Phase 3 (Retrieval)
    t4, // End of Phase 4 (Insertion)
    t5, // End of Phase 5a (Seating + mechanical)
    t6: 1.0, // End of Phase 5b (Return to hipfire)
    duration: getReloadDuration(cfg, variant),
    events: {
      magDetached: Math.min(t2 - 0.01, Math.max(t1 * 0.9, cfg.magDetachedNorm ?? t1)),
      magRetrieved: Math.max(t2, Math.min(t3, cfg.magRetrievedNorm ?? (t2 + (t3 - t2) * 0.45))),
      magInserted: Math.max(t3 + 0.02, Math.min(t4 + 0.01, cfg.magInsertedNorm ?? t4)),
      ammoCommitted: ammoCommitNorm,
      weaponReady: weaponReadyNorm,
    },
    sounds: {
      magRelease: Math.max(0.02, Math.min(t1, cfg.soundMagReleaseNorm ?? t1 * 0.85)),
      magEject: Math.max(t1, Math.min(t2, cfg.soundMagEjectNorm ?? t1 + (t2 - t1) * 0.15)),
      magRetrieve: Math.max(t2, Math.min(t3, cfg.soundMagRetrieveNorm ?? t2 + (t3 - t2) * 0.35)),
      magInsert: Math.max(t3, Math.min(t4, cfg.soundMagInsertNorm ?? t3 + (t4 - t3) * 0.52)),
      magSeat: Math.max(t4 * 0.98, Math.min(t5, cfg.soundMagSeatNorm ?? t4 + (t5 - t4) * 0.12)),
      mechAction: variant === 'empty'
        ? Math.max(t4 + 0.04, Math.min(t5, cfg.soundMechActionNorm ?? t4 + (t5 - t4) * 0.55))
        : null,
    },
  };
}

export function applyEasing(u, mode = 'apexSnap') {
  const t = Math.max(0, Math.min(1, u));
  switch (mode) {
    case 'cubicInOut':
      return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    case 'quinticOut':
      return 1 - Math.pow(1 - t, 5);
    case 'apexSnap': {
      // Quick, controlled acceleration with crisp deceleration settle.
      const s = t * t * (3 - 2 * t);
      return s * 0.35 + (1 - Math.pow(1 - t, 3)) * 0.65;
    }
    case 'smoothstep':
    default:
      return t * t * (3 - 2 * t);
  }
}

export function remap(t, a, b) {
  if (b <= a) return t >= b ? 1 : 0;
  return Math.max(0, Math.min(1, (t - a) / (b - a)));
}

/**
 * Editable fields for the Developer Animation Editor in ViewmodelDevPanel.
 */
export const RELOAD_EDITOR_FIELDS = [
  ['totalDuration', 'Base reload dur (s)', [0.8, 3.5, 0.01]],
  ['tacticalDuration', 'Tactical reload (s)', [0.6, 3.2, 0.01]],
  ['emptyDuration', 'Empty reload (s)', [0.8, 3.8, 0.01]],
  ['easing', 'Easing curve', ['select', 'apexSnap', 'smoothstep', 'cubicInOut', 'quinticOut']],

  ['phase1Dur', 'P1 Initiation (s)', [0.05, 0.6, 0.005]],
  ['phase2Dur', 'P2 Mag Eject (s)', [0.05, 0.6, 0.005]],
  ['phase3Dur', 'P3 Mag Retrieve (s)', [0.1, 1.0, 0.01]],
  ['phase4Dur', 'P4 Mag Insert (s)', [0.1, 0.8, 0.01]],
  ['phase5SeatDur', 'P5a Seat & Mech (s)', [0.05, 0.7, 0.005]],
  ['phase5ReturnDur', 'P5b Return Pose (s)', [0.1, 0.7, 0.005]],
  ['tacticalMechScale', 'Tactical mech scale', [0.1, 1.0, 0.02]],

  ['ammoCommitNorm', 'Ammo commit (norm)', [0.4, 0.95, 0.005]],
  ['weaponReadyNorm', 'Weapon ready (norm)', [0.7, 1.0, 0.005]],

  ['weaponPosX', 'Weapon pos X', [-0.35, 0.25, 0.005]],
  ['weaponPosY', 'Weapon pos Y', [-0.25, 0.15, 0.005]],
  ['weaponPosZ', 'Weapon pos Z', [-0.25, 0.25, 0.005]],
  ['weaponRotX', 'Weapon pitch X (deg)', [-45, 45, 0.5]],
  ['weaponRotY', 'Weapon yaw Y (deg)', [-45, 45, 0.5]],
  ['weaponRotZ', 'Weapon tilt Z (deg)', [-45, 45, 0.5]],
  ['seatBumpPosY', 'Seat bump Y', [0, 0.05, 0.001]],
  ['seatBumpRotX', 'Seat bump pitch', [-10, 10, 0.25]],
  ['mechRackPullDist', 'Bolt rack dist', [0.02, 0.18, 0.005]],

  ['magEjectVelX', 'Mag eject vel X', [-0.6, 0.6, 0.01]],
  ['magEjectVelY', 'Mag eject vel Y', [-1.8, -0.2, 0.02]],
  ['magEjectVelZ', 'Mag eject vel Z', [-0.5, 0.5, 0.01]],
  ['magEjectSpinZ', 'Mag eject spin Z', [-360, 360, 5]],
  ['magRetrieveX', 'Mag retrieve X', [-0.5, 0.2, 0.005]],
  ['magRetrieveY', 'Mag retrieve Y', [-0.9, -0.2, 0.005]],
  ['magRetrieveZ', 'Mag retrieve Z', [-0.6, 0.0, 0.005]],
  ['magInsertEntryY', 'Mag entry Y offset', [-0.28, -0.04, 0.005]],
  ['magInsertEntryZ', 'Mag entry Z offset', [-0.08, 0.08, 0.002]],
  ['magHoldRotX', 'Mag hold rot X', [-60, 60, 1]],
  ['magHoldRotY', 'Mag hold rot Y', [-60, 60, 1]],
  ['magHoldRotZ', 'Mag hold rot Z', [-60, 60, 1]],

  ['leftRetrieveX', 'L hand retrieve X', [-0.5, 0.2, 0.005]],
  ['leftRetrieveY', 'L hand retrieve Y', [-0.9, -0.2, 0.005]],
  ['leftRetrieveZ', 'L hand retrieve Z', [-0.6, 0.0, 0.005]],
  ['leftMagGripOffX', 'L mag grip off X', [-0.08, 0.08, 0.002]],
  ['leftMagGripOffY', 'L mag grip off Y', [-0.08, 0.08, 0.002]],
  ['leftMagGripOffZ', 'L mag grip off Z', [-0.08, 0.08, 0.002]],
  ['leftMagGripRotX', 'L mag grip rot X', [-90, 90, 1]],
  ['leftMagGripRotY', 'L mag grip rot Y', [-120, 120, 1]],
  ['leftMagGripRotZ', 'L mag grip rot Z', [-90, 90, 1]],
  ['leftSupportOffX', 'L support off X', [-0.08, 0.08, 0.002]],
  ['leftSupportOffY', 'L support off Y', [-0.08, 0.08, 0.002]],
  ['leftSupportOffZ', 'L support off Z', [-0.08, 0.08, 0.002]],
  ['rightHandOffX', 'R grip off X', [-0.08, 0.08, 0.002]],
  ['rightHandOffY', 'R grip off Y', [-0.08, 0.08, 0.002]],
  ['rightHandOffZ', 'R grip off Z', [-0.08, 0.08, 0.002]],
];
