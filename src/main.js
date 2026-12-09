import { FIXED_DT, WEAPONS } from './sim/constants.js';
import { createArena } from './sim/arena.js';
import { createEmptyInput, createFighter, resetFighter, stepFighter, wrapAngle } from './sim/fighter.js';
import { RoundTelemetry } from './ai/telemetry.js';
import { loadProfile, resetProfileStorage, updateProfileFromRound } from './ai/profile.js';
import { AdaptiveBotBrain } from './ai/bot.js';
import { ArenaRenderer } from './render/renderer.js';
import { SoundEngine } from './audio/sfx.js';
import { HUDController } from './ui/hud.js';
import { P2PClient } from './net/p2p.js';
import { GamepadManager } from './input/gamepad.js';

/**
 * ECHO 1v1 — Main Application, Fixed-Timestep Simulation Loop,
 * Adaptive Bot Training, and Live P2P 1v1 Multiplayer.
 */
class Echo1v1Game {
  constructor() {
    this.arena = createArena();
    this.profile = loadProfile();
    this.roundNumber = this.profile.roundsLearned + 1;

    this.player = createFighter('player', this.arena.spawns.player);
    this.bot = createFighter('bot', this.arena.spawns.bot);
    this.botBrain = new AdaptiveBotBrain(this.profile);
    this.telemetry = new RoundTelemetry();

    this.canvas = document.getElementById('game-canvas');
    let savedQuality = 'balanced';
    try { savedQuality = localStorage.getItem('echo_1v1_quality') || 'balanced'; } catch {}
    this.renderer = new ArenaRenderer(this.canvas, this.arena, savedQuality);
    this.sfx = new SoundEngine();
    this.hud = new HUDController();
    if (this.hud.el.qualitySelect) {
      this.hud.el.qualitySelect.value = this.renderer.quality;
    }

    // Mode: 'bot' | 'pvp'
    this.mode = 'bot';
    let savedName = '';
    try { savedName = sanitizeName(localStorage.getItem('echo_1v1_player_name') || ''); } catch {}
    this.pvp = {
      inRoom: false,
      connected: false,
      role: null,
      roomCode: '',
      myName: savedName,
      friendName: 'Friend',
      round: 1,
      myWins: 0,
      friendWins: 0,
      myReady: false,
      friendReady: false,
      pingMs: null,
      stateSendAccum: 0,
      remoteTarget: null,
      roundEnded: false,
    };
    if (this.hud.el.inputPlayerName) {
      this.hud.el.inputPlayerName.value = savedName;
    }
    this.p2p = this._createP2PClient();

    // Game phase: 'menu' | 'waiting_pvp' | 'countdown' | 'playing' | 'round_over'
    this.phase = 'menu';
    this.hasActiveRound = false;
    this.countdownTimer = 0;

    // Input state
    this.keys = new Set();
    this.mouseButtons = new Set();
    this.pendingJumpPress = false;
    this.pendingCrouchPress = false;
    this.crouchToggled = false;
    this.crouchMode = 'hold';
    try {
      const savedCrouch = localStorage.getItem('echo_1v1_crouch_mode');
      if (savedCrouch === 'toggle' || savedCrouch === 'hold') this.crouchMode = savedCrouch;
    } catch {}
    if (this.hud.el.crouchModeSelect) {
      this.hud.el.crouchModeSelect.value = this.crouchMode;
    }
    this.pendingWeaponSlot = 0;
    this.pendingReload = false;
    this.pendingHeal = false;
    this.lookYaw = this.arena.spawns.player.yaw;
    this.lookPitch = 0;
    this.sensitivity = 1.0;

    // Smooth Apex recoil spring state & player-only aim rotation tracker (for Recoil Smoothing)
    this.pendingRecoilYaw = 0;
    this.pendingRecoilPitch = 0;
    this.recoilRecoverPitch = 0;
    this.framePlayerYawDelta = 0;
    this.smoothAimYawRateDeg = 0;

    // Gamepad / Controller support (GameSir, Xbox, PlayStation)
    this.gamepad = new GamepadManager();
    this.gpState = null;
    this.usingController = false;
    try {
      const savedGpSens = parseFloat(localStorage.getItem('echo_1v1_gp_sens'));
      if (!Number.isNaN(savedGpSens)) this.gamepad.sensitivity = savedGpSens;
      const savedDz = parseFloat(localStorage.getItem('echo_1v1_gp_dz'));
      if (!Number.isNaN(savedDz)) this.gamepad.rightDeadzone = Math.max(0, Math.min(0.25, savedDz));
      const savedLinear = localStorage.getItem('echo_1v1_gp_linear');
      if (savedLinear !== null) this.gamepad.responseCurve = savedLinear === '1' ? 1.0 : 1.85;
      const savedAA = localStorage.getItem('echo_1v1_gp_aa');
      if (savedAA !== null) this.gamepad.aimAssist = savedAA === '1';
    } catch {}
    if (this.hud.el.gpSensSlider) {
      this.hud.el.gpSensSlider.value = String(this.gamepad.sensitivity);
      this.hud.el.gpSensVal.textContent = this.gamepad.sensitivity.toFixed(2);
    }
    if (this.hud.el.gpDzSlider) {
      const dzPct = Math.round(this.gamepad.rightDeadzone * 100);
      this.hud.el.gpDzSlider.value = String(dzPct);
      this.hud.el.gpDzVal.textContent = `${dzPct}%`;
    }
    if (this.hud.el.gpLinear) {
      this.hud.el.gpLinear.checked = this.gamepad.responseCurve <= 1.05;
    }
    if (this.hud.el.gpAimAssist) {
      this.hud.el.gpAimAssist.checked = this.gamepad.aimAssist;
    }

    this.accum = 0;
    this.lastTime = performance.now();

    this._bindEvents();
    this.hud.showMenu(this.profile, false, this.pvp);
    this._checkUrlRoomInvite();
    this._loop(performance.now());
  }

  _createP2PClient() {
    return new P2PClient({
      onStatus: (text, tone) => {
        this.hud.setPvpStatus(text, tone);
      },
      onRoomHosted: (code) => {
        this.pvp.inRoom = true;
        this.pvp.role = 'host';
        this.pvp.roomCode = code;
        const inviteUrl = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(code)}`;
        this.hud.setPvpLobbyState({ inRoom: true, inviteUrl, connected: false });
      },
      onConnected: (role, code) => {
        this.mode = 'pvp';
        this.pvp.inRoom = true;
        this.pvp.connected = true;
        this.pvp.role = role;
        this.pvp.roomCode = code;
        this.pvp.friendName = 'Friend';
        this.pvp.round = 1;
        this.pvp.myWins = 0;
        this.pvp.friendWins = 0;
        this.pvp.myReady = false;
        this.pvp.friendReady = false;
        this.pvp.remoteTarget = null;
        this.bot.isRemote = true;

        // Immediately exchange display names with friend
        this.p2p.send({ t: 'hello', name: this.pvp.myName || '' });

        const inviteUrl = role === 'host'
          ? `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(code)}`
          : '';
        this.hud.setPvpStatus(`Connected · Room ${code}`, 'connected');
        this.hud.setPvpLobbyState({ inRoom: true, inviteUrl, connected: true, friendName: this.pvp.friendName });
        this.hud.showMenu(this.profile, false, this.pvp);
      },
      onPing: (ms) => {
        this.pvp.pingMs = ms;
      },
      onMessage: (msg) => this._handleP2PMessage(msg),
      onDisconnected: (reason) => {
        this._leavePvpRoom(reason, 'error');
      },
      onError: (errMsg) => {
        this.hud.setPvpStatus(errMsg, 'error');
        if (!this.pvp.connected) {
          this.pvp.inRoom = false;
          this.hud.setPvpLobbyState({ inRoom: false, inviteUrl: '', connected: false });
        }
      },
    });
  }

  _checkUrlRoomInvite() {
    try {
      const params = new URLSearchParams(window.location.search);
      const room = params.get('room');
      if (room) {
        this.hud.el.inputRoomCode.value = room.toUpperCase();
        this.pvp.inRoom = true;
        this.hud.setPvpLobbyState({ inRoom: true, inviteUrl: '', connected: false });
        this.p2p.joinRoom(room);
      }
    } catch {
      // Ignore malformed URL params
    }
  }

  _leavePvpRoom(statusText = 'Solo Mode · vs Echo Bot', tone = '') {
    this.p2p.disconnect();
    this.mode = 'bot';
    this.bot.isRemote = false;
    this.pvp.inRoom = false;
    this.pvp.connected = false;
    this.pvp.role = null;
    this.pvp.roomCode = '';
    this.pvp.myReady = false;
    this.pvp.friendReady = false;
    this.pvp.pingMs = null;
    this.pvp.remoteTarget = null;
    this.hasActiveRound = false;

    if (document.pointerLockElement === this.canvas) {
      document.exitPointerLock?.();
    }
    this.phase = 'menu';
    this.hud.setCountdown('');
    this.hud.updatePing(null, false);
    this.hud.setPvpStatus(statusText, tone);
    this.hud.setPvpLobbyState({ inRoom: false, inviteUrl: '', connected: false });
    this.hud.showMenu(this.profile, false, this.pvp);

    // Clean ?room= from URL bar without reloading
    try {
      if (window.location.search.includes('room=')) {
        window.history.replaceState({}, '', window.location.pathname);
      }
    } catch {}
  }

  _handleP2PMessage(msg) {
    if (this.mode !== 'pvp' || !this.pvp.connected) return;

    if (msg.t === 'hello') {
      const clean = sanitizeName(msg.name);
      this.pvp.friendName = clean || 'Friend';
      this.hud.setPvpStatus(`Connected with ${this.pvp.friendName} · ${this.pvp.roomCode}`, 'connected');
      if (this.phase === 'menu') {
        this.hud.showMenu(this.profile, this.hasActiveRound, this.pvp);
      } else if (this.phase === 'round_over') {
        this.hud.updatePvpReadyStatus(this.pvp.myReady, this.pvp.friendReady, this.pvp.friendName);
      } else if (this.phase === 'waiting_pvp') {
        this.hud.setCountdown(`WAITING FOR ${this.pvp.friendName.toUpperCase()}...`);
      }
      return;
    }

    if (msg.t === 'ready') {
      this.pvp.friendReady = Boolean(msg.v);
      if (this.phase === 'round_over') {
        this.hud.updatePvpReadyStatus(this.pvp.myReady, this.pvp.friendReady, this.pvp.friendName);
      }
      if (this.pvp.role === 'host' && this.pvp.myReady && this.pvp.friendReady) {
        this._hostStartPvpRound();
      }
      return;
    }

    if (msg.t === 'round_start') {
      this._beginPvpRound(msg.round, msg.hostSide);
      return;
    }

    if (msg.t === 's') {
      // Remote friend state snapshot
      this.pvp.remoteTarget = msg;
      this.bot.crouching = Boolean(msg.c);
      this.bot.sliding = Boolean(msg.sl);
      this.bot.weaponId = msg.w || 'v99';
      this.bot.hp = msg.hp;
      this.bot.shield = msg.sh;
      this.bot.alive = Boolean(msg.alive);
      return;
    }

    if (msg.t === 'shot') {
      const weapon = WEAPONS[msg.w] || WEAPONS.v99;
      this.sfx.playShot(weapon.id, true);
      this.renderer.spawnShotFX({
        weapon,
        origin: { x: msg.ox, y: msg.oy, z: msg.oz },
        hitPoint: { x: msg.hx, y: msg.hy, z: msg.hz },
        hit: Boolean(msg.hit),
        isHeadshot: Boolean(msg.hs),
        hitShield: Boolean(msg.sh),
        brokeShield: Boolean(msg.br),
      }, false);

      // Apply authoritative damage to our local fighter if friend hit us
      if (msg.hit && this.phase === 'playing' && this.player.alive && !this.pvp.roundEnded) {
        const dmg = Math.max(0, Math.min(60, Number(msg.dmg) || 0));
        const prevShield = this.player.shield;
        let hitShield = false;
        let brokeShield = false;
        if (prevShield > 0) {
          hitShield = true;
          const absorbed = Math.min(prevShield, dmg);
          this.player.shield -= absorbed;
          const overflow = dmg - absorbed;
          if (overflow > 0) this.player.hp = Math.max(0, this.player.hp - overflow);
          if (this.player.shield <= 0) {
            brokeShield = true;
            this.player.shieldBrokenRecently = 3.5;
          }
        } else {
          this.player.hp = Math.max(0, this.player.hp - dmg);
        }

        this.hud.triggerPlayerDamaged(hitShield);
        if (brokeShield) {
          this.sfx.playHit({ isHeadshot: false, hitShield: true, brokeShield: true });
        }

        if (this.player.hp <= 0) {
          this.player.alive = false;
          this.p2p.send({ t: 'dead', round: this.pvp.round });
          this._finishPvpRound(false);
        }
      }
      return;
    }

    if (msg.t === 'dead') {
      if (msg.round === this.pvp.round && !this.pvp.roundEnded && (this.phase === 'playing' || this.phase === 'countdown')) {
        this.bot.alive = false;
        this.bot.hp = 0;
        this.bot.shield = 0;
        this._finishPvpRound(true);
      }
    }
  }

  _readyUpPvp() {
    if (this.mode !== 'pvp' || !this.pvp.connected) return;
    this.pvp.myReady = true;
    this.p2p.send({ t: 'ready', v: true });

    if (this.pvp.role === 'host' && this.pvp.friendReady) {
      this._hostStartPvpRound();
    } else {
      // Lock into arena and wait for friend to click Ready
      this.phase = 'waiting_pvp';
      this.hud.hideOverlays();
      this.hud.setCountdown(`WAITING FOR ${(this.pvp.friendName || 'FRIEND').toUpperCase()}...`);
      this._requestLock();
      this.hud.updatePvpReadyStatus(this.pvp.myReady, this.pvp.friendReady, this.pvp.friendName);
    }
  }

  _hostStartPvpRound() {
    const hostSide = (this.pvp.round % 2 === 1) ? 'south' : 'north';
    this.p2p.send({ t: 'round_start', round: this.pvp.round, hostSide });
    this._beginPvpRound(this.pvp.round, hostSide);
  }

  _beginPvpRound(roundNum, hostSide) {
    this.pvp.round = roundNum;
    this.pvp.myReady = false;
    this.pvp.friendReady = false;
    this.pvp.roundEnded = false;
    this.pvp.remoteTarget = null;
    this.hasActiveRound = true;

    const mySide = this.pvp.role === 'host'
      ? hostSide
      : (hostSide === 'south' ? 'north' : 'south');
    const mySpawn = mySide === 'south' ? this.arena.spawns.player : this.arena.spawns.bot;
    const oppSpawn = mySide === 'south' ? this.arena.spawns.bot : this.arena.spawns.player;

    resetFighter(this.player, mySpawn, this.player.weaponId);
    resetFighter(this.bot, oppSpawn, 'v99');
    this.bot.isRemote = true;
    this.telemetry.reset();

    this.lookYaw = mySpawn.yaw;
    this.lookPitch = 0;
    this.pendingRecoilYaw = 0;
    this.pendingRecoilPitch = 0;
    this.recoilRecoverPitch = 0;
    this.smoothAimYawRateDeg = 0;
    this.keys.clear();
    this.mouseButtons.clear();
    this.pendingJumpPress = false;
    this.pendingCrouchPress = false;
    this.crouchToggled = false;
    this.pendingWeaponSlot = 0;
    this.pendingReload = false;
    this.pendingHeal = false;

    this.phase = 'countdown';
    this.countdownTimer = 1.8;
    this.hud.hideOverlays();
    this._requestLock();
  }

  _finishPvpRound(playerWon) {
    if (this.pvp.roundEnded) return;
    this.pvp.roundEnded = true;
    this.phase = 'round_over';
    this.hasActiveRound = false;
    this.sfx.playRoundEnd(playerWon);

    if (playerWon) this.pvp.myWins += 1;
    else this.pvp.friendWins += 1;

    const completedRound = this.pvp.round;
    this.pvp.round += 1;
    this.pvp.myReady = false;
    this.pvp.friendReady = false;

    if (document.pointerLockElement === this.canvas) {
      document.exitPointerLock?.();
    }

    const metrics = this.telemetry.summarize();
    this.hud.showPvpRoundSummary(completedRound, playerWon, metrics, this.pvp);
  }

  _bindEvents() {
    // Pointer lock changes
    document.addEventListener('pointerlockchange', () => {
      const locked = document.pointerLockElement === this.canvas;
      if (!locked && (this.phase === 'playing' || this.phase === 'countdown' || this.phase === 'waiting_pvp')) {
        if (this.phase === 'waiting_pvp') {
          this.pvp.myReady = false;
          this.p2p.send({ t: 'ready', v: false });
          this.hud.setCountdown('');
        }
        this.phase = 'menu';
        this.keys.clear();
        this.mouseButtons.clear();
        this.hud.showMenu(this.profile, this.hasActiveRound, this.pvp);
      }
    });

    // Keyboard
    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
      if (e.repeat) return;
      const code = e.code;

      if (this.phase === 'round_over' && (code === 'Space' || code === 'Enter')) {
        e.preventDefault();
        if (this.mode === 'pvp') this._readyUpPvp();
        else this.startNewRound();
        return;
      }

      this.keys.add(code);
      if (code === 'Space') this.pendingJumpPress = true;
      if (code === 'ShiftLeft' || code === 'ShiftRight') this.pendingCrouchPress = true;
      if (code === 'Digit1') this.pendingWeaponSlot = 1;
      if (code === 'Digit2') this.pendingWeaponSlot = 2;
      if (code === 'KeyR') this.pendingReload = true;
      if (code === 'KeyQ' || code === 'Digit4') this.pendingHeal = true;
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    // Mouse look & fire/ADS
    window.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== this.canvas) return;
      this.usingController = false;
      const sensScale = 0.0021 * this.sensitivity;
      const adsScale = 1 - this.player.adsBlend * 0.35;
      const dyaw = -e.movementX * sensScale * adsScale;
      const dpitch = -e.movementY * sensScale * adsScale;
      this.framePlayerYawDelta += Math.abs(dyaw);
      // Pulling down manually cancels pending recoil settle recovery
      if (dpitch < 0 && this.recoilRecoverPitch > 0) {
        this.recoilRecoverPitch = Math.max(0, this.recoilRecoverPitch + dpitch);
      }
      this.lookYaw = wrapAngle(this.lookYaw + dyaw);
      this.lookPitch = Math.max(-1.46, Math.min(1.46, this.lookPitch + dpitch));
    });

    window.addEventListener('mousedown', (e) => {
      if (document.pointerLockElement !== this.canvas) return;
      this.mouseButtons.add(e.button);
    });

    window.addEventListener('mouseup', (e) => {
      this.mouseButtons.delete(e.button);
    });

    window.addEventListener('contextmenu', (e) => e.preventDefault());

    window.addEventListener('wheel', () => {
      if (document.pointerLockElement !== this.canvas) return;
      this.pendingWeaponSlot = this.player.weaponId === 'v99' ? 2 : 1;
    }, { passive: true });

    // Primary Play / Resume button
    this.hud.el.btnPlay.addEventListener('click', () => {
      this.sfx.unlock();
      if (this.mode === 'pvp' && this.pvp.connected) {
        if (this.hasActiveRound && this.player.alive && this.bot.alive) {
          this.resumeRound();
        } else {
          this._readyUpPvp();
        }
        return;
      }
      if (this.hasActiveRound && this.player.alive && this.bot.alive) {
        this.resumeRound();
      } else {
        this.startNewRound();
      }
    });

    this.hud.el.btnNextRound.addEventListener('click', () => {
      this.sfx.unlock();
      if (this.mode === 'pvp') this._readyUpPvp();
      else this.startNewRound();
    });

    this.hud.el.btnOpenMenu.addEventListener('click', () => {
      this.phase = 'menu';
      this.hud.showMenu(this.profile, false, this.pvp);
    });

    this.hud.el.btnResetDna.addEventListener('click', () => {
      this.profile = resetProfileStorage();
      this.botBrain.setProfile(this.profile);
      this.roundNumber = 1;
      if (this.mode === 'bot') this.hasActiveRound = false;
      this.hud.showMenu(this.profile, false, this.pvp);
    });

    // PvP Name Input (saves locally & syncs live to friend if connected)
    this.hud.el.inputPlayerName?.addEventListener('input', (e) => {
      const clean = sanitizeName(e.target.value);
      this.pvp.myName = clean;
      try { localStorage.setItem('echo_1v1_player_name', clean); } catch {}
      if (this.mode === 'pvp' && this.pvp.connected) {
        this.p2p.send({ t: 'hello', name: clean });
      }
    });

    // PvP Room Buttons
    this.hud.el.btnHostPvp.addEventListener('click', () => {
      this.sfx.unlock();
      this.p2p.hostRoom();
    });

    this.hud.el.btnJoinPvp.addEventListener('click', () => {
      this.sfx.unlock();
      const code = this.hud.el.inputRoomCode.value.trim();
      if (!code) {
        this.hud.setPvpStatus('Enter a room code first (e.g. ECHO-4821)', 'error');
        return;
      }
      this.pvp.inRoom = true;
      this.hud.setPvpLobbyState({ inRoom: true, inviteUrl: '', connected: false });
      this.p2p.joinRoom(code);
    });

    this.hud.el.inputRoomCode.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') this.hud.el.btnJoinPvp.click();
    });

    this.hud.el.btnCopyLink.addEventListener('click', async () => {
      const url = this.hud.el.inputInviteUrl.value;
      if (!url) return;
      try {
        await navigator.clipboard.writeText(url);
        this.hud.el.btnCopyLink.textContent = 'Copied!';
        setTimeout(() => { this.hud.el.btnCopyLink.textContent = 'Copy Link'; }, 1500);
      } catch {
        this.hud.el.inputInviteUrl.select();
        document.execCommand?.('copy');
      }
    });

    this.hud.el.btnLeavePvp.addEventListener('click', () => {
      this._leavePvpRoom();
    });

    // Settings Sliders & Quality Preset
    this.hud.el.sensSlider.addEventListener('input', (e) => {
      this.sensitivity = parseFloat(e.target.value);
      this.hud.el.sensVal.textContent = this.sensitivity.toFixed(2);
    });

    this.hud.el.gpSensSlider?.addEventListener('input', (e) => {
      this.gamepad.sensitivity = parseFloat(e.target.value);
      this.hud.el.gpSensVal.textContent = this.gamepad.sensitivity.toFixed(2);
      try { localStorage.setItem('echo_1v1_gp_sens', String(this.gamepad.sensitivity)); } catch {}
    });

    this.hud.el.gpDzSlider?.addEventListener('input', (e) => {
      const pct = parseInt(e.target.value, 10);
      this.gamepad.rightDeadzone = pct / 100;
      this.hud.el.gpDzVal.textContent = `${pct}%`;
      try { localStorage.setItem('echo_1v1_gp_dz', String(this.gamepad.rightDeadzone)); } catch {}
    });

    this.hud.el.gpLinear?.addEventListener('change', (e) => {
      const isLinear = Boolean(e.target.checked);
      this.gamepad.responseCurve = isLinear ? 1.0 : 1.85;
      try { localStorage.setItem('echo_1v1_gp_linear', isLinear ? '1' : '0'); } catch {}
    });

    this.hud.el.gpAimAssist?.addEventListener('change', (e) => {
      this.gamepad.aimAssist = Boolean(e.target.checked);
      try { localStorage.setItem('echo_1v1_gp_aa', this.gamepad.aimAssist ? '1' : '0'); } catch {}
    });

    this.hud.el.fovSlider.addEventListener('input', (e) => {
      const fov = parseInt(e.target.value, 10);
      this.hud.el.fovVal.textContent = `${fov}°`;
      this.renderer.setBaseFov(fov);
    });

    this.hud.el.crouchModeSelect?.addEventListener('change', (e) => {
      this.crouchMode = e.target.value === 'toggle' ? 'toggle' : 'hold';
      this.crouchToggled = false;
      try { localStorage.setItem('echo_1v1_crouch_mode', this.crouchMode); } catch {}
    });

    this.hud.el.qualitySelect?.addEventListener('change', (e) => {
      const preset = e.target.value;
      this.renderer.setQuality(preset);
      try { localStorage.setItem('echo_1v1_quality', preset); } catch {}
    });
  }

  _requestLock() {
    if (this.canvas.requestPointerLock) {
      try {
        const res = this.canvas.requestPointerLock();
        if (res && typeof res.catch === 'function') res.catch(() => {});
      } catch {}
    }
  }

  startNewRound() {
    this.hasActiveRound = true;
    resetFighter(this.player, this.arena.spawns.player, this.player.weaponId);
    resetFighter(this.bot, this.arena.spawns.bot, this.profile.preferredWeapon || 'v99');
    this.bot.isRemote = false;
    this.botBrain.setProfile(this.profile);
    this.botBrain.reset();
    this.telemetry.reset();

    this.lookYaw = this.arena.spawns.player.yaw;
    this.lookPitch = 0;
    this.pendingRecoilYaw = 0;
    this.pendingRecoilPitch = 0;
    this.recoilRecoverPitch = 0;
    this.smoothAimYawRateDeg = 0;
    this.keys.clear();
    this.mouseButtons.clear();
    this.pendingJumpPress = false;
    this.pendingCrouchPress = false;
    this.crouchToggled = false;
    this.pendingWeaponSlot = 0;
    this.pendingReload = false;
    this.pendingHeal = false;

    this.phase = 'countdown';
    this.countdownTimer = 1.6;
    this.hud.hideOverlays();
    this._requestLock();
  }

  resumeRound() {
    this.phase = 'playing';
    this.hud.hideOverlays();
    this._requestLock();
  }

  _sampleHumanInput() {
    const inp = createEmptyInput();
    const kbForward = (this.keys.has('KeyW') ? 1 : 0) - (this.keys.has('KeyS') ? 1 : 0);
    const kbRight = (this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0);
    const gp = this.gpState;
    const gpMoving = gp && gp.connected && Math.hypot(gp.moveForward, gp.moveRight) > 0.05;

    inp.moveForward = gpMoving ? gp.moveForward : kbForward;
    inp.moveRight = gpMoving ? gp.moveRight : kbRight;
    inp.yaw = this.lookYaw;
    inp.pitch = this.lookPitch;
    inp.aimYawRateDeg = this.smoothAimYawRateDeg;
    inp.jump = this.keys.has('Space') || Boolean(gp && gp.jump);
    inp.jumpPressed = this.pendingJumpPress;
    if (this.crouchMode === 'toggle') {
      if (this.pendingCrouchPress) {
        this.crouchToggled = !this.crouchToggled;
      }
      inp.crouch = this.crouchToggled;
      // Jumping (including Slide-Jump) automatically stands you back up like Apex Legends
      if (this.pendingJumpPress) {
        this.crouchToggled = false;
      }
    } else {
      inp.crouch = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || Boolean(gp && gp.crouch);
    }
    // Auto-sprint while moving forward so Shift+Space or (B/R3)+A triggers Slide-Jump
    inp.sprint = inp.moveForward > 0.35;
    inp.fire = this.mouseButtons.has(0) || Boolean(gp && gp.fire);
    inp.ads = this.mouseButtons.has(2) || Boolean(gp && gp.ads);
    inp.reload = this.pendingReload;
    inp.heal = this.pendingHeal;
    inp.weaponSlot = this.pendingWeaponSlot;

    this.pendingJumpPress = false;
    this.pendingCrouchPress = false;
    this.pendingReload = false;
    this.pendingHeal = false;
    this.pendingWeaponSlot = 0;
    return inp;
  }

  _buildSimEvents() {
    return {
      onShot: (info) => {
        const isPlayer = info.shooter.id === 'player';
        this.sfx.playShot(info.weapon.id, !isPlayer);
        this.renderer.spawnShotFX(info, isPlayer);

        if (isPlayer) {
          // Queue deterministic Apex recoil into smooth spring climb (applied per render frame)
          this.pendingRecoilYaw += info.recoilYawRad;
          this.pendingRecoilPitch += info.recoilPitchRad;
          // Track small amount of uncompensated vertical kick for crisp tap-fire settle
          this.recoilRecoverPitch = Math.min(0.055, this.recoilRecoverPitch + info.recoilPitchRad * 0.35);
          this.telemetry.recordShot(info);

          if (info.hit) {
            this.sfx.playHit(info);
            this.hud.triggerHitmarker(info);
            const screenPos = this.renderer.projectToScreen(info.hitPoint);
            this.hud.spawnDamageNumber(screenPos, info.damage, info);
          }

          if (this.mode === 'pvp' && this.pvp.connected) {
            this.p2p.send({
              t: 'shot',
              w: info.weapon.id,
              ox: r3(info.origin.x), oy: r3(info.origin.y), oz: r3(info.origin.z),
              hx: r3(info.hitPoint.x), hy: r3(info.hitPoint.y), hz: r3(info.hitPoint.z),
              hit: info.hit ? 1 : 0,
              dmg: info.damage,
              hs: info.isHeadshot ? 1 : 0,
              sh: info.hitShield ? 1 : 0,
              br: info.brokeShield ? 1 : 0,
            });
          }
        } else if (info.hit) {
          this.hud.triggerPlayerDamaged(info.hitShield);
          if (info.brokeShield) {
            this.sfx.playHit({ isHeadshot: false, hitShield: true, brokeShield: true });
          }
        }
      },
      onSlide: (fighter) => {
        if (fighter.id === 'player') {
          this.sfx.playSlide();
          this.telemetry.recordEvent('slide');
        }
      },
      onSlideJump: (fighter) => {
        if (fighter.id === 'player') {
          this.sfx.playSlide();
          this.telemetry.recordEvent('slideJump');
        }
      },
      onWallBounce: (fighter) => {
        if (fighter.id === 'player') {
          this.sfx.playWallBounce();
          this.telemetry.recordEvent('wallBounce');
        }
      },
      onReloadStart: (fighter) => {
        if (fighter.id === 'player') this.sfx.playReload();
      },
      onHealStart: (fighter) => {
        if (fighter.id === 'player') this.telemetry.recordEvent('healStart');
      },
      onHealComplete: (fighter) => {
        if (fighter.id === 'player') this.sfx.playHealComplete();
      },
    };
  }

  _finishBotRound(playerWon) {
    this.phase = 'round_over';
    this.hasActiveRound = false;
    this.sfx.playRoundEnd(playerWon);

    if (document.pointerLockElement === this.canvas) {
      document.exitPointerLock?.();
    }

    const metrics = this.telemetry.summarize();
    const completedRound = this.roundNumber;
    const insights = updateProfileFromRound(this.profile, metrics, playerWon);
    this.roundNumber = this.profile.roundsLearned + 1;

    this.hud.showRoundSummary(completedRound, playerWon, metrics, this.profile, insights);
  }

  _stepRemoteOpponent(dt) {
    this.bot.prevPos.x = this.bot.pos.x;
    this.bot.prevPos.y = this.bot.pos.y;
    this.bot.prevPos.z = this.bot.pos.z;

    const tgt = this.pvp.remoteTarget;
    if (!tgt) return;

    // Smooth blend + slight velocity extrapolation for crisp P2P movement
    const blend = Math.min(1, dt * 22);
    const predX = tgt.x + (tgt.vx || 0) * 0.018;
    const predY = tgt.y + (tgt.vy || 0) * 0.018;
    const predZ = tgt.z + (tgt.vz || 0) * 0.018;

    this.bot.pos.x += (predX - this.bot.pos.x) * blend;
    this.bot.pos.y += (predY - this.bot.pos.y) * blend;
    this.bot.pos.z += (predZ - this.bot.pos.z) * blend;
    this.bot.vel.x = tgt.vx || 0;
    this.bot.vel.y = tgt.vy || 0;
    this.bot.vel.z = tgt.vz || 0;
    this.bot.yaw = wrapAngle(this.bot.yaw + wrapAngle(tgt.yaw - this.bot.yaw) * blend);
    this.bot.pitch += (tgt.pitch - this.bot.pitch) * blend;
    this.bot.currentHeight += ((tgt.h || 1.8) - this.bot.currentHeight) * blend;
  }

  _sendPvpStateTick(dt) {
    if (this.mode !== 'pvp' || !this.pvp.connected) return;
    this.pvp.stateSendAccum += dt;
    if (this.pvp.stateSendAccum < 1 / 45) return;
    this.pvp.stateSendAccum = 0;

    this.p2p.send({
      t: 's',
      x: r3(this.player.pos.x),
      y: r3(this.player.pos.y),
      z: r3(this.player.pos.z),
      vx: r2(this.player.vel.x),
      vy: r2(this.player.vel.y),
      vz: r2(this.player.vel.z),
      yaw: r3(this.player.yaw),
      pitch: r3(this.player.pitch),
      h: r2(this.player.currentHeight),
      c: this.player.crouching ? 1 : 0,
      sl: this.player.sliding ? 1 : 0,
      w: this.player.weaponId,
      hp: Math.ceil(this.player.hp),
      sh: Math.ceil(this.player.shield),
      alive: this.player.alive ? 1 : 0,
    });
  }

  _stepSimulation(dt) {
    if (this.phase === 'waiting_pvp') {
      this.player.yaw = this.lookYaw;
      this.player.pitch = this.lookPitch;
      return;
    }

    if (this.phase === 'countdown') {
      this.countdownTimer -= dt;
      this.player.yaw = this.lookYaw;
      this.player.pitch = this.lookPitch;
      if (this.mode === 'pvp') {
        this._stepRemoteOpponent(dt);
        this._sendPvpStateTick(dt);
      }
      if (this.countdownTimer > 1.0) this.hud.setCountdown('2');
      else if (this.countdownTimer > 0.45) this.hud.setCountdown('1');
      else if (this.countdownTimer > 0) this.hud.setCountdown('FIGHT!');
      else {
        this.hud.setCountdown('');
        this.phase = 'playing';
      }
      return;
    }

    if (this.phase !== 'playing') return;

    const events = this._buildSimEvents();
    const humanInput = this._sampleHumanInput();

    if (this.mode === 'pvp') {
      stepFighter(this.player, humanInput, dt, this.arena, this.bot, events);
      this._stepRemoteOpponent(dt);
      this._sendPvpStateTick(dt);
      this.telemetry.recordTick(this.player, this.bot, humanInput, dt, this.arena);
    } else {
      const botInput = this.botBrain.computeInput(this.bot, this.player, dt, this.arena);
      stepFighter(this.player, humanInput, dt, this.arena, this.bot, events);
      stepFighter(this.bot, botInput, dt, this.arena, this.player, events);
      this.telemetry.recordTick(this.player, this.bot, humanInput, dt, this.arena);

      if (!this.bot.alive) {
        this._finishBotRound(true);
      } else if (!this.player.alive) {
        this._finishBotRound(false);
      }
    }
  }

  _pollGamepadFrame(frameDt) {
    const gp = this.gamepad.poll();
    this.gpState = gp;
    this.hud.updateGamepadStatus(gp.connected, gp.id);
    if (!gp.connected) return;

    if (gp.hasInput) {
      this.usingController = true;
      this.sfx.unlock();
    }

    // Start / Menu button toggles Pause cleanly
    if (gp.pausePressed) {
      if (this.phase === 'playing' || this.phase === 'countdown' || this.phase === 'waiting_pvp') {
        if (this.phase === 'waiting_pvp') {
          this.pvp.myReady = false;
          this.p2p.send({ t: 'ready', v: false });
          this.hud.setCountdown('');
        }
        if (document.pointerLockElement === this.canvas) {
          document.exitPointerLock?.();
        }
        this.phase = 'menu';
        this.hud.showMenu(this.profile, this.hasActiveRound, this.pvp);
        return;
      } else if (this.phase === 'menu' && this.hasActiveRound && this.player.alive && this.bot.alive) {
        this.resumeRound();
        return;
      }
    }

    // A button confirms on Menu or Post-Round screen
    if (gp.confirmPressed) {
      if (this.phase === 'menu') {
        if (this.mode === 'pvp' && this.pvp.connected) {
          if (this.hasActiveRound && this.player.alive && this.bot.alive) this.resumeRound();
          else this._readyUpPvp();
        } else if (this.hasActiveRound && this.player.alive && this.bot.alive) {
          this.resumeRound();
        } else {
          this.startNewRound();
        }
        return;
      }
      if (this.phase === 'round_over') {
        if (this.mode === 'pvp') this._readyUpPvp();
        else this.startNewRound();
        return;
      }
    }

    // Active gameplay / countdown controller look & one-shot button latches
    if (this.phase === 'playing' || this.phase === 'countdown' || this.phase === 'waiting_pvp') {
      if (this.usingController) {
        const prevYaw = this.lookYaw;
        const prevPitch = this.lookPitch;
        const res = this.gamepad.applyLook(
          gp,
          this.lookYaw,
          this.lookPitch,
          frameDt,
          this.player,
          this.bot,
          this.phase === 'playing' ? this.arena : null
        );
        this.framePlayerYawDelta += Math.abs(wrapAngle(res.yaw - prevYaw));
        const dpitch = res.pitch - prevPitch;
        if (dpitch < 0 && this.recoilRecoverPitch > 0) {
          this.recoilRecoverPitch = Math.max(0, this.recoilRecoverPitch + dpitch);
        }
        this.lookYaw = res.yaw;
        this.lookPitch = res.pitch;
      }
      if (gp.jumpPressed) this.pendingJumpPress = true;
      if (gp.crouchPressed) this.pendingCrouchPress = true;
      if (gp.reloadPressed) this.pendingReload = true;
      if (gp.healPressed) this.pendingHeal = true;
      if (gp.switchPressed) this.pendingWeaponSlot = this.player.weaponId === 'v99' ? 2 : 1;
    }
  }

  _applySmoothRecoil(frameDt) {
    // Track player-only yaw rotation speed (deg/s) over ~65ms window for Apex Recoil Smoothing
    const instYawRateDeg = (this.framePlayerYawDelta * (180 / Math.PI)) / Math.max(0.004, frameDt);
    this.framePlayerYawDelta = 0;
    const rateAlpha = Math.min(1, frameDt * 15);
    this.smoothAimYawRateDeg += (instYawRateDeg - this.smoothAimYawRateDeg) * rateAlpha;

    if (this.phase !== 'playing') return;

    // Smoothly apply queued recoil kick (~40ms snappy climb instead of jagged single-frame teleport)
    const kickFrac = Math.min(1, frameDt * 28);
    if (Math.abs(this.pendingRecoilYaw) > 1e-5 || Math.abs(this.pendingRecoilPitch) > 1e-5) {
      const dy = this.pendingRecoilYaw * kickFrac;
      const dp = this.pendingRecoilPitch * kickFrac;
      this.pendingRecoilYaw -= dy;
      this.pendingRecoilPitch -= dp;
      this.lookYaw = wrapAngle(this.lookYaw + dy);
      this.lookPitch = Math.max(-1.46, Math.min(1.46, this.lookPitch + dp));
    } else if (this.player.recoilResetTimer <= 0 && this.recoilRecoverPitch > 1e-4) {
      // Gentle settle back down after short tap/burst fire
      const settle = this.recoilRecoverPitch * Math.min(1, frameDt * 10);
      this.recoilRecoverPitch -= settle;
      this.lookPitch = Math.max(-1.46, Math.min(1.46, this.lookPitch - settle));
    }
  }

  _loop(now) {
    requestAnimationFrame((t) => this._loop(t));
    const frameDt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;

    this._pollGamepadFrame(frameDt);
    this._applySmoothRecoil(frameDt);

    if (this.phase === 'playing' || this.phase === 'countdown' || this.phase === 'waiting_pvp') {
      this.accum += frameDt;
      while (this.accum >= FIXED_DT) {
        this._stepSimulation(FIXED_DT);
        this.accum -= FIXED_DT;
      }
    } else if (this.mode === 'pvp' && this.pvp.connected && this.hasActiveRound && this.phase === 'menu') {
      // Keep live PvP state streaming smoothly even if adjusting sensitivity in ESC menu
      this._stepRemoteOpponent(frameDt);
      this._sendPvpStateTick(frameDt);
    }

    const alpha = this.phase === 'playing' ? Math.min(1, this.accum / FIXED_DT) : 1;
    const intentLabel = this.mode === 'pvp' ? 'LIVE PVP' : this.botBrain.currentIntentLabel;
    this.renderer.render(
      this.player,
      this.bot,
      intentLabel,
      frameDt,
      alpha,
      this.lookYaw,
      this.lookPitch
    );
    this.hud.updateFps(frameDt);
    this.hud.updatePing(this.pvp.pingMs, this.mode === 'pvp' && this.pvp.connected);

    const pvpHudInfo = this.mode === 'pvp' && this.pvp.connected
      ? {
          active: true,
          myName: this.pvp.myName || 'YOU',
          friendName: this.pvp.friendName || 'FRIEND',
          myWins: this.pvp.myWins,
          friendWins: this.pvp.friendWins,
          round: this.pvp.round,
          roomCode: this.pvp.roomCode,
          statusText: this.pvp.pingMs !== null ? `P2P LINK · ${this.pvp.pingMs}ms` : 'P2P LINK ACTIVE',
        }
      : null;

    this.hud.update(this.player, this.bot, this.profile, this.roundNumber, intentLabel, frameDt, pvpHudInfo);
  }
}

function r2(n) { return Math.round(n * 100) / 100; }
function r3(n) { return Math.round(n * 1000) / 1000; }
function sanitizeName(raw) {
  return String(raw || '').replace(/[^\w .\-]/g, '').trim().slice(0, 16);
}

window.addEventListener('DOMContentLoaded', () => {
  window.__echoGame = new Echo1v1Game();
});
