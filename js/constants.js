export const PHI_MAGIC = 'PHI1';
export const PHI_FORMAT_VERSION = 1;

export const JUDGE_WINDOWS = {
  PERFECT: 0.080,
  GOOD: 0.160,
  BAD: 0.220,
  HOLD_TAIL_GRACE: 0.120,
};

export const SCORE = {
  MAX: 1000000,
  ACC_MAX: 900000,
  COMBO_MAX: 100000,
  GOOD_WEIGHT: 0.65,
};

export const RANKS = [
  { id: 'φ', minScore: 1000000, requireAllPerfect: true },
  { id: 'V', minScore: 960000 },
  { id: 'S', minScore: 920000 },
  { id: 'A', minScore: 880000 },
  { id: 'B', minScore: 820000 },
  { id: 'C', minScore: 700000 },
  { id: 'F', minScore: 0 },
];

export const HIT_HALF_WIDTH = 0.16;
export const FLICK_DIST_THRESHOLD = 0.024;
export const FLICK_VEL_THRESHOLD = 0.35;
export const BASE_NOTE_SPEED = 0.65;
export const LEAD_IN_SEC = 1.5;

export const KEY_LANES = {
  KeyS: -0.36,
  KeyD: -0.22,
  KeyF: -0.08,
  Space: 0.0,
  KeyJ: 0.08,
  KeyK: 0.22,
  KeyL: 0.36,
};

export const COLORS = {
  bg: '#0b0d12',
  surface: '#141822',
  border: '#262c3a',
  text: '#eef1f6',
  textMuted: '#8d97ab',
  lineNormal: '#e8edf5',
  lineFC: '#5ec8ff',
  lineAP: '#f5d47a',
  tap: '#57d4ff',
  drag: '#f5cd63',
  flick: '#ff6488',
  hold: '#57d4ff',
  holdBody: 'rgba(87, 212, 255, 0.42)',
  multiBorder: '#ffd977',
  perfect: '#f5d47a',
  good: '#5ec8ff',
  bad: '#ff6488',
};

export const DEFAULT_SETTINGS = {
  offsetMs: 0,
  noteSpeed: 1.0,
  autoPlay: false,
};

export const SETTINGS_STORAGE_KEY = 'phigros_proto_settings_v1';
