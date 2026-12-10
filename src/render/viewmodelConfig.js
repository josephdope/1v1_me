/**
 * Central first-person viewmodel tuning. Angles are degrees, lengths are metres in gun space
 * (gun forward = -Z, receiver top surface = Y 0), sight sizes are fractions of the screen.
 */
export const VIEWMODEL_DEFAULTS = Object.freeze({
  weaponScale: 1.35,

  hipPosX: 0.45, hipPosY: -0.268, hipPosZ: -0.458,
  hipRotX: 18, hipRotY: 20, hipRotZ: 12,

  // ADS position is an offset applied after the sight anchor is aligned to the camera axis.
  adsPosX: 0, adsPosY: 0, adsPosZ: 0,
  adsRotX: 0, adsRotY: 0, adsRotZ: 0,

  hipFov: 72,
  adsFov: 52,
  worldAdsZoom: 0.82,
  adsDuration: 0.18,

  // Distance from the viewmodel camera to the optical axis anchor when fully ADS.
  adsSightDistance: 0.55,

  sightAnchorX: 0, sightAnchorY: 0.145, sightAnchorZ: -0.16,
  sightAnchorRotX: 0, sightAnchorRotY: 0, sightAnchorRotZ: 0,

  sightWidth: 0.135,
  sightHeight: 0.18,
  sightTop: 0.06,
  sightFrameThickness: 0.0085,
  reticleSize: 0.03,

  // 'live' follows the player; 'hip' / 'ads' pin the pose for tuning.
  preview: 'live',
});

export function createViewmodelConfig() {
  return { ...VIEWMODEL_DEFAULTS };
}
