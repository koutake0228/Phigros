export const PHI_MAGIC = 'PHI1';
export const PHI_FORMAT_VERSION = 1;
export const FIXED_LANES = 6;

export const JUDGE_WINDOWS = {
  PERFECT: 0.080,
  GOOD: 0.160,
  BAD: 0.180,
  HOLD_TAIL_GRACE: 0.200,
  HOLD_REGRAB_GRACE: 0.060,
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

export const HIT_HALF_WIDTH = 0.13;
export const FLICK_DIST_THRESHOLD = 0.042;
export const FLICK_VEL_THRESHOLD = 0.35;
export const BASE_NOTE_SPEED = 0.65;
export const DEFAULT_NOTE_SPEED = 10;
export const NOTE_SPEED_DIVISOR = 10;
export const LEAD_IN_SEC = 2.5;

export const COLORS = {
  bg: '#0b0d12',
  surface: '#141822',
  border: '#262c3a',
  text: '#eef1f6',
  textMuted: '#8d97ab',
  lineNormal: '#e8edf5',
  lineFC: '#5ec8ff',
  lineAP: '#f5d47a',
  tap: '#42d4ff',
  tapCore: '#e6faff',
  drag: '#f7e04a',
  dragCore: '#fffbe0',
  flick: '#ff557a',
  flickCore: '#ffe6ec',
  hold: '#42d4ff',
  holdBody: 'rgba(66, 212, 255, 0.48)',
  holdRail: 'rgba(180, 242, 255, 0.85)',
  multiBorder: '#ffe875',
  perfect: '#f5d47a',
  good: '#5ec8ff',
  bad: '#ff6488',
};

export const DEFAULT_SETTINGS = {
  offsetMs: 0,
  autoPlay: false,
  seEnabled: true,
  seVolume: 0.7,
  forceLandscape: true,
  noteSize: 1.0,
};

export const SETTINGS_STORAGE_KEY = 'phigros_proto_settings_v1';
