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

export const PRACTICE_STYLES = {
  balanced: {
    id: 'balanced',
    label: 'Balanced',
    shortLabel: 'BALANCED',
    weapons: WEAPON_LIST,
    desc: 'All-around Apex duelist',
  },
  aggro_close: {
    id: 'aggro_close',
    label: 'Aggressive Close-Range',
    shortLabel: 'AGGRO CLOSE',
    weapons: ['viper9', 'razorc', 'twin22', 'stalker5', 'shatter11'],
    desc: 'Relentless close-range A-D strafe rusher',
  },
  long_beamer: {
    id: 'long_beamer',
    label: 'Long-Range Beamer',
    shortLabel: 'LONG BEAMER',
    weapons: ['pulse30', 'anvil47', 'trident3'],
    desc: 'Holds 18-22m cover & lasers ADS',
  },
  sniper: {
    id: 'sniper',
    label: 'Sniper',
    shortLabel: 'SNIPER',
    weapons: ['talon70', 'talon70', 'talon70', 'hawk45'],
    desc: 'Long-range head-clicker & cover peeker',
  },
  close_movement: {
    id: 'close_movement',
    label: 'Close-Range Movement',
    shortLabel: 'MOVEMENT',
    weapons: ['viper9', 'razorc', 'twin22', 'stalker5', 'hawk45', 'shatter11'],
    desc: 'Hyper strafe, crouch-spam, slide-jumps & wall-bounces',
  },
};

export function normalizePracticeStyle(id) {
  return PRACTICE_STYLES[id] ? id : 'balanced';
}

/**
 * Generate a standalone Practice Bot profile from a 0..100 skill slider + combat style.
 * Scales aim precision, predictive lock, reaction time, flick speed, headshot bias,
 * strafe cadence, anti-mirror dodging, crouch-strafing, slide-jumping, wall-bouncing, and tactical IQ,
 * then shapes all traits to authentically embody the selected sparring style!
 */
function pickComplementarySecondary(primaryWeapon, styleId) {
  const cqcPool = ['viper9', 'razorc', 'shatter11', 'stalker5', 'twin22'];
  const midPool = ['pulse30', 'anvil47', 'trident3', 'hawk45'];
  const isLongPrimary = primaryWeapon === 'talon70' || primaryWeapon === 'trident3' || primaryWeapon === 'anvil47' || primaryWeapon === 'pulse30';
  let candidates;
  if (styleId === 'sniper' || isLongPrimary) {
    candidates = cqcPool;
  } else if (styleId === 'aggro_close' || styleId === 'close_movement') {
    candidates = [...cqcPool, 'hawk45', 'pulse30'];
  } else {
    candidates = [...midPool, ...cqcPool];
  }
  const filtered = candidates.filter((w) => w !== primaryWeapon);
  const pool = filtered.length > 0 ? filtered : WEAPON_LIST.filter((w) => w !== primaryWeapon);
  return pool[Math.floor(Math.random() * pool.length)] || (primaryWeapon === 'viper9' ? 'pulse30' : 'viper9');
}

export function createPracticeBotProfile(skillPct = 50, weaponChoice = 'random', styleChoice = 'balanced', secondaryChoice = 'auto') {
  const s = Math.max(0, Math.min(100, Number(skillPct) || 0));
  const t = s / 100;
  const tier = getPracticeTierLabel(s);
  const styleId = normalizePracticeStyle(styleChoice);
  const styleCfg = PRACTICE_STYLES[styleId];
  const isUnarmed = weaponChoice === 'none';
  const pool = styleCfg.weapons || WEAPON_LIST;
  const chosenWeapon = (weaponChoice === 'random' || isUnarmed)
    ? pool[Math.floor(Math.random() * pool.length)]
    : normalizeWeaponId(weaponChoice);

  const noSecondary = isUnarmed || secondaryChoice === 'none';
  const hasSecondary = !noSecondary;
  const chosenSecondary = noSecondary
    ? chosenWeapon
    : (secondaryChoice === 'auto' || secondaryChoice === 'random' || !WEAPONS[secondaryChoice])
      ? pickComplementarySecondary(chosenWeapon, styleId)
      : normalizeWeaponId(secondaryChoice);

  const prof = {
    ...createBaselineProfile(`PRACTICE-${tier}`, 'Practice'),
    id: 'practice_bot',
    isPractice: true,
    unarmed: isUnarmed,
    hasSecondary,
    skillPct: Math.round(s),
    tierLabel: tier,
    practiceStyle: styleId,
    styleLabel: styleCfg.label,
    styleShort: styleCfg.shortLabel,
    generation: Math.max(1, Math.round(1 + t * 19)),
    roundsLearned: Math.round(t * 20),
    syncLevel: Math.min(1, sampleCurve(s, [[0, 0], [50, 0.52], [70, 0.80], [95, 0.98], [100, 1.0]])),

    // Human-feeling Aiming & Reaction scaling:
    // 0-50% = forgiving rookie -> fair Gold; 70% = sharp Diamond; 85% = cracked Master; 95-100% = near-unbeatable Apex God
    reactionTime: sampleCurve(s, [[0, 0.85], [25, 0.62], [50, 0.42], [70, 0.275], [85, 0.185], [95, 0.115], [100, 0.075]]),
    trackingErrorDeg: sampleCurve(s, [[0, 16.0], [25, 7.2], [50, 2.65], [70, 2.00], [85, 1.45], [95, 0.50], [100, 0.16]]),
    flickSpeedDeg: sampleCurve(s, [[0, 85], [25, 175], [50, 330], [70, 500], [85, 780], [95, 1150], [100, 1550]]),
    headshotBias: sampleCurve(s, [[0, 0.02], [25, 0.06], [50, 0.12], [70, 0.22], [85, 0.40], [95, 0.65], [100, 0.82]]),
    aimLockBoost: sampleCurve(s, [[0, 0.0], [25, 0.04], [50, 0.34], [70, 0.48], [85, 0.66], [95, 0.90], [100, 0.98]]),
    adsCloseRate: sampleCurve(s, [[0, 0.10], [50, 0.28], [70, 0.50], [95, 0.84], [100, 0.92]]),
    adsMidRate: sampleCurve(s, [[0, 0.22], [50, 0.64], [70, 0.86], [100, 0.98]]),

    // Movement skill scaling (0% barely moves; 100% smooth, disciplined Apex movement)
    strafeSwitchHz: sampleCurve(s, [[0, 0.30], [25, 0.75], [50, 1.45], [70, 2.15], [85, 2.65], [95, 3.05], [100, 3.35]]),
    mirrorBias: sampleCurve(s, [[0, 0.52], [50, 0.42], [70, 0.30], [95, 0.20], [100, 0.16]]),
    crouchFireRate: sampleCurve(s, [[0, 0.0], [35, 0.05], [55, 0.14], [70, 0.26], [85, 0.36], [95, 0.42], [100, 0.46]]),
    slideJumpRate: sampleCurve(s, [[0, 0.0], [35, 0.04], [55, 0.18], [70, 0.42], [85, 0.56], [95, 0.66], [100, 0.72]]),
    wallBounceRate: sampleCurve(s, [[0, 0.0], [50, 0.04], [70, 0.26], [85, 0.42], [95, 0.55], [100, 0.62]]),
    combatJumpRate: sampleCurve(s, [[0, 0.0], [55, 0.06], [75, 0.14], [95, 0.20], [100, 0.22]]),

    // Tactical IQ scaling
    preferredRange: sampleCurve(s, [[0, 15.8], [50, 12.6], [70, 11.2], [95, 10.2], [100, 9.8]]),
    coverUsage: sampleCurve(s, [[0, 0.08], [50, 0.24], [70, 0.38], [95, 0.48], [100, 0.52]]),
    aggressionOnCrack: sampleCurve(s, [[0, 0.16], [50, 0.55], [70, 0.80], [95, 0.94], [100, 0.98]]),
    retreatOnCracked: sampleCurve(s, [[0, 0.10], [50, 0.42], [70, 0.68], [95, 0.84], [100, 0.90]]),
    healTendency: sampleCurve(s, [[0, 0.04], [50, 0.28], [70, 0.52], [95, 0.74], [100, 0.82]]),
    swapOnEmptyRate: hasSecondary ? sampleCurve(s, [[0, 0.20], [35, 0.42], [60, 0.70], [85, 0.88], [100, 0.96]]) : 0,
    preferredWeapon: chosenWeapon,
    secondaryWeapon: chosenSecondary,
    strafeClips: [],
  };

  // Shape profile traits distinctly by Practice Style while ALWAYS respecting the 0..100 skill slider!
  // (Multipliers scale the base skill curve so 0-25% bots stay genuinely slow & simple while 75-100% bots shine!)
  if (styleId === 'aggro_close') {
    prof.preferredRange = sampleCurve(s, [[0, 8.0], [50, 6.4], [100, 5.2]]);
    prof.reactionTime = clamp(prof.reactionTime * (1.0 - t * 0.06), 0.07, 0.85);
    prof.aggressionOnCrack = clamp(0.42 + t * 0.58, 0.42, 1.0);
    prof.coverUsage = clamp(prof.coverUsage * 0.24, 0.02, 0.16);
    prof.retreatOnCracked = clamp(prof.retreatOnCracked * 0.30, 0.03, 0.26);
    prof.healTendency = clamp(prof.healTendency * 0.36, 0.02, 0.28);
    prof.slideJumpRate = clamp(prof.slideJumpRate * 1.15, 0.0, 0.80);
    prof.crouchFireRate = clamp(prof.crouchFireRate * 0.82, 0.0, 0.38);
    prof.adsCloseRate = clamp(prof.adsCloseRate * 0.22, 0.04, 0.20);
    prof.mirrorBias = sampleCurve(s, [[0, 0.50], [35, 0.38], [70, 0.18], [100, 0.08]]);
    prof.strafeSwitchHz = clamp(prof.strafeSwitchHz * 1.28, 0.30, 3.85);
  } else if (styleId === 'long_beamer') {
    prof.preferredRange = sampleCurve(s, [[0, 18.5], [50, 20.0], [100, 21.5]]);
    prof.trackingErrorDeg = clamp(prof.trackingErrorDeg * 0.84, 0.10, 13.0);
    prof.aimLockBoost = clamp(prof.aimLockBoost + (s >= 60 ? 0.07 : 0.0), 0, 1.0);
    prof.adsCloseRate = clamp(Math.max(prof.adsCloseRate, 0.52 + t * 0.40), 0.28, 0.96);
    prof.adsMidRate = clamp(Math.max(prof.adsMidRate, 0.82 + t * 0.16), 0.60, 0.99);
    prof.coverUsage = clamp(0.18 + t * 0.60, 0.16, 0.78);
    prof.retreatOnCracked = clamp(0.20 + t * 0.70, 0.16, 0.92);
    prof.healTendency = clamp(0.15 + t * 0.72, 0.12, 0.88);
    prof.aggressionOnCrack = clamp(prof.aggressionOnCrack * 0.52, 0.12, 0.58);
    prof.slideJumpRate = clamp(prof.slideJumpRate * 0.45, 0.0, 0.34);
    prof.wallBounceRate = clamp(prof.wallBounceRate * 0.30, 0.0, 0.20);
  } else if (styleId === 'sniper') {
    prof.preferredRange = sampleCurve(s, [[0, 21.0], [50, 23.0], [100, 25.0]]);
    prof.trackingErrorDeg = clamp(prof.trackingErrorDeg * 0.78, 0.08, 12.0);
    prof.headshotBias = clamp(prof.headshotBias + 0.10 + t * 0.18, 0.10, 0.92);
    prof.flickSpeedDeg = clamp(prof.flickSpeedDeg * 1.12, 95, 1750);
    prof.aimLockBoost = clamp(prof.aimLockBoost + (s >= 60 ? 0.06 : 0.0), 0, 1.0);
    prof.adsCloseRate = clamp(Math.max(prof.adsCloseRate, 0.65 + t * 0.30), 0.40, 0.98);
    prof.adsMidRate = 0.98;
    prof.coverUsage = clamp(0.24 + t * 0.62, 0.22, 0.88);
    prof.retreatOnCracked = clamp(0.25 + t * 0.68, 0.20, 0.94);
    prof.healTendency = clamp(0.18 + t * 0.70, 0.14, 0.90);
    prof.aggressionOnCrack = clamp(prof.aggressionOnCrack * 0.38, 0.10, 0.45);
    prof.strafeSwitchHz = clamp(prof.strafeSwitchHz * 0.72, 0.22, 2.2);
    prof.crouchFireRate = clamp(prof.crouchFireRate * 0.45, 0.0, 0.28);
    prof.slideJumpRate = clamp(prof.slideJumpRate * 0.35, 0.0, 0.25);
    prof.wallBounceRate = 0.0;
  } else if (styleId === 'close_movement') {
    prof.preferredRange = sampleCurve(s, [[0, 9.2], [50, 7.6], [100, 6.2]]);
    prof.reactionTime = clamp(prof.reactionTime * (1.0 - t * 0.05), 0.07, 0.85);
    prof.strafeSwitchHz = clamp(prof.strafeSwitchHz * 1.32, 0.30, 4.0);
    prof.mirrorBias = sampleCurve(s, [[0, 0.50], [35, 0.36], [70, 0.16], [100, 0.08]]);
    prof.crouchFireRate = clamp(prof.crouchFireRate * 1.20, 0.0, 0.54);
    prof.slideJumpRate = clamp(prof.slideJumpRate * 1.45, 0.0, 0.95);
    prof.wallBounceRate = clamp(prof.wallBounceRate * 1.55, 0.0, 0.92);
    prof.combatJumpRate = clamp(prof.combatJumpRate * 1.55, 0.0, 0.48);
    prof.aggressionOnCrack = clamp(0.38 + t * 0.60, 0.35, 0.98);
    prof.coverUsage = clamp(prof.coverUsage * 0.45, 0.05, 0.26);
  }

  return prof;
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
