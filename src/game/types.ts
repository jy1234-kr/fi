export type GameScreen = 'TITLE' | 'COUNTDOWN' | 'PLAYING' | 'PAUSED' | 'VICTORY' | 'FAILED';

export type JudgmentDifficulty = 'lenient' | 'standard' | 'strict';

export type JudgmentKind =
  | 'perfect'
  | 'early_perfect'
  | 'late_perfect'
  | 'too_early'
  | 'too_late'
  | 'miss';

export type OrbitDirection = 1 | -1; // +1 = CW on canvas Y-down, -1 = CCW

export type TileSpeedChange = 'none' | 'faster' | 'slower';

export interface TileSpec {
  /** Outgoing direction from this tile to the next tile, in degrees (0=right, 90=down, 180=left, -90=up). */
  angleDeg: number;
  /** Reverses orbit direction upon landing on this tile. */
  reverse?: boolean;
  /** Sets the BPM starting from this tile onward. */
  bpm?: number;
  /** Optional practice checkpoint marker. */
  checkpoint?: boolean;
}

export interface ComputedTile {
  index: number;
  x: number;
  y: number;
  /** Outgoing direction to next tile (radians). */
  outAngle: number;
  /** Angle of the incoming orbiting planet relative to this tile as pivot (radians). */
  fromAngle: number;
  /** Angle of the target next tile relative to this tile as pivot (radians). */
  toAngle: number;
  /** Positive sweep angle (radians) from fromAngle to toAngle in `direction`. */
  deltaAngle: number;
  /** Number of beats spent traveling from this tile to tile[index+1]. */
  beatSpan: number;
  /** Cumulative beat count at the moment the planet lands on this tile. */
  beatIndex: number;
  /** Exact scheduled hit time (in seconds, relative to song start = tile[1].hitTime = 0) to land on this tile. */
  hitTime: number;
  /** Orbit direction active while leaving this tile toward tile[index+1]. */
  direction: OrbitDirection;
  /** Active BPM while leaving this tile toward tile[index+1]. */
  bpm: number;
  /** Visual marker: this tile reverses spin direction. */
  reverse: boolean;
  /** Visual marker: speed change type. */
  speedChange: TileSpeedChange;
  /** Practice checkpoint. */
  checkpoint: boolean;
  /** Runtime hit state. */
  hitState: 'pending' | 'hit' | 'missed';
  hitJudgment?: JudgmentKind;
}

export interface WorldTheme {
  bgTop: string;
  bgBottom: string;
  horizonGlow: string;
  tileFill: string;
  tileEdge: string;
  tileActive: string;
  tileHit: string;
  gridAccent: string;
  fireCore: string;
  fireGlow: string;
  iceCore: string;
  iceGlow: string;
  particleAccent: string;
}

export interface WorldMusicConfig {
  /** MIDI root notes for each chord in the progression. */
  chords: number[][];
  /** Beats per chord change. */
  beatsPerChord: number;
  /** Scale MIDI offsets above base root for arpeggio / melody motifs. */
  melodyPattern: number[];
  /** Base MIDI octave for melody. */
  melodyBase: number;
  /** Percussion style. */
  groove: 'warm' | 'crisp' | 'syncopated' | 'driving' | 'finale';
  /** Synth timbre style. */
  timbre: 'rhodes' | 'marimba' | 'pulse' | 'lead' | 'celestial';
}

export interface WorldDefinition {
  id: string;
  number: string;
  title: string;
  subtitle: string;
  difficultyLabel: string;
  difficultyStars: number;
  bpm: number;
  startDirection: OrbitDirection;
  countdownBeats: number;
  theme: WorldTheme;
  music: WorldMusicConfig;
  tiles: ComputedTile[];
  totalBeats: number;
  totalDuration: number;
  hasSwirls: boolean;
  hasSpeedChanges: boolean;
  hasTriplets: boolean;
}

export interface JudgmentWindows {
  perfect: number; // ms
  good: number; // ms (early_perfect / late_perfect)
  miss: number; // ms (outer boundary before fail)
  earlyReject: number; // ms (tapping between miss and earlyReject triggers Too Early fail)
}

export const JUDGMENT_PRESETS: Record<JudgmentDifficulty, JudgmentWindows> = {
  lenient: { perfect: 58, good: 105, miss: 165, earlyReject: 280 },
  standard: { perfect: 42, good: 78, miss: 125, earlyReject: 245 },
  strict: { perfect: 28, good: 54, miss: 88, earlyReject: 210 },
};

export interface GameSettings {
  audioOffsetMs: number;
  difficulty: JudgmentDifficulty;
  speedScale: number; // 0.75 | 0.9 | 1 | 1.15
  noFail: boolean;
  hitSound: boolean;
  muted: boolean;
  showTimingBar: boolean;
  musicVolume: number; // 0..1
}

export const DEFAULT_SETTINGS: GameSettings = {
  audioOffsetMs: 0,
  difficulty: 'standard',
  speedScale: 1,
  noFail: false,
  hitSound: true,
  muted: false,
  showTimingBar: true,
  musicVolume: 0.8,
};

export interface BestRecord {
  bestAccuracy: number; // 0..100
  bestProgress: number; // 0..100
  bestCombo: number;
  cleared: boolean;
  rank: RankGrade;
  attempts: number;
}

export type RankGrade = 'S+' | 'S' | 'A' | 'B' | 'C' | 'F';

export interface JudgmentCounts {
  perfect: number;
  earlyPerfect: number;
  latePerfect: number;
  tooEarly: number;
  tooLate: number;
  miss: number;
}

export interface RunSummary {
  worldId: string;
  cleared: boolean;
  progress: number; // 0..100
  accuracy: number; // 0..100
  rank: RankGrade;
  combo: number;
  maxCombo: number;
  counts: JudgmentCounts;
  avgOffsetMs: number;
  failReason?: 'too_early' | 'too_late';
  failTileIndex?: number;
  totalTiles: number;
  tilesHit: number;
  speedScale: number;
  noFail: boolean;
}

export interface TimingTick {
  offsetMs: number;
  judgment: JudgmentKind;
  createdAt: number; // performance.now()
}

export interface FloatingText {
  x: number;
  y: number;
  text: string;
  subtext?: string;
  color: string;
  createdAt: number;
  duration: number;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
  shape: 'circle' | 'shard' | 'ring';
}

export interface Ripple {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  color: string;
  alpha: number;
  lineWidth: number;
}

export interface TrailPoint {
  x: number;
  y: number;
  age: number;
}
