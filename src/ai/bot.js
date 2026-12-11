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
    this.moveDutyTimer = 0;
    this.moveDutyActive = true;
    this.crouchPulseTimer = 0;
    this.crouchActive = false;
    this.slideIntentTimer = 0;
    this.slideTechTimer = 0;
    this.slideHoldTime = 0;
    this.wantSlideJump = false;
    this.wallBouncePlanCd = 0.9;
    this.wallBounceSeekTimer = 0;
    this.wallBounceDir = null;
    this._suppressFireForTech = false;

    // Active cloned player behavioral clip
    this.activeClip = null;
    this.clipIndex = 0;
    this.clipAccum = 0;
    this.clipCooldown = 0;
    this.clipAdsOverride = null;
    this.rookieHesitateTimer = 0;
    this.openerApplied = false;
    this.weaponSwappedThisMag = false;
    this.rangeSwapCooldown = 0;
    this.stationaryFiringActive = false;
    this.stationarySwitchTimer = 0;

    // Debug status string for HUD
    this.currentIntentLabel = 'ENGAGING';
  }

  _isPracticeBot() {
    return this.profile.skillPct !== undefined;
  }

  _getBehaviorSync() {
    const p = this.profile;
    if (p.skillPct !== undefined) return clamp(p.skillPct / 100, 0, 1);
    return clamp(p.behaviorSync !== undefined ? p.behaviorSync : (p.syncLevel ?? 0), 0, 1);
  }

  _pickContextClip(horizDist) {
    const clips = this.profile.strafeClips;
    if (!clips || clips.length === 0) return null;
    const wantBucket = horizDist < 10.5 ? 'close' : horizDist <= 18.0 ? 'mid' : 'long';
    const matched = [];
    for (let i = 0; i < clips.length; i++) {
      const c = clips[i];
      const frames = Array.isArray(c) ? c : c?.frames;
      if (!frames || frames.length < 6) continue;
      if (!Array.isArray(c) && c.dist === wantBucket) matched.push(frames);
    }
    if (matched.length > 0) {
      return matched[Math.floor(Math.random() * matched.length)];
    }
    // Fallback to any valid banked clip
    const raw = clips[Math.floor(Math.random() * clips.length)];
    const frames = Array.isArray(raw) ? raw : raw?.frames;
    return frames && frames.length >= 6 ? frames : null;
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

    // Bot spawns equipped with player's 2-weapon loadout [primary, secondary]; start on Slot 1
    if (this.time < 0.15 && bot.activeSlot !== 0) {
      input.weaponSlot = 1;
    }

    // Apply Practice Bot Style opening behavior (respecting skill level — low-level bots don't slide-jump out of spawn!)
    const pStyle = p.practiceStyle || 'balanced';
    const openMoveSkill = this._getMoveSkill();
    if (!this.openerApplied && this._isPracticeBot() && pStyle !== 'balanced' && this.time < 0.25) {
      this.openerApplied = true;
      if (pStyle === 'aggro_close') {
        this.state = 'PUSH';
        this.stateTimer = 1.8;
        this.slideTechTimer = (openMoveSkill >= 0.45 && p.slideJumpRate >= 0.20) ? 0.50 : 0;
        this.wantSlideJump = openMoveSkill >= 0.45;
        this.currentIntentLabel = 'RUSHING CLOSE';
      } else if (pStyle === 'close_movement') {
        this.state = openMoveSkill >= 0.62 ? 'SLIDE_PEEK' : 'STRAFE_DUEL';
        this.stateTimer = 1.5;
        this.slideTechTimer = (openMoveSkill >= 0.62 && p.slideJumpRate >= 0.24) ? 0.52 : 0;
        this.wantSlideJump = openMoveSkill >= 0.62;
        this.currentIntentLabel = openMoveSkill >= 0.62 ? 'SLIDE ENTRY' : 'STRAFE DUELING';
      } else if (pStyle === 'sniper' || pStyle === 'long_beamer') {
        // Swing wide laterally to acquire an immediate long-range firing lane!
        this.state = 'STRAFE_DUEL';
        this.strafeDir = Math.random() < 0.5 ? -1 : 1;
        this.strafeTimer = 1.3;
        this.stateTimer = 1.6;
        this.currentIntentLabel = pStyle === 'sniper' ? 'PEEKING SNIPER LANE' : 'PEEKING BEAM ANGLE';
      }
    }

    // Apply player's learned opening playstyle right at the start of the round!
    if (!this.openerApplied && !this._isPracticeBot() && this._getBehaviorSync() >= 0.25 && this.time < 0.25) {
      this.openerApplied = true;
      const open = p.openingStyle || 'strafe_peek';
      if (open === 'slide_rush') {
        this.state = 'SLIDE_PEEK';
        this.stateTimer = 1.6;
        this.slideTechTimer = 0.55;
        this.wantSlideJump = true;
        this.currentIntentLabel = 'SLIDE RUSH (YOUR OPENER)';
      } else if (open === 'aggressive_push') {
        this.state = 'PUSH';
        this.stateTimer = 1.8;
        this.currentIntentLabel = 'RUSHING (YOUR OPENER)';
      } else if (open === 'flank_left' || open === 'flank_right') {
        this.state = 'STRAFE_DUEL';
        this.strafeDir = open === 'flank_left' ? -1 : 1;
        this.strafeTimer = 1.4;
        this.stateTimer = 1.6;
        this.currentIntentLabel = open === 'flank_left' ? 'FLANK LEFT (YOUR OPENER)' : 'FLANK RIGHT (YOUR OPENER)';
      } else if (open === 'hold_cover') {
        this.state = 'PLAY_COVER';
        this.stateTimer = 1.8;
        this.targetSpot = this.findBestCoverSpot(bot, opponent, arena, false);
        this.currentIntentLabel = 'COVER HOLD (YOUR OPENER)';
      }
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
    const moveSkill = this._getMoveSkill();
    const myHpFrac = (bot.hp + bot.shield) / (HEALTH.MAX_HP + HEALTH.MAX_SHIELD);
    const oppCracked = opponent.shield <= 0;
    const myCracked = bot.shield <= 0;
    const isUnarmed = Boolean(p.unarmed || bot.unarmed);
    const needReload = !isUnarmed && (bot.reloadTimer > 0 || bot.ammo[bot.weaponId] <= 3);

    // Score each candidate action using the learned Player DNA weights + Practice Style shaping
    const pStyle = p.practiceStyle || 'balanced';
    let scorePush = 0.35 + (horizDist > p.preferredRange + 2.5 ? 0.35 : 0);
    if (oppCracked) scorePush += p.aggressionOnCrack * 0.95;
    if (myCracked) scorePush -= 0.35;

    let scoreDuel = 0.56 + (Math.abs(horizDist - p.preferredRange) < 5.5 ? 0.34 : 0) + (los ? 0.34 : -0.35);

    let scoreCover = (moveSkill < 0.15 && los && !needReload && pStyle !== 'sniper' && pStyle !== 'long_beamer')
      ? 0
      : (0.12 + p.coverUsage * 0.78 + (needReload ? 0.65 : 0));
    if (myCracked && moveSkill >= 0.15) scoreCover += p.retreatOnCracked * 0.6;

    // Low-skill bots (slideJumpRate < 0.08) don't slide-peek; trained Echo Bots & Movement bots slide-peek aggressively!
    const slideGate = (this._isPracticeBot() && pStyle !== 'close_movement' && pStyle !== 'aggro_close') ? 0.15 : 0.08;
    let scoreSlidePeek = p.slideJumpRate >= slideGate
      ? (0.20 + p.slideJumpRate * 0.96 + (!los ? 0.35 : 0))
      : 0;

    let scoreHeal = 0;
    if (bot.shield <= 55 && myHpFrac < 0.78) {
      scoreHeal = p.healTendency * 0.85 + (myCracked ? p.retreatOnCracked * 0.65 : 0) + (!los ? 0.3 : 0);
    }

    // Practice Style tactical overrides so each sparring archetype feels unmistakably distinct!
    // Long-range styles hold distance & peek angles actively when healthy (only hide in cover to reload/heal!)
    const healthy = bot.shield > 45 && !needReload && bot.healingTimer <= 0;
    if (pStyle === 'aggro_close') {
      if (horizDist > p.preferredRange + 1.2) scorePush += 0.85;
      scoreCover *= 0.35;
      scoreHeal *= 0.45;
      if (scoreSlidePeek > 0) scoreSlidePeek += 0.22;
    } else if (pStyle === 'long_beamer') {
      scorePush -= 0.65;
      if (!los && healthy) {
        // Actively step out / widen angle to get a clean beaming sightline instead of hiding forever!
        scoreDuel += 0.95;
        scoreCover *= 0.25;
      } else {
        scoreCover += healthy ? 0.12 : 0.52;
      }
      scoreSlidePeek *= 0.35;
    } else if (pStyle === 'sniper') {
      scorePush -= 0.95;
      if (!los && healthy) {
        // Step out from cover to peek for a clean sniper headshot!
        scoreDuel += 1.05;
        scoreCover *= 0.20;
      } else {
        scoreCover += healthy ? 0.18 : 0.65;
      }
      scoreSlidePeek *= 0.20;
    } else if (pStyle === 'close_movement') {
      if (horizDist > p.preferredRange + 2.0) scorePush += 0.55;
      if (scoreSlidePeek > 0) scoreSlidePeek += 0.42;
      scoreCover *= 0.50;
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

  _getMoveSkill() {
    const p = this.profile;
    // Practice Bots scale movement strictly and honestly with the 0..100 Skill Slider!
    if (p.skillPct !== undefined) return clamp(p.skillPct / 100, 0, 1);
    return clamp(0.18 + (p.syncLevel !== undefined ? p.syncLevel : 0.7) * 0.82, 0, 1);
  }

  computeMovement(bot, opponent, input, dt, arena, horizDist, los) {
    const p = this.profile;
    const moveSkill = this._getMoveSkill();
    const toOppX = (opponent.pos.x - bot.pos.x) / horizDist;
    const toOppZ = (opponent.pos.z - bot.pos.z) / horizDist;
    this._suppressFireForTech = false;

    // Bot facing basis
    const fwdX = -Math.sin(bot.yaw);
    const fwdZ = -Math.cos(bot.yaw);
    const rightX = Math.cos(bot.yaw);
    const rightZ = -Math.sin(bot.yaw);

    // Skill-scaled movement duty cycle across ALL styles:
    // 0% (~6% occasional tiny step) -> 25% (~28% slow casual steps) -> 50% (~64% active) -> 80%+ (100% nonstop!)
    const pStyleMove = p.practiceStyle || 'balanced';
    const isCloseStyle = pStyleMove === 'aggro_close' || pStyleMove === 'close_movement';
    const dutySkill = clamp(moveSkill * (isCloseStyle ? 1.08 : 1.0), 0, 1);
    if (dutySkill >= 0.80) {
      this.moveDutyActive = true;
    } else {
      this.moveDutyTimer -= dt;
      if (this.moveDutyTimer <= 0) {
        const norm = dutySkill / 0.80;
        const activeChance = 0.06 + Math.pow(norm, 1.25) * 0.94;
        this.moveDutyActive = Math.random() < activeChance;
        this.moveDutyTimer = this.moveDutyActive
          ? (0.28 + dutySkill * 0.85 + Math.random() * 0.25)
          : (0.45 + (1 - dutySkill) * 1.35 + Math.random() * 0.35);
      }
    }

    // Active Slide-Jump execution timers & mid-fight trigger for skilled bots
    if (this.slideTechTimer > 0) this.slideTechTimer = Math.max(0, this.slideTechTimer - dt);
    if (this.wallBouncePlanCd > 0) this.wallBouncePlanCd = Math.max(0, this.wallBouncePlanCd - dt);
    if (this.wallBounceSeekTimer > 0) this.wallBounceSeekTimer = Math.max(0, this.wallBounceSeekTimer - dt);

    if (bot.sliding) {
      this.slideHoldTime += dt;
      if (this.wantSlideJump && this.slideHoldTime >= 0.085) {
        input.jump = true;
        input.jumpPressed = true;
        this.wantSlideJump = false;
        this.slideHoldTime = 0;
        this.slideTechTimer = 0;
      }
    } else {
      this.slideHoldTime = 0;
    }

    // Trigger mid-fight Slide-Jump bursts cleanly (Practice Bots require genuine skill level before popping tech!)
    const pStyle = p.practiceStyle || 'balanced';
    const isMovePractice = pStyle === 'close_movement' || pStyle === 'aggro_close';
    const slideMidGate = this._isPracticeBot() ? (isMovePractice ? 0.24 : 0.28) : 0.07;
    const minSlideDist = pStyle === 'aggro_close' ? 9.5 : 4.6;
    if (
      p.slideJumpRate >= slideMidGate &&
      bot.grounded &&
      !bot.sliding &&
      bot.slideBoostCooldown <= 0 &&
      this.slideTechTimer <= 0 &&
      this.wallBounceSeekTimer <= 0 &&
      bot.healingTimer <= 0 &&
      horizDist > minSlideDist
    ) {
      const styleBoost = pStyle === 'close_movement' ? 1.45 : (pStyle === 'aggro_close' ? 1.15 : 1.0);
      const trigRate = (this.state === 'SLIDE_PEEK' ? 2.0 : (p.slideJumpRate * 0.58)) * styleBoost;
      if (Math.random() < dt * trigRate) {
        this.slideTechTimer = 0.44;
        this.wantSlideJump = Math.random() < (0.45 + p.slideJumpRate * 0.52);
      }
    }

    // Deliberate Wall-Bounce initiator when fighting near walls/pillars
    const wbGate = this._isPracticeBot() ? (pStyle === 'close_movement' ? 0.18 : 0.25) : 0.07;
    if (
      p.wallBounceRate >= wbGate &&
      bot.grounded &&
      !bot.sliding &&
      bot.wallBounceCooldown <= 0 &&
      this.wallBouncePlanCd <= 0 &&
      this.slideTechTimer <= 0 &&
      this.wallBounceSeekTimer <= 0 &&
      bot.healingTimer <= 0
    ) {
      const wbMult = pStyle === 'close_movement' ? 2.1 : 1.45;
      if (Math.random() < dt * p.wallBounceRate * wbMult) {
        const origin = { x: bot.pos.x, y: bot.pos.y + 0.85, z: bot.pos.z };
        const probes = [
          { x: rightX, z: rightZ },
          { x: -rightX, z: -rightZ },
          { x: (rightX + fwdX) * 0.707, z: (rightZ + fwdZ) * 0.707 },
          { x: (-rightX + fwdX) * 0.707, z: (-rightZ + fwdZ) * 0.707 },
        ];
        let bestWallDir = null;
        let bestDist = Infinity;
        for (const dir of probes) {
          const hit = raycastArena(arena, origin, { x: dir.x, y: 0, z: dir.z }, 2.7);
          if (hit && hit.dist >= 0.65 && hit.dist <= 2.55 && hit.dist < bestDist) {
            bestDist = hit.dist;
            bestWallDir = dir;
          }
        }
        if (bestWallDir) {
          this.wallBounceDir = bestWallDir;
          this.wallBounceSeekTimer = 0.46;
          this.wallBouncePlanCd = 3.8 - p.wallBounceRate * 1.4;
          input.jump = true;
          input.jumpPressed = true;
          this.currentIntentLabel = 'WALL BOUNCING';
        }
      }
    }

    // Desired world movement direction
    let desiredX = 0;
    let desiredZ = 0;

    if (this.wallBounceSeekTimer > 0 && this.wallBounceDir) {
      // Steer into the chosen wall midair to pop an Apex Wall-Bounce!
      desiredX = this.wallBounceDir.x;
      desiredZ = this.wallBounceDir.z;
    } else if (bot.sliding) {
      // Keep crouch held briefly until slide-jump launches
      input.crouch = true;
      const flankSign = this.strafeDir || 1;
      desiredX = toOppX * 0.4 + (-toOppZ * flankSign) * 0.9;
      desiredZ = toOppZ * 0.4 + (toOppX * flankSign) * 0.9;
    } else if (this.slideTechTimer > 0 && bot.grounded) {
      // Crisp sprint windup (briefly hold fire/ADS ~0.18s) to hit 5.5+ m/s and launch a real 11.4 m/s slide-jump!
      const flankSign = this.strafeDir || 1;
      const perpX = -toOppZ * flankSign;
      const perpZ = toOppX * flankSign;
      desiredX = toOppX * 0.68 + perpX * 0.73;
      desiredZ = toOppZ * 0.68 + perpZ * 0.73;
      input.sprint = true;
      const speed = Math.hypot(bot.vel.x, bot.vel.z);
      if (speed >= 5.90 && bot.slideBoostCooldown <= 0) {
        input.crouch = true;
        this._suppressFireForTech = false;
      } else {
        // Keep firing nonstop at close range (< 9m) instead of pausing trigger for slide windup!
        this._suppressFireForTech = horizDist > 9.0;
      }
      if (!this.currentIntentLabel.includes('YOUR OPENER')) {
        this.currentIntentLabel = 'SLIDE JUMPING';
      }
    } else if (this.state === 'RETREAT_HEAL' || this.state === 'PLAY_COVER') {
      const spot = this.targetSpot || { x: 0, z: 0 };
      const sdx = spot.x - bot.pos.x;
      const sdz = spot.z - bot.pos.z;
      const sDist = Math.hypot(sdx, sdz);
      if (sDist > 1.1) {
        const toSpotX = sdx / sDist;
        const toSpotZ = sdz / sDist;
        if (los && moveSkill > 0.2) {
          this.updateProceduralStrafe(bot, opponent, dt, horizDist, arena);
          const weave = 0.25 + moveSkill * 0.55;
          desiredX = toSpotX * 0.72 + (-toOppZ * this.strafeDir) * weave;
          desiredZ = toSpotZ * 0.72 + (toOppX * this.strafeDir) * weave;
        } else {
          desiredX = toSpotX;
          desiredZ = toSpotZ;
        }
        input.sprint = !los && sDist > 3.2;
      } else {
        if (this.state === 'RETREAT_HEAL' && !los && bot.shield < HEALTH.MAX_SHIELD) {
          input.heal = true;
          input.crouch = true;
        } else if (this.moveDutyActive) {
          this.updateProceduralStrafe(bot, opponent, dt, horizDist, arena);
          desiredX = rightX * this.strafeDir;
          desiredZ = rightZ * this.strafeDir;
        }
      }
    } else if (this.state === 'SLIDE_PEEK') {
      if (this.moveDutyActive || !los) {
        this.updateProceduralStrafe(bot, opponent, dt, horizDist, arena);
        const flankSign = this.strafeDir || 1;
        const perpX = -toOppZ * flankSign;
        const perpZ = toOppX * flankSign;
        desiredX = toOppX * 0.42 + perpX * 0.91;
        desiredZ = toOppZ * 0.42 + perpZ * 0.91;
        input.sprint = (!los || horizDist > 10.5) && moveSkill >= 0.35;
      }
    } else if (this.state === 'PUSH') {
      if (this.moveDutyActive || !los) {
        this.updateProceduralStrafe(bot, opponent, dt, horizDist, arena);
        let approach;
        let lateral;
        if (pStyleMove === 'aggro_close' && los && horizDist <= 10.5) {
          // Pure full-speed back-and-forth A-D strafing once in close quarters!
          approach = horizDist > 7.4 ? 0.22 : (horizDist < 4.5 ? -0.22 : 0.0);
          lateral = 1.0;
        } else {
          approach = horizDist > Math.max(5.0, p.preferredRange * 0.85) ? 0.58 : 0.16;
          lateral = los ? (isCloseStyle ? 0.98 : (0.45 + moveSkill * 0.68)) : 0.65;
        }
        desiredX = toOppX * approach + (-toOppZ * this.strafeDir) * lateral;
        desiredZ = toOppZ * approach + (toOppX * this.strafeDir) * lateral;
        input.sprint = !los || horizDist > 13.5;
      }
    } else {
    // STRAFE_DUEL — Context-matched behavioral clip replay + faithful procedural habit cloning
      this.clipAdsOverride = null;
      if (this.clipCooldown > 0) this.clipCooldown = Math.max(0, this.clipCooldown - dt);

      // Emulate player's stationary-vs-moving firing style (if trainer plants feet to shoot, bot mirrors that!)
      const isEcho = !this._isPracticeBot();
      const behSync = this._getBehaviorSync();
      const statRate = p.stationaryFireRate ?? 0.22;
      if (isEcho && los && behSync >= 0.30 && statRate >= 0.48) {
        this.stationarySwitchTimer -= dt;
        if (this.stationarySwitchTimer <= 0) {
          this.stationarySwitchTimer = 0.45 + Math.random() * 0.45;
          this.stationaryFiringActive = Math.random() < statRate;
        }
      } else {
        this.stationaryFiringActive = false;
      }

      if ((!this.moveDutyActive || this.stationaryFiringActive) && los && !this.activeClip) {
        desiredX = 0;
        desiredZ = 0;
        if (this.stationaryFiringActive) this.currentIntentLabel = 'HOLDING STANCE (YOUR STYLE)';
      } else {
        const clipProb = isEcho && behSync >= 0.25 ? Math.min(0.82, 0.28 + behSync * 0.58) : 0;
        if (!this.activeClip && this.clipCooldown <= 0 && p.strafeClips && p.strafeClips.length > 0 && los && Math.random() < clipProb) {
          this.activeClip = this._pickContextClip(horizDist);
          this.clipIndex = 0;
          this.clipAccum = 0;
        }

        if (this.activeClip && los) {
          this.clipAccum += dt;
          if (this.clipAccum >= 1 / 15) {
            this.clipAccum -= 1 / 15;
            this.clipIndex += 1;
          }
          if (this.clipIndex >= this.activeClip.length) {
            this.activeClip = null;
            this.clipCooldown = 0.35;
          } else {
            // Faithfully replay the player's EXACT recorded movement, crouch, jump, slide & ADS rhythm!
            const step = this.activeClip[this.clipIndex];
            const rangePull = horizDist > p.preferredRange + 3.5 ? 0.24 : horizDist < p.preferredRange - 3.5 ? -0.24 : 0;
            const localR = step.r;
            const localF = clamp(step.f * 0.72 + rangePull, -1, 1);
            desiredX = fwdX * localF + rightX * localR;
            desiredZ = fwdZ * localF + rightZ * localR;
            if (step.c) input.crouch = true;
            if (step.sl && bot.grounded && !bot.sliding && bot.slideBoostCooldown <= 0 && this.slideTechTimer <= 0) {
              this.slideTechTimer = 0.38;
              this.wantSlideJump = Boolean(step.j);
            } else if (step.j && bot.grounded) {
              input.jump = true;
              input.jumpPressed = true;
            }
            if (step.a !== undefined) this.clipAdsOverride = Boolean(step.a);
            this.currentIntentLabel = 'CLONING YOUR MOVE';
          }
        }

        if (!this.activeClip) {
          this.updateProceduralStrafe(bot, opponent, dt, horizDist, arena);
          const isKiter = pStyle === 'sniper' || pStyle === 'long_beamer';
          if (isKiter && !los) {
            // Swing wide laterally to clear blocking cover and open a long-range firing lane!
            const rangePull = horizDist < p.preferredRange - 3.0 ? -0.35 : 0.12;
            desiredX = toOppX * rangePull + (-toOppZ * this.strafeDir) * 1.0;
            desiredZ = toOppZ * rangePull + (toOppX * this.strafeDir) * 1.0;
            input.sprint = true;
            this.currentIntentLabel = pStyle === 'sniper' ? 'SEEKING SNIPER ANGLE' : 'SEEKING BEAM ANGLE';
          } else {
            const rangePull = horizDist > p.preferredRange + 2.5
              ? (isKiter ? 0.18 : 0.42)
              : horizDist < p.preferredRange - 2.5
                ? (isKiter ? -0.68 : -0.32)
                : 0.0;
            desiredX = toOppX * rangePull + (-toOppZ * this.strafeDir) * 1.0;
            desiredZ = toOppZ * rangePull + (toOppX * this.strafeDir) * 1.0;
          }
        }
      }
    }

    // Crouch-spam / crouch-hold during active gunfights matching trainer's exact crouchFireRate & crouchSwitchHz!
    if (los && !input.sprint && !bot.sliding && this.slideTechTimer <= 0 && !this.activeClip && p.crouchFireRate > 0.02) {
      this.crouchPulseTimer -= dt;
      if (this.crouchPulseTimer <= 0) {
        const elite = p.aimLockBoost || 0;
        if (!this._isPracticeBot() && p.crouchSwitchHz !== undefined) {
          // Rapid crouch-spammers (2.5+ Hz) pulse fast; steady crouch-holders (< 0.6 Hz) hold crouch longer!
          const hz = clamp(p.crouchSwitchHz, 0.35, 4.2);
          const halfPeriod = 0.5 / hz;
          this.crouchPulseTimer = clamp(halfPeriod * (0.75 + Math.random() * 0.5), 0.11, 1.35);
        } else {
          this.crouchPulseTimer = (0.24 - elite * 0.05) + Math.random() * (0.24 - elite * 0.06);
        }
        this.crouchActive = Math.random() < p.crouchFireRate;
      }
      if (this.crouchActive) input.crouch = true;

      // Combat jump matching trainer's combatJumpRate (unlocked early for Movement practice style!)
      const jumpGate = (this._isPracticeBot() && pStyle !== 'close_movement') ? 0.15 : 0.06;
      if (bot.grounded && p.combatJumpRate >= jumpGate && Math.random() < dt * p.combatJumpRate * (pStyle === 'close_movement' ? 1.35 : 0.85)) {
        input.jump = true;
        input.jumpPressed = true;
      }
    }

    // Wall-bounce execution whenever airborne next to a wall!
    const wbAirGate = (this._isPracticeBot() && pStyle !== 'close_movement') ? 0.15 : 0.06;
    if (!bot.grounded && bot.wallNormal && p.wallBounceRate >= wbAirGate && bot.wallBounceCooldown <= 0) {
      if (this.wallBounceSeekTimer > 0 || Math.random() < 0.40 + p.wallBounceRate * 0.60) {
        input.jump = true;
        input.jumpPressed = true;
        this.wallBounceSeekTimer = 0;
        this.wallBounceDir = null;
      }
    }

    // Obstacle avoidance steering (skipped while intentionally seeking a wall to bounce off!)
    const dLen = Math.hypot(desiredX, desiredZ);
    if (dLen > 0.05) {
      desiredX /= dLen;
      desiredZ /= dLen;
      if (this.wallBounceSeekTimer <= 0) {
        const steered = this.avoidObstacles(bot, desiredX, desiredZ, arena);
        desiredX = steered.x;
        desiredZ = steered.z;
      }

      // Scale movement speed smoothly across the FULL 0..100% skill range:
      // 0% = 0.08x (~0.6 m/s barely moves) -> 25% = 0.28x -> 50% = 0.54x -> 75% = 0.80x -> 95-100% = full 1.0x (7.4 m/s)!
      const baseSpeedScale = clamp(0.08 + Math.pow(Math.min(1, moveSkill / 0.95), 1.08) * 0.92, 0.08, 1.0);
      const speedScale = (this.slideTechTimer > 0 || this.wallBounceSeekTimer > 0)
        ? Math.max(baseSpeedScale, clamp(0.55 + moveSkill * 0.45, 0.55, 1.0))
        : (!los ? Math.max(baseSpeedScale, clamp(0.18 + moveSkill * 0.82, 0.18, 1.0)) : baseSpeedScale);
      input.moveForward = clamp((desiredX * fwdX + desiredZ * fwdZ) * speedScale, -1, 1);
      input.moveRight = clamp((desiredX * rightX + desiredZ * rightZ) * speedScale, -1, 1);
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
        this.strafeTimer = p.practiceStyle === 'aggro_close'
          ? (0.20 + Math.random() * 0.14)
          : (0.35 + Math.random() * 0.35);
        return;
      }
    }

    this.strafeTimer -= dt;
    if (this.strafeTimer <= 0) {
      const moveSkill = this._getMoveSkill();
      const elite = p.aimLockBoost || 0;
      const prevDir = this.strafeDir || 1;
      const oppLat = opponent.vel.x * perpX + opponent.vel.z * perpZ;

      // Aggressive Close-Range: skill-scaled back-and-forth A-D strafing!
      // Low skill = slow gentle L<->R swings; 75-100% skill = blistering pro A-D cuts!
      if (p.practiceStyle === 'aggro_close') {
        const paceScale = 4.0 - moveSkill * 3.12; // 0%: 4.0x slow drift -> 50%: 2.44x -> 80%: 1.50x -> 100%: 0.88x pro cuts!
        const roll = Math.random();
        let rawT;
        if (roll < 0.32) {
          rawT = 0.16 + Math.random() * 0.08;
        } else if (roll < 0.85) {
          rawT = 0.23 + Math.random() * 0.13;
        } else {
          rawT = 0.36 + Math.random() * 0.12;
        }
        this.strafeTimer = clamp(rawT * paceScale, 0.15, 2.2);
        this.strafeDir = -prevDir;
        return;
      }

      // Scale strafe switch cadence smoothly with skill level
      const isCloseStyle = p.practiceStyle === 'close_movement';
      const minHz = 0.24 + moveSkill * 1.10;
      const closeBoost = isCloseStyle ? (1.0 + moveSkill * 0.22) : 1.0;
      const effectiveHz = Math.max(minHz, (p.strafeSwitchHz || 1.2) * closeBoost * (0.95 + elite * 0.12));
      const basePeriod = 1 / effectiveHz;
      // Vary short-cuts and slightly longer swings so movement feels organic, not jittery
      const swingShape = Math.random() < 0.35 ? (0.50 + Math.random() * 0.28) : (0.72 + Math.random() * 0.52);
      const minCut = (elite > 0.6 || (isCloseStyle && moveSkill >= 0.65)) ? 0.17 : 0.24;
      this.strafeTimer = Math.max(minCut, Math.min(1.85, basePeriod * swingShape));

      // Honor trainer's left/right strafe bias or mirror/anti-mirror!
      const leftBias = p.strafeLeftRatio ?? 0.5;
      const hasDirBias = !this._isPracticeBot() && Math.abs(leftBias - 0.5) >= 0.09;

      if (hasDirBias && Math.random() < 0.58) {
        // Weight strafe direction directly toward trainer's learned left/right habit!
        this.strafeDir = Math.random() < leftBias ? -1 : 1;
      } else if (Math.abs(oppLat) > 1.2 && Math.random() < 0.65) {
        const oppSign = oppLat > 0 ? 1 : -1;
        // Mirror moves same lateral sign; anti-mirror moves opposite
        this.strafeDir = Math.random() < p.mirrorBias ? oppSign : -oppSign;
        if (this.strafeDir === prevDir && Math.random() < 0.60) {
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
    // Honor Practice Bot's explicit aimLockBoost curve strictly (so 0-65% stays purely organic without snap-lock!)
    const elite = p.aimLockBoost !== undefined
      ? clamp(p.aimLockBoost, 0, 1)
      : clamp(1 - ((p.trackingErrorDeg ?? 6) - 0.35) / 2.2, 0, 1) * 0.65;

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

    const stiffness = los ? (26 + sync * 84 + elite * 200) : (16 + sync * 24 + elite * 50);
    const damping = los ? Math.max(9 + sync * 7, Math.sqrt(stiffness) * 1.95) : (7 + sync * 4);
    const ffYaw = los ? targetYawRate * clamp(0.18 + sync * 0.78, 0.18, 0.96) : 0;

    this.aimVelYaw += (yawDiff * stiffness - (this.aimVelYaw - ffYaw) * damping) * dt;
    this.aimVelPitch += (pitchDiff * stiffness - this.aimVelPitch * damping) * dt;

    const maxRateRad = (p.flickSpeedDeg * Math.PI) / 180;
    this.aimVelYaw = clamp(this.aimVelYaw, -maxRateRad, maxRateRad);
    this.aimVelPitch = clamp(this.aimVelPitch, -maxRateRad * 0.85, maxRateRad * 0.85);

    this.aimYaw = wrapAngle(this.aimYaw + this.aimVelYaw * dt);
    this.aimPitch = clamp(this.aimPitch + this.aimVelPitch * dt, -1.35, 1.35);

    // Smooth progressive lag-cancellation pull from 50% -> 100% so accuracy scales cleanly with trackingErrorDeg
    if (los && elite > 0.10) {
      const snap = clamp((elite - 0.10) / 0.90, 0, 1);
      const pull = Math.pow(snap, 1.35) * 0.68;
      this.aimYaw = wrapAngle(this.aimYaw + wrapAngle(desiredYaw - this.aimYaw) * pull);
      this.aimPitch = clamp(this.aimPitch + (desiredPitch - this.aimPitch) * pull, -1.35, 1.35);
    }

    input.yaw = this.aimYaw;
    input.pitch = this.aimPitch;

    // Unarmed Aim-Drill bots never fire, ADS, reload, or swap — pure dodging/movement practice!
    if (p.unarmed || bot.unarmed) {
      input.fire = false;
      input.ads = false;
      input.reload = false;
      return;
    }

    // Rookie bots hesitate between short bursts; trained, close-range & elite bots maintain relentless pressure
    const pStyleAim = p.practiceStyle || 'balanced';
    const isCloseAggro = pStyleAim === 'aggro_close' || pStyleAim === 'close_movement';
    if (this.rookieHesitateTimer > 0) {
      this.rookieHesitateTimer -= dt;
    } else if (!isCloseAggro && sync < 0.35 && Math.random() < dt * (0.85 - sync * 2.2)) {
      this.rookieHesitateTimer = 0.20 + (1 - sync) * 0.28;
    }

    // Firing & ADS decision (respecting reaction time; aggressive continuous fire in close quarters!)
    const postYawDiff = wrapAngle(desiredYaw - this.aimYaw);
    const postPitchDiff = desiredPitch - this.aimPitch;
    const totalAimErrDeg = (Math.hypot(postYawDiff, postPitchDiff) * 180) / Math.PI;
    const readyToShoot = los && this.losTime >= p.reactionTime && bot.healingTimer <= 0 && this.rookieHesitateTimer <= 0 && !this._suppressFireForTech;
    const baseGate = elite > 0.7 ? Math.max(3.6, p.trackingErrorDeg * 3.2) : Math.max(11.5, p.trackingErrorDeg * 2.5);
    const closeGate = (horizDist < 12.5 || isCloseAggro) ? Math.max(baseGate, isCloseAggro ? 17.5 : 14.0) : baseGate;

    const weapon = WEAPONS[bot.weaponId];
    const isPrecisionSniper = pStyleAim === 'sniper' && weapon.semiAuto && weapon.pellets === 1;
    const effFireGate = isPrecisionSniper
      ? Math.max(2.0, p.trackingErrorDeg * 1.85)
      : closeGate;

    if (readyToShoot && totalAimErrDeg < effFireGate) {
      input.fire = true;
      const adsProb = horizDist < 11.5 ? p.adsCloseRate : p.adsMidRate;
      const keepHipStrafeSpeed = pStyleAim === 'aggro_close' && horizDist < 11.5;
      const forceAds = (pStyleAim === 'sniper' || pStyleAim === 'long_beamer') && weapon.pellets === 1 && !bot.sliding;
      const eliteAds = !keepHipStrafeSpeed && elite >= 0.42 && weapon.pellets === 1 && horizDist > 4.0 && !bot.sliding;
      if (this.clipAdsOverride !== null && !eliteAds && !forceAds) {
        input.ads = this.clipAdsOverride;
      } else {
        input.ads = !keepHipStrafeSpeed && (forceAds || eliteAds || (adsProb > 0.5) || (horizDist > 13.5 && adsProb > 0.3));
      }
    } else if (los && !(pStyleAim === 'aggro_close' && horizDist < 11.5) && (elite >= 0.5 || pStyleAim === 'sniper' || pStyleAim === 'long_beamer') && weapon.pellets === 1 && horizDist > 5.0 && bot.healingTimer <= 0 && !this._suppressFireForTech && !bot.sliding) {
      // Pre-ADS while acquiring target so the very first bullet has zero hipfire bloom!
      input.ads = true;
    }

    // Weapon-swap logic:
    // 1. Range-smart swap for Practice Bots with a secondary (e.g., sniper -> SMG/shotgun when pushed close, shotgun -> rifle at long range)
    // 2. Swap-on-empty habit during gunfights (works for both Practice Bots with secondary & trained Echo Bots!)
    this.rangeSwapCooldown = Math.max(0, (this.rangeSwapCooldown || 0) - dt);
    const curAmmo = bot.ammo[bot.weaponId] ?? 0;
    if (curAmmo > Math.ceil(weapon.magSize * 0.4)) {
      this.weaponSwappedThisMag = false;
    }
    const canUseSecondary =
      p.hasSecondary !== false &&
      bot.loadout &&
      bot.loadout.length >= 2 &&
      bot.loadout[0] !== bot.loadout[1];
    const otherSlot = bot.activeSlot === 0 ? 1 : 0;
    const otherWepId = canUseSecondary ? bot.loadout[otherSlot] : null;
    const otherAmmo = otherWepId ? (bot.ammo[otherWepId] || 0) : 0;

    if (
      this._isPracticeBot() &&
      canUseSecondary &&
      otherWepId &&
      otherAmmo > 0 &&
      this.rangeSwapCooldown <= 0 &&
      bot.healingTimer <= 0 &&
      bot.reloadTimer <= 0 &&
      (p.skillPct ?? 50) >= 25
    ) {
      const isLongGun = (id) => id === 'talon70' || id === 'trident3' || id === 'anvil47' || id === 'pulse30';
      const isCqcGun = (id) => id === 'shatter11' || id === 'viper9' || id === 'razorc' || id === 'twin22' || id === 'stalker5';
      const wantCqcSwap = horizDist < 9.5 && isLongGun(bot.weaponId) && isCqcGun(otherWepId);
      const wantRangeSwap = horizDist > 16.5 && bot.weaponId === 'shatter11' && !isCqcGun(otherWepId);
      if (wantCqcSwap || wantRangeSwap) {
        input.weaponSlot = otherSlot + 1;
        input.fire = false;
        this.rangeSwapCooldown = 2.8;
        this.weaponSwappedThisMag = false;
        this.currentIntentLabel = wantCqcSwap ? 'SWAPPING TO SECONDARY' : 'SWAPPING FOR RANGE';
        return;
      }
    }

    const swapChance = this._isPracticeBot()
      ? (canUseSecondary ? Math.max(p.swapOnEmptyRate || 0, isCloseAggro ? 0.75 : 0) : 0)
      : (p.swapOnEmptyRate || 0);
    if (
      los &&
      curAmmo <= 0 &&
      !this.weaponSwappedThisMag &&
      canUseSecondary &&
      swapChance >= 0.20
    ) {
      if (otherWepId && otherAmmo > 0 && Math.random() < swapChance) {
        input.weaponSlot = otherSlot + 1;
        this.weaponSwappedThisMag = true;
        this.rangeSwapCooldown = 2.2;
        this.currentIntentLabel = this._isPracticeBot() ? 'SWAPPING TO SECONDARY' : 'SWAPPING GUN (YOUR HABIT)';
        return;
      }
    }

    // Smart reload when behind cover and mag is low
    if (!los && curAmmo < weapon.magSize * 0.45 && bot.reloadTimer <= 0 && bot.healingTimer <= 0) {
      input.reload = true;
    }
  }
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}
