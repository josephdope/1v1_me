import { ARENA, PHYSICS } from './constants.js';

/**
 * Shared 1v1 Arena Geometry, Collision & Raycasting
 * Used identically by Human Player, Adaptive Bot, Bullet Raycasts, and Three.js Renderer.
 */

export function createArena() {
  // Solid axis-aligned boxes: { id, minX, maxX, minY, maxY, minZ, maxZ, style }
  const boxes = [
    // Center spine low-mid cover & high pillar (classic 1v1 arena core)
    { id: 'center_pillar', minX: -1.1, maxX: 1.1, minY: 0, maxY: 3.5, minZ: -1.1, maxZ: 1.1, style: 'pillar' },
    { id: 'center_wing_l', minX: -3.2, maxX: -1.1, minY: 0, maxY: 1.25, minZ: -0.65, maxZ: 0.65, style: 'cover' },
    { id: 'center_wing_r', minX: 1.1, maxX: 3.2, minY: 0, maxY: 1.25, minZ: -0.65, maxZ: 0.65, style: 'cover' },

    // Mid-lane head-glitch boxes (symmetric across Z)
    { id: 'crate_nw', minX: -7.5, maxX: -5.3, minY: 0, maxY: 1.18, minZ: -6.2, maxZ: -4.4, style: 'crate' },
    { id: 'crate_ne', minX: 5.3, maxX: 7.5, minY: 0, maxY: 1.18, minZ: -6.2, maxZ: -4.4, style: 'crate' },
    { id: 'crate_sw', minX: -7.5, maxX: -5.3, minY: 0, maxY: 1.18, minZ: 4.4, maxZ: 6.2, style: 'crate' },
    { id: 'crate_se', minX: 5.3, maxX: 7.5, minY: 0, maxY: 1.18, minZ: 4.4, maxZ: 6.2, style: 'crate' },

    // Tall wall-bounce monoliths on the flanks
    { id: 'bounce_w', minX: -12.6, maxX: -11.4, minY: 0, maxY: 3.8, minZ: -2.4, maxZ: 2.4, style: 'bounce' },
    { id: 'bounce_e', minX: 11.4, maxX: 12.6, minY: 0, maxY: 3.8, minZ: -2.4, maxZ: 2.4, style: 'bounce' },

    // Spawn lane protective cover blocks
    { id: 'spawn_cover_s', minX: -2.0, maxX: 2.0, minY: 0, maxY: 1.22, minZ: 7.4, maxZ: 8.5, style: 'cover' },
    { id: 'spawn_cover_n', minX: -2.0, maxX: 2.0, minY: 0, maxY: 1.22, minZ: -8.5, maxZ: -7.4, style: 'cover' },

    // Elevated slide-launch decks on West & East back corners
    { id: 'deck_w', minX: -16.8, maxX: -13.2, minY: 0, maxY: 1.9, minZ: -9.5, maxZ: -5.5, style: 'deck' },
    { id: 'deck_e', minX: 13.2, maxX: 16.8, minY: 0, maxY: 1.9, minZ: 5.5, maxZ: 9.5, style: 'deck' },
    { id: 'deck_w2', minX: -16.8, maxX: -13.2, minY: 0, maxY: 1.9, minZ: 5.5, maxZ: 9.5, style: 'deck' },
    { id: 'deck_e2', minX: 13.2, maxX: 16.8, minY: 0, maxY: 1.9, minZ: -9.5, maxZ: -5.5, style: 'deck' },
  ];

  // Ramps for downhill sprint-slide momentum!
  // slopeAxis: 'z' | 'x', highEnd: 'min' | 'max'
  const ramps = [
    // Ramps leading down from the 4 elevated decks toward the middle of the arena
    { id: 'ramp_nw', minX: -16.6, maxX: -13.4, minZ: -5.5, maxZ: -0.5, height: 1.9, axis: 'z', highEnd: 'min' },
    { id: 'ramp_sw', minX: -16.6, maxX: -13.4, minZ: 0.5, maxZ: 5.5, height: 1.9, axis: 'z', highEnd: 'max' },
    { id: 'ramp_ne', minX: 13.4, maxX: 16.6, minZ: -5.5, maxZ: -0.5, height: 1.9, axis: 'z', highEnd: 'min' },
    { id: 'ramp_se', minX: 13.4, maxX: 16.6, minZ: 0.5, maxZ: 5.5, height: 1.9, axis: 'z', highEnd: 'max' },
  ];

  // Tactical cover spots for bot navigation
  const coverSpots = [
    { x: -6.4, z: -7.1 }, { x: 6.4, z: -7.1 },
    { x: -6.4, z: 7.1 }, { x: 6.4, z: 7.1 },
    { x: -2.2, z: -1.8 }, { x: 2.2, z: -1.8 },
    { x: -2.2, z: 1.8 }, { x: 2.2, z: 1.8 },
    { x: -9.8, z: 0.0 }, { x: 9.8, z: 0.0 },
    { x: 0.0, z: -9.6 }, { x: 0.0, z: 9.6 },
    { x: -15.0, z: -7.5 }, { x: 15.0, z: 7.5 },
    { x: -15.0, z: 7.5 }, { x: 15.0, z: -7.5 },
  ];

  return {
    halfW: ARENA.HALF_W,
    halfD: ARENA.HALF_D,
    wallH: ARENA.WALL_H,
    boxes,
    ramps,
    coverSpots,
    spawns: {
      player: { x: 0, y: 0, z: 11.8, yaw: 0 },       // Facing -Z
      bot: { x: 0, y: 0, z: -11.8, yaw: Math.PI },   // Facing +Z
      coopSouth: [
        { x: -4.2, y: 0, z: 11.8, yaw: 0 },
        { x: 4.2, y: 0, z: 11.8, yaw: 0 },
      ],
      coopNorth: [
        { x: -4.2, y: 0, z: -11.8, yaw: Math.PI },
        { x: 4.2, y: 0, z: -11.8, yaw: Math.PI },
      ],
    },
  };
}

/**
 * Compute ramp surface height and unit normal at (x, z), or null if outside ramp footprint.
 */
export function sampleRamp(ramp, x, z, pad = 0) {
  if (x < ramp.minX - pad || x > ramp.maxX + pad || z < ramp.minZ - pad || z > ramp.maxZ + pad) {
    return null;
  }
  const cx = Math.max(ramp.minX, Math.min(ramp.maxX, x));
  const cz = Math.max(ramp.minZ, Math.min(ramp.maxZ, z));
  let t = 0;
  let nx = 0, ny = 1, nz = 0;
  if (ramp.axis === 'z') {
    const len = ramp.maxZ - ramp.minZ;
    t = ramp.highEnd === 'min' ? (ramp.maxZ - cz) / len : (cz - ramp.minZ) / len;
    const slopeSign = ramp.highEnd === 'min' ? 1 : -1;
    const hyp = Math.hypot(len, ramp.height);
    ny = len / hyp;
    nz = (ramp.height / hyp) * slopeSign;
  } else {
    const len = ramp.maxX - ramp.minX;
    t = ramp.highEnd === 'min' ? (ramp.maxX - cx) / len : (cx - ramp.minX) / len;
    const slopeSign = ramp.highEnd === 'min' ? 1 : -1;
    const hyp = Math.hypot(len, ramp.height);
    ny = len / hyp;
    nx = (ramp.height / hyp) * slopeSign;
  }
  return {
    y: Math.max(0, Math.min(ramp.height, t * ramp.height)),
    nx, ny, nz,
  };
}

/**
 * Resolve cylinder/capsule collisions against floor, ramps, boxes, and arena bounds.
 * Mutates `pos` and `vel`, returns contact info `{ grounded, groundNormal, wallNormal }`.
 */
export function resolveArenaCollisions(arena, pos, vel, radius, height) {
  let grounded = false;
  const groundNormal = { x: 0, y: 1, z: 0 };
  let wallNormal = null;

  // 1. Arena outer perimeter walls
  const maxX = arena.halfW - radius;
  const maxZ = arena.halfD - radius;
  if (pos.x < -maxX) {
    pos.x = -maxX;
    if (vel.x < 0) vel.x = 0;
    wallNormal = { x: 1, y: 0, z: 0 };
  } else if (pos.x > maxX) {
    pos.x = maxX;
    if (vel.x > 0) vel.x = 0;
    wallNormal = { x: -1, y: 0, z: 0 };
  }
  if (pos.z < -maxZ) {
    pos.z = -maxZ;
    if (vel.z < 0) vel.z = 0;
    wallNormal = { x: 0, y: 0, z: 1 };
  } else if (pos.z > maxZ) {
    pos.z = maxZ;
    if (vel.z > 0) vel.z = 0;
    wallNormal = { x: 0, y: 0, z: -1 };
  }

  // 2. Ramps (walkable slopes + side walls)
  for (let i = 0; i < arena.ramps.length; i++) {
    const ramp = arena.ramps[i];
    const sample = sampleRamp(ramp, pos.x, pos.z, radius * 0.35);
    if (sample) {
      if (pos.y <= sample.y + 0.14 && pos.y >= sample.y - 0.65 && vel.y <= 1.5) {
        pos.y = sample.y;
        if (vel.y < 0) vel.y = 0;
        grounded = true;
        groundNormal.x = sample.nx;
        groundNormal.y = sample.ny;
        groundNormal.z = sample.nz;
      }
    }
  }

  // 3. Solid AABB boxes
  for (let i = 0; i < arena.boxes.length; i++) {
    const b = arena.boxes[i];
    // Quick vertical overlap check
    if (pos.y + height <= b.minY || pos.y >= b.maxY + 0.08) continue;

    // Closest point on box XZ to cylinder center
    const closestX = Math.max(b.minX, Math.min(b.maxX, pos.x));
    const closestZ = Math.max(b.minZ, Math.min(b.maxZ, pos.z));
    const dx = pos.x - closestX;
    const dz = pos.z - closestZ;
    const distSq = dx * dx + dz * dz;

    if (distSq < radius * radius) {
      // Check if standing on top of or stepping onto the box
      const topDelta = b.maxY - pos.y;
      if (topDelta <= PHYSICS.STEP_HEIGHT && vel.y <= 1.2) {
        pos.y = b.maxY;
        if (vel.y < 0) vel.y = 0;
        grounded = true;
        groundNormal.x = 0;
        groundNormal.y = 1;
        groundNormal.z = 0;
        continue;
      }

      // Check head bonk from underneath
      const bottomDelta = (pos.y + height) - b.minY;
      if (bottomDelta < 0.25 && vel.y > 0) {
        pos.y = b.minY - height;
        vel.y = 0;
        continue;
      }

      // Horizontal push-out
      let nx = 0, nz = 0, pen = 0;
      if (distSq > 1e-8) {
        const dist = Math.sqrt(distSq);
        nx = dx / dist;
        nz = dz / dist;
        pen = radius - dist;
      } else {
        // Center is inside box XZ; push out along shortest axis
        const penL = Math.abs(pos.x - b.minX);
        const penR = Math.abs(b.maxX - pos.x);
        const penN = Math.abs(pos.z - b.minZ);
        const penS = Math.abs(b.maxZ - pos.z);
        const m = Math.min(penL, penR, penN, penS);
        if (m === penL) { nx = -1; pen = penL + radius; }
        else if (m === penR) { nx = 1; pen = penR + radius; }
        else if (m === penN) { nz = -1; pen = penN + radius; }
        else { nz = 1; pen = penS + radius; }
      }

      pos.x += nx * pen;
      pos.z += nz * pen;
      const vn = vel.x * nx + vel.z * nz;
      if (vn < 0) {
        vel.x -= vn * nx;
        vel.z -= vn * nz;
      }
      // Record wall normal for wall bounce / climb if wall is tall enough
      if (b.maxY - b.minY >= 1.5) {
        wallNormal = { x: nx, y: 0, z: nz };
      }
    }
  }

  // 4. Proximity wall check for easier wall-bouncing (slight grace margin of 0.16m)
  if (!wallNormal && !grounded) {
    wallNormal = findNearbyWallNormal(arena, pos, radius + 0.18, height);
  }

  // 5. Ground floor
  if (pos.y <= 0) {
    pos.y = 0;
    if (vel.y < 0) vel.y = 0;
    grounded = true;
    groundNormal.x = 0;
    groundNormal.y = 1;
    groundNormal.z = 0;
  }

  return { grounded, groundNormal, wallNormal };
}

function findNearbyWallNormal(arena, pos, probeRadius, height) {
  if (pos.x - probeRadius <= -arena.halfW) return { x: 1, y: 0, z: 0 };
  if (pos.x + probeRadius >= arena.halfW) return { x: -1, y: 0, z: 0 };
  if (pos.z - probeRadius <= -arena.halfD) return { x: 0, y: 0, z: 1 };
  if (pos.z + probeRadius >= arena.halfD) return { x: 0, y: 0, z: -1 };

  for (let i = 0; i < arena.boxes.length; i++) {
    const b = arena.boxes[i];
    if (b.maxY < 1.5) continue;
    if (pos.y + height * 0.7 <= b.minY || pos.y >= b.maxY) continue;
    const cx = Math.max(b.minX, Math.min(b.maxX, pos.x));
    const cz = Math.max(b.minZ, Math.min(b.maxZ, pos.z));
    const dx = pos.x - cx;
    const dz = pos.z - cz;
    const dSq = dx * dx + dz * dz;
    if (dSq > 1e-8 && dSq <= probeRadius * probeRadius) {
      const d = Math.sqrt(dSq);
      return { x: dx / d, y: 0, z: dz / d };
    }
  }
  return null;
}

/**
 * Ray-AABB intersection returning distance t >= 0 or Infinity.
 */
function intersectRayAABB(ox, oy, oz, dx, dy, dz, b) {
  let tmin = -Infinity;
  let tmax = Infinity;

  if (Math.abs(dx) > 1e-8) {
    let tx1 = (b.minX - ox) / dx;
    let tx2 = (b.maxX - ox) / dx;
    if (tx1 > tx2) { const tmp = tx1; tx1 = tx2; tx2 = tmp; }
    tmin = Math.max(tmin, tx1);
    tmax = Math.min(tmax, tx2);
  } else if (ox < b.minX || ox > b.maxX) {
    return Infinity;
  }

  if (Math.abs(dy) > 1e-8) {
    let ty1 = (b.minY - oy) / dy;
    let ty2 = (b.maxY - oy) / dy;
    if (ty1 > ty2) { const tmp = ty1; ty1 = ty2; ty2 = tmp; }
    tmin = Math.max(tmin, ty1);
    tmax = Math.min(tmax, ty2);
  } else if (oy < b.minY || oy > b.maxY) {
    return Infinity;
  }

  if (Math.abs(dz) > 1e-8) {
    let tz1 = (b.minZ - oz) / dz;
    let tz2 = (b.maxZ - oz) / dz;
    if (tz1 > tz2) { const tmp = tz1; tz1 = tz2; tz2 = tmp; }
    tmin = Math.max(tmin, tz1);
    tmax = Math.min(tmax, tz2);
  } else if (oz < b.minZ || oz > b.maxZ) {
    return Infinity;
  }

  if (tmax < 0 || tmin > tmax) return Infinity;
  return tmin >= 0 ? tmin : tmax;
}

/**
 * Raycast against arena geometry (floor, walls, boxes, ramps).
 * Returns { dist, point } or null if no hit within maxDist.
 */
export function raycastArena(arena, origin, dir, maxDist = 100) {
  let bestT = maxDist;
  let hit = false;

  // Floor plane y = 0
  if (dir.y < -1e-6 && origin.y > 0) {
    const t = -origin.y / dir.y;
    if (t > 0 && t < bestT) {
      bestT = t;
      hit = true;
    }
  }

  // Outer perimeter walls
  if (dir.x < -1e-6) {
    const t = (-arena.halfW - origin.x) / dir.x;
    if (t > 0 && t < bestT) { bestT = t; hit = true; }
  } else if (dir.x > 1e-6) {
    const t = (arena.halfW - origin.x) / dir.x;
    if (t > 0 && t < bestT) { bestT = t; hit = true; }
  }
  if (dir.z < -1e-6) {
    const t = (-arena.halfD - origin.z) / dir.z;
    if (t > 0 && t < bestT) { bestT = t; hit = true; }
  } else if (dir.z > 1e-6) {
    const t = (arena.halfD - origin.z) / dir.z;
    if (t > 0 && t < bestT) { bestT = t; hit = true; }
  }

  // Boxes
  for (let i = 0; i < arena.boxes.length; i++) {
    const t = intersectRayAABB(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, arena.boxes[i]);
    if (t < bestT) {
      bestT = t;
      hit = true;
    }
  }

  // Ramps (approximate with tight AABB + surface height march refinement)
  for (let i = 0; i < arena.ramps.length; i++) {
    const r = arena.ramps[i];
    const box = { minX: r.minX, maxX: r.maxX, minY: 0, maxY: r.height, minZ: r.minZ, maxZ: r.maxZ };
    const tEnter = intersectRayAABB(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, box);
    if (tEnter < bestT) {
      // Sample along segment inside ramp AABB
      for (let s = 0; s <= 12; s++) {
        const t = tEnter + s * 0.45;
        if (t >= bestT) break;
        const px = origin.x + dir.x * t;
        const py = origin.y + dir.y * t;
        const pz = origin.z + dir.z * t;
        const samp = sampleRamp(r, px, pz, 0.02);
        if (samp && py <= samp.y) {
          bestT = t;
          hit = true;
          break;
        }
      }
    }
  }

  if (!hit) return null;
  return {
    dist: bestT,
    point: {
      x: origin.x + dir.x * bestT,
      y: origin.y + dir.y * bestT,
      z: origin.z + dir.z * bestT,
    },
  };
}

/**
 * Raycast against a target fighter's head sphere and body capsule.
 * Returns { dist, isHead, point } or null.
 */
export function raycastFighter(origin, dir, target, maxDist = 100) {
  const height = target.currentHeight;
  const r = PHYSICS.PLAYER_RADIUS * 1.02;
  const headCenter = {
    x: target.pos.x,
    y: target.pos.y + height - 0.19,
    z: target.pos.z,
  };
  // Matches the visual 0.34x0.34x0.36 helmet silhouette cleanly (standing, crouching, sliding)
  const headR = 0.235;

  // 1. Test Head Sphere first
  const hx = origin.x - headCenter.x;
  const hy = origin.y - headCenter.y;
  const hz = origin.z - headCenter.z;
  const hb = hx * dir.x + hy * dir.y + hz * dir.z;
  const hc = hx * hx + hy * hy + hz * hz - headR * headR;
  const hDisc = hb * hb - hc;
  let headT = Infinity;
  if (hDisc >= 0) {
    const t = -hb - Math.sqrt(hDisc);
    if (t > 0.1 && t < maxDist) headT = t;
  }

  // 2. Test Body Cylinder strictly below neck/head (never blocks front-on headshots)
  const bodyTop = target.pos.y + Math.max(0.45, height - 0.35);
  const bodyBot = target.pos.y + 0.05;
  const ox = origin.x - target.pos.x;
  const oz = origin.z - target.pos.z;
  const a = dir.x * dir.x + dir.z * dir.z;
  const b = 2 * (ox * dir.x + oz * dir.z);
  const c = ox * ox + oz * oz - r * r;
  let bodyT = Infinity;
  if (a > 1e-8) {
    const disc = b * b - 4 * a * c;
    if (disc >= 0) {
      const t = (-b - Math.sqrt(disc)) / (2 * a);
      if (t > 0.1 && t < maxDist) {
        const hitY = origin.y + dir.y * t;
        if (hitY >= bodyBot && hitY <= bodyTop) {
          bodyT = t;
        }
      }
    }
  }

  if (headT < Infinity && headT <= bodyT + 0.35) {
    return {
      dist: headT,
      isHead: true,
      point: {
        x: origin.x + dir.x * headT,
        y: origin.y + dir.y * headT,
        z: origin.z + dir.z * headT,
      },
    };
  }
  if (bodyT < Infinity) {
    return {
      dist: bodyT,
      isHead: false,
      point: {
        x: origin.x + dir.x * bodyT,
        y: origin.y + dir.y * bodyT,
        z: origin.z + dir.z * bodyT,
      },
    };
  }
  return null;
}

/**
 * Simple line-of-sight check between two 3D points.
 */
export function hasLineOfSight(arena, from, to) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 1e-4) return true;
  const hit = raycastArena(arena, from, { x: dx / dist, y: dy / dist, z: dz / dist }, dist - 0.15);
  return hit === null;
}
