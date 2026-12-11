import { VIEWMODEL_DEFAULTS } from '../render/viewmodelConfig.js';
import { RELOAD_EDITOR_FIELDS, computeTimeline, createReloadConfig } from '../render/reloadConfig.js';

// [key, label, min, max, step]
const FIELDS = [
  ['weaponScale', 'Weapon scale', 0.5, 1.6, 0.01],
  ['hipPosX', 'Hip pos X', -0.2, 0.8, 0.005],
  ['hipPosY', 'Hip pos Y', -0.7, 0.2, 0.005],
  ['hipPosZ', 'Hip pos Z', -0.9, -0.1, 0.005],
  ['hipRotX', 'Hip rot X', -40, 40, 0.5],
  ['hipRotY', 'Hip rot Y', -10, 70, 0.5],
  ['hipRotZ', 'Hip rot Z', -40, 40, 0.5],
  ['adsPosX', 'ADS pos X (offset)', -0.1, 0.1, 0.0025],
  ['adsPosY', 'ADS pos Y (offset)', -0.1, 0.1, 0.0025],
  ['adsPosZ', 'ADS pos Z (offset)', -0.2, 0.2, 0.0025],
  ['adsRotX', 'ADS rot X', -15, 15, 0.25],
  ['adsRotY', 'ADS rot Y', -15, 15, 0.25],
  ['adsRotZ', 'ADS rot Z', -15, 15, 0.25],
  ['hipFov', 'Hip viewmodel FOV', 40, 90, 0.5],
  ['adsFov', 'ADS viewmodel FOV', 30, 90, 0.5],
  ['adsDuration', 'ADS duration (s)', 0.05, 0.6, 0.005],
  ['adsSightDistance', 'ADS sight distance', 0.3, 1.2, 0.01],
  ['sightAnchorX', 'Sight anchor X', -0.1, 0.1, 0.0025],
  ['sightAnchorY', 'Sight anchor Y', 0.04, 0.3, 0.0025],
  ['sightAnchorZ', 'Sight anchor Z', -0.5, 0.3, 0.005],
  ['sightAnchorRotX', 'Sight anchor rot X', -15, 15, 0.25],
  ['sightAnchorRotY', 'Sight anchor rot Y', -15, 15, 0.25],
  ['sightAnchorRotZ', 'Sight anchor rot Z', -15, 15, 0.25],
  ['sightWidth', 'Sight width (screen w)', 0.05, 0.3, 0.001],
  ['sightHeight', 'Sight height (screen h)', 0.08, 0.35, 0.001],
  ['sightTop', 'Sight top above reticle', 0.02, 0.2, 0.001],
  ['sightFrameThickness', 'Sight frame thickness', 0.002, 0.02, 0.0005],
  ['reticleSize', 'Reticle size', 0.01, 0.08, 0.001],
];

const STYLE = `
#vm-dev-panel{position:fixed;top:8px;right:8px;width:310px;max-height:94vh;overflow:auto;z-index:99999;
background:rgba(8,12,20,.94);color:#dbe7ff;font:11px/1.35 ui-monospace,Menlo,monospace;border:1px solid #3b4a63;
border-radius:8px;padding:8px 10px;display:none}
#vm-dev-panel.open{display:block}
#vm-dev-panel h4{margin:0 0 6px;font-size:12px;color:#7dd3fc}
#vm-dev-panel label{display:grid;grid-template-columns:1fr 60px;gap:4px;margin:3px 0}
#vm-dev-panel input[type=range]{grid-column:1 / span 2;width:100%}
#vm-dev-panel .row{display:flex;gap:6px;margin:6px 0}
#vm-dev-panel button,#vm-dev-panel select{background:#1c2638;color:#dbe7ff;border:1px solid #3b4a63;border-radius:4px;padding:3px 6px;font:inherit}
#vm-dev-panel pre{margin:6px 0 0;padding:6px;background:#0b1220;border-radius:4px;white-space:pre-wrap}
#vm-dev-panel details{margin:6px 0;border-top:1px solid #26334a;padding-top:4px}
#vm-dev-panel summary{cursor:pointer;color:#7dd3fc;font-size:12px}
#vm-dev-panel .field{display:grid;grid-template-columns:1fr auto;gap:4px;margin:3px 0;align-items:center}
#vm-dev-panel input[type=color]{width:42px;height:18px;padding:0;border:1px solid #3b4a63;background:none}
`;

/** Temporary live tuning panel for the viewmodel. Toggle with the backquote key. */
export class ViewmodelDevPanel {
  constructor(viewmodel, hooks = {}) {
    this.vm = viewmodel;
    this.hooks = hooks;
    this.open = false;
    this.sections = [];

    const style = document.createElement('style');
    style.textContent = STYLE;
    document.head.appendChild(style);

    this.el = document.createElement('div');
    this.el.id = 'vm-dev-panel';
    this.el.innerHTML = '<h4>Dev tuning (` to close)</h4>';
    document.body.appendChild(this.el);

    const vmSection = this.addSection(
      'Viewmodel',
      this.vm.cfg,
      FIELDS.map(([key, label, min, max, step]) => [key, label, [min, max, step]]),
      VIEWMODEL_DEFAULTS,
      true,
    );
    const row = document.createElement('div');
    row.className = 'row';
    this.preview = document.createElement('select');
    for (const mode of ['live', 'hip', 'ads']) {
      const o = document.createElement('option');
      o.value = mode;
      o.textContent = `Preview: ${mode}`;
      this.preview.appendChild(o);
    }
    this.preview.addEventListener('change', () => { this.vm.cfg.preview = this.preview.value; });
    row.appendChild(this.preview);
    vmSection.body.prepend(row);

    this.readout = document.createElement('pre');
    vmSection.body.appendChild(this.readout);

    this._buildReloadEditor();

    // Panel keys must not reach the game controls.
    this.el.addEventListener('keydown', (e) => e.stopPropagation());

    window.addEventListener('keydown', (e) => {
      if (e.code === 'Backquote' && !e.repeat) {
        e.preventDefault();
        this.toggle();
      }
    });
  }

  _buildReloadEditor() {
    const ed = this.vm.reloadEditor;
    const section = this.addSection(
      'Reload Animation',
      this.vm.reloadCfg,
      RELOAD_EDITOR_FIELDS,
      createReloadConfig(this.vm.lastWeaponId || 'pulse30'),
      false,
    );
    this.reloadSection = section;

    // Transport controls at top of Reload Animation section
    const transport = document.createElement('div');
    transport.style.margin = '4px 0 8px';
    transport.style.padding = '6px';
    transport.style.background = '#0b1220';
    transport.style.border = '1px solid #26334a';
    transport.style.borderRadius = '6px';

    const btnRow = document.createElement('div');
    btnRow.className = 'row';
    btnRow.style.flexWrap = 'wrap';
    btnRow.append(
      this._button('Play Empty', () => {
        this.vm.startReloadPreview('empty');
        this._syncReloadTransport();
      }),
      this._button('Play Tactical', () => {
        this.vm.startReloadPreview('tactical');
        this._syncReloadTransport();
      }),
      this._button('Pause/Resume', () => {
        if (ed.mode !== 'preview') {
          this.vm.startReloadPreview(ed.variant);
        } else {
          ed.paused = !ed.paused;
          ed.playing = !ed.paused;
        }
        this._syncReloadTransport();
      }),
      this._button('Stop (Live)', () => {
        this.vm.stopReloadPreview();
        this._syncReloadTransport();
      }),
      this._button('Export JSON', () => {
        const json = JSON.stringify({
          weaponId: this.vm.lastWeaponId || 'pulse30',
          variant: ed.variant,
          config: this.vm.reloadCfg,
        }, null, 2);
        this.reloadExportBox.value = json;
        this.reloadExportBox.style.display = 'block';
        navigator.clipboard?.writeText(json).catch(() => {});
      }),
    );
    transport.appendChild(btnRow);

    // Timeline scrubber
    const scrubWrap = document.createElement('label');
    const scrubLbl = document.createElement('span');
    scrubLbl.textContent = 'Timeline scrub (t)';
    this.reloadScrubVal = document.createElement('span');
    this.reloadScrubVal.style.textAlign = 'right';
    this.reloadScrubInput = document.createElement('input');
    this.reloadScrubInput.type = 'range';
    this.reloadScrubInput.min = '0';
    this.reloadScrubInput.max = '1';
    this.reloadScrubInput.step = '0.002';
    this.reloadScrubInput.value = '0';
    this.reloadScrubInput.addEventListener('input', () => {
      ed.mode = 'preview';
      ed.playing = false;
      ed.paused = true;
      ed.progress = parseFloat(this.reloadScrubInput.value);
      this._syncReloadTransport();
    });
    scrubWrap.append(scrubLbl, this.reloadScrubVal, this.reloadScrubInput);
    transport.appendChild(scrubWrap);

    // Playback speed slider
    const speedWrap = document.createElement('label');
    const speedLbl = document.createElement('span');
    speedLbl.textContent = 'Playback speed';
    this.reloadSpeedVal = document.createElement('span');
    this.reloadSpeedVal.style.textAlign = 'right';
    this.reloadSpeedInput = document.createElement('input');
    this.reloadSpeedInput.type = 'range';
    this.reloadSpeedInput.min = '0.1';
    this.reloadSpeedInput.max = '2.0';
    this.reloadSpeedInput.step = '0.05';
    this.reloadSpeedInput.value = String(ed.speed);
    this.reloadSpeedInput.addEventListener('input', () => {
      ed.speed = parseFloat(this.reloadSpeedInput.value);
      this.reloadSpeedVal.textContent = `${ed.speed.toFixed(2)}x`;
    });
    speedWrap.append(speedLbl, this.reloadSpeedVal, this.reloadSpeedInput);
    transport.appendChild(speedWrap);

    this.reloadReadout = document.createElement('pre');
    transport.appendChild(this.reloadReadout);

    this.reloadExportBox = document.createElement('textarea');
    this.reloadExportBox.rows = 8;
    this.reloadExportBox.readOnly = true;
    this.reloadExportBox.style.cssText = 'width:100%;margin-top:6px;background:#060a12;color:#a5f3fc;border:1px solid #3b4a63;border-radius:4px;font:10px/1.3 ui-monospace,Menlo,monospace;display:none';
    transport.appendChild(this.reloadExportBox);

    section.body.prepend(transport);
    this._syncReloadTransport();
  }

  _syncReloadTransport() {
    if (!this.reloadScrubInput) return;
    const ed = this.vm.reloadEditor;
    const rc = this.vm.reloadCfg;
    const tl = computeTimeline(rc, ed.variant);
    const u = ed.progress || 0;
    const sec = u * tl.duration;

    this.reloadScrubInput.value = String(u);
    this.reloadScrubVal.textContent = `${(u * 100).toFixed(0)}% (${sec.toFixed(2)}s)`;
    this.reloadSpeedInput.value = String(ed.speed);
    this.reloadSpeedVal.textContent = `${ed.speed.toFixed(2)}x`;

    let phase = 'Idle';
    if (ed.mode === 'preview') {
      if (u < tl.t1) phase = 'P1: Initiation';
      else if (u < tl.t2) phase = 'P2: Mag Eject';
      else if (u < tl.t3) phase = 'P3: Mag Retrieve';
      else if (u < tl.t4) phase = 'P4: Mag Insert';
      else if (u < tl.t5) phase = 'P5a: Seat & Mech';
      else phase = 'P5b: Return';
    }
    const evList = Object.entries(tl.events)
      .filter(([, t]) => u >= t)
      .map(([k]) => k)
      .join(', ') || 'none';
    this.reloadReadout.textContent = [
      `weapon: ${this.vm.lastWeaponId || 'pulse30'} | mode: ${ed.mode} (${ed.variant})`,
      `phase:  ${phase} | dur: ${tl.duration.toFixed(2)}s`,
      `events: ${evList}`,
    ].join('\n');
  }

  _button(text, onClick) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    b.addEventListener('click', onClick);
    return b;
  }

  /** Adds a collapsible group of live-edited fields bound to `cfg`. Field type: 'bool' | 'color' | ['select', ...opts] | [min, max, step]. */
  addSection(title, cfg, fields, defaults, open = false) {
    const details = document.createElement('details');
    details.open = open;
    const summary = document.createElement('summary');
    summary.textContent = title;
    const body = document.createElement('div');
    details.append(summary, body);
    this.el.appendChild(details);

    const section = { title, cfg, defaults, body, inputs: new Map() };
    const row = document.createElement('div');
    row.className = 'row';
    row.append(
      this._button('Reset', () => this._reset(section)),
      this._button('Copy JSON', () => this._copy(section)),
    );
    body.appendChild(row);
    for (const [key, label, type] of fields) this._addField(section, key, label, type);
    this.sections.push(section);
    return section;
  }

  _addField(section, key, label, type) {
    if (type === 'bool' || type === 'color' || (Array.isArray(type) && type[0] === 'select')) {
      const wrap = document.createElement('div');
      wrap.className = 'field';
      const name = document.createElement('span');
      name.textContent = label;
      let input;
      if (type === 'bool') {
        input = document.createElement('input');
        input.type = 'checkbox';
        input.addEventListener('input', () => { section.cfg[key] = input.checked; });
      } else if (type === 'color') {
        input = document.createElement('input');
        input.type = 'color';
        input.addEventListener('input', () => { section.cfg[key] = input.value; });
      } else {
        input = document.createElement('select');
        for (const opt of type.slice(1)) {
          const o = document.createElement('option');
          o.value = opt;
          o.textContent = opt;
          input.appendChild(o);
        }
        input.addEventListener('input', () => { section.cfg[key] = input.value; });
      }
      wrap.append(name, input);
      section.body.appendChild(wrap);
      section.inputs.set(key, { input, kind: type === 'bool' ? 'bool' : 'text' });
      return;
    }

    const [min, max, step] = type;
    const wrap = document.createElement('label');
    const name = document.createElement('span');
    name.textContent = label;
    const value = document.createElement('span');
    value.style.textAlign = 'right';
    const input = document.createElement('input');
    input.type = 'range';
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    input.addEventListener('input', () => {
      section.cfg[key] = parseFloat(input.value);
      value.textContent = this._fmt(section.cfg[key]);
    });
    wrap.append(name, value, input);
    section.body.appendChild(wrap);
    section.inputs.set(key, { input, value, kind: 'num' });
  }

  _fmt(v) {
    return Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(3);
  }

  _sync() {
    if (this.reloadSection) {
      this.reloadSection.cfg = this.vm.reloadCfg;
      this.reloadSection.defaults = createReloadConfig(this.vm.lastWeaponId || 'pulse30');
    }
    for (const { cfg, inputs } of this.sections) {
      for (const [key, { input, value, kind }] of inputs) {
        if (kind === 'bool') input.checked = Boolean(cfg[key]);
        else input.value = String(cfg[key]);
        if (kind === 'num') value.textContent = this._fmt(cfg[key]);
      }
    }
    this.preview.value = this.vm.cfg.preview;
    this._syncReloadTransport();
  }

  _reset(section) {
    Object.assign(section.cfg, section.defaults);
    this._sync();
  }

  _copy(section) {
    const text = JSON.stringify(section.cfg, null, 2);
    console.log(text);
    navigator.clipboard?.writeText(text).catch(() => {});
  }

  toggle() {
    this.open = !this.open;
    this.el.classList.toggle('open', this.open);
    if (this.open) {
      this._sync();
      this._timer = setInterval(() => this._refreshReadout(), 100);
      this.hooks.onOpen?.();
    } else {
      clearInterval(this._timer);
      this.vm.cfg.preview = 'live';
      this.vm.stopReloadPreview();
      this.hooks.onClose?.();
    }
  }

  _refreshReadout() {
    this._syncReloadTransport();
    const m = this.vm.getMetrics();
    const pct = (p) => `${(p.x * 100).toFixed(1)}%, ${(p.y * 100).toFixed(1)}%`;
    if (m.optic) {
      const body = m.bodyWidthAtBottom === null ? 'n/a' : `${(m.bodyWidthAtBottom * 100).toFixed(1)}%`;
      const lines = Object.entries(m.optic).map(([key, p]) => (
        p ? `${key.padEnd(13)}${(p.x * 100).toFixed(1)}%, ${(p.y * 100).toFixed(1)}%` : `${key.padEnd(13)}off`
      ));
      this.readout.textContent = [...lines, `body @ bottom ${body}`].join('\n');
      return;
    }
    this.readout.textContent = [
      `reticle     ${pct(m.reticle)}`,
      `sight top   ${(m.sightTop.y * 100).toFixed(1)}%`,
      `sight bot   ${(m.sightBottom.y * 100).toFixed(1)}%`,
      `sight width ${((m.sightRight.x - m.sightLeft.x) * 100).toFixed(1)}%`,
      `front sight ${pct(m.frontSight)}`,
      `body @ bottom ${m.bodyWidthAtBottom === null ? 'n/a' : `${(m.bodyWidthAtBottom * 100).toFixed(1)}%`}`,
    ].join('\n');
  }
}
