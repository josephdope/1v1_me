import { FIXED_DT } from './sim/constants.js';
import { createArena, hasLineOfSight } from './sim/arena.js';
import { createEmptyInput, createFighter, resetFighter, stepFighter, wrapAngle, getEyePosition } from './sim/fighter.js';
import { RoundTelemetry } from './ai/telemetry.js';
import { loadProfile, resetProfileStorage, updateProfileFromRound } from './ai/profile.js';
import { AdaptiveBotBrain } from './ai/bot.js';
import { ArenaRenderer } from './render/renderer.js';
import { SoundEngine } from './audio/sfx.js';
import { HUDController } from './ui/hud.js';
import { ViewmodelDevPanel } from './ui/viewmodelDevPanel.js';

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
    this.renderer = new ArenaRenderer(this.canvas, this.arena);
    this.renderer.setBaseFov(110);
    this.sfx = new SoundEngine();
    this.hud = new HUDController();
    this.hud.setRenderer(this.renderer);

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
    this.gpSensitivity = 1.3;
    this.gpAdsSensitivity = 1.2;
    this.gpRightDeadzone = 0.0;
    this.gpLinear = true;
    this.gpAimAssist = true;
    this.gpAimAssistStrength = 75;
    this.baseFov = 110;

    // Standard Browser Gamepad API state (Xbox, GameSir, etc.)
    this.controllerActive = false;
    this.gamepadState = {
      moveForward: 0,
      moveRight: 0,
      jump: false,
      jumpPressed: false,
      crouch: false,
      crouchToggle: false,
      sprintLocked: false,
      moveForwardPercent: 0,
      fire: false,
      ads: false,
      reload: false,
      heal: false,
      weaponSlot: 0,
      prevButtons: new Array(20).fill(false),
    };

    this.accum = 0;
    this.lastTime = performance.now();

    this.crouchMode = 'toggle';

    this.paused = false;
    this.devPanelOpen = false;
    this.viewmodelPanel = new ViewmodelDevPanel(this.renderer.viewmodel, {
      onOpen: () => {
        this.devPanelOpen = true;
        this.paused = true;
        document.exitPointerLock?.();
      },
      onClose: () => {
        this.devPanelOpen = false;
        this.paused = false;
        if (this.phase === 'playing' || this.phase === 'countdown') this._requestLock();
      },
    });

    this._bindEvents();
    this.hud.showMenu(this.profile, false);
    this._loop(performance.now());
  }

  _bindEvents() {
    // Pointer lock changes
    document.addEventListener('pointerlockchange', () => {
      const locked = document.pointerLockElement === this.canvas;
      if (!locked && !this.controllerActive && !this.devPanelOpen && (this.phase === 'playing' || this.phase === 'countdown')) {
        this.phase = 'menu';
        this.keys.clear();
        this.mouseButtons.clear();
        this.hud.showMenu(this.profile, true);
      }
    });

    // Keyboard
    window.addEventListener('keydown', (e) => {
      this.sfx.unlock();
      this.controllerActive = false;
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
      if (code === 'KeyP' && (this.phase === 'playing' || this.phase === 'countdown')) {
        e.preventDefault();
        this.paused = !this.paused;
        return;
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    // Mouse look & fire/ADS
    window.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== this.canvas) return;
      this.controllerActive = false;
      const sensScale = 0.0021 * this.sensitivity;
      const adsScale = 1 - this.player.adsBlend * 0.35;
      this.lookYaw = wrapAngle(this.lookYaw - e.movementX * sensScale * adsScale);
      this.lookPitch = Math.max(-1.46, Math.min(1.46, this.lookPitch - e.movementY * sensScale * adsScale));
    });

    window.addEventListener('mousedown', (e) => {
      this.sfx.unlock();
      if (document.pointerLockElement !== this.canvas) return;
      this.mouseButtons.add(e.button);
    });

    window.addEventListener('mouseup', (e) => {
      this.mouseButtons.delete(e.button);
    });

    window.addEventListener('contextmenu', (e) => e.preventDefault());

    window.addEventListener('wheel', (e) => {
      if (document.pointerLockElement !== this.canvas) return;
      this.pendingWeaponSlot = this.player.activeSlot === 0 ? 2 : 1;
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

    this.hud.el.gpSensSlider.addEventListener('input', (e) => {
      this.gpSensitivity = parseFloat(e.target.value);
      this.hud.el.gpSensVal.textContent = this.gpSensitivity.toFixed(2);
    });

    this.hud.el.gpAdsSensSlider.addEventListener('input', (e) => {
      this.gpAdsSensitivity = parseFloat(e.target.value);
      this.hud.el.gpAdsSensVal.textContent = this.gpAdsSensitivity.toFixed(2);
    });

    this.hud.el.gpDzSlider.addEventListener('input', (e) => {
      this.gpRightDeadzone = parseInt(e.target.value, 10) / 100;
      this.hud.el.gpDzVal.textContent = `${Math.round(this.gpRightDeadzone * 100)}%`;
    });

    this.hud.el.gpLinear.addEventListener('change', (e) => {
      this.gpLinear = e.target.checked;
    });

    this.hud.el.gpAimAssist.addEventListener('change', (e) => {
      this.gpAimAssist = e.target.checked;
    });

    this.hud.el.gpAimAssistStrength.addEventListener('input', (e) => {
      this.gpAimAssistStrength = parseInt(e.target.value, 10);
      this.hud.el.gpAimAssistStrengthVal.textContent = `${this.gpAimAssistStrength}%`;
    });

    this.hud.el.crouchModeSelect.addEventListener('change', (e) => {
      this.crouchMode = e.target.value;
      this.gamepadState.crouchToggle = false;
      this.keys.delete('ShiftLeft');
      this.keys.delete('ShiftRight');
    });
  }

  _requestLock() {
    if (this.canvas.requestPointerLock) {
      this.canvas.requestPointerLock();
    }
  }

  startNewRound() {
    this.sfx.unlock();
    this.paused = false;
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
    this.gamepadState.crouchToggle = false;
    this.gamepadState.sprintLocked = false;

    this.phase = 'countdown';
    this.countdownTimer = 1.6;
    this.hud.hideOverlays();
    this._requestLock();
  }

  resumeRound() {
    this.sfx.unlock();
    this.paused = false;
    this.phase = 'playing';
    this.hud.hideOverlays();
    this._requestLock();
  }

  _sampleHumanInput() {
    const inp = createEmptyInput();
    const keyboardForward = (this.keys.has('KeyW') ? 1 : 0) - (this.keys.has('KeyS') ? 1 : 0);
    const keyboardRight = (this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0);

    inp.moveForward = keyboardForward + (this.controllerActive ? this.gamepadState.moveForward : 0);
    inp.moveRight = keyboardRight + (this.controllerActive ? this.gamepadState.moveRight : 0);
    inp.moveForward = Math.max(-1, Math.min(1, inp.moveForward));
    inp.moveRight = Math.max(-1, Math.min(1, inp.moveRight));

    inp.yaw = this.lookYaw;
    inp.pitch = this.lookPitch;
    inp.jump = this.keys.has('Space') || (this.controllerActive && this.gamepadState.jump);
    inp.jumpPressed = this.pendingJumpPress || (this.controllerActive && this.gamepadState.jumpPressed);
    inp.crouch = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ||
      (this.controllerActive && (this.crouchMode === 'toggle'
        ? this.gamepadState.crouchToggle
        : this.gamepadState.crouch));

    const controllerForward = this.controllerActive ? this.gamepadState.moveForward : 0;

    // Partial stick engagement is jog; full forward engagement is sprint.
    // L3 sprint-lock also accelerates partial forward engagement.
    if (this.controllerActive) {
      if (controllerForward >= 0.35) {
        inp.speedTier = controllerForward >= 0.90 || this.gamepadState.sprintLocked ? 2 : 1;
      } else {
        inp.speedTier = 0;
      }
    } else {
      inp.speedTier = inp.moveForward > 0.35 ? 2 : 0;
    }

    inp.sprint = inp.speedTier === 2;

    inp.fire = this.mouseButtons.has(0) || (this.controllerActive && this.gamepadState.fire);
    inp.ads = this.mouseButtons.has(2) || (this.controllerActive && this.gamepadState.ads);
    inp.reload = this.pendingReload || (this.controllerActive && this.gamepadState.reload);
    inp.heal = this.pendingHeal || (this.controllerActive && this.gamepadState.heal);
    inp.weaponSlot = this.pendingWeaponSlot || (this.controllerActive ? this.gamepadState.weaponSlot : 0);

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
            const targetIndex = info.target?.id === 'bot2' ? 1 : 0;
            this.hud.showEnemyVitals(targetIndex);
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
          this.gamepadState.crouchToggle = false;
          this.gamepadState.crouch = false;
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

  _pollGamepad(dt) {
    if (!navigator.getGamepads) return;

    const pads = navigator.getGamepads();
    let gp = null;
    for (const pad of pads) {
      if (pad && pad.connected) {
        gp = pad;
        break;
      }
    }
    if (!gp) return;

    const deadzone = (value, threshold = 0.16) => {
      const magnitude = Math.abs(value);
      return magnitude < threshold ? 0 : (magnitude - threshold) / (1 - threshold) * Math.sign(value);
    };

    const pressed = (index) => Boolean(gp.buttons[index]?.pressed);
    const leftX = deadzone(gp.axes[0] || 0);
    const leftY = deadzone(gp.axes[1] || 0);
    const rightXRaw = gp.axes[2] || 0;
    const rightYRaw = gp.axes[3] || 0;
    const rightMag = Math.hypot(rightXRaw, rightYRaw);
    const rightScale = rightMag <= this.gpRightDeadzone
      ? 0
      : (rightMag - this.gpRightDeadzone) / (1 - this.gpRightDeadzone);
    const rightLookCurve = this.gpLinear ? 1 : 1.55;
    const rightX = rightMag > 0 ? (rightXRaw / rightMag) * rightScale ** rightLookCurve : 0;
    const rightY = rightMag > 0 ? (rightYRaw / rightMag) * rightScale ** rightLookCurve : 0;

    const buttonEdge = (index) => pressed(index) && !this.gamepadState.prevButtons[index];

    const hasActivity = Math.abs(leftX) > 0 || Math.abs(leftY) > 0 ||
      Math.abs(rightX) > 0 || Math.abs(rightY) > 0 ||
      gp.buttons.some((button) => button.pressed);
    if (hasActivity) this.controllerActive = true;

    this.gamepadState.moveRight = leftX;
    this.gamepadState.moveForward = -leftY;

    const gpLookSens = this.player.adsBlend > 0.5
      ? this.gpAdsSensitivity
      : this.gpSensitivity;
    const adsScale = 1 - this.player.adsBlend * 0.35;
    this.lookYaw = wrapAngle(this.lookYaw - rightX * 2.1 * gpLookSens * adsScale * dt);
    this.lookPitch = Math.max(-1.46, Math.min(1.46,
      this.lookPitch - rightY * 1.6 * gpLookSens * adsScale * dt));

    if (this.gpAimAssist && this.gpAimAssistStrength > 0 && this.bot?.alive && rightMag > 0.05) {
      const playerEye = getEyePosition(this.player);
      const target = {
        x: this.bot.pos.x,
        y: this.bot.pos.y + this.bot.currentHeight * 0.64,
        z: this.bot.pos.z,
      };
      const dx = target.x - playerEye.x;
      const dy = target.y - playerEye.y;
      const dz = target.z - playerEye.z;
      const horizontal = Math.hypot(dx, dz);

      if (horizontal < 32 && hasLineOfSight(this.arena, playerEye, target)) {
        const targetYaw = Math.atan2(-dx, -dz);
        const targetPitch = Math.atan2(dy, horizontal);
        const yawError = wrapAngle(targetYaw - this.lookYaw);
        const pitchError = targetPitch - this.lookPitch;
        const angleError = Math.hypot(yawError, pitchError);

        const assistRadius = (Math.PI / 180) * 12;
        if (angleError < assistRadius) {
          const cone = 1 - angleError / assistRadius;
          const strength = this.gpAimAssistStrength / 100;
          const nonlinearStrength = Math.pow(strength, 0.78);
          const yawPull = (7 + 23 * nonlinearStrength) * cone * dt;
          const pitchPull = (5.5 + 17 * nonlinearStrength) * cone * dt;

          this.lookYaw = wrapAngle(this.lookYaw + yawError * Math.min(0.42, yawPull));
          this.lookPitch = Math.max(-1.46, Math.min(1.46,
            this.lookPitch + pitchError * Math.min(0.34, pitchPull)));
        }
      }
    }

    this.gamepadState.jump = pressed(0);
    this.gamepadState.jumpPressed = buttonEdge(0);

    // B crouch: toggle mode or hold mode.
    if (this.crouchMode === 'toggle') {
      if (buttonEdge(1)) {
        if (!this.player.grounded) {
          this.gamepadState.crouchToggle = true;
        } else {
          this.gamepadState.crouchToggle = !this.gamepadState.crouchToggle;
        }
      }
      this.gamepadState.crouch = this.gamepadState.crouchToggle;
    } else {
      this.gamepadState.crouch = pressed(1);
      this.gamepadState.crouchToggle = false;
    }

    // L3 toggles fast-sprint mode and exits a toggled crouch.
    if (buttonEdge(10)) {
      this.gamepadState.sprintLocked = !this.gamepadState.sprintLocked;
      this.gamepadState.crouchToggle = false;
      this.gamepadState.crouch = false;
    }

    const rightTrigger = gp.buttons[7]?.value ?? (pressed(7) ? 1 : 0);
    const leftTrigger = gp.buttons[6]?.value ?? (pressed(6) ? 1 : 0);
    this.gamepadState.fire = rightTrigger > 0.2 || pressed(5);
    this.gamepadState.ads = leftTrigger > 0.2;

    if (buttonEdge(2)) this.gamepadState.reload = true;
    else this.gamepadState.reload = false;

    // Y cycles between the two loadout slots.
    if (buttonEdge(3)) {
      this.gamepadState.weaponSlot = this.player.activeSlot === 0 ? 2 : 1;
    } else {
      this.gamepadState.weaponSlot = 0;
    }

    // Up D-Pad uses a health/shield item.
    if (buttonEdge(12)) this.gamepadState.heal = true;
    else this.gamepadState.heal = false;

    if (buttonEdge(9) || buttonEdge(0)) {
      if (this.phase === 'menu') {
        this.startNewRound();
      } else if (this.phase === 'round_over') {
        this.startNewRound();
      }
    }

    if (buttonEdge(8) && (this.phase === 'playing' || this.phase === 'countdown')) {
      this.phase = 'menu';
      this.keys.clear();
      this.mouseButtons.clear();
      this.hud.showMenu(this.profile, true);
    }

    for (let i = 0; i < 20; i++) {
      this.gamepadState.prevButtons[i] = pressed(i);
    }
  }

  _loop(now) {
    requestAnimationFrame((t) => this._loop(t));
    const frameDt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;

    if (this.paused) {
      this.accum = 0;
      this.renderer.render(this.player, this.bot, this.botBrain.currentIntentLabel, 0);
      return;
    }

    this._pollGamepad(frameDt);

    if (this.phase === 'playing' || this.phase === 'countdown') {
      this.accum += frameDt;
      while (this.accum >= FIXED_DT) {
        this._stepSimulation(FIXED_DT);
        this.accum -= FIXED_DT;
      }
    }

    this.renderer.render(this.player, this.bot, this.botBrain.currentIntentLabel, frameDt);
    this.hud.update(this.player, this.bot, this.profile, this.roundNumber, this.botBrain.currentIntentLabel, frameDt);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__echoGame = new Echo1v1Game();
});
