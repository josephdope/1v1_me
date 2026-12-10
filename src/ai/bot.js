import { createEmptyInput, getEyePosition, wrapAngle } from '../sim/fighter.js';
import { hasLineOfSight, raycastArena } from '../sim/arena.js';
import { HEALTH, WEAPONS } from '../sim/constants.js';

/**
 * Adaptive Bot Controller.
 * Produces an InputFrame identical to the human player, driven by:
 *   1. Humanized Spring-Damper Aim Controller (reaction delay, tracking wobble, flick speed, headshot bias)
 *   2. Cloned Movement & Strafe Engine (replays player micro-strafe clips + mirror/anti-mirror + crouch-spam + slide-jumps + wall-bounce)
 *   3. Learned Tactical Utility AI (PUSH, STRAFE_DUEL, PLAY_COVER, SLIDE_PEEK, RETREAT_HEAL)
 */
export class AdaptiveBotBrain {
  constructor(profile) {
    this.profile = profile;
    this.reset();
  }

  setProfile(profile) {
    this.profile = profile;
  }

  reset() {
    this.time = 0;
    this.state = 'SLIDE_PEEK';
    this.stateTimer = 0;
    this.targetSpot = null;

    // Aim controller state
    this.losTime = 0;
    this.aimYaw = Math.PI;
    this.aimPitch = 0;
    this.aimVelYaw = 0;
    this.aimVelPitch = 0;
    this.noisePhaseA = Math.random() * 100;
    this.noisePhaseB = Math.random() * 100;
    this.aimHeadTarget = false;
    this.aimHeadSwitchTimer = 0;

    // Strafe / movement state
    this.strafeDir = Math.random() < 0.5 ? -1 : 1;
    this.strafeTimer = 0.4;
    this.crouchPulseTimer = 0;
    this.crouchActive = false;
    this.slideIntentTimer = 0;
    this.wantSlideJump = false;

    // Active cloned player strafe clip
    this.activeClip = null;
    this.clipIndex = 0;
    this.clipAccum = 0;
    this.clipMirror = 1;
    this.rookieHesitateTimer = 0;

    // Debug status string for HUD
    this.currentIntentLabel = 'ENGAGING';
  }

  computeInput(bot, opponent, dt, arena) {
    this.time += dt;
    const p = this.profile;
    const input = createEmptyInput();

    if (!bot.alive || !opponent.alive) {
      input.yaw = bot.yaw;
      input.pitch = bot.pitch;
      return input;
    }

    // Bot spawns already equipped with player's preferred weapon via resetFighter; keep Slot 1 active
    if (this.time < 0.15 && bot.activeSlot !== 0) {
      input.weaponSlot = 1;
    }

    const botEye = getEyePosition(bot);
    const oppHead = {
      x: opponent.pos.x,
      y: opponent.pos.y + opponent.currentHeight - 0.18,
      z: opponent.pos.z,
    };
    const oppChest = {
      x: opponent.pos.x,
      y: opponent.pos.y + opponent.currentHeight * 0.62,
      z: opponent.pos.z,
    };

    const dx = opponent.pos.x - bot.pos.x;
    const dz = opponent.pos.z - bot.pos.z;
    const horizDist = Math.hypot(dx, dz) || 0.01;
    const los = hasLineOfSight(arena, botEye, oppChest) || hasLineOfSight(arena, botEye, oppHead);

    if (los) this.losTime += dt;
    else this.losTime = Math.max(0, this.losTime - dt * 2.5);

    // --- 1. TACTICAL UTILITY AI ---
    this.stateTimer -= dt;
    if (this.stateTimer <= 0) {
      this.chooseTacticalState(bot, opponent, horizDist, los, arena);
    }

    // --- 2. MOVEMENT & CLONED STRAFE ENGINE ---
    this.computeMovement(bot, opponent, input, dt, arena, horizDist, los);

    // --- 3. HUMANIZED SPRING-DAMPER AIM CONTROLLER ---
    this.computeAimAndFire(bot, opponent, input, dt, horizDist, los, botEye, oppChest, oppHead);

    return input;
  }

  chooseTacticalState(bot, opponent, horizDist, los, arena) {
    const p = this.profile;
    const myHpFrac = (bot.hp + bot.shield) / (HEALTH.MAX_HP + HEALTH.MAX_SHIELD);
    const oppCracked = opponent.shield <= 0;
    const myCracked = bot.shield <= 0;
    const needReload = bot.reloadTimer > 0 || bot.ammo[bot.weaponId] <= 3;

    // Score each candidate action using the learned Player DNA weights
    let scorePush = 0.35 + (horizDist > p.preferredRange + 2.5 ? 0.35 : 0);
    if (oppCracked) scorePush += p.aggressionOnCrack * 0.95;
    if (myCracked) scorePush -= 0.35;

    let scoreDuel = 0.56 + (Math.abs(horizDist - p.preferredRange) < 5.5 ? 0.34 : 0) + (los ? 0.34 : -0.35);

    let scoreCover = 0.20 + p.coverUsage * 0.72 + (needReload ? 0.65 : 0);
    if (myCracked) scoreCover += p.retreatOnCracked * 0.6;

    let scoreSlidePeek = 0.25 + p.slideJumpRate * 0.75 + (!los ? 0.35 : 0);

    let scoreHeal = 0;
    if (bot.shield <= 55 && myHpFrac < 0.78) {
      scoreHeal = p.healTendency * 0.85 + (myCracked ? p.retreatOnCracked * 0.65 : 0) + (!los ? 0.3 : 0);
    }

    // Add tiny stochasticity so rounds stay dynamic
    scorePush += Math.random() * 0.14;
    scoreDuel += Math.random() * 0.14;
    scoreCover += Math.random() * 0.14;
    scoreSlidePeek += Math.random() * 0.14;
    scoreHeal += Math.random() * 0.12;

    const best = Math.max(scorePush, scoreDuel, scoreCover, scoreSlidePeek, scoreHeal);
    if (best === scoreHeal && scoreHeal > 0.55) {
      this.state = 'RETREAT_HEAL';
      this.currentIntentLabel = 'DISENGAGING TO HEAL';
      this.stateTimer = 1.6;
      this.targetSpot = this.findBestCoverSpot(bot, opponent, arena, true);
    } else if (best === scoreCover) {
      this.state = 'PLAY_COVER';
      this.currentIntentLabel = 'PLAYING COVER';
      this.stateTimer = 1.1;
      this.targetSpot = this.findBestCoverSpot(bot, opponent, arena, false);
    } else if (best === scoreSlidePeek) {
      this.state = 'SLIDE_PEEK';
      this.currentIntentLabel = 'SLIDE PEEKING';
      this.stateTimer = 1.05;
      this.slideIntentTimer = 0.45;
      this.wantSlideJump = Math.random() < (0.35 + p.slideJumpRate * 0.6);
    } else if (best === scorePush) {
      this.state = 'PUSH';
      this.currentIntentLabel = oppCracked ? 'PUSHING CRACK' : 'CLOSING GAP';
      this.stateTimer = 0.95;
    } else {
      this.state = 'STRAFE_DUEL';
      this.currentIntentLabel = 'STRAFE DUELING';
      this.stateTimer = 1.15;
    }
  }

  findBestCoverSpot(bot, opponent, arena, prioritizeHide) {
    let bestSpot = arena.coverSpots[0];
    let bestScore = -Infinity;
    for (const spot of arena.coverSpots) {
      const distBot = Math.hypot(spot.x - bot.pos.x, spot.z - bot.pos.z);
      const distOpp = Math.hypot(spot.x - opponent.pos.x, spot.z - opponent.pos.z);
      const spotEye = { x: spot.x, y: 1.2, z: spot.z };
      const oppEye = { x: opponent.pos.x, y: 1.5, z: opponent.pos.z };
      const exposed = hasLineOfSight(arena, spotEye, oppEye);

      let score = -distBot * 0.35;
      if (prioritizeHide) {
        score += exposed ? -6.0 : 5.0;
        score += Math.min(distOpp, 18) * 0.25;
      } else {
        // Cover near player's preferred fighting range
        score += exposed ? -1.8 : 2.5;
        score -= Math.abs(distOpp - this.profile.preferredRange) * 0.3;
      }
      if (score > bestScore) {
        bestScore = score;
        bestSpot = spot;
      }
    }
    return bestSpot;
  }

  computeMovement(bot, opponent, input, dt, arena, horizDist, los) {
    const p = this.profile;
    const toOppX = (opponent.pos.x - bot.pos.x) / horizDist;
    const toOppZ = (opponent.pos.z - bot.pos.z) / horizDist;

    // Bot facing basis
    const fwdX = -Math.sin(bot.yaw);
    const fwdZ = -Math.cos(bot.yaw);
    const rightX = Math.cos(bot.yaw);
    const rightZ = -Math.sin(bot.yaw);

    // Desired world movement direction
    let desiredX = 0;
    let desiredZ = 0;

    if (this.state === 'RETREAT_HEAL' || this.state === 'PLAY_COVER') {
      const spot = this.targetSpot || { x: 0, z: 0 };
      const sdx = spot.x - bot.pos.x;
      const sdz = spot.z - bot.pos.z;
      const sDist = Math.hypot(sdx, sdz);
      if (sDist > 1.1) {
        const toSpotX = sdx / sDist;
        const toSpotZ = sdz / sDist;
        if (los) {
          // Weave laterally while moving to cover under fire instead of running in a straight line
          this.updateProceduralStrafe(bot, opponent, dt, horizDist, arena);
          desiredX = toSpotX * 0.72 + (-toOppZ * this.strafeDir) * 0.68;
          desiredZ = toSpotZ * 0.72 + (toOppX * this.strafeDir) * 0.68;
        } else {
          desiredX = toSpotX;
          desiredZ = toSpotZ;
        }
        input.sprint = !los && sDist > 3.2;
      } else {
        // At cover: peek or heal
        if (this.state === 'RETREAT_HEAL' && !los && bot.shield < HEALTH.MAX_SHIELD) {
          input.heal = true;
          input.crouch = true;
        } else {
          // Micro jiggle peek around cover
          this.updateProceduralStrafe(bot, opponent, dt, horizDist, arena);
          desiredX = rightX * this.strafeDir;
          desiredZ = rightZ * this.strafeDir;
        }
      }
    } else if (this.state === 'SLIDE_PEEK') {
      // Sprint diagonally around cover and pop a slide-jump if player uses them!
      const flankSign = this.strafeDir || 1;
      const perpX = -toOppZ * flankSign;
      const perpZ = toOppX * flankSign;
      desiredX = toOppX * 0.48 + perpX * 0.88;
      desiredZ = toOppZ * 0.48 + perpZ * 0.88;
      input.sprint = true;
      this.slideIntentTimer -= dt;
      const speed = Math.hypot(bot.vel.x, bot.vel.z);
      if (this.slideIntentTimer <= 0 && speed >= 6.4 && bot.grounded && bot.slideBoostCooldown <= 0) {
        input.crouch = true;
      }
      if (bot.sliding && this.wantSlideJump && Math.random() < dt * 4.5) {
        input.jump = true;
        input.jumpPressed = true;
        this.wantSlideJump = false;
      }
    } else if (this.state === 'PUSH') {
      // Push forward while actively zig-zag strafing in fights
      this.updateProceduralStrafe(bot, opponent, dt, horizDist, arena);
      const approach = horizDist > Math.max(5.0, p.preferredRange * 0.72) ? 0.62 : 0.22;
      const lateral = los ? 0.92 : 0.68;
      desiredX = toOppX * approach + (-toOppZ * this.strafeDir) * lateral;
      desiredZ = toOppZ * approach + (toOppX * this.strafeDir) * lateral;
      input.sprint = !los || horizDist > 12;
      if (input.sprint && Math.hypot(bot.vel.x, bot.vel.z) > 6.5 && p.slideJumpRate > 0.35 && bot.slideBoostCooldown <= 0 && Math.random() < dt * p.slideJumpRate * 1.4) {
        input.crouch = true;
      }
    } else {
      // STRAFE_DUEL: Cloned player micro-strafe clips unlock gradually with syncLevel!
      const sync = p.syncLevel !== undefined ? p.syncLevel : 0.7;
      const clipProb = sync > 0.2 ? Math.min(0.72, (sync - 0.15) * 0.85) : 0;
      if (!this.activeClip && p.strafeClips && p.strafeClips.length > 0 && los && Math.random() < clipProb) {
        this.activeClip = p.strafeClips[Math.floor(Math.random() * p.strafeClips.length)];
        this.clipIndex = 0;
        this.clipAccum = 0;
        this.clipMirror = Math.random() < 0.5 ? 1 : -1;
      }

      if (this.activeClip && los) {
        this.clipAccum += dt;
        if (this.clipAccum >= 1 / 15) {
          this.clipAccum -= 1 / 15;
          this.clipIndex += 1;
        }
        if (this.clipIndex >= this.activeClip.length) {
          this.activeClip = null;
        } else {
          const step = this.activeClip[this.clipIndex];
          const rangePull = horizDist > p.preferredRange + 2.5 ? 0.32 : horizDist < p.preferredRange - 3 ? -0.32 : 0;
          let localR = step.r * this.clipMirror;
          if (Math.abs(localR) < 0.25) {
            this.updateProceduralStrafe(bot, opponent, dt, horizDist, arena);
            localR = this.strafeDir * 0.85;
          }
          const localF = Math.max(-1, Math.min(1, step.f * 0.40 + rangePull));
          desiredX = fwdX * localF + rightX * localR;
          desiredZ = fwdZ * localF + rightZ * localR;
          if (step.c) input.crouch = true;
          if (step.j && bot.grounded) {
            input.jump = true;
            input.jumpPressed = true;
          }
        }
      }

      if (!this.activeClip) {
        this.updateProceduralStrafe(bot, opponent, dt, horizDist, arena);
        const rangePull = horizDist > p.preferredRange + 2.5 ? 0.34 : horizDist < p.preferredRange - 2.5 ? -0.32 : 0.0;
        desiredX = toOppX * rangePull + (-toOppZ * this.strafeDir) * 1.0;
        desiredZ = toOppZ * rangePull + (toOppX * this.strafeDir) * 1.0;
      }
    }

    // Crouch-spam during active gunfights matching player's crouchFireRate (faster pulses for elite bots)
    if (los && !input.sprint && !bot.sliding) {
      this.crouchPulseTimer -= dt;
      if (this.crouchPulseTimer <= 0) {
        const elite = p.aimLockBoost || 0;
        this.crouchPulseTimer = (0.18 - elite * 0.06) + Math.random() * (0.22 - elite * 0.08);
        this.crouchActive = Math.random() < p.crouchFireRate;
      }
      if (this.crouchActive) input.crouch = true;

      // Occasional combat jump matching player's combatJumpRate
      if (bot.grounded && p.combatJumpRate > 0.15 && Math.random() < dt * p.combatJumpRate * 0.55) {
        input.jump = true;
        input.jumpPressed = true;
      }
    }

    // Wall-bounce maneuver when airborne next to a wall if player does wall-bounces
    if (!bot.grounded && bot.wallNormal && p.wallBounceRate > 0.15 && bot.wallBounceCooldown <= 0) {
      if (Math.random() < 0.3 + p.wallBounceRate * 0.7) {
        input.jump = true;
        input.jumpPressed = true;
      }
    }

    // Obstacle avoidance steering (short ray probes left/center/right)
    const dLen = Math.hypot(desiredX, desiredZ);
    if (dLen > 0.05) {
      desiredX /= dLen;
      desiredZ /= dLen;
      const steered = this.avoidObstacles(bot, desiredX, desiredZ, arena);
      desiredX = steered.x;
      desiredZ = steered.z;

      // Project world desired vector onto bot's local WASD axes
      // Keep natural strafe speed active even at low sync, scaling smoothly to full speed
      const syncMove = p.syncLevel !== undefined ? (0.82 + p.syncLevel * 0.18) : 1.0;
      input.moveForward = clamp((desiredX * fwdX + desiredZ * fwdZ) * syncMove, -1, 1);
      input.moveRight = clamp((desiredX * rightX + desiredZ * rightZ) * syncMove, -1, 1);
    }
  }

  updateProceduralStrafe(bot, opponent, dt, horizDist, arena = null) {
    const p = this.profile;
    const perpX = -(opponent.pos.z - bot.pos.z) / horizDist;
    const perpZ = (opponent.pos.x - bot.pos.x) / horizDist;

    // Immediately reverse strafe if the bot is about to run into a wall or cover on its strafe side
    if (arena) {
      const origin = { x: bot.pos.x, y: bot.pos.y + 0.7, z: bot.pos.z };
      const strafeHit = raycastArena(
        arena,
        origin,
        { x: perpX * this.strafeDir, y: 0, z: perpZ * this.strafeDir },
        1.75
      );
      if (strafeHit) {
        this.strafeDir = -this.strafeDir;
        this.strafeTimer = 0.35 + Math.random() * 0.35;
        return;
      }
    }

    this.strafeTimer -= dt;
    if (this.strafeTimer <= 0) {
      // Natural human combat strafe cadence floor (~1.25 Hz) scaling up cleanly for elite 70-100% bots
      const elite = p.aimLockBoost || 0;
      const effectiveHz = Math.max(1.25, (p.strafeSwitchHz || 1.2) * (1.15 + elite * 0.15));
      const basePeriod = 1 / effectiveHz;
      // Vary short-cuts and slightly longer swings so movement feels organic, not robotic
      const swingShape = Math.random() < 0.35 ? (0.45 + Math.random() * 0.35) : (0.65 + Math.random() * 0.65);
      const minCut = elite > 0.6 ? 0.13 : 0.20;
      this.strafeTimer = Math.max(minCut, Math.min(0.95, basePeriod * swingShape));

      // Compute opponent lateral velocity relative to line-of-sight
      const oppLat = opponent.vel.x * perpX + opponent.vel.z * perpZ;
      const prevDir = this.strafeDir;

      if (Math.abs(oppLat) > 1.2 && Math.random() < 0.65) {
        const oppSign = oppLat > 0 ? 1 : -1;
        // Mirror moves same lateral sign; anti-mirror moves opposite
        this.strafeDir = Math.random() < p.mirrorBias ? oppSign : -oppSign;
        // Avoid drifting in the exact same direction too long — force natural counter-cuts
        if (this.strafeDir === prevDir && Math.random() < 0.65) {
          this.strafeDir = -prevDir;
        }
      } else {
        this.strafeDir = -prevDir;
      }
    }
  }

  avoidObstacles(bot, dirX, dirZ, arena) {
    const origin = { x: bot.pos.x, y: bot.pos.y + 0.65, z: bot.pos.z };
    const hitCenter = raycastArena(arena, origin, { x: dirX, y: 0, z: dirZ }, 1.45);
    if (!hitCenter) return { x: dirX, y: 0, z: dirZ };

    // Probe +/- 55 degrees to steer smoothly around crates & pillars
    const ang = 0.95;
    const c = Math.cos(ang), s = Math.sin(ang);
    const leftX = dirX * c - dirZ * s;
    const leftZ = dirX * s + dirZ * c;
    const rightX = dirX * c + dirZ * s;
    const rightZ = -dirX * s + dirZ * c;

    const hitL = raycastArena(arena, origin, { x: leftX, y: 0, z: leftZ }, 2.2);
    const hitR = raycastArena(arena, origin, { x: rightX, y: 0, z: rightZ }, 2.2);
    const distL = hitL ? hitL.dist : 3.0;
    const distR = hitR ? hitR.dist : 3.0;

    return distL >= distR ? { x: leftX, z: leftZ } : { x: rightX, z: rightZ };
  }

  computeAimAndFire(bot, opponent, input, dt, horizDist, los, botEye, oppChest, oppHead) {
    const p = this.profile;
    const elite = Math.max(
      p.aimLockBoost || 0,
      clamp(1 - ((p.trackingErrorDeg ?? 6) - 0.35) / 2.2, 0, 1) * 0.65
    );

    // Periodically decide chest vs head target point according to headshotBias
    this.aimHeadSwitchTimer -= dt;
    if (this.aimHeadSwitchTimer <= 0) {
      this.aimHeadSwitchTimer = (0.45 - elite * 0.25) + Math.random() * (0.50 - elite * 0.25);
      this.aimHeadTarget = Math.random() < p.headshotBias;
    }

    const baseTarget = this.aimHeadTarget ? oppHead : oppChest;
    // Slight velocity lead for elite 70-100% bots so they don't lag behind fast side-strafers!
    const leadSec = los ? elite * 0.035 : 0;
    const targetPos = {
      x: baseTarget.x + (opponent.vel.x - bot.vel.x) * leadSec,
      y: baseTarget.y + (opponent.vel.y - bot.vel.y) * leadSec * 0.5,
      z: baseTarget.z + (opponent.vel.z - bot.vel.z) * leadSec,
    };

    // Smooth sinusoidal micro-sway scaled to trackingErrorDeg
    const errRad = (p.trackingErrorDeg * Math.PI) / 180;
    const wobbleYaw =
      (Math.sin(this.time * 3.1 + this.noisePhaseA) * 0.6 +
       Math.sin(this.time * 6.7 + this.noisePhaseB) * 0.4) * errRad;
    const wobblePitch =
      (Math.cos(this.time * 2.7 + this.noisePhaseB) * 0.6 +
       Math.sin(this.time * 5.9 + this.noisePhaseA) * 0.4) * errRad * 0.65;

    const tx = targetPos.x - botEye.x;
    const ty = targetPos.y - botEye.y;
    const tz = targetPos.z - botEye.z;
    const tHoriz = Math.hypot(tx, tz) || 0.01;
    const tDistSq = tx * tx + tz * tz + 0.01;

    const desiredYaw = Math.atan2(-tx, -tz) + wobbleYaw;
    const desiredPitch = Math.atan2(ty, tHoriz) + wobblePitch;

    // Velocity feedforward angular rate so 70%+ bots stay glued to fast-strafing opponents
    const relVx = opponent.vel.x - bot.vel.x;
    const relVz = opponent.vel.z - bot.vel.z;
    const targetYawRate = (tx * relVz - tz * relVx) / tDistSq; // exact d/dt atan2(-tx, -tz)

    // Spring-damper aim tracking scaled by syncLevel + elite precision lock
    const sync = p.syncLevel !== undefined ? p.syncLevel : 0.7;
    const yawDiff = wrapAngle(desiredYaw - this.aimYaw);
    const pitchDiff = desiredPitch - this.aimPitch;

    const stiffness = los ? (24 + sync * 64 + elite * 220) : (16 + sync * 24 + elite * 50);
    const damping = los ? Math.max(9 + sync * 7, Math.sqrt(stiffness) * 1.95) : (7 + sync * 4);
    const ffYaw = los ? targetYawRate * elite * 0.92 : 0;

    this.aimVelYaw += (yawDiff * stiffness - (this.aimVelYaw - ffYaw) * damping) * dt;
    this.aimVelPitch += (pitchDiff * stiffness - this.aimVelPitch * damping) * dt;

    const maxRateRad = (p.flickSpeedDeg * Math.PI) / 180;
    this.aimVelYaw = clamp(this.aimVelYaw, -maxRateRad, maxRateRad);
    this.aimVelPitch = clamp(this.aimVelPitch, -maxRateRad * 0.85, maxRateRad * 0.85);

    this.aimYaw = wrapAngle(this.aimYaw + this.aimVelYaw * dt);
    this.aimPitch = clamp(this.aimPitch + this.aimVelPitch * dt, -1.35, 1.35);

    // At 70-100% elite skill, apply progressive tracking lock so 70%+ beams and 95%+ is nearly unbeatable
    if (los && elite > 0.40) {
      const snap = clamp((elite - 0.40) / 0.60, 0, 1);
      const pull = snap * snap * 0.82;
      this.aimYaw = wrapAngle(this.aimYaw + wrapAngle(desiredYaw - this.aimYaw) * pull);
      this.aimPitch = clamp(this.aimPitch + (desiredPitch - this.aimPitch) * pull, -1.35, 1.35);
    }

    input.yaw = this.aimYaw;
    input.pitch = this.aimPitch;

    // Rookie bots hesitate between short bursts; trained & elite bots maintain relentless pressure
    if (this.rookieHesitateTimer > 0) {
      this.rookieHesitateTimer -= dt;
    } else if (sync < 0.45 && Math.random() < dt * (1.2 - sync * 2.2)) {
      this.rookieHesitateTimer = 0.25 + (1 - sync) * 0.35;
    }

    // Firing & ADS decision (respecting reaction time; elite bots ADS cleanly to eliminate hipfire bloom!)
    const postYawDiff = wrapAngle(desiredYaw - this.aimYaw);
    const postPitchDiff = desiredPitch - this.aimPitch;
    const totalAimErrDeg = (Math.hypot(postYawDiff, postPitchDiff) * 180) / Math.PI;
    const readyToShoot = los && this.losTime >= p.reactionTime && bot.healingTimer <= 0 && this.rookieHesitateTimer <= 0;
    const fireGateDeg = elite > 0.7 ? Math.max(3.2, p.trackingErrorDeg * 3.0) : Math.max(9.5, p.trackingErrorDeg * 2.2);

    const weapon = WEAPONS[bot.weaponId];
    if (readyToShoot && totalAimErrDeg < fireGateDeg) {
      input.fire = true;
      const adsProb = horizDist < 11.5 ? p.adsCloseRate : p.adsMidRate;
      const eliteAds = elite >= 0.42 && weapon.pellets === 1 && horizDist > 4.0;
      input.ads = eliteAds || (adsProb > 0.5) || (horizDist > 13.5 && adsProb > 0.3);
    } else if (los && elite >= 0.5 && weapon.pellets === 1 && horizDist > 5.0 && bot.healingTimer <= 0) {
      // Pre-ADS while acquiring target so the very first bullet has zero hipfire bloom!
      input.ads = true;
    }

    // Smart reload when behind cover and mag is low
    if (!los && bot.ammo[bot.weaponId] < weapon.magSize * 0.45 && bot.reloadTimer <= 0 && bot.healingTimer <= 0) {
      input.reload = true;
    }
  }
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}
