import { HEALTH } from '../sim/constants.js';
import { hasLineOfSight } from '../sim/arena.js';
import { createCombatIndicatorConfig } from './combatIndicatorConfig.js';

const MAX_BARS = 4;
const MAX_NUMBERS = 24;
const REF_HEIGHT = 1080;
const NUMBER_ROW_GAP = 1.0; // font-size multiples between stacked shield/health numbers

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a, b, t) => a + (b - a) * t;

/**
 * Apex-style reactive enemy shield/health indicator and floating damage numbers.
 * One pooled DOM bar per recently damaged enemy, anchored to the enemy head and projected with the world camera.
 * Fill values are read live from the fighter's own hp/shield, nothing is tracked separately.
 */
export class CombatIndicators {
  constructor(renderer, cfg = createCombatIndicatorConfig()) {
    this.renderer = renderer;
    this.cfg = cfg;
    this.time = 0;
    this.states = new Map();
    this._camOrigin = { x: 0, y: 0, z: 0 };
    this._sample = { x: 0, y: 0, z: 0 };
    this._anchor = { x: 0, y: 0, z: 0 };

    this.layer = document.createElement('div');
    this.layer.id = 'combat-indicator-layer';
    document.body.appendChild(this.layer);

    this.bars = [];
    for (let i = 0; i < MAX_BARS; i++) this.bars.push(this._createBar());
    this.numbers = [];
    for (let i = 0; i < MAX_NUMBERS; i++) this.numbers.push(this._createNumber());
  }

  _createBar() {
    const root = document.createElement('div');
    root.className = 'ci-bar';
    root.style.display = 'none';
    const lag = document.createElement('div');
    lag.className = 'ci-layer ci-lag';
    const fill = document.createElement('div');
    fill.className = 'ci-layer ci-fill';
    const flash = document.createElement('div');
    flash.className = 'ci-layer ci-flash';
    root.append(lag, fill, flash);
    this.layer.appendChild(root);
    return { root, lag, fill, flash, inUse: false, cache: Object.create(null) };
  }

  _createNumber() {
    const el = document.createElement('div');
    el.className = 'ci-dmg';
    el.style.display = 'none';
    this.layer.appendChild(el);
    return { el, active: false, st: null, kind: 'shield', amount: 0, spawn: 0, lastAdd: 0, cache: Object.create(null) };
  }

  _setStyle(holder, key, el, prop, value) {
    if (holder.cache[key] === value) return;
    holder.cache[key] = value;
    el.style[prop] = value;
  }

  shieldColor() {
    const c = this.cfg;
    let tier = c.shieldTier;
    if (tier === 'auto') {
      const max = HEALTH.MAX_SHIELD;
      tier = max <= 50 ? 'white' : max <= 75 ? 'blue' : max <= 100 ? 'purple' : 'red';
    }
    switch (tier) {
      case 'white': return c.shieldColorWhite;
      case 'blue': return c.shieldColorBlue;
      case 'red': return c.shieldColorRed;
      default: return c.shieldColorPurple;
    }
  }

  _readFill(f) {
    if (f.shield > 0) return { mode: 'shield', frac: clamp(f.shield / HEALTH.MAX_SHIELD, 0, 1) };
    return { mode: 'health', frac: clamp(f.hp / HEALTH.MAX_HP, 0, 1) };
  }

  /** Called from the sim's onShot event with the confirmed per-target damage. */
  registerHit(info) {
    const reports = info.hitReports;
    if (!reports) return;
    for (const rep of reports) {
      const f = rep.target;
      if (!f || (rep.shieldDamage <= 0 && rep.healthDamage <= 0)) continue;
      let st = this.states.get(f);
      if (!st) {
        // Reconstruct the pre-hit value so the delayed segment starts from the right place.
        const prevShield = f.shield + rep.shieldDamage;
        const prevHp = f.hp + rep.healthDamage;
        const mode = prevShield > 0 ? 'shield' : 'health';
        const frac = mode === 'shield'
          ? clamp(prevShield / HEALTH.MAX_SHIELD, 0, 1)
          : clamp(prevHp / HEALTH.MAX_HP, 0, 1);
        st = {
          fighter: f,
          mode,
          fill: frac,
          lag: frac,
          lagFrom: frac,
          lagElapsed: 0,
          flash: 0,
          lastHit: this.time,
          visK: 1,
          lastSeen: this.time,
          bar: null,
          dead: false,
          sx: 0,
          sy: 0,
          barW: 0,
          barH: 0,
          shieldNum: null,
          healthNum: null,
        };
        this.states.set(f, st);
      }
      st.lastHit = this.time;
      if (rep.shieldDamage > 0) this._addNumber(st, 'shield', rep.shieldDamage);
      if (rep.healthDamage > 0) this._addNumber(st, 'health', rep.healthDamage);
    }
  }

  _addNumber(st, kind, amount) {
    const ptrKey = kind === 'shield' ? 'shieldNum' : 'healthNum';
    const cur = st[ptrKey];
    if (cur && cur.active && cur.st === st && this.time - cur.lastAdd <= this.cfg.damageNumberAccumulationWindow) {
      cur.amount += amount;
      cur.lastAdd = this.time;
      return;
    }
    let n = this.numbers.find((x) => !x.active);
    if (!n) {
      n = this.numbers.reduce((a, b) => (b.lastAdd < a.lastAdd ? b : a), this.numbers[0]);
      this._releaseNumber(n);
    }
    n.active = true;
    n.st = st;
    n.kind = kind;
    n.amount = amount;
    n.spawn = this.time;
    n.lastAdd = this.time;
    n.el.style.display = 'block';
    st[ptrKey] = n;
  }

  _releaseNumber(n) {
    n.active = false;
    n.el.style.display = 'none';
    if (n.st) {
      if (n.st.shieldNum === n) n.st.shieldNum = null;
      if (n.st.healthNum === n) n.st.healthNum = null;
    }
    n.st = null;
  }

  _releaseBar(st) {
    if (st.bar) {
      st.bar.root.style.display = 'none';
      st.bar.inUse = false;
      st.bar = null;
    }
  }

  _removeState(f, st) {
    this._releaseBar(st);
    this.states.delete(f);
  }

  clear() {
    for (const [f, st] of this.states) this._removeState(f, st);
    for (const n of this.numbers) if (n.active) this._releaseNumber(n);
  }

  update(dt, { active, enemies, arena, alpha }) {
    const cfg = this.cfg;
    this.time += dt;

    if (!active || !cfg.enabled) {
      if (this.states.size || this.numbers.some((n) => n.active)) this.clear();
      return;
    }

    if (cfg.debugAlwaysShow) {
      for (const f of enemies) {
        if (f && f.alive && !this.states.has(f)) this._seedDebugState(f);
      }
    }

    const cam = this.renderer.camera;
    const co = this._camOrigin;
    co.x = cam.position.x; co.y = cam.position.y; co.z = cam.position.z;
    const W = window.innerWidth;
    const H = window.innerHeight;
    const res = clamp(H / REF_HEIGHT, 0.5, 2);

    for (const [f, st] of this.states) {
      const gone = !enemies.includes(f) || !f.alive;
      if (!gone) {
        if (cfg.debugAlwaysShow) st.lastHit = this.time;
        if (this.time - st.lastHit >= cfg.visibleDuration + cfg.fadeDuration) {
          this._removeState(f, st);
          continue;
        }
        this._updateFill(st, dt);
      }
      const since = this.time - st.lastHit;

      const fadeOut = since <= cfg.visibleDuration
        ? 1
        : 1 - clamp((since - cfg.visibleDuration) / Math.max(1e-3, cfg.fadeDuration), 0, 1);

      // Head anchor: interpolated like the rig so the bar never trails the model.
      const a = this._anchor;
      a.x = f.prevPos.x + (f.pos.x - f.prevPos.x) * alpha;
      const baseY = f.prevPos.y + (f.pos.y - f.prevPos.y) * alpha;
      a.z = f.prevPos.z + (f.pos.z - f.prevPos.z) * alpha;
      a.y = baseY + f.currentHeight + cfg.headOffset;

      const p = this.renderer.projectToScreen(a);

      if (gone) {
        // Hide the bar at once, but leave its damage numbers anchored where the enemy fell.
        if (p && st.barW === 0) this._layout(st, p, a, co, res);
        st.dead = true;
        this._removeState(f, st);
        continue;
      }

      let visible = Boolean(p) && p.x >= 0 && p.x <= W && p.y >= 0 && p.y <= H;

      if (visible && cfg.occlusionCheck) {
        const s = this._sample;
        s.x = a.x; s.z = a.z;
        s.y = baseY + f.currentHeight - 0.12;
        let seen = hasLineOfSight(arena, co, s);
        if (!seen) {
          s.y = baseY + f.currentHeight * 0.55;
          seen = hasLineOfSight(arena, co, s);
        }
        if (seen) st.lastSeen = this.time;
        else if (this.time - st.lastSeen > cfg.occlusionGraceTime) visible = false;
      } else if (visible) {
        st.lastSeen = this.time;
      }

      const visTarget = visible ? 1 : 0;
      const step = dt > 0 ? dt / 0.09 : 0;
      st.visK = clamp(st.visK + clamp(visTarget - st.visK, -step, step), 0, 1);
      if (dt === 0 && visTarget === 1 && st.visK < 1) st.visK = 1;

      if (!p || st.visK <= 0.01) {
        this._releaseBar(st);
        continue;
      }

      this._layout(st, p, a, co, res);

      if (!st.bar) {
        st.bar = this.bars.find((b) => !b.inUse) || null;
        if (!st.bar) continue;
        st.bar.inUse = true;
        st.bar.root.style.display = 'block';
      }
      this._drawBar(st, fadeOut * st.visK, res);
    }

    this._updateNumbers(dt, res);
  }

  _layout(st, p, a, co, res) {
    const cfg = this.cfg;
    const dist = Math.hypot(a.x - co.x, a.y - co.y, a.z - co.z) || 1;
    const k = lerp(1, cfg.distanceReference / dist, clamp(cfg.distanceScaling, 0, 1));
    const baseW = clamp(cfg.barWidth * k, cfg.minWidth, cfg.maxWidth) * res;
    const ratio = baseW / (cfg.barWidth * res);
    const barH = Math.max(3, Math.round(cfg.barHeight * res * clamp(ratio, 0.75, 1)));
    st.barW = Math.round(baseW);
    st.barH = barH;
    st.sx = Math.round(p.x);
    st.sy = Math.round(p.y - cfg.screenGap * res - barH);
  }

  _seedDebugState(f) {
    const { mode, frac } = this._readFill(f);
    this.states.set(f, {
      fighter: f, mode, fill: frac, lag: frac, lagFrom: frac, lagElapsed: 0, flash: 0,
      lastHit: this.time, visK: 0, lastSeen: this.time, bar: null, dead: false,
      sx: 0, sy: 0, barW: 0, barH: 0, shieldNum: null, healthNum: null,
    });
  }

  _updateFill(st, dt) {
    const cfg = this.cfg;
    const { mode, frac } = this._readFill(st.fighter);
    if (mode !== st.mode) {
      if (st.mode === 'shield' && mode === 'health') st.flash = cfg.shieldBreakFlashDuration;
      st.mode = mode;
      st.fill = frac;
      st.lag = frac;
      st.lagFrom = frac;
    } else if (frac < st.fill - 1e-4) {
      // Mid-animation hits continue from the current segment so automatic fire never trails far behind.
      const animating = st.lag > st.fill + 1e-4;
      st.lagFrom = Math.max(st.lag, st.fill);
      st.lagElapsed = animating ? cfg.damageHoldDuration : 0;
      st.fill = frac;
    } else if (frac > st.fill + 1e-4) {
      st.fill = frac;
      st.lag = frac;
      st.lagFrom = frac;
    }

    if (st.lag > st.fill + 1e-4) {
      st.lagElapsed += dt;
      const t = (st.lagElapsed - cfg.damageHoldDuration) / Math.max(1e-3, cfg.damageAnimDuration);
      if (t >= 1) st.lag = st.fill;
      else if (t > 0) st.lag = lerp(st.lagFrom, st.fill, t);
      else st.lag = st.lagFrom;
    } else {
      st.lag = st.fill;
    }
    if (st.flash > 0) st.flash = Math.max(0, st.flash - dt);
  }

  _drawBar(st, opacity, res) {
    const cfg = this.cfg;
    const b = st.bar;
    const root = b.root;
    const bw = Math.max(1, Math.round(cfg.borderThickness * res));
    this._setStyle(b, 'w', root, 'width', `${st.barW}px`);
    this._setStyle(b, 'h', root, 'height', `${st.barH}px`);
    this._setStyle(b, 'bw', root, 'borderWidth', `${bw}px`);
    this._setStyle(b, 'bc', root, 'borderColor', hexToRgba(cfg.borderColor, cfg.borderOpacity));
    this._setStyle(b, 'bg', root, 'backgroundColor', hexToRgba(cfg.backgroundColor, cfg.backgroundOpacity));
    root.style.transform = `translate3d(${st.sx - Math.round(st.barW / 2)}px, ${st.sy}px, 0)`;
    root.style.opacity = opacity.toFixed(3);

    const isShield = st.mode === 'shield';
    this._setStyle(b, 'fc', b.fill, 'backgroundColor', isShield ? this.shieldColor() : cfg.healthColor);
    this._setStyle(b, 'lc', b.lag, 'backgroundColor', isShield ? cfg.shieldLagColor : cfg.healthDepletedColor);
    this._setStyle(b, 'lo', b.lag, 'opacity', isShield ? '0.78' : '1');
    b.fill.style.transform = `scaleX(${st.fill.toFixed(4)})`;
    b.lag.style.transform = `scaleX(${st.lag.toFixed(4)})`;
    const flashK = st.flash > 0 ? st.flash / Math.max(1e-3, cfg.shieldBreakFlashDuration) : 0;
    b.flash.style.opacity = flashK.toFixed(3);
  }

  _updateNumbers(dt, res) {
    const cfg = this.cfg;
    const fontPx = cfg.damageNumberFontSize * res;
    for (const n of this.numbers) {
      if (!n.active) continue;
      const idle = this.time - n.lastAdd;
      if (idle > cfg.damageNumberLifetime) {
        this._releaseNumber(n);
        continue;
      }
      const st = n.st;
      if (!st || st.barW === 0) {
        n.el.style.opacity = '0';
        continue;
      }
      const life = idle / cfg.damageNumberLifetime;
      const opacity = life < 0.55 ? 1 : 1 - (life - 0.55) / 0.45;
      const maxRise = cfg.damageNumberLifetime * 1.3;
      let rise = cfg.damageNumberFloatSpeed * res * Math.min(this.time - n.spawn, maxRise);
      const below = n.kind === 'health' && st.shieldNum && st.shieldNum.active ? st.shieldNum : null;
      const row = below ? 1 : 0;
      if (below) {
        // Stacked rows share the lower number's float so they never overlap.
        rise = Math.max(rise, cfg.damageNumberFloatSpeed * res * Math.min(this.time - below.spawn, maxRise));
      }
      const x = st.sx + st.barW / 2 + cfg.damageNumberOffsetX * res;
      const y = st.sy + cfg.damageNumberOffsetY * res - rise - row * fontPx * NUMBER_ROW_GAP;
      const pop = 1 + 0.25 * Math.max(0, 1 - idle / 0.12);

      this._setStyle(n, 'fs', n.el, 'fontSize', `${fontPx.toFixed(1)}px`);
      this._setStyle(n, 'col', n.el, 'color', n.kind === 'shield' ? this.shieldColor() : cfg.damageNumberHealthColor);
      const text = String(Math.round(n.amount));
      if (n.cache.text !== text) {
        n.cache.text = text;
        n.el.textContent = text;
      }
      n.el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translateY(-50%) scale(${pop.toFixed(3)})`;
      n.el.style.opacity = opacity.toFixed(3);
    }
  }
}

function hexToRgba(hex, alpha) {
  const h = hex.replace('#', '');
  const v = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const r = parseInt(v.slice(0, 2), 16);
  const g = parseInt(v.slice(2, 4), 16);
  const b = parseInt(v.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}
