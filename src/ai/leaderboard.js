import { createBaselineProfile } from './profile.js';
import { WEAPONS, normalizeWeaponId } from '../sim/constants.js';

/**
 * Echo Bot Leaderboard & 1v1 Win-Likelihood Ranking Engine.
 * Ranks every trained Echo Bot (yours, friends synced over P2P, and benchmark ladder rivals)
 * by predicted 1v1 win probability combining learned combat DNA + real Bot-vs-Bot Elo record.
 */

const LB_STORAGE_KEY = 'echo_1v1_leaderboard_v1';

/**
 * Compute intrinsic 1v1 combat power score (0..1000) directly from an Echo Bot's learned DNA.
 * Higher score = higher probability of winning a 1v1 arena duel.
 */
export function computeBotDnaPower(profile) {
  const p = { ...createBaselineProfile(), ...profile };

  // 1. Tracking precision (1.0° = elite 1.0, 13.5° = brand new rookie 0.0)
  const precision = clamp01(1 - (p.trackingErrorDeg - 1.0) / 12.5);

  // 2. Headshot multiplier bias (0.02..0.50)
  const headshot = clamp01((p.headshotBias - 0.02) / 0.48);

  // 3. Reaction speed (0.11s = elite 1.0, 0.68s = brand new rookie 0.0)
  const reaction = clamp01(1 - (p.reactionTime - 0.11) / 0.57);

  // 4. Flick speed (90..560 deg/s)
  const flick = clamp01((p.flickSpeedDeg - 90) / 470);

  // 5. Evasiveness / Movement DNA (strafe cadence + crouch-strafe + slide-jump + wall-bounce + anti-mirror)
  const strafeCadence = clamp01((p.strafeSwitchHz - 0.38) / 3.1);
  const crouchEvade = clamp01(p.crouchFireRate / 0.65);
  const momentumTech = clamp01(p.slideJumpRate * 0.75 + p.wallBounceRate * 0.25);
  const antiMirrorEdge = clamp01((0.6 - p.mirrorBias) / 0.5);
  const movement = strafeCadence * 0.35 + crouchEvade * 0.28 + momentumTech * 0.25 + antiMirrorEdge * 0.12;

  // 6. Tactical IQ (playing cover, punishing cracked shields, healing when cracked)
  const cover = clamp01(1 - Math.abs(p.coverUsage - 0.36) / 0.45);
  const pressure = clamp01(p.aggressionOnCrack * 0.55 + p.retreatOnCracked * 0.25 + p.healTendency * 0.20);
  const tactics = cover * 0.45 + pressure * 0.55;

  const weighted =
    precision * 0.36 +
    headshot * 0.16 +
    reaction * 0.13 +
    flick * 0.06 +
    movement * 0.17 +
    tactics * 0.12;

  return Math.round(90 + weighted * 880); // ~90 (brand-new rookie) .. ~970 (pro mirror)
}

/**
 * Compute overall composite rating (DNA Power + real Bot-vs-Bot Elo delta)
 * and estimated 1v1 win probability against an average 520-rated arena bot.
 */
export function computeEntryRankMetrics(entry) {
  const dnaPower = computeBotDnaPower(entry.profile);
  const eloDelta = (entry.elo || 1000) - 1000;
  // Blend intrinsic DNA power with actual Bot-vs-Bot match performance
  const compositeRating = Math.round(dnaPower + eloDelta * 0.65);
  const winProbPct = Math.round((100 / (1 + Math.pow(10, -(compositeRating - 520) / 175))));
  return {
    dnaPower,
    compositeRating,
    winProbPct: Math.max(5, Math.min(99, winProbPct)),
  };
}

function createBenchmarkRivals() {
  return [
    {
      id: 'rival_predator',
      name: 'ECHO-VALKYRIE',
      owner: 'Ladder Boss',
      source: 'rival',
      duelWins: 8,
      duelLosses: 2,
      elo: 1110,
      profile: {
        ...createBaselineProfile(),
        generation: 12,
        roundsLearned: 11,
        syncLevel: 0.92,
        reactionTime: 0.15,
        trackingErrorDeg: 1.9,
        flickSpeedDeg: 470,
        headshotBias: 0.34,
        strafeSwitchHz: 2.8,
        mirrorBias: 0.28,
        crouchFireRate: 0.42,
        slideJumpRate: 0.72,
        wallBounceRate: 0.45,
        preferredRange: 11.0,
        coverUsage: 0.38,
        aggressionOnCrack: 0.85,
        retreatOnCracked: 0.68,
        healTendency: 0.55,
        preferredWeapon: 'viper9',
      },
    },
    {
      id: 'rival_beam',
      name: 'ECHO-LASER',
      owner: 'Ladder Pro',
      source: 'rival',
      duelWins: 5,
      duelLosses: 3,
      elo: 1045,
      profile: {
        ...createBaselineProfile(),
        generation: 8,
        roundsLearned: 7,
        syncLevel: 0.76,
        reactionTime: 0.19,
        trackingErrorDeg: 2.6,
        flickSpeedDeg: 380,
        headshotBias: 0.28,
        strafeSwitchHz: 2.1,
        mirrorBias: 0.45,
        crouchFireRate: 0.22,
        slideJumpRate: 0.45,
        wallBounceRate: 0.15,
        preferredRange: 15.5,
        coverUsage: 0.44,
        aggressionOnCrack: 0.68,
        retreatOnCracked: 0.58,
        healTendency: 0.48,
        preferredWeapon: 'pulse30',
      },
    },
    {
      id: 'rival_demon',
      name: 'ECHO-WRAITH',
      owner: 'Movement Tech',
      source: 'rival',
      duelWins: 4,
      duelLosses: 4,
      elo: 1005,
      profile: {
        ...createBaselineProfile(),
        generation: 6,
        roundsLearned: 5,
        syncLevel: 0.63,
        reactionTime: 0.21,
        trackingErrorDeg: 3.3,
        flickSpeedDeg: 410,
        headshotBias: 0.22,
        strafeSwitchHz: 3.2,
        mirrorBias: 0.22,
        crouchFireRate: 0.55,
        slideJumpRate: 0.85,
        wallBounceRate: 0.70,
        preferredRange: 8.5,
        coverUsage: 0.28,
        aggressionOnCrack: 0.82,
        retreatOnCracked: 0.42,
        healTendency: 0.30,
        preferredWeapon: 'stalker5',
      },
    },
    {
      id: 'rival_rookie',
      name: 'ECHO-ROOKIE',
      owner: 'Baseline Bot',
      source: 'rival',
      duelWins: 1,
      duelLosses: 7,
      elo: 925,
      profile: {
        ...createBaselineProfile(),
        generation: 2,
        roundsLearned: 1,
        syncLevel: 0.18,
        reactionTime: 0.46,
        trackingErrorDeg: 9.2,
        flickSpeedDeg: 145,
        headshotBias: 0.06,
        strafeSwitchHz: 0.85,
        mirrorBias: 0.52,
        crouchFireRate: 0.02,
        slideJumpRate: 0.05,
        wallBounceRate: 0.0,
        preferredRange: 15.0,
        coverUsage: 0.16,
        aggressionOnCrack: 0.30,
        retreatOnCracked: 0.20,
        healTendency: 0.10,
        preferredWeapon: 'anvil47',
      },
    },
  ];
}

export class BotLeaderboard {
  constructor() {
    this.entries = this._load();
  }

  _load() {
    let saved = [];
    try {
      const raw = localStorage.getItem(LB_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) saved = parsed;
      }
    } catch {
      saved = [];
    }

    const byId = new Map();
    for (const r of createBenchmarkRivals()) byId.set(r.id, r);
    for (const e of saved) {
      if (e && e.id && e.id !== 'local_user' && e.profile) {
        e.profile.preferredWeapon = normalizeWeaponId(e.profile.preferredWeapon);
        byId.set(e.id, e);
      }
    }
    return Array.from(byId.values());
  }

  _save() {
    try {
      localStorage.setItem(LB_STORAGE_KEY, JSON.stringify(this.entries));
    } catch {
      // Ignore quota errors
    }
  }

  upsertBot({ id, name, owner, source, profile }) {
    const cleanProfile = {
      ...createBaselineProfile(),
      ...profile,
      preferredWeapon: normalizeWeaponId(profile?.preferredWeapon),
    };
    const existing = this.entries.find((e) => e.id === id);
    if (existing) {
      existing.name = name || existing.name;
      existing.owner = owner || existing.owner;
      existing.profile = cleanProfile;
      existing.updatedAt = Date.now();
    } else {
      this.entries.push({
        id,
        name: name || 'ECHO-BOT',
        owner: owner || 'Player',
        source: source || 'friend',
        duelWins: 0,
        duelLosses: 0,
        elo: 1000,
        profile: cleanProfile,
        updatedAt: Date.now(),
      });
    }
    this._save();
  }

  recordBotDuelResult(winnerId, loserId) {
    const w = this.entries.find((e) => e.id === winnerId);
    const l = this.entries.find((e) => e.id === loserId);
    if (!w || !l) return;

    w.duelWins = (w.duelWins || 0) + 1;
    l.duelLosses = (l.duelLosses || 0) + 1;

    // Standard K=28 Elo update
    const wElo = w.elo || 1000;
    const lElo = l.elo || 1000;
    const expectedW = 1 / (1 + Math.pow(10, (lElo - wElo) / 400));
    const delta = Math.round(28 * (1 - expectedW));
    w.elo = wElo + Math.max(6, delta);
    l.elo = Math.max(700, lElo - Math.max(6, delta));
    this._save();
  }

  getById(id) {
    return this.entries.find((e) => e.id === id) || null;
  }

  getRankedList() {
    const decorated = this.entries.map((entry) => {
      const m = computeEntryRankMetrics(entry);
      const wName = WEAPONS[normalizeWeaponId(entry.profile.preferredWeapon)]?.shortName || 'VIPER-9';
      const trackPct = Math.round(clamp01(1 - (entry.profile.trackingErrorDeg - 1.0) / 12.5) * 100);
      const syncPct = Math.round((entry.profile.syncLevel ?? 0) * 100);
      return {
        ...entry,
        ...m,
        weaponShort: wName,
        trackPct,
        syncPct,
        reactionMs: Math.round((entry.profile.reactionTime || 0.68) * 1000),
      };
    });
    decorated.sort((a, b) => b.compositeRating - a.compositeRating || b.duelWins - a.duelWins);
    return decorated.map((item, idx) => ({ ...item, rank: idx + 1 }));
  }

  getRankOf(id) {
    const found = this.getRankedList().find((e) => e.id === id);
    return found ? found.rank : null;
  }

  mergeCloudBots(cloudEntries, localBotIds = new Set()) {
    if (!Array.isArray(cloudEntries)) return;
    const localSet = localBotIds instanceof Set ? localBotIds : new Set(localBotIds);
    for (const remote of cloudEntries) {
      if (!remote || !remote.id || !remote.profile) continue;
      if (remote.id.startsWith('rival_')) continue;
      const isMine = localSet.has(remote.id);
      const existing = this.entries.find((e) => e.id === remote.id);
      if (existing) {
        if (isMine) {
          // Keep our local bot DNA authoritative, but adopt higher global duel stats if another player's bot dueled ours!
          const remoteTotal = (remote.duelWins || 0) + (remote.duelLosses || 0);
          const localTotal = (existing.duelWins || 0) + (existing.duelLosses || 0);
          if (remoteTotal > localTotal) {
            existing.duelWins = remote.duelWins;
            existing.duelLosses = remote.duelLosses;
            existing.elo = remote.elo;
          }
          existing.source = 'you';
        } else {
          existing.name = remote.name || existing.name;
          existing.owner = remote.owner || existing.owner;
          existing.profile = { ...createBaselineProfile(), ...remote.profile };
          existing.elo = remote.elo || existing.elo;
          existing.duelWins = remote.duelWins ?? existing.duelWins;
          existing.duelLosses = remote.duelLosses ?? existing.duelLosses;
          existing.updatedAt = remote.updatedAt || Date.now();
          if (existing.source !== 'friend') existing.source = 'global';
        }
      } else {
        this.entries.push({
          id: remote.id,
          name: remote.name || 'ECHO-BOT',
          owner: remote.owner || 'Player',
          source: isMine ? 'you' : 'global',
          duelWins: remote.duelWins || 0,
          duelLosses: remote.duelLosses || 0,
          elo: remote.elo || 1000,
          profile: { ...createBaselineProfile(), ...remote.profile },
          updatedAt: remote.updatedAt || Date.now(),
        });
      }
    }
    this._save();
  }

  resetBotEntry(profile) {
    const existing = this.entries.find((e) => e.id === profile.id);
    if (existing) {
      existing.duelWins = 0;
      existing.duelLosses = 0;
      existing.elo = 1000;
    }
    this.upsertBot({
      id: profile.id,
      name: profile.botName || 'ECHO-BOT',
      owner: profile.trainerName || 'You',
      source: 'you',
      profile,
    });
  }
}

/**
 * Encode a bot into a compact shareable code ("ECHO1:...") so friends can import & 1v1 it offline!
 */
export function encodeBotCode(profile) {
  const payload = {
    n: (profile.botName || 'ECHO-BOT').slice(0, 16),
    o: (profile.trainerName || 'Player').slice(0, 16),
    g: profile.generation || 1,
    r: profile.roundsLearned || 0,
    s: Math.round((profile.syncLevel || 0) * 100) / 100,
    w: normalizeWeaponId(profile.preferredWeapon),
    rt: Math.round((profile.reactionTime || 0.5) * 1000) / 1000,
    te: Math.round((profile.trackingErrorDeg || 10) * 100) / 100,
    fs: Math.round(profile.flickSpeedDeg || 120),
    hs: Math.round((profile.headshotBias || 0.05) * 100) / 100,
    sh: Math.round((profile.strafeSwitchHz || 0.5) * 100) / 100,
    mb: Math.round((profile.mirrorBias || 0.5) * 100) / 100,
    cf: Math.round((profile.crouchFireRate || 0) * 100) / 100,
    sj: Math.round((profile.slideJumpRate || 0) * 100) / 100,
    wb: Math.round((profile.wallBounceRate || 0) * 100) / 100,
    pr: Math.round((profile.preferredRange || 14) * 10) / 10,
    cu: Math.round((profile.coverUsage || 0.2) * 100) / 100,
    ag: Math.round((profile.aggressionOnCrack || 0.3) * 100) / 100,
    re: Math.round((profile.retreatOnCracked || 0.2) * 100) / 100,
    ht: Math.round((profile.healTendency || 0.1) * 100) / 100,
  };
  const json = JSON.stringify(payload);
  return 'ECHO1:' + btoa(unescape(encodeURIComponent(json)));
}

export function decodeBotCode(code) {
  const trimmed = String(code || '').trim();
  if (!trimmed.startsWith('ECHO1:')) return null;
  try {
    const json = decodeURIComponent(escape(atob(trimmed.slice(6))));
    const d = JSON.parse(json);
    if (!d || typeof d.n !== 'string') return null;
    const base = createBaselineProfile(d.n, d.o || 'Friend');
    return {
      name: d.n.toUpperCase().slice(0, 16),
      owner: (d.o || 'Friend').slice(0, 16),
      profile: {
        ...base,
        botName: d.n.toUpperCase().slice(0, 16),
        trainerName: (d.o || 'Friend').slice(0, 16),
        generation: Number(d.g) || 1,
        roundsLearned: Number(d.r) || 0,
        syncLevel: clamp01(Number(d.s) || 0),
        preferredWeapon: normalizeWeaponId(d.w),
        reactionTime: Math.max(0.11, Math.min(0.68, Number(d.rt) || 0.4)),
        trackingErrorDeg: Math.max(1.0, Math.min(13.5, Number(d.te) || 6.0)),
        flickSpeedDeg: Math.max(85, Math.min(580, Number(d.fs) || 200)),
        headshotBias: clamp01(Number(d.hs) || 0.1),
        strafeSwitchHz: Math.max(0.35, Math.min(4.0, Number(d.sh) || 1.2)),
        mirrorBias: clamp01(Number(d.mb) || 0.5),
        crouchFireRate: clamp01(Number(d.cf) || 0),
        slideJumpRate: clamp01(Number(d.sj) || 0),
        wallBounceRate: clamp01(Number(d.wb) || 0),
        preferredRange: Math.max(5.5, Math.min(22, Number(d.pr) || 13)),
        coverUsage: clamp01(Number(d.cu) || 0.25),
        aggressionOnCrack: clamp01(Number(d.ag) || 0.45),
        retreatOnCracked: clamp01(Number(d.re) || 0.35),
        healTendency: clamp01(Number(d.ht) || 0.2),
      },
    };
  } catch {
    return null;
  }
}

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}
