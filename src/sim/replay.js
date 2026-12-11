import { WEAPONS } from './constants.js';
import { wrapAngle } from './fighter.js';

const MAX_REPLAY_FRAMES = 5400; // Up to 90 seconds at 60 Hz

function snapFighter(f) {
  if (!f) return null;
  return {
    id: f.id,
    x: f.pos.x,
    y: f.pos.y,
    z: f.pos.z,
    vx: f.vel.x,
    vy: f.vel.y,
    vz: f.vel.z,
    yaw: f.yaw,
    pitch: f.pitch,
    h: f.currentHeight,
    eh: f.eyeHeight,
    c: f.crouching ? 1 : 0,
    sl: f.sliding ? 1 : 0,
    w: f.weaponId,
    hp: f.hp,
    sh: f.shield,
    alive: f.alive ? 1 : 0,
    ads: f.adsBlend || 0,
    rk: f.recoilKick || 0,
    rpp: f.recoilPunchPitch || 0,
    rpr: f.recoilPunchRoll || 0,
    rel: f.reloadTimer || 0,
    ht: f.healingTimer || 0,
    cc: f.chokeCharge || 0,
    am: f.ammo ? (f.ammo[f.weaponId] ?? 0) : 0,
    as: f.activeSlot || 0,
    un: f.unarmed ? 1 : 0,
  };
}

function lerpFighter(a, b, t, weaponScopes = null, loadout = null) {
  if (!a) return null;
  const srcB = b || a;
  const x = a.x + (srcB.x - a.x) * t;
  const y = a.y + (srcB.y - a.y) * t;
  const z = a.z + (srcB.z - a.z) * t;
  const eh = a.eh + (srcB.eh - a.eh) * t;
  const pos = { x, y, z };
  const weaponId = t < 0.5 ? a.w : srcB.w;
  const ammoVal = t < 0.5 ? (a.am ?? 0) : (srcB.am ?? 0);
  const activeSlot = t < 0.5 ? (a.as || 0) : (srcB.as || 0);
  return {
    id: a.id,
    pos,
    prevPos: { x, y, z },
    vel: {
      x: a.vx + (srcB.vx - a.vx) * t,
      y: a.vy + (srcB.vy - a.vy) * t,
      z: a.vz + (srcB.vz - a.vz) * t,
    },
    yaw: wrapAngle(a.yaw + wrapAngle(srcB.yaw - a.yaw) * t),
    pitch: a.pitch + (srcB.pitch - a.pitch) * t,
    currentHeight: a.h + (srcB.h - a.h) * t,
    eyeHeight: eh,
    prevEyeHeight: eh,
    grounded: Math.abs(a.vy) < 0.25,
    crouching: Boolean(t < 0.5 ? a.c : srcB.c),
    sliding: Boolean(t < 0.5 ? a.sl : srcB.sl),
    weaponId,
    loadout: loadout || [weaponId, weaponId],
    activeSlot,
    ammo: { [weaponId]: ammoVal },
    weaponScopes: weaponScopes || null,
    hp: a.hp + (srcB.hp - a.hp) * t,
    shield: a.sh + (srcB.sh - a.sh) * t,
    alive: Boolean(t < 0.5 ? a.alive : srcB.alive),
    adsBlend: a.ads + (srcB.ads - a.ads) * t,
    recoilKick: a.rk + (srcB.rk - a.rk) * t,
    recoilPunchPitch: a.rpp + (srcB.rpp - a.rpp) * t,
    recoilPunchRoll: a.rpr + (srcB.rpr - a.rpr) * t,
    reloadTimer: a.rel + (srcB.rel - a.rel) * t,
    healingTimer: (a.ht || 0) + ((srcB.ht || 0) - (a.ht || 0)) * t,
    chokeCharge: a.cc + (srcB.cc - a.cc) * t,
    lastMoveTagTimer: 0,
    unarmed: Boolean(a.un),
  };
}

/**
 * Lightweight 60 Hz In-Engine 3D Round Replay Recorder.
 * Records the active round in RAM (~150-250 KB), supports smooth arbitrary
 * slow-motion interpolation (0.1x..1.0x), optical 3D zoom, and camera switching,
 * and deletes the stored clip immediately when any new round begins.
 */
export class RoundReplayRecorder {
  constructor() {
    this.clear();
  }

  clear() {
    this.recording = false;
    this.simTime = 0;
    this.frames = [];
    this.shots = [];
    this.meta = null;
  }

  start(meta = {}) {
    this.clear();
    this.recording = true;
    this.meta = {
      mapId: meta.mapId || 'firing_range',
      mode: meta.mode || 'bot',
      playerLabel: meta.playerLabel || 'YOU',
      enemyLabels: Array.isArray(meta.enemyLabels) ? [...meta.enemyLabels] : ['ECHO BOT'],
      teammateLabel: meta.teammateLabel || 'TEAMMATE',
      weaponScopes: meta.weaponScopes ? { ...meta.weaponScopes } : null,
      loadout: Array.isArray(meta.loadout) ? [...meta.loadout] : ['viper9', 'pulse30'],
      isCoop: Boolean(meta.isCoop),
      isBotDuel: Boolean(meta.isBotDuel),
    };
  }

  stop() {
    this.recording = false;
  }

  hasClip() {
    return this.frames.length >= 10 && this.duration > 0.2;
  }

  get duration() {
    if (this.frames.length < 2) return 0;
    return this.frames[this.frames.length - 1].t;
  }

  recordFrame(dt, player, enemies, intents, teammate, lookYaw, lookPitch) {
    if (!this.recording) return;
    if (this.frames.length >= MAX_REPLAY_FRAMES) return;
    this.simTime += dt;
    const enemyList = Array.isArray(enemies) ? enemies : [enemies];
    this.frames.push({
      t: this.simTime,
      p: snapFighter(player),
      e: enemyList.map(snapFighter),
      tm: snapFighter(teammate),
      intents: Array.isArray(intents) ? [...intents] : [intents || ''],
      ly: lookYaw,
      lp: lookPitch,
    });
  }

  recordShot(shotInfo, isPlayer, renderRig = 0) {
    if (!this.recording || !shotInfo) return;
    const wId = shotInfo.weapon?.id || 'viper9';
    this.shots.push({
      t: this.simTime,
      isPlayer: Boolean(isPlayer),
      renderRig,
      weaponId: wId,
      origin: { x: shotInfo.origin.x, y: shotInfo.origin.y, z: shotInfo.origin.z },
      hitPoint: { x: shotInfo.hitPoint.x, y: shotInfo.hitPoint.y, z: shotInfo.hitPoint.z },
      pelletPoints: shotInfo.pelletPoints
        ? shotInfo.pelletPoints.map((pt) => ({ x: pt.x, y: pt.y, z: pt.z }))
        : null,
      hit: Boolean(shotInfo.hit),
      isHeadshot: Boolean(shotInfo.isHeadshot),
      hitShield: Boolean(shotInfo.hitShield),
      brokeShield: Boolean(shotInfo.brokeShield),
      damage: shotInfo.damage || 0,
      adsBlend: shotInfo.shooter?.adsBlend || 0,
    });
  }

  /**
   * Sample a smoothly interpolated frame at any fractional timestamp `time` (seconds).
   */
  sampleAt(time) {
    const n = this.frames.length;
    if (n === 0) return null;
    if (n === 1 || time <= this.frames[0].t) {
      const f = this.frames[0];
      return this._hydrateFrame(f, f, 0);
    }
    const last = this.frames[n - 1];
    if (time >= last.t) {
      return this._hydrateFrame(last, last, 0);
    }

    // Binary search for bracketing frames [lo, lo + 1]
    let lo = 0;
    let hi = n - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (this.frames[mid].t <= time) lo = mid;
      else hi = mid;
    }
    const f0 = this.frames[lo];
    const f1 = this.frames[hi];
    const span = Math.max(1e-5, f1.t - f0.t);
    const frac = Math.max(0, Math.min(1, (time - f0.t) / span));
    return this._hydrateFrame(f0, f1, frac);
  }

  _hydrateFrame(f0, f1, frac) {
    const scopes = this.meta?.weaponScopes || null;
    const loadout = this.meta?.loadout || null;
    const player = lerpFighter(f0.p, f1.p, frac, scopes, loadout);
    const enemies = f0.e.map((e0, i) => lerpFighter(e0, f1.e[i] || e0, frac, null, null));
    const teammate = f0.tm ? lerpFighter(f0.tm, f1.tm || f0.tm, frac, null, null) : null;
    const lookYaw = wrapAngle(f0.ly + wrapAngle(f1.ly - f0.ly) * frac);
    const lookPitch = f0.lp + (f1.lp - f0.lp) * frac;
    return {
      t: f0.t + (f1.t - f0.t) * frac,
      player,
      enemies,
      teammate,
      intents: f0.intents,
      lookYaw,
      lookPitch,
    };
  }

  /**
   * Retrieve all shot events fired in (prevTime, currTime] (inclusive of t=0 when starting at 0).
   */
  getShotsInRange(prevTime, currTime) {
    if (currTime <= prevTime || this.shots.length === 0) return [];
    const includeZero = prevTime <= 0;
    const out = [];
    for (let i = 0; i < this.shots.length; i++) {
      const s = this.shots[i];
      if (s.t > currTime) break;
      if (includeZero ? s.t >= prevTime : s.t > prevTime) {
        out.push({
          ...s,
          weapon: WEAPONS[s.weaponId] || WEAPONS.viper9,
          shooter: { adsBlend: s.adsBlend },
        });
      }
    }
    return out;
  }
}
