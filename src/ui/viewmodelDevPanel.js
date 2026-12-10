import { VIEWMODEL_DEFAULTS } from '../render/viewmodelConfig.js';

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
  ['worldAdsZoom', 'World ADS zoom x', 0.5, 1, 0.01],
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
`;

/** Temporary live tuning panel for the viewmodel. Toggle with the backquote key. */
export class ViewmodelDevPanel {
  constructor(viewmodel, hooks = {}) {
    this.vm = viewmodel;
    this.hooks = hooks;
    this.open = false;
    this.inputs = new Map();

    const style = document.createElement('style');
    style.textContent = STYLE;
    document.head.appendChild(style);

    this.el = document.createElement('div');
    this.el.id = 'vm-dev-panel';
    this.el.innerHTML = '<h4>Viewmodel tuning (` to close)</h4>';
    document.body.appendChild(this.el);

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
    const reset = this._button('Reset', () => this._reset());
    const copy = this._button('Copy JSON', () => this._copy());
    row.append(this.preview, reset, copy);
    this.el.appendChild(row);

    for (const [key, label, min, max, step] of FIELDS) this._addSlider(key, label, min, max, step);

    this.readout = document.createElement('pre');
    this.el.appendChild(this.readout);

    // Panel keys must not reach the game controls.
    this.el.addEventListener('keydown', (e) => e.stopPropagation());

    window.addEventListener('keydown', (e) => {
      if (e.code === 'Backquote' && !e.repeat) {
        e.preventDefault();
        this.toggle();
      }
    });
  }

  _button(text, onClick) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    b.addEventListener('click', onClick);
    return b;
  }

  _addSlider(key, label, min, max, step) {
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
      this.vm.cfg[key] = parseFloat(input.value);
      value.textContent = this._fmt(this.vm.cfg[key]);
    });
    wrap.append(name, value, input);
    this.el.appendChild(wrap);
    this.inputs.set(key, { input, value });
  }

  _fmt(v) {
    return Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(3);
  }

  _sync() {
    for (const [key, { input, value }] of this.inputs) {
      input.value = String(this.vm.cfg[key]);
      value.textContent = this._fmt(this.vm.cfg[key]);
    }
    this.preview.value = this.vm.cfg.preview;
  }

  _reset() {
    Object.assign(this.vm.cfg, VIEWMODEL_DEFAULTS);
    this._sync();
  }

  _copy() {
    const text = JSON.stringify(this.vm.cfg, null, 2);
    console.log(text);
    navigator.clipboard?.writeText(text).catch(() => {});
  }

  toggle() {
    this.open = !this.open;
    this.el.classList.toggle('open', this.open);
    if (this.open) {
      this._sync();
      this._timer = setInterval(() => this._refreshReadout(), 250);
      this.hooks.onOpen?.();
    } else {
      clearInterval(this._timer);
      this.vm.cfg.preview = 'live';
      this.hooks.onClose?.();
    }
  }

  _refreshReadout() {
    const m = this.vm.getMetrics();
    const pct = (p) => `${(p.x * 100).toFixed(1)}%, ${(p.y * 100).toFixed(1)}%`;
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
