import { HEALTH, PHYSICS, STAR_PELLET_PATTERN, WEAPONS, WEAPON_LIST, normalizeWeaponId } from './constants.js';
import { raycastArena, raycastFighter, resolveArenaCollisions } from './arena.js';
import { computeTimeline, createReloadConfig } from '../render/reloadConfig.js';

/**
 * Shared InputFrame struct — both Human Player and Adaptive Bot MUST drive
 * fighters exclusively through this identical interface.
 */
export function createEmptyInput() {
  return {
    moveForward: 0,   // -1..1
    moveRight: 0,     // -1..1
    yaw: 0,           // Absolute look yaw (radians, 0 = -Z)
    pitch: 0,         // Absolute look pitch (radians, clamped)
    aimYawRateDeg: 0, // Player-driven yaw rotation speed (deg/s) for true Apex Recoil Smoothing
    jump: false,
    jumpPressed: false,
    crouch: false,
    sprint: false,
    fire: false,
    ads: false,
    reload: false,
    heal: false,
    weaponSlot: 0,    // 0 = no change, 1 = v99, 2 = m301
  };
}

export function createFighter(id, spawn, loadout = ['viper9', 'pulse30']) {
  const safeLoadout = [
    normalizeWeaponId(loadout[0] || 'viper9'),
    normalizeWeaponId(loadout[1] || 'pulse30'),
  ];
  const ammo = {};
  for (const wid of WEAPON_LIST) {
    ammo[wid] = WEAPONS[wid].magSize;
  }
  return {
    id,
    pos: { x: spawn.x, y: spawn.y, z: spawn.z },
    prevPos: { x: spawn.x, y: spawn.y, z: spawn.z },
    vel: { x: 0, y: 0, z: 0 },
    yaw: spawn.yaw,
    pitch: 0,
    prevYaw: spawn.yaw,
    prevPitch: 0,

    // Health & Shields
    hp: HEALTH.MAX_HP,
    shield: HEALTH.MAX_SHIELD,
    alive: true,
    healingTimer: 0,

    // Movement state
    grounded: true,
    crouching: false,
    sliding: false,
    airSlideArmed: false,
    slideBoostCooldown: 0,
    wallBounceCooldown: 0,
    wallClimbTime: 0,
    climbing: false,
    currentHeight: PHYSICS.STAND_HEIGHT,
    eyeHeight: PHYSICS.STAND_EYE_HEIGHT,
    prevEyeHeight: PHYSICS.STAND_EYE_HEIGHT,
    groundNormal: { x: 0, y: 1, z: 0 },
    wallNormal: null,
    lastMoveTag: '',      // 'SLIDE', 'SLIDE JUMP', 'WALL BOUNCE', 'AIR STRAFE', 'CLIMB'
    lastMoveTagTimer: 0,

    // Weapon state
    loadout: safeLoadout,
    activeSlot: 0, // 0 or 1
    weaponId: safeLoadout[0],
    ammo,
    fireCooldown: 0,
    burstRemaining: 0, // Remaining shots in an active burst (e.g., Stalker-5)
    prevFire: false,
    semiFireBuffer: 0, // Short input buffer for crisp semi-auto pacing
    chokeCharge: 0,    // 0..1 precision choke while ADSing shotgun
    reloadTimer: 0,
    reloadDuration: 0,
    reloadState: {
      active: false,
      variant: 'empty',
      elapsed: 0,
      duration: 0,
      weaponId: safeLoadout[0],
      ammoCommitted: false,
      eventsFired: {
        magDetached: false,
        magRetrieved: false,
        magInserted: false,
        ammoCommitted: false,
        weaponReady: false,
      },
    },
    shotsInBurst: 0,
    recoilResetTimer: 0,
    adsBlend: 0,
    recoilKick: 0, // Visual weapon kick
    recoilPunchPitch: 0, // Brief visual camera punch
    recoilPunchRoll: 0,

    // Combat feedback
    lastHitTime: -10,
    shieldBrokenRecently: 0,
  };
}

export function resetFighter(fighter, spawn, weaponIdOrLoadout = fighter.loadout) {
  let loadout = fighter.loadout || ['viper9', 'pulse30'];
  let activeSlot = fighter.activeSlot || 0;
  if (Array.isArray(weaponIdOrLoadout)) {
    loadout = [
      normalizeWeaponId(weaponIdOrLoadout[0] || 'viper9'),
      normalizeWeaponId(weaponIdOrLoadout[1] || 'pulse30'),
    ];
    activeSlot = 0;
  } else if (typeof weaponIdOrLoadout === 'string') {
    const wid = normalizeWeaponId(weaponIdOrLoadout);
    if (loadout[0] === wid) activeSlot = 0;
    else if (loadout[1] === wid) activeSlot = 1;
    else {
      loadout = [wid, loadout[1] === wid ? 'viper9' : loadout[1]];
      activeSlot = 0;
    }
  }
  const prevRecoilMults = fighter.weaponRecoilMults || null;
  const prevScopes = fighter.weaponScopes || null;
  const prevReloadConfigs = fighter.reloadConfigs || null;
  const fresh = createFighter(fighter.id, spawn, loadout);
  fresh.activeSlot = activeSlot;
  fresh.weaponId = fresh.loadout[activeSlot];
  if (prevRecoilMults) fresh.weaponRecoilMults = prevRecoilMults;
  if (prevScopes) fresh.weaponScopes = prevScopes;
  if (prevReloadConfigs) fresh.reloadConfigs = prevReloadConfigs;
  Object.assign(fighter, fresh);
}

/**
 * Cleanly cancels any active reload without duplicating or prematurely committing ammo.
 */
export function cancelReload(fighter, events = null, reason = 'interrupt') {
  if (!fighter) return;
  const rs = fighter.reloadState;
  const wasActive = Boolean((rs && rs.active) || fighter.reloadTimer > 0);
  fighter.reloadTimer = 0;
  fighter.reloadDuration = 0;
  if (rs) {
    rs.active = false;
    rs.elapsed = 0;
  }
  if (wasActive) {
    events?.onReloadInterrupt?.(fighter, reason);
  }
}

function getFighterReloadConfig(fighter, weaponId) {
  if (fighter.reloadConfigs && fighter.reloadConfigs[weaponId]) {
    return fighter.reloadConfigs[weaponId];
  }
  return createReloadConfig(weaponId);
}

function beginReload(fighter, weapon, events) {
  if (fighter.reloadState?.active || fighter.reloadTimer > 0) return false;
  const variant = (fighter.ammo[fighter.weaponId] || 0) <= 0 ? 'empty' : 'tactical';
  const cfg = getFighterReloadConfig(fighter, weapon.id);
  const tl = computeTimeline(cfg, variant);

  fighter.healingTimer = 0;
  fighter.burstRemaining = 0;
  fighter.reloadDuration = tl.duration * tl.events.weaponReady;
  fighter.reloadTimer = fighter.reloadDuration;

  const rs = fighter.reloadState;
  rs.active = true;
  rs.variant = variant;
  rs.elapsed = 0;
  rs.duration = tl.duration;
  rs.weaponId = fighter.weaponId;
  rs.ammoCommitted = false;
  rs.eventsFired.magDetached = false;
  rs.eventsFired.magRetrieved = false;
  rs.eventsFired.magInserted = false;
  rs.eventsFired.ammoCommitted = false;
  rs.eventsFired.weaponReady = false;

  events?.onReloadStart?.(fighter, rs);
  return true;
}

export function getEyePosition(fighter) {
  return {
    x: fighter.pos.x,
    y: fighter.pos.y + fighter.eyeHeight,
    z: fighter.pos.z,
  };
}

export function getLookDirection(yaw, pitch) {
  const cp = Math.cos(pitch);
  return {
    x: -Math.sin(yaw) * cp,
    y: Math.sin(pitch),
    z: -Math.cos(yaw) * cp,
  };
}

/**
 * Quake / Source Engine Accelerate function.
 * Caps only the projection along wishDir, NOT total speed — this is what makes
 * Apex air-strafing and momentum conservation feel authentic!
 */
function accelerate(vel, wishX, wishZ, wishSpeed, accel, dt) {
  const currentSpeed = vel.x * wishX + vel.z * wishZ;
  const addSpeed = wishSpeed - currentSpeed;
  if (addSpeed <= 0) return;
  let accelSpeed = accel * wishSpeed * dt;
  if (accelSpeed > addSpeed) accelSpeed = addSpeed;
  vel.x += accelSpeed * wishX;
  vel.z += accelSpeed * wishZ;
}

function applyFriction(vel, friction, dt) {
  const speed = Math.hypot(vel.x, vel.z);
  if (speed < 0.001) {
    vel.x = 0;
    vel.z = 0;
    return;
  }
  const control = speed < PHYSICS.STOP_SPEED ? PHYSICS.STOP_SPEED : speed;
  const drop = control * friction * dt;
  const newSpeed = Math.max(0, speed - drop) / speed;
  vel.x *= newSpeed;
  vel.z *= newSpeed;
}

function setMoveTag(fighter, tag, duration = 0.85) {
  fighter.lastMoveTag = tag;
  fighter.lastMoveTagTimer = duration;
}

/**
 * Step a single fighter by one fixed tick using InputFrame.
 */
export function stepFighter(fighter, input, dt, arena, opponent, events) {
  if (!fighter.alive) return;

  // Snapshot previous position & eye height for 120Hz+ render interpolation
  fighter.prevPos.x = fighter.pos.x;
  fighter.prevPos.y = fighter.pos.y;
  fighter.prevPos.z = fighter.pos.z;
  fighter.prevEyeHeight = fighter.eyeHeight;

  // Timers
  if (fighter.slideBoostCooldown > 0) fighter.slideBoostCooldown = Math.max(0, fighter.slideBoostCooldown - dt);
  if (fighter.wallBounceCooldown > 0) fighter.wallBounceCooldown = Math.max(0, fighter.wallBounceCooldown - dt);
  if (fighter.fireCooldown > 0) fighter.fireCooldown = Math.max(0, fighter.fireCooldown - dt);
  if (fighter.lastMoveTagTimer > 0) fighter.lastMoveTagTimer = Math.max(0, fighter.lastMoveTagTimer - dt);
  if (fighter.shieldBrokenRecently > 0) fighter.shieldBrokenRecently = Math.max(0, fighter.shieldBrokenRecently - dt);
  fighter.recoilKick = Math.max(0, fighter.recoilKick - dt * 9.0);
  fighter.recoilPunchPitch += (0 - fighter.recoilPunchPitch) * Math.min(1, dt * 18);
  fighter.recoilPunchRoll += (0 - fighter.recoilPunchRoll) * Math.min(1, dt * 16);

  // Track player-driven aim rotation rate (used for authentic Apex Recoil Smoothing)
  const fallbackYawRate = Math.abs(wrapAngle(input.yaw - fighter.yaw)) * (180 / Math.PI) / dt;
  const yawRateDeg = input.aimYawRateDeg > 0 ? input.aimYawRateDeg : fallbackYawRate;
  fighter.prevYaw = fighter.yaw;
  fighter.prevPitch = fighter.pitch;
  fighter.yaw = input.yaw;
  fighter.pitch = Math.max(-1.48, Math.min(1.48, input.pitch));

  // Weapon switching (Slot 1 / Slot 2 from fighter's chosen loadout)
  if (input.weaponSlot === 1 || input.weaponSlot === 2) {
    const nextSlot = input.weaponSlot - 1;
    const nextId = fighter.loadout[nextSlot] || fighter.weaponId;
    if (fighter.activeSlot !== nextSlot || fighter.weaponId !== nextId) {
      cancelReload(fighter, events, 'swap');
      fighter.activeSlot = nextSlot;
      fighter.weaponId = nextId;
      fighter.shotsInBurst = 0;
      fighter.burstRemaining = 0;
      fighter.chokeCharge = 0;
      fighter.semiFireBuffer = 0;
      fighter.healingTimer = 0;
    }
  }

  if (input.melee) {
    cancelReload(fighter, events, 'melee');
  }

  const weapon = WEAPONS[fighter.weaponId];

  // Shield Cell Healing (+50 Shield first, any overflow restores Health)
  const needsHeal = fighter.shield < HEALTH.MAX_SHIELD || fighter.hp < HEALTH.MAX_HP;
  if (input.heal && fighter.healingTimer <= 0 && needsHeal && fighter.reloadTimer <= 0) {
    fighter.healingTimer = HEALTH.CELL_DURATION;
    events.onHealStart?.(fighter);
  }
  if (fighter.healingTimer > 0) {
    if (input.fire || input.sprint) {
      fighter.healingTimer = 0; // Firing cancels heal like Apex
    } else {
      fighter.healingTimer -= dt;
      if (fighter.healingTimer <= 0) {
        fighter.healingTimer = 0;
        const shieldNeeded = HEALTH.MAX_SHIELD - fighter.shield;
        const shieldGain = Math.min(shieldNeeded, HEALTH.CELL_AMOUNT);
        fighter.shield += shieldGain;
        const remaining = HEALTH.CELL_AMOUNT - shieldGain;
        if (remaining > 0) {
          fighter.hp = Math.min(HEALTH.MAX_HP, fighter.hp + remaining);
        }
        events.onHealComplete?.(fighter);
      }
    }
  }

  // Reloading (event-synchronized tactical vs empty magazine reload)
  const rs = fighter.reloadState;
  if (input.reload && !rs.active && fighter.reloadTimer <= 0 && fighter.ammo[fighter.weaponId] < weapon.magSize) {
    beginReload(fighter, weapon, events);
  }
  if (rs.active) {
    rs.elapsed += dt;
    const cfg = getFighterReloadConfig(fighter, rs.weaponId);
    const tl = computeTimeline(cfg, rs.variant);
    const u = Math.min(1, rs.elapsed / Math.max(0.05, rs.duration));

    if (!rs.eventsFired.magDetached && u >= tl.events.magDetached) {
      rs.eventsFired.magDetached = true;
      events.onReloadEvent?.(fighter, 'magDetached', rs);
    }
    if (!rs.eventsFired.magRetrieved && u >= tl.events.magRetrieved) {
      rs.eventsFired.magRetrieved = true;
      events.onReloadEvent?.(fighter, 'magRetrieved', rs);
    }
    if (!rs.eventsFired.magInserted && u >= tl.events.magInserted) {
      rs.eventsFired.magInserted = true;
      events.onReloadEvent?.(fighter, 'magInserted', rs);
    }
    if (!rs.eventsFired.ammoCommitted && u >= tl.events.ammoCommitted) {
      rs.eventsFired.ammoCommitted = true;
      if (!rs.ammoCommitted && fighter.weaponId === rs.weaponId) {
        rs.ammoCommitted = true;
        fighter.ammo[rs.weaponId] = weapon.magSize;
      }
      events.onReloadEvent?.(fighter, 'ammoCommitted', rs);
    }
    if (!rs.eventsFired.weaponReady && u >= tl.events.weaponReady) {
      rs.eventsFired.weaponReady = true;
      fighter.reloadTimer = 0;
      events.onReloadEvent?.(fighter, 'weaponReady', rs);
    }

    if (!rs.eventsFired.weaponReady) {
      fighter.reloadTimer = Math.max(0.001, rs.duration * tl.events.weaponReady - rs.elapsed);
    }
    if (rs.elapsed >= rs.duration) {
      if (!rs.ammoCommitted && fighter.weaponId === rs.weaponId) {
        rs.ammoCommitted = true;
        fighter.ammo[rs.weaponId] = weapon.magSize;
      }
      rs.active = false;
      fighter.reloadTimer = 0;
      fighter.reloadDuration = 0;
      events.onReloadComplete?.(fighter, rs);
    }
  }

  // ADS blend & shotgun precision choke charge
  const wantAds = input.ads && fighter.reloadTimer <= 0 && fighter.healingTimer <= 0 && !fighter.climbing;
  if (wantAds && rs.active && rs.eventsFired.weaponReady) {
    rs.active = false;
  }
  fighter.adsBlend += ((wantAds ? 1 : 0) - fighter.adsBlend) * Math.min(1, dt * 16);
  fighter.adsActive = wantAds; // Read by the viewmodel for its own time-based ADS blend.
  if (weapon.chokeDuration > 0 && wantAds && fighter.fireCooldown <= 0.12) {
    fighter.chokeCharge = Math.min(1, fighter.chokeCharge + dt / weapon.chokeDuration);
  } else {
    fighter.chokeCharge = Math.max(0, fighter.chokeCharge - dt * 3.5);
  }

  // --- MOVEMENT PHYSICS ---
  const forwardX = -Math.sin(fighter.yaw);
  const forwardZ = -Math.cos(fighter.yaw);
  const rightX = Math.cos(fighter.yaw);
  const rightZ = -Math.sin(fighter.yaw);

  let wishX = forwardX * input.moveForward + rightX * input.moveRight;
  let wishZ = forwardZ * input.moveForward + rightZ * input.moveRight;
  const wishLen = Math.hypot(wishX, wishZ);
  if (wishLen > 1e-4) {
    wishX /= wishLen;
    wishZ /= wishLen;
  }

  const horizSpeed = Math.hypot(fighter.vel.x, fighter.vel.z);
  const canSprint = input.sprint && input.moveForward > 0.35 && !wantAds && !input.fire && fighter.healingTimer <= 0;

  // Slide initiation & maintenance
  const stickMag = Math.hypot(input.moveForward, input.moveRight);
  if (!fighter.grounded) {
    if (!input.crouch) fighter.airSlideArmed = false;
    else if (stickMag >= PHYSICS.AIR_SLIDE_STICK_MIN) fighter.airSlideArmed = true;
  }
  if (fighter.grounded && input.crouch) {
    if (!fighter.sliding) {
      const airSlide = fighter.airSlideArmed && (wishLen > 1e-4 || horizSpeed > 0.5);
      if (horizSpeed >= PHYSICS.SLIDE_MIN_ENTRY_SPEED || airSlide) {
        fighter.sliding = true;
        if (fighter.slideBoostCooldown <= 0) {
          const useVel = horizSpeed > 0.5;
          const boostDirX = useVel ? fighter.vel.x / horizSpeed : (wishLen > 1e-4 ? wishX : forwardX);
          const boostDirZ = useVel ? fighter.vel.z / horizSpeed : (wishLen > 1e-4 ? wishZ : forwardZ);
          let targetSpeed = Math.max(horizSpeed + 2.4, PHYSICS.SLIDE_INITIAL_BOOST);
          if (horizSpeed < PHYSICS.SLIDE_MIN_ENTRY_SPEED) {
            // Below sprint speed only the air-crouch rule got us here, so ramp the boost up from a small standstill slide.
            const t = horizSpeed / PHYSICS.SLIDE_MIN_ENTRY_SPEED;
            targetSpeed = PHYSICS.AIR_SLIDE_STANDSTILL_SPEED + (targetSpeed - PHYSICS.AIR_SLIDE_STANDSTILL_SPEED) * t * t;
          }
          fighter.vel.x = boostDirX * targetSpeed;
          fighter.vel.z = boostDirZ * targetSpeed;
          fighter.slideBoostCooldown = PHYSICS.SLIDE_BOOST_COOLDOWN;
          setMoveTag(fighter, 'SLIDE', 0.9);
          events.onSlide?.(fighter);
        }
      }
    } else if (horizSpeed < PHYSICS.SLIDE_EXIT_SPEED && fighter.groundNormal.y > 0.98) {
      fighter.sliding = false;
    }
  } else {
    fighter.sliding = false;
  }
  if (fighter.grounded) fighter.airSlideArmed = false;

  fighter.crouching = input.crouch || fighter.sliding;

  // Smooth crouch/stand height & camera eye height
  const targetHeight = fighter.crouching ? PHYSICS.CROUCH_HEIGHT : PHYSICS.STAND_HEIGHT;
  const targetEye = fighter.crouching ? PHYSICS.CROUCH_EYE_HEIGHT : PHYSICS.STAND_EYE_HEIGHT;
  fighter.currentHeight += (targetHeight - fighter.currentHeight) * Math.min(1, dt * 16);
  fighter.eyeHeight += (targetEye - fighter.eyeHeight) * Math.min(1, dt * 16);

  // Wall Climb & Wall Bounce (while airborne near a wall)
  fighter.climbing = false;
  if (!fighter.grounded && fighter.wallNormal) {
    const facingWall = -(forwardX * fighter.wallNormal.x + forwardZ * fighter.wallNormal.z);
    if (input.jumpPressed && fighter.wallBounceCooldown <= 0) {
      // Apex Wall Bounce!
      fighter.vel.x = fighter.vel.x * 0.45 + fighter.wallNormal.x * PHYSICS.WALL_BOUNCE_OUT + wishX * 2.2;
      fighter.vel.z = fighter.vel.z * 0.45 + fighter.wallNormal.z * PHYSICS.WALL_BOUNCE_OUT + wishZ * 2.2;
      fighter.vel.y = PHYSICS.WALL_BOUNCE_UP;
      fighter.wallBounceCooldown = PHYSICS.WALL_BOUNCE_COOLDOWN;
      fighter.wallClimbTime = 0;
      setMoveTag(fighter, 'WALL BOUNCE', 1.1);
      events.onWallBounce?.(fighter);
    } else if (input.jump && input.moveForward > 0.4 && facingWall > 0.35 && fighter.wallClimbTime < PHYSICS.WALL_CLIMB_MAX_TIME) {
      fighter.climbing = true;
      cancelReload(fighter, events, 'climb');
      fighter.wallClimbTime += dt;
      fighter.vel.y = PHYSICS.WALL_CLIMB_SPEED;
      setMoveTag(fighter, 'CLIMB', 0.4);
    }
  }

  // Ground vs Air movement
  if (fighter.grounded) {
    fighter.wallClimbTime = 0;

    if (input.jumpPressed) {
      // Jump (or Slide-Jump!)
      const wasSliding = fighter.sliding;
      fighter.grounded = false;
      fighter.sliding = false;
      fighter.vel.y = PHYSICS.JUMP_SPEED;
      if (wasSliding) {
        const sp = Math.hypot(fighter.vel.x, fighter.vel.z);
        if (sp > 0.5) {
          const boosted = Math.min(13.2, sp + PHYSICS.SLIDE_JUMP_BONUS);
          fighter.vel.x = (fighter.vel.x / sp) * boosted;
          fighter.vel.z = (fighter.vel.z / sp) * boosted;
        }
        setMoveTag(fighter, 'SLIDE JUMP', 1.0);
        events.onSlideJump?.(fighter);
      } else {
        events.onJump?.(fighter);
      }
    } else if (fighter.sliding) {
      // Low-friction slide + downhill slope gravity boost!
      applyFriction(fighter.vel, PHYSICS.SLIDE_FRICTION, dt);
      // Downhill component of ground normal pushes you faster down ramps
      if (fighter.groundNormal.y < 0.995) {
        fighter.vel.x += fighter.groundNormal.x * PHYSICS.SLIDE_SLOPE_ACCEL * dt;
        fighter.vel.z += fighter.groundNormal.z * PHYSICS.SLIDE_SLOPE_ACCEL * dt;
      }
      // Slight steerability while sliding
      if (wishLen > 0.1) {
        accelerate(fighter.vel, wishX, wishZ, 3.2, 2.2, dt);
      }
    } else {
      // Standard ground movement (with faster, snappier lateral side-strafing)
      applyFriction(fighter.vel, PHYSICS.GROUND_FRICTION, dt);
      const rawMoveMag = Math.hypot(input.moveForward, input.moveRight);
      const lateralFrac = rawMoveMag > 0.01 ? Math.abs(input.moveRight) / rawMoveMag : 0;
      let wishSpeed = canSprint ? PHYSICS.SPRINT_SPEED : PHYSICS.WALK_SPEED;
      if (fighter.crouching) wishSpeed = PHYSICS.CROUCH_SPEED;
      if (!canSprint && lateralFrac > 0) {
        wishSpeed *= 1 + (PHYSICS.STRAFE_SPEED_MULT - 1) * lateralFrac;
      }
      if (wantAds) wishSpeed *= weapon.adsMoveMult;
      if (fighter.healingTimer > 0) wishSpeed *= HEALTH.CELL_MOVE_MULT;
      if (wishLen > 0.01) {
        const analogMag = Math.min(1, rawMoveMag);
        const accel = PHYSICS.GROUND_ACCEL * (1 + (PHYSICS.STRAFE_ACCEL_MULT - 1) * lateralFrac);
        accelerate(fighter.vel, wishX, wishZ, wishSpeed * analogMag, accel, dt);
      }
    }
  } else {
    // Airborne: Gravity + Source Air Strafing!
    if (!fighter.climbing) {
      fighter.vel.y -= PHYSICS.GRAVITY * dt;
    }
    if (wishLen > 0.01) {
      const prevSpeed = Math.hypot(fighter.vel.x, fighter.vel.z);
      accelerate(fighter.vel, wishX, wishZ, PHYSICS.AIR_WISH_CAP, PHYSICS.AIR_ACCEL, dt);
      const nextSpeed = Math.hypot(fighter.vel.x, fighter.vel.z);
      if (Math.abs(input.moveRight) > 0.5 && prevSpeed > 6.5 && nextSpeed >= prevSpeed - 0.05 && fighter.lastMoveTagTimer <= 0) {
        setMoveTag(fighter, 'AIR STRAFE', 0.45);
      }
    }
  }

  // Integrate velocity & resolve collisions
  fighter.pos.x += fighter.vel.x * dt;
  fighter.pos.y += fighter.vel.y * dt;
  fighter.pos.z += fighter.vel.z * dt;

  const contact = resolveArenaCollisions(arena, fighter.pos, fighter.vel, PHYSICS.PLAYER_RADIUS, fighter.currentHeight);
  fighter.grounded = contact.grounded;
  fighter.groundNormal = contact.groundNormal;
  fighter.wallNormal = contact.wallNormal;

  // --- SHOOTING & RECOIL ---
  if (fighter.recoilResetTimer > 0) {
    fighter.recoilResetTimer -= dt;
    if (fighter.recoilResetTimer <= 0) {
      fighter.shotsInBurst = 0;
    }
  }

  // Semi-auto trigger edge & short input buffer (for Hawk-45 & Shatter-11)
  const freshTrigger = input.fire && !fighter.prevFire;
  fighter.prevFire = input.fire;
  if (fighter.semiFireBuffer > 0) fighter.semiFireBuffer = Math.max(0, fighter.semiFireBuffer - dt);
  if (freshTrigger) fighter.semiFireBuffer = 0.14;

  const isPlayerControlled = fighter.id === 'player';
  let wantFire;
  if (weapon.semiAuto && isPlayerControlled) {
    wantFire = freshTrigger || fighter.semiFireBuffer > 0;
  } else {
    wantFire = input.fire || fighter.burstRemaining > 0;
  }

  const canFire = wantFire && fighter.fireCooldown <= 0 && fighter.reloadTimer <= 0 && !fighter.climbing;
  if (canFire) {
    fighter.semiFireBuffer = 0;
    if (fighter.ammo[fighter.weaponId] <= 0) {
      fighter.burstRemaining = 0;
      beginReload(fighter, weapon, events);
    } else {
      if (fighter.reloadState?.active && fighter.reloadState.eventsFired.weaponReady) {
        fighter.reloadState.active = false;
      }
      if (weapon.burstSize > 0 && fighter.burstRemaining <= 0) {
        fighter.burstRemaining = weapon.burstSize;
      }
      fireShot(fighter, weapon, yawRateDeg, arena, opponent, events);
      if (weapon.burstSize > 0) {
        fighter.burstRemaining = Math.max(0, fighter.burstRemaining - 1);
        if (fighter.burstRemaining === 0) {
          fighter.fireCooldown = weapon.burstDelay || 0.22;
        }
      }
    }
  }
}

function applyDamageToTarget(hitTarget, damageAmount) {
  let hitShield = false;
  let brokeShield = false;
  const prevShield = hitTarget.shield;
  const prevHp = hitTarget.hp;
  if (hitTarget.isRemote) {
    if (prevShield > 0) {
      hitShield = true;
      const absorbed = Math.min(prevShield, damageAmount);
      hitTarget.shield = Math.max(0, prevShield - absorbed);
      const overflow = damageAmount - absorbed;
      if (overflow > 0) hitTarget.hp = Math.max(1, hitTarget.hp - overflow);
      if (hitTarget.shield <= 0) {
        brokeShield = true;
        hitTarget.shieldBrokenRecently = 3.5;
      }
    } else {
      hitTarget.hp = Math.max(1, hitTarget.hp - damageAmount);
    }
  } else {
    if (hitTarget.shield > 0) {
      hitShield = true;
      const absorbed = Math.min(hitTarget.shield, damageAmount);
      hitTarget.shield -= absorbed;
      const overflow = damageAmount - absorbed;
      if (overflow > 0) hitTarget.hp = Math.max(0, hitTarget.hp - overflow);
      if (prevShield > 0 && hitTarget.shield <= 0) {
        brokeShield = true;
        hitTarget.shieldBrokenRecently = 3.5;
      }
    } else {
      hitTarget.hp = Math.max(0, hitTarget.hp - damageAmount);
    }
    if (hitTarget.hp <= 0) {
      hitTarget.alive = false;
      cancelReload(hitTarget, null, 'death');
    }
  }
  hitTarget.lastHitTime = performance.now() * 0.001;
  return {
    hitShield,
    brokeShield,
    shieldDamage: prevShield - hitTarget.shield,
    healthDamage: prevHp - hitTarget.hp,
  };
}

function fireShot(fighter, weapon, yawRateDeg, arena, opponent, events) {
  fighter.ammo[fighter.weaponId] -= 1;
  fighter.fireCooldown = 60 / weapon.rpm;
  fighter.recoilResetTimer = weapon.recoilResetTime ?? (weapon.semiAuto ? 0.12 : 0.20);
  fighter.recoilKick = 1.0;

  const eye = getEyePosition(fighter);
  const baseDir = getLookDirection(fighter.yaw, fighter.pitch);
  const targetList = Array.isArray(opponent) ? opponent : (opponent ? [opponent] : []);

  // Spread based on ADS, precision choke, crouch, and airborne state
  let spreadDeg = weapon.hipSpreadDeg + (weapon.adsSpreadDeg - weapon.hipSpreadDeg) * fighter.adsBlend;
  if (weapon.chokeDuration > 0 && fighter.chokeCharge > 0) {
    spreadDeg = spreadDeg + (weapon.chokeMinSpreadDeg - spreadDeg) * fighter.chokeCharge;
  }
  if (!fighter.grounded) spreadDeg *= 1.45;
  else if (fighter.crouching && fighter.adsBlend < 0.5) spreadDeg *= 0.78;
  const spreadRad = (spreadDeg * Math.PI) / 180;

  // Firing discharges shotgun choke
  fighter.chokeCharge = 0;

  // Deterministic Apex recoil pattern + authentic Apex Recoil Smoothing (~12..38 deg/s) + optional per-weapon user recoil slider!
  const patIdx = Math.min(weapon.pattern.length - 1, fighter.shotsInBurst);
  const [patYaw, patPitch] = weapon.pattern[patIdx];
  const smoothRatio = Math.min(1, Math.max(0, (yawRateDeg - 12) / 26));
  const userRecoilMult = Math.max(0, Math.min(2.5, fighter.weaponRecoilMults?.[weapon.id] ?? 1.0));
  const horizMult = (1 - smoothRatio * (weapon.recoilHorizSmooth ?? 0.88)) * weapon.recoilScale * userRecoilMult;
  const vertMult = (1 - smoothRatio * (weapon.recoilVertSmooth ?? 0.62)) * weapon.recoilScale * userRecoilMult;

  const jitter = (weapon.recoilJitterDeg ?? 0.08) * (1 - smoothRatio * 0.72) * userRecoilMult;
  const yawDeg = patYaw * horizMult + (Math.random() - 0.5) * 2 * jitter;
  const pitchDeg = patPitch * vertMult + (Math.random() - 0.5) * jitter;

  const punch = (weapon.cameraPunch ?? 1.0) * (1 - smoothRatio * 0.40) * userRecoilMult;
  fighter.recoilPunchPitch = Math.min(0.048, fighter.recoilPunchPitch + 0.0072 * punch);
  fighter.recoilPunchRoll = Math.max(-0.020, Math.min(0.020, fighter.recoilPunchRoll + (patYaw >= 0 ? 1 : -1) * 0.0036 * punch));

  const recoilYawRad = (yawDeg * Math.PI) / 180;
  const recoilPitchRad = (pitchDeg * Math.PI) / 180;
  fighter.shotsInBurst += 1;

  // Trace 1 ray (standard) or 11 star-pattern rays (Shatter-11 shotgun)
  const pelletCount = weapon.pellets || 1;
  const pelletPoints = [];
  let totalDamage = 0;
  let anyHit = false;
  let anyHeadshot = false;
  let anyHitShield = false;
  let anyBrokeShield = false;
  let primaryTarget = null;
  let primaryHitPoint = null;
  const hitReports = [];

  for (let p = 0; p < pelletCount; p++) {
    let rx, ry;
    if (pelletCount > 1) {
      const [sx, sy] = STAR_PELLET_PATTERN[p % STAR_PELLET_PATTERN.length];
      rx = (sx + (Math.random() - 0.5) * 0.14) * spreadRad;
      ry = (sy + (Math.random() - 0.5) * 0.14) * spreadRad;
    } else {
      rx = (Math.random() - 0.5) * 2 * spreadRad;
      ry = (Math.random() - 0.5) * 2 * spreadRad;
    }
    const shotDir = applyAimOffsets(baseDir, rx, ry);

    const wallHit = raycastArena(arena, eye, shotDir, weapon.range);
    const wallDist = wallHit ? wallHit.dist : weapon.range;
    let endPt = wallHit
      ? wallHit.point
      : { x: eye.x + shotDir.x * weapon.range, y: eye.y + shotDir.y * weapon.range, z: eye.z + shotDir.z * weapon.range };

    let targetHit = null;
    let hitTarget = null;
    let bestTargetDist = wallDist;
    for (let i = 0; i < targetList.length; i++) {
      const cand = targetList[i];
      if (!cand || !cand.alive) continue;
      const hit = raycastFighter(eye, shotDir, cand, bestTargetDist);
      if (hit && hit.dist < bestTargetDist) {
        bestTargetDist = hit.dist;
        targetHit = hit;
        hitTarget = cand;
      }
    }

    if (targetHit && hitTarget) {
      endPt = targetHit.point;
      anyHit = true;
      if (targetHit.isHead) anyHeadshot = true;
      const dmg = Math.round(weapon.damage * (targetHit.isHead ? weapon.headMult : 1));
      totalDamage += dmg;
      const res = applyDamageToTarget(hitTarget, dmg);
      if (res.hitShield) anyHitShield = true;
      if (res.brokeShield) anyBrokeShield = true;
      let report = hitReports.find((r) => r.target === hitTarget);
      if (!report) {
        report = { target: hitTarget, shieldDamage: 0, healthDamage: 0, brokeShield: false, isHeadshot: false };
        hitReports.push(report);
      }
      report.shieldDamage += res.shieldDamage;
      report.healthDamage += res.healthDamage;
      if (res.brokeShield) report.brokeShield = true;
      if (targetHit.isHead) report.isHeadshot = true;
      if (!primaryTarget) {
        primaryTarget = hitTarget;
        primaryHitPoint = targetHit.point;
      }
    }
    pelletPoints.push(endPt);
  }

  events.onShot?.({
    shooter: fighter,
    target: primaryTarget || targetList[0] || null,
    weapon,
    origin: eye,
    hitPoint: primaryHitPoint || pelletPoints[0],
    pelletPoints: pelletCount > 1 ? pelletPoints : null,
    hit: anyHit,
    isHeadshot: anyHeadshot,
    damage: totalDamage,
    hitShield: anyHitShield,
    brokeShield: anyBrokeShield,
    hitReports,
    recoilYawRad,
    recoilPitchRad,
  });
}

function applyAimOffsets(dir, yawOff, pitchOff) {
  // Orthonormal basis around dir
  const rightX = -dir.z;
  const rightZ = dir.x;
  const rLen = Math.hypot(rightX, rightZ) || 1;
  const rx = rightX / rLen;
  const rz = rightZ / rLen;
  const ux = -dir.y * rz;
  const uy = dir.x * rz - dir.z * rx;
  const uz = dir.y * rx;

  const x = dir.x + rx * yawOff + ux * pitchOff;
  const y = dir.y + uy * pitchOff;
  const z = dir.z + rz * yawOff + uz * pitchOff;
  const len = Math.hypot(x, y, z) || 1;
  return { x: x / len, y: y / len, z: z / len };
}

export function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}
