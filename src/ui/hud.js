import { HEALTH, WEAPONS } from '../sim/constants.js';

/**
 * DOM HUD, Crosshair, Floating Damage Numbers, and Post-Round Adaptation UI.
 */
export class HUDController {
  constructor() {
    this.el = {
      scoreYou: document.getElementById('score-you'),
      scoreBot: document.getElementById('score-bot'),
      roundTitle: document.getElementById('round-title'),
      botGenPill: document.getElementById('bot-gen-pill'),
      botIntentPill: document.getElementById('bot-intent-pill'),
      botShieldBar: document.getElementById('bot-shield-bar'),
      botHpBar: document.getElementById('bot-hp-bar'),
      crosshair: document.getElementById('crosshair'),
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
      slotV99: document.getElementById('slot-v99'),
      slotM301: document.getElementById('slot-m301'),
      ammoCurr: document.getElementById('ammo-curr'),
      ammoMax: document.getElementById('ammo-max'),
      damageLayer: document.getElementById('damage-layer'),
      damageVignette: document.getElementById('damage-vignette'),
      countdown: document.getElementById('countdown-banner'),

      // Overlays
      menuOverlay: document.getElementById('menu-overlay'),
      roundOverlay: document.getElementById('round-overlay'),
      menuDnaSummary: document.getElementById('menu-dna-summary'),
      btnPlay: document.getElementById('btn-play'),
      btnNextRound: document.getElementById('btn-next-round'),
      btnOpenMenu: document.getElementById('btn-open-menu'),
      btnResetDna: document.getElementById('btn-reset-dna'),
      sensSlider: document.getElementById('sens-slider'),
      sensVal: document.getElementById('sens-val'),
      fovSlider: document.getElementById('fov-slider'),
      fovVal: document.getElementById('fov-val'),

      // Round summary fields
      roSubtitle: document.getElementById('ro-subtitle'),
      roWinner: document.getElementById('ro-winner'),
      roGenBadge: document.getElementById('ro-gen-badge'),
      roStats: document.getElementById('ro-stats'),
      roInsights: document.getElementById('ro-insights'),
      roDnaBars: document.getElementById('ro-dna-bars'),
    };

    this.hitmarkerTimer = 0;
    this.vignetteTimer = 0;
  }

  triggerHitmarker({ isHeadshot, hitShield }) {
    const color = isHeadshot ? '#facc15' : hitShield ? '#38bdf8' : '#fb7185';
    this.el.hitmarker.style.setProperty('--hm-color', color);
    this.el.hitmarker.classList.add('active');
    this.hitmarkerTimer = 0.14;
  }

  triggerPlayerDamaged(hitShield) {
    this.el.damageVignette.classList.remove('hit-shield', 'hit-hp');
    this.el.damageVignette.classList.add(hitShield ? 'hit-shield' : 'hit-hp');
    this.vignetteTimer = 0.18;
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

  update(player, bot, profile, roundNumber, botIntent, dt) {
    // Hitmarker & vignette fade
    if (this.hitmarkerTimer > 0) {
      this.hitmarkerTimer -= dt;
      if (this.hitmarkerTimer <= 0) this.el.hitmarker.classList.remove('active');
    }
    if (this.vignetteTimer > 0) {
      this.vignetteTimer -= dt;
      if (this.vignetteTimer <= 0) this.el.damageVignette.classList.remove('hit-shield', 'hit-hp');
    }

    // Scoreboard & Generation
    this.el.scoreYou.textContent = String(profile.playerWins);
    this.el.scoreBot.textContent = String(profile.botWins);
    this.el.roundTitle.textContent = `ROUND ${roundNumber}`;
    const genLabel = profile.generation === 1 ? 'GEN 1 BASELINE' : `GEN ${profile.generation} ADAPTED`;
    this.el.botGenPill.textContent = `ECHO BOT · ${genLabel}`;
    this.el.botIntentPill.textContent = `STATE: ${botIntent}`;

    // Bot HP strip
    this.el.botShieldBar.style.width = `${Math.max(0, (bot.shield / HEALTH.MAX_SHIELD) * 100)}%`;
    this.el.botHpBar.style.width = `${Math.max(0, (bot.hp / HEALTH.MAX_HP) * 100)}%`;

    // Player Vitals
    this.el.playerShieldBar.style.width = `${Math.max(0, (player.shield / HEALTH.MAX_SHIELD) * 100)}%`;
    this.el.playerHpBar.style.width = `${Math.max(0, (player.hp / HEALTH.MAX_HP) * 100)}%`;
    this.el.playerShieldNum.textContent = String(Math.ceil(player.shield));
    this.el.playerHpNum.textContent = String(Math.ceil(player.hp));

    // Weapon & Ammo
    const w = WEAPONS[player.weaponId];
    this.el.slotV99.classList.toggle('active', player.weaponId === 'v99');
    this.el.slotM301.classList.toggle('active', player.weaponId === 'm301');
    this.el.ammoCurr.textContent = String(player.ammo[player.weaponId]);
    this.el.ammoMax.textContent = String(w.magSize);

    // Dynamic Crosshair Spread
    let gap = 10 - player.adsBlend * 6.5 + player.recoilKick * 5;
    if (!player.grounded) gap += 7;
    this.el.crosshair.style.setProperty('--gap', `${Math.max(3, gap).toFixed(1)}px`);
    this.el.crosshair.style.opacity = player.adsBlend > 0.75 ? '0.45' : '0.95';

    // Action progress (Reload / Shield Cell)
    if (player.healingTimer > 0) {
      this.el.actionProgress.classList.remove('hidden');
      this.el.actionLabel.textContent = 'SHIELD CELL (+25)';
      const frac = 1 - player.healingTimer / HEALTH.CELL_DURATION;
      this.el.actionFill.style.width = `${Math.min(100, frac * 100)}%`;
    } else if (player.reloadTimer > 0) {
      this.el.actionProgress.classList.remove('hidden');
      this.el.actionLabel.textContent = 'RELOADING';
      const frac = 1 - player.reloadTimer / w.reloadTime;
      this.el.actionFill.style.width = `${Math.min(100, frac * 100)}%`;
    } else {
      this.el.actionProgress.classList.add('hidden');
    }

    // Speedometer & Movement Tech badge
    const speed = Math.hypot(player.vel.x, player.vel.z);
    this.el.speedVal.textContent = speed.toFixed(1);
    if (player.lastMoveTagTimer > 0 && player.lastMoveTag) {
      this.el.moveTag.textContent = player.lastMoveTag;
      this.el.moveTag.classList.remove('hidden');
    } else {
      this.el.moveTag.classList.add('hidden');
    }
  }

  setCountdown(text) {
    if (!text) {
      this.el.countdown.classList.add('hidden');
    } else {
      this.el.countdown.textContent = text;
      this.el.countdown.classList.remove('hidden');
    }
  }

  showMenu(profile, isPaused = false) {
    this.el.roundOverlay.classList.add('hidden');
    this.el.menuOverlay.classList.remove('hidden');
    this.el.btnPlay.textContent = isPaused
      ? 'RESUME DUEL'
      : `PLAY ROUND ${profile.roundsLearned + 1} (GEN ${profile.generation} BOT)`;

    const clips = profile.strafeClips.length;
    this.el.menuDnaSummary.innerHTML =
      `<strong>Bot Memory:</strong> Gen ${profile.generation} (${profile.roundsLearned} round${profile.roundsLearned === 1 ? '' : 's'} learned · ${clips} cloned strafe clip${clips === 1 ? '' : 's'}).<br>` +
      `<strong>Record:</strong> You ${profile.playerWins} – ${profile.botWins} Echo Bot`;
  }

  hideOverlays() {
    this.el.menuOverlay.classList.add('hidden');
    this.el.roundOverlay.classList.add('hidden');
  }

  showRoundSummary(roundNumber, playerWon, metrics, profile, insights) {
    this.el.menuOverlay.classList.add('hidden');
    this.el.roundOverlay.classList.remove('hidden');

    this.el.roSubtitle.textContent = `ROUND ${roundNumber} COMPLETE · ${metrics.duration.toFixed(1)}s`;
    this.el.roWinner.textContent = playerWon ? 'YOU WON THE DUEL' : 'ECHO BOT ELIMINATED YOU';
    this.el.roWinner.style.color = playerWon ? '#38bdf8' : '#ff5a36';
    this.el.roGenBadge.textContent = `ECHO BOT EVOLVED → GEN ${profile.generation}`;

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

    this.el.roInsights.innerHTML = insights.map((line) => `<li>${line}</li>`).join('');

    // Render Bot's Current Learned Player DNA Bars
    const precisionPct = Math.round(Math.max(5, Math.min(100, (1 - (profile.trackingErrorDeg - 1) / 8) * 100)));
    const reactionPct = Math.round(Math.max(10, Math.min(100, (1 - (profile.reactionTime - 0.11) / 0.36) * 100)));
    const strafePct = Math.round(Math.min(100, (profile.strafeSwitchHz / 3.6) * 100));
    const mirrorLabel = profile.mirrorBias < 0.45
      ? `Anti-Mirror ${Math.round((1 - profile.mirrorBias) * 100)}%`
      : profile.mirrorBias > 0.55
        ? `Mirror ${Math.round(profile.mirrorBias * 100)}%`
        : 'Balanced 50%';
    const crouchPct = Math.round(Math.min(100, profile.crouchFireRate * 130));
    const techPct = Math.round(Math.min(100, (profile.slideJumpRate * 0.7 + profile.wallBounceRate * 0.3) * 100));
    const aggroPct = Math.round(profile.aggressionOnCrack * 100);

    const dnaRows = [
      { name: 'Tracking Precision', valText: `${precisionPct}%`, pct: precisionPct },
      { name: 'Reaction Speed', valText: `${Math.round(profile.reactionTime * 1000)}ms`, pct: reactionPct },
      { name: 'Strafe Switch Cadence', valText: `${profile.strafeSwitchHz.toFixed(1)} Hz · ${mirrorLabel}`, pct: strafePct },
      { name: 'Crouch-Strafe Rhythm', valText: `${Math.round(profile.crouchFireRate * 100)}%`, pct: crouchPct },
      { name: 'Movement Tech (Slide / Bounce)', valText: `${techPct}%`, pct: techPct },
      { name: 'Aggression On Shield Crack', valText: `${aggroPct}% · ${profile.preferredRange.toFixed(0)}m range`, pct: aggroPct },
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
}
