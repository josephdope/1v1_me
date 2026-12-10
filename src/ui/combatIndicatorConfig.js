// Pixel sizes are authored for a 1920x1080 viewport and scale with viewport height.
export const COMBAT_INDICATOR_DEFAULTS = {
  enabled: true,
  debugAlwaysShow: false,

  barWidth: 96,
  barHeight: 6,
  borderThickness: 1,
  borderColor: '#ffffff',
  borderOpacity: 0.38,
  headOffset: 0.06, // world metres above the head
  screenGap: 15, // px between projected head and the bar
  minWidth: 45,
  maxWidth: 110,
  distanceScaling: 1, // 0 = fixed size, 1 = fully distance based
  distanceReference: 14, // metres at which the bar is barWidth wide

  visibleDuration: 2.0,
  fadeDuration: 0.25,
  damageAnimDuration: 0.2,
  damageHoldDuration: 0.06,
  shieldBreakFlashDuration: 0.2,

  shieldTier: 'auto', // auto | white | blue | purple | red
  shieldColorWhite: '#E8EDF2',
  shieldColorBlue: '#509EFF',
  shieldColorPurple: '#B45CFF',
  shieldColorRed: '#FF4545',
  shieldLagColor: '#FFFFFF',
  healthColor: '#FFB8B8',
  healthDepletedColor: '#B82432',
  backgroundColor: '#161A22',
  backgroundOpacity: 0.82,

  damageNumberFontSize: 24,
  damageNumberOffsetX: 8, // px right of the bar's right edge
  damageNumberOffsetY: -4, // px relative to the bar top
  damageNumberFloatSpeed: 34, // px per second
  damageNumberLifetime: 0.9,
  damageNumberAccumulationWindow: 0.5,
  damageNumberHealthColor: '#FF7A7A',

  occlusionCheck: true,
  occlusionGraceTime: 0.15,
};

export function createCombatIndicatorConfig() {
  return { ...COMBAT_INDICATOR_DEFAULTS };
}

// Dev panel fields: [key, label, 'bool' | 'color' | ['select', ...options] | [min, max, step]]
export const COMBAT_INDICATOR_FIELDS = [
  ['enabled', 'Enabled', 'bool'],
  ['debugAlwaysShow', 'Always show (preview)', 'bool'],
  ['barWidth', 'Bar width', [40, 160, 1]],
  ['barHeight', 'Bar height', [2, 14, 0.5]],
  ['borderThickness', 'Border thickness', [0, 4, 0.5]],
  ['borderOpacity', 'Border opacity', [0, 1, 0.01]],
  ['headOffset', 'Head offset (m)', [-0.3, 0.8, 0.01]],
  ['screenGap', 'Gap above head (px)', [0, 60, 1]],
  ['minWidth', 'Min width', [20, 100, 1]],
  ['maxWidth', 'Max width', [60, 200, 1]],
  ['distanceScaling', 'Distance scaling', [0, 1, 0.05]],
  ['distanceReference', 'Distance reference (m)', [4, 40, 0.5]],
  ['visibleDuration', 'Visible duration (s)', [0.3, 6, 0.05]],
  ['fadeDuration', 'Fade duration (s)', [0.05, 1, 0.01]],
  ['damageAnimDuration', 'Damage anim (s)', [0.05, 0.6, 0.01]],
  ['damageHoldDuration', 'Damage hold (s)', [0, 0.3, 0.01]],
  ['shieldBreakFlashDuration', 'Shield break flash (s)', [0, 0.6, 0.01]],
  ['shieldTier', 'Shield tier', ['select', 'auto', 'white', 'blue', 'purple', 'red']],
  ['shieldColorWhite', 'Shield white', 'color'],
  ['shieldColorBlue', 'Shield blue', 'color'],
  ['shieldColorPurple', 'Shield purple', 'color'],
  ['shieldColorRed', 'Shield red', 'color'],
  ['shieldLagColor', 'Shield lost color', 'color'],
  ['healthColor', 'Health color', 'color'],
  ['healthDepletedColor', 'Health lost color', 'color'],
  ['backgroundColor', 'Background color', 'color'],
  ['backgroundOpacity', 'Background opacity', [0, 1, 0.01]],
  ['damageNumberFontSize', 'Number font size', [10, 48, 1]],
  ['damageNumberOffsetX', 'Number offset X', [-60, 80, 1]],
  ['damageNumberOffsetY', 'Number offset Y', [-60, 60, 1]],
  ['damageNumberFloatSpeed', 'Number float speed', [0, 120, 1]],
  ['damageNumberLifetime', 'Number lifetime (s)', [0.2, 3, 0.05]],
  ['damageNumberAccumulationWindow', 'Number accumulate (s)', [0, 2, 0.05]],
  ['damageNumberHealthColor', 'Health number color', 'color'],
  ['occlusionCheck', 'Occlusion check', 'bool'],
  ['occlusionGraceTime', 'Occlusion grace (s)', [0, 0.6, 0.01]],
];
