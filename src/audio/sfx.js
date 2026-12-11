/**
 * Procedural Web Audio FPS sound synthesizer — zero external audio files required.
 */
export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.noiseBuffer = null;
    this.muted = false;
  }

  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.noiseBuffer = this._createNoiseBuffer(1.0);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  _createNoiseBuffer(seconds) {
    const sampleRate = this.ctx.sampleRate;
    const len = Math.floor(sampleRate * seconds);
    const buf = this.ctx.createBuffer(1, len, sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  playShot(weaponId, isBot = false) {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const gainScale = isBot ? 0.16 : 0.28;

    const profiles = {
      viper9: { type: 'triangle', startFreq: 225, endFreq: 52, filterFreq: 2500, dur: 0.068, boost: 1.0 },
      pulse30: { type: 'sawtooth', startFreq: 160, endFreq: 46, filterFreq: 1700, dur: 0.075, boost: 1.0 },
      anvil47: { type: 'sawtooth', startFreq: 118, endFreq: 34, filterFreq: 1250, dur: 0.095, boost: 1.15 },
      stalker5: { type: 'square', startFreq: 195, endFreq: 58, filterFreq: 2150, dur: 0.055, boost: 0.95 },
      hawk45: { type: 'sawtooth', startFreq: 98, endFreq: 28, filterFreq: 1450, dur: 0.14, boost: 1.38 },
      shatter11: { type: 'sawtooth', startFreq: 86, endFreq: 24, filterFreq: 920, dur: 0.20, boost: 1.55 },
      talon70: { type: 'sawtooth', startFreq: 112, endFreq: 22, filterFreq: 1950, dur: 0.24, boost: 1.62 },
      trident3: { type: 'sawtooth', startFreq: 142, endFreq: 38, filterFreq: 1620, dur: 0.082, boost: 1.18 },
      razorc: { type: 'sawtooth', startFreq: 210, endFreq: 48, filterFreq: 2350, dur: 0.064, boost: 1.08 },
      twin22: { type: 'triangle', startFreq: 175, endFreq: 44, filterFreq: 1550, dur: 0.080, boost: 1.05 },
    };
    const p = profiles[weaponId] || profiles.viper9;

    // Punchy low-mid body
    const osc = this.ctx.createOscillator();
    const oscGain = this.ctx.createGain();
    osc.type = p.type;
    osc.frequency.setValueAtTime(p.startFreq + Math.random() * 14, now);
    osc.frequency.exponentialRampToValueAtTime(p.endFreq, now + p.dur);
    oscGain.gain.setValueAtTime(gainScale * p.boost, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + p.dur + 0.015);
    osc.connect(oscGain).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + p.dur + 0.02);

    // Crisp transient crack via filtered noise
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(p.filterFreq, now);
    filter.Q.value = weaponId === 'shatter11' ? 0.55 : (weaponId === 'talon70' ? 0.65 : (weaponId === 'stalker5' ? 1.25 : 0.9));
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(gainScale * p.boost * 0.9, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + p.dur * 0.9);
    noise.connect(filter).connect(nGain).connect(this.ctx.destination);
    noise.start(now);
    noise.stop(now + p.dur * 0.95);

    // Iconic mechanical lever-rack click after Shatter-11 shotgun blast
    if (weaponId === 'shatter11' && !isBot) {
      const rack = this.ctx.createOscillator();
      const rg = this.ctx.createGain();
      rack.type = 'triangle';
      rack.frequency.setValueAtTime(520, now + 0.28);
      rack.frequency.setValueAtTime(760, now + 0.35);
      rg.gain.setValueAtTime(0.001, now + 0.27);
      rg.gain.linearRampToValueAtTime(0.09, now + 0.29);
      rg.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
      rack.connect(rg).connect(this.ctx.destination);
      rack.start(now + 0.27);
      rack.stop(now + 0.43);
    }

    // Crisp supersonic DMR crack + subtle bolt echo for Talon-70 sniper shots
    if (weaponId === 'talon70') {
      const crack = this.ctx.createBufferSource();
      crack.buffer = this.noiseBuffer;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(2400, now);
      const cg = this.ctx.createGain();
      cg.gain.setValueAtTime(gainScale * 0.95, now);
      cg.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      crack.connect(hp).connect(cg).connect(this.ctx.destination);
      crack.start(now);
      crack.stop(now + 0.15);
    }
  }

  playHit({ isHeadshot, hitShield, brokeShield }) {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;

    // Crisp hit tick
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = isHeadshot ? 'sine' : 'triangle';
    const freq = isHeadshot ? 1480 : hitShield ? 920 : 520;
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.72, now + (isHeadshot ? 0.09 : 0.045));
    g.gain.setValueAtTime(isHeadshot ? 0.24 : 0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (isHeadshot ? 0.1 : 0.055));
    osc.connect(g).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.11);

    // Iconic Apex Shield Crack shatter!
    if (brokeShield) {
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(2200, now);
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.32, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      noise.connect(hp).connect(ng).connect(this.ctx.destination);
      noise.start(now);
      noise.stop(now + 0.29);

      const chime = this.ctx.createOscillator();
      const cg = this.ctx.createGain();
      chime.type = 'sawtooth';
      chime.frequency.setValueAtTime(1180, now);
      chime.frequency.exponentialRampToValueAtTime(260, now + 0.24);
      cg.gain.setValueAtTime(0.18, now);
      cg.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
      chime.connect(cg).connect(this.ctx.destination);
      chime.start(now);
      chime.stop(now + 0.26);
    }
  }

  _spatialParams(spatial) {
    if (!spatial || !spatial.sourcePos || !spatial.listenerPos) {
      return { gain: 1.0, pan: 0.0, audible: true };
    }
    const dx = spatial.sourcePos.x - spatial.listenerPos.x;
    const dy = (spatial.sourcePos.y || 0) - (spatial.listenerPos.y || 0);
    const dz = spatial.sourcePos.z - spatial.listenerPos.z;
    const dist = Math.hypot(dx, dy, dz);
    const maxDist = spatial.maxDist || 32;
    if (dist > maxDist) return { gain: 0, pan: 0, audible: false };
    // Smooth distance attenuation (clear & punchy under 12m, audible out to ~32m)
    const gain = Math.max(0.06, 1 / (1 + Math.pow(dist / 9.5, 1.42)));
    const yaw = spatial.listenerYaw || 0;
    const rightX = Math.cos(yaw);
    const rightZ = -Math.sin(yaw);
    const horiz = Math.hypot(dx, dz) || 1;
    const pan = Math.max(-0.92, Math.min(0.92, (dx * rightX + dz * rightZ) / horiz));
    return { gain, pan, audible: true };
  }

  _connectOut(node, pan = 0) {
    if (Math.abs(pan) > 0.02 && typeof this.ctx.createStereoPanner === 'function') {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = pan;
      node.connect(panner).connect(this.ctx.destination);
    } else {
      node.connect(this.ctx.destination);
    }
  }

  /**
   * Tactile ground footstep cue (self or spatialized enemy/teammate).
   * Enemy footsteps are mixed slightly punchier so you can read flankers & strafers by ear!
   */
  playFootstep({ isSelf = true, crouching = false, sprinting = false, alt = false, surface = 'arena', spatial = null } = {}) {
    if (this.muted || !this.ctx) return;
    const sp = isSelf ? { gain: 1.0, pan: 0.0, audible: true } : this._spatialParams(spatial);
    if (!sp.audible) return;

    const now = this.ctx.currentTime;
    const isSand = surface === 'sand';
    const baseGain = isSelf
      ? (crouching ? 0.045 : sprinting ? 0.125 : 0.092)
      : (crouching ? 0.075 : sprinting ? 0.24 : 0.185) * sp.gain;
    if (baseGain < 0.008) return;

    const pitchVar = (alt ? 1.06 : 0.94) * (0.97 + Math.random() * 0.06);

    // 1. Low heel-boot impact thump
    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'triangle';
    const startHz = (isSand ? 96 : (isSelf ? 118 : 138)) * pitchVar * (sprinting ? 1.08 : 1.0);
    osc.frequency.setValueAtTime(startHz, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.065);
    og.gain.setValueAtTime(baseGain * (isSand ? 0.65 : 1.05), now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.072);
    osc.connect(og);
    this._connectOut(og, sp.pan);
    osc.start(now);
    osc.stop(now + 0.08);

    // 2. Crisp boot-sole / surface grit tap (metal-concrete arena vs soft tropical sand)
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime((isSand ? 2250 : (isSelf ? 1350 : 1650)) * pitchVar, now);
    bp.Q.value = isSand ? 0.85 : 1.4;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(baseGain * (isSand ? 0.85 : 0.72), now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + (isSand ? 0.075 : 0.052));
    noise.connect(bp).connect(ng);
    this._connectOut(ng, sp.pan);
    noise.start(now);
    noise.stop(now + 0.085);
  }

  /**
   * Jump push-off audio cue (boot lift + subtle upward air whoosh).
   */
  playJump({ isSelf = true, spatial = null } = {}) {
    if (this.muted || !this.ctx) return;
    const sp = isSelf ? { gain: 1.0, pan: 0.0, audible: true } : this._spatialParams(spatial);
    if (!sp.audible) return;

    const now = this.ctx.currentTime;
    const vol = (isSelf ? 0.13 : 0.19 * sp.gain);
    if (vol < 0.01) return;

    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(135, now);
    osc.frequency.exponentialRampToValueAtTime(275, now + 0.085);
    og.gain.setValueAtTime(vol, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
    osc.connect(og);
    this._connectOut(og, sp.pan);
    osc.start(now);
    osc.stop(now + 0.105);

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(950, now);
    bp.frequency.exponentialRampToValueAtTime(1750, now + 0.09);
    bp.Q.value = 1.1;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(vol * 0.65, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
    noise.connect(bp).connect(ng);
    this._connectOut(ng, sp.pan);
    noise.start(now);
    noise.stop(now + 0.105);
  }

  /**
   * Weighty landing thud scaled by vertical impact speed.
   */
  playLand({ isSelf = true, impactSpeed = 7.0, surface = 'arena', spatial = null } = {}) {
    if (this.muted || !this.ctx) return;
    const sp = isSelf ? { gain: 1.0, pan: 0.0, audible: true } : this._spatialParams(spatial);
    if (!sp.audible) return;

    const now = this.ctx.currentTime;
    const intensity = Math.max(0.45, Math.min(1.45, impactSpeed / 8.0));
    const vol = (isSelf ? 0.18 : 0.26 * sp.gain) * intensity;
    if (vol < 0.01) return;

    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(120 * Math.min(1.15, intensity), now);
    osc.frequency.exponentialRampToValueAtTime(36, now + 0.12);
    og.gain.setValueAtTime(vol, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(og);
    this._connectOut(og, sp.pan);
    osc.start(now);
    osc.stop(now + 0.14);

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(surface === 'sand' ? 1850 : 920, now);
    bp.Q.value = 0.9;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(vol * 0.72, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    noise.connect(bp).connect(ng);
    this._connectOut(ng, sp.pan);
    noise.start(now);
    noise.stop(now + 0.12);
  }

  playSlide({ isSelf = true, surface = 'arena', spatial = null } = {}) {
    if (this.muted || !this.ctx) return;
    const sp = isSelf ? { gain: 1.0, pan: 0.0, audible: true } : this._spatialParams(spatial);
    if (!sp.audible) return;

    const now = this.ctx.currentTime;
    const vol = isSelf ? 0.19 : 0.24 * sp.gain;
    if (vol < 0.01) return;

    // Initial knee-pad skid transient
    const skid = this.ctx.createBufferSource();
    skid.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(surface === 'sand' ? 2300 : 1750, now);
    hp.frequency.exponentialRampToValueAtTime(640, now + 0.12);
    hp.Q.value = 1.2;
    const sg = this.ctx.createGain();
    sg.gain.setValueAtTime(vol * 0.85, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    skid.connect(hp).connect(sg);
    this._connectOut(sg, sp.pan);
    skid.start(now);
    skid.stop(now + 0.14);

    // Sustained gritty slide swoosh
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(surface === 'sand' ? 1150 : 780, now);
    bp.frequency.exponentialRampToValueAtTime(240, now + 0.34);
    bp.Q.value = 0.85;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    noise.connect(bp).connect(g);
    this._connectOut(g, sp.pan);
    noise.start(now);
    noise.stop(now + 0.38);
  }

  playSlideJump({ isSelf = true, spatial = null } = {}) {
    if (this.muted || !this.ctx) return;
    const sp = isSelf ? { gain: 1.0, pan: 0.0, audible: true } : this._spatialParams(spatial);
    if (!sp.audible) return;

    const now = this.ctx.currentTime;
    const vol = isSelf ? 0.18 : 0.24 * sp.gain;
    if (vol < 0.01) return;

    // Upward pneumatic burst whoosh for crisp Apex slide-jump launch
    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(185, now);
    osc.frequency.exponentialRampToValueAtTime(490, now + 0.13);
    og.gain.setValueAtTime(vol * 0.82, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc.connect(og);
    this._connectOut(og, sp.pan);
    osc.start(now);
    osc.stop(now + 0.16);

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(900, now);
    bp.frequency.exponentialRampToValueAtTime(2400, now + 0.16);
    bp.Q.value = 0.9;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(vol * 0.95, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    noise.connect(bp).connect(ng);
    this._connectOut(ng, sp.pan);
    noise.start(now);
    noise.stop(now + 0.19);
  }

  playWallBounce({ isSelf = true, spatial = null } = {}) {
    if (this.muted || !this.ctx) return;
    const sp = isSelf ? { gain: 1.0, pan: 0.0, audible: true } : this._spatialParams(spatial);
    if (!sp.audible) return;

    const now = this.ctx.currentTime;
    const vol = isSelf ? 0.28 : 0.26 * sp.gain;
    if (vol < 0.01) return;

    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(175, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.13);
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(g);
    this._connectOut(g, sp.pan);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  playReload() {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.setValueAtTime(640, now + 0.06);
    g.gain.setValueAtTime(0.08, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(g).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  playHealComplete() {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(980, now + 0.18);
    g.gain.setValueAtTime(0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(g).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.23);
  }

  playRoundEnd(playerWon) {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = playerWon ? [440, 554, 659] : [370, 311, 247];
    notes.forEach((f, idx) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      const t = now + idx * 0.09;
      osc.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.16, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      osc.connect(g).connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 0.24);
    });
  }
}
