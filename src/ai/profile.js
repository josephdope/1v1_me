import { WEAPONS, WEAPON_LIST, normalizeWeaponId } from '../sim/constants.js';

/**
 * Persistent "Player DNA" Style Profile with Multi-Bot Registration & Gradual Training.
 *
 * Newly registered bots start VERY BAD (slow 680ms reaction, wide 13.5 deg spray,
 * sluggish turning, minimal strafing, zero slide/crouch/wall-bounce tech).
 * Every 1v1 round you play against your bot increases its `syncLevel` (0% -> 100%)
 * and smoothly interpolates its skills from Rookie Baseline toward your observed playstyle!
 */

const ROSTER_STORAGE_KEY = 'echo_1v1_registered_bots_v2';
const ACTIVE_BOT_KEY = 'echo_1v1_active_bot_id_v2';
const LEGACY_PROFILE_KEY = 'echo_1v1_bot_dna_v1';

// Intentionally weak "freshly registered rookie" stats so players clearly feel growth over time
export const ROOKIE_STATS = {
  reactionTime: 0.68,       // Very slow 680ms reaction to spot target
  trackingErrorDeg: 13.5,   // Very wide spray sway — misses most shots at first
  flickSpeedDeg: 90,        // Sluggish aim turn rate
  headshotBias: 0.02,       // Almost never aims at head
  adsCloseRate: 0.12,
  adsMidRate: 0.25,

  strafeSwitchHz: 0.38,     // Slow predictable drift
  mirrorBias: 0.50,
  strafeLeftRatio: 0.50,    // Neutral 50/50 left-right before learning player's favored direction
  stationaryFireRate: 0.45, // Rookies hesitate/plant feet while shooting
  crouchFireRate: 0.0,      // Never crouch-strafes at first
  crouchSwitchHz: 0.4,      // Slow crouch toggle
  slideJumpRate: 0.0,       // No movement tech at first
  wallBounceRate: 0.0,
  combatJumpRate: 0.02,

  preferredRange: 17.0,
  coverUsage: 0.08,         // Stands in the open at first
  aggressionOnCrack: 0.15,  // Passive when you're cracked
  retreatOnCracked: 0.10,   // Doesn't disengage when cracked
  healTendency: 0.04,       // Rarely uses shield cells
  swapOnEmptyRate: 0.05,    // Rookies forget to swap to secondary
};

export function computeSyncLevel(roundsLearned) {
  if (!roundsLearned || roundsLearned <= 0) return 0;
  // Skill sync (aim/reaction): R1=23%, R2=41%, R3=55%, R5=73%, R8=88%, R12=96%
  return Math.min(1, 1 - Math.exp(-roundsLearned / 3.8));
}

export function computeBehaviorSync(roundsLearned) {
  if (!roundsLearned || roundsLearned <= 0) return 0;
  // Behavioral mimicry syncs faster so you FEEL your bot adopting your habits right away!
  // R1=37%, R2=60%, R3=74%, R4=84%, R6=93%
  return Math.min(1, 1 - Math.exp(-roundsLearned / 2.2));
}

export function getSyncStageLabel(syncLevel) {
  if (syncLevel <= 0.01) return 'ROOKIE';
  if (syncLevel < 0.30) return 'NOVICE';
  if (syncLevel < 0.55) return 'LEARNING';
  if (syncLevel < 0.80) return 'ADAPTING';
  return 'MIRROR';
}

export function createBaselineProfile(botName = 'ECHO-ROOKIE', trainerName = 'You') {
  return {
    id: `bot_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    botName,
    trainerName,
    registeredAt: Date.now(),

    generation: 1,
    roundsLearned: 0,
    syncLevel: 0,
    behaviorSync: 0,
    playerWins: 0,
    botWins: 0,

    // Active bot parameters (start at ROOKIE_STATS and gradually approach targetDNA as sync grows)
    ...ROOKIE_STATS,
    preferredWeapon: 'viper9',
    secondaryWeapon: 'pulse30',
    openingStyle: 'strafe_peek',

    // Estimated human playstyle ("what the bot is gradually learning to copy")
    targetDNA: {
      reactionTime: 0.28,
      trackingErrorDeg: 4.5,
      flickSpeedDeg: 260,
      headshotBias: 0.16,
      adsCloseRate: 0.35,
      adsMidRate: 0.72,
      strafeSwitchHz: 1.5,
      mirrorBias: 0.50,
      strafeLeftRatio: 0.50,
      stationaryFireRate: 0.22,
      crouchFireRate: 0.12,
      crouchSwitchHz: 1.0,
      slideJumpRate: 0.20,
      wallBounceRate: 0.05,
      combatJumpRate: 0.12,
      preferredRange: 13.0,
      coverUsage: 0.30,
      aggressionOnCrack: 0.55,
      retreatOnCracked: 0.45,
      healTendency: 0.25,
      swapOnEmptyRate: 0.25,
    },

    // Recorded micro-strafe clips from actual player duels
    strafeClips: [],

    lastInsights: [
      'Newly registered Rookie Bot (0% Sync) — slow aim, wide spray, zero movement tech. Play 1v1 rounds to train it to play like you!',
    ],
  };
}

/**
 * Load all user-registered bots (migrating any legacy single profile seamlessly).
 */
export function loadRegisteredBots(defaultTrainerName = 'You') {
  try {
    const raw = localStorage.getItem(ROSTER_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        let migratedId = false;
        const bots = parsed.map((b) => {
          const h = hydrateProfile(b);
          // Migrate legacy non-unique 'local_user' ID so players never collide on the global leaderboard
          if (h.id === 'local_user') {
            h.id = `bot_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
            migratedId = true;
          }
          return h;
        });
        if (migratedId) {
          saveRegisteredBots(bots);
          if (getActiveBotId() === 'local_user') setActiveBotId(bots[0].id);
        }
        return bots;
      }
    }
  } catch {}

  // Check if user had a legacy v1 profile — migrate it as their first registered bot
  try {
    const legacyRaw = localStorage.getItem(LEGACY_PROFILE_KEY);
    if (legacyRaw) {
      const leg = JSON.parse(legacyRaw);
      const short = (defaultTrainerName || 'YOU').toUpperCase().slice(0, 10);
      const freshId = `bot_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      const migrated = hydrateProfile({
        ...createBaselineProfile(`ECHO-${short}`, defaultTrainerName || 'You'),
        ...leg,
        id: freshId,
      });
      saveRegisteredBots([migrated]);
      setActiveBotId(freshId);
      return [migrated];
    }
  } catch {}

  const short = (defaultTrainerName || 'YOU').toUpperCase().slice(0, 10);
  const starter = createBaselineProfile(`ECHO-${short}`, defaultTrainerName || 'You');
  saveRegisteredBots([starter]);
  setActiveBotId(starter.id);
  return [starter];
}

function hydrateProfile(raw) {
  const base = createBaselineProfile(raw.botName || 'ECHO-BOT', raw.trainerName || 'You');
  const merged = {
    ...base,
    ...raw,
    targetDNA: { ...base.targetDNA, ...(raw.targetDNA || {}) },
  };
  merged.preferredWeapon = normalizeWeaponId(merged.preferredWeapon);
  merged.secondaryWeapon = normalizeWeaponId(merged.secondaryWeapon || (merged.preferredWeapon === 'viper9' ? 'pulse30' : 'viper9'));
  merged.syncLevel = computeSyncLevel(merged.roundsLearned || 0);
  merged.behaviorSync = computeBehaviorSync(merged.roundsLearned || 0);
  return merged;
}

export function saveRegisteredBots(bots) {
  try {
    localStorage.setItem(ROSTER_STORAGE_KEY, JSON.stringify(bots));
  } catch {}
}

export function getActiveBotId() {
  try {
    return localStorage.getItem(ACTIVE_BOT_KEY) || null;
  } catch {
    return null;
  }
}

export function setActiveBotId(id) {
  try {
    localStorage.setItem(ACTIVE_BOT_KEY, id);
  } catch {}
}

// Backwards-compatible helpers
export function loadProfile() {
  const bots = loadRegisteredBots();
  const activeId = getActiveBotId();
  return bots.find((b) => b.id === activeId) || bots[0];
}

export function saveProfile(profile) {
  const bots = loadRegisteredBots();
  const idx = bots.findIndex((b) => b.id === profile.id);
  if (idx >= 0) bots[idx] = profile;
  else bots.push(profile);
  saveRegisteredBots(bots);
}

export function resetProfileStorage(profileToReset = null) {
  const name = profileToReset?.botName || 'ECHO-YOU';
  const trainer = profileToReset?.trainerName || 'You';
  const fresh = createBaselineProfile(name, trainer);
  if (profileToReset?.id) fresh.id = profileToReset.id;
  saveProfile(fresh);
  return fresh;
}

/**
 * Update the Bot's Player DNA from a completed round's telemetry.
 * 1. Updates `targetDNA` (our estimate of how the human actually plays).
 * 2. Advances `syncLevel` gradually from 0% -> 100% over ~10-15 rounds.
 * 3. Interpolates the bot's active stats between ROOKIE_STATS and targetDNA using `syncLevel`!
 */
export function updateProfileFromRound(profile, metrics, playerWon) {
  const prev = { ...profile };
  const prevSyncPct = Math.round((profile.syncLevel || 0) * 100);

  profile.roundsLearned = (profile.roundsLearned || 0) + 1;
  profile.generation = profile.roundsLearned + 1;
  if (playerWon) profile.playerWins = (profile.playerWins || 0) + 1;
  else profile.botWins = (profile.botWins || 0) + 1;

  if (!profile.targetDNA) {
    profile.targetDNA = { ...createBaselineProfile().targetDNA };
  }

  // Step 1: Update targetDNA (accurate estimate of the trainer's playstyle)
  // On Round 1, snap strongly (0.88) to the player's actual observed behavior so defaults never drown out real habits!
  const obsAlpha = profile.roundsLearned === 1 ? 0.88 : Math.max(0.32, 0.80 / Math.sqrt(profile.roundsLearned));
  const blendTarget = (key, observed, min, max, customAlpha = obsAlpha) => {
    if (observed === null || observed === undefined || Number.isNaN(observed)) return;
    const clamped = Math.max(min, Math.min(max, observed));
    profile.targetDNA[key] = profile.targetDNA[key] * (1 - customAlpha) + clamped * customAlpha;
  };

  blendTarget('reactionTime', metrics.avgReaction, 0.11, 0.46);
  if (metrics.avgTrackErrDeg !== null) {
    let targetErr = metrics.avgTrackErrDeg * 0.78;
    if (metrics.accuracy !== null) {
      const accBasedErr = clamp(7.8 - metrics.accuracy * 11.5, 1.0, 8.8);
      targetErr = targetErr * 0.5 + accBasedErr * 0.5;
    }
    blendTarget('trackingErrorDeg', targetErr, 1.0, 8.8);
  }
  blendTarget('flickSpeedDeg', metrics.avgFlickSpeed ? metrics.avgFlickSpeed * 1.1 : null, 150, 580);
  blendTarget('headshotBias', metrics.headshotRate, 0.04, 0.62);
  blendTarget('adsCloseRate', metrics.adsCloseRate, 0.02, 0.96);
  blendTarget('adsMidRate', metrics.adsMidRate, 0.10, 0.98);

  blendTarget('strafeSwitchHz', metrics.strafeSwitchHz, 0.35, 4.2);
  blendTarget('mirrorBias', metrics.mirrorBias, 0.06, 0.94);
  blendTarget('strafeLeftRatio', metrics.strafeLeftRatio, 0.10, 0.90);
  blendTarget('stationaryFireRate', metrics.stationaryFireRate, 0.0, 0.92);
  blendTarget('crouchFireRate', metrics.crouchFireRate, 0.0, 0.88);
  blendTarget('crouchSwitchHz', metrics.crouchSwitchHz, 0.0, 4.5);
  blendTarget('slideJumpRate', metrics.slideJumpRate, 0.0, 0.95);
  blendTarget('wallBounceRate', metrics.wallBounceRate, 0.0, 0.90);
  blendTarget('combatJumpRate', metrics.combatJumpRate, 0.0, 0.85);

  blendTarget('preferredRange', metrics.preferredRange, 5.5, 24.0);
  blendTarget('coverUsage', metrics.coverUsage, 0.05, 0.82);
  blendTarget('aggressionOnCrack', metrics.aggressionOnCrack, 0.12, 0.95);
  blendTarget('retreatOnCracked', metrics.retreatOnCracked, 0.10, 0.92);
  blendTarget('swapOnEmptyRate', metrics.swapOnEmptyRate, 0.0, 0.95);
  if (metrics.healsAttempted > 0) {
    blendTarget('healTendency', Math.min(0.92, 0.48 + metrics.healsAttempted * 0.25), 0.1, 0.92);
  } else {
    blendTarget('healTendency', 0.12, 0.06, 0.92, obsAlpha * 0.45);
  }
  if (metrics.openingStyle) {
    profile.openingStyle = metrics.openingStyle;
  }

  // Step 2: Advance dual sync curves:
  //   - syncLevel: gradual aim & reaction progression from Rookie -> your skill
  //   - behaviorSync: faster habit & style cloning so you FEEL it mimicking you right from Round 2!
  const sync = computeSyncLevel(profile.roundsLearned);
  const behSync = computeBehaviorSync(profile.roundsLearned);
  profile.syncLevel = sync;
  profile.behaviorSync = behSync;

  // Step 3: Interpolate active bot skills from ROOKIE_STATS -> targetDNA
  const SKILL_KEYS = new Set(['reactionTime', 'trackingErrorDeg', 'flickSpeedDeg', 'headshotBias']);
  for (const key of Object.keys(ROOKIE_STATS)) {
    const startVal = ROOKIE_STATS[key];
    const goalVal = profile.targetDNA[key];
    const w = SKILL_KEYS.has(key) ? sync : behSync;
    profile[key] = startVal + (goalVal - startVal) * w;
  }

  // Adopt trainer's full 2-weapon loadout immediately after Round 1
  if (metrics.preferredWeapon && profile.roundsLearned >= 1) {
    profile.preferredWeapon = normalizeWeaponId(metrics.preferredWeapon);
  }
  if (metrics.secondaryWeapon && profile.roundsLearned >= 1) {
    profile.secondaryWeapon = normalizeWeaponId(metrics.secondaryWeapon);
  }

  // Store context-tagged player behavioral clips (FIFO bank of up to 24)
  if (metrics.recordedClips && metrics.recordedClips.length > 0) {
    profile.strafeClips = [...(profile.strafeClips || []), ...metrics.recordedClips].slice(-24);
  }

  const newSyncPct = Math.round(sync * 100);
  const insights = buildInsights(prev, profile, metrics, prevSyncPct, newSyncPct);
  profile.lastInsights = insights;
  saveProfile(profile);
  return insights;
}

function buildInsights(prev, curr, m, prevSyncPct, newSyncPct) {
  const notes = [];
  const stage = getSyncStageLabel(curr.syncLevel);

  const behPct = Math.round((curr.behaviorSync ?? curr.syncLevel ?? 0) * 100);
  notes.push(
    `Skill Sync ${prevSyncPct}% → ${newSyncPct}% (${stage}) · Habit Mimicry ${behPct}% — ${curr.botName || 'Echo Bot'} is cloning your playstyle.`
  );

  // Aim progress
  const prevErr = (prev.trackingErrorDeg || 13.5).toFixed(1);
  const currErr = (curr.trackingErrorDeg || 10.0).toFixed(1);
  const reactMs = Math.round(curr.reactionTime * 1000);
  if (m.shotsFired >= 4 && m.accuracy !== null) {
    notes.push(
      `Aim tightened (${prevErr}° → ${currErr}° spray, ${reactMs}ms reaction) working toward your ${Math.round(m.accuracy * 100)}% accuracy.`
    );
  } else {
    notes.push(`Improved target acquisition to ${reactMs}ms reaction & ${currErr}° tracking spread.`);
  }

  // Concrete copied movement & directional habits
  const clipCount = m.recordedClips?.length || 0;
  const clipNote = clipCount > 0 ? ` + banked ${clipCount} combat clip${clipCount > 1 ? 's' : ''}` : '';
  const lrPct = Math.round((curr.strafeLeftRatio ?? 0.5) * 100);
  const dirLabel = lrPct >= 58 ? `${lrPct}% left-strafe bias` : lrPct <= 42 ? `${100 - lrPct}% right-strafe bias` : 'balanced L/R strafe';
  const crouchPart = (curr.crouchFireRate || 0) >= 0.15
    ? `, ${Math.round(curr.crouchFireRate * 100)}% crouch-fire (${(curr.crouchSwitchHz || 0.8).toFixed(1)} Hz)`
    : (curr.stationaryFireRate || 0) >= 0.55
      ? `, ${Math.round(curr.stationaryFireRate * 100)}% stationary firing`
      : '';
  notes.push(`Copied ${dirLabel} (${curr.strafeSwitchHz.toFixed(1)} Hz)${crouchPart}${clipNote}.`);

  // Opening style, loadout & weapon-swap habit
  const openMap = {
    slide_rush: 'opening slide-rush',
    aggressive_push: 'aggressive opening push',
    flank_left: 'left-flank opener',
    flank_right: 'right-flank opener',
    hold_cover: 'cover-hold opener',
    strafe_peek: 'strafe-peek opener',
  };
  const openLbl = openMap[curr.openingStyle] || 'strafe-peek opener';
  const w1 = WEAPONS[normalizeWeaponId(curr.preferredWeapon)]?.shortName || 'VIPER-9';
  const w2 = WEAPONS[normalizeWeaponId(curr.secondaryWeapon)]?.shortName || 'PULSE-30';
  const swapTxt = (curr.swapOnEmptyRate || 0) >= 0.40 ? ' · swaps gun on empty' : '';
  notes.push(`Equipped ${w1} + ${w2}${swapTxt} & mirrors your ${openLbl} (${curr.preferredRange.toFixed(0)}m range).`);

  return notes.slice(0, 4);
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

export function getPracticeTierLabel(skillPct) {
  const s = Math.max(0, Math.min(100, Math.round(Number(skillPct) || 0)));
  if (s < 15) return 'ROOKIE';
  if (s < 30) return 'BRONZE';
  if (s < 45) return 'SILVER';
  if (s < 60) return 'GOLD';
  if (s < 70) return 'PLATINUM';
  if (s < 80) return 'DIAMOND';
  if (s < 90) return 'MASTER';
  if (s < 95) return 'PREDATOR';
  return 'APEX GOD';
}

/**
 * Piecewise linear helper over [skillPct, value] keyframes for crisp difficulty shaping
 * (gentle 0..65%, sharp competitive jump at 70%+, near-unbeatable 95..100%).
 */
function sampleCurve(s, points) {
  if (s <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [x0, y0] = points[i - 1];
    const [x1, y1] = points[i];
    if (s <= x1) {
      const f = (s - x0) / Math.max(1e-6, x1 - x0);
      return y0 + (y1 - y0) * f;
    }
  }
  return points[points.length - 1][1];
}

/**
 * Generate a standalone Practice Bot profile from a 0..100 skill slider.
 * Scales aim precision, predictive lock, reaction time, flick speed, headshot bias,
 * strafe cadence, anti-mirror dodging, crouch-strafing, slide-jumping, wall-bouncing, and tactical IQ.
 */
export function createPracticeBotProfile(skillPct = 50, weaponChoice = 'random') {
  const s = Math.max(0, Math.min(100, Number(skillPct) || 0));
  const t = s / 100;
  const tier = getPracticeTierLabel(s);
  const chosenWeapon = weaponChoice === 'random'
    ? WEAPON_LIST[Math.floor(Math.random() * WEAPON_LIST.length)]
    : normalizeWeaponId(weaponChoice);

  return {
    ...createBaselineProfile(`PRACTICE-${tier}`, 'Practice'),
    id: 'practice_bot',
    isPractice: true,
    skillPct: Math.round(s),
    tierLabel: tier,
    generation: Math.max(1, Math.round(1 + t * 19)),
    roundsLearned: Math.round(t * 20),
    syncLevel: Math.min(1, sampleCurve(s, [[0, 0], [50, 0.52], [70, 0.80], [95, 0.98], [100, 1.0]])),

    // Aiming skill scaling (70%+ is sharp Diamond/Master; 95-100% is near-unbeatable laser beam)
    reactionTime: sampleCurve(s, [[0, 0.65], [40, 0.38], [60, 0.24], [70, 0.14], [85, 0.09], [95, 0.055], [100, 0.038]]),
    trackingErrorDeg: sampleCurve(s, [[0, 13.0], [40, 6.8], [60, 3.6], [70, 1.35], [80, 0.78], [90, 0.42], [95, 0.22], [100, 0.08]]),
    flickSpeedDeg: sampleCurve(s, [[0, 95], [50, 310], [70, 640], [85, 920], [95, 1300], [100, 1700]]),
    headshotBias: sampleCurve(s, [[0, 0.02], [45, 0.14], [65, 0.26], [70, 0.40], [85, 0.60], [95, 0.80], [100, 0.92]]),
    aimLockBoost: sampleCurve(s, [[0, 0], [55, 0.12], [70, 0.62], [80, 0.78], [90, 0.90], [95, 0.96], [100, 1.0]]),
    adsCloseRate: sampleCurve(s, [[0, 0.12], [60, 0.35], [70, 0.62], [95, 0.88], [100, 0.94]]),
    adsMidRate: sampleCurve(s, [[0, 0.25], [50, 0.70], [70, 0.92], [100, 0.98]]),

    // Movement skill scaling (0% barely moves; 100% smooth, disciplined Apex movement)
    strafeSwitchHz: sampleCurve(s, [[0, 0.30], [25, 0.75], [50, 1.45], [70, 2.15], [85, 2.65], [95, 3.05], [100, 3.35]]),
    mirrorBias: sampleCurve(s, [[0, 0.52], [50, 0.42], [70, 0.30], [95, 0.20], [100, 0.16]]),
    crouchFireRate: sampleCurve(s, [[0, 0.0], [35, 0.06], [55, 0.18], [70, 0.34], [85, 0.46], [95, 0.56], [100, 0.62]]),
    slideJumpRate: sampleCurve(s, [[0, 0.0], [35, 0.04], [55, 0.18], [70, 0.42], [85, 0.56], [95, 0.66], [100, 0.72]]),
    wallBounceRate: sampleCurve(s, [[0, 0.0], [50, 0.04], [70, 0.26], [85, 0.42], [95, 0.55], [100, 0.62]]),
    combatJumpRate: sampleCurve(s, [[0, 0.0], [55, 0.06], [75, 0.14], [95, 0.20], [100, 0.22]]),

    // Tactical IQ scaling
    preferredRange: sampleCurve(s, [[0, 15.8], [50, 12.6], [70, 11.2], [95, 10.2], [100, 9.8]]),
    coverUsage: sampleCurve(s, [[0, 0.08], [50, 0.24], [70, 0.38], [95, 0.48], [100, 0.52]]),
    aggressionOnCrack: sampleCurve(s, [[0, 0.16], [50, 0.55], [70, 0.80], [95, 0.94], [100, 0.98]]),
    retreatOnCracked: sampleCurve(s, [[0, 0.10], [50, 0.42], [70, 0.68], [95, 0.84], [100, 0.90]]),
    healTendency: sampleCurve(s, [[0, 0.04], [50, 0.28], [70, 0.52], [95, 0.74], [100, 0.82]]),
    preferredWeapon: chosenWeapon,
    strafeClips: [],
  };
}

export function packProfileForSync(p) {
  return {
    botName: p.botName || 'ECHO-BOT',
    trainerName: p.trainerName || 'Player',
    generation: p.generation || 1,
    roundsLearned: p.roundsLearned || 0,
    syncLevel: p.syncLevel ?? 0,
    behaviorSync: p.behaviorSync ?? p.syncLevel ?? 0,
    reactionTime: p.reactionTime,
    trackingErrorDeg: p.trackingErrorDeg,
    flickSpeedDeg: p.flickSpeedDeg,
    headshotBias: p.headshotBias,
    adsCloseRate: p.adsCloseRate,
    adsMidRate: p.adsMidRate,
    strafeSwitchHz: p.strafeSwitchHz,
    mirrorBias: p.mirrorBias,
    strafeLeftRatio: p.strafeLeftRatio ?? 0.5,
    stationaryFireRate: p.stationaryFireRate ?? 0.22,
    crouchFireRate: p.crouchFireRate,
    crouchSwitchHz: p.crouchSwitchHz ?? 0.9,
    slideJumpRate: p.slideJumpRate,
    wallBounceRate: p.wallBounceRate,
    combatJumpRate: p.combatJumpRate,
    preferredRange: p.preferredRange,
    coverUsage: p.coverUsage,
    aggressionOnCrack: p.aggressionOnCrack,
    retreatOnCracked: p.retreatOnCracked,
    healTendency: p.healTendency,
    swapOnEmptyRate: p.swapOnEmptyRate ?? 0.2,
    openingStyle: p.openingStyle || 'strafe_peek',
    preferredWeapon: normalizeWeaponId(p.preferredWeapon),
    secondaryWeapon: normalizeWeaponId(p.secondaryWeapon || 'pulse30'),
    strafeClips: (p.strafeClips || []).slice(-8),
  };
}
