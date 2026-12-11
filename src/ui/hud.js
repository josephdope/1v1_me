import { HEALTH, SCOPES, WEAPONS, normalizeScopeId } from '../sim/constants.js';
import { getSyncStageLabel } from '../ai/profile.js';
import { buildCareerCoachReport, buildPerformanceAnalysis } from '../ai/telemetry.js';

/**
 * DOM HUD, Crosshair, Floating Damage Numbers, and Post-Round Adaptation UI.
 */
export class HUDController {
  constructor() {
    this.el = {
      scoreYou: document.getElementById('score-you'),
      scoreBot: document.getElementById('score-bot'),
      youScoreLabel: document.getElementById('you-score-label'),
      oppScoreLabel: document.getElementById('opp-score-label'),
      oppStripLabel: document.getElementById('opp-strip-label'),
      opp2StripLabel: document.getElementById('opp2-strip-label'),
      bot1Strip: document.getElementById('bot-hp-strip'),
      bot2Strip: document.getElementById('bot2-hp-strip'),
      roundTitle: document.getElementById('round-title'),
      botGenPill: document.getElementById('bot-gen-pill'),
      botIntentPill: document.getElementById('bot-intent-pill'),
      botShieldBar: document.getElementById('bot-shield-bar'),
      botHpBar: document.getElementById('bot-hp-bar'),
      bot2ShieldBar: document.getElementById('bot2-shield-bar'),
      bot2HpBar: document.getElementById('bot2-hp-bar'),
      teammateVitals: document.getElementById('teammate-vitals'),
      tmName: document.getElementById('tm-name'),
      tmState: document.getElementById('tm-state'),
      tmShieldBar: document.getElementById('tm-shield-bar'),
      tmHpBar: document.getElementById('tm-hp-bar'),
      crosshair: document.getElementById('crosshair'),
      scopeOverlay: document.getElementById('scope-overlay'),
      hitmarker: document.getElementById('hitmarker'),
      actionProgress: document.getElementById('action-progress'),
      actionLabel: document.getElementById('action-label'),
      actionFill: document.getElementById('action-fill'),
      moveTag: document.getElementById('move-tag'),
      speedVal: document.getElementById('speed-val'),
      playerShieldBar: document.getElementById('player-shield-bar'),
      playerHpBar: document.getElementById('player-hp-bar'),
      playerShieldNum: document.getElementById('player-shield-num'),
      playerHpNum: document.getElementById('player-hp-num'),
      playerVitals: document.getElementById('player-vitals'),
      movementReadout: document.getElementById('movement-readout'),
      weaponPanel: document.getElementById('weapon-panel'),
      spectatorBar: document.getElementById('spectator-bar'),
      btnCam0: document.getElementById('btn-cam-0'),
      btnCam1: document.getElementById('btn-cam-1'),
      btnCam2: document.getElementById('btn-cam-2'),
      btnSpecMenu: document.getElementById('btn-spec-menu'),
      btnWatchReplay: document.getElementById('btn-watch-replay'),
      replayBar: document.getElementById('replay-bar'),
      replayBadge: document.getElementById('replay-badge'),
      btnRepPlay: document.getElementById('btn-rep-play'),
      btnRepRestart: document.getElementById('btn-rep-restart'),
      repScrubber: document.getElementById('rep-scrubber'),
      repTime: document.getElementById('rep-time'),
      repSpeedGroup: document.getElementById('rep-speed-group'),
      repZoomGroup: document.getElementById('rep-zoom-group'),
      btnRepCam: document.getElementById('btn-rep-cam'),
      btnRepClose: document.getElementById('btn-rep-close'),
      slot1: document.getElementById('slot-1'),
      slot2: document.getElementById('slot-2'),
      ammoCurr: document.getElementById('ammo-curr'),
      ammoMax: document.getElementById('ammo-max'),
      damageLayer: document.getElementById('damage-layer'),
      overheadLayer: document.getElementById('overhead-layer'),
      dirDmgLayer: document.getElementById('dir-dmg-layer'),
      damageVignette: document.getElementById('damage-vignette'),
      countdown: document.getElementById('countdown-banner'),
      fpsCounter: document.getElementById('fps-counter'),
      pingCounter: document.getElementById('ping-counter'),

      // Overlays
      menuOverlay: document.getElementById('menu-overlay'),
      roundOverlay: document.getElementById('round-overlay'),
      leaderboardOverlay: document.getElementById('leaderboard-overlay'),
      lbTbody: document.getElementById('lb-tbody'),
      inputLbSearch: document.getElementById('input-lb-search'),
      btnCopyBotCode: document.getElementById('btn-copy-bot-code'),
      inputBotCode: document.getElementById('input-bot-code'),
      btnImportBotCode: document.getElementById('btn-import-bot-code'),
      lbFeedback: document.getElementById('lb-feedback'),
      lbCloudStatus: document.getElementById('lb-cloud-status'),
      btnRefreshLb: document.getElementById('btn-refresh-lb'),
      btnOpenLeaderboard: document.getElementById('btn-open-leaderboard'),
      btnRoLeaderboard: document.getElementById('btn-ro-leaderboard'),
      btnCloseLeaderboard: document.getElementById('btn-close-leaderboard'),
      profileOverlay: document.getElementById('profile-overlay'),
      btnOpenProfile: document.getElementById('btn-open-profile'),
      btnRoProfile: document.getElementById('btn-ro-profile'),
      btnCloseProfile: document.getElementById('btn-close-profile'),
      btnCloseProfileBottom: document.getElementById('btn-close-profile-bottom'),
      btnResetCareer: document.getElementById('btn-reset-career'),
      profPlayerName: document.getElementById('prof-player-name'),
      profSubtitle: document.getElementById('prof-subtitle'),
      profArchetype: document.getElementById('prof-archetype'),
      profGrade: document.getElementById('prof-grade'),
      profHeadlineStats: document.getElementById('prof-headline-stats'),
      profTrendText: document.getElementById('prof-trend-text'),
      profRecentChips: document.getElementById('prof-recent-chips'),
      profBreakdowns: document.getElementById('prof-breakdowns'),
      profAimBars: document.getElementById('prof-aim-bars'),
      profMoveBars: document.getElementById('prof-move-bars'),
      profTacBars: document.getElementById('prof-tac-bars'),
      profStrengths: document.getElementById('prof-strengths'),
      profCoachingList: document.getElementById('prof-coaching-list'),
      menuDnaSummary: document.getElementById('menu-dna-summary'),
      btnPlay: document.getElementById('btn-play'),
      btnPlayRange: document.getElementById('btn-play-range'),
      btnNextRound: document.getElementById('btn-next-round'),
      btnOpenMenu: document.getElementById('btn-open-menu'),
      btnResetDna: document.getElementById('btn-reset-dna'),
      selectActiveBot: document.getElementById('select-active-bot'),
      inputNewBotName: document.getElementById('input-new-bot-name'),
      btnRegisterBot: document.getElementById('btn-register-bot'),
      menuSyncStage: document.getElementById('menu-sync-stage'),
      menuSyncRank: document.getElementById('menu-sync-rank'),
      menuSyncFill: document.getElementById('menu-sync-fill'),
      sensSlider: document.getElementById('sens-slider'),
      sensVal: document.getElementById('sens-val'),
      adsSensSlider: document.getElementById('ads-sens-slider'),
      adsSensVal: document.getElementById('ads-sens-val'),
      gpSensSlider: document.getElementById('gp-sens-slider'),
      gpSensVal: document.getElementById('gp-sens-val'),
      gpAdsSensSlider: document.getElementById('gp-ads-sens-slider'),
      gpAdsSensVal: document.getElementById('gp-ads-sens-val'),
      gpDzSlider: document.getElementById('gp-dz-slider'),
      gpDzVal: document.getElementById('gp-dz-val'),
      gpLinear: document.getElementById('gp-linear'),
      gpStatus: document.getElementById('gp-status'),
      gpAimAssist: document.getElementById('gp-aim-assist'),
      fovSlider: document.getElementById('fov-slider'),
      fovVal: document.getElementById('fov-val'),
      crouchModeSelect: document.getElementById('crouch-mode-select'),
      qualitySelect: document.getElementById('quality-select'),
      loadout1: document.getElementById('loadout-1'),
      loadout2: document.getElementById('loadout-2'),
      recoil1Slider: document.getElementById('recoil-1-slider'),
      recoil1Val: document.getElementById('recoil-1-val'),
      recoil2Slider: document.getElementById('recoil-2-slider'),
      recoil2Val: document.getElementById('recoil-2-val'),
      scopePicker1: document.getElementById('scope-picker-1'),
      scopePicker2: document.getElementById('scope-picker-2'),
      practiceSkillSlider: document.getElementById('practice-skill-slider'),
      practiceSkillVal: document.getElementById('practice-skill-val'),
      practiceTierPill: document.getElementById('practice-tier-pill'),
      practiceSkillPreview: document.getElementById('practice-skill-preview'),
      practiceStyleSelect: document.getElementById('practice-style-select'),
      practiceWeaponSelect: document.getElementById('practice-weapon-select'),
      practiceWeapon2Select: document.getElementById('practice-weapon2-select'),
      btnPlayPractice: document.getElementById('btn-play-practice'),
      roPracticeTuner: document.getElementById('ro-practice-tuner'),
      roPracticeSkillSlider: document.getElementById('ro-practice-skill-slider'),
      roPracticeSkillVal: document.getElementById('ro-practice-skill-val'),
      roPracticeSkillPreview: document.getElementById('ro-practice-skill-preview'),
      roPracticeStyleSelect: document.getElementById('ro-practice-style-select'),
      roPracticeWeaponSelect: document.getElementById('ro-practice-weapon-select'),
      roPracticeWeapon2Select: document.getElementById('ro-practice-weapon2-select'),

      // PvP Controls
      pvpStatus: document.getElementById('pvp-status'),
      pvpLobbyControls: document.getElementById('pvp-lobby-controls'),
      pvpInviteRow: document.getElementById('pvp-invite-row'),
      btnModePvp: document.getElementById('btn-mode-pvp'),
      btnModeCoop: document.getElementById('btn-mode-coop'),
      btnModeBotDuel: document.getElementById('btn-mode-botduel'),
      btnHostPvp: document.getElementById('btn-host-pvp'),
      btnJoinPvp: document.getElementById('btn-join-pvp'),
      btnCopyLink: document.getElementById('btn-copy-link'),
      btnLeavePvp: document.getElementById('btn-leave-pvp'),
      inputPlayerName: document.getElementById('input-player-name'),
      inputRoomCode: document.getElementById('input-room-code'),
      inputInviteUrl: document.getElementById('input-invite-url'),

      // Round summary fields
      roSubtitle: document.getElementById('ro-subtitle'),
      roWinner: document.getElementById('ro-winner'),
      roGenBadge: document.getElementById('ro-gen-badge'),
      roStats: document.getElementById('ro-stats'),
      roInsights: document.getElementById('ro-insights'),
      roDnaBars: document.getElementById('ro-dna-bars'),
      roBotColumns: document.getElementById('ro-bot-columns'),
      roCoopScoreboard: document.getElementById('ro-coop-scoreboard'),
      roCoopTbody: document.getElementById('ro-coop-tbody'),
      roPvpPanel: document.getElementById('ro-pvp-panel'),
      roPvpStatus: document.getElementById('ro-pvp-status'),
      roPerfPanel: document.getElementById('ro-perf-panel'),
      roPerfArchetype: document.getElementById('ro-perf-archetype'),
      roPerfGrade: document.getElementById('ro-perf-grade'),
      roPerfAimPills: document.getElementById('ro-perf-aim-pills'),
      roPerfAimList: document.getElementById('ro-perf-aim-list'),
      roPerfMovePills: document.getElementById('ro-perf-move-pills'),
      roPerfMoveList: document.getElementById('ro-perf-move-list'),
      roPerfTacPills: document.getElementById('ro-perf-tac-pills'),
      roPerfTacList: document.getElementById('ro-perf-tac-list'),
      roPerfTip: document.getElementById('ro-perf-tip'),
    };

    this.hitmarkerTimer = 0;
    this.vignetteTimer = 0;
    this._cache = Object.create(null);
    this._fpsFrames = 0;
    this._fpsTime = 0;
    // Overhead health bar pool: slots 0..1 & 3..14 = enemies (14 slots), slot 2 = friendly teammate/Bot A
    this._overheadNodes = [];
    for (let i = 0; i < 15; i++) {
      this._overheadNodes.push(this._createOverheadNode(i === 2));
    }

    // Pooled directional incoming damage arcs (zero allocation per hit, live camera-tracking rotation)
    this._dirDmgPool = [];
    if (this.el.dirDmgLayer) {
      for (let i = 0; i < 6; i++) {
        const el = document.createElement('div');
        el.className = 'dir-dmg-arc hp';
        el.style.display = 'none';
        el.innerHTML =
          '<svg viewBox="0 0 240 240" aria-hidden="true">' +
          '<path d="M 74 26 Q 120 4 166 26 L 157 42 Q 120 24 83 42 Z" />' +
          '<path d="M 111 10 L 120 0 L 129 10 Z" />' +
          '</svg>';
        this.el.dirDmgLayer.appendChild(el);
        this._dirDmgPool.push({
          el,
          active: false,
          srcX: 0,
          srcZ: 0,
          timer: 0,
          maxTimer: 0.62,
          tone: 'hp',
          scale: 1.0,
        });
      }
    }
  }

  _createOverheadNode(isFriendly) {
    const root = document.createElement('div');
    root.className = `oh-bar${isFriendly ? ' friendly' : ''} hidden`;
    const nameEl = document.createElement('div');
    nameEl.className = 'oh-name';
    const tracks = document.createElement('div');
    tracks.className = 'oh-tracks';
    const shTrack = document.createElement('div');
    shTrack.className = 'oh-track';
    const shFill = document.createElement('div');
    shFill.className = 'oh-fill shield';
    shTrack.appendChild(shFill);
    const hpTrack = document.createElement('div');
    hpTrack.className = 'oh-track';
    const hpFill = document.createElement('div');
    hpFill.className = 'oh-fill hp';
    hpTrack.appendChild(hpFill);
    tracks.append(shTrack, hpTrack);
    root.append(nameEl, tracks);
    this.el.overheadLayer?.appendChild(root);
    return { root, nameEl, shFill, hpFill, lastName: '', lastSh: '', lastHp: '', hidden: true };
  }

  updateOverheadBars(entries) {
    for (let i = 0; i < this._overheadNodes.length; i++) {
      const node = this._overheadNodes[i];
      const item = entries[i];
      if (!item || !item.visible || !item.screenPos) {
        if (!node.hidden) {
          node.root.classList.add('hidden');
          node.hidden = true;
        }
        continue;
      }
      if (node.hidden) {
        node.root.classList.remove('hidden');
        node.hidden = false;
      }
      if (node.lastName !== item.label) {
        node.lastName = item.label;
        node.nameEl.textContent = item.label;
      }
      const shPct = `${Math.max(0, Math.round((item.shield / HEALTH.MAX_SHIELD) * 100))}%`;
      if (node.lastSh !== shPct) {
        node.lastSh = shPct;
        node.shFill.style.width = shPct;
      }
      const hpPct = `${Math.max(0, Math.round((item.hp / HEALTH.MAX_HP) * 100))}%`;
      if (node.lastHp !== hpPct) {
        node.lastHp = hpPct;
        node.hpFill.style.width = hpPct;
      }
      const x = Math.round(item.screenPos.x - 38);
      const y = Math.round(item.screenPos.y - 30);
      node.root.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${item.scale.toFixed(2)})`;
      node.root.style.opacity = item.opacity;
    }
  }

  _setText(key, el, val) {
    if (this._cache[key] === val) return;
    this._cache[key] = val;
    el.textContent = val;
  }

  _setWidth(key, el, pctStr) {
    if (this._cache[key] === pctStr) return;
    this._cache[key] = pctStr;
    el.style.width = pctStr;
  }

  _setToggle(key, el, className, state) {
    if (this._cache[key] === state) return;
    this._cache[key] = state;
    el.classList.toggle(className, state);
  }

  updateFps(frameDt) {
    this._fpsFrames += 1;
    this._fpsTime += frameDt;
    if (this._fpsTime >= 0.25) {
      const fps = Math.round(this._fpsFrames / this._fpsTime);
      this._setText('fps', this.el.fpsCounter, `${fps} FPS`);
      this._fpsFrames = 0;
      this._fpsTime = 0;
    }
  }

  updatePing(pingMs, show) {
    this._setToggle('pingHidden', this.el.pingCounter, 'hidden', !show);
    if (show) {
      this._setText('ping', this.el.pingCounter, pingMs !== null ? `${pingMs} ms` : 'P2P');
    }
  }

  updateGamepadStatus(connected, id) {
    const key = connected ? `on:${id}` : 'off';
    if (this._cache.gpStatus === key) return;
    this._cache.gpStatus = key;
    if (connected) {
      const shortId = (id || 'Controller').replace(/\s*\(.*?\)\s*/g, ' ').trim().slice(0, 26);
      this.el.gpStatus.textContent = `Controller: ${shortId || 'Connected'}`;
      this.el.gpStatus.classList.add('connected');
    } else {
      this.el.gpStatus.textContent = 'Controller: Press any button';
      this.el.gpStatus.classList.remove('connected');
    }
  }

  setPvpStatus(text, tone = '') {
    this.el.pvpStatus.textContent = text;
    this.el.pvpStatus.className = `pvp-status ${tone}`.trim();
  }

  setOnlineModeUI(onlineMode) {
    this.el.btnModePvp?.classList.toggle('active', onlineMode === 'pvp');
    this.el.btnModeCoop?.classList.toggle('active', onlineMode === 'coop');
    this.el.btnModeBotDuel?.classList.toggle('active', onlineMode === 'bot_duel');
  }

  setSpectatorHUD(active, camMode = 0, nameA = 'BLUE BOT', nameB = 'RED BOT') {
    this._setToggle('specBar', this.el.spectatorBar, 'hidden', !active);
    this._setToggle('hideCH', this.el.crosshair, 'hidden', active);
    this._setToggle('hideVitals', this.el.playerVitals, 'hidden', active);
    this._setToggle('hideMove', this.el.movementReadout, 'hidden', active);
    this._setToggle('hideWeap', this.el.weaponPanel, 'hidden', active);
    if (active) {
      this._setToggle('cam0', this.el.btnCam0, 'active', camMode === 0);
      this._setToggle('cam1', this.el.btnCam1, 'active', camMode === 1);
      this._setToggle('cam2', this.el.btnCam2, 'active', camMode === 2);
      this._setText('cam1Lbl', this.el.btnCam1, `[2] ${nameA}`);
      this._setText('cam2Lbl', this.el.btnCam2, `[3] ${nameB}`);
    }
  }

  setWatchReplayVisible(visible) {
    this.el.btnWatchReplay?.classList.toggle('hidden', !visible);
  }

  setReplayHUD(active, state = null) {
    this._setToggle('replayBar', this.el.replayBar, 'hidden', !active);
    if (!active || !state) return;

    this._setToggle('specBar', this.el.spectatorBar, 'hidden', true);
    const showPlayerHud = state.camMode === 'player';
    this._setToggle('hideCH', this.el.crosshair, 'hidden', !showPlayerHud);
    this._setToggle('hideVitals', this.el.playerVitals, 'hidden', !showPlayerHud);
    this._setToggle('hideMove', this.el.movementReadout, 'hidden', true);
    this._setToggle('hideWeap', this.el.weaponPanel, 'hidden', !showPlayerHud);
    if (!showPlayerHud && this.el.scopeOverlay) {
      this._setToggle('scHidden', this.el.scopeOverlay, 'hidden', true);
    }

    const dur = Math.max(0.01, state.duration || 0.01);
    const t = Math.max(0, Math.min(dur, state.time || 0));
    const speed = state.speed || 1;
    const zoom = state.zoom || 1;
    const camLabel = state.camMode === 'player'
      ? 'My POV'
      : (state.camMode === 'enemy' ? 'Enemy POV' : 'Arena Cam');

    const speedTxt = speed === 1 ? '1×' : `${speed}×`;
    const zoomTxt = Number.isInteger(zoom) ? `${zoom}×` : `${zoom.toFixed(2).replace(/0$/, '')}×`;
    this._setText('repPlay', this.el.btnRepPlay, state.playing ? '⏸ Pause' : '▶ Play');
    this._setText('repTime', this.el.repTime, `${t.toFixed(1)}s / ${dur.toFixed(1)}s`);
    this._setText(
      'repBadge',
      this.el.replayBadge,
      `🎬 ROUND REPLAY · ${speedTxt} · ${zoomTxt} ZOOM · ${camLabel.toUpperCase()}`
    );
    this._setText('repCam', this.el.btnRepCam, `🎥 Cam: ${camLabel}`);

    if (this.el.repScrubber && !state.skipScrubber) {
      const val = String(Math.round((t / dur) * 1000));
      if (this._cache.repScrub !== val) {
        this._cache.repScrub = val;
        this.el.repScrubber.value = val;
      }
    }

    if (this.el.repSpeedGroup && this._cache.repSpeed !== speed) {
      this._cache.repSpeed = speed;
      for (const btn of this.el.repSpeedGroup.querySelectorAll('.rep-pill')) {
        btn.classList.toggle('active', Math.abs(parseFloat(btn.dataset.speed) - speed) < 0.01);
      }
    }
    if (this.el.repZoomGroup && this._cache.repZoom !== zoom) {
      this._cache.repZoom = zoom;
      for (const btn of this.el.repZoomGroup.querySelectorAll('.rep-pill')) {
        btn.classList.toggle('active', Math.abs(parseFloat(btn.dataset.zoom) - zoom) < 0.05);
      }
    }
  }

  setPvpLobbyState({ inRoom, inviteUrl, connected, friendName = 'FRIEND', onlineMode = 'pvp' }) {
    this.el.pvpLobbyControls.classList.toggle('hidden', inRoom);
    this.el.pvpInviteRow.classList.toggle('hidden', !inRoom);
    this.setOnlineModeUI(onlineMode);
    if (inviteUrl) {
      this.el.inputInviteUrl.value = inviteUrl;
      this.el.inputInviteUrl.classList.remove('hidden');
      this.el.btnCopyLink.classList.remove('hidden');
    } else if (inRoom) {
      this.el.inputInviteUrl.classList.add('hidden');
      this.el.btnCopyLink.classList.add('hidden');
    }
    if (connected) {
      if (onlineMode === 'bot_duel') {
        this.el.btnPlay.textContent = `SPECTATE BOT 1v1 vs ${friendName.toUpperCase()}'S BOT`;
      } else if (onlineMode === 'coop') {
        this.el.btnPlay.textContent = `READY UP · 2v2 CO-OP WITH ${friendName.toUpperCase()}`;
      } else {
        this.el.btnPlay.textContent = `READY UP & FIGHT ${friendName.toUpperCase()}`;
      }
    }
  }

  triggerHitmarker({ isHeadshot, hitShield }) {
    const color = isHeadshot ? '#facc15' : hitShield ? '#38bdf8' : '#fb7185';
    this.el.hitmarker.style.setProperty('--hm-color', color);
    this.el.hitmarker.classList.add('active');
    this.hitmarkerTimer = 0.14;
  }

  clearDirectionalDamage() {
    for (const slot of this._dirDmgPool) {
      slot.active = false;
      slot.timer = 0;
      slot.el.style.display = 'none';
    }
  }

  triggerPlayerDamaged(hitShield, sourcePos = null, playerPos = null, playerYaw = 0, { brokeShield = false, damage = 15 } = {}) {
    this.el.damageVignette.classList.remove('hit-shield', 'hit-hp');
    this.el.damageVignette.classList.add(hitShield ? 'hit-shield' : 'hit-hp');
    this.vignetteTimer = 0.18;

    if (!sourcePos || !playerPos || this._dirDmgPool.length === 0) return;

    const tone = brokeShield ? 'crack' : (hitShield ? 'shield' : 'hp');
    const maxTimer = brokeShield ? 0.78 : (damage >= 35 ? 0.70 : 0.58);
    const scale = brokeShield ? 1.12 : (damage >= 35 ? 1.06 : 0.96);

    // Compute world bearing from player -> attacker so repeated hits from the same direction pulse one crisp arc
    const bearing = Math.atan2(sourcePos.x - playerPos.x, sourcePos.z - playerPos.z);
    let slot = null;
    for (const s of this._dirDmgPool) {
      if (!s.active) continue;
      const sb = Math.atan2(s.srcX - playerPos.x, s.srcZ - playerPos.z);
      let diff = bearing - sb;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      if (Math.abs(diff) < 0.45) { // ~26 deg merge cone
        slot = s;
        break;
      }
    }
    if (!slot) {
      slot = this._dirDmgPool.find((s) => !s.active)
        || this._dirDmgPool.reduce((oldest, cur) => (cur.timer < oldest.timer ? cur : oldest), this._dirDmgPool[0]);
    }

    slot.active = true;
    slot.srcX = sourcePos.x;
    slot.srcZ = sourcePos.z;
    slot.timer = maxTimer;
    slot.maxTimer = maxTimer;
    slot.tone = tone;
    slot.scale = scale;
    slot.el.className = `dir-dmg-arc ${tone}`;
    slot.el.style.display = 'block';
    this._positionDirectionalArc(slot, playerPos, playerYaw);
  }

  _positionDirectionalArc(slot, playerPos, playerYaw) {
    const dx = slot.srcX - playerPos.x;
    const dz = slot.srcZ - playerPos.z;
    // Forward = (-sin yaw, -cos yaw), Right = (cos yaw, -sin yaw)
    const fwdX = -Math.sin(playerYaw);
    const fwdZ = -Math.cos(playerYaw);
    const rightX = Math.cos(playerYaw);
    const rightZ = -Math.sin(playerYaw);
    const localFwd = dx * fwdX + dz * fwdZ;
    const localRight = dx * rightX + dz * rightZ;
    // 0 deg = straight ahead (top), +90 = right, 180 = behind (bottom), -90 = left
    const angleDeg = (Math.atan2(localRight, localFwd) * 180) / Math.PI;
    const frac = Math.max(0, Math.min(1, slot.timer / slot.maxTimer));
    const popScale = slot.scale * (1 + Math.max(0, frac - 0.75) * 0.45);
    slot.el.style.opacity = (Math.pow(frac, 0.72)).toFixed(3);
    slot.el.style.transform = `rotate(${angleDeg.toFixed(1)}deg) scale(${popScale.toFixed(3)})`;
  }

  spawnDamageNumber(screenPos, amount, { isHeadshot, hitShield }) {
    if (!screenPos) return;
    const node = document.createElement('div');
    node.className = `dmg-num ${isHeadshot ? 'head' : hitShield ? 'shield' : 'hp'}`;
    node.textContent = `${amount}${isHeadshot ? '!' : ''}`;
    node.style.left = `${screenPos.x + (Math.random() - 0.5) * 26}px`;
    node.style.top = `${screenPos.y - 12 + (Math.random() - 0.5) * 14}px`;
    this.el.damageLayer.appendChild(node);
    setTimeout(() => node.remove(), 660);
  }

  update(player, enemiesOrBot, profile, roundNumber, botIntent, dt, pvpInfo = null, teammate = null, arenaName = 'FIRING RANGE', liveYaw = null) {
    // Hitmarker & vignette fade
    if (this.hitmarkerTimer > 0) {
      this.hitmarkerTimer -= dt;
      if (this.hitmarkerTimer <= 0) this.el.hitmarker.classList.remove('active');
    }
    if (this.vignetteTimer > 0) {
      this.vignetteTimer -= dt;
      if (this.vignetteTimer <= 0) this.el.damageVignette.classList.remove('hit-shield', 'hit-hp');
    }

    // Update live directional incoming hit indicators (track live camera rotation!)
    const yawForDir = liveYaw !== null ? liveYaw : player.yaw;
    const isSpec = Boolean(pvpInfo && pvpInfo.active && pvpInfo.onlineMode === 'bot_duel');
    for (const slot of this._dirDmgPool) {
      if (!slot.active) continue;
      slot.timer -= dt;
      if (slot.timer <= 0 || !player.alive || isSpec) {
        slot.active = false;
        slot.el.style.display = 'none';
      } else {
        this._positionDirectionalArc(slot, player.pos, yawForDir);
      }
    }

    const enemies = Array.isArray(enemiesOrBot) ? enemiesOrBot : [enemiesOrBot];
    const bot1 = enemies[0];
    const bot2 = enemies[1] || null;

    // Scoreboard & Mode labels (dirty-checked to avoid unnecessary DOM layout writes)
    this._setToggle('bot1Hidden', this.el.bot1Strip, 'hidden', Boolean(pvpInfo && pvpInfo.active && pvpInfo.onlineMode === 'range'));
    if (pvpInfo && pvpInfo.active && pvpInfo.onlineMode === 'range') {
      const accText = pvpInfo.shotsFired > 0 ? `${Math.round((pvpInfo.shotsHit / pvpInfo.shotsFired) * 100)}%` : '—';
      this._setText('youLbl', this.el.youScoreLabel, 'ELIMS');
      this._setText('scoreYou', this.el.scoreYou, String(pvpInfo.elims || 0));
      this._setText('scoreBot', this.el.scoreBot, accText);
      this._setText('oppLbl', this.el.oppScoreLabel, 'ACC');
      this._setToggle('bot2Hidden', this.el.bot2Strip, 'hidden', true);
      this._setText('roundTitle', this.el.roundTitle, `FIRING RANGE · ${pvpInfo.damageDealt || 0} DMG`);
      this._setText('botGen', this.el.botGenPill, `HITS ${pvpInfo.shotsHit || 0}/${pvpInfo.shotsFired || 0} · HS ${pvpInfo.headshots || 0}`);
      this._setText('botIntent', this.el.botIntentPill, 'PRESS ESC / START TO TUNE SENS, SCOPES & RECOIL');
    } else if (pvpInfo && pvpInfo.active && pvpInfo.onlineMode === 'bot_duel') {
      const b1Name = (pvpInfo.botNames?.[0] || 'BLUE BOT').toUpperCase();
      const b2Name = (pvpInfo.botNames?.[1] || 'RED BOT').toUpperCase();
      this._setText('youLbl', this.el.youScoreLabel, b1Name);
      this._setText('scoreYou', this.el.scoreYou, String(pvpInfo.myWins));
      this._setText('scoreBot', this.el.scoreBot, String(pvpInfo.friendWins));
      this._setText('oppLbl', this.el.oppScoreLabel, b2Name);
      this._setText('oppStripLbl', this.el.oppStripLabel, bot1?.alive ? `${b1Name} (BLUE)` : `${b1Name} · DOWN`);
      this._setText('opp2StripLbl', this.el.opp2StripLabel, bot2?.alive ? `${b2Name} (RED)` : `${b2Name} · DOWN`);
      this._setToggle('bot2Hidden', this.el.bot2Strip, 'hidden', false);
      this._setText('roundTitle', this.el.roundTitle, `BOT 1v1 R${pvpInfo.round} · ${arenaName}`);
      this._setText('botGen', this.el.botGenPill, pvpInfo.roomCode ? `SPECTATE · ${pvpInfo.roomCode}` : 'ECHO BOT ARENA');
      this._setText('botIntent', this.el.botIntentPill, pvpInfo.statusText);
    } else if (pvpInfo && pvpInfo.active && pvpInfo.onlineMode === 'coop') {
      const b1Name = (pvpInfo.botNames?.[0] || 'ECHO 1').toUpperCase();
      const b2Name = (pvpInfo.botNames?.[1] || 'ECHO 2').toUpperCase();
      this._setText('youLbl', this.el.youScoreLabel, 'TEAM');
      this._setText('scoreYou', this.el.scoreYou, String(pvpInfo.myWins));
      this._setText('scoreBot', this.el.scoreBot, String(pvpInfo.friendWins));
      this._setText('oppLbl', this.el.oppScoreLabel, 'ECHOES');
      this._setText('oppStripLbl', this.el.oppStripLabel, bot1?.alive ? b1Name : `${b1Name} · DOWN`);
      this._setText('opp2StripLbl', this.el.opp2StripLabel, bot2?.alive ? b2Name : `${b2Name} · DOWN`);
      this._setToggle('bot2Hidden', this.el.bot2Strip, 'hidden', false);
      this._setText('roundTitle', this.el.roundTitle, `CO-OP R${pvpInfo.round} · ${arenaName}`);
      this._setText('botGen', this.el.botGenPill, `2v2 CO-OP · ${pvpInfo.roomCode}`);
      this._setText('botIntent', this.el.botIntentPill, pvpInfo.statusText);
    } else if (pvpInfo && pvpInfo.active && pvpInfo.onlineMode === 'practice') {
      const oppName = (pvpInfo.friendName || 'PRACTICE BOT').toUpperCase();
      this._setText('youLbl', this.el.youScoreLabel, 'YOU');
      this._setText('scoreYou', this.el.scoreYou, String(pvpInfo.myWins));
      this._setText('scoreBot', this.el.scoreBot, String(pvpInfo.friendWins));
      this._setText('oppLbl', this.el.oppScoreLabel, oppName);
      this._setText('oppStripLbl', this.el.oppStripLabel, `${oppName} · ${pvpInfo.skillPct}%`);
      this._setToggle('bot2Hidden', this.el.bot2Strip, 'hidden', true);
      this._setText('roundTitle', this.el.roundTitle, `PRACTICE R${pvpInfo.round} · ${arenaName}`);
      const styleTag = pvpInfo.styleShort && pvpInfo.styleShort !== 'BALANCED' ? ` · ${pvpInfo.styleShort}` : '';
      this._setText('botGen', this.el.botGenPill, `PRACTICE${styleTag} · ${pvpInfo.tierLabel} (${pvpInfo.skillPct}%)`);
      this._setText('botIntent', this.el.botIntentPill, `STATE: ${botIntent}`);
    } else if (pvpInfo && pvpInfo.active && pvpInfo.onlineMode === 'challenger') {
      const oppName = (pvpInfo.friendName || 'CHALLENGER').toUpperCase();
      this._setText('youLbl', this.el.youScoreLabel, 'YOU');
      this._setText('scoreYou', this.el.scoreYou, String(pvpInfo.myWins));
      this._setText('scoreBot', this.el.scoreBot, String(pvpInfo.friendWins));
      this._setText('oppLbl', this.el.oppScoreLabel, oppName);
      this._setText('oppStripLbl', this.el.oppStripLabel, `${oppName} · #${pvpInfo.rank || '?'}`);
      this._setToggle('bot2Hidden', this.el.bot2Strip, 'hidden', true);
      this._setText('roundTitle', this.el.roundTitle, `CHALLENGE R${pvpInfo.round} · ${arenaName}`);
      this._setText('botGen', this.el.botGenPill, `LADDER #${pvpInfo.rank || '?'} · ${oppName}`);
      this._setText('botIntent', this.el.botIntentPill, `STATE: ${botIntent}`);
    } else if (pvpInfo && pvpInfo.active) {
      const myLbl = (pvpInfo.myName || 'YOU').toUpperCase();
      const friendLbl = (pvpInfo.friendName || 'FRIEND').toUpperCase();
      this._setText('youLbl', this.el.youScoreLabel, myLbl);
      this._setText('scoreYou', this.el.scoreYou, String(pvpInfo.myWins));
      this._setText('scoreBot', this.el.scoreBot, String(pvpInfo.friendWins));
      this._setText('oppLbl', this.el.oppScoreLabel, friendLbl);
      this._setText('oppStripLbl', this.el.oppStripLabel, friendLbl);
      this._setToggle('bot2Hidden', this.el.bot2Strip, 'hidden', true);
      this._setText('roundTitle', this.el.roundTitle, `DUEL R${pvpInfo.round} · ${arenaName}`);
      this._setText('botGen', this.el.botGenPill, `LIVE 1v1 · ${pvpInfo.roomCode}`);
      this._setText('botIntent', this.el.botIntentPill, pvpInfo.statusText);
    } else {
      const bName = (profile.botName || 'ECHO BOT').toUpperCase();
      const syncPct = Math.round((profile.syncLevel || 0) * 100);
      const stage = getSyncStageLabel(profile.syncLevel || 0);
      this._setText('youLbl', this.el.youScoreLabel, 'YOU');
      this._setText('scoreYou', this.el.scoreYou, String(profile.playerWins));
      this._setText('scoreBot', this.el.scoreBot, String(profile.botWins));
      this._setText('oppLbl', this.el.oppScoreLabel, bName);
      this._setText('oppStripLbl', this.el.oppStripLabel, `${bName} · ${syncPct}%`);
      this._setToggle('bot2Hidden', this.el.bot2Strip, 'hidden', true);
      this._setText('roundTitle', this.el.roundTitle, `TRAIN R${roundNumber} · ${arenaName}`);
      this._setText('botGen', this.el.botGenPill, `${bName} · ${syncPct}% ${stage}`);
      this._setText('botIntent', this.el.botIntentPill, `STATE: ${botIntent}`);
    }

    // Enemy HP strips
    if (bot1) {
      this._setWidth('botShield', this.el.botShieldBar, `${Math.max(0, Math.round((bot1.shield / HEALTH.MAX_SHIELD) * 100))}%`);
      this._setWidth('botHp', this.el.botHpBar, `${Math.max(0, Math.round((bot1.hp / HEALTH.MAX_HP) * 100))}%`);
    }
    if (bot2) {
      this._setWidth('bot2Shield', this.el.bot2ShieldBar, `${Math.max(0, Math.round((bot2.shield / HEALTH.MAX_SHIELD) * 100))}%`);
      this._setWidth('bot2Hp', this.el.bot2HpBar, `${Math.max(0, Math.round((bot2.hp / HEALTH.MAX_HP) * 100))}%`);
    }

    // Teammate Vitals (2v2 Co-op only)
    const showTm = Boolean(teammate && pvpInfo && pvpInfo.active && pvpInfo.onlineMode === 'coop');
    this._setToggle('tmHidden', this.el.teammateVitals, 'hidden', !showTm);
    if (showTm) {
      this._setText('tmName', this.el.tmName, (pvpInfo.friendName || 'TEAMMATE').toUpperCase());
      this._setText('tmState', this.el.tmState, teammate.alive ? 'ALIVE' : 'DOWN');
      this._setToggle('tmDown', this.el.tmState, 'down', !teammate.alive);
      this._setWidth('tmShield', this.el.tmShieldBar, `${Math.max(0, Math.round((teammate.shield / HEALTH.MAX_SHIELD) * 100))}%`);
      this._setWidth('tmHp', this.el.tmHpBar, `${Math.max(0, Math.round((teammate.hp / HEALTH.MAX_HP) * 100))}%`);
    }

    // Player Vitals
    this._setWidth('pShield', this.el.playerShieldBar, `${Math.max(0, Math.round((player.shield / HEALTH.MAX_SHIELD) * 100))}%`);
    this._setWidth('pHp', this.el.playerHpBar, `${Math.max(0, Math.round((player.hp / HEALTH.MAX_HP) * 100))}%`);
    this._setText('pShieldNum', this.el.playerShieldNum, String(Math.ceil(player.shield)));
    this._setText('pHpNum', this.el.playerHpNum, String(Math.ceil(player.hp)));

    // Weapon & Ammo (reflects player's chosen 2-gun loadout)
    const w = WEAPONS[player.weaponId] || WEAPONS.viper9;
    const w1 = WEAPONS[player.loadout?.[0]] || WEAPONS.viper9;
    const w2 = WEAPONS[player.loadout?.[1]] || WEAPONS.pulse30;
    this._setToggle('slot1Act', this.el.slot1, 'active', player.activeSlot === 0);
    this._setToggle('slot2Act', this.el.slot2, 'active', player.activeSlot === 1);
    const sc1 = normalizeScopeId(player.weaponScopes?.[w1.id]);
    const sc2 = normalizeScopeId(player.weaponScopes?.[w2.id]);
    const s1Key = `1 ${w1.shortName} ${sc1}`;
    if (this._cache.slot1Txt !== s1Key) {
      this._cache.slot1Txt = s1Key;
      this.el.slot1.innerHTML = `<span>1</span> ${w1.shortName} <small style="opacity:0.72;margin-left:3px;">${sc1}</small>`;
    }
    const s2Key = `2 ${w2.shortName} ${sc2}`;
    if (this._cache.slot2Txt !== s2Key) {
      this._cache.slot2Txt = s2Key;
      this.el.slot2.innerHTML = `<span>2</span> ${w2.shortName} <small style="opacity:0.72;margin-left:3px;">${sc2}</small>`;
    }
    this._setText('ammoCurr', this.el.ammoCurr, String(player.ammo?.[player.weaponId] ?? 0));
    this._setText('ammoMax', this.el.ammoMax, String(w.magSize));

    // Apex-Style HCOG Optic Overlay (2x Bruiser / 3x Ranger when ADS; 1x stays fully open)
    const activeScope = normalizeScopeId(player.weaponScopes?.[player.weaponId]);
    const showScope = player.alive && player.adsBlend > 0.35 && (activeScope === '2x' || activeScope === '3x');
    if (this.el.scopeOverlay) {
      this._setToggle('scHidden', this.el.scopeOverlay, 'hidden', !showScope);
      if (showScope) {
        const cls = `scope-${activeScope}`;
        if (this._cache.scCls !== cls) {
          this._cache.scCls = cls;
          this.el.scopeOverlay.className = cls;
        }
        const op = String(Math.round(Math.min(1, (player.adsBlend - 0.35) / 0.45) * 100) / 100);
        if (this._cache.scOp !== op) {
          this._cache.scOp = op;
          this.el.scopeOverlay.style.opacity = op;
        }
      }
    }
    this._setToggle('chHcog', this.el.crosshair, 'ch-ads-hcog', showScope && player.adsBlend > 0.58);

    // Dynamic Crosshair Spread (reflects shotgun width + ADS Precision Choke!)
    let gap;
    if (w.pellets > 1) {
      const baseShotgunGap = 24 - player.adsBlend * 3;
      gap = baseShotgunGap - (player.chokeCharge || 0) * 14 + player.recoilKick * 8;
    } else {
      gap = 10 - player.adsBlend * 6.5 + player.recoilKick * 5;
    }
    if (!player.grounded) gap += 7;
    const gapKey = `${Math.max(3, Math.round(gap * 2) / 2)}px`;
    if (this._cache.chGap !== gapKey) {
      this._cache.chGap = gapKey;
      this.el.crosshair.style.setProperty('--gap', gapKey);
    }
    const chOp = player.adsBlend > 0.75 ? '0.88' : '0.95';
    if (this._cache.chOp !== chOp) {
      this._cache.chOp = chOp;
      this.el.crosshair.style.opacity = chOp;
    }

    // Action progress (Reload / Shield Cell)
    if (player.healingTimer > 0) {
      this._setToggle('actHidden', this.el.actionProgress, 'hidden', false);
      this._setText('actLabel', this.el.actionLabel, `SHIELD CELL (+${HEALTH.CELL_AMOUNT})`);
      const frac = 1 - player.healingTimer / HEALTH.CELL_DURATION;
      this._setWidth('actFill', this.el.actionFill, `${Math.min(100, Math.round(frac * 100))}%`);
    } else if (player.reloadTimer > 0) {
      this._setToggle('actHidden', this.el.actionProgress, 'hidden', false);
      this._setText('actLabel', this.el.actionLabel, 'RELOADING');
      const frac = 1 - player.reloadTimer / w.reloadTime;
      this._setWidth('actFill', this.el.actionFill, `${Math.min(100, Math.round(frac * 100))}%`);
    } else {
      this._setToggle('actHidden', this.el.actionProgress, 'hidden', true);
    }

    // Speedometer & Movement Tech badge
    const speed = Math.hypot(player.vel.x, player.vel.z);
    this._setText('speed', this.el.speedVal, speed.toFixed(1));
    const showTag = player.lastMoveTagTimer > 0 && Boolean(player.lastMoveTag);
    if (showTag) {
      this._setText('moveTagTxt', this.el.moveTag, player.lastMoveTag);
    }
    this._setToggle('moveTagHidden', this.el.moveTag, 'hidden', !showTag);
  }

  setCountdown(text) {
    if (!text) {
      this.el.countdown.classList.add('hidden');
    } else {
      this.el.countdown.textContent = text;
      this.el.countdown.classList.remove('hidden');
    }
  }

  showMenu(profile, isPaused = false, pvpInfo = null, rosterInfo = null) {
    this.el.roundOverlay.classList.add('hidden');
    this.el.menuOverlay.classList.remove('hidden');
    const bName = (profile.botName || 'ECHO BOT').toUpperCase();
    const syncPct = Math.round((profile.syncLevel || 0) * 100);
    const stage = getSyncStageLabel(profile.syncLevel || 0);

    if (pvpInfo && pvpInfo.connected) {
      const opp = (pvpInfo.friendName || 'FRIEND').toUpperCase();
      if (pvpInfo.onlineMode === 'bot_duel') {
        this.el.btnPlay.textContent = isPaused ? 'RESUME BOT 1v1 SPECTATE' : `SPECTATE BOT 1v1 vs ${opp}'S BOT`;
      } else if (pvpInfo.onlineMode === 'coop') {
        this.el.btnPlay.textContent = isPaused ? 'RESUME 2v2 CO-OP' : `READY UP · 2v2 CO-OP WITH ${opp}`;
      } else {
        this.el.btnPlay.textContent = isPaused ? `RESUME 1v1 vs ${opp}` : `READY UP & FIGHT ${opp}`;
      }
    } else if (isPaused && rosterInfo?.inRange) {
      this.el.btnPlay.textContent = 'RESUME FIRING RANGE';
    } else if (isPaused && rosterInfo?.practiceLabel) {
      this.el.btnPlay.textContent = `RESUME PRACTICE 1v1 (${rosterInfo.practiceLabel})`;
    } else if (isPaused && rosterInfo?.challengerName) {
      this.el.btnPlay.textContent = `RESUME 1v1 vs ${rosterInfo.challengerName}`;
    } else {
      this.el.btnPlay.textContent = isPaused
        ? 'RESUME TRAINING DUEL'
        : `TRAIN ${bName} 1v1 (ROUND ${profile.roundsLearned + 1})`;
    }

    if (rosterInfo && this.el.selectActiveBot) {
      const bots = rosterInfo.bots || [];
      this.el.selectActiveBot.textContent = '';
      for (const b of bots) {
        const opt = document.createElement('option');
        opt.value = b.id;
        const pct = Math.round((b.syncLevel || 0) * 100);
        opt.textContent = `${b.botName} (${pct}% ${getSyncStageLabel(b.syncLevel || 0)} · R${b.roundsLearned})`;
        if (b.id === profile.id) opt.selected = true;
        this.el.selectActiveBot.appendChild(opt);
      }
      if (this.el.menuSyncStage) this.el.menuSyncStage.textContent = `${stage} · ${syncPct}% SYNCED TO YOU`;
      if (this.el.menuSyncRank) this.el.menuSyncRank.textContent = rosterInfo.rank ? `Leaderboard #${rosterInfo.rank}` : 'Unranked';
      if (this.el.menuSyncFill) this.el.menuSyncFill.style.width = `${Math.max(2, syncPct)}%`;
    }

    if (this.el.btnPlayRange) {
      this.el.btnPlayRange.textContent = (isPaused && rosterInfo?.inRange)
        ? 'Exit Range → Train Bot'
        : '🌴 Firing Range';
    }

    const clips = (profile.strafeClips || []).length;
    this.el.menuDnaSummary.innerHTML =
      `<strong>Trained:</strong> ${profile.roundsLearned} round${profile.roundsLearned === 1 ? '' : 's'} · ${clips} cloned strafe clip${clips === 1 ? '' : 's'} · ` +
      `<strong>1v1 Record:</strong> You ${profile.playerWins} – ${profile.botWins} ${bName}`;
  }

  hideOverlays() {
    this.el.menuOverlay.classList.add('hidden');
    this.el.roundOverlay.classList.add('hidden');
    this.el.leaderboardOverlay?.classList.add('hidden');
    this.el.profileOverlay?.classList.add('hidden');
  }

  hideCareerProfile() {
    this.el.profileOverlay?.classList.add('hidden');
  }

  showCareerProfile(career, playerName = 'PLAYER') {
    if (!this.el.profileOverlay) return;
    const report = buildCareerCoachReport(career);
    this.el.profileOverlay.classList.remove('hidden');

    if (this.el.profPlayerName) this.el.profPlayerName.textContent = (playerName || 'PLAYER').toUpperCase();
    if (this.el.profSubtitle) {
      const mins = Math.round((career?.totalDurationSec || 0) / 60);
      this.el.profSubtitle.textContent = report.hasData
        ? `LIFETIME CAREER · ${report.roundsPlayed} ROUND${report.roundsPlayed === 1 ? '' : 'S'} · ${mins} MIN IN ARENA`
        : 'LIFETIME STATISTICS · TENDENCIES · PERSONAL COACHING';
    }
    if (this.el.profArchetype) this.el.profArchetype.textContent = report.archetype;
    if (this.el.profGrade) {
      this.el.profGrade.textContent = report.hasData ? `${report.grade} · ${report.gradeScore}` : '—';
      this.el.profGrade.className = report.hasData ? `perf-grade grade-${report.grade}` : 'perf-grade';
    }

    if (this.el.profHeadlineStats) {
      this.el.profHeadlineStats.textContent = '';
      for (const s of report.headlineStats) {
        const chip = document.createElement('div');
        chip.className = 'stat-chip';
        const v = document.createElement('div');
        v.className = 's-val';
        v.textContent = s.val;
        const l = document.createElement('div');
        l.className = 's-lbl';
        l.textContent = s.lbl;
        chip.append(v, l);
        this.el.profHeadlineStats.appendChild(chip);
      }
    }

    if (this.el.profTrendText) this.el.profTrendText.textContent = report.trendText;
    if (this.el.profRecentChips) {
      this.el.profRecentChips.textContent = '';
      for (const r of report.recentRounds) {
        const span = document.createElement('span');
        span.className = `form-chip ${r.won ? 'win' : 'loss'}`;
        span.title = `${r.won ? 'Win' : 'Loss'} (${r.grade} · ${r.dmg} dmg${r.accPct !== null ? ` · ${r.accPct}% acc` : ''}${r.opponent ? ` vs ${r.opponent}` : ''})`;
        span.textContent = `${r.won ? 'W' : 'L'} ${r.grade}`;
        this.el.profRecentChips.appendChild(span);
      }
    }

    if (this.el.profBreakdowns) {
      this.el.profBreakdowns.textContent = '';
      const hasAny = report.modeSummary.length > 0 || report.weaponSummary.length > 0;
      this.el.profBreakdowns.classList.toggle('hidden', !hasAny);
      for (const m of report.modeSummary) {
        const pill = document.createElement('span');
        pill.className = 'prof-mini-pill';
        const b = document.createElement('strong');
        b.textContent = `${m.label}: `;
        pill.append(b, `${m.wins}W–${m.losses}L`);
        this.el.profBreakdowns.appendChild(pill);
      }
      for (const w of report.weaponSummary) {
        const pill = document.createElement('span');
        pill.className = 'prof-mini-pill';
        const b = document.createElement('strong');
        b.textContent = `${w.name}: `;
        pill.append(b, `${w.rounds}r · ${w.winPct}% W · ${w.avgDmg} dmg`);
        this.el.profBreakdowns.appendChild(pill);
      }
    }

    const renderBars = (container, rows) => {
      if (!container) return;
      container.textContent = '';
      if (!rows || rows.length === 0) {
        const p = document.createElement('div');
        p.style.fontSize = '12px';
        p.style.color = '#94a3b8';
        p.textContent = 'No lifetime data yet.';
        container.appendChild(p);
        return;
      }
      for (const r of rows) {
        const row = document.createElement('div');
        row.className = 'dna-row';
        const meta = document.createElement('div');
        meta.className = 'dna-meta';
        const s1 = document.createElement('span');
        s1.textContent = r.label;
        const s2 = document.createElement('span');
        s2.textContent = r.val;
        meta.append(s1, s2);
        const track = document.createElement('div');
        track.className = 'dna-track';
        const fill = document.createElement('div');
        fill.className = 'dna-fill';
        fill.style.width = `${Math.max(2, Math.min(100, r.pct || 0))}%`;
        track.appendChild(fill);
        row.append(meta, track);
        container.appendChild(row);
      }
    };

    renderBars(this.el.profAimBars, report.tendencyBars.aim);
    renderBars(this.el.profMoveBars, report.tendencyBars.movement);
    renderBars(this.el.profTacBars, report.tendencyBars.tactics);

    if (this.el.profStrengths) {
      this.el.profStrengths.textContent = '';
      for (const line of report.strengths) {
        const li = document.createElement('li');
        li.textContent = line;
        this.el.profStrengths.appendChild(li);
      }
    }

    if (this.el.profCoachingList) {
      this.el.profCoachingList.textContent = '';
      for (const item of report.coachingPlan) {
        const card = document.createElement('div');
        card.className = 'coach-item';
        const head = document.createElement('div');
        head.className = 'coach-item-head';
        const tag = document.createElement('span');
        tag.className = `coach-tag tag-${item.tag}`;
        tag.textContent = item.tag;
        const title = document.createElement('span');
        title.className = 'coach-title';
        title.textContent = item.title;
        head.append(tag, title);
        const det = document.createElement('div');
        det.className = 'coach-detail';
        det.textContent = item.detail;
        card.append(head, det);
        this.el.profCoachingList.appendChild(card);
      }
    }
  }

  setLeaderboardCloudStatus(text, tone = '') {
    if (!this.el.lbCloudStatus) return;
    this.el.lbCloudStatus.textContent = text;
    this.el.lbCloudStatus.className = tone ? `lb-cloud-pill ${tone}` : 'lb-cloud-pill';
  }

  setLeaderboardFeedback(text, isError = false) {
    if (!this.el.lbFeedback) return;
    if (!text) {
      this.el.lbFeedback.classList.add('hidden');
      return;
    }
    this.el.lbFeedback.textContent = text;
    this.el.lbFeedback.classList.toggle('error', isError);
    this.el.lbFeedback.classList.remove('hidden');
  }

  showLeaderboard(rankedList, activeBotId, callbacks, searchQuery = '') {
    if (!this.el.leaderboardOverlay || !this.el.lbTbody) return;
    this.el.leaderboardOverlay.classList.remove('hidden');
    this.el.lbTbody.textContent = '';

    const q = String(searchQuery || '').trim().toLowerCase();
    const filtered = q
      ? rankedList.filter((e) =>
          e.name.toLowerCase().includes(q) ||
          (e.owner || '').toLowerCase().includes(q) ||
          (e.weaponShort || '').toLowerCase().includes(q) ||
          (e.source || '').toLowerCase().includes(q)
        )
      : rankedList;

    if (filtered.length === 0) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 10;
      td.style.textAlign = 'center';
      td.style.padding = '18px';
      td.style.color = '#94a3b8';
      td.textContent = `No Echo Bots matched "${searchQuery}". Try another name or paste an ECHO1:... Bot Code above!`;
      tr.appendChild(td);
      this.el.lbTbody.appendChild(tr);
      return filtered;
    }

    for (const entry of filtered) {
      const isActive = entry.id === activeBotId;
      const tr = document.createElement('tr');
      tr.className = entry.source === 'you'
        ? `team-humans${isActive ? ' is-you' : ''}`
        : (entry.source === 'friend' ? 'team-humans' : 'team-bots');

      const tdRank = document.createElement('td');
      tdRank.textContent = `#${entry.rank}`;
      if (entry.rank <= 3) tdRank.className = `lb-rank-${entry.rank}`;

      const tdName = document.createElement('td');
      tdName.textContent = entry.name;
      const pill = document.createElement('span');
      pill.className = `src-pill ${entry.source}`;
      pill.textContent = entry.source === 'you'
        ? (isActive ? 'ACTIVE' : 'YOURS')
        : entry.source === 'friend'
          ? 'FRIEND'
          : entry.source === 'global'
            ? 'GLOBAL'
            : 'RIVAL';
      tdName.appendChild(pill);
      if (entry.owner && entry.source !== 'rival') {
        const sub = document.createElement('span');
        sub.className = 'lb-owner';
        sub.textContent = `by ${entry.owner}`;
        tdName.appendChild(sub);
      }

      const tdSync = document.createElement('td');
      tdSync.textContent = `${entry.syncPct}%`;

      const tdWin = document.createElement('td');
      tdWin.className = 'lb-win-pct';
      tdWin.textContent = `${entry.winProbPct}%`;

      const tdPwr = document.createElement('td');
      tdPwr.textContent = String(entry.compositeRating);

      const tdTrack = document.createElement('td');
      tdTrack.textContent = `${entry.trackPct}%`;

      const tdReact = document.createElement('td');
      tdReact.textContent = `${entry.reactionMs}ms`;

      const tdGun = document.createElement('td');
      tdGun.textContent = entry.weaponShort;

      const tdRec = document.createElement('td');
      tdRec.textContent = `${entry.duelWins || 0}-${entry.duelLosses || 0}`;

      const tdAct = document.createElement('td');
      const wrap = document.createElement('div');
      wrap.className = 'lb-actions';

      // Every bot on the leaderboard can be challenged 1v1 by YOU...
      const fightBtn = document.createElement('button');
      fightBtn.type = 'button';
      fightBtn.className = 'lb-fight-btn';
      fightBtn.textContent = 'Fight 1v1';
      fightBtn.title = `Play 1v1 yourself against ${entry.name}`;
      fightBtn.addEventListener('click', () => callbacks.onFightBot(entry.id));
      wrap.appendChild(fightBtn);

      // ...AND every bot on the leaderboard can be fought by your ACTIVE Echo Bot in live Spectator 1v1!
      const watchBtn = document.createElement('button');
      watchBtn.type = 'button';
      watchBtn.className = 'lb-watch-btn';
      watchBtn.textContent = isActive ? 'Mirror 1v1' : 'Watch Bot 1v1';
      watchBtn.title = isActive
        ? `Watch your active bot (${entry.name}) fight a mirror clone of itself`
        : `Watch your active Echo Bot fight ${entry.name} live 1v1`;
      watchBtn.addEventListener('click', () => callbacks.onWatchBot(entry.id));
      wrap.appendChild(watchBtn);

      if (!isActive && entry.source === 'you') {
        const trainBtn = document.createElement('button');
        trainBtn.type = 'button';
        trainBtn.className = 'lb-train-btn';
        trainBtn.textContent = 'Train';
        trainBtn.title = `Switch ${entry.name} to your active bot for training`;
        trainBtn.addEventListener('click', () => callbacks.onSelectTrainBot(entry.id));
        wrap.appendChild(trainBtn);
      }
      tdAct.appendChild(wrap);

      tr.append(tdRank, tdName, tdSync, tdWin, tdPwr, tdTrack, tdReact, tdGun, tdRec, tdAct);
      this.el.lbTbody.appendChild(tr);
    }
    return filtered;
  }

  renderPerformanceAnalysis(metrics, playerWon) {
    if (!this.el.roPerfPanel) return;
    if (!metrics) {
      this.el.roPerfPanel.classList.add('hidden');
      return;
    }
    const analysis = buildPerformanceAnalysis(metrics, playerWon);
    this.el.roPerfPanel.classList.remove('hidden');
    if (this.el.roPerfArchetype) this.el.roPerfArchetype.textContent = analysis.archetype;
    if (this.el.roPerfGrade) {
      this.el.roPerfGrade.textContent = `${analysis.grade} · ${analysis.gradeScore}`;
      this.el.roPerfGrade.className = `perf-grade grade-${analysis.grade}`;
    }

    const fillSection = (pillsEl, listEl, section) => {
      if (pillsEl) {
        pillsEl.textContent = '';
        for (const text of section.pills) {
          const span = document.createElement('span');
          span.className = 'perf-pill';
          span.textContent = text;
          pillsEl.appendChild(span);
        }
      }
      if (listEl) {
        listEl.textContent = '';
        for (const text of section.bullets) {
          const li = document.createElement('li');
          li.textContent = text;
          listEl.appendChild(li);
        }
      }
    };

    fillSection(this.el.roPerfAimPills, this.el.roPerfAimList, analysis.aim);
    fillSection(this.el.roPerfMovePills, this.el.roPerfMoveList, analysis.movement);
    fillSection(this.el.roPerfTacPills, this.el.roPerfTacList, analysis.tactics);
    if (this.el.roPerfTip) this.el.roPerfTip.textContent = analysis.focusTip;
  }

  showPracticeRoundSummary(prState, playerWon, metrics, botProfile) {
    this.el.menuOverlay.classList.add('hidden');
    this.el.roundOverlay.classList.remove('hidden');
    this.el.roBotColumns.classList.remove('hidden');
    this.el.roCoopScoreboard?.classList.add('hidden');
    this.el.roPvpPanel.classList.add('hidden');
    this.el.roPracticeTuner?.classList.remove('hidden');
    this.renderPerformanceAnalysis(metrics, playerWon);

    const tier = botProfile.tierLabel || 'GOLD';
    const pct = botProfile.skillPct ?? prState.skillPct;
    const styleLabel = botProfile.styleLabel || 'Balanced';
    const styleShort = botProfile.styleShort || 'BALANCED';
    const w1Name = WEAPONS[botProfile.preferredWeapon]?.shortName || 'VIPER-9';
    const w2Name = WEAPONS[botProfile.secondaryWeapon]?.shortName || '';
    const hasDistinctSec = botProfile.hasSecondary !== false && w2Name && botProfile.secondaryWeapon !== botProfile.preferredWeapon;
    const wName = botProfile.unarmed
      ? 'No Weapon (Aim Drill)'
      : (hasDistinctSec ? `${w1Name} + ${w2Name}` : w1Name);
    this.el.roSubtitle.textContent = `PRACTICE BOT 1v1 (${styleShort}) · ROUND ${prState.round - 1} · ${metrics.duration.toFixed(1)}s`;
    this.el.roWinner.textContent = playerWon
      ? `YOU BEAT ${styleShort} BOT (${tier})!`
      : `${styleShort} BOT (${tier}) BEAT YOU`;
    this.el.roWinner.style.color = playerWon ? '#38bdf8' : '#ff5a36';
    this.el.roGenBadge.textContent = `${styleShort} · ${pct}% ${tier} · YOU ${prState.winsYou} – ${prState.winsBot} BOT`;

    const accPct = metrics.accuracy !== null ? `${Math.round(metrics.accuracy * 100)}%` : '—';
    const hsPct = metrics.headshotRate !== null ? `${Math.round(metrics.headshotRate * 100)}%` : '—';
    const stats = [
      { lbl: 'Damage', val: metrics.damageDealt },
      { lbl: 'Accuracy', val: accPct },
      { lbl: 'Headshot %', val: hsPct },
      { lbl: 'Slide-Jumps', val: metrics.slideJumpCount },
      { lbl: 'Bot Skill', val: `${pct}%` },
    ];
    this.el.roStats.innerHTML = stats
      .map((s) => `<div class="stat-chip"><div class="s-val">${s.val}</div><div class="s-lbl">${s.lbl}</div></div>`)
      .join('');

    this.el.roInsights.innerHTML = [
      `Sparred against <strong>${styleLabel} Practice Bot (${pct}% · ${tier})</strong> equipped with <strong>${wName}</strong>.`,
      `Range: ${Math.round(botProfile.preferredRange)}m · Track: ${botProfile.trackingErrorDeg.toFixed(1)}° · HS Bias: ${Math.round(botProfile.headshotBias * 100)}% · Strafe: ${botProfile.strafeSwitchHz.toFixed(1)} Hz.`,
      `Your registered Echo Bot's training DNA was NOT modified — adjust Skill or Style below for the next round!`,
    ].map((line) => `<li>${line}</li>`).join('');

    const precisionPct = Math.round(Math.max(2, Math.min(100, (1 - (botProfile.trackingErrorDeg - 1) / 12.5) * 100)));
    const reactionPct = Math.round(Math.max(4, Math.min(100, (1 - (botProfile.reactionTime - 0.11) / 0.57) * 100)));
    const strafePct = Math.round(Math.min(100, (botProfile.strafeSwitchHz / 3.2) * 100));
    const crouchPct = Math.round(Math.min(100, botProfile.crouchFireRate * 140));
    const techPct = Math.round(Math.min(100, (botProfile.slideJumpRate * 0.7 + botProfile.wallBounceRate * 0.3) * 100));
    const aggroPct = Math.round(botProfile.aggressionOnCrack * 100);
    const dnaRows = [
      { name: 'Practice Bot Precision', valText: `${precisionPct}% (${botProfile.trackingErrorDeg.toFixed(1)}°)`, pct: precisionPct },
      { name: 'Reaction Speed', valText: `${Math.round(botProfile.reactionTime * 1000)}ms`, pct: reactionPct },
      { name: 'Strafe Cadence', valText: `${botProfile.strafeSwitchHz.toFixed(1)} Hz`, pct: strafePct },
      { name: 'Crouch-Strafe', valText: `${Math.round(botProfile.crouchFireRate * 100)}%`, pct: crouchPct },
      { name: 'Movement Tech', valText: `${techPct}%`, pct: techPct },
      { name: 'Aggression & Cover', valText: `${aggroPct}% · ${Math.round(botProfile.coverUsage * 100)}% cov`, pct: aggroPct },
    ];
    this.el.roDnaBars.innerHTML = dnaRows
      .map((r) => `<div class="dna-row"><div class="dna-meta"><span>${r.name}</span><span>${r.valText}</span></div><div class="dna-track"><div class="dna-fill" style="width:${r.pct}%"></div></div></div>`)
      .join('');

    this.el.btnNextRound.textContent = 'REMATCH PRACTICE BOT (SPACE)';
    this.el.btnOpenMenu.textContent = 'Back to Menu';
  }

  showChallengerRoundSummary(chState, playerWon, metrics, entry) {
    this.el.menuOverlay.classList.add('hidden');
    this.el.roundOverlay.classList.remove('hidden');
    this.el.roBotColumns.classList.remove('hidden');
    this.el.roCoopScoreboard?.classList.add('hidden');
    this.el.roPvpPanel.classList.add('hidden');
    this.el.roPracticeTuner?.classList.add('hidden');
    this.renderPerformanceAnalysis(metrics, playerWon);

    this.el.roSubtitle.textContent = `LEADERBOARD 1v1 CHALLENGE · ROUND ${chState.round - 1} · ${metrics.duration.toFixed(1)}s`;
    this.el.roWinner.textContent = playerWon
      ? `YOU DEFEATED ${chState.name}!`
      : `${chState.name} DEFEATED YOU`;
    this.el.roWinner.style.color = playerWon ? '#38bdf8' : '#ff5a36';
    this.el.roGenBadge.textContent = `RANK #${chState.rank} · SCORE YOU ${chState.winsYou} – ${chState.winsBot} ${chState.name}`;

    const accPct = metrics.accuracy !== null ? `${Math.round(metrics.accuracy * 100)}%` : '—';
    const hsPct = metrics.headshotRate !== null ? `${Math.round(metrics.headshotRate * 100)}%` : '—';
    const stats = [
      { lbl: 'Damage', val: metrics.damageDealt },
      { lbl: 'Accuracy', val: accPct },
      { lbl: 'Headshot %', val: hsPct },
      { lbl: 'Slide-Jumps', val: metrics.slideJumpCount },
      { lbl: '1v1 Win Odds', val: `${entry.winProbPct}%` },
    ];
    this.el.roStats.innerHTML = stats
      .map((s) => `<div class="stat-chip"><div class="s-val">${s.val}</div><div class="s-lbl">${s.lbl}</div></div>`)
      .join('');

    const p = entry.profile;
    this.el.roInsights.innerHTML = [
      `Challenged <strong>${entry.name}</strong> (Rank #${entry.rank} · ${entry.compositeRating} Power · ${entry.winProbPct}% 1v1 Win Odds).`,
      `Weapon: ${entry.weaponShort} · Reaction: ${entry.reactionMs}ms · Tracking: ${entry.trackPct}% precision.`,
      `Your own registered training bot DNA was untouched during this ladder challenge.`,
    ].map((line) => `<li>${line}</li>`).join('');

    const precisionPct = Math.round(Math.max(2, Math.min(100, (1 - (p.trackingErrorDeg - 1) / 12.5) * 100)));
    const reactionPct = Math.round(Math.max(4, Math.min(100, (1 - (p.reactionTime - 0.11) / 0.57) * 100)));
    const strafePct = Math.round(Math.min(100, (p.strafeSwitchHz / 3.4) * 100));
    const crouchPct = Math.round(Math.min(100, p.crouchFireRate * 130));
    const techPct = Math.round(Math.min(100, (p.slideJumpRate * 0.7 + p.wallBounceRate * 0.3) * 100));
    const aggroPct = Math.round(p.aggressionOnCrack * 100);
    const dnaRows = [
      { name: `${entry.name} Precision`, valText: `${precisionPct}%`, pct: precisionPct },
      { name: 'Reaction Speed', valText: `${Math.round(p.reactionTime * 1000)}ms`, pct: reactionPct },
      { name: 'Strafe Cadence', valText: `${p.strafeSwitchHz.toFixed(1)} Hz`, pct: strafePct },
      { name: 'Crouch-Strafe', valText: `${Math.round(p.crouchFireRate * 100)}%`, pct: crouchPct },
      { name: 'Movement Tech', valText: `${techPct}%`, pct: techPct },
      { name: 'Aggression', valText: `${aggroPct}%`, pct: aggroPct },
    ];
    this.el.roDnaBars.innerHTML = dnaRows
      .map((r) => `<div class="dna-row"><div class="dna-meta"><span>${r.name}</span><span>${r.valText}</span></div><div class="dna-track"><div class="dna-fill" style="width:${r.pct}%"></div></div></div>`)
      .join('');

    this.el.btnNextRound.textContent = `REMATCH ${chState.name} (SPACE)`;
    this.el.btnOpenMenu.textContent = 'Back to Menu';
  }

  hideLeaderboard() {
    this.el.leaderboardOverlay?.classList.add('hidden');
  }

  showBotDuelSummary(roundNum, winnerIdx, duelState, scoreboard) {
    this.el.menuOverlay.classList.add('hidden');
    this.el.roundOverlay.classList.remove('hidden');
    this.el.roBotColumns.classList.add('hidden');
    this.el.roPvpPanel.classList.remove('hidden');
    this.el.roPracticeTuner?.classList.add('hidden');
    this.el.roPerfPanel?.classList.add('hidden');

    const winnerName = winnerIdx === 0 ? duelState.nameA : duelState.nameB;
    this.el.roSubtitle.textContent = `ECHO BOT 1v1 · ROUND ${roundNum} COMPLETE`;
    this.el.roWinner.textContent = `${winnerName} WON THE BOT DUEL!`;
    this.el.roWinner.style.color = winnerIdx === 0 ? '#38bdf8' : '#ff5a36';
    this.el.roGenBadge.textContent = `${duelState.nameA} ${duelState.winsA} – ${duelState.winsB} ${duelState.nameB}`;

    const a = scoreboard[0] || { damage: 0, shotsFired: 0, shotsHit: 0, headshots: 0 };
    const b = scoreboard[1] || { damage: 0, shotsFired: 0, shotsHit: 0, headshots: 0 };
    const accA = a.shotsFired > 0 ? `${Math.round((a.shotsHit / a.shotsFired) * 100)}%` : '—';
    const accB = b.shotsFired > 0 ? `${Math.round((b.shotsHit / b.shotsFired) * 100)}%` : '—';
    const stats = [
      { lbl: `${duelState.nameA} Dmg`, val: a.damage },
      { lbl: `${duelState.nameA} Acc`, val: accA },
      { lbl: 'Winner', val: winnerName },
      { lbl: `${duelState.nameB} Dmg`, val: b.damage },
      { lbl: `${duelState.nameB} Acc`, val: accB },
    ];
    this.el.roStats.innerHTML = stats
      .map((s) => `<div class="stat-chip"><div class="s-val">${s.val}</div><div class="s-lbl">${s.lbl}</div></div>`)
      .join('');

    if (this.el.roCoopScoreboard && this.el.roCoopTbody) {
      this.el.roCoopScoreboard.classList.remove('hidden');
      this.el.roCoopTbody.textContent = '';
      for (const row of scoreboard) {
        const tr = document.createElement('tr');
        tr.className = `team-${row.team}`;
        const tdName = document.createElement('td');
        tdName.textContent = row.name;
        const pill = document.createElement('span');
        pill.className = `team-pill ${row.team}`;
        pill.textContent = row.team === 'humans' ? 'BLUE' : 'RED';
        tdName.appendChild(pill);
        const acc = row.shotsFired > 0 ? `${Math.round((row.shotsHit / row.shotsFired) * 100)}%` : '—';
        tr.appendChild(tdName);
        for (const v of [row.damage, row.kills, acc, row.headshots, row.totalDamage, row.totalKills]) {
          const td = document.createElement('td');
          td.textContent = String(v);
          tr.appendChild(td);
        }
        this.el.roCoopTbody.appendChild(tr);
      }
    }

    if (duelState.isOnline) {
      this.updatePvpReadyStatus(duelState.myReady, duelState.friendReady, duelState.friendName);
    } else {
      this.el.roPvpStatus.textContent = 'Leaderboard Elo & 1v1 Win % updated! Watch another round or check the Leaderboard.';
      this.el.btnNextRound.textContent = 'WATCH NEXT BOT ROUND (SPACE)';
    }
    this.el.btnOpenMenu.textContent = 'Back to Menu';
  }

  showRoundSummary(roundNumber, playerWon, metrics, profile, insights, rankInfo = null) {
    this.el.menuOverlay.classList.add('hidden');
    this.el.roundOverlay.classList.remove('hidden');
    this.el.roBotColumns.classList.remove('hidden');
    this.el.roCoopScoreboard?.classList.add('hidden');
    this.el.roPvpPanel.classList.add('hidden');
    this.el.roPracticeTuner?.classList.add('hidden');
    this.renderPerformanceAnalysis(metrics, playerWon);
    this.el.btnNextRound.textContent = 'TRAIN NEXT ROUND (SPACE)';
    this.el.btnOpenMenu.textContent = 'Bot Roster / Settings';

    const bName = (profile.botName || 'ECHO BOT').toUpperCase();
    const syncPct = Math.round((profile.syncLevel || 0) * 100);
    const stage = getSyncStageLabel(profile.syncLevel || 0);
    const rankSuffix = rankInfo?.rank ? ` · RANK #${rankInfo.rank}` : '';

    this.el.roSubtitle.textContent = `1v1 TRAINING · ROUND ${roundNumber} COMPLETE · ${metrics.duration.toFixed(1)}s`;
    this.el.roWinner.textContent = playerWon ? `YOU BEAT ${bName}` : `${bName} BEAT YOU!`;
    this.el.roWinner.style.color = playerWon ? '#38bdf8' : '#ff5a36';
    this.el.roGenBadge.textContent = `${bName} · ${syncPct}% ${stage}${rankSuffix}`;

    const accPct = metrics.accuracy !== null ? `${Math.round(metrics.accuracy * 100)}%` : '—';
    const hsPct = metrics.headshotRate !== null ? `${Math.round(metrics.headshotRate * 100)}%` : '—';
    const stats = [
      { lbl: 'Damage', val: metrics.damageDealt },
      { lbl: 'Accuracy', val: accPct },
      { lbl: 'Headshot %', val: hsPct },
      { lbl: 'Slide-Jumps', val: metrics.slideJumpCount },
      { lbl: 'Bot Sync', val: `${syncPct}%` },
    ];
    this.el.roStats.innerHTML = stats
      .map((s) => `<div class="stat-chip"><div class="s-val">${s.val}</div><div class="s-lbl">${s.lbl}</div></div>`)
      .join('');

    this.el.roInsights.innerHTML = insights.map((line) => `<li>${line}</li>`).join('');

    // Render Bot's Current Learned Player DNA Bars (scaled against Rookie -> Pro ranges)
    const precisionPct = Math.round(Math.max(2, Math.min(100, (1 - (profile.trackingErrorDeg - 1) / 12.5) * 100)));
    const reactionPct = Math.round(Math.max(4, Math.min(100, (1 - (profile.reactionTime - 0.11) / 0.57) * 100)));
    const strafePct = Math.round(Math.min(100, (profile.strafeSwitchHz / 3.4) * 100));
    const mirrorLabel = profile.mirrorBias < 0.45
      ? `Anti-Mirror ${Math.round((1 - profile.mirrorBias) * 100)}%`
      : profile.mirrorBias > 0.55
        ? `Mirror ${Math.round(profile.mirrorBias * 100)}%`
        : 'Balanced 50%';
    const crouchPct = Math.round(Math.min(100, profile.crouchFireRate * 130));
    const techPct = Math.round(Math.min(100, (profile.slideJumpRate * 0.7 + profile.wallBounceRate * 0.3) * 100));
    const aggroPct = Math.round(profile.aggressionOnCrack * 100);
    const behPct = Math.round((profile.behaviorSync ?? profile.syncLevel ?? 0) * 100);
    const lrPct = Math.round((profile.strafeLeftRatio ?? 0.5) * 100);
    const dirTxt = lrPct >= 56 ? `${lrPct}% L` : lrPct <= 44 ? `${100 - lrPct}% R` : '50/50 L/R';
    const openMap = {
      slide_rush: 'Slide Rush',
      aggressive_push: 'Rush Push',
      flank_left: 'Flank Left',
      flank_right: 'Flank Right',
      hold_cover: 'Cover Hold',
      strafe_peek: 'Strafe Peek',
    };
    const openTxt = openMap[profile.openingStyle] || 'Strafe Peek';
    const clipTotal = (profile.strafeClips || []).length;

    const dnaRows = [
      { name: 'Habit Mimicry & Cloned Clips', valText: `${behPct}% · ${clipTotal} clips · ${openTxt}`, pct: behPct },
      { name: 'Tracking Precision', valText: `${precisionPct}% (${profile.trackingErrorDeg.toFixed(1)}° · ${Math.round(profile.reactionTime * 1000)}ms)`, pct: precisionPct },
      { name: 'Strafe Style & Direction', valText: `${profile.strafeSwitchHz.toFixed(1)} Hz · ${dirTxt} · ${mirrorLabel}`, pct: strafePct },
      { name: 'Crouch Rhythm & Gun Swap', valText: `${Math.round(profile.crouchFireRate * 100)}% (${(profile.crouchSwitchHz ?? 0.8).toFixed(1)} Hz) · Swap ${Math.round((profile.swapOnEmptyRate ?? 0.2) * 100)}%`, pct: crouchPct },
      { name: 'Movement Tech (Slide / Bounce)', valText: `${techPct}% · Jump ${Math.round((profile.combatJumpRate || 0) * 100)}%`, pct: techPct },
      { name: 'Aggression & Fighting Range', valText: `${aggroPct}% · ${profile.preferredRange.toFixed(0)}m range`, pct: aggroPct },
    ];

    this.el.roDnaBars.innerHTML = dnaRows
      .map(
        (r) => `
        <div class="dna-row">
          <div class="dna-meta"><span>${r.name}</span><span>${r.valText}</span></div>
          <div class="dna-track"><div class="dna-fill" style="width:${r.pct}%"></div></div>
        </div>`
      )
      .join('');
  }

  showPvpRoundSummary(pvpRound, playerWon, metrics, pvpState) {
    this.el.menuOverlay.classList.add('hidden');
    this.el.roundOverlay.classList.remove('hidden');
    this.el.roBotColumns.classList.add('hidden');
    this.el.roCoopScoreboard?.classList.add('hidden');
    this.el.roPvpPanel.classList.remove('hidden');
    this.el.roPracticeTuner?.classList.add('hidden');
    this.renderPerformanceAnalysis(metrics, playerWon);

    const myName = (pvpState.myName || 'YOU').toUpperCase();
    const friendName = (pvpState.friendName || 'FRIEND').toUpperCase();

    this.el.roSubtitle.textContent = `LIVE 1v1 · ROUND ${pvpRound} COMPLETE · ${metrics.duration.toFixed(1)}s`;
    this.el.roWinner.textContent = playerWon ? `${myName} WON THE DUEL` : `${friendName} ELIMINATED YOU`;
    this.el.roWinner.style.color = playerWon ? '#38bdf8' : '#ff5a36';
    this.el.roGenBadge.textContent = `${myName} ${pvpState.myWins} – ${pvpState.friendWins} ${friendName}`;

    const accPct = metrics.accuracy !== null ? `${Math.round(metrics.accuracy * 100)}%` : '—';
    const hsPct = metrics.headshotRate !== null ? `${Math.round(metrics.headshotRate * 100)}%` : '—';
    const stats = [
      { lbl: 'Damage', val: metrics.damageDealt },
      { lbl: 'Accuracy', val: accPct },
      { lbl: 'Headshot %', val: hsPct },
      { lbl: 'Slide-Jumps', val: metrics.slideJumpCount },
      { lbl: 'Wall-Bounces', val: metrics.wallBounceCount },
    ];
    this.el.roStats.innerHTML = stats
      .map((s) => `<div class="stat-chip"><div class="s-val">${s.val}</div><div class="s-lbl">${s.lbl}</div></div>`)
      .join('');

    this.updatePvpReadyStatus(pvpState.myReady, pvpState.friendReady, pvpState.friendName);
    this.el.btnOpenMenu.textContent = 'Menu / Leave Room';
  }

  showCoopRoundSummary(coopRound, humansWon, metrics, profile, insights, pvpState, scoreboard = []) {
    // Reuse the Echo Bot adaptation layout + show full 4-combatant scoreboard & Ready status!
    this.showRoundSummary(coopRound, humansWon, metrics, profile, insights);
    this.el.roPvpPanel.classList.remove('hidden');

    if (this.el.roCoopScoreboard && this.el.roCoopTbody && scoreboard.length > 0) {
      this.el.roCoopScoreboard.classList.remove('hidden');
      this.el.roCoopTbody.textContent = '';
      for (const row of scoreboard) {
        const tr = document.createElement('tr');
        tr.className = `team-${row.team}${row.isYou ? ' is-you' : ''}`;

        const tdName = document.createElement('td');
        tdName.textContent = row.name;
        const pill = document.createElement('span');
        pill.className = `team-pill ${row.team}`;
        pill.textContent = row.team === 'humans' ? 'BLUE' : 'RED';
        tdName.appendChild(pill);

        const accText = row.shotsFired > 0 ? `${Math.round((row.shotsHit / row.shotsFired) * 100)}%` : '—';
        const vals = [
          String(row.damage),
          String(row.kills),
          accText,
          String(row.headshots),
          String(row.totalDamage),
          String(row.totalKills),
        ];
        tr.appendChild(tdName);
        for (const v of vals) {
          const td = document.createElement('td');
          td.textContent = v;
          tr.appendChild(td);
        }
        this.el.roCoopTbody.appendChild(tr);
      }
    }

    this.el.roSubtitle.textContent = `2v2 CO-OP · ROUND ${coopRound} COMPLETE · ${metrics.duration.toFixed(1)}s`;
    this.el.roWinner.textContent = humansWon ? 'TEAM HUMANS WON THE ROUND' : 'ECHO BOTS WON THE ROUND';
    this.el.roWinner.style.color = humansWon ? '#38bdf8' : '#ff5a36';
    this.el.roGenBadge.textContent = `TEAM ${pvpState.myWins} – ${pvpState.friendWins} ECHOES · GEN ${profile.generation}`;

    this.updatePvpReadyStatus(pvpState.myReady, pvpState.friendReady, pvpState.friendName);
    this.el.btnOpenMenu.textContent = 'Menu / Switch Mode';
  }

  updatePvpReadyStatus(myReady, friendReady, friendName = 'your friend') {
    const opp = friendName || 'your friend';
    if (myReady && !friendReady) {
      this.el.roPvpStatus.textContent = `You are READY! Waiting for ${opp} to click Ready...`;
      this.el.btnNextRound.textContent = `WAITING FOR ${opp.toUpperCase()}...`;
    } else if (!myReady && friendReady) {
      this.el.roPvpStatus.textContent = `${opp} is READY! Click below (or press Space) to start next round.`;
      this.el.btnNextRound.textContent = 'READY FOR NEXT ROUND (SPACE)';
    } else {
      this.el.roPvpStatus.textContent = 'Spawn sides will swap next round. Click Ready (or press Space) to lock in.';
      this.el.btnNextRound.textContent = 'READY FOR NEXT ROUND (SPACE)';
    }
  }
}
