import { FIXED_DT } from './sim/constants.js';
import { createArena } from './sim/arena.js';
import { createEmptyInput, createFighter, resetFighter, stepFighter, wrapAngle } from './sim/fighter.js';
import { RoundTelemetry } from './ai/telemetry.js';
import { loadProfile, resetProfileStorage, updateProfileFromRound } from './ai/profile.js';
import { AdaptiveBotBrain } from './ai/bot.js';
import { ArenaRenderer } from './render/renderer.js';
import { SoundEngine } from './audio/sfx.js';
import { HUDController } from './ui/hud.js';

/**
 * ECHO 1v1 — Main Application & Fixed-Timestep Simulation Loop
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

    // Game phase: 'menu' | 'countdown' | 'playing' | 'round_over'
    this.phase = 'menu';
    this.hasActiveRound = false;
    this.countdownTimer = 0;

    // Input state
    this.keys = new Set();
    this.mouseButtons = new Set();
    this.pendingJumpPress = false;
    this.pendingWeaponSlot = 0;
    this.pendingReload = false;
    this.pendingHeal = false;
    this.lookYaw = this.arena.spawns.player.yaw;
    this.lookPitch = 0;
    this.sensitivity = 1.0;

    this.accum = 0;
    this.lastTime = performance.now();

    this._bindEvents();
    this.hud.showMenu(this.profile, false);
    this._loop(performance.now());
  }

  _bindEvents() {
    // Pointer lock changes
    document.addEventListener('pointerlockchange', () => {
      const locked = document.pointerLockElement === this.canvas;
      if (!locked && (this.phase === 'playing' || this.phase === 'countdown')) {
        this.phase = 'menu';
        this.keys.clear();
        this.mouseButtons.clear();
        this.hud.showMenu(this.profile, true);
      }
    });

    // Keyboard
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      const code = e.code;

      if (this.phase === 'round_over' && (code === 'Space' || code === 'Enter')) {
        e.preventDefault();
        this.startNewRound();
        return;
      }

      this.keys.add(code);
      if (code === 'Space') this.pendingJumpPress = true;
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
      const sensScale = 0.0021 * this.sensitivity;
      const adsScale = 1 - this.player.adsBlend * 0.35;
      this.lookYaw = wrapAngle(this.lookYaw - e.movementX * sensScale * adsScale);
      this.lookPitch = Math.max(-1.46, Math.min(1.46, this.lookPitch - e.movementY * sensScale * adsScale));
    });

    window.addEventListener('mousedown', (e) => {
      if (document.pointerLockElement !== this.canvas) return;
      this.mouseButtons.add(e.button);
    });

    window.addEventListener('mouseup', (e) => {
      this.mouseButtons.delete(e.button);
    });

    window.addEventListener('contextmenu', (e) => e.preventDefault());

    window.addEventListener('wheel', (e) => {
      if (document.pointerLockElement !== this.canvas) return;
      this.pendingWeaponSlot = this.player.weaponId === 'v99' ? 2 : 1;
    }, { passive: true });

    // UI Buttons & Sliders
    this.hud.el.btnPlay.addEventListener('click', () => {
      this.sfx.unlock();
      if (this.hasActiveRound && this.player.alive && this.bot.alive) {
        this.resumeRound();
      } else {
        this.startNewRound();
      }
    });

    this.hud.el.btnNextRound.addEventListener('click', () => {
      this.sfx.unlock();
      this.startNewRound();
    });

    this.hud.el.btnOpenMenu.addEventListener('click', () => {
      this.phase = 'menu';
      this.hud.showMenu(this.profile, false);
    });

    this.hud.el.btnResetDna.addEventListener('click', () => {
      this.profile = resetProfileStorage();
      this.botBrain.setProfile(this.profile);
      this.roundNumber = 1;
      this.hasActiveRound = false;
      this.hud.showMenu(this.profile, false);
    });

    this.hud.el.sensSlider.addEventListener('input', (e) => {
      this.sensitivity = parseFloat(e.target.value);
      this.hud.el.sensVal.textContent = this.sensitivity.toFixed(2);
    });

    this.hud.el.fovSlider.addEventListener('input', (e) => {
      const fov = parseInt(e.target.value, 10);
      this.hud.el.fovVal.textContent = `${fov}°`;
      this.renderer.setBaseFov(fov);
    });

    this.hud.el.qualitySelect?.addEventListener('change', (e) => {
      const preset = e.target.value;
      this.renderer.setQuality(preset);
      try { localStorage.setItem('echo_1v1_quality', preset); } catch {}
    });
  }

  _requestLock() {
    if (this.canvas.requestPointerLock) {
      this.canvas.requestPointerLock();
    }
  }

  startNewRound() {
    this.hasActiveRound = true;
    resetFighter(this.player, this.arena.spawns.player, this.player.weaponId);
    resetFighter(this.bot, this.arena.spawns.bot, this.profile.preferredWeapon || 'v99');
    this.botBrain.setProfile(this.profile);
    this.botBrain.reset();
    this.telemetry.reset();

    this.lookYaw = this.arena.spawns.player.yaw;
    this.lookPitch = 0;
    this.keys.clear();
    this.mouseButtons.clear();
    this.pendingJumpPress = false;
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
    inp.moveForward = (this.keys.has('KeyW') ? 1 : 0) - (this.keys.has('KeyS') ? 1 : 0);
    inp.moveRight = (this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0);
    inp.yaw = this.lookYaw;
    inp.pitch = this.lookPitch;
    inp.jump = this.keys.has('Space');
    inp.jumpPressed = this.pendingJumpPress;
    inp.crouch = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    // Auto-sprint while moving forward so Shift + Space smoothly triggers Slide-Jump
    inp.sprint = inp.moveForward > 0.35;
    inp.fire = this.mouseButtons.has(0);
    inp.ads = this.mouseButtons.has(2);
    inp.reload = this.pendingReload;
    inp.heal = this.pendingHeal;
    inp.weaponSlot = this.pendingWeaponSlot;

    // Clear one-shot triggers
    this.pendingJumpPress = false;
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
          // Apply Apex deterministic recoil (already dampened by recoil smoothing!)
          this.lookYaw = wrapAngle(this.lookYaw + info.recoilYawRad);
          this.lookPitch = Math.max(-1.46, Math.min(1.46, this.lookPitch + info.recoilPitchRad));
          this.telemetry.recordShot(info);

          if (info.hit) {
            this.sfx.playHit(info);
            this.hud.triggerHitmarker(info);
            const screenPos = this.renderer.projectToScreen(info.hitPoint);
            this.hud.spawnDamageNumber(screenPos, info.damage, info);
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

  _finishRound(playerWon) {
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

  _stepSimulation(dt) {
    if (this.phase === 'countdown') {
      this.countdownTimer -= dt;
      // Allow looking around during countdown
      this.player.yaw = this.lookYaw;
      this.player.pitch = this.lookPitch;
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
    const botInput = this.botBrain.computeInput(this.bot, this.player, dt, this.arena);

    stepFighter(this.player, humanInput, dt, this.arena, this.bot, events);
    stepFighter(this.bot, botInput, dt, this.arena, this.player, events);

    this.telemetry.recordTick(this.player, this.bot, humanInput, dt, this.arena);

    if (!this.bot.alive) {
      this._finishRound(true);
    } else if (!this.player.alive) {
      this._finishRound(false);
    }
  }

  _loop(now) {
    requestAnimationFrame((t) => this._loop(t));
    const frameDt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;

    if (this.phase === 'playing' || this.phase === 'countdown') {
      this.accum += frameDt;
      while (this.accum >= FIXED_DT) {
        this._stepSimulation(FIXED_DT);
        this.accum -= FIXED_DT;
      }
    }

    const alpha = this.phase === 'playing' ? Math.min(1, this.accum / FIXED_DT) : 1;
    this.renderer.render(
      this.player,
      this.bot,
      this.botBrain.currentIntentLabel,
      frameDt,
      alpha,
      this.lookYaw,
      this.lookPitch
    );
    this.hud.updateFps(frameDt);
    this.hud.update(this.player, this.bot, this.profile, this.roundNumber, this.botBrain.currentIntentLabel, frameDt);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__echoGame = new Echo1v1Game();
});
