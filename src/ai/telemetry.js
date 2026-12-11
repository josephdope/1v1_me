import { WEAPONS, normalizeWeaponId } from '../sim/constants.js';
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
    this.crouchTransitions = 0;
    this._prevCrouch = false;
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

    // Opening playstyle tracker (first 3.0s of round)
    this.openClosingSum = 0;
    this.openLatSum = 0;
    this.openTicks = 0;
    this.openSlides = 0;
    this.openCoverTicks = 0;

    // Weapon-swap-on-empty habit & secondary loadout tracking
    this.swapOnLowCount = 0;
    this.reloadOnLowCount = 0;
    this._prevWeaponId = null;
    this._prevWeaponAmmo = null;
    this.loadoutPair = null;

    // Recorded context-tagged behavioral clips (1.6s combat rhythms at ~15 Hz = 24 steps)
    // Latches jump/slide/crouch edges between sample ticks so 100% of player tech is captured!
    this.recordedClips = [];
    this._activeClip = null;
    this._activeClipDistSum = 0;
    this._activeClipFrames = 0;
    this._clipSampleAccum = 0;
    this._clipGraceTimer = 0;
    this._pendingClipJump = false;
    this._pendingClipSlide = false;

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
    this.weaponTicks = {
      viper9: 0, pulse30: 0, anvil47: 0, stalker5: 0, hawk45: 0, shatter11: 0, talon70: 0,
      trident3: 0, razorc: 0, twin22: 0,
    };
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
    if (type === 'slide') {
      this.slideCount += 1;
      if (this.duration <= 3.2) this.openSlides += 1;
      this._pendingClipSlide = true;
    } else if (type === 'slideJump') {
      this.slideJumpCount += 1;
      if (this.duration <= 3.2) this.openSlides += 1;
      this._pendingClipSlide = true;
      this._pendingClipJump = true;
    } else if (type === 'wallBounce') {
      this.wallBounceCount += 1;
      this._pendingClipJump = true;
    } else if (type === 'healStart') {
      this.healsAttempted += 1;
    }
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
    if (isReloading && !this._wasReloading) {
      this.reloadsCount += 1;
      const curWep = WEAPONS[player.weaponId];
      if (curWep && (player.ammo?.[player.weaponId] ?? curWep.magSize) <= Math.ceil(curWep.magSize * 0.35)) {
        this.reloadOnLowCount += 1;
      }
    }
    this._wasReloading = isReloading;

    // Detect weapon swap-on-low-ammo habit & record full 2-weapon loadout
    if (player.loadout && player.loadout.length >= 2) {
      this.loadoutPair = [player.loadout[0], player.loadout[1]];
    }
    if (this._prevWeaponId && player.weaponId !== this._prevWeaponId) {
      const prevWep = WEAPONS[this._prevWeaponId];
      if (prevWep && this._prevWeaponAmmo !== null && this._prevWeaponAmmo <= Math.ceil(prevWep.magSize * 0.35)) {
        this.swapOnLowCount += 1;
      }
    }
    this._prevWeaponId = player.weaponId;
    this._prevWeaponAmmo = player.ammo?.[player.weaponId] ?? null;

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

      if (input.crouch && !this._prevCrouch) {
        this.crouchTransitions += 1;
      }
      this._prevCrouch = Boolean(input.crouch);

      if (input.jumpPressed && !this.prevJump) {
        this.combatJumpCount += 1;
        this._pendingClipJump = true;
      }
      if (player.sliding) {
        this._pendingClipSlide = true;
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

      // Keep clip grace timer warm during active combat (including crouch/jump/fire/strafe!)
      if (input.fire || Math.abs(input.moveRight) > 0.20 || input.crouch || input.jumpPressed || player.sliding) {
        this._clipGraceTimer = 0.55;
      }
    }

    // Record context-tagged behavioral clips (~15 Hz sampling while shooting/dueling, never dropping jumps/slides!)
    if (this._clipGraceTimer > 0) {
      this._clipGraceTimer -= dt;
      if (!this._activeClip) {
        this._activeClip = [];
        this._activeClipDistSum = 0;
        this._activeClipFrames = 0;
        this._clipSampleAccum = 0;
      }
      this._clipSampleAccum += dt;
      if (this._clipSampleAccum >= 1 / 15) {
        this._clipSampleAccum -= 1 / 15;
        this._activeClipDistSum += horizDist;
        this._activeClipFrames += 1;
        this._activeClip.push({
          r: Math.round(input.moveRight * 10) / 10,
          f: Math.round(input.moveForward * 10) / 10,
          c: input.crouch ? 1 : 0,
          j: (input.jumpPressed || this._pendingClipJump) ? 1 : 0,
          sl: (player.sliding || this._pendingClipSlide) ? 1 : 0,
          a: input.ads ? 1 : 0,
          fr: input.fire ? 1 : 0,
        });
        this._pendingClipJump = false;
        this._pendingClipSlide = false;
        if (this._activeClip.length >= 24) {
          const avgClipDist = this._activeClipDistSum / Math.max(1, this._activeClipFrames);
          const distBucket = avgClipDist < 10.5 ? 'close' : avgClipDist <= 18.0 ? 'mid' : 'long';
          this.recordedClips.push({ dist: distBucket, frames: this._activeClip });
          this._activeClip = null;
        }
      }
    } else if (this._activeClip) {
      if (this._activeClip.length >= 8) {
        const avgClipDist = this._activeClipDistSum / Math.max(1, this._activeClipFrames);
        const distBucket = avgClipDist < 10.5 ? 'close' : avgClipDist <= 18.0 ? 'mid' : 'long';
        this.recordedClips.push({ dist: distBucket, frames: this._activeClip });
      }
      this._activeClip = null;
    }

    // Tactical state reactions (closing velocity toward opponent + opening 3s playstyle)
    const dirToOppX = dx / (horizDist || 1);
    const dirToOppZ = dz / (horizDist || 1);
    const closingSpeed = player.vel.x * dirToOppX + player.vel.z * dirToOppZ;
    if (this.duration <= 3.0) {
      const openPerpX = -dirToOppZ;
      const openPerpZ = dirToOppX;
      this.openClosingSum += closingSpeed;
      this.openLatSum += player.vel.x * openPerpX + player.vel.z * openPerpZ;
      this.openTicks += 1;
      if (!los) this.openCoverTicks += 1;
    }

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
      const avgClipDist = this._activeClipDistSum / Math.max(1, this._activeClipFrames);
      const distBucket = avgClipDist < 10.5 ? 'close' : avgClipDist <= 18.0 ? 'mid' : 'long';
      this.recordedClips.push({ dist: distBucket, frames: this._activeClip });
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
    const crouchFireRate = totalFireTicks >= 3 ? this.crouchFireTicks / totalFireTicks : null;
    const stationaryFireRate = totalFireTicks >= 3 ? this.stationaryFireTicks / totalFireTicks : null;
    const adsCloseRate = this.fireTicksClose >= 3 ? this.adsTicksClose / this.fireTicksClose : null;
    const adsMidRate = this.fireTicksMid >= 3 ? this.adsTicksMid / this.fireTicksMid : null;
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
    const slideJumpRate = clamp01((this.slideJumpCount + this.slideCount * 0.45) / (roundMinutes * 9));
    const wallBounceRate = clamp01(this.wallBounceCount / (roundMinutes * 3.5));
    const combatJumpRate = clamp01(this.combatJumpCount / (combatSec * 0.55));
    const crouchSwitchHz = this.combatTicks >= 20 ? Math.min(5.0, this.crouchTransitions / combatSec) : null;

    // Classify player's opening 3-second habit
    let openingStyle = null;
    if (this.openTicks >= 25) {
      const avgOpenClose = this.openClosingSum / this.openTicks;
      const avgOpenLat = this.openLatSum / this.openTicks;
      const openCoverFrac = this.openCoverTicks / this.openTicks;
      if (this.openSlides >= 1 && avgOpenClose > 1.8) openingStyle = 'slide_rush';
      else if (avgOpenClose > 3.1) openingStyle = 'aggressive_push';
      else if (Math.abs(avgOpenLat) > 2.2) openingStyle = avgOpenLat < 0 ? 'flank_left' : 'flank_right';
      else if (openCoverFrac > 0.45 || avgOpenClose < 0.8) openingStyle = 'hold_cover';
      else openingStyle = 'strafe_peek';
    }

    const lowMagChoices = this.swapOnLowCount + this.reloadOnLowCount;
    const swapOnEmptyRate = lowMagChoices >= 1 ? this.swapOnLowCount / lowMagChoices : null;

    let preferredWeapon = 'viper9';
    let bestWTicks = -1;
    for (const [wid, cnt] of Object.entries(this.weaponTicks)) {
      if (cnt > bestWTicks) { bestWTicks = cnt; preferredWeapon = wid; }
    }
    const pairOther = this.loadoutPair ? this.loadoutPair.find((w) => w && w !== preferredWeapon) : null;
    const secondaryWeapon = pairOther || (preferredWeapon === 'viper9' ? 'pulse30' : 'viper9');

    return {
      duration: this.duration,
      shotsFired: this.shotsFired,
      shotsHit: this.shotsHit,
      headshots: this.headshots,
      adsShotsFired: this.adsShotsFired,
      adsShotsHit: this.adsShotsHit,
      hipShotsFired: this.hipShotsFired,
      hipShotsHit: this.hipShotsHit,
      openingShots: this.openingShots,
      openingHits: this.openingHits,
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
      crouchSwitchHz,
      adsCloseRate,
      adsMidRate,
      slideCount: this.slideCount,
      slideJumpCount: this.slideJumpCount,
      wallBounceCount: this.wallBounceCount,
      combatJumpCount: this.combatJumpCount,
      slideJumpRate,
      wallBounceRate,
      combatJumpRate,
      openingStyle,
      swapOnEmptyRate,
      preferredRange: avgDist,
      rangeProfile,
      coverUsage,
      aggressionOnCrack,
      retreatOnCracked,
      healsAttempted: this.healsAttempted,
      preferredWeapon,
      secondaryWeapon,
      recordedClips: this.recordedClips.slice(0, 8),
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

// ============================================================================
// LIFETIME PLAYER CAREER PROFILE & PERSONAL COACHING ENGINE
// ============================================================================

const CAREER_STORAGE_KEY = 'echo_1v1_career_profile_v1';

const AVG_KEYS = [
  'trackErr', 'aimBiasHoriz', 'aimBiasVert', 'reaction', 'flickSpeed',
  'strafeHz', 'strafeLeft', 'mirrorBias', 'stationaryFire', 'crouchFire',
  'adsClose', 'adsMid', 'combatSpeed', 'engageRange', 'coverUsage',
  'aggressionOnCrack', 'retreatOnCracked',
];

export function createEmptyCareerProfile() {
  const avg = {};
  for (const k of AVG_KEYS) avg[k] = { s: 0, n: 0 };
  return {
    version: 1,
    roundsPlayed: 0,
    wins: 0,
    losses: 0,
    currentStreak: 0,
    bestStreak: 0,
    totalDurationSec: 0,
    totalDamageDealt: 0,
    totalDamageTaken: 0,
    totalShotsFired: 0,
    totalShotsHit: 0,
    totalHeadshots: 0,
    totalAdsShots: 0,
    totalAdsHits: 0,
    totalHipShots: 0,
    totalHipHits: 0,
    totalOpeningShots: 0,
    totalOpeningHits: 0,
    totalSlides: 0,
    totalSlideJumps: 0,
    totalWallBounces: 0,
    totalCombatJumps: 0,
    totalHeals: 0,
    totalReloads: 0,
    totalShieldCracks: 0,
    modeStats: {
      bot: { w: 0, l: 0 },
      practice: { w: 0, l: 0 },
      challenger: { w: 0, l: 0 },
      pvp: { w: 0, l: 0 },
      coop: { w: 0, l: 0 },
    },
    weaponStats: {},
    avg,
    recentRounds: [], // Last 12 rounds: { won, grade, score, accPct, trackErr, dmg, mode, opponent }
    updatedAt: Date.now(),
  };
}

export function loadCareerProfile() {
  const base = createEmptyCareerProfile();
  try {
    const raw = localStorage.getItem(CAREER_STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return base;
    const merged = {
      ...base,
      ...parsed,
      modeStats: {
        bot: { w: 0, l: 0, ...(parsed.modeStats?.bot || {}) },
        practice: { w: 0, l: 0, ...(parsed.modeStats?.practice || {}) },
        challenger: { w: 0, l: 0, ...(parsed.modeStats?.challenger || {}) },
        pvp: { w: 0, l: 0, ...(parsed.modeStats?.pvp || {}) },
        coop: { w: 0, l: 0, ...(parsed.modeStats?.coop || {}) },
      },
      weaponStats: { ...(parsed.weaponStats || {}) },
      avg: { ...base.avg },
      recentRounds: Array.isArray(parsed.recentRounds) ? parsed.recentRounds.slice(-12) : [],
    };
    for (const k of AVG_KEYS) {
      if (parsed.avg?.[k] && typeof parsed.avg[k].s === 'number' && typeof parsed.avg[k].n === 'number') {
        merged.avg[k] = { s: parsed.avg[k].s, n: parsed.avg[k].n };
      }
    }
    return merged;
  } catch {
    return base;
  }
}

export function saveCareerProfile(career) {
  try {
    career.updatedAt = Date.now();
    localStorage.setItem(CAREER_STORAGE_KEY, JSON.stringify(career));
  } catch {
    // Ignore quota errors
  }
}

export function resetCareerProfile() {
  const fresh = createEmptyCareerProfile();
  saveCareerProfile(fresh);
  return fresh;
}

export function recordCareerRound(career, m, playerWon, mode = 'bot', opponentName = '') {
  if (!career || !m) return career;
  career.roundsPlayed += 1;
  if (playerWon) {
    career.wins += 1;
    career.currentStreak = career.currentStreak >= 0 ? career.currentStreak + 1 : 1;
    if (career.currentStreak > career.bestStreak) career.bestStreak = career.currentStreak;
  } else {
    career.losses += 1;
    career.currentStreak = career.currentStreak <= 0 ? career.currentStreak - 1 : -1;
  }

  const mKey = career.modeStats[mode] ? mode : 'bot';
  if (playerWon) career.modeStats[mKey].w += 1;
  else career.modeStats[mKey].l += 1;

  career.totalDurationSec += m.duration || 0;
  career.totalDamageDealt += m.damageDealt || 0;
  career.totalDamageTaken += m.damageTaken || 0;
  career.totalShotsFired += m.shotsFired || 0;
  career.totalShotsHit += m.shotsHit || 0;
  career.totalHeadshots += m.headshots || 0;
  career.totalAdsShots += m.adsShotsFired || 0;
  career.totalAdsHits += m.adsShotsHit || 0;
  career.totalHipShots += m.hipShotsFired || 0;
  career.totalHipHits += m.hipShotsHit || 0;
  career.totalOpeningShots += m.openingShots || 0;
  career.totalOpeningHits += m.openingHits || 0;
  career.totalSlides += m.slideCount || 0;
  career.totalSlideJumps += m.slideJumpCount || 0;
  career.totalWallBounces += m.wallBounceCount || 0;
  career.totalCombatJumps += m.combatJumpCount || 0;
  career.totalHeals += m.healsAttempted || 0;
  career.totalReloads += m.reloadsCount || 0;
  career.totalShieldCracks += m.shieldCracksCaused || 0;

  const wid = normalizeWeaponId(m.preferredWeapon);
  if (!career.weaponStats[wid]) career.weaponStats[wid] = { rounds: 0, wins: 0, damage: 0 };
  career.weaponStats[wid].rounds += 1;
  if (playerWon) career.weaponStats[wid].wins += 1;
  career.weaponStats[wid].damage += m.damageDealt || 0;

  const addAvg = (key, val) => {
    if (val === null || val === undefined || Number.isNaN(val)) return;
    if (!career.avg[key]) career.avg[key] = { s: 0, n: 0 };
    career.avg[key].s += val;
    career.avg[key].n += 1;
  };
  addAvg('trackErr', m.avgTrackErrDeg);
  addAvg('aimBiasHoriz', m.aimBiasHorizDeg);
  addAvg('aimBiasVert', m.aimBiasVertDeg);
  addAvg('reaction', m.avgReaction);
  addAvg('flickSpeed', m.avgFlickSpeed);
  addAvg('strafeHz', m.strafeSwitchHz);
  addAvg('strafeLeft', m.strafeLeftRatio);
  addAvg('mirrorBias', m.mirrorBias);
  addAvg('stationaryFire', m.stationaryFireRate);
  addAvg('crouchFire', m.crouchFireRate);
  addAvg('adsClose', m.adsCloseRate);
  addAvg('adsMid', m.adsMidRate);
  addAvg('combatSpeed', m.avgCombatSpeed);
  addAvg('engageRange', m.preferredRange);
  addAvg('coverUsage', m.coverUsage);
  addAvg('aggressionOnCrack', m.aggressionOnCrack);
  addAvg('retreatOnCracked', m.retreatOnCracked);

  const roundReport = buildPerformanceAnalysis(m, playerWon);
  career.recentRounds.push({
    won: Boolean(playerWon),
    grade: roundReport.grade,
    score: roundReport.gradeScore,
    accPct: m.accuracy !== null ? Math.round(m.accuracy * 100) : null,
    trackErr: m.avgTrackErrDeg !== null ? Math.round(m.avgTrackErrDeg * 10) / 10 : null,
    dmg: m.damageDealt || 0,
    mode: mKey,
    opponent: (opponentName || '').slice(0, 16),
  });
  if (career.recentRounds.length > 12) {
    career.recentRounds = career.recentRounds.slice(-12);
  }

  saveCareerProfile(career);
  return career;
}

/**
 * Synthesize the player's lifetime statistics, behavioral tendencies, strengths,
 * recent form trend, and personalized coaching drills into a Career Profile Report.
 */
export function buildCareerCoachReport(career) {
  const c = career || createEmptyCareerProfile();
  const rounds = c.roundsPlayed || 0;
  const getAvg = (key) => {
    const slot = c.avg?.[key];
    return slot && slot.n > 0 ? slot.s / slot.n : null;
  };

  if (rounds === 0) {
    return {
      hasData: false,
      roundsPlayed: 0,
      grade: '—',
      gradeScore: 0,
      archetype: 'UNRANKED RECRUIT',
      headlineStats: [
        { lbl: 'Rounds', val: '0' },
        { lbl: 'Win Rate', val: '—' },
        { lbl: 'Accuracy', val: '—' },
        { lbl: 'Headshot %', val: '—' },
        { lbl: 'Avg Damage', val: '—' },
        { lbl: 'Dmg Ratio', val: '—' },
        { lbl: 'Best Streak', val: '0' },
        { lbl: 'Main Gun', val: '—' },
      ],
      recentRounds: [],
      trendText: 'Play at least 1 round in any mode to unlock your lifetime profile and personal coaching plan.',
      tendencyBars: { aim: [], movement: [], tactics: [] },
      strengths: ['Complete your first duel to calibrate your baseline aim, movement, and tactical profile.'],
      coachingPlan: [
        {
          tag: 'GET STARTED',
          title: 'Play 3–5 Warmup Rounds',
          detail: 'Fight your Echo Bot, a Leaderboard rival, or a friend to populate lifetime aim bias, strafe habits, and personalized drills.',
        },
      ],
      modeSummary: [],
      weaponSummary: [],
    };
  }

  const winRate = c.wins / rounds;
  const acc = c.totalShotsFired >= 5 ? c.totalShotsHit / c.totalShotsFired : null;
  const hsRate = c.totalShotsHit >= 4 ? c.totalHeadshots / c.totalShotsHit : null;
  const adsAcc = c.totalAdsShots >= 5 ? c.totalAdsHits / c.totalAdsShots : null;
  const hipAcc = c.totalHipShots >= 5 ? c.totalHipHits / c.totalHipShots : null;
  const openAcc = c.totalOpeningShots >= 3 ? c.totalOpeningHits / c.totalOpeningShots : null;
  const avgDmg = Math.round(c.totalDamageDealt / rounds);
  const dmgRatio = c.totalDamageTaken > 0
    ? (c.totalDamageDealt / c.totalDamageTaken)
    : (c.totalDamageDealt > 0 ? 2.0 : 1.0);

  const trackErr = getAvg('trackErr');
  const aimBiasHoriz = getAvg('aimBiasHoriz');
  const aimBiasVert = getAvg('aimBiasVert');
  const reactSec = getAvg('reaction');
  const reactMs = reactSec !== null ? Math.round(reactSec * 1000) : null;
  const strafeHz = getAvg('strafeHz');
  const strafeLeft = getAvg('strafeLeft');
  const mirrorBias = getAvg('mirrorBias');
  const stationaryFire = getAvg('stationaryFire');
  const crouchFire = getAvg('crouchFire');
  const adsClose = getAvg('adsClose');
  const combatSpeed = getAvg('combatSpeed');
  const engageRange = getAvg('engageRange');
  const coverUsage = getAvg('coverUsage');
  const aggroCrack = getAvg('aggressionOnCrack');
  const retreatCracked = getAvg('retreatOnCracked');

  const slideJumpsPerRnd = c.totalSlideJumps / rounds;
  const wallBouncesPerRnd = c.totalWallBounces / rounds;
  const techPerRnd = slideJumpsPerRnd + wallBouncesPerRnd;

  // Favorite weapon
  let mainWeaponId = 'viper9';
  let mainWeaponRounds = 0;
  const weaponSummary = Object.entries(c.weaponStats || {})
    .map(([wid, st]) => {
      const id = normalizeWeaponId(wid);
      const w = WEAPONS[id];
      return {
        id,
        name: w?.shortName || id.toUpperCase(),
        rounds: st.rounds || 0,
        winPct: st.rounds > 0 ? Math.round((st.wins / st.rounds) * 100) : 0,
        avgDmg: st.rounds > 0 ? Math.round((st.damage || 0) / st.rounds) : 0,
      };
    })
    .filter((x) => x.rounds > 0)
    .sort((a, b) => b.rounds - a.rounds);
  if (weaponSummary.length > 0) {
    mainWeaponId = weaponSummary[0].id;
    mainWeaponRounds = weaponSummary[0].rounds;
  }
  const mainWeaponShort = mainWeaponRounds > 0
    ? (WEAPONS[mainWeaponId]?.shortName || mainWeaponId.toUpperCase())
    : '—';

  // Career Playstyle Archetype
  let archetype = 'BALANCED DUELIST';
  if (techPerRnd >= 2.2 && (combatSpeed || 0) >= 5.2) archetype = 'MOVEMENT DEMON';
  else if (hsRate !== null && hsRate >= 0.30 && (acc || 0) >= 0.32) archetype = 'HEADSHOT SURGEON';
  else if (trackErr !== null && trackErr <= 4.0 && (acc || 0) >= 0.36) archetype = 'BEAM TRACKER';
  else if ((crouchFire || 0) >= 0.30) archetype = 'CROUCH-STRAFE DEMON';
  else if ((coverUsage || 0) >= 0.34) archetype = 'COVER-PEEK TACTICIAN';
  else if ((engageRange || 14) < 10.8 && (aggroCrack ?? 0.5) >= 0.55) archetype = 'CLOSE-RANGE BRAWLER';
  else if ((engageRange || 14) > 16.2) archetype = 'RANGE CONTROL ANCHOR';

  // Career Composite Score (0..100)
  const accScore = acc !== null ? clamp01(acc / 0.52) * 28 : 11;
  const trackScore = trackErr !== null ? clamp01(1 - (trackErr - 2.0) / 10.0) * 22 : 10;
  const moveScore = (
    clamp01((combatSpeed || 3.5) / 6.2) * 10 +
    clamp01(1 - (stationaryFire || 0)) * 8 +
    clamp01(techPerRnd / 2.5) * 6
  );
  const winScore = winRate * 14 + clamp01((dmgRatio - 0.5) / 1.3) * 12;
  const gradeScore = Math.round(Math.max(0, Math.min(100, accScore + trackScore + moveScore + winScore)));
  const grade = gradeScore >= 84 ? 'S'
    : gradeScore >= 70 ? 'A'
    : gradeScore >= 54 ? 'B'
    : gradeScore >= 38 ? 'C'
    : 'D';

  // Recent Form Trend (compare last half vs earlier half of recentRounds)
  const recent = c.recentRounds || [];
  let trendText = `${c.wins}W – ${c.losses}L across ${rounds} lifetime round${rounds === 1 ? '' : 's'}.`;
  if (recent.length >= 4) {
    const mid = Math.floor(recent.length / 2);
    const earlier = recent.slice(0, mid);
    const latest = recent.slice(mid);
    const meanProp = (arr, fn) => {
      const vals = arr.map(fn).filter((v) => v !== null && v !== undefined);
      return vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
    };
    const oldScore = meanProp(earlier, (r) => r.score);
    const newScore = meanProp(latest, (r) => r.score);
    const oldAcc = meanProp(earlier, (r) => r.accPct);
    const newAcc = meanProp(latest, (r) => r.accPct);
    const parts = [];
    if (oldScore !== null && newScore !== null) {
      const diff = Math.round(newScore - oldScore);
      if (diff >= 4) parts.push(`Rating trending UP (+${diff} pts recently)`);
      else if (diff <= -4) parts.push(`Rating dipped ${diff} pts recently`);
      else parts.push('Form is steady across recent rounds');
    }
    if (oldAcc !== null && newAcc !== null && Math.abs(newAcc - oldAcc) >= 3) {
      const ad = Math.round(newAcc - oldAcc);
      parts.push(`Accuracy ${ad > 0 ? '+' : ''}${ad}%`);
    }
    if (c.currentStreak >= 3) parts.push(`🔥 ${c.currentStreak}-win streak`);
    trendText = parts.join(' · ') || trendText;
  }

  // Tendency Bars (3 columns)
  const precisionPct = trackErr !== null ? Math.round(clamp01(1 - (trackErr - 1.5) / 11.0) * 100) : 0;
  const reactPct = reactMs !== null ? Math.round(clamp01(1 - (reactMs - 140) / 420) * 100) : 0;
  const aimBars = [
    { label: 'Tracking Precision', val: trackErr !== null ? `${precisionPct}% (${trackErr.toFixed(1)}°)` : '—', pct: precisionPct },
    { label: 'Reaction Speed', val: reactMs !== null ? `${reactMs}ms` : '—', pct: reactPct },
    { label: '1st-Shot Accuracy', val: openAcc !== null ? `${Math.round(openAcc * 100)}%` : '—', pct: openAcc !== null ? Math.round(openAcc * 100) : 0 },
    {
      label: 'ADS vs. Hipfire Acc',
      val: (adsAcc !== null || hipAcc !== null)
        ? `${adsAcc !== null ? Math.round(adsAcc * 100) + '%' : '—'} / ${hipAcc !== null ? Math.round(hipAcc * 100) + '%' : '—'}`
        : '—',
      pct: adsAcc !== null ? Math.round(adsAcc * 100) : (hipAcc !== null ? Math.round(hipAcc * 100) : 0),
    },
    {
      label: 'Crosshair Bias',
      val: (aimBiasVert !== null || aimBiasHoriz !== null)
        ? `${aimBiasVert !== null ? (aimBiasVert >= 0 ? '+' : '') + aimBiasVert.toFixed(1) + '° V' : ''} ${aimBiasHoriz !== null ? '· ' + (aimBiasHoriz >= 0 ? 'R +' : 'L ') + aimBiasHoriz.toFixed(1) + '°' : ''}`.trim()
        : 'Centered',
      pct: Math.round(clamp01(1 - (Math.abs(aimBiasVert || 0) + Math.abs(aimBiasHoriz || 0)) / 8) * 100),
    },
  ];

  const leftPct = strafeLeft !== null ? Math.round(strafeLeft * 100) : 50;
  const antiMirrorPct = mirrorBias !== null ? Math.round((1 - mirrorBias) * 100) : 50;
  const moveBars = [
    { label: 'Strafe Cadence', val: strafeHz !== null ? `${strafeHz.toFixed(1)} Hz` : '—', pct: strafeHz !== null ? Math.round(clamp01(strafeHz / 3.0) * 100) : 0 },
    { label: 'Left / Right Balance', val: strafeLeft !== null ? `${leftPct}% L / ${100 - leftPct}% R` : '—', pct: leftPct },
    { label: 'Anti-Mirror Dodge', val: mirrorBias !== null ? `${antiMirrorPct}% evasive` : '—', pct: antiMirrorPct },
    { label: 'Crouch-Strafe Rate', val: crouchFire !== null ? `${Math.round(crouchFire * 100)}%` : '—', pct: crouchFire !== null ? Math.round(clamp01(crouchFire * 1.4) * 100) : 0 },
    { label: 'Combat Tempo & Tech', val: `${combatSpeed !== null ? combatSpeed.toFixed(1) + ' m/s · ' : ''}${slideJumpsPerRnd.toFixed(1)} SJ/r`, pct: Math.round(clamp01((combatSpeed || 3) / 6.5) * 100) },
  ];

  const tacBars = [
    { label: 'Avg Duel Range', val: engageRange !== null ? `${engageRange.toFixed(1)}m` : '—', pct: engageRange !== null ? Math.round(clamp01(engageRange / 22) * 100) : 50 },
    { label: 'Cover Discipline', val: coverUsage !== null ? `${Math.round(coverUsage * 100)}%` : '—', pct: coverUsage !== null ? Math.round(clamp01(coverUsage / 0.5) * 100) : 0 },
    { label: 'Push On Shield Crack', val: aggroCrack !== null ? `${Math.round(aggroCrack * 100)}%` : '—', pct: aggroCrack !== null ? Math.round(aggroCrack * 100) : 0 },
    { label: 'Disengage When Cracked', val: retreatCracked !== null ? `${Math.round(retreatCracked * 100)}%` : '—', pct: retreatCracked !== null ? Math.round(retreatCracked * 100) : 0 },
    { label: 'Close-Range Hipfire %', val: adsClose !== null ? `${Math.round((1 - adsClose) * 100)}% hip` : '—', pct: adsClose !== null ? Math.round((1 - adsClose) * 100) : 0 },
  ];

  // Strengths
  const strengths = [];
  if (trackErr !== null && trackErr <= 4.2) {
    strengths.push(`Consistent tracking (${trackErr.toFixed(1)}° lifetime avg error) keeps high DPS on strafing targets.`);
  }
  if (hsRate !== null && hsRate >= 0.25) {
    strengths.push(`Strong head-level crosshair discipline (${Math.round(hsRate * 100)}% career headshot ratio).`);
  }
  if (reactMs !== null && reactMs <= 245) {
    strengths.push(`Fast target acquisition (${reactMs}ms average reaction on first sight).`);
  }
  if (strafeLeft !== null && Math.abs(strafeLeft - 0.5) <= 0.12 && (stationaryFire || 0) < 0.22) {
    strengths.push(`Unpredictable, balanced A/D strafing (${leftPct}% L / ${100 - leftPct}% R) while firing.`);
  }
  if (techPerRnd >= 1.8) {
    strengths.push(`Active Apex movement tech (${slideJumpsPerRnd.toFixed(1)} slide-jumps & ${wallBouncesPerRnd.toFixed(1)} wall-bounces per round).`);
  }
  if (crouchFire !== null && crouchFire >= 0.24) {
    strengths.push(`Good crouch-strafe rhythm (${Math.round(crouchFire * 100)}% of firing) makes headshots harder for opponents.`);
  }
  if (coverUsage !== null && coverUsage >= 0.26) {
    strengths.push(`Disciplined cover usage (${Math.round(coverUsage * 100)}% of duel time protected).`);
  }
  if (aggroCrack !== null && aggroCrack >= 0.62) {
    strengths.push(`Decisive follow-through after cracking enemy shields (${Math.round(aggroCrack * 100)}% push rate).`);
  }
  if (dmgRatio >= 1.25) {
    strengths.push(`Winning damage trades consistently (${dmgRatio.toFixed(2)}× damage dealt vs. taken).`);
  }
  if (strengths.length === 0) {
    strengths.push(`Solid foundation across ${rounds} round${rounds === 1 ? '' : 's'} (${avgDmg} avg damage per round) — focus on the top drills below to level up fast.`);
  }

  // Personalized Improvement Plan & Coaching Advice (ranked by impact)
  const advice = [];

  if (stationaryFire !== null && stationaryFire >= 0.25) {
    const pct = Math.round(stationaryFire * 100);
    advice.push({
      priority: 96,
      tag: 'MOVEMENT',
      title: `Stop Planting Your Feet While Firing (${pct}% Stationary)`,
      detail: `Across your career, you stand nearly still during ${pct}% of firing ticks. Drill: force continuous left/right strafing before pressing fire — in Apex, strafing also triggers Recoil Smoothing to tighten your spray.`,
    });
  }

  if (trackErr !== null && trackErr >= 5.8) {
    advice.push({
      priority: 92,
      tag: 'AIM',
      title: `Tighten Mid-Spray Tracking (${trackErr.toFixed(1)}° Avg Error)`,
      detail: `Your crosshair drifts ${trackErr.toFixed(1)}° off-target during sprays. Try lowering your ADS sensitivity by 0.10–0.15 in Settings (now independent from Look sens!) and track the target smoothly instead of over-flicking.`,
    });
  }

  if (aimBiasVert !== null && aimBiasVert <= -1.4) {
    advice.push({
      priority: 86,
      tag: 'AIM',
      title: `Raise Your Default Crosshair Height (${aimBiasVert.toFixed(1)}° Low)`,
      detail: `You tend to aim slightly low toward stomach/legs. Drill: pre-aim at upper-chest/chin level around corners — even 1–2 extra headshots per mag will cut your time-to-kill drastically.`,
    });
  } else if (aimBiasVert !== null && aimBiasVert >= 2.1 && (hsRate === null || hsRate < 0.24)) {
    advice.push({
      priority: 84,
      tag: 'AIM',
      title: `Control Vertical Recoil Kick (+${aimBiasVert.toFixed(1)}° High)`,
      detail: `Your sprays climb above the target mid-magazine. Pull down slightly earlier during the first 6 bullets, or practice burst-resetting with the Pulse-30 / Anvil-47.`,
    });
  }

  if (aimBiasHoriz !== null && Math.abs(aimBiasHoriz) >= 1.8) {
    const side = aimBiasHoriz > 0 ? 'right' : 'left';
    advice.push({
      priority: 74,
      tag: 'AIM',
      title: `Correct Your ${side.toUpperCase()} Horizontal Drift (${aimBiasHoriz > 0 ? '+' : ''}${aimBiasHoriz.toFixed(1)}°)`,
      detail: `Your tracking consistently trails slightly ${side} of your opponent. Focus on leading slightly toward the opposite side when enemies switch strafe directions.`,
    });
  }

  if (strafeLeft !== null && Math.abs(strafeLeft - 0.5) >= 0.14) {
    const fav = strafeLeft > 0.5 ? `LEFT (${leftPct}%)` : `RIGHT (${100 - leftPct}%)`;
    advice.push({
      priority: 85,
      tag: 'MOVEMENT',
      title: `Break Your ${fav} Strafe Habit`,
      detail: `You lean heavily on strafing ${fav}. Skilled players and high-sync Echo Bots read one-sided strafes fast. Drill: consciously start engagements moving the opposite direction and vary short/long strafe intervals.`,
    });
  }

  if (adsClose !== null && adsClose >= 0.65) {
    const pct = Math.round(adsClose * 100);
    advice.push({
      priority: 82,
      tag: 'AIM',
      title: `Hipfire More Inside 11m (${pct}% Close-Range ADS)`,
      detail: `ADSing at point-blank slows your strafe speed dramatically. Use hipfire with the Viper-9, Stalker-5, or Shatter-11 under 10m — or briefly tap ADS then release to tighten hipfire spread.`,
    });
  }

  if (coverUsage !== null && coverUsage < 0.18) {
    const pct = Math.round(coverUsage * 100);
    advice.push({
      priority: 83,
      tag: 'POSITIONING',
      title: `Play Closer to Cover (${pct}% Career Cover Time)`,
      detail: `You spend most of your duels fully exposed in the open. Apply the 60/40 rule: keep at least one pillar or ramp within a single slide distance so you can duck behind cover during every reload.`,
    });
  }

  if (retreatCracked !== null && retreatCracked < 0.36) {
    advice.push({
      priority: 80,
      tag: 'TACTICS',
      title: `Reset When Your Shield Cracks (${Math.round(retreatCracked * 100)}% Disengage)`,
      detail: `You frequently stay in the open on flesh HP after losing shields. With Shield Cells restoring +50 Shield/HP, breaking LOS for 2.3s to pop a Cell turns lost duels into wins.`,
    });
  }

  if (aggroCrack !== null && aggroCrack < 0.40) {
    advice.push({
      priority: 77,
      tag: 'TACTICS',
      title: `Punish Enemy Shield Cracks (${Math.round(aggroCrack * 100)}% Push Rate)`,
      detail: `When you hear the enemy shield crack, you tend to hold back and let them recover. Chain a Shift+Space slide-jump forward to close distance before they can pop a +50 Cell.`,
    });
  }

  if (techPerRnd < 0.9) {
    advice.push({
      priority: 70,
      tag: 'MOVEMENT',
      title: `Add Slide-Jumps & Wall-Bounces (${slideJumpsPerRnd.toFixed(1)} SJ/Round)`,
      detail: `Press Shift + Space while moving forward to burst out of cover at 11+ m/s, and tap Space near walls midair to wall-bounce over enemy crosshairs.`,
    });
  }

  if (crouchFire !== null && crouchFire < 0.12) {
    advice.push({
      priority: 66,
      tag: 'MOVEMENT',
      title: `Mix In Crouch-Strafing (${Math.round(crouchFire * 100)}% Crouch-Fire)`,
      detail: `Weaving 1–2 quick crouches mid-spray ducks enemy headshots without ruining your own aim.`,
    });
  }

  if (reactMs !== null && reactMs >= 340) {
    advice.push({
      priority: 75,
      tag: 'AIM',
      title: `Speed Up First-Sight Reaction (${reactMs}ms Avg)`,
      detail: `Keep your crosshair pre-aimed at the edge of cover where the opponent is most likely to peek so you only need a micro-adjustment to start firing.`,
    });
  }

  advice.sort((a, b) => b.priority - a.priority);
  const coachingPlan = advice.slice(0, 4);
  if (coachingPlan.length === 0) {
    coachingPlan.push({
      tag: 'MASTERY',
      title: 'Push Against Top Leaderboard Echo Bots',
      detail: 'Your fundamentals across aim, movement, and positioning are well-rounded! Challenge Rank #1–#3 bots on the Leaderboard or test off-meta precision loadouts like Hawk-45 + Shatter-11.',
    });
  }

  const modeLabels = { bot: 'Bot Training', practice: 'Practice 1v1', challenger: 'Ladder 1v1', pvp: 'Friend 1v1', coop: '2v2 Co-op' };
  const modeSummary = Object.entries(c.modeStats || {})
    .map(([k, st]) => ({
      label: modeLabels[k] || k,
      wins: st.w || 0,
      losses: st.l || 0,
      total: (st.w || 0) + (st.l || 0),
    }))
    .filter((m) => m.total > 0);

  return {
    hasData: true,
    roundsPlayed: rounds,
    grade,
    gradeScore,
    archetype,
    headlineStats: [
      { lbl: 'Record (W-L)', val: `${c.wins}–${c.losses}` },
      { lbl: 'Win Rate', val: `${Math.round(winRate * 100)}%` },
      { lbl: 'Accuracy', val: acc !== null ? `${Math.round(acc * 100)}%` : '—' },
      { lbl: 'Headshot %', val: hsRate !== null ? `${Math.round(hsRate * 100)}%` : '—' },
      { lbl: 'Avg Damage', val: String(avgDmg) },
      { lbl: 'Dmg Ratio', val: `${dmgRatio.toFixed(2)}×` },
      { lbl: 'Best Streak', val: `${c.bestStreak}W` },
      { lbl: 'Main Gun', val: mainWeaponShort },
    ],
    recentRounds: recent,
    trendText,
    tendencyBars: { aim: aimBars, movement: moveBars, tactics: tacBars },
    strengths: strengths.slice(0, 3),
    coachingPlan,
    modeSummary,
    weaponSummary: weaponSummary.slice(0, 4),
  };
}
