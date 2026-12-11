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
    filter.Q.value = weaponId === 'shatter11' ? 0.55 : (weaponId === 'stalker5' ? 1.25 : 0.9);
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

  playSlide() {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(650, now);
    bp.frequency.exponentialRampToValueAtTime(240, now + 0.25);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    noise.connect(bp).connect(g).connect(this.ctx.destination);
    noise.start(now);
    noise.stop(now + 0.27);
  }

  playWallBounce() {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.13);
    g.gain.setValueAtTime(0.28, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(g).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  playReload() {
    this.playReloadEvent('magRelease', 'pulse30');
  }

  /**
   * Synchronized mechanical reload sound events (magRelease, magEject, magRetrieve, magInsert, magSeat, mechAction).
   */
  playReloadEvent(eventName, weaponId = 'pulse30') {
    if (this.muted || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const heavy = weaponId === 'anvil47' || weaponId === 'shatter11' || weaponId === 'hawk45';
    const pitchScale = heavy ? 0.78 : (weaponId === 'viper9' || weaponId === 'stalker5' ? 1.15 : 1.0);

    const playTone = (type, f0, f1, dur, gain, delay = 0) => {
      const t = now + delay;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(f0 * pitchScale, t);
      osc.frequency.exponentialRampToValueAtTime(Math.max(30, f1 * pitchScale), t + dur);
      g.gain.setValueAtTime(gain, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      osc.connect(g).connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + dur + 0.01);
    };

    const playNoise = (filterType, f0, f1, q, dur, gain, delay = 0) => {
      const t = now + delay;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filt = this.ctx.createBiquadFilter();
      filt.type = filterType;
      filt.frequency.setValueAtTime(f0, t);
      if (f1 !== f0) filt.frequency.exponentialRampToValueAtTime(Math.max(80, f1), t + dur);
      filt.Q.value = q;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(gain, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      src.connect(filt).connect(g).connect(this.ctx.destination);
      src.start(t);
      src.stop(t + dur + 0.01);
    };

    switch (eventName) {
      case 'magRelease':
        playTone('triangle', 1420, 620, 0.032, 0.11);
        playNoise('bandpass', 2600, 1800, 2.5, 0.025, 0.08);
        break;
      case 'magEject':
        playNoise('bandpass', 850, 320, 1.4, 0.085, 0.11);
        playTone('sine', 340, 140, 0.055, 0.08, 0.015);
        break;
      case 'magRetrieve':
        playNoise('bandpass', 1100, 720, 1.1, 0.09, 0.065);
        playTone('triangle', 520, 380, 0.03, 0.04, 0.04);
        break;
      case 'magInsert':
        playNoise('bandpass', 480, 1180, 1.6, 0.095, 0.11);
        playTone('triangle', 320, 540, 0.075, 0.06);
        break;
      case 'magSeat':
        playTone('sine', 190, 68, 0.075, 0.19);
        playTone('triangle', 1650, 780, 0.04, 0.14, 0.008);
        playNoise('bandpass', 2200, 1200, 1.8, 0.045, 0.14);
        break;
      case 'mechAction':
        // Two-stage charging handle pull back + sharp bolt slam forward
        playNoise('bandpass', 1600, 2400, 2.2, 0.06, 0.11, 0);
        playTone('triangle', 760, 1080, 0.05, 0.08, 0.005);
        playNoise('bandpass', 2800, 1300, 2.0, 0.055, 0.16, 0.085);
        playTone('sine', 240, 82, 0.065, 0.16, 0.085);
        playTone('square', 1380, 620, 0.032, 0.07, 0.088);
        break;
      default:
        break;
    }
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
