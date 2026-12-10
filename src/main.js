import { FIXED_DT, HEALTH, SCOPES, WEAPONS, normalizeScopeId, normalizeWeaponId } from './sim/constants.js';
import { createArena, hasLineOfSight, pickNextMapId } from './sim/arena.js';
import { createEmptyInput, createFighter, getEyePosition, resetFighter, stepFighter, wrapAngle } from './sim/fighter.js';
import { RoundTelemetry, loadCareerProfile, recordCareerRound, resetCareerProfile } from './ai/telemetry.js';
import {
  createBaselineProfile,
  createPracticeBotProfile,
  getActiveBotId,
  getPracticeTierLabel,
  loadRegisteredBots,
  packProfileForSync,
  resetProfileStorage,
  saveRegisteredBots,
  setActiveBotId,
  updateProfileFromRound,
} from './ai/profile.js';
import { AdaptiveBotBrain } from './ai/bot.js';
import { BotLeaderboard, decodeBotCode, encodeBotCode } from './ai/leaderboard.js';
import { CloudLeaderboardClient } from './net/cloudLeaderboard.js';
import { ArenaRenderer } from './render/renderer.js';
import { SoundEngine } from './audio/sfx.js';
import { HUDController } from './ui/hud.js';
import { P2PClient } from './net/p2p.js';
import { GamepadManager } from './input/gamepad.js';
import { ViewmodelDevPanel } from './ui/viewmodelDevPanel.js';
import { CombatIndicators } from './ui/combatIndicators.js';
import { COMBAT_INDICATOR_DEFAULTS, COMBAT_INDICATOR_FIELDS } from './ui/combatIndicatorConfig.js';
import { OPTIC_DEFAULTS, OPTIC_FIELDS, OPTIC_FIELDS_3X } from './render/opticConfig.js';

const PROTO_VER = 3;

/**
 * ECHO 1v1 / 2v2 — Main Application, Fixed-Timestep Simulation Loop,
 * Adaptive Bot Training, Live P2P 1v1 Duels, and 2v2 Co-op vs. Your Echo Bots.
 */
class Echo1v1Game {
  constructor() {
    this.currentMapId = 'firing_range';
    this.arena = createArena(this.currentMapId);
    let savedName = '';
    try { savedName = sanitizeName(localStorage.getItem('echo_1v1_player_name') || ''); } catch {}
    this.registeredBots = loadRegisteredBots(savedName || 'You');
    const activeBotId = getActiveBotId();
    this.profile = this.registeredBots.find((b) => b.id === activeBotId) || this.registeredBots[0];
    setActiveBotId(this.profile.id);
    this.friendProfile = createBaselineProfile('ECHO-FRIEND', 'Friend');
    this.leaderboard = new BotLeaderboard();
    this.cloudLb = new CloudLeaderboardClient();
    this._cloudSyncing = false;
    this.roundNumber = this.profile.roundsLearned + 1;

    // Player's customizable 2-weapon loadout + per-weapon recoil magnitude multipliers (saved in localStorage)
    this.loadout = ['viper9', 'pulse30'];
    try {
      const saved = JSON.parse(localStorage.getItem('echo_1v1_loadout') || 'null');
      if (Array.isArray(saved) && saved.length >= 2) {
        this.loadout = [normalizeWeaponId(saved[0]), normalizeWeaponId(saved[1])];
      }
    } catch {}

    this.weaponRecoilMults = {
      viper9: 1.0, pulse30: 1.0, anvil47: 1.0, stalker5: 1.0, hawk45: 1.0, shatter11: 1.0,
    };
    try {
      const savedRec = JSON.parse(localStorage.getItem('echo_1v1_weapon_recoil_v2') || 'null');
      if (savedRec && typeof savedRec === 'object') {
        for (const [k, v] of Object.entries(savedRec)) {
          const id = normalizeWeaponId(k);
          const num = parseFloat(v);
          if (!Number.isNaN(num)) this.weaponRecoilMults[id] = Math.max(0, Math.min(2.0, num));
        }
      }
    } catch {}

    this.weaponScopes = {
      viper9: '1x', pulse30: '1x', anvil47: '1x', stalker5: '1x', hawk45: '1x', shatter11: '1x',
    };
    try {
      const savedScopes = JSON.parse(localStorage.getItem('echo_1v1_weapon_scopes_v1') || 'null');
      if (savedScopes && typeof savedScopes === 'object') {
        for (const [k, v] of Object.entries(savedScopes)) {
          this.weaponScopes[normalizeWeaponId(k)] = normalizeScopeId(v);
        }
      }
    } catch {}

    // Fighters
    this.player = createFighter('player', this.arena.spawns.player, this.loadout);
    this.player.weaponRecoilMults = this.weaponRecoilMults;
    this.player.weaponScopes = this.weaponScopes;
    this.bot = createFighter('bot', this.arena.spawns.bot);
    this.teammate = createFighter('teammate', this.arena.spawns.coopSouth[1]);
    this.teammate.isRemote = true;
    this.coopBots = [
      createFighter('bot0', this.arena.spawns.coopNorth[0]),
      createFighter('bot1', this.arena.spawns.coopNorth[1]),
    ];

    this.botBrain = new AdaptiveBotBrain(this.profile);
    this.coopBrains = [
      new AdaptiveBotBrain(this.profile),
      new AdaptiveBotBrain(this.friendProfile),
    ];
    this.telemetry = new RoundTelemetry();
    this.career = loadCareerProfile();
    this._resetCareerArmed = false;

    this.canvas = document.getElementById('game-canvas');
    let savedQuality = 'balanced';
    try { savedQuality = localStorage.getItem('echo_1v1_quality') || 'balanced'; } catch {}
    this.renderer = new ArenaRenderer(this.canvas, this.arena, savedQuality);
    this.sfx = new SoundEngine();
    this.hud = new HUDController();
    if (this.hud.el.qualitySelect) {
      this.hud.el.qualitySelect.value = this.renderer.quality;
    }
    if (this.hud.el.loadout1) this.hud.el.loadout1.value = this.loadout[0];
    if (this.hud.el.loadout2) this.hud.el.loadout2.value = this.loadout[1];
    this._syncRecoilSlidersUI();
    this._syncScopePickersUI();

    // Mode: 'bot' (solo) | 'pvp' (1v1 vs friend) | 'coop' (2v2 with friend vs Echo Bots) | 'bot_duel'
    this.mode = 'bot';
    this.pvp = {
      onlineMode: 'pvp', // 'pvp' | 'coop'
      inRoom: false,
      connected: false,
      role: null,
      roomCode: '',
      myName: savedName,
      friendName: 'Friend',
      round: 1,
      myWins: 0,
      friendWins: 0, // In coop: Echo Bots team wins
      myReady: false,
      friendReady: false,
      pingMs: null,
      stateSendAccum: 0,
      botStateSendAccum: 0,
      remoteTarget: null,
      remoteBotTargets: [null, null],
      roundEnded: false,
      coopStats: null,
      lastBotHitGuest: 0,
    };
    this.botDuel = {
      isOnline: false,
      camMode: 0, // 0 = Arena Broadcast, 1 = Follow Blue, 2 = Follow Red
      botAId: 'local_user',
      botBId: 'rival_beam',
      nameA: 'ECHO-YOU',
      nameB: 'ECHO-RIVAL',
      profileA: this.profile,
      profileB: this.friendProfile,
      round: 1,
      winsA: 0,
      winsB: 0,
      stats: null,
    };
    this.challenger = {
      botId: null,
      name: 'CHALLENGER',
      rank: 1,
      entry: null,
      round: 1,
      winsYou: 0,
      winsBot: 0,
    };

    // Standalone Practice Bot state (skill-slider sparring bot — never trains or mutates your Echo Bot)
    let savedPracticeSkill = 50;
    let savedPracticeWeapon = 'random';
    try {
      const sk = parseInt(localStorage.getItem('echo_1v1_practice_skill') || '', 10);
      if (!Number.isNaN(sk)) savedPracticeSkill = Math.max(0, Math.min(100, sk));
      const pw = localStorage.getItem('echo_1v1_practice_weapon');
      if (pw === 'random' || (pw && WEAPONS[pw])) savedPracticeWeapon = pw;
    } catch {}
    this.practice = {
      skillPct: savedPracticeSkill,
      weaponId: savedPracticeWeapon,
      round: 1,
      winsYou: 0,
      winsBot: 0,
      profile: createPracticeBotProfile(savedPracticeSkill, savedPracticeWeapon),
    };
    // Movement Lab: free-roam sandbox, no enemy, never touches Echo Bot training data.
    this.sandbox = { speed: 0, peak: 0, slides: 0, slideJumps: 0, wallBounces: 0 };
    this._syncPracticeUI();
    this._lbFilteredCache = [];
    this._syncLocalBotToLeaderboard();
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
    this.pendingSprintPress = false;
    this.sprintToggled = false;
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
    this.adsSensitivity = 0.65;
    try {
      const savedMouseSens = parseFloat(localStorage.getItem('echo_1v1_mouse_sens'));
      if (!Number.isNaN(savedMouseSens)) this.sensitivity = Math.max(0.2, Math.min(3.0, savedMouseSens));
      const savedMouseAds = parseFloat(localStorage.getItem('echo_1v1_mouse_ads_sens'));
      if (!Number.isNaN(savedMouseAds)) this.adsSensitivity = Math.max(0.15, Math.min(3.0, savedMouseAds));
    } catch {}
    if (this.hud.el.sensSlider) {
      this.hud.el.sensSlider.value = String(this.sensitivity);
      this.hud.el.sensVal.textContent = this.sensitivity.toFixed(2);
    }
    if (this.hud.el.adsSensSlider) {
      this.hud.el.adsSensSlider.value = String(this.adsSensitivity);
      this.hud.el.adsSensVal.textContent = this.adsSensitivity.toFixed(2);
    }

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
      if (!Number.isNaN(savedGpSens)) this.gamepad.sensitivity = Math.max(0.2, Math.min(3.0, savedGpSens));
      const savedGpAds = parseFloat(localStorage.getItem('echo_1v1_gp_ads_sens'));
      if (!Number.isNaN(savedGpAds)) this.gamepad.adsSensitivity = Math.max(0.15, Math.min(3.0, savedGpAds));
      const savedDz = parseFloat(localStorage.getItem('echo_1v1_gp_dz'));
      if (!Number.isNaN(savedDz)) this.gamepad.rightDeadzone = Math.max(0, Math.min(0.25, savedDz));
      const savedLinear = localStorage.getItem('echo_1v1_gp_linear');
      if (savedLinear !== null) this.gamepad.responseCurve = savedLinear === '1' ? 1.0 : 1.85;
      const savedAA = localStorage.getItem('echo_1v1_gp_aa');
      if (savedAA !== null) this.gamepad.aimAssist = savedAA === '1';
      const savedAAStrength = parseFloat(localStorage.getItem('echo_1v1_gp_aa_strength'));
      if (!Number.isNaN(savedAAStrength)) this.gamepad.aimAssistStrength = Math.max(0, Math.min(1, savedAAStrength));
      const savedAutoRun = localStorage.getItem('echo_1v1_gp_autorun');
      if (savedAutoRun !== null) this.gamepad.autoRun = savedAutoRun === '1';
    } catch {}
    if (this.hud.el.gpSensSlider) {
      this.hud.el.gpSensSlider.value = String(this.gamepad.sensitivity);
      this.hud.el.gpSensVal.textContent = this.gamepad.sensitivity.toFixed(2);
    }
    if (this.hud.el.gpAdsSensSlider) {
      this.hud.el.gpAdsSensSlider.value = String(this.gamepad.adsSensitivity);
      this.hud.el.gpAdsSensVal.textContent = this.gamepad.adsSensitivity.toFixed(2);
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
    if (this.hud.el.gpAutoRun) {
      this.hud.el.gpAutoRun.checked = this.gamepad.autoRun;
    }
    if (this.hud.el.gpAimAssistStrengthSlider) {
      const aaPct = Math.round(this.gamepad.aimAssistStrength * 100);
      this.hud.el.gpAimAssistStrengthSlider.value = String(aaPct);
      this.hud.el.gpAimAssistStrengthVal.textContent = `${aaPct}%`;
    }

    this.accum = 0;
    this.lastTime = performance.now();

    this.paused = false;
    this.devPanelOpen = false;
    this.combatIndicators = new CombatIndicators(this.renderer);
    this.viewmodelPanel = new ViewmodelDevPanel(this.renderer.viewmodel, {
      onOpen: () => {
        this.devPanelOpen = true;
        // Online modes keep running so the peer connection and netcode stay in sync.
        this.paused = !(this.mode === 'pvp' || this.mode === 'coop' || this.mode === 'bot_duel');
        document.exitPointerLock?.();
      },
      onClose: () => {
        this.devPanelOpen = false;
        this.paused = false;
        if (this.phase === 'playing' || this.phase === 'countdown') this._requestLock();
      },
    });
    this.viewmodelPanel.addSection('Combat indicators', this.combatIndicators.cfg, COMBAT_INDICATOR_FIELDS, COMBAT_INDICATOR_DEFAULTS);
    const opticTwoX = this.renderer.viewmodel.optics['2x'];
    this.viewmodelPanel.addSection('2x optic', opticTwoX.cfg, OPTIC_FIELDS, OPTIC_DEFAULTS['2x']);
    const opticThreeX = this.renderer.viewmodel.optics['3x'];
    this.viewmodelPanel.addSection('3x optic', opticThreeX.cfg, OPTIC_FIELDS_3X, OPTIC_DEFAULTS['3x']);

    this._bindEvents();
    this.hud.setOnlineModeUI(this.pvp.onlineMode);
    this._showMenuOverlay(false);
    this._checkUrlRoomInvite();
    this._syncGlobalLeaderboard({ pushLocal: true, silent: true });
    this._loop(performance.now());
  }

  _showMenuOverlay(isPaused = false) {
    this._syncLocalBotToLeaderboard();
    this._syncPracticeUI();
    this.hud.showMenu(this.profile, isPaused, this.pvp, {
      bots: this.registeredBots,
      rank: this.leaderboard.getRankOf(this.profile.id),
      challengerName: this.mode === 'challenger' ? this.challenger.name : null,
      practiceLabel: this.mode === 'practice'
        ? `${this.practice.skillPct}% ${getPracticeTierLabel(this.practice.skillPct)}`
        : null,
      sandbox: this.mode === 'sandbox',
    });
  }

  _syncPracticeUI() {
    if (!this.practice) return;
    const pct = Math.max(0, Math.min(100, Math.round(this.practice.skillPct)));
    const tier = getPracticeTierLabel(pct);
    const sample = createPracticeBotProfile(pct, this.practice.weaponId === 'random' ? 'viper9' : this.practice.weaponId);
    const techPct = Math.round((sample.slideJumpRate * 0.7 + sample.wallBounceRate * 0.3) * 100);
    const preview =
      `Track ${sample.trackingErrorDeg.toFixed(1)}° · React ${Math.round(sample.reactionTime * 1000)}ms · ` +
      `Strafe ${sample.strafeSwitchHz.toFixed(1)} Hz · Crouch ${Math.round(sample.crouchFireRate * 100)}% · Tech ${techPct}%`;

    if (this.hud.el.practiceSkillSlider) this.hud.el.practiceSkillSlider.value = String(pct);
    if (this.hud.el.practiceSkillVal) this.hud.el.practiceSkillVal.textContent = `${pct}%`;
    if (this.hud.el.practiceTierPill) this.hud.el.practiceTierPill.textContent = `${pct}% · ${tier}`;
    if (this.hud.el.practiceSkillPreview) this.hud.el.practiceSkillPreview.textContent = preview;
    if (this.hud.el.practiceWeaponSelect) this.hud.el.practiceWeaponSelect.value = this.practice.weaponId;
    if (this.hud.el.roPracticeSkillSlider) this.hud.el.roPracticeSkillSlider.value = String(pct);
    if (this.hud.el.roPracticeSkillVal) this.hud.el.roPracticeSkillVal.textContent = `${pct}% · ${tier}`;
    if (this.hud.el.roPracticeSkillPreview) this.hud.el.roPracticeSkillPreview.textContent = preview;
  }

  _syncLocalBotToLeaderboard(pushToCloud = false) {
    for (const botProf of this.registeredBots) {
      this.leaderboard.upsertBot({
        id: botProf.id,
        name: (botProf.botName || 'ECHO-BOT').toUpperCase(),
        owner: botProf.trainerName || this.pvp?.myName || 'You',
        source: 'you',
        profile: botProf,
      });
      if (pushToCloud && this.cloudLb?.isConfigured()) {
        const entry = this.leaderboard.getById(botProf.id);
        if (entry) this.cloudLb.upsertBotEntry(entry).catch(() => {});
      }
    }
  }

  async _syncGlobalLeaderboard({ pushLocal = false, silent = false } = {}) {
    if (!this.cloudLb) return;
    if (!this.cloudLb.isConfigured()) {
      this.hud.setLeaderboardCloudStatus('Local Mode (Cloud not configured)');
      return;
    }
    if (this._cloudSyncing) return;
    this._cloudSyncing = true;
    if (!silent) this.hud.setLeaderboardCloudStatus('Syncing Global...');

    try {
      this._syncLocalBotToLeaderboard(false);
      if (pushLocal) {
        await Promise.all(
          this.registeredBots.map((b) => {
            const entry = this.leaderboard.getById(b.id);
            return entry ? this.cloudLb.upsertBotEntry(entry) : Promise.resolve();
          })
        );
      }
      const res = await this.cloudLb.fetchBots(200);
      if (res.ok) {
        const localIds = new Set(this.registeredBots.map((b) => b.id));
        this.leaderboard.mergeCloudBots(res.entries, localIds);
        this.hud.setLeaderboardCloudStatus(`Global Live · ${res.entries.length} bots`, 'live');
        if (this.hud.el.leaderboardOverlay && !this.hud.el.leaderboardOverlay.classList.contains('hidden')) {
          this._renderLeaderboardFn?.();
        }
      } else if (!silent) {
        this.hud.setLeaderboardCloudStatus(`Offline (${res.error || 'Sync failed'})`, 'error');
      }
    } finally {
      this._cloudSyncing = false;
    }
  }

  _selectActiveBot(botId) {
    const found = this.registeredBots.find((b) => b.id === botId);
    if (!found) return;
    this.profile = found;
    setActiveBotId(found.id);
    this.botBrain.setProfile(this.profile);
    this.coopBrains[0].setProfile(this.profile);
    this.roundNumber = (this.profile.roundsLearned || 0) + 1;
    if (this.mode === 'bot' || this.mode === 'challenger' || this.mode === 'practice' || this.mode === 'sandbox') {
      this.mode = 'bot';
      this.hasActiveRound = false;
    }
    if (this.pvp.connected) {
      this.p2p.send({ t: 'dna', dna: packProfileForSync(this.profile) });
    }
    this._showMenuOverlay(false);
  }

  _registerNewBot(rawName) {
    const clean = sanitizeName(rawName).toUpperCase();
    if (!clean) return;
    const trainer = this.pvp?.myName || 'You';
    const fresh = createBaselineProfile(clean, trainer);
    this.registeredBots.push(fresh);
    saveRegisteredBots(this.registeredBots);
    this._selectActiveBot(fresh.id);
    this._syncLocalBotToLeaderboard(true);
    if (this.hud.el.inputNewBotName) this.hud.el.inputNewBotName.value = '';
  }

  _syncFriendBotToLeaderboard(friendName, friendProfile) {
    const clean = (friendName || 'Friend').trim();
    const slug = clean.toLowerCase().replace(/[^a-z0-9]+/g, '_') || 'friend';
    const id = `friend_${slug}`;
    const displayBotName = friendProfile?.botName
      ? sanitizeName(friendProfile.botName).toUpperCase()
      : `ECHO-${clean.toUpperCase().slice(0, 10)}`;
    this.leaderboard.upsertBot({
      id,
      name: displayBotName || `ECHO-${clean.toUpperCase().slice(0, 10)}`,
      owner: clean,
      source: 'friend',
      profile: friendProfile,
    });
    return id;
  }

  _buildInviteUrl(code) {
    const modeQ = this.pvp.onlineMode !== 'pvp' ? `&mode=${encodeURIComponent(this.pvp.onlineMode)}` : '';
    return `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(code)}${modeQ}`;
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
        const inviteUrl = this._buildInviteUrl(code);
        this.hud.setPvpLobbyState({
          inRoom: true,
          inviteUrl,
          connected: false,
          onlineMode: this.pvp.onlineMode,
        });
      },
      onConnected: (role, code) => {
        this.mode = this.pvp.onlineMode;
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
        this.pvp.remoteBotTargets = [null, null];
        this.pvp.coopStats = this._createFreshCoopMatchStats();
        this.bot.isRemote = true;

        // Immediately exchange display names + protocol version + saved Echo Bot DNA
        this.p2p.send({
          t: 'hello',
          ver: PROTO_VER,
          name: this.pvp.myName || '',
          dna: packProfileForSync(this.profile),
        });
        if (role === 'host') {
          this.p2p.send({ t: 'mode', mode: this.pvp.onlineMode });
        }

        const inviteUrl = role === 'host' ? this._buildInviteUrl(code) : '';
        this.hud.setPvpStatus(`Connected · Room ${code}`, 'connected');
        this.hud.setPvpLobbyState({
          inRoom: true,
          inviteUrl,
          connected: true,
          friendName: this.pvp.friendName,
          onlineMode: this.pvp.onlineMode,
        });
        this._showMenuOverlay(false);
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
          this.hud.setPvpLobbyState({
            inRoom: false,
            inviteUrl: '',
            connected: false,
            onlineMode: this.pvp.onlineMode,
          });
        }
      },
    });
  }

  _checkUrlRoomInvite() {
    try {
      const params = new URLSearchParams(window.location.search);
      const room = params.get('room');
      const modeParam = params.get('mode');
      if (modeParam === 'coop' || modeParam === 'bot_duel') {
        this.pvp.onlineMode = modeParam;
        this.hud.setOnlineModeUI(modeParam);
      }
      if (room) {
        this.hud.el.inputRoomCode.value = room.toUpperCase();
        this.pvp.inRoom = true;
        this.hud.setPvpLobbyState({
          inRoom: true,
          inviteUrl: '',
          connected: false,
          onlineMode: this.pvp.onlineMode,
        });
        this.p2p.joinRoom(room);
      }
    } catch {
      // Ignore malformed URL params
    }
  }

  _setOnlineMode(nextMode, fromRemote = false) {
    const cleanMode = nextMode === 'coop' ? 'coop' : (nextMode === 'bot_duel' ? 'bot_duel' : 'pvp');
    if (this.pvp.onlineMode === cleanMode && !fromRemote) return;
    this.pvp.onlineMode = cleanMode;
    this.hud.setOnlineModeUI(cleanMode);

    if (this.pvp.connected) {
      this.mode = cleanMode;
      this.pvp.round = 1;
      this.pvp.myWins = 0;
      this.pvp.friendWins = 0;
      this.pvp.myReady = false;
      this.pvp.friendReady = false;
      this.pvp.coopStats = this._createFreshCoopMatchStats();
      this.botDuel.winsA = 0;
      this.botDuel.winsB = 0;
      this.botDuel.round = 1;
      this.hasActiveRound = false;
      if (!fromRemote) {
        this.p2p.send({ t: 'mode', mode: cleanMode });
      }
      const modeLabel = cleanMode === 'coop' ? '2v2 Co-op' : (cleanMode === 'bot_duel' ? 'Bot vs Bot' : '1v1 Duel');
      this.hud.setPvpStatus(`${modeLabel} with ${this.pvp.friendName} · ${this.pvp.roomCode}`, 'connected');
      if (this.phase === 'menu') {
        this._showMenuOverlay(false);
      }
    }

    if (this.pvp.inRoom && this.pvp.role === 'host' && this.pvp.roomCode) {
      const inviteUrl = this._buildInviteUrl(this.pvp.roomCode);
      this.hud.setPvpLobbyState({
        inRoom: true,
        inviteUrl,
        connected: this.pvp.connected,
        friendName: this.pvp.friendName,
        onlineMode: this.pvp.onlineMode,
      });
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
    this.pvp.remoteBotTargets = [null, null];
    this.hasActiveRound = false;

    if (document.pointerLockElement === this.canvas) {
      document.exitPointerLock?.();
    }
    this.phase = 'menu';
    this.hud.setCountdown('');
    this.hud.updatePing(null, false);
    this.hud.setPvpStatus(statusText, tone);
    this.hud.setPvpLobbyState({
      inRoom: false,
      inviteUrl: '',
      connected: false,
      onlineMode: this.pvp.onlineMode,
    });
    this._showMenuOverlay(false);

    try {
      if (window.location.search.includes('room=')) {
        window.history.replaceState({}, '', window.location.pathname);
      }
    } catch {}
  }

  _getOnlineBotNames() {
    const myShort = (this.pvp.myName || 'YOU').slice(0, 10);
    const frShort = (this.pvp.friendName || 'FRIEND').slice(0, 10);
    return this.pvp.role === 'host'
      ? [`ECHO-${myShort}`, `ECHO-${frShort}`]
      : [`ECHO-${frShort}`, `ECHO-${myShort}`];
  }

  _handleP2PMessage(msg) {
    if (!this.pvp.connected) return;

    if (msg.t === 'mode') {
      this._setOnlineMode(msg.mode, true);
      return;
    }

    if (msg.t === 'hello') {
      const clean = sanitizeName(msg.name);
      this.pvp.friendName = clean || 'Friend';
      if (msg.dna) {
        this.friendProfile = { ...createBaselineProfile(), ...msg.dna };
        this.coopBrains[1].setProfile(this.friendProfile);
        this._syncFriendBotToLeaderboard(this.pvp.friendName, this.friendProfile);
      }
      if (!msg.ver || msg.ver < PROTO_VER) {
        this.hud.setPvpStatus(
          `${this.pvp.friendName} has an older cached version — ask them to hard-refresh (Cmd+Shift+R / Ctrl+Shift+R)!`,
          'error'
        );
      } else {
        const modeLabel = this.pvp.onlineMode === 'coop' ? '2v2 Co-op' : (this.pvp.onlineMode === 'bot_duel' ? 'Bot vs Bot' : '1v1 Duel');
        this.hud.setPvpStatus(`${modeLabel} with ${this.pvp.friendName} · ${this.pvp.roomCode}`, 'connected');
      }
      if (this.pvp.role === 'host') {
        this.p2p.send({ t: 'mode', mode: this.pvp.onlineMode });
      }
      if (this.phase === 'menu') {
        this._showMenuOverlay(this.hasActiveRound);
      } else if (this.phase === 'round_over') {
        this.hud.updatePvpReadyStatus(this.pvp.myReady, this.pvp.friendReady, this.pvp.friendName);
      } else if (this.phase === 'waiting_pvp') {
        this.hud.setCountdown(`WAITING FOR ${this.pvp.friendName.toUpperCase()}...`);
      }
      return;
    }

    if (msg.t === 'dna' && msg.dna) {
      this.friendProfile = { ...createBaselineProfile(), ...msg.dna };
      this.coopBrains[1].setProfile(this.friendProfile);
      this._syncFriendBotToLeaderboard(this.pvp.friendName, this.friendProfile);
      return;
    }

    if (msg.t === 'ready') {
      this.pvp.friendReady = Boolean(msg.v);
      if (this.phase === 'round_over') {
        this.hud.updatePvpReadyStatus(this.pvp.myReady, this.pvp.friendReady, this.pvp.friendName);
      }
      if (this.pvp.role === 'host' && this.pvp.myReady && this.pvp.friendReady) {
        this._hostStartOnlineRound();
      }
      return;
    }

    if (msg.t === 'round_start') {
      if (msg.mapId) this._switchMap(msg.mapId);
      if (msg.mode === 'bot_duel') {
        this.pvp.onlineMode = 'bot_duel';
        this.mode = 'bot_duel';
        this._beginOnlineBotDuelRound(msg.round, msg.hostSide);
      } else if (msg.mode === 'coop') {
        this.pvp.onlineMode = 'coop';
        this.mode = 'coop';
        this._beginCoopRound(msg.round, msg.hostSide);
      } else {
        this.pvp.onlineMode = 'pvp';
        this.mode = 'pvp';
        this._beginPvpRound(msg.round, msg.hostSide);
      }
      return;
    }

    if (msg.t === 's') {
      // Remote friend state snapshot (enemy in 1v1 PvP, friendly teammate in 2v2 Co-op)
      this.pvp.remoteTarget = msg;
      const targetFighter = this.mode === 'coop' ? this.teammate : this.bot;
      targetFighter.crouching = Boolean(msg.c);
      targetFighter.sliding = Boolean(msg.sl);
      targetFighter.weaponId = normalizeWeaponId(msg.w);
      targetFighter.hp = msg.hp;
      targetFighter.shield = msg.sh;
      targetFighter.alive = Boolean(msg.alive);
      return;
    }

    if (msg.t === 'bs' && this.pvp.role === 'guest' && Array.isArray(msg.b)) {
      // Self-heal mode if Guest receives Co-op bot snapshots
      if (this.mode !== 'coop' && this.mode !== 'bot_duel') {
        this.mode = 'coop';
        this.pvp.onlineMode = 'coop';
        this.hud.setOnlineModeUI('coop');
      }
      // Host-authoritative dual Echo Bot state snapshots
      for (let i = 0; i < 2; i++) {
        const bs = msg.b[i];
        if (!bs) continue;
        this.pvp.remoteBotTargets[i] = bs;
        const b = this.coopBots[i];
        b.crouching = Boolean(bs.c);
        b.sliding = Boolean(bs.sl);
        b.weaponId = normalizeWeaponId(bs.w);
        b.hp = bs.hp;
        b.shield = bs.sh;
        b.alive = Boolean(bs.alive);
      }
      return;
    }

    if (msg.t === 'bshot' && (this.mode === 'coop' || this.mode === 'bot_duel') && this.pvp.role === 'guest') {
      // Host-authoritative Echo Bot shot VFX + Guest damage application
      const weapon = WEAPONS[normalizeWeaponId(msg.w)] || WEAPONS.viper9;
      this.sfx.playShot(weapon.id, true);
      const rigRef = this.mode === 'bot_duel' ? (msg.i === 0 ? 'teammate' : 0) : msg.i;
      this.renderer.spawnShotFX({
        weapon,
        origin: { x: msg.ox, y: msg.oy, z: msg.oz },
        hitPoint: { x: msg.hx, y: msg.hy, z: msg.hz },
        pelletPoints: msg.pts || null,
        hit: Boolean(msg.hit),
        isHeadshot: Boolean(msg.hs),
        hitShield: Boolean(msg.sh),
        brokeShield: Boolean(msg.br),
      }, false, rigRef);

      if (this.mode === 'coop' && msg.hitGuest && this.phase === 'playing' && this.player.alive && !this.pvp.roundEnded) {
        this._applyIncomingDamageToLocalPlayer(msg.dmg, false, msg.o || null);
        if (!this.player.alive) {
          this.p2p.send({ t: 'down', round: this.pvp.round });
        }
      }
      return;
    }

    if (msg.t === 'bot_duel_end' && this.mode === 'bot_duel') {
      if (msg.round === this.botDuel.round && !this.pvp.roundEnded) {
        this._finishBotDuelRound(msg.winnerIdx, msg.scoreboard || []);
      }
      return;
    }

    if (msg.t === 'shot') {
      const weapon = WEAPONS[normalizeWeaponId(msg.w)] || WEAPONS.viper9;
      this.sfx.playShot(weapon.id, true);
      this.renderer.spawnShotFX({
        weapon,
        origin: { x: msg.ox, y: msg.oy, z: msg.oz },
        hitPoint: { x: msg.hx, y: msg.hy, z: msg.hz },
        pelletPoints: msg.pts || null,
        hit: Boolean(msg.hit),
        isHeadshot: Boolean(msg.hs),
        hitShield: Boolean(msg.sh),
        brokeShield: Boolean(msg.br),
      }, false, this.mode === 'coop' ? 'teammate' : 0);

      if (this.mode === 'coop' && this.pvp.role === 'host') {
        const guestStat = this.pvp.coopStats?.guest;
        if (guestStat) {
          guestStat.shotsFired += 1;
          if (msg.hit) {
            guestStat.shotsHit += 1;
            if (msg.hs) guestStat.headshots += 1;
          }
        }
        // Apply Guest's shot damage to Host-authoritative Echo Bot!
        if (msg.hit && (msg.hitBot === 0 || msg.hitBot === 1) && this.phase === 'playing' && !this.pvp.roundEnded) {
          const targetBot = this.coopBots[msg.hitBot];
          if (targetBot && targetBot.alive) {
            const dmg = Math.max(0, Math.min(140, Number(msg.dmg) || 0));
            const prevShield = targetBot.shield;
            if (prevShield > 0) {
              const absorbed = Math.min(prevShield, dmg);
              targetBot.shield -= absorbed;
              const overflow = dmg - absorbed;
              if (overflow > 0) targetBot.hp = Math.max(0, targetBot.hp - overflow);
              if (targetBot.shield <= 0) targetBot.shieldBrokenRecently = 3.5;
            } else {
              targetBot.hp = Math.max(0, targetBot.hp - dmg);
            }
            targetBot.lastHitTime = performance.now() * 0.001;
            if (guestStat) {
              guestStat.damage += dmg;
              guestStat.totalDamage += dmg;
            }
            if (targetBot.hp <= 0) {
              targetBot.alive = false;
              if (guestStat) {
                guestStat.kills += 1;
                guestStat.totalKills += 1;
              }
            }
          }
        }
      } else if (this.mode === 'pvp') {
        // 1v1 PvP: apply friend's shot damage to our local player
        if (msg.hit && this.phase === 'playing' && this.player.alive && !this.pvp.roundEnded) {
          this._applyIncomingDamageToLocalPlayer(msg.dmg, true, msg.o || this.bot.pos);
        }
      }
      return;
    }

    if (msg.t === 'down' && this.mode === 'coop' && this.pvp.role === 'host') {
      if (msg.round === this.pvp.round && this.teammate.alive) {
        this.teammate.alive = false;
        this.teammate.hp = 0;
        this.teammate.shield = 0;
        const killerKey = this.pvp.lastBotHitGuest === 1 ? 'bot1' : 'bot0';
        const killerStat = this.pvp.coopStats?.[killerKey];
        if (killerStat) {
          killerStat.kills += 1;
          killerStat.totalKills += 1;
        }
      }
      return;
    }

    if (msg.t === 'coop_end' && this.mode === 'coop') {
      if (msg.round === this.pvp.round && !this.pvp.roundEnded) {
        this._finishCoopRound(Boolean(msg.humansWon), msg.scoreboard || []);
      }
      return;
    }

    if (msg.t === 'dead' && this.mode === 'pvp') {
      if (msg.round === this.pvp.round && !this.pvp.roundEnded && (this.phase === 'playing' || this.phase === 'countdown')) {
        this.bot.alive = false;
        this.bot.hp = 0;
        this.bot.shield = 0;
        this._finishPvpRound(true);
      }
    }
  }

  _applyIncomingDamageToLocalPlayer(rawDmg, endPvpOnDeath, sourcePos = null) {
    const dmg = Math.max(0, Math.min(140, Number(rawDmg) || 0));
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

    this.hud.triggerPlayerDamaged(hitShield, sourcePos, this.player.pos, this.lookYaw, { brokeShield, damage: dmg });
    if (brokeShield) {
      this.sfx.playHit({ isHeadshot: false, hitShield: true, brokeShield: true });
    }

    if (this.player.hp <= 0) {
      this.player.alive = false;
      if (endPvpOnDeath) {
        this.p2p.send({ t: 'dead', round: this.pvp.round });
        this._finishPvpRound(false);
      }
    }
  }

  _readyUpOnline() {
    if (!this.pvp.connected) return;
    this.pvp.myReady = true;
    this.p2p.send({ t: 'ready', v: true });

    if (this.pvp.role === 'host' && this.pvp.friendReady) {
      this._hostStartOnlineRound();
    } else {
      this.phase = 'waiting_pvp';
      this.hud.hideOverlays();
      this.hud.setCountdown(`WAITING FOR ${(this.pvp.friendName || 'FRIEND').toUpperCase()}...`);
      if (this.pvp.onlineMode !== 'bot_duel') this._requestLock();
      this.hud.updatePvpReadyStatus(this.pvp.myReady, this.pvp.friendReady, this.pvp.friendName);
    }
  }

  _switchMap(mapId) {
    if (!mapId || mapId === this.currentMapId) return;
    this.currentMapId = mapId;
    this.arena = createArena(mapId);
    this.renderer.loadArena(this.arena);
  }

  _syncRecoilSlidersUI() {
    const m1 = this.weaponRecoilMults[this.loadout[0]] ?? 1.0;
    const m2 = this.weaponRecoilMults[this.loadout[1]] ?? 1.0;
    const p1 = Math.round(m1 * 100);
    const p2 = Math.round(m2 * 100);
    if (this.hud.el.recoil1Slider) this.hud.el.recoil1Slider.value = String(p1);
    if (this.hud.el.recoil1Val) this.hud.el.recoil1Val.textContent = `${p1}%`;
    if (this.hud.el.recoil2Slider) this.hud.el.recoil2Slider.value = String(p2);
    if (this.hud.el.recoil2Val) this.hud.el.recoil2Val.textContent = `${p2}%`;
  }

  _syncScopePickersUI() {
    const syncPicker = (container, weaponId) => {
      if (!container) return;
      const activeScope = normalizeScopeId(this.weaponScopes[weaponId]);
      container.querySelectorAll('.scope-btn').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.scope === activeScope);
      });
    };
    syncPicker(this.hud.el.scopePicker1, this.loadout[0]);
    syncPicker(this.hud.el.scopePicker2, this.loadout[1]);
  }

  _applyLoadoutChange() {
    this.player.loadout = [this.loadout[0], this.loadout[1]];
    this.player.weaponId = this.player.loadout[this.player.activeSlot] || this.loadout[0];
    this.player.reloadTimer = 0;
    this.player.burstRemaining = 0;
    this.player.shotsInBurst = 0;
    this._syncRecoilSlidersUI();
    this._syncScopePickersUI();
    this._syncPracticeUI();
    try { localStorage.setItem('echo_1v1_loadout', JSON.stringify(this.loadout)); } catch {}
  }

  _hostStartOnlineRound() {
    const hostSide = (this.pvp.round % 2 === 1) ? 'south' : 'north';
    const nextMap = pickNextMapId(this.currentMapId);
    this._switchMap(nextMap);
    this.p2p.send({
      t: 'round_start',
      mode: this.pvp.onlineMode,
      round: this.pvp.round,
      hostSide,
      mapId: nextMap,
    });
    if (this.pvp.onlineMode === 'bot_duel') {
      this._beginOnlineBotDuelRound(this.pvp.round, hostSide);
      this.p2p.send({
        t: 'bs',
        b: [packFighterState(this.coopBots[0]), packFighterState(this.coopBots[1])],
      });
    } else if (this.pvp.onlineMode === 'coop') {
      this._beginCoopRound(this.pvp.round, hostSide);
      // Immediately send initial bot snapshot so Guest renders both bots on tick 0
      this.p2p.send({
        t: 'bs',
        b: [packFighterState(this.coopBots[0]), packFighterState(this.coopBots[1])],
      });
    } else {
      this._beginPvpRound(this.pvp.round, hostSide);
    }
  }

  _beginPvpRound(roundNum, hostSide) {
    this.mode = 'pvp';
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

    resetFighter(this.player, mySpawn, this.loadout);
    resetFighter(this.bot, oppSpawn, 'viper9');
    this.bot.isRemote = true;
    this.telemetry.reset();

    this._resetLocalInputForSpawn(mySpawn);
    this.phase = 'countdown';
    this.countdownTimer = 1.8;
    this.hud.hideOverlays();
    this._requestLock();
  }

  _beginCoopRound(roundNum, hostSide) {
    this.mode = 'coop';
    this.pvp.round = roundNum;
    this.pvp.myReady = false;
    this.pvp.friendReady = false;
    this.pvp.roundEnded = false;
    this.pvp.remoteTarget = null;
    this.pvp.remoteBotTargets = [null, null];
    this.hasActiveRound = true;

    const humanSpawns = hostSide === 'south' ? this.arena.spawns.coopSouth : this.arena.spawns.coopNorth;
    const botSpawns = hostSide === 'south' ? this.arena.spawns.coopNorth : this.arena.spawns.coopSouth;

    const mySpawn = this.pvp.role === 'host' ? humanSpawns[0] : humanSpawns[1];
    const tmSpawn = this.pvp.role === 'host' ? humanSpawns[1] : humanSpawns[0];

    resetFighter(this.player, mySpawn, this.loadout);
    resetFighter(this.teammate, tmSpawn, 'viper9');
    this.teammate.isRemote = true;

    resetFighter(this.coopBots[0], botSpawns[0], normalizeWeaponId(this.profile.preferredWeapon));
    resetFighter(this.coopBots[1], botSpawns[1], normalizeWeaponId(this.friendProfile.preferredWeapon));
    const botsAreRemote = this.pvp.role === 'guest';
    this.coopBots[0].isRemote = botsAreRemote;
    this.coopBots[1].isRemote = botsAreRemote;

    if (this.pvp.role === 'host') {
      this._resetCoopRoundCounters();
      this.coopBrains[0].setProfile(this.profile);
      this.coopBrains[1].setProfile(this.friendProfile);
      this.coopBrains[0].reset();
      this.coopBrains[1].reset();
      this.coopBrains[0].aimYaw = botSpawns[0].yaw;
      this.coopBrains[1].aimYaw = botSpawns[1].yaw;
    }

    this.telemetry.reset();
    this._resetLocalInputForSpawn(mySpawn);
    this.phase = 'countdown';
    this.countdownTimer = 1.8;
    this.hud.hideOverlays();
    this._requestLock();
  }

  _resetLocalInputForSpawn(spawn) {
    this.lookYaw = spawn.yaw;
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
    this.pendingSprintPress = false;
    this.sprintToggled = false;
    this.pendingWeaponSlot = 0;
    this.pendingReload = false;
    this.pendingHeal = false;
    this.hud?.clearDirectionalDamage();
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
    recordCareerRound(this.career, metrics, playerWon, 'pvp', this.pvp.friendName || 'Friend');
    this.hud.showPvpRoundSummary(completedRound, playerWon, metrics, this.pvp);
  }

  _createFreshCoopMatchStats() {
    const empty = () => ({
      damage: 0, kills: 0, shotsFired: 0, shotsHit: 0, headshots: 0,
      totalDamage: 0, totalKills: 0,
    });
    return { host: empty(), guest: empty(), bot0: empty(), bot1: empty() };
  }

  _resetCoopRoundCounters() {
    if (!this.pvp.coopStats) this.pvp.coopStats = this._createFreshCoopMatchStats();
    for (const k of ['host', 'guest', 'bot0', 'bot1']) {
      const s = this.pvp.coopStats[k];
      s.damage = 0;
      s.kills = 0;
      s.shotsFired = 0;
      s.shotsHit = 0;
      s.headshots = 0;
    }
    this.pvp.lastBotHitGuest = 0;
  }

  _buildCoopScoreboard(viewerRole) {
    if (!this.pvp.coopStats) return [];
    const st = this.pvp.coopStats;
    const hostName = (this.pvp.myName || 'HOST').toUpperCase();
    const guestName = (this.pvp.friendName || 'FRIEND').toUpperCase();
    const botNames = this._getOnlineBotNames();
    return [
      { id: 'host', name: hostName, team: 'humans', isYou: viewerRole === 'host', ...st.host },
      { id: 'guest', name: guestName, team: 'humans', isYou: viewerRole === 'guest', ...st.guest },
      { id: 'bot0', name: botNames[0], team: 'bots', isYou: false, ...st.bot0 },
      { id: 'bot1', name: botNames[1], team: 'bots', isYou: false, ...st.bot1 },
    ];
  }

  _finishCoopRound(humansWon, remoteScoreboard = null) {
    if (this.pvp.roundEnded) return;
    this.pvp.roundEnded = true;
    this.phase = 'round_over';
    this.hasActiveRound = false;
    this.hud.setCountdown('');
    this.sfx.playRoundEnd(humansWon);

    if (humansWon) this.pvp.myWins += 1;
    else this.pvp.friendWins += 1;

    const completedRound = this.pvp.round;
    this.pvp.round += 1;
    this.pvp.myReady = false;
    this.pvp.friendReady = false;

    if (document.pointerLockElement === this.canvas) {
      document.exitPointerLock?.();
    }

    // Both players evolve their own Echo Bot DNA from how they played in 2v2!
    const metrics = this.telemetry.summarize();
    recordCareerRound(this.career, metrics, humansWon, 'coop', 'Echo Bots');
    const insights = updateProfileFromRound(this.profile, metrics, humansWon);
    this._syncLocalBotToLeaderboard(true);
    this.roundNumber = this.profile.roundsLearned + 1;

    if (this.pvp.role === 'guest') {
      this.p2p.send({ t: 'dna', dna: packProfileForSync(this.profile) });
    }

    const scoreboard = remoteScoreboard
      ? remoteScoreboard.map((r) => ({ ...r, isYou: r.id === this.pvp.role }))
      : this._buildCoopScoreboard(this.pvp.role);

    this.hud.showCoopRoundSummary(completedRound, humansWon, metrics, this.profile, insights, this.pvp, scoreboard);
  }

  _startSandbox() {
    this.sfx.unlock();
    this.mode = 'sandbox';
    this.hasActiveRound = true;
    this._beginSandbox(true);
  }

  _beginSandbox(newMap) {
    if (newMap) this._switchMap(pickNextMapId(this.currentMapId));
    resetFighter(this.player, this.arena.spawns.player, this.loadout);
    // The unused bot stays dead so it is neither rendered nor targeted.
    resetFighter(this.bot, this.arena.spawns.bot, 'viper9');
    this.bot.isRemote = false;
    this.bot.alive = false;
    Object.assign(this.sandbox, { speed: 0, peak: 0, slides: 0, slideJumps: 0, wallBounces: 0 });
    this._resetLocalInputForSpawn(this.arena.spawns.player);
    this.phase = 'playing';
    this.hud.hideOverlays();
    this.hud.setCountdown('');
    this._requestLock();
  }

  _stepSandbox(humanInput, dt, events) {
    const p = this.player;
    const sb = this.sandbox;
    const labEvents = {
      ...events,
      onSlide: (f) => { if (f === p) sb.slides += 1; events.onSlide?.(f); },
      onSlideJump: (f) => { if (f === p) sb.slideJumps += 1; events.onSlideJump?.(f); },
      onWallBounce: (f) => { if (f === p) sb.wallBounces += 1; events.onWallBounce?.(f); },
    };
    stepFighter(p, humanInput, dt, this.arena, null, labEvents);
    p.hp = HEALTH.MAX_HP;
    p.shield = HEALTH.MAX_SHIELD;
    p.ammo[p.weaponId] = WEAPONS[p.weaponId].magSize;
    sb.speed = Math.hypot(p.vel.x, p.vel.z);
    sb.peak = Math.max(sb.peak, sb.speed);
  }

  _canResume() {
    return this.hasActiveRound && this.player.alive && (this.bot.alive || this.mode === 'sandbox');
  }

  _isSoloMode() {
    return this.mode === 'bot' || this.mode === 'practice' || this.mode === 'challenger' || this.mode === 'sandbox';
  }

  _pauseSolo() {
    this.pausedFrom = this.phase;
    // Phase changes first so the pointer-lock handler doesn't treat the release as an ESC menu open.
    this.phase = 'paused';
    this.keys.clear();
    this.mouseButtons.clear();
    this.pendingJumpPress = false;
    this.pendingCrouchPress = false;
    if (document.pointerLockElement === this.canvas) document.exitPointerLock?.();
    this.hud.showPause(true);
  }

  _resumeFromPause() {
    this.phase = this.pausedFrom || 'playing';
    this.hud.showPause(false);
    this._requestLock();
  }

  _exitToMenu() {
    this.hud.showPause(false);
    this.hasActiveRound = false;
    this.mode = 'bot';
    this.phase = 'menu';
    this.hud.setCountdown('');
    this._showMenuOverlay(false);
  }

  _startPractice1v1() {
    this.sfx.unlock();
    this.mode = 'practice';
    this.practice.round = 1;
    this.practice.winsYou = 0;
    this.practice.winsBot = 0;
    this._beginPracticeRound();
  }

  _beginPracticeRound() {
    this.mode = 'practice';
    this.hasActiveRound = true;
    this.practice.profile = createPracticeBotProfile(this.practice.skillPct, this.practice.weaponId);
    this._switchMap(pickNextMapId(this.currentMapId));

    resetFighter(this.player, this.arena.spawns.player, this.loadout);
    resetFighter(this.bot, this.arena.spawns.bot, normalizeWeaponId(this.practice.profile.preferredWeapon));
    this.bot.isRemote = false;
    this.botBrain.setProfile(this.practice.profile);
    this.botBrain.reset();
    this.telemetry.reset();

    this._resetLocalInputForSpawn(this.arena.spawns.player);
    this.phase = 'countdown';
    this.countdownTimer = 1.6;
    this.hud.hideOverlays();
    this._requestLock();
  }

  _finishPracticeRound(playerWon) {
    this.phase = 'round_over';
    this.hasActiveRound = false;
    this.sfx.playRoundEnd(playerWon);
    if (document.pointerLockElement === this.canvas) {
      document.exitPointerLock?.();
    }
    if (playerWon) this.practice.winsYou += 1;
    else this.practice.winsBot += 1;
    this.practice.round += 1;

    const metrics = this.telemetry.summarize();
    const tier = this.practice.profile?.tierLabel || getPracticeTierLabel(this.practice.skillPct);
    recordCareerRound(this.career, metrics, playerWon, 'practice', `PRACTICE ${tier}`);
    this._syncPracticeUI();
    this.hud.showPracticeRoundSummary(this.practice, playerWon, metrics, this.practice.profile);
  }

  _startChallenger1v1(botId) {
    const ranked = this.leaderboard.getRankedList();
    const entry = ranked.find((e) => e.id === botId);
    if (!entry) return;
    this.sfx.unlock();
    this.hud.hideLeaderboard();

    // If challenging your own currently active training bot, train it normally!
    if (entry.id === this.profile.id) {
      this.startNewRound();
      return;
    }

    this.mode = 'challenger';
    this.challenger.botId = entry.id;
    this.challenger.name = entry.name;
    this.challenger.rank = entry.rank;
    this.challenger.entry = entry;
    this.challenger.round = 1;
    this.challenger.winsYou = 0;
    this.challenger.winsBot = 0;
    this._beginChallengerRound();
  }

  _beginChallengerRound() {
    const entry = this.challenger.entry;
    if (!entry) return;
    this.mode = 'challenger';
    this.hasActiveRound = true;
    this._switchMap(pickNextMapId(this.currentMapId));

    resetFighter(this.player, this.arena.spawns.player, this.loadout);
    resetFighter(this.bot, this.arena.spawns.bot, normalizeWeaponId(entry.profile.preferredWeapon));
    this.bot.isRemote = false;
    this.botBrain.setProfile(entry.profile);
    this.botBrain.reset();
    this.telemetry.reset();

    this._resetLocalInputForSpawn(this.arena.spawns.player);
    this.phase = 'countdown';
    this.countdownTimer = 1.6;
    this.hud.hideOverlays();
    this._requestLock();
  }

  _finishChallengerRound(playerWon) {
    this.phase = 'round_over';
    this.hasActiveRound = false;
    this.sfx.playRoundEnd(playerWon);
    if (document.pointerLockElement === this.canvas) {
      document.exitPointerLock?.();
    }
    if (playerWon) this.challenger.winsYou += 1;
    else this.challenger.winsBot += 1;
    this.challenger.round += 1;

    const metrics = this.telemetry.summarize();
    recordCareerRound(this.career, metrics, playerWon, 'challenger', this.challenger.name);
    this.hud.showChallengerRoundSummary(this.challenger, playerWon, metrics, this.challenger.entry);
  }

  _startSoloBotDuel(rivalId) {
    const rival = this.leaderboard.getById(rivalId);
    if (!rival) return;
    this.sfx.unlock();
    this.hud.hideLeaderboard();
    this.mode = 'bot_duel';
    this.botDuel.isOnline = false;
    this.botDuel.botAId = this.profile.id;
    this.botDuel.botBId = rival.id;
    this.botDuel.nameA = (this.profile.botName || 'ECHO-YOU').toUpperCase();
    this.botDuel.nameB = rival.name;
    this.botDuel.profileA = this.profile;
    this.botDuel.profileB = rival.profile;
    this.botDuel.round = 1;
    this.botDuel.winsA = 0;
    this.botDuel.winsB = 0;
    this._resetBotDuelStats();
    this._beginSoloBotDuelRound();
  }

  _beginSoloBotDuelRound() {
    this._switchMap(pickNextMapId(this.currentMapId));
    const hostSide = (this.botDuel.round % 2 === 1) ? 'south' : 'north';
    this._setupBotDuelArena(hostSide, false);
  }

  _beginOnlineBotDuelRound(roundNum, hostSide) {
    this.mode = 'bot_duel';
    this.botDuel.isOnline = true;
    this.botDuel.round = roundNum;
    this.pvp.round = roundNum;
    this.pvp.myReady = false;
    this.pvp.friendReady = false;
    const names = this._getOnlineBotNames();
    this.botDuel.nameA = names[0];
    this.botDuel.nameB = names[1];
    const friendLbId = this._syncFriendBotToLeaderboard(this.pvp.friendName, this.friendProfile);
    this.botDuel.botAId = this.pvp.role === 'host' ? this.profile.id : friendLbId;
    this.botDuel.botBId = this.pvp.role === 'host' ? friendLbId : this.profile.id;
    this.botDuel.profileA = this.profile;
    this.botDuel.profileB = this.friendProfile;
    if (roundNum === 1 && !this.botDuel.stats) this._resetBotDuelStats();
    this._setupBotDuelArena(hostSide, this.pvp.role === 'guest');
  }

  _resetBotDuelStats() {
    const empty = () => ({ damage: 0, kills: 0, shotsFired: 0, shotsHit: 0, headshots: 0, totalDamage: 0, totalKills: 0 });
    this.botDuel.stats = [empty(), empty()];
  }

  _setupBotDuelArena(hostSide, botsAreRemote) {
    this.pvp.roundEnded = false;
    this.pvp.remoteBotTargets = [null, null];
    this.hasActiveRound = true;

    const spawnA = hostSide === 'south' ? this.arena.spawns.player : this.arena.spawns.bot;
    const spawnB = hostSide === 'south' ? this.arena.spawns.bot : this.arena.spawns.player;

    resetFighter(this.coopBots[0], spawnA, normalizeWeaponId(this.botDuel.profileA?.preferredWeapon));
    resetFighter(this.coopBots[1], spawnB, normalizeWeaponId(this.botDuel.profileB?.preferredWeapon));
    this.coopBots[0].isRemote = botsAreRemote;
    this.coopBots[1].isRemote = botsAreRemote;

    if (!this.botDuel.stats) this._resetBotDuelStats();
    for (const s of this.botDuel.stats) {
      s.damage = 0; s.kills = 0; s.shotsFired = 0; s.shotsHit = 0; s.headshots = 0;
    }

    if (!botsAreRemote) {
      this.coopBrains[0].setProfile(this.botDuel.profileA);
      this.coopBrains[1].setProfile(this.botDuel.profileB);
      this.coopBrains[0].reset();
      this.coopBrains[1].reset();
      this.coopBrains[0].aimYaw = spawnA.yaw;
      this.coopBrains[1].aimYaw = spawnB.yaw;
    }

    if (document.pointerLockElement === this.canvas) {
      document.exitPointerLock?.();
    }
    this.phase = 'countdown';
    this.countdownTimer = 1.6;
    this.hud.hideOverlays();
  }

  _buildBotDuelScoreboard() {
    if (!this.botDuel.stats) this._resetBotDuelStats();
    return [
      { name: this.botDuel.nameA, team: 'humans', ...this.botDuel.stats[0] },
      { name: this.botDuel.nameB, team: 'bots', ...this.botDuel.stats[1] },
    ];
  }

  _finishBotDuelRound(winnerIdx, remoteScoreboard = null) {
    if (this.pvp.roundEnded) return;
    this.pvp.roundEnded = true;
    this.phase = 'round_over';
    this.hasActiveRound = false;
    this.hud.setCountdown('');
    this.sfx.playRoundEnd(winnerIdx === 0);

    if (winnerIdx === 0) this.botDuel.winsA += 1;
    else this.botDuel.winsB += 1;

    // Update Leaderboard Elo & Bot Duel W-L (and sync to global leaderboard)!
    const winId = winnerIdx === 0 ? this.botDuel.botAId : this.botDuel.botBId;
    const loseId = winnerIdx === 0 ? this.botDuel.botBId : this.botDuel.botAId;
    this.leaderboard.recordBotDuelResult(winId, loseId);
    if (this.cloudLb?.isConfigured()) {
      const wEntry = this.leaderboard.getById(winId);
      const lEntry = this.leaderboard.getById(loseId);
      if (wEntry) this.cloudLb.upsertBotEntry(wEntry).catch(() => {});
      if (lEntry) this.cloudLb.upsertBotEntry(lEntry).catch(() => {});
    }

    const completedRound = this.botDuel.round;
    this.botDuel.round += 1;
    if (this.botDuel.isOnline) {
      this.pvp.round = this.botDuel.round;
      this.pvp.myReady = false;
      this.pvp.friendReady = false;
    }

    const scoreboard = remoteScoreboard || this._buildBotDuelScoreboard();
    this.hud.showBotDuelSummary(completedRound, winnerIdx, {
      ...this.botDuel,
      myReady: this.pvp.myReady,
      friendReady: this.pvp.friendReady,
      friendName: this.pvp.friendName,
    }, scoreboard);
  }

  _bindEvents() {
    document.addEventListener('pointerlockchange', () => {
      const locked = document.pointerLockElement === this.canvas;
      if (!locked && !this.devPanelOpen && (this.phase === 'playing' || this.phase === 'countdown' || this.phase === 'waiting_pvp')) {
        if (this.phase === 'waiting_pvp') {
          this.pvp.myReady = false;
          this.p2p.send({ t: 'ready', v: false });
          this.hud.setCountdown('');
        }
        this.phase = 'menu';
        this.keys.clear();
        this.mouseButtons.clear();
        this._showMenuOverlay(this.hasActiveRound);
      }
    });

    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
      if (e.repeat) return;
      const code = e.code;

      if (this.phase === 'paused') {
        if (code === 'KeyP' || code === 'Escape') {
          e.preventDefault();
          this._resumeFromPause();
        }
        return;
      }
      if (code === 'KeyP' && this._isSoloMode() && (this.phase === 'playing' || this.phase === 'countdown')) {
        this._pauseSolo();
        return;
      }

      const lbOpen = this.hud.el.leaderboardOverlay && !this.hud.el.leaderboardOverlay.classList.contains('hidden');
      const profOpen = this.hud.el.profileOverlay && !this.hud.el.profileOverlay.classList.contains('hidden');
      if (code === 'Escape' && (lbOpen || profOpen)) {
        if (profOpen) this.hud.hideCareerProfile();
        if (lbOpen) this.hud.hideLeaderboard();
        return;
      }

      if (this.phase === 'round_over' && !lbOpen && !profOpen && (code === 'Space' || code === 'Enter')) {
        e.preventDefault();
        if (this.mode === 'practice') this._beginPracticeRound();
        else if (this.mode === 'challenger') this._beginChallengerRound();
        else if (this.mode === 'bot_duel' && !this.botDuel.isOnline) this._beginSoloBotDuelRound();
        else if (this.mode === 'pvp' || this.mode === 'coop' || this.mode === 'bot_duel') this._readyUpOnline();
        else this.startNewRound();
        return;
      }

      // Spectator camera hotkeys in Bot vs Bot 1v1 mode
      if (this.mode === 'bot_duel' && (this.phase === 'playing' || this.phase === 'countdown')) {
        if (code === 'Digit1') { this.botDuel.camMode = 0; return; }
        if (code === 'Digit2') { this.botDuel.camMode = 1; return; }
        if (code === 'Digit3') { this.botDuel.camMode = 2; return; }
        if (code === 'KeyC' || code === 'Space') { this.botDuel.camMode = (this.botDuel.camMode + 1) % 3; return; }
        if (code === 'Escape') {
          this.phase = 'menu';
          this._showMenuOverlay(this.hasActiveRound);
          return;
        }
      }

      this.keys.add(code);
      if (this.mode === 'sandbox' && this.phase === 'playing') {
        if (code === 'KeyT') { this._beginSandbox(false); return; }
        if (code === 'KeyN') { this._switchMap(pickNextMapId(this.currentMapId)); this._beginSandbox(false); return; }
      }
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

    window.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== this.canvas) return;
      this.usingController = false;
      const adsT = this.player.adsBlend || 0;
      const scopeScale = SCOPES[normalizeScopeId(this.weaponScopes[this.player.weaponId])]?.adsSensScale ?? 1.0;
      const effSens = this.sensitivity * (1 - adsT) + (this.adsSensitivity * scopeScale) * adsT;
      const sensScale = 0.0021 * effSens;
      const dyaw = -e.movementX * sensScale;
      const dpitch = -e.movementY * sensScale;
      this.framePlayerYawDelta += Math.abs(dyaw);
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
      this.pendingWeaponSlot = this.player.activeSlot === 0 ? 2 : 1;
    }, { passive: true });

    // Primary Play / Resume button
    this.hud.el.btnPlay.addEventListener('click', () => {
      this.sfx.unlock();
      if ((this.mode === 'pvp' || this.mode === 'coop' || this.mode === 'bot_duel') && this.pvp.connected) {
        if (this.hasActiveRound) this.resumeRound();
        else this._readyUpOnline();
        return;
      }
      if (this.mode === 'bot_duel' && !this.botDuel.isOnline && this.hasActiveRound) {
        this.phase = 'playing';
        this.hud.hideOverlays();
        return;
      }
      if (this._canResume()) {
        this.resumeRound();
      } else {
        this.startNewRound();
      }
    });

    this.hud.el.btnNextRound.addEventListener('click', () => {
      this.sfx.unlock();
      if (this.mode === 'practice') this._beginPracticeRound();
      else if (this.mode === 'challenger') this._beginChallengerRound();
      else if (this.mode === 'bot_duel' && !this.botDuel.isOnline) this._beginSoloBotDuelRound();
      else if (this.mode === 'pvp' || this.mode === 'coop' || this.mode === 'bot_duel') this._readyUpOnline();
      else this.startNewRound();
    });

    // Practice Bot skill slider, weapon selector & launch button
    const onPracticeSkillInput = (e) => {
      this.practice.skillPct = Math.max(0, Math.min(100, parseInt(e.target.value, 10) || 0));
      this._syncPracticeUI();
      try { localStorage.setItem('echo_1v1_practice_skill', String(this.practice.skillPct)); } catch {}
    };
    this.hud.el.practiceSkillSlider?.addEventListener('input', onPracticeSkillInput);
    this.hud.el.roPracticeSkillSlider?.addEventListener('input', onPracticeSkillInput);
    this.hud.el.practiceWeaponSelect?.addEventListener('change', (e) => {
      const val = e.target.value;
      this.practice.weaponId = (val === 'random' || WEAPONS[val]) ? val : 'random';
      this._syncPracticeUI();
      try { localStorage.setItem('echo_1v1_practice_weapon', this.practice.weaponId); } catch {}
    });
    this.hud.el.btnPlayPractice?.addEventListener('click', () => {
      this._startPractice1v1();
    });
    this.hud.el.btnPlaySandbox?.addEventListener('click', () => {
      this._startSandbox();
    });
    this.hud.el.btnPauseResume?.addEventListener('click', () => this._resumeFromPause());
    this.hud.el.btnPauseExit?.addEventListener('click', () => this._exitToMenu());

    this.hud.el.btnOpenMenu.addEventListener('click', () => {
      this.phase = 'menu';
      this._showMenuOverlay(false);
    });

    this.hud.el.btnResetDna.addEventListener('click', () => {
      const resetProf = resetProfileStorage(this.profile);
      const idx = this.registeredBots.findIndex((b) => b.id === resetProf.id);
      if (idx >= 0) this.registeredBots[idx] = resetProf;
      this.profile = resetProf;
      this.leaderboard.resetBotEntry(this.profile);
      this._syncLocalBotToLeaderboard(true);
      this.botBrain.setProfile(this.profile);
      this.coopBrains[0].setProfile(this.profile);
      this.roundNumber = 1;
      if (this.mode === 'bot') this.hasActiveRound = false;
      this._showMenuOverlay(false);
    });

    this.hud.el.selectActiveBot?.addEventListener('change', (e) => {
      this._selectActiveBot(e.target.value);
    });

    this.hud.el.btnRegisterBot?.addEventListener('click', () => {
      this._registerNewBot(this.hud.el.inputNewBotName?.value || '');
    });

    this.hud.el.inputNewBotName?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') this._registerNewBot(this.hud.el.inputNewBotName?.value || '');
    });

    // Leaderboard modal triggers, live search, and Bot Code share/import
    const renderLb = () => {
      this._syncLocalBotToLeaderboard(false);
      const query = this.hud.el.inputLbSearch?.value || '';
      this._lbFilteredCache = this.hud.showLeaderboard(
        this.leaderboard.getRankedList(),
        this.profile.id,
        {
          onFightBot: (id) => this._startChallenger1v1(id),
          onWatchBot: (id) => this._startSoloBotDuel(id),
          onSelectTrainBot: (id) => {
            this.hud.hideLeaderboard();
            this._selectActiveBot(id);
          },
        },
        query
      ) || [];
    };
    this._renderLeaderboardFn = renderLb;
    const openLb = () => {
      this.hud.setLeaderboardFeedback('');
      renderLb();
      this._syncGlobalLeaderboard({ pushLocal: true, silent: false });
      this.hud.el.inputLbSearch?.focus();
    };
    this.hud.el.btnOpenLeaderboard?.addEventListener('click', openLb);
    this.hud.el.btnRoLeaderboard?.addEventListener('click', openLb);
    this.hud.el.btnRefreshLb?.addEventListener('click', () => {
      this._syncGlobalLeaderboard({ pushLocal: true, silent: false });
    });
    this.hud.el.btnCloseLeaderboard?.addEventListener('click', () => this.hud.hideLeaderboard());

    // Lifetime Career Profile & Coaching Modal
    const openCareer = () => {
      this._resetCareerArmed = false;
      if (this.hud.el.btnResetCareer) this.hud.el.btnResetCareer.textContent = 'Reset Career Stats';
      this.hud.showCareerProfile(this.career, this.pvp?.myName || 'PLAYER');
    };
    this.hud.el.btnOpenProfile?.addEventListener('click', openCareer);
    this.hud.el.btnRoProfile?.addEventListener('click', openCareer);
    this.hud.el.btnCloseProfile?.addEventListener('click', () => this.hud.hideCareerProfile());
    this.hud.el.btnCloseProfileBottom?.addEventListener('click', () => this.hud.hideCareerProfile());
    this.hud.el.btnResetCareer?.addEventListener('click', () => {
      if (!this._resetCareerArmed) {
        this._resetCareerArmed = true;
        this.hud.el.btnResetCareer.textContent = 'Confirm Reset?';
        return;
      }
      this._resetCareerArmed = false;
      this.hud.el.btnResetCareer.textContent = 'Reset Career Stats';
      this.career = resetCareerProfile();
      this.hud.showCareerProfile(this.career, this.pvp?.myName || 'PLAYER');
    });

    this.hud.el.inputLbSearch?.addEventListener('input', () => renderLb());
    this.hud.el.inputLbSearch?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && this._lbFilteredCache.length > 0) {
        e.preventDefault();
        this._startChallenger1v1(this._lbFilteredCache[0].id);
      }
    });

    this.hud.el.btnCopyBotCode?.addEventListener('click', async () => {
      const code = encodeBotCode(this.profile);
      try {
        await navigator.clipboard.writeText(code);
        this.hud.setLeaderboardFeedback(`Copied ${this.profile.botName}'s Bot Code! Send it to a friend to let them 1v1 your bot.`);
      } catch {
        if (this.hud.el.inputBotCode) {
          this.hud.el.inputBotCode.value = code;
          this.hud.el.inputBotCode.select();
        }
        this.hud.setLeaderboardFeedback('Bot Code placed in box — press Cmd+C / Ctrl+C to copy.');
      }
    });

    this.hud.el.btnImportBotCode?.addEventListener('click', () => {
      const raw = this.hud.el.inputBotCode?.value || '';
      const decoded = decodeBotCode(raw);
      if (!decoded) {
        this.hud.setLeaderboardFeedback('Invalid Bot Code — make sure it starts with ECHO1:', true);
        return;
      }
      const slug = decoded.name.toLowerCase().replace(/[^a-z0-9]+/g, '_') || Date.now().toString(36);
      const id = `imported_${slug}`;
      this.leaderboard.upsertBot({
        id,
        name: decoded.name,
        owner: decoded.owner,
        source: 'friend',
        profile: decoded.profile,
      });
      if (this.hud.el.inputBotCode) this.hud.el.inputBotCode.value = '';
      this.hud.setLeaderboardFeedback(`Imported ${decoded.name}! Click "Fight 1v1" below to challenge it.`);
      renderLb();
    });

    // Spectator Camera buttons
    this.hud.el.btnCam0?.addEventListener('click', () => { this.botDuel.camMode = 0; });
    this.hud.el.btnCam1?.addEventListener('click', () => { this.botDuel.camMode = 1; });
    this.hud.el.btnCam2?.addEventListener('click', () => { this.botDuel.camMode = 2; });
    this.hud.el.btnSpecMenu?.addEventListener('click', () => {
      this.phase = 'menu';
      this._showMenuOverlay(this.hasActiveRound);
    });

    // Online Mode Toggle (1v1 Duel vs 2v2 Co-op vs Bot vs Bot)
    this.hud.el.btnModePvp?.addEventListener('click', () => {
      if (this.pvp.connected && this.pvp.role === 'guest') return;
      this._setOnlineMode('pvp', false);
    });
    this.hud.el.btnModeCoop?.addEventListener('click', () => {
      if (this.pvp.connected && this.pvp.role === 'guest') return;
      this._setOnlineMode('coop', false);
    });
    this.hud.el.btnModeBotDuel?.addEventListener('click', () => {
      if (this.pvp.connected && this.pvp.role === 'guest') return;
      this._setOnlineMode('bot_duel', false);
    });

    // Display Name Input
    this.hud.el.inputPlayerName?.addEventListener('input', (e) => {
      const clean = sanitizeName(e.target.value);
      this.pvp.myName = clean;
      for (const b of this.registeredBots) {
        b.trainerName = clean || 'You';
      }
      saveRegisteredBots(this.registeredBots);
      this._syncLocalBotToLeaderboard(false);
      try { localStorage.setItem('echo_1v1_player_name', clean); } catch {}
      if (this.pvp.connected) {
        this.p2p.send({ t: 'hello', ver: PROTO_VER, name: clean });
      }
    });
    this.hud.el.inputPlayerName?.addEventListener('change', () => {
      this._syncLocalBotToLeaderboard(true);
    });

    // Room Buttons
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
      this.hud.setPvpLobbyState({
        inRoom: true,
        inviteUrl: '',
        connected: false,
        onlineMode: this.pvp.onlineMode,
      });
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

    // Tuning Sliders & Selects
    this.hud.el.sensSlider.addEventListener('input', (e) => {
      this.sensitivity = parseFloat(e.target.value);
      this.hud.el.sensVal.textContent = this.sensitivity.toFixed(2);
      try { localStorage.setItem('echo_1v1_mouse_sens', String(this.sensitivity)); } catch {}
    });

    this.hud.el.adsSensSlider?.addEventListener('input', (e) => {
      this.adsSensitivity = parseFloat(e.target.value);
      this.hud.el.adsSensVal.textContent = this.adsSensitivity.toFixed(2);
      try { localStorage.setItem('echo_1v1_mouse_ads_sens', String(this.adsSensitivity)); } catch {}
    });

    this.hud.el.gpSensSlider?.addEventListener('input', (e) => {
      this.gamepad.sensitivity = parseFloat(e.target.value);
      this.hud.el.gpSensVal.textContent = this.gamepad.sensitivity.toFixed(2);
      try { localStorage.setItem('echo_1v1_gp_sens', String(this.gamepad.sensitivity)); } catch {}
    });

    this.hud.el.gpAdsSensSlider?.addEventListener('input', (e) => {
      this.gamepad.adsSensitivity = parseFloat(e.target.value);
      this.hud.el.gpAdsSensVal.textContent = this.gamepad.adsSensitivity.toFixed(2);
      try { localStorage.setItem('echo_1v1_gp_ads_sens', String(this.gamepad.adsSensitivity)); } catch {}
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

    this.hud.el.gpAimAssistStrengthSlider?.addEventListener('input', (e) => {
      const pct = parseInt(e.target.value, 10);
      this.gamepad.aimAssistStrength = pct / 100;
      this.hud.el.gpAimAssistStrengthVal.textContent = `${pct}%`;
      try { localStorage.setItem('echo_1v1_gp_aa_strength', String(this.gamepad.aimAssistStrength)); } catch {}
    });

    this.hud.el.gpAutoRun?.addEventListener('change', (e) => {
      this.gamepad.autoRun = Boolean(e.target.checked);
      this.sprintToggled = false;
      try { localStorage.setItem('echo_1v1_gp_autorun', this.gamepad.autoRun ? '1' : '0'); } catch {}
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

    this.hud.el.loadout1?.addEventListener('change', (e) => {
      if (WEAPONS[e.target.value]) {
        this.loadout[0] = e.target.value;
        this._applyLoadoutChange();
      }
    });

    this.hud.el.loadout2?.addEventListener('change', (e) => {
      if (WEAPONS[e.target.value]) {
        this.loadout[1] = e.target.value;
        this._applyLoadoutChange();
      }
    });

    const onRecoilSlider = (slotIdx, e) => {
      const pct = Math.max(0, Math.min(200, parseInt(e.target.value, 10) || 0));
      const wid = this.loadout[slotIdx];
      this.weaponRecoilMults[wid] = pct / 100;
      this.player.weaponRecoilMults = this.weaponRecoilMults;
      this._syncRecoilSlidersUI();
      try { localStorage.setItem('echo_1v1_weapon_recoil_v2', JSON.stringify(this.weaponRecoilMults)); } catch {}
    };
    this.hud.el.recoil1Slider?.addEventListener('input', (e) => onRecoilSlider(0, e));
    this.hud.el.recoil2Slider?.addEventListener('input', (e) => onRecoilSlider(1, e));

    const bindScopePicker = (container) => {
      container?.addEventListener('click', (e) => {
        const btn = e.target.closest?.('.scope-btn');
        if (!btn) return;
        const slotIdx = parseInt(btn.dataset.slot, 10) || 0;
        const scopeId = normalizeScopeId(btn.dataset.scope);
        const wid = this.loadout[slotIdx];
        this.weaponScopes[wid] = scopeId;
        this.player.weaponScopes = this.weaponScopes;
        this._syncScopePickersUI();
        try { localStorage.setItem('echo_1v1_weapon_scopes_v1', JSON.stringify(this.weaponScopes)); } catch {}
      });
    };
    bindScopePicker(this.hud.el.scopePicker1);
    bindScopePicker(this.hud.el.scopePicker2);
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
    this.mode = 'bot';
    this.hasActiveRound = true;
    // Randomly cycle to a fresh arena map every round
    this._switchMap(pickNextMapId(this.currentMapId));
    resetFighter(this.player, this.arena.spawns.player, this.loadout);
    resetFighter(this.bot, this.arena.spawns.bot, normalizeWeaponId(this.profile.preferredWeapon));
    this.bot.isRemote = false;
    this.botBrain.setProfile(this.profile);
    this.botBrain.reset();
    this.telemetry.reset();

    this._resetLocalInputForSpawn(this.arena.spawns.player);
    this.phase = 'countdown';
    this.countdownTimer = 1.6;
    this.hud.hideOverlays();
    this._requestLock();
  }

  resumeRound() {
    this.phase = 'playing';
    this.hud.hideOverlays();
    if (this.mode !== 'bot_duel') this._requestLock();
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

    // L3 sprint: starts a sprint when Auto-Run is off; pressing it again keeps sprinting (only releasing the stick ends it).
    const sprintPress = this.pendingSprintPress;
    this.pendingSprintPress = false;
    if (inp.moveForward <= 0.35) this.sprintToggled = false;
    if (sprintPress && !this.gamepad.autoRun) this.sprintToggled = true;
    if (sprintPress && (this.gamepad.autoRun || this.sprintToggled)) this.crouchToggled = false;

    if (this.crouchMode === 'toggle') {
      if (this.pendingCrouchPress) {
        this.crouchToggled = !this.crouchToggled;
      }
      inp.crouch = this.crouchToggled;
      if (this.pendingJumpPress) {
        this.crouchToggled = false;
      }
    } else {
      inp.crouch = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || Boolean(gp && gp.crouch);
    }
    inp.sprint = inp.moveForward > 0.35 && (!gpMoving || this.gamepad.autoRun || this.sprintToggled);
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
        const botRigIdx = info.shooter.id === 'bot1' ? 1 : 0;
        const renderRig = this.mode === 'bot_duel' ? (botRigIdx === 0 ? 'teammate' : 0) : botRigIdx;
        this.sfx.playShot(info.weapon.id, !isPlayer);
        this.renderer.spawnShotFX(info, isPlayer, renderRig);

        if (isPlayer) {
          this.pendingRecoilYaw += info.recoilYawRad;
          this.pendingRecoilPitch += info.recoilPitchRad;
          const recoverRatio = info.weapon.recoilRecoverRatio ?? 0.35;
          const maxRecover = info.weapon.semiAuto ? 0.12 : 0.065;
          this.recoilRecoverPitch = Math.min(maxRecover, this.recoilRecoverPitch + info.recoilPitchRad * recoverRatio);
          this.telemetry.recordShot(info, this.player.adsBlend > 0.35);

          if (info.hit) {
            this.sfx.playHit(info);
            this.hud.triggerHitmarker(info);
            if (this.combatIndicators.cfg.enabled) {
              this.combatIndicators.registerHit(info);
            } else {
              const screenPos = this.renderer.projectToScreen(info.hitPoint);
              this.hud.spawnDamageNumber(screenPos, info.damage, info);
            }
          }

          // Track Host's own 2v2 Co-op scoreboard stats
          if (this.mode === 'coop' && this.pvp.role === 'host' && this.pvp.coopStats) {
            const hs = this.pvp.coopStats.host;
            hs.shotsFired += 1;
            if (info.hit) {
              hs.shotsHit += 1;
              hs.damage += info.damage;
              hs.totalDamage += info.damage;
              if (info.isHeadshot) hs.headshots += 1;
              if (info.target && !info.target.alive) {
                hs.kills += 1;
                hs.totalKills += 1;
              }
            }
          }

          if ((this.mode === 'pvp' || this.mode === 'coop') && this.pvp.connected) {
            const hitBot = this.mode === 'coop' && info.hit
              ? (info.target?.id === 'bot1' ? 1 : 0)
              : -1;
            const pts = info.pelletPoints
              ? info.pelletPoints.map((pt) => ({ x: r2(pt.x), y: r2(pt.y), z: r2(pt.z) }))
              : undefined;
            this.p2p.send({
              t: 'shot',
              w: info.weapon.id,
              ox: r3(info.origin.x), oy: r3(info.origin.y), oz: r3(info.origin.z),
              hx: r3(info.hitPoint.x), hy: r3(info.hitPoint.y), hz: r3(info.hitPoint.z),
              pts,
              hit: info.hit ? 1 : 0,
              hitBot,
              dmg: info.damage,
              hs: info.isHeadshot ? 1 : 0,
              sh: info.hitShield ? 1 : 0,
              br: info.brokeShield ? 1 : 0,
            });
          }
        } else {
          // Bot fired
          if (this.mode === 'bot_duel') {
            const dStat = this.botDuel.stats?.[botRigIdx];
            if (dStat) {
              dStat.shotsFired += 1;
              if (info.hit) {
                dStat.shotsHit += 1;
                dStat.damage += info.damage;
                dStat.totalDamage += info.damage;
                if (info.isHeadshot) dStat.headshots += 1;
                if (info.target && !info.target.alive) {
                  dStat.kills += 1;
                  dStat.totalKills += 1;
                }
              }
            }
            if (this.botDuel.isOnline && this.pvp.role === 'host' && this.pvp.connected) {
              const pts = info.pelletPoints
                ? info.pelletPoints.map((pt) => ({ x: r2(pt.x), y: r2(pt.y), z: r2(pt.z) }))
                : undefined;
              this.p2p.send({
                t: 'bshot',
                i: botRigIdx,
                w: info.weapon.id,
                ox: r3(info.origin.x), oy: r3(info.origin.y), oz: r3(info.origin.z),
                hx: r3(info.hitPoint.x), hy: r3(info.hitPoint.y), hz: r3(info.hitPoint.z),
                pts,
                hit: info.hit ? 1 : 0,
                dmg: info.damage,
                hs: info.isHeadshot ? 1 : 0,
                sh: info.hitShield ? 1 : 0,
                br: info.brokeShield ? 1 : 0,
              });
            }
          }
          const hitHost = info.hit && info.target?.id === 'player';
          const hitGuest = info.hit && info.target?.id === 'teammate';
          if (hitHost) {
            this.hud.triggerPlayerDamaged(
              info.hitShield,
              info.origin || info.shooter?.pos || null,
              this.player.pos,
              this.lookYaw,
              { brokeShield: info.brokeShield, damage: info.damage }
            );
            if (info.brokeShield) {
              this.sfx.playHit({ isHeadshot: false, hitShield: true, brokeShield: true });
            }
          }
          if (this.mode === 'coop' && this.pvp.role === 'host' && this.pvp.connected) {
            const bStat = this.pvp.coopStats?.[botRigIdx === 1 ? 'bot1' : 'bot0'];
            if (bStat) {
              bStat.shotsFired += 1;
              if (info.hit) {
                bStat.shotsHit += 1;
                bStat.damage += info.damage;
                bStat.totalDamage += info.damage;
                if (info.isHeadshot) bStat.headshots += 1;
                if (hitHost && !this.player.alive) {
                  bStat.kills += 1;
                  bStat.totalKills += 1;
                }
                if (hitGuest) this.pvp.lastBotHitGuest = botRigIdx;
              }
            }
            const pts = info.pelletPoints
              ? info.pelletPoints.map((pt) => ({ x: r2(pt.x), y: r2(pt.y), z: r2(pt.z) }))
              : undefined;
            this.p2p.send({
              t: 'bshot',
              i: botRigIdx,
              w: info.weapon.id,
              ox: r3(info.origin.x), oy: r3(info.origin.y), oz: r3(info.origin.z),
              hx: r3(info.hitPoint.x), hy: r3(info.hitPoint.y), hz: r3(info.hitPoint.z),
              pts,
              hit: info.hit ? 1 : 0,
              hitGuest: hitGuest ? 1 : 0,
              dmg: info.damage,
              hs: info.isHeadshot ? 1 : 0,
              sh: info.hitShield ? 1 : 0,
              br: info.brokeShield ? 1 : 0,
            });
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
    recordCareerRound(this.career, metrics, playerWon, 'bot', this.profile.botName || 'ECHO-BOT');
    const completedRound = this.roundNumber;
    const insights = updateProfileFromRound(this.profile, metrics, playerWon);
    this._syncLocalBotToLeaderboard(true);
    this.roundNumber = this.profile.roundsLearned + 1;

    const rank = this.leaderboard.getRankOf(this.profile.id);
    this.hud.showRoundSummary(completedRound, playerWon, metrics, this.profile, insights, { rank });
  }

  _interpRemoteFighter(fighter, tgt, dt) {
    fighter.prevPos.x = fighter.pos.x;
    fighter.prevPos.y = fighter.pos.y;
    fighter.prevPos.z = fighter.pos.z;
    if (!tgt) return;

    const blend = Math.min(1, dt * 22);
    const predX = tgt.x + (tgt.vx || 0) * 0.018;
    const predY = tgt.y + (tgt.vy || 0) * 0.018;
    const predZ = tgt.z + (tgt.vz || 0) * 0.018;

    fighter.pos.x += (predX - fighter.pos.x) * blend;
    fighter.pos.y += (predY - fighter.pos.y) * blend;
    fighter.pos.z += (predZ - fighter.pos.z) * blend;
    fighter.vel.x = tgt.vx || 0;
    fighter.vel.y = tgt.vy || 0;
    fighter.vel.z = tgt.vz || 0;
    fighter.yaw = wrapAngle(fighter.yaw + wrapAngle(tgt.yaw - fighter.yaw) * blend);
    fighter.pitch += (tgt.pitch - fighter.pitch) * blend;
    fighter.currentHeight += ((tgt.h || 1.8) - fighter.currentHeight) * blend;
  }

  _sendPlayerStateTick(dt) {
    if (!this.pvp.connected) return;
    this.pvp.stateSendAccum += dt;
    if (this.pvp.stateSendAccum < 1 / 45) return;
    this.pvp.stateSendAccum = 0;

    this.p2p.send({ t: 's', ...packFighterState(this.player) });
  }

  _sendCoopBotsStateTick(dt) {
    if ((this.mode !== 'coop' && this.mode !== 'bot_duel') || this.pvp.role !== 'host' || !this.pvp.connected) return;
    this.pvp.botStateSendAccum += dt;
    if (this.pvp.botStateSendAccum < 1 / 36) return;
    this.pvp.botStateSendAccum = 0;

    this.p2p.send({
      t: 'bs',
      b: [packFighterState(this.coopBots[0]), packFighterState(this.coopBots[1])],
    });
  }

  _pickNearestAliveTarget(fromFighter, candidates) {
    let best = null;
    let bestScore = Infinity;
    const fEye = getEyePosition(fromFighter);
    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i];
      if (!c || !c.alive) continue;
      const dist = Math.hypot(c.pos.x - fromFighter.pos.x, c.pos.z - fromFighter.pos.z);
      const cChest = { x: c.pos.x, y: c.pos.y + c.currentHeight * 0.65, z: c.pos.z };
      const los = hasLineOfSight(this.arena, fEye, cChest);
      const score = dist - (los ? 6.0 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = c;
      }
    }
    return best || candidates[0];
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
        this._interpRemoteFighter(this.bot, this.pvp.remoteTarget, dt);
        this._sendPlayerStateTick(dt);
      } else if (this.mode === 'coop') {
        this._interpRemoteFighter(this.teammate, this.pvp.remoteTarget, dt);
        this._sendPlayerStateTick(dt);
        if (this.pvp.role === 'host') {
          this._sendCoopBotsStateTick(dt);
        } else {
          this._interpRemoteFighter(this.coopBots[0], this.pvp.remoteBotTargets[0], dt);
          this._interpRemoteFighter(this.coopBots[1], this.pvp.remoteBotTargets[1], dt);
        }
      } else if (this.mode === 'bot_duel') {
        if (this.botDuel.isOnline && this.pvp.role === 'host') {
          this._sendCoopBotsStateTick(dt);
        } else if (this.botDuel.isOnline && this.pvp.role === 'guest') {
          this._interpRemoteFighter(this.coopBots[0], this.pvp.remoteBotTargets[0], dt);
          this._interpRemoteFighter(this.coopBots[1], this.pvp.remoteBotTargets[1], dt);
        }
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

    if (this.mode === 'bot_duel') {
      const simulateLocally = !this.botDuel.isOnline || this.pvp.role === 'host';
      if (simulateLocally) {
        const b0 = this.coopBots[0];
        const b1 = this.coopBots[1];
        const i0 = this.coopBrains[0].computeInput(b0, b1, dt, this.arena);
        const i1 = this.coopBrains[1].computeInput(b1, b0, dt, this.arena);
        stepFighter(b0, i0, dt, this.arena, b1, events);
        stepFighter(b1, i1, dt, this.arena, b0, events);
        if (this.botDuel.isOnline) this._sendCoopBotsStateTick(dt);

        if (!b1.alive || !b0.alive) {
          const winnerIdx = b0.alive ? 0 : 1;
          const scoreboard = this._buildBotDuelScoreboard();
          if (this.botDuel.isOnline) {
            this.p2p.send({ t: 'bot_duel_end', winnerIdx, round: this.botDuel.round, scoreboard });
          }
          this._finishBotDuelRound(winnerIdx, scoreboard);
        }
      } else {
        this._interpRemoteFighter(this.coopBots[0], this.pvp.remoteBotTargets[0], dt);
        this._interpRemoteFighter(this.coopBots[1], this.pvp.remoteBotTargets[1], dt);
      }
      return;
    }

    const humanInput = this._sampleHumanInput();

    if (this.mode === 'sandbox') {
      this._stepSandbox(humanInput, dt, events);
      return;
    }

    if (this.mode === 'coop') {
      if (this.player.alive) {
        stepFighter(this.player, humanInput, dt, this.arena, this.coopBots, events);
      }
      this._interpRemoteFighter(this.teammate, this.pvp.remoteTarget, dt);
      this._sendPlayerStateTick(dt);

      if (this.pvp.role === 'host') {
        const humans = [this.player, this.teammate];
        for (let i = 0; i < 2; i++) {
          const b = this.coopBots[i];
          if (!b.alive) continue;
          const target = this._pickNearestAliveTarget(b, humans);
          const bInp = this.coopBrains[i].computeInput(b, target, dt, this.arena);
          stepFighter(b, bInp, dt, this.arena, humans, events);
        }
        this._sendCoopBotsStateTick(dt);

        if (!this.coopBots[0].alive && !this.coopBots[1].alive) {
          const scoreboard = this._buildCoopScoreboard('host');
          this.p2p.send({ t: 'coop_end', humansWon: true, round: this.pvp.round, scoreboard });
          this._finishCoopRound(true, scoreboard);
          return;
        }
        if (!this.player.alive && !this.teammate.alive) {
          const scoreboard = this._buildCoopScoreboard('host');
          this.p2p.send({ t: 'coop_end', humansWon: false, round: this.pvp.round, scoreboard });
          this._finishCoopRound(false, scoreboard);
          return;
        }
      } else {
        this._interpRemoteFighter(this.coopBots[0], this.pvp.remoteBotTargets[0], dt);
        this._interpRemoteFighter(this.coopBots[1], this.pvp.remoteBotTargets[1], dt);
      }

      if (this.player.alive) {
        const nearestBot = this._pickNearestAliveTarget(this.player, this.coopBots);
        this.telemetry.recordTick(this.player, nearestBot, humanInput, dt, this.arena);
      } else if (this.teammate.alive) {
        this.hud.setCountdown(`SPECTATING ${(this.pvp.friendName || 'TEAMMATE').toUpperCase()}`);
      }
      return;
    }

    if (this.mode === 'pvp') {
      stepFighter(this.player, humanInput, dt, this.arena, this.bot, events);
      this._interpRemoteFighter(this.bot, this.pvp.remoteTarget, dt);
      this._sendPlayerStateTick(dt);
      this.telemetry.recordTick(this.player, this.bot, humanInput, dt, this.arena);
      return;
    }

    // Solo vs Echo Bot OR Leaderboard Challenger 1v1
    const botInput = this.botBrain.computeInput(this.bot, this.player, dt, this.arena);
    stepFighter(this.player, humanInput, dt, this.arena, this.bot, events);
    stepFighter(this.bot, botInput, dt, this.arena, this.player, events);
    this.telemetry.recordTick(this.player, this.bot, humanInput, dt, this.arena);

    if (!this.bot.alive) {
      if (this.mode === 'practice') this._finishPracticeRound(true);
      else if (this.mode === 'challenger') this._finishChallengerRound(true);
      else this._finishBotRound(true);
    } else if (!this.player.alive) {
      if (this.mode === 'practice') this._finishPracticeRound(false);
      else if (this.mode === 'challenger') this._finishChallengerRound(false);
      else this._finishBotRound(false);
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

    if (this.phase === 'paused') {
      if (gp.pausePressed || gp.confirmPressed) this._resumeFromPause();
      return;
    }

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
        this._showMenuOverlay(this.hasActiveRound);
        return;
      } else if (this.phase === 'menu' && this.hasActiveRound) {
        this.resumeRound();
        return;
      }
    }

    if (gp.confirmPressed) {
      if (this.phase === 'menu') {
        if ((this.mode === 'pvp' || this.mode === 'coop') && this.pvp.connected) {
          if (this.hasActiveRound) this.resumeRound();
          else this._readyUpOnline();
        } else if (this._canResume()) {
          this.resumeRound();
        } else {
          this.startNewRound();
        }
        return;
      }
      if (this.phase === 'round_over') {
        if (this.mode === 'practice') this._beginPracticeRound();
        else if (this.mode === 'challenger') this._beginChallengerRound();
        else if (this.mode === 'bot_duel' && !this.botDuel.isOnline) this._beginSoloBotDuelRound();
        else if (this.mode === 'pvp' || this.mode === 'coop' || this.mode === 'bot_duel') this._readyUpOnline();
        else this.startNewRound();
        return;
      }
    }

    if (this.phase === 'playing' || this.phase === 'countdown' || this.phase === 'waiting_pvp') {
      if (this.usingController) {
        const prevYaw = this.lookYaw;
        const prevPitch = this.lookPitch;
        const aimTargets = this.mode === 'coop' ? this.coopBots : this.bot;
        const res = this.gamepad.applyLook(
          gp,
          this.lookYaw,
          this.lookPitch,
          frameDt,
          this.player,
          aimTargets,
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
      if (gp.sprintPressed) this.pendingSprintPress = true;
      if (gp.reloadPressed) this.pendingReload = true;
      if (gp.healPressed) this.pendingHeal = true;
      if (gp.switchPressed) this.pendingWeaponSlot = this.player.activeSlot === 0 ? 2 : 1;
    }
  }

  _applySmoothRecoil(frameDt) {
    const instYawRateDeg = (this.framePlayerYawDelta * (180 / Math.PI)) / Math.max(0.004, frameDt);
    this.framePlayerYawDelta = 0;
    const rateAlpha = Math.min(1, frameDt * 15);
    this.smoothAimYawRateDeg += (instYawRateDeg - this.smoothAimYawRateDeg) * rateAlpha;

    if (this.phase !== 'playing') return;

    const kickFrac = Math.min(1, frameDt * 28);
    if (Math.abs(this.pendingRecoilYaw) > 1e-5 || Math.abs(this.pendingRecoilPitch) > 1e-5) {
      const dy = this.pendingRecoilYaw * kickFrac;
      const dp = this.pendingRecoilPitch * kickFrac;
      this.pendingRecoilYaw -= dy;
      this.pendingRecoilPitch -= dp;
      this.lookYaw = wrapAngle(this.lookYaw + dy);
      this.lookPitch = Math.max(-1.46, Math.min(1.46, this.lookPitch + dp));
    } else if (this.player.recoilResetTimer <= 0 && this.recoilRecoverPitch > 1e-4) {
      const settleRate = WEAPONS[this.player.weaponId]?.semiAuto ? 13 : 10;
      const settle = this.recoilRecoverPitch * Math.min(1, frameDt * settleRate);
      this.recoilRecoverPitch -= settle;
      this.lookPitch = Math.max(-1.46, Math.min(1.46, this.lookPitch - settle));
    }
  }

  _loop(now) {
    requestAnimationFrame((t) => this._loop(t));
    const frameDt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;

    if (!this.paused) {
      this._pollGamepadFrame(frameDt);
      this._applySmoothRecoil(frameDt);
    }

    if (!this.paused && (this.phase === 'playing' || this.phase === 'countdown' || this.phase === 'waiting_pvp')) {
      this.accum += frameDt;
      while (this.accum >= FIXED_DT) {
        this._stepSimulation(FIXED_DT);
        this.accum -= FIXED_DT;
      }
    } else if ((this.mode === 'pvp' || this.mode === 'coop') && this.pvp.connected && this.hasActiveRound && this.phase === 'menu') {
      // Keep live network state flowing smoothly while tweaking sensitivity in ESC menu
      if (this.mode === 'coop') {
        this._interpRemoteFighter(this.teammate, this.pvp.remoteTarget, frameDt);
        this._sendPlayerStateTick(frameDt);
        if (this.pvp.role === 'host') this._sendCoopBotsStateTick(frameDt);
        else {
          this._interpRemoteFighter(this.coopBots[0], this.pvp.remoteBotTargets[0], frameDt);
          this._interpRemoteFighter(this.coopBots[1], this.pvp.remoteBotTargets[1], frameDt);
        }
      } else {
        this._interpRemoteFighter(this.bot, this.pvp.remoteTarget, frameDt);
        this._sendPlayerStateTick(frameDt);
      }
    }

    const alpha = this.phase === 'playing' ? Math.min(1, this.accum / FIXED_DT) : 1;
    const isCoop = this.mode === 'coop';
    const isBotDuel = this.mode === 'bot_duel';
    const enemies = (isCoop || isBotDuel) ? this.coopBots : [this.bot];
    const intents = (isCoop || isBotDuel)
      ? [this.coopBrains[0].currentIntentLabel, this.coopBrains[1].currentIntentLabel]
      : [this.mode === 'pvp' ? 'LIVE PVP' : this.botBrain.currentIntentLabel];
    const teammateArg = isCoop ? this.teammate : null;

    const spectatorArg = isBotDuel
      ? {
          active: true,
          camMode: this.botDuel.camMode,
          botA: this.coopBots[0],
          botB: this.coopBots[1],
          intentA: this.coopBrains[0].currentIntentLabel,
          intentB: this.coopBrains[1].currentIntentLabel,
        }
      : null;

    this.renderer.render(
      this.player,
      enemies,
      intents,
      frameDt,
      alpha,
      this.lookYaw,
      this.lookPitch,
      teammateArg,
      spectatorArg
    );
    this.hud.setSpectatorHUD(isBotDuel && (this.phase === 'playing' || this.phase === 'countdown'), this.botDuel.camMode, this.botDuel.nameA, this.botDuel.nameB);
    this.hud.updateFps(frameDt);
    this.hud.updatePing(this.pvp.pingMs, (this.mode === 'pvp' || this.mode === 'coop' || (isBotDuel && this.botDuel.isOnline)) && this.pvp.connected);

    const onlineHudInfo = isBotDuel
      ? {
          active: true,
          onlineMode: 'bot_duel',
          botNames: [this.botDuel.nameA, this.botDuel.nameB],
          myWins: this.botDuel.winsA,
          friendWins: this.botDuel.winsB,
          round: this.botDuel.round,
          roomCode: this.botDuel.isOnline ? this.pvp.roomCode : '',
          statusText: `${this.botDuel.nameA} vs ${this.botDuel.nameB}`,
        }
      : (this.mode === 'practice'
          ? {
              active: true,
              onlineMode: 'practice',
              friendName: `PRACTICE-${this.practice.profile?.tierLabel || getPracticeTierLabel(this.practice.skillPct)}`,
              skillPct: this.practice.profile?.skillPct ?? this.practice.skillPct,
              tierLabel: this.practice.profile?.tierLabel || getPracticeTierLabel(this.practice.skillPct),
              myWins: this.practice.winsYou,
              friendWins: this.practice.winsBot,
              round: this.practice.round,
            }
          : (this.mode === 'challenger'
              ? {
                  active: true,
                  onlineMode: 'challenger',
                  friendName: this.challenger.name,
                  rank: this.challenger.rank,
                  myWins: this.challenger.winsYou,
                  friendWins: this.challenger.winsBot,
                  round: this.challenger.round,
                  statusText: `CHALLENGE #${this.challenger.rank}`,
                }
              : ((this.mode === 'pvp' || this.mode === 'coop') && this.pvp.connected
                  ? {
                      active: true,
                      onlineMode: this.pvp.onlineMode,
                      myName: this.pvp.myName || 'YOU',
                      friendName: this.pvp.friendName || 'FRIEND',
                      botNames: isCoop ? this._getOnlineBotNames() : null,
                      myWins: this.pvp.myWins,
                      friendWins: this.pvp.friendWins,
                      round: this.pvp.round,
                      roomCode: this.pvp.roomCode,
                      statusText: this.pvp.pingMs !== null
                        ? `${isCoop ? 'CO-OP' : 'P2P'} · ${this.pvp.pingMs}ms`
                        : `${isCoop ? 'CO-OP' : 'P2P'} ACTIVE`,
                    }
                  : null)));

    this.hud.update(
      this.player,
      enemies,
      this.profile,
      this.roundNumber,
      intents[0],
      frameDt,
      this.mode === 'sandbox' ? { active: true, onlineMode: 'sandbox' } : onlineHudInfo,
      teammateArg,
      this.arena.name,
      this.lookYaw
    );
    const inLab = this.mode === 'sandbox' && (this.phase === 'playing' || this.phase === 'paused');
    this.hud.updateLabPanel(inLab, this.player, this.sandbox);

    // Update 3D-projected overhead health & shield bars (enemies only when visible; teammate always visible)
    this.combatIndicators.update(this.paused ? 0 : frameDt, {
      active: this.phase === 'playing' && !isBotDuel,
      enemies,
      arena: this.arena,
      alpha,
    });
    const showBars = this.phase === 'playing' || this.phase === 'countdown';
    if (!showBars) {
      this.hud.updateOverheadBars([]);
    } else {
      const camOrigin = {
        x: this.renderer.camera.position.x,
        y: this.renderer.camera.position.y,
        z: this.renderer.camera.position.z,
      };
      const botNames = isCoop
        ? this._getOnlineBotNames()
        : [this.mode === 'pvp'
            ? (this.pvp.friendName || 'FRIEND').toUpperCase()
            : (this.mode === 'practice'
                ? `PRACTICE · ${this.practice.profile?.tierLabel || getPracticeTierLabel(this.practice.skillPct)} (${this.practice.profile?.skillPct ?? this.practice.skillPct}%)`
                : (this.mode === 'challenger'
                    ? this.challenger.name
                    : (this.profile.botName || 'ECHO BOT').toUpperCase()))];

      const buildOverhead = (fighter, label, isFriendly) => {
        if (!fighter || !fighter.alive) return null;
        // Enemies use the hit-triggered CombatIndicators instead of an always-on bar.
        if (!isFriendly && !isBotDuel && this.combatIndicators.cfg.enabled) return null;
        const fx = fighter.prevPos.x + (fighter.pos.x - fighter.prevPos.x) * alpha;
        const fy = fighter.prevPos.y + (fighter.pos.y - fighter.prevPos.y) * alpha;
        const fz = fighter.prevPos.z + (fighter.pos.z - fighter.prevPos.z) * alpha;
        const headWorld = { x: fx, y: fy + fighter.currentHeight + (isFriendly ? 0.42 : 0.22), z: fz };
        const targetCheck = { x: fx, y: fy + fighter.currentHeight - 0.15, z: fz };
        const los = hasLineOfSight(this.arena, camOrigin, targetCheck);
        if (!isFriendly && !isBotDuel && !los) return null;

        const screenPos = this.renderer.projectToScreen(headWorld);
        if (!screenPos) return null;
        const dist = Math.hypot(fx - camOrigin.x, fy - camOrigin.y, fz - camOrigin.z) || 1;
        const scale = Math.max(0.72, Math.min(1.08, 12 / dist));
        return {
          visible: true,
          label,
          hp: fighter.hp,
          shield: fighter.shield,
          screenPos,
          scale,
          opacity: isFriendly && !los ? '0.62' : '0.96',
        };
      };

      const entries = isBotDuel
        ? [
            buildOverhead(this.coopBots[1], this.botDuel.nameB, false),
            null,
            buildOverhead(this.coopBots[0], this.botDuel.nameA, true),
          ]
        : [
            buildOverhead(enemies[0], botNames[0] || 'ECHO 1', false),
            isCoop ? buildOverhead(enemies[1], botNames[1] || 'ECHO 2', false) : null,
            isCoop ? buildOverhead(teammateArg, (this.pvp.friendName || 'TEAMMATE').toUpperCase(), true) : null,
          ];
      this.hud.updateOverheadBars(entries);
    }
  }
}

function r2(n) { return Math.round(n * 100) / 100; }
function r3(n) { return Math.round(n * 1000) / 1000; }
function sanitizeName(raw) {
  return String(raw || '').replace(/[^\w .\-]/g, '').trim().slice(0, 16);
}
function packFighterState(f) {
  return {
    x: r3(f.pos.x),
    y: r3(f.pos.y),
    z: r3(f.pos.z),
    vx: r2(f.vel.x),
    vy: r2(f.vel.y),
    vz: r2(f.vel.z),
    yaw: r3(f.yaw),
    pitch: r3(f.pitch),
    h: r2(f.currentHeight),
    c: f.crouching ? 1 : 0,
    sl: f.sliding ? 1 : 0,
    w: f.weaponId,
    hp: Math.ceil(f.hp),
    sh: Math.ceil(f.shield),
    alive: f.alive ? 1 : 0,
  };
}
window.addEventListener('DOMContentLoaded', () => {
  window.__echoGame = new Echo1v1Game();
});
