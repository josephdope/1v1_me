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
    this.adsTicksClose = 0;
    this.fireTicksClose = 0;
    this.adsTicksMid = 0;
    this.fireTicksMid = 0;

    this.trackingErrSum = 0;
    this.trackingErrCount = 0;
    this.flickSpeedSamples = [];
    this.reactionSamples = [];
    this._wasVisible = false;
    this._losStartTime = 0;
    this._reactedThisSight = false;

    // Movement & strafe accumulators
    this.combatTicks = 0;
    this.crouchFireTicks = 0;
    this.combatJumpCount = 0;
    this.slideJumpCount = 0;
    this.slideCount = 0;
    this.wallBounceCount = 0;
    this.lastStrafeSign = 0;
    this.strafeSwitches = 0;
    this.strafeActiveTicks = 0;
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
    this.coverTicks = 0;
    this.pushOnCrackSamples = [];
    this.retreatOnCrackedSamples = [];
    this.healsAttempted = 0;
    this.weaponTicks = { viper9: 0, pulse30: 0, anvil47: 0, stalker5: 0, hawk45: 0, shatter11: 0 };
  }

  recordShot(shotInfo) {
    this.shotsFired += 1;
    if (shotInfo.hit) {
      this.shotsHit += 1;
      this.damageDealt += shotInfo.damage;
      if (shotInfo.isHeadshot) this.headshots += 1;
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

    // Distance & cover usage
    this.distSum += horizDist;
    this.distCount += 1;
    if (!los) this.coverTicks += 1;

    // Aim error relative to opponent torso/head
    const look = getLookDirection(player.yaw, player.pitch);
    const dot = Math.max(-1, Math.min(1, (look.x * dx + look.y * dy + look.z * dz) / dist3D));
    const aimErrDeg = (Math.acos(dot) * 180) / Math.PI;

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
    if (inCombat) {
      this.combatTicks += 1;
      if (input.fire) {
        this.trackingErrSum += aimErrDeg;
        this.trackingErrCount += 1;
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

      // Strafe switch frequency & mirror/anti-mirror analysis
      const strafeSign = input.moveRight > 0.25 ? 1 : input.moveRight < -0.25 ? -1 : 0;
      if (strafeSign !== 0) {
        this.strafeActiveTicks += 1;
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
    const adsCloseRate = this.fireTicksClose >= 10 ? this.adsTicksClose / this.fireTicksClose : null;
    const adsMidRate = this.fireTicksMid >= 10 ? this.adsTicksMid / this.fireTicksMid : null;

    const avgDist = this.distCount > 0 ? this.distSum / this.distCount : null;
    const coverUsage = this.ticks > 30 ? this.coverTicks / this.ticks : null;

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
      accuracy,
      headshotRate,
      avgTrackErrDeg,
      avgReaction,
      avgFlickSpeed,
      mirrorBias,
      strafeSwitchHz,
      crouchFireRate,
      adsCloseRate,
      adsMidRate,
      slideJumpCount: this.slideJumpCount,
      wallBounceCount: this.wallBounceCount,
      slideJumpRate,
      wallBounceRate,
      combatJumpRate,
      preferredRange: avgDist,
      coverUsage,
      aggressionOnCrack,
      retreatOnCracked,
      healsAttempted: this.healsAttempted,
      preferredWeapon,
      recordedClips: this.recordedClips.slice(0, 6),
    };
  }
}

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}
