import { getEyePosition, getLookDirection, wrapAngle } from '../sim/fighter.js';
import { hasLineOfSight } from '../sim/arena.js';

/**
 * Per-tick Ego-Centric Telemetry Logger.
 * Observes the human player every simulation tick (60 Hz) and extracts a compact,
 * high-signal summary of their aim, movement/strafe habits, micro-strafe clips,
 * and tactical choices for the bot to learn from after the round.
 */
export class RoundTelemetry {
  constructor() {
    this.reset();
  }

  reset() {
    this.duration = 0;
    this.ticks = 0;

    // Aim & gunplay accumulators
    this.shotsFired = 0;
    this.shotsHit = 0;
    this.headshots = 0;
    this.damageDealt = 0;
    this.adsShotsFired = 0;
    this.adsShotsHit = 0;
    this.hipShotsFired = 0;
    this.hipShotsHit = 0;
    this.openingShots = 0;
    this.openingHits = 0;
    this._lastShotTime = -10;
    this.adsTicksClose = 0;
    this.fireTicksClose = 0;
    this.adsTicksMid = 0;
    this.fireTicksMid = 0;

    this.trackingErrSum = 0;
    this.trackingErrCount = 0;
    this.aimHorizErrSum = 0;
    this.aimVertErrSum = 0;
    this.aimBiasCount = 0;
    this.flickSpeedSamples = [];
    this.reactionSamples = [];
    this._wasVisible = false;
    this._losStartTime = 0;
    this._reactedThisSight = false;

    // Movement & strafe accumulators
    this.combatTicks = 0;
    this.combatSpeedSum = 0;
    this.crouchFireTicks = 0;
    this.stationaryFireTicks = 0;
    this.combatJumpCount = 0;
    this.slideJumpCount = 0;
    this.slideCount = 0;
    this.wallBounceCount = 0;
    this.lastStrafeSign = 0;
    this.strafeSwitches = 0;
    this.strafeActiveTicks = 0;
    this.strafeLeftTicks = 0;
    this.strafeRightTicks = 0;
    this.mirrorTicks = 0;
    this.antiMirrorTicks = 0;
    this.prevJump = false;

    // Recorded micro-strafe clips (1.5s combat rhythms at ~15 Hz = 24 steps)
    this.recordedClips = [];
    this._activeClip = null;
    this._clipSampleAccum = 0;
    this._clipGraceTimer = 0;

    // Tactical accumulators
    this.distSum = 0;
    this.distCount = 0;
    this.rangeCloseTicks = 0;
    this.rangeMidTicks = 0;
    this.rangeLongTicks = 0;
    this.coverTicks = 0;
    this.pushOnCrackSamples = [];
    this.retreatOnCrackedSamples = [];
    this.healsAttempted = 0;
    this.reloadsCount = 0;
    this._wasReloading = false;
    this.damageTaken = 0;
    this._prevTotalHp = null;
    this.shieldCracksCaused = 0;
    this.weaponTicks = { viper9: 0, pulse30: 0, anvil47: 0, stalker5: 0, hawk45: 0, shatter11: 0 };
  }

  recordShot(shotInfo, isAds = false) {
    this.shotsFired += 1;
    const isOpening = (this.duration - this._lastShotTime) >= 0.45;
    this._lastShotTime = this.duration;
    if (isOpening) this.openingShots += 1;
    if (isAds) this.adsShotsFired += 1;
    else this.hipShotsFired += 1;

    if (shotInfo.hit) {
      this.shotsHit += 1;
      this.damageDealt += shotInfo.damage;
      if (shotInfo.isHeadshot) this.headshots += 1;
      if (shotInfo.brokeShield) this.shieldCracksCaused += 1;
      if (isOpening) this.openingHits += 1;
      if (isAds) this.adsShotsHit += 1;
      else this.hipShotsHit += 1;
    }
  }

  recordEvent(type) {
    if (type === 'slide') this.slideCount += 1;
    else if (type === 'slideJump') this.slideJumpCount += 1;
    else if (type === 'wallBounce') this.wallBounceCount += 1;
    else if (type === 'healStart') this.healsAttempted += 1;
  }

  recordTick(player, opponent, input, dt, arena) {
    this.duration += dt;
    this.ticks += 1;
    this.weaponTicks[player.weaponId] = (this.weaponTicks[player.weaponId] || 0) + 1;

    const pEye = getEyePosition(player);
    const oTarget = {
      x: opponent.pos.x,
      y: opponent.pos.y + opponent.currentHeight * 0.68,
      z: opponent.pos.z,
    };
    const dx = oTarget.x - pEye.x;
    const dy = oTarget.y - pEye.y;
    const dz = oTarget.z - pEye.z;
    const horizDist = Math.hypot(dx, dz);
    const dist3D = Math.hypot(dx, dy, dz) || 1;

    const los = hasLineOfSight(arena, pEye, oTarget);

    // Track damage taken & reloads cleanly from fighter state transitions
    const totalHp = Math.max(0, player.hp) + Math.max(0, player.shield);
    if (this._prevTotalHp !== null && totalHp < this._prevTotalHp) {
      this.damageTaken += (this._prevTotalHp - totalHp);
    }
    this._prevTotalHp = totalHp;

    const isReloading = player.reloadTimer > 0;
    if (isReloading && !this._wasReloading) this.reloadsCount += 1;
    this._wasReloading = isReloading;

    // Distance, range buckets & cover usage
    this.distSum += horizDist;
    this.distCount += 1;
    if (horizDist < 10) this.rangeCloseTicks += 1;
    else if (horizDist <= 18) this.rangeMidTicks += 1;
    else this.rangeLongTicks += 1;
    if (!los) this.coverTicks += 1;

    // Aim error relative to opponent torso/head (magnitude + signed horizontal/vertical bias)
    const look = getLookDirection(player.yaw, player.pitch);
    const dot = Math.max(-1, Math.min(1, (look.x * dx + look.y * dy + look.z * dz) / dist3D));
    const aimErrDeg = (Math.acos(dot) * 180) / Math.PI;
    const desiredYaw = Math.atan2(-dx, -dz);
    const upperChestY = opponent.pos.y + opponent.currentHeight * 0.80;
    const desiredPitch = Math.atan2(upperChestY - pEye.y, horizDist || 0.001);
    const horizErrDeg = (wrapAngle(desiredYaw - player.yaw) * 180) / Math.PI; // + = right, - = left
    const vertErrDeg = ((player.pitch - desiredPitch) * 180) / Math.PI;        // + = high,  - = low

    // Reaction time measurement when opponent newly enters LOS
    if (los && !this._wasVisible) {
      this._losStartTime = this.duration;
      this._reactedThisSight = false;
    }
    this._wasVisible = los;

    if (los && !this._reactedThisSight) {
      const elapsed = this.duration - this._losStartTime;
      if (elapsed > 0.06 && elapsed < 1.2 && (input.fire || aimErrDeg < 8.5)) {
        this.reactionSamples.push(elapsed);
        this._reactedThisSight = true;
      }
    }

    // Angular flick speed when turning toward opponent
    const yawSpeedDeg = (Math.abs(wrapAngle(player.yaw - player.prevYaw)) * 180) / Math.PI / dt;
    if (los && aimErrDeg > 10 && yawSpeedDeg > 65 && yawSpeedDeg < 800) {
      this.flickSpeedSamples.push(yawSpeedDeg);
    }

    // Active combat detection
    const inCombat = los && (input.fire || aimErrDeg < 22 || horizDist < 14);
    const horizSpeed = Math.hypot(player.vel.x, player.vel.z);
    if (inCombat) {
      this.combatTicks += 1;
      this.combatSpeedSum += horizSpeed;
      if (input.fire) {
        this.trackingErrSum += aimErrDeg;
        this.trackingErrCount += 1;
        if (aimErrDeg < 28) {
          this.aimHorizErrSum += horizErrDeg;
          this.aimVertErrSum += vertErrDeg;
          this.aimBiasCount += 1;
        }
        if (horizSpeed < 1.35) this.stationaryFireTicks += 1;
        if (horizDist < 11.5) {
          this.fireTicksClose += 1;
          if (input.ads) this.adsTicksClose += 1;
        } else {
          this.fireTicksMid += 1;
          if (input.ads) this.adsTicksMid += 1;
        }
        if (input.crouch) this.crouchFireTicks += 1;
      }

      if (input.jumpPressed && !this.prevJump) {
        this.combatJumpCount += 1;
      }

      // Strafe switch frequency, left/right bias & mirror/anti-mirror analysis
      const strafeSign = input.moveRight > 0.25 ? 1 : input.moveRight < -0.25 ? -1 : 0;
      if (strafeSign !== 0) {
        this.strafeActiveTicks += 1;
        if (strafeSign < 0) this.strafeLeftTicks += 1;
        else this.strafeRightTicks += 1;
        if (this.lastStrafeSign !== 0 && strafeSign !== this.lastStrafeSign) {
          this.strafeSwitches += 1;
        }
        this.lastStrafeSign = strafeSign;

        // Compute player lateral velocity vs opponent lateral velocity along the line between them
        const perpX = -dz / (horizDist || 1);
        const perpZ = dx / (horizDist || 1);
        const pLat = player.vel.x * perpX + player.vel.z * perpZ;
        const oLat = opponent.vel.x * perpX + opponent.vel.z * perpZ;
        if (Math.abs(pLat) > 1.2 && Math.abs(oLat) > 1.2) {
          if (pLat * oLat > 0) this.mirrorTicks += 1;
          else this.antiMirrorTicks += 1;
        }
      }

      // Keep clip grace timer warm during active combat
      if (input.fire || Math.abs(input.moveRight) > 0.25) {
        this._clipGraceTimer = 0.45;
      }
    }

    // Record micro-strafe combat clips (~15 Hz sampling while shooting/dueling, resilient to brief cover flickers)
    if (this._clipGraceTimer > 0) {
      this._clipGraceTimer -= dt;
      if (!this._activeClip) {
        this._activeClip = [];
        this._clipSampleAccum = 0;
      }
      this._clipSampleAccum += dt;
      if (this._clipSampleAccum >= 1 / 15) {
        this._clipSampleAccum -= 1 / 15;
        this._activeClip.push({
          r: Math.round(input.moveRight * 10) / 10,
          f: Math.round(input.moveForward * 10) / 10,
          c: input.crouch ? 1 : 0,
          j: input.jumpPressed ? 1 : 0,
        });
        if (this._activeClip.length >= 24) {
          this.recordedClips.push(this._activeClip);
          this._activeClip = null;
        }
      }
    } else if (this._activeClip) {
      if (this._activeClip.length >= 8) {
        this.recordedClips.push(this._activeClip);
      }
      this._activeClip = null;
    }

    // Tactical state reactions (closing velocity toward opponent)
    const dirToOppX = dx / (horizDist || 1);
    const dirToOppZ = dz / (horizDist || 1);
    const closingSpeed = player.vel.x * dirToOppX + player.vel.z * dirToOppZ;

    if (opponent.shield <= 0 && opponent.shieldBrokenRecently > 0) {
      this.pushOnCrackSamples.push(closingSpeed);
    }
    if (player.shield <= 0 && player.shieldBrokenRecently > 0) {
      this.retreatOnCrackedSamples.push(-closingSpeed); // positive = backing away
    }

    this.prevJump = input.jumpPressed;
  }

  /**
   * Compute final normalized round metrics object to feed into PlayerStyleProfile.
   */
  summarize() {
    if (this._activeClip && this._activeClip.length >= 8) {
      this.recordedClips.push(this._activeClip);
      this._activeClip = null;
    }
    const combatSec = Math.max(0.5, this.combatTicks / 60);
    const strafeSec = Math.max(0.5, this.strafeActiveTicks / 60);
    const accuracy = this.shotsFired >= 4 ? this.shotsHit / this.shotsFired : null;
    const headshotRate = this.shotsHit >= 3 ? this.headshots / this.shotsHit : null;
    const avgTrackErrDeg = this.trackingErrCount >= 10 ? this.trackingErrSum / this.trackingErrCount : null;
    const avgReaction = this.reactionSamples.length > 0
      ? this.reactionSamples.reduce((a, b) => a + b, 0) / this.reactionSamples.length
      : null;
    const avgFlickSpeed = this.flickSpeedSamples.length > 0
      ? this.flickSpeedSamples.reduce((a, b) => a + b, 0) / this.flickSpeedSamples.length
      : null;

    const totalMirrorObs = this.mirrorTicks + this.antiMirrorTicks;
    const mirrorBias = totalMirrorObs >= 12 ? this.mirrorTicks / totalMirrorObs : null;
    const strafeSwitchHz = this.strafeActiveTicks >= 20 ? this.strafeSwitches / strafeSec : null;
    const totalFireTicks = this.fireTicksClose + this.fireTicksMid;
    const crouchFireRate = totalFireTicks >= 12 ? this.crouchFireTicks / totalFireTicks : null;
    const stationaryFireRate = totalFireTicks >= 12 ? this.stationaryFireTicks / totalFireTicks : null;
    const adsCloseRate = this.fireTicksClose >= 10 ? this.adsTicksClose / this.fireTicksClose : null;
    const adsMidRate = this.fireTicksMid >= 10 ? this.adsTicksMid / this.fireTicksMid : null;
    const adsAccuracy = this.adsShotsFired >= 3 ? this.adsShotsHit / this.adsShotsFired : null;
    const hipAccuracy = this.hipShotsFired >= 3 ? this.hipShotsHit / this.hipShotsFired : null;
    const openingAccuracy = this.openingShots >= 2 ? this.openingHits / this.openingShots : null;
    const aimBiasHorizDeg = this.aimBiasCount >= 10 ? this.aimHorizErrSum / this.aimBiasCount : null;
    const aimBiasVertDeg = this.aimBiasCount >= 10 ? this.aimVertErrSum / this.aimBiasCount : null;

    const totalStrafeDir = this.strafeLeftTicks + this.strafeRightTicks;
    const strafeLeftRatio = totalStrafeDir >= 15 ? this.strafeLeftTicks / totalStrafeDir : null;
    const avgCombatSpeed = this.combatTicks >= 15 ? this.combatSpeedSum / this.combatTicks : null;

    const avgDist = this.distCount > 0 ? this.distSum / this.distCount : null;
    const coverUsage = this.ticks > 30 ? this.coverTicks / this.ticks : null;
    const rangeTotal = Math.max(1, this.rangeCloseTicks + this.rangeMidTicks + this.rangeLongTicks);
    const rangeProfile = {
      close: this.rangeCloseTicks / rangeTotal,
      mid: this.rangeMidTicks / rangeTotal,
      long: this.rangeLongTicks / rangeTotal,
    };

    const mean = (arr) => (arr.length > 0 ? arr.reduce((a, b) => a + b, 0) / arr.length : null);
    const pushSpeed = mean(this.pushOnCrackSamples);
    const retreatSpeed = mean(this.retreatOnCrackedSamples);

    // Map closing speed (-5..+7 m/s) to 0..1 aggression / retreat score
    const aggressionOnCrack = pushSpeed !== null ? clamp01((pushSpeed + 2.0) / 8.0) : null;
    const retreatOnCracked = retreatSpeed !== null ? clamp01((retreatSpeed + 1.5) / 7.5) : null;

    const roundMinutes = Math.max(0.15, this.duration / 60);
    const slideJumpRate = clamp01((this.slideJumpCount + this.slideCount * 0.45) / (roundMinutes * 14));
    const wallBounceRate = clamp01(this.wallBounceCount / (roundMinutes * 5));
    const combatJumpRate = clamp01(this.combatJumpCount / (combatSec * 0.65));

    let preferredWeapon = 'viper9';
    let bestWTicks = -1;
    for (const [wid, cnt] of Object.entries(this.weaponTicks)) {
      if (cnt > bestWTicks) { bestWTicks = cnt; preferredWeapon = wid; }
    }

    return {
      duration: this.duration,
      shotsFired: this.shotsFired,
      shotsHit: this.shotsHit,
      headshots: this.headshots,
      damageDealt: this.damageDealt,
      damageTaken: Math.round(this.damageTaken),
      shieldCracksCaused: this.shieldCracksCaused,
      reloadsCount: this.reloadsCount,
      accuracy,
      headshotRate,
      adsAccuracy,
      hipAccuracy,
      openingAccuracy,
      avgTrackErrDeg,
      aimBiasHorizDeg,
      aimBiasVertDeg,
      avgReaction,
      avgFlickSpeed,
      mirrorBias,
      strafeSwitchHz,
      strafeLeftRatio,
      avgCombatSpeed,
      stationaryFireRate,
      crouchFireRate,
      adsCloseRate,
      adsMidRate,
      slideCount: this.slideCount,
      slideJumpCount: this.slideJumpCount,
      wallBounceCount: this.wallBounceCount,
      combatJumpCount: this.combatJumpCount,
      slideJumpRate,
      wallBounceRate,
      combatJumpRate,
      preferredRange: avgDist,
      rangeProfile,
      coverUsage,
      aggressionOnCrack,
      retreatOnCracked,
      healsAttempted: this.healsAttempted,
      preferredWeapon,
      recordedClips: this.recordedClips.slice(0, 6),
    };
  }
}

/**
 * Generate a rich, actionable post-round performance breakdown for the human player:
 * Aiming tendencies, Movement tendencies, Tactical profile, Playstyle archetype, Grade, and #1 Focus Tip.
 */
export function buildPerformanceAnalysis(m, playerWon = false) {
  const acc = m.accuracy;
  const hs = m.headshotRate;
  const trackErr = m.avgTrackErrDeg;
  const reactMs = m.avgReaction !== null ? Math.round(m.avgReaction * 1000) : null;

  // --- 1. AIMING TENDENCIES ---
  const aimPills = [];
  if (acc !== null) aimPills.push(`Acc ${Math.round(acc * 100)}%`);
  if (trackErr !== null) aimPills.push(`Track ${trackErr.toFixed(1)}°`);
  if (reactMs !== null) aimPills.push(`React ${reactMs}ms`);
  if (hs !== null) aimPills.push(`HS ${Math.round(hs * 100)}%`);
  if (m.openingAccuracy !== null) aimPills.push(`1st Shot ${Math.round(m.openingAccuracy * 100)}%`);
  if (aimPills.length === 0) aimPills.push(`${m.shotsHit}/${m.shotsFired} hits`);

  const aimBullets = [];
  const tipCandidates = []; // { priority, text }

  // Tracking & horizontal directional bias
  if (trackErr !== null) {
    if (trackErr <= 3.6) {
      aimBullets.push(`Laser tracking (${trackErr.toFixed(1)}° avg error) — stayed glued to your target under pressure.`);
    } else if (trackErr <= 6.8) {
      aimBullets.push(`Solid tracking (${trackErr.toFixed(1)}° avg error) with occasional spray drift.`);
    } else {
      aimBullets.push(`Loose tracking (${trackErr.toFixed(1)}° avg error) — crosshair drifted off target mid-spray.`);
      tipCandidates.push({
        priority: 92,
        text: `Tracking averaged ${trackErr.toFixed(1)}° off-target — try slightly smoother stick/mouse follow-through or shorter recoil resets.`,
      });
    }
  } else if (m.shotsFired === 0) {
    aimBullets.push('No shots fired this round — look for earlier opening angles.');
  }

  // Vertical / Horizontal directional tendency
  if (m.aimBiasVertDeg !== null && m.aimBiasVertDeg <= -1.6) {
    aimBullets.push(`Crosshair tended LOW (${m.aimBiasVertDeg.toFixed(1)}°) — lifting aim to upper-chest/chin converts body shots into headshots.`);
    tipCandidates.push({
      priority: 76,
      text: `Your crosshair averaged ${Math.abs(m.aimBiasVertDeg).toFixed(1)}° low — pre-aim at upper-chest/chin height before peeking.`,
    });
  } else if (m.aimBiasVertDeg !== null && m.aimBiasVertDeg >= 2.2 && (hs === null || hs < 0.25)) {
    aimBullets.push(`Crosshair rode HIGH (+${m.aimBiasVertDeg.toFixed(1)}°) — pull down slightly harder against vertical recoil.`);
    tipCandidates.push({
      priority: 74,
      text: `Shots rode +${m.aimBiasVertDeg.toFixed(1)}° high — add a touch more downward recoil control mid-magazine.`,
    });
  } else if (hs !== null && hs >= 0.28) {
    aimBullets.push(`Strong head-level placement (${Math.round(hs * 100)}% headshot ratio).`);
  }

  if (m.aimBiasHorizDeg !== null && Math.abs(m.aimBiasHorizDeg) >= 2.0) {
    const side = m.aimBiasHorizDeg > 0 ? 'RIGHT' : 'LEFT';
    aimBullets.push(`Horizontal pull favored ${side} (${m.aimBiasHorizDeg > 0 ? '+' : ''}${m.aimBiasHorizDeg.toFixed(1)}°) during sprays.`);
  }

  // ADS vs Hipfire habit & Reaction
  if (m.adsCloseRate !== null && m.adsCloseRate > 0.68) {
    aimBullets.push(`ADS'd ${Math.round(m.adsCloseRate * 100)}% of close-range fights (<11m) — hipfiring up close preserves strafe speed.`);
    tipCandidates.push({
      priority: 72,
      text: `You ADS'd ${Math.round(m.adsCloseRate * 100)}% of close-range shots — hipfire inside 10m to strafe faster while shooting.`,
    });
  } else if (m.adsAccuracy !== null && m.hipAccuracy !== null) {
    const adsP = Math.round(m.adsAccuracy * 100);
    const hipP = Math.round(m.hipAccuracy * 100);
    aimBullets.push(`Split accuracy: ${adsP}% ADS vs. ${hipP}% hipfire.`);
  } else if (reactMs !== null) {
    if (reactMs <= 230) aimBullets.push(`Snappy target acquisition (${reactMs}ms first reaction on sight).`);
    else if (reactMs >= 380) {
      aimBullets.push(`Slow first-sight reaction (${reactMs}ms) — pre-aim common corners & ramp tops.`);
      tipCandidates.push({
        priority: 70,
        text: `First-sight reaction was ${reactMs}ms — keep your crosshair pre-aimed at the edge of cover where the enemy will peek.`,
      });
    }
  }

  if (aimBullets.length < 2 && m.avgFlickSpeed !== null) {
    aimBullets.push(`Average snap/flick speed: ${Math.round(m.avgFlickSpeed)}°/s.`);
  }
  if (aimBullets.length === 0) {
    aimBullets.push('Play a longer exchange to build a full directional aim read.');
  }

  // --- 2. MOVEMENT TENDENCIES ---
  const movePills = [];
  if (m.strafeSwitchHz !== null) movePills.push(`Strafe ${m.strafeSwitchHz.toFixed(1)} Hz`);
  if (m.avgCombatSpeed !== null) movePills.push(`${m.avgCombatSpeed.toFixed(1)} m/s`);
  if (m.crouchFireRate !== null) movePills.push(`Crouch ${Math.round(m.crouchFireRate * 100)}%`);
  movePills.push(`${m.slideJumpCount} Slide-Jumps`);
  if (m.wallBounceCount > 0) movePills.push(`${m.wallBounceCount} Wall-Bounces`);

  const moveBullets = [];

  // Standing still while shooting check
  if (m.stationaryFireRate !== null && m.stationaryFireRate >= 0.30) {
    const pct = Math.round(m.stationaryFireRate * 100);
    moveBullets.push(`Stood nearly still for ${pct}% of your shots — makes you an easy one-clip.`);
    tipCandidates.push({
      priority: 95,
      text: `You stood still during ${pct}% of your firing — stay in motion (A/D strafe) every time you pull the trigger.`,
    });
  } else if (m.avgCombatSpeed !== null && m.avgCombatSpeed >= 5.6) {
    moveBullets.push(`High combat tempo (${m.avgCombatSpeed.toFixed(1)} m/s avg speed) — tough target to track.`);
  }

  // Left vs Right directional strafe bias
  if (m.strafeLeftRatio !== null) {
    const leftPct = Math.round(m.strafeLeftRatio * 100);
    const rightPct = 100 - leftPct;
    if (leftPct >= 66 || rightPct >= 66) {
      const fav = leftPct >= 66 ? `LEFT (${leftPct}%)` : `RIGHT (${rightPct}%)`;
      moveBullets.push(`Strong strafe habit toward ${fav} — predictable once an opponent reads it.`);
      tipCandidates.push({
        priority: 82,
        text: `You strafed ${fav} most of the duel — vary your strafe lengths and mix opposite-direction cuts.`,
      });
    } else {
      moveBullets.push(`Well-balanced left/right strafing (${leftPct}% L / ${rightPct}% R).`);
    }
  }

  // Mirror vs Anti-Mirror & cadence
  if (m.mirrorBias !== null && m.strafeSwitchHz !== null) {
    if (m.mirrorBias < 0.42) {
      moveBullets.push(`Anti-mirrored opponent ${Math.round((1 - m.mirrorBias) * 100)}% at ${m.strafeSwitchHz.toFixed(1)} Hz — strong evasive dodging.`);
    } else if (m.mirrorBias > 0.62) {
      moveBullets.push(`Mirrored opponent ${Math.round(m.mirrorBias * 100)}% — simplifies your tracking, though easier to counter-track.`);
    } else {
      moveBullets.push(`Mixed mirror/anti-mirror strafe at ${m.strafeSwitchHz.toFixed(1)} Hz switch rate.`);
    }
  } else if (m.strafeSwitchHz !== null && m.strafeSwitchHz < 0.85) {
    moveBullets.push(`Long single-direction strafes (${m.strafeSwitchHz.toFixed(1)} Hz) — add faster A/D direction changes.`);
  }

  // Crouch-strafe & Apex tech
  if (m.crouchFireRate !== null && m.crouchFireRate >= 0.25) {
    moveBullets.push(`Active crouch-strafing (${Math.round(m.crouchFireRate * 100)}% of firing) — shifted your head hitbox mid-duel.`);
  }
  const techTotal = (m.slideJumpCount || 0) + (m.wallBounceCount || 0);
  if (techTotal >= 2) {
    const parts = [];
    if (m.slideJumpCount > 0) parts.push(`${m.slideJumpCount} slide-jump${m.slideJumpCount === 1 ? '' : 's'}`);
    if (m.wallBounceCount > 0) parts.push(`${m.wallBounceCount} wall-bounce${m.wallBounceCount === 1 ? '' : 's'}`);
    moveBullets.push(`Good Apex momentum tech: ${parts.join(' & ')}.`);
  } else if (m.duration >= 6) {
    moveBullets.push('Light on movement tech — use Shift+Space slide-jumps to cross open space or swing angles.');
    tipCandidates.push({
      priority: 62,
      text: 'Try chaining Shift + Space slide-jumps to swing cover at burst speed and throw off opponent tracking.',
    });
  }

  // --- 3. TACTICS & COMBAT DECISIONS ---
  const tacPills = [];
  if (m.preferredRange !== null) tacPills.push(`Avg ${m.preferredRange.toFixed(0)}m`);
  if (m.coverUsage !== null) tacPills.push(`Cover ${Math.round(m.coverUsage * 100)}%`);
  tacPills.push(`Dmg Taken ${m.damageTaken}`);
  if (m.healsAttempted > 0) tacPills.push(`${m.healsAttempted} Cell${m.healsAttempted === 1 ? '' : 's'}`);

  const tacBullets = [];

  // Engagement range & cover
  if (m.preferredRange !== null) {
    const rangeTag = m.preferredRange < 10.5
      ? 'Close-quarters'
      : m.preferredRange <= 16.5
        ? 'Mid-range'
        : 'Long-range';
    const covPct = m.coverUsage !== null ? Math.round(m.coverUsage * 100) : 0;
    if (covPct < 14 && m.duration >= 6) {
      tacBullets.push(`${rangeTag} (${m.preferredRange.toFixed(1)}m avg) mostly in the open (${covPct}% cover).`);
      tipCandidates.push({
        priority: 80,
        text: `You spent only ${covPct}% of the duel using cover — dip behind pillars or ramps during reloads to cut damage taken.`,
      });
    } else if (covPct >= 34) {
      tacBullets.push(`${rangeTag} cover-peek playstyle (${m.preferredRange.toFixed(1)}m avg · ${covPct}% cover discipline).`);
    } else {
      tacBullets.push(`${rangeTag} spacing (${m.preferredRange.toFixed(1)}m avg) with ${covPct}% cover usage.`);
    }
  }

  // Crack aggression & cracked retreat
  if (m.aggressionOnCrack !== null) {
    if (m.aggressionOnCrack >= 0.62) {
      tacBullets.push('Capitalized aggressively after cracking enemy shields — kept pressure high.');
    } else if (m.aggressionOnCrack <= 0.35) {
      tacBullets.push('Held back after cracking enemy shields — push or slide-jump in before they pop a Cell.');
      tipCandidates.push({
        priority: 78,
        text: 'You cracked enemy shields but held back — close distance immediately on a shield break to seal the elimination.',
      });
    }
  }
  if (m.retreatOnCracked !== null) {
    if (m.retreatOnCracked >= 0.58) {
      tacBullets.push('Smart defensive disengage when your shield cracked.');
    } else if (m.retreatOnCracked <= 0.30 && !playerWon) {
      tacBullets.push('Over-challenged after your shield cracked — duck into cover or pop a Shield Cell (Q/4).');
      tipCandidates.push({
        priority: 85,
        text: 'When your shield cracks, briefly break line-of-sight to reload or pop a Shield Cell instead of ego-challenging on flesh.',
      });
    }
  }

  // Damage trade efficiency
  const dmgDiff = m.damageDealt - m.damageTaken;
  if (m.damageDealt > 0 || m.damageTaken > 0) {
    const sign = dmgDiff >= 0 ? '+' : '';
    tacBullets.push(`Damage trade: ${m.damageDealt} dealt vs. ${m.damageTaken} taken (${sign}${dmgDiff} net${m.reloadsCount > 0 ? ` · ${m.reloadsCount} reload${m.reloadsCount === 1 ? '' : 's'}` : ''}).`);
  }

  // --- 4. PLAYSTYLE ARCHETYPE & GRADE ---
  let archetype = 'BALANCED DUELIST';
  if (techTotal >= 3 && (m.avgCombatSpeed || 0) >= 5.2) archetype = 'MOVEMENT DEMON';
  else if (hs !== null && hs >= 0.32 && (acc || 0) >= 0.32) archetype = 'HEADSHOT SURGEON';
  else if (trackErr !== null && trackErr <= 3.8 && (acc || 0) >= 0.38) archetype = 'BEAM TRACKER';
  else if ((m.crouchFireRate || 0) >= 0.32) archetype = 'CROUCH-STRAFE DUELIST';
  else if ((m.coverUsage || 0) >= 0.35) archetype = 'COVER-PEEK TACTICIAN';
  else if ((m.preferredRange || 14) < 10.5 && (m.aggressionOnCrack ?? 0.5) >= 0.55) archetype = 'CLOSE-RANGE BRAWLER';
  else if ((m.preferredRange || 14) > 16.5) archetype = 'RANGE CONTROL ANCHOR';

  // Composite Round Performance Score (0..100)
  const accScore = acc !== null ? clamp01(acc / 0.55) * 32 : 12;
  const trackScore = trackErr !== null ? clamp01(1 - (trackErr - 2.0) / 10.0) * 24 : 10;
  const moveScore = (
    clamp01((m.avgCombatSpeed || 3.5) / 6.2) * 10 +
    clamp01(1 - (m.stationaryFireRate || 0)) * 8 +
    clamp01(techTotal / 3) * 6
  );
  const tradeScore = clamp01((dmgDiff + 120) / 260) * 14 + (playerWon ? 6 : 0);
  const gradeScore = Math.round(Math.max(0, Math.min(100, accScore + trackScore + moveScore + tradeScore)));
  const grade = gradeScore >= 84 ? 'S'
    : gradeScore >= 70 ? 'A'
    : gradeScore >= 54 ? 'B'
    : gradeScore >= 38 ? 'C'
    : 'D';

  // Pick #1 Coaching Focus Tip
  tipCandidates.sort((a, b) => b.priority - a.priority);
  const focusTip = tipCandidates.length > 0
    ? tipCandidates[0].text
    : (playerWon
      ? (grade === 'S'
        ? 'S-rank duel! Keep this tempo and challenge a higher-ranked Echo Bot on the Leaderboard.'
        : 'Clean duel! Next round, try adding a wall-bounce or tighter head-level pre-aim to push for an S-rank finish.')
      : 'Tighten your opening burst and play near cover between magazines to swing the damage trade.');

  return {
    archetype,
    grade,
    gradeScore,
    aim: { pills: aimPills.slice(0, 4), bullets: aimBullets.slice(0, 3) },
    movement: { pills: movePills.slice(0, 4), bullets: moveBullets.slice(0, 3) },
    tactics: { pills: tacPills.slice(0, 4), bullets: tacBullets.slice(0, 3) },
    focusTip,
  };
}

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}
