import { WEAPONS, normalizeWeaponId } from '../sim/constants.js';

/**
 * Persistent "Player DNA" Style Profile.
 * Starts from a neutral Generation 1 baseline and adapts after every round
 * using adaptive EMA updates + a bank of your recorded micro-strafe clips.
 */

const STORAGE_KEY = 'apex_1v1_bot_dna_v1';

export function createBaselineProfile() {
  return {
    generation: 1,
    roundsLearned: 0,
    playerWins: 0,
    botWins: 0,

    // Aim DNA
    reactionTime: 0.27,       // seconds before firing on new LOS (0.12..0.48)
    trackingErrorDeg: 4.8,    // degrees average aim wobble (1.1..9.5)
    flickSpeedDeg: 260,       // deg/sec angular turn cap (130..560)
    headshotBias: 0.16,       // probability of aiming at head vs upper chest (0.04..0.52)
    adsCloseRate: 0.35,       // ADS probability < 11.5m
    adsMidRate: 0.78,         // ADS probability >= 11.5m

    // Movement & Strafe DNA
    strafeSwitchHz: 1.5,      // direction changes per second (0.5..3.8)
    mirrorBias: 0.50,         // 0 = pure anti-mirror, 1 = pure mirror
    crouchFireRate: 0.12,     // crouch-spam probability while firing (0..0.75)
    slideJumpRate: 0.22,      // tendency to slide-jump into peeks/flanks (0..1)
    wallBounceRate: 0.05,     // tendency to wall-bounce near monoliths (0..1)
    combatJumpRate: 0.14,     // jump frequency in gunfights (0..0.8)

    // Tactical DNA
    preferredRange: 13.5,     // meters (5.5..22)
    coverUsage: 0.32,         // 0..0.8
    aggressionOnCrack: 0.55,  // 0..1 push urge when opponent shield breaks
    retreatOnCracked: 0.45,   // 0..1 disengage urge when own shield breaks
    healTendency: 0.28,       // 0..0.9
    preferredWeapon: 'viper9',

    // Recorded micro-strafe clips from actual player duels
    strafeClips: [],

    // Most recent round adaptation notes
    lastInsights: [
      'Generation 1 baseline active — play Round 1 so I can study your aim, strafe, and movement.',
    ],
  };
}

export function loadProfile() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createBaselineProfile();
    const parsed = JSON.parse(raw);
    const merged = { ...createBaselineProfile(), ...parsed };
    merged.preferredWeapon = normalizeWeaponId(merged.preferredWeapon);
    return merged;
  } catch {
    return createBaselineProfile();
  }
}

export function saveProfile(profile) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage quota errors
  }
}

export function resetProfileStorage() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore
  }
  return createBaselineProfile();
}

/**
 * Update the Bot's Player DNA profile from a completed round's telemetry.
 * Returns human-readable adaptation insights describing what the bot just learned!
 */
export function updateProfileFromRound(profile, metrics, playerWon) {
  const prev = { ...profile };
  profile.roundsLearned += 1;
  profile.generation = profile.roundsLearned + 1;
  if (playerWon) profile.playerWins += 1;
  else profile.botWins += 1;

  // Fast initial adaptation so Round 2 feels noticeably like you, then smooths out
  const alpha = profile.roundsLearned === 1 ? 0.62 : Math.max(0.28, 0.68 / Math.sqrt(profile.roundsLearned));

  const blend = (key, observed, min, max, customAlpha = alpha) => {
    if (observed === null || observed === undefined || Number.isNaN(observed)) return;
    const clamped = Math.max(min, Math.min(max, observed));
    profile[key] = profile[key] * (1 - customAlpha) + clamped * customAlpha;
  };

  // --- Aim Adaptation ---
  blend('reactionTime', metrics.avgReaction, 0.11, 0.46);
  // Derive target tracking wobble from both measured tracking error and observed hit rate
  if (metrics.avgTrackErrDeg !== null) {
    let targetErr = metrics.avgTrackErrDeg * 0.78;
    if (metrics.accuracy !== null) {
      // High accuracy players (>42%) pull bot wobble tighter; lower accuracy softens it
      const accBasedErr = clamp(7.8 - metrics.accuracy * 11.5, 1.0, 8.8);
      targetErr = targetErr * 0.5 + accBasedErr * 0.5;
    }
    blend('trackingErrorDeg', targetErr, 1.0, 8.8);
  }
  blend('flickSpeedDeg', metrics.avgFlickSpeed ? metrics.avgFlickSpeed * 1.1 : null, 150, 580);
  blend('headshotBias', metrics.headshotRate, 0.04, 0.55);
  blend('adsCloseRate', metrics.adsCloseRate, 0.05, 0.95);
  blend('adsMidRate', metrics.adsMidRate, 0.15, 0.98);

  // --- Movement & Strafe Adaptation ---
  blend('strafeSwitchHz', metrics.strafeSwitchHz, 0.45, 4.0);
  blend('mirrorBias', metrics.mirrorBias, 0.08, 0.92);
  blend('crouchFireRate', metrics.crouchFireRate, 0.0, 0.78);
  blend('slideJumpRate', metrics.slideJumpRate, 0.05, 0.95);
  blend('wallBounceRate', metrics.wallBounceRate, 0.0, 0.85);
  blend('combatJumpRate', metrics.combatJumpRate, 0.0, 0.75);

  // --- Tactical Adaptation ---
  blend('preferredRange', metrics.preferredRange, 5.5, 22.0);
  blend('coverUsage', metrics.coverUsage, 0.08, 0.78);
  blend('aggressionOnCrack', metrics.aggressionOnCrack, 0.15, 0.95);
  blend('retreatOnCracked', metrics.retreatOnCracked, 0.12, 0.92);
  if (metrics.healsAttempted > 0) {
    blend('healTendency', Math.min(0.9, 0.45 + metrics.healsAttempted * 0.25), 0.1, 0.9);
  } else {
    blend('healTendency', 0.15, 0.08, 0.9, alpha * 0.45);
  }
  if (metrics.preferredWeapon) {
    profile.preferredWeapon = normalizeWeaponId(metrics.preferredWeapon);
  }

  // Store recorded player micro-strafe clips (FIFO bank of up to 16)
  if (metrics.recordedClips && metrics.recordedClips.length > 0) {
    profile.strafeClips = [...profile.strafeClips, ...metrics.recordedClips].slice(-16);
  }

  // --- Generate Concrete Adaptation Insights ---
  const insights = buildInsights(prev, profile, metrics);
  profile.lastInsights = insights;
  saveProfile(profile);
  return insights;
}

function buildInsights(prev, curr, m) {
  const notes = [];

  // 1. Aim insight
  if (m.shotsFired >= 5 && m.accuracy !== null) {
    const accPct = Math.round(m.accuracy * 100);
    const hsPct = Math.round((curr.headshotBias) * 100);
    const dir = curr.trackingErrorDeg < prev.trackingErrorDeg - 0.18
      ? 'Tightened tracking lock'
      : curr.trackingErrorDeg > prev.trackingErrorDeg + 0.18
        ? 'Relaxed tracking spread'
        : 'Matched tracking precision';
    notes.push(`${dir} to mirror your ${accPct}% accuracy & ${hsPct}% headshot bias (${Math.round(curr.reactionTime * 1000)}ms reaction).`);
  }

  // 2. Strafe style insight
  if (m.mirrorBias !== null || m.strafeSwitchHz !== null) {
    const strafeStyle = curr.mirrorBias < 0.42
      ? `anti-mirror strafing (${Math.round((1 - curr.mirrorBias) * 100)}%)`
      : curr.mirrorBias > 0.58
        ? `mirror strafing (${Math.round(curr.mirrorBias * 100)}%)`
        : 'balanced strafing';
    const cadence = (1 / Math.max(0.5, curr.strafeSwitchHz)).toFixed(2);
    const clipCount = m.recordedClips?.length || 0;
    const clipSuffix = clipCount > 0 ? ` + cloned ${clipCount} live strafe clip${clipCount > 1 ? 's' : ''}` : '';
    notes.push(`Adopted your ${strafeStyle} at ${cadence}s switch cadence${clipSuffix}.`);
  }

  // 3. Movement tech insight (crouch-spam, slide-jump, wall-bounce)
  if (curr.crouchFireRate > 0.24 && curr.crouchFireRate >= prev.crouchFireRate) {
    notes.push(`Detected crouch-strafing during duels (${Math.round(curr.crouchFireRate * 100)}% crouch fire) — integrating into bot fights.`);
  } else if (m.wallBounceCount > 0) {
    notes.push(`Observed ${m.wallBounceCount} wall-bounce${m.wallBounceCount > 1 ? 's' : ''} — unlocking flank wall-bounce maneuvers.`);
  } else if (m.slideJumpCount >= 2 || curr.slideJumpRate > 0.45) {
    notes.push(`Matched aggressive slide-jump peeks (${Math.round(curr.slideJumpRate * 100)}% momentum tech).`);
  }

  // 4. Tactical / range insight
  const rangeLabel = curr.preferredRange < 10.5
    ? `close-quarters SMG pressure (${curr.preferredRange.toFixed(1)}m)`
    : curr.preferredRange > 15.5
      ? `mid-range cover duels (${curr.preferredRange.toFixed(1)}m)`
      : `hybrid ${curr.preferredRange.toFixed(1)}m engagement distance`;

  if (curr.aggressionOnCrack > 0.65 && m.aggressionOnCrack !== null) {
    notes.push(`Learned aggressive push on shield break + ${rangeLabel}.`);
  } else if (m.healsAttempted > 0) {
    notes.push(`Noticed mid-fight shield cell recovery — bot will disengage to heal when cracked.`);
  } else {
    const wLabel = WEAPONS[normalizeWeaponId(curr.preferredWeapon)]?.name || 'Viper-9 SMG';
    notes.push(`Calibrated spacing to your ${rangeLabel} & ${wLabel} preference.`);
  }

  return notes.slice(0, 4);
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}
