import { SCOPES, normalizeScopeId } from '../sim/constants.js';
import { getEyePosition, wrapAngle } from '../sim/fighter.js';
import { hasLineOfSight } from '../sim/arena.js';

/**
 * Standard Gamepad API Input Handler (GameSir, Xbox, PlayStation, etc.)
 * Implements Apex-style response curves, radial deadzones, button edge triggers,
 * and optional PC-style controller aim assist (slowdown + light rotational assist).
 */
export class GamepadManager {
  constructor() {
    this.connected = false;
    this.gamepadIndex = null;
    this.gamepadId = '';
    this.activeRecently = false;
    this._lastActiveTime = -10;

    // Configurable tuning
    this.sensitivity = 1.0;    // Non-ADS / Look sensitivity (0.2 .. 3.0)
    this.adsSensitivity = 0.55; // Independent ADS sensitivity (0.15 .. 3.0)
    this.leftDeadzone = 0.08;
    this.rightDeadzone = 0.05; // 0.00 .. 0.25 (great for Hall-Effect / TMR sticks)
    this.responseCurve = 1.85; // 1.0 = Linear, 1.85 = Apex Classic
    this.aimAssist = true;
    this.aimAssistStrength = 0.75; // 0..1, scales slowdown and rotational pull
    this.autoRun = true;       // true: stick forward sprints; false: click L3 to sprint
    // Previous button states for one-shot press detection
    this._prevButtons = new Array(20).fill(false);

    window.addEventListener('gamepadconnected', (e) => {
      if (this.gamepadIndex === null) {
        this.gamepadIndex = e.gamepad.index;
        this.gamepadId = e.gamepad.id;
        this.connected = true;
      }
    });

    window.addEventListener('gamepaddisconnected', (e) => {
      if (this.gamepadIndex === e.gamepad.index) {
        this.gamepadIndex = null;
        this.gamepadId = '';
        this.connected = false;
        this._prevButtons.fill(false);
      }
    });
  }

  _getGamepad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    if (!pads) return null;

    if (this.gamepadIndex !== null && pads[this.gamepadIndex]) {
      this.connected = true;
      this.gamepadId = pads[this.gamepadIndex].id || 'Controller';
      return pads[this.gamepadIndex];
    }

    // Auto-discover any connected standard gamepad (or first with >=4 axes)
    for (let i = 0; i < pads.length; i++) {
      const p = pads[i];
      if (!p) continue;
      if (p.mapping === 'standard' || (p.axes && p.axes.length >= 4 && p.buttons && p.buttons.length >= 10)) {
        this.gamepadIndex = p.index;
        this.gamepadId = p.id || 'Controller';
        this.connected = true;
        return p;
      }
    }

    this.connected = false;
    return null;
  }

  _radialDeadzone(x, y, dz) {
    const mag = Math.hypot(x, y);
    if (mag <= dz) return { x: 0, y: 0, mag: 0 };
    const norm = Math.min(1, (mag - dz) / (1 - dz));
    return {
      x: (x / mag) * norm,
      y: (y / mag) * norm,
      mag: norm,
    };
  }

  _btnDown(gp, idx, threshold = 0.28) {
    const b = gp.buttons[idx];
    if (!b) return false;
    return typeof b === 'number' ? b > threshold : (b.pressed || b.value > threshold);
  }

  /**
   * Poll gamepad once per render frame. Returns normalized stick values,
   * held combat buttons, and one-shot pressed events (jump, reload, switch, heal, pause, confirm).
   */
  poll() {
    const gp = this._getGamepad();
    if (!gp) {
      return {
        connected: false,
        id: '',
        hasInput: false,
        moveForward: 0,
        moveRight: 0,
        lookX: 0,
        lookY: 0,
        lookMag: 0,
        fire: false,
        ads: false,
        jump: false,
        jumpPressed: false,
        crouch: false,
        crouchPressed: false,
        sprintPressed: false,
        reloadPressed: false,
        switchPressed: false,
        healPressed: false,
        pausePressed: false,
        confirmPressed: false,
      };
    }

    const ls = this._radialDeadzone(gp.axes[0] || 0, gp.axes[1] || 0, this.leftDeadzone);
    const rs = this._radialDeadzone(gp.axes[2] || 0, gp.axes[3] || 0, this.rightDeadzone);

    // Standard Gamepad Mapping (XInput / GameSir / Xbox / PS)
    const aDown = this._btnDown(gp, 0);          // A: Jump / Confirm
    const bDown = this._btnDown(gp, 1);          // B: Crouch / Slide
    const xDown = this._btnDown(gp, 2);          // X: Reload
    const yDown = this._btnDown(gp, 3);          // Y: Switch Weapon
    const lbDown = this._btnDown(gp, 4);         // LB: Shield Cell
    const ltDown = this._btnDown(gp, 6, 0.2);    // LT: ADS
    const rtDown = this._btnDown(gp, 7, 0.2);    // RT: Fire
    const startDown = this._btnDown(gp, 9);      // Start/Menu: Pause
    const r3Down = this._btnDown(gp, 11);        // R3: Crouch / Slide (Button Puncher!)
    const dpadUpDown = this._btnDown(gp, 12);    // D-Pad Up: Shield Cell
    const l3Down = this._btnDown(gp, 10);        // L3: Sprint (toggle when Auto-Run is off)

    const pressed = (idx, curr) => {
      const was = this._prevButtons[idx];
      this._prevButtons[idx] = curr;
      return curr && !was;
    };

    const aPressed = pressed(0, aDown);
    const bPressed = pressed(1, bDown);
    const xPressed = pressed(2, xDown);
    const yPressed = pressed(3, yDown);
    const lbPressed = pressed(4, lbDown);
    const startPressed = pressed(9, startDown);
    const r3Pressed = pressed(11, r3Down);
    const dpadUpPressed = pressed(12, dpadUpDown);
    const l3Pressed = pressed(10, l3Down);

    const hasInput =
      ls.mag > 0.01 ||
      rs.mag > 0.01 ||
      aDown || bDown || xDown || yDown || lbDown || ltDown || rtDown || startDown || r3Down || dpadUpDown || l3Down;

    const now = performance.now() * 0.001;
    if (hasInput) {
      this._lastActiveTime = now;
    }
    this.activeRecently = (now - this._lastActiveTime) < 4.0;

    return {
      connected: true,
      id: this.gamepadId,
      hasInput,
      moveForward: -ls.y, // Stick up = -1 => forward +1
      moveRight: ls.x,
      lookX: rs.x,
      lookY: rs.y,
      lookMag: rs.mag,
      fire: rtDown,
      ads: ltDown,
      jump: aDown,
      jumpPressed: aPressed,
      crouch: bDown || r3Down,
      crouchPressed: bPressed || r3Pressed,
      sprintPressed: l3Pressed,
      reloadPressed: xPressed,
      switchPressed: yPressed,
      healPressed: lbPressed || dpadUpPressed,
      pausePressed: startPressed,
      confirmPressed: aPressed,
    };
  }

  /**
   * Apply Right-Stick Apex Classic look curve + optional PC-style Aim Assist
   * (crosshair slowdown + subtle rotational tracking when moving sticks).
   */
  applyLook(state, currentYaw, currentPitch, dt, player, opponent, arena) {
    let yaw = currentYaw;
    let pitch = currentPitch;

    // Optional Apex-style Aim Assist (only in active play with LOS)
    let slowdownMult = 1.0;
    let assistYawDelta = 0;
    let assistPitchDelta = 0;

    if (this.aimAssist && this.aimAssistStrength > 0 && opponent && player && player.alive && arena) {
      const targets = Array.isArray(opponent) ? opponent : [opponent];
      const pEye = getEyePosition(player);
      let bestErrDeg = Infinity;
      let bestYawErr = 0;
      let bestPitchErr = 0;

      for (let i = 0; i < targets.length; i++) {
        const t = targets[i];
        if (!t || !t.alive) continue;
        const oChest = {
          x: t.pos.x,
          y: t.pos.y + t.currentHeight * 0.64,
          z: t.pos.z,
        };
        const dx = oChest.x - pEye.x;
        const dy = oChest.y - pEye.y;
        const dz = oChest.z - pEye.z;
        const horiz = Math.hypot(dx, dz) || 0.01;
        if (horiz >= 32 || !hasLineOfSight(arena, pEye, oChest)) continue;

        const targetYaw = Math.atan2(-dx, -dz);
        const targetPitch = Math.atan2(dy, horiz);
        const yawErr = wrapAngle(targetYaw - yaw);
        const pitchErr = targetPitch - pitch;
        const angErrDeg = (Math.hypot(yawErr, pitchErr) * 180) / Math.PI;
        if (angErrDeg < bestErrDeg) {
          bestErrDeg = angErrDeg;
          bestYawErr = yawErr;
          bestPitchErr = pitchErr;
        }
      }

      if (bestErrDeg < Infinity) {
        const strength = this.aimAssistStrength;

        // 1. Aim slowdown cone (5.8 degrees); the 75% default keeps the original slowdown
        if (bestErrDeg < 5.8) {
          const factor = 1 - bestErrDeg / 5.8;
          const slowScale = Math.min(1.25, strength / 0.75);
          slowdownMult = 1 - factor * (0.36 + player.adsBlend * 0.14) * slowScale;
        }

        // 2. Rotational assist inside a 12 degree cone, requires stick engagement
        const assistRadiusDeg = 12;
        const stickEngaged = Math.hypot(state.moveForward, state.moveRight) > 0.15 || state.lookMag > 0.05;
        if (stickEngaged && bestErrDeg < assistRadiusDeg) {
          const cone = 1 - bestErrDeg / assistRadiusDeg;
          const eased = Math.pow(strength, 0.78);
          const yawPull = 31.7 * eased * cone * dt;
          const pitchPull = 23.9 * eased * cone * dt;
          assistYawDelta = bestYawErr * Math.min(0.42, yawPull);
          assistPitchDelta = bestPitchErr * Math.min(0.34, pitchPull);
        }
      }
    }

    // Apply configurable response curve (1.0 = Linear, 1.85 = Apex Classic)
    if (state.lookMag > 0.001) {
      const curvedMag = Math.pow(state.lookMag, this.responseCurve);
      // Outer-threshold extra yaw boost for snappy 180° turns
      const extraTurn = state.lookMag > 0.90 ? 1 + ((state.lookMag - 0.90) / 0.10) * 0.48 : 1.0;
      const adsT = player?.adsBlend || 0;
      const scopeScale = SCOPES[normalizeScopeId(player?.weaponScopes?.[player?.weaponId])]?.adsSensScale ?? 1.0;
      const effSens = this.sensitivity * (1 - adsT) + (this.adsSensitivity * scopeScale) * adsT;

      const scaleX = (state.lookX / state.lookMag) * curvedMag;
      const scaleY = (state.lookY / state.lookMag) * curvedMag;

      const baseYawRate = 4.4 * effSens * slowdownMult * extraTurn;
      const basePitchRate = 3.1 * effSens * slowdownMult;

      yaw = wrapAngle(yaw - scaleX * baseYawRate * dt);
      pitch = Math.max(-1.46, Math.min(1.46, pitch - scaleY * basePitchRate * dt));
    }

    yaw = wrapAngle(yaw + assistYawDelta);
    pitch = Math.max(-1.46, Math.min(1.46, pitch + assistPitchDelta));

    return { yaw, pitch };
  }
}
