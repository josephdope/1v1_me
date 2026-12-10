/**
 * Modular optic attachment configs. Angles are degrees, gun-space lengths are metres (gun forward = -Z,
 * receiver top = Y 0). Sight proportions are screen fractions (origin top-left) measured at full ADS.
 * Reticle sizes are pixels at a 1080p viewport and scale with the viewport height.
 */
export const OPTIC_DEFAULTS = Object.freeze({
  '2x': Object.freeze({
    id: '2x',
    magnification: 2.0,

    // Open U-frame: widths are fractions of viewport width, heights of viewport height.
    scopeWidth: 0.21,
    scopeHeight: 0.24,
    scopeTop: 0.10, // top of the supports above the reticle
    supportThickness: 0.016,
    upperSupportAngle: 50, // inward lean of the upper tip from vertical, in viewport-height units
    upperSupportLength: 0.025,
    lowerSupportAngle: 21,
    lowerSupportLength: 0.055,
    mountDrop: 0.01,
    mountRun: 0.01,
    baseWidth: 0.15,
    baseHeight: 0.012,
    supportDepth: 0.016,
    baseDepth: 0.05,

    // Where the optic assembly attaches to the gun and where its reticle plane sits relative to that point.
    attachPosX: 0, attachPosY: 0, attachPosZ: -0.16,
    attachRotX: 0, attachRotY: 0, attachRotZ: 0,
    anchorX: 0, anchorY: 0.145, anchorZ: 0,

    // Offsets applied after the optical anchor is aligned with the camera axis.
    adsPosX: 0, adsPosY: 0, adsPosZ: 0,
    adsRotX: 0, adsRotY: 0, adsRotZ: 0,
    viewmodelFov: 52,
    adsSightDistance: 0.55,
    adsDuration: 0.2,

    reticleColor: '#A8E66B',
    reticleWidth: 12,
    reticleHeight: 22,
    reticleThickness: 1.25,

    ammoDisplay: true,
    ammoPosX: 0, ammoPosY: 0.02, ammoPosZ: -0.105,
    ammoRotX: -32,
    ammoWidth: 0.075,
    ammoHeight: 0.036,
    ammoColor: '#9FF3FF',
  }),
});

export function createOpticConfig(id) {
  return { ...OPTIC_DEFAULTS[id] };
}

// Dev panel fields: [key, label, [min, max, step] | 'bool' | 'color']
export const OPTIC_FIELDS = [
  ['magnification', 'Magnification', [1, 4, 0.05]],
  ['scopeWidth', 'Scope width (screen w)', [0.1, 0.35, 0.001]],
  ['scopeHeight', 'Scope height (screen h)', [0.1, 0.4, 0.001]],
  ['scopeTop', 'Supports above reticle', [0.04, 0.2, 0.001]],
  ['supportThickness', 'Support thickness', [0.006, 0.04, 0.0005]],
  ['upperSupportAngle', 'Upper support angle', [0, 80, 0.5]],
  ['upperSupportLength', 'Upper support length', [0.005, 0.08, 0.001]],
  ['lowerSupportAngle', 'Lower support angle', [0, 80, 0.5]],
  ['lowerSupportLength', 'Lower support length', [0.005, 0.12, 0.001]],
  ['mountRun', 'Mount run', [0, 0.04, 0.001]],
  ['baseWidth', 'Base width (screen w)', [0.05, 0.3, 0.001]],
  ['baseHeight', 'Base height (screen h)', [0.004, 0.04, 0.0005]],
  ['supportDepth', 'Support depth (m)', [0.004, 0.04, 0.001]],
  ['attachPosX', 'Attach pos X', [-0.1, 0.1, 0.0025]],
  ['attachPosY', 'Attach pos Y', [-0.1, 0.1, 0.0025]],
  ['attachPosZ', 'Attach pos Z', [-0.45, 0.2, 0.0025]],
  ['attachRotX', 'Attach rot X', [-20, 20, 0.25]],
  ['attachRotY', 'Attach rot Y', [-20, 20, 0.25]],
  ['attachRotZ', 'Attach rot Z', [-20, 20, 0.25]],
  ['anchorX', 'Optical anchor X', [-0.1, 0.1, 0.0025]],
  ['anchorY', 'Optical anchor Y', [0.04, 0.3, 0.0025]],
  ['anchorZ', 'Optical anchor Z', [-0.2, 0.2, 0.0025]],
  ['adsPosX', 'ADS pos X (offset)', [-0.1, 0.1, 0.0025]],
  ['adsPosY', 'ADS pos Y (offset)', [-0.1, 0.1, 0.0025]],
  ['adsPosZ', 'ADS pos Z (offset)', [-0.2, 0.2, 0.0025]],
  ['adsRotX', 'ADS rot X', [-15, 15, 0.25]],
  ['adsRotY', 'ADS rot Y', [-15, 15, 0.25]],
  ['adsRotZ', 'ADS rot Z', [-15, 15, 0.25]],
  ['viewmodelFov', 'Viewmodel FOV', [30, 90, 0.5]],
  ['adsSightDistance', 'ADS sight distance', [0.3, 1.2, 0.01]],
  ['adsDuration', 'ADS duration (s)', [0.05, 0.6, 0.005]],
  ['reticleColor', 'Reticle color', 'color'],
  ['reticleWidth', 'Reticle width (px)', [4, 40, 0.5]],
  ['reticleHeight', 'Reticle height (px)', [6, 60, 0.5]],
  ['reticleThickness', 'Reticle thickness (px)', [0.5, 4, 0.05]],
  ['ammoDisplay', 'Ammo display', 'bool'],
  ['ammoPosX', 'Ammo pos X', [-0.1, 0.1, 0.0025]],
  ['ammoPosY', 'Ammo pos Y', [-0.05, 0.15, 0.0025]],
  ['ammoPosZ', 'Ammo pos Z', [-0.3, 0.3, 0.0025]],
  ['ammoRotX', 'Ammo rot X', [-90, 30, 0.5]],
  ['ammoWidth', 'Ammo width', [0.03, 0.14, 0.0025]],
  ['ammoHeight', 'Ammo height', [0.015, 0.08, 0.0025]],
  ['ammoColor', 'Ammo color', 'color'],
];
