import { ComputedTile, OrbitDirection, TileSpec, TileSpeedChange, WorldDefinition } from './types';

export const TILE_SPACING = 96;
const TWO_PI = Math.PI * 2;
const DEG2RAD = Math.PI / 180;

function positiveSweep(fromAngle: number, toAngle: number, dir: OrbitDirection): number {
  let d = ((toAngle - fromAngle) * dir) % TWO_PI;
  if (d < 0) d += TWO_PI;
  // Treat exact zero overlap as a full 360° (2-beat) spin
  if (d < 0.001) return TWO_PI;
  return d;
}

/**
 * Compiles relative-safe directional tile specs into exact world positions,
 * sweep angles, cumulative beat positions, and exact scheduled hit times.
 *
 * Timing convention:
 * - tile[0] is the starting anchor tile.
 * - During countdown (songTime < 0), the orbiting planet sweeps around tile[0].
 * - tile[1].hitTime === 0 is the first tapped beat after countdown.
 */
function buildWorldTiles(
  specs: TileSpec[],
  startBpm: number,
  startDirection: OrbitDirection,
  countdownBeats: number
): { tiles: ComputedTile[]; totalBeats: number; totalDuration: number; hasSwirls: boolean; hasSpeedChanges: boolean; hasTriplets: boolean } {
  const tiles: ComputedTile[] = [];
  let x = 0;
  let y = 0;
  let currentBpm = startBpm;
  let currentDir: OrbitDirection = startDirection;
  let currentBeat = 0;
  let currentTime = 0;
  let hasSwirls = false;
  let hasSpeedChanges = false;
  let hasTriplets = false;

  for (let i = 0; i < specs.length; i++) {
    const spec = specs[i];
    const outAngle = spec.angleDeg * DEG2RAD;
    const prevAngle = i > 0 ? specs[i - 1].angleDeg * DEG2RAD : outAngle;

    let reverse = false;
    if (i >= 1 && spec.reverse) {
      currentDir = (currentDir * -1) as OrbitDirection;
      reverse = true;
      hasSwirls = true;
    }

    let speedChange: TileSpeedChange = 'none';
    if (i >= 1 && typeof spec.bpm === 'number' && Math.abs(spec.bpm - currentBpm) > 0.1) {
      speedChange = spec.bpm > currentBpm ? 'faster' : 'slower';
      currentBpm = spec.bpm;
      hasSpeedChanges = true;
    }

    const fromAngle = i === 0 ? outAngle : prevAngle + Math.PI;
    const toAngle = outAngle;
    const deltaAngle =
      i === 0 ? Math.PI * countdownBeats : positiveSweep(fromAngle, toAngle, currentDir);
    const beatSpan = i === 0 ? countdownBeats : deltaAngle / Math.PI;

    if (i >= 1 && i < specs.length - 1) {
      const frac = beatSpan - Math.floor(beatSpan);
      if (Math.abs(frac - 1 / 3) < 0.04 || Math.abs(frac - 2 / 3) < 0.04) {
        hasTriplets = true;
      }
    }

    const tileBeatIndex = i === 0 ? -countdownBeats : i === 1 ? 0 : currentBeat;
    const tileHitTime = i === 0 ? -countdownBeats * (60 / startBpm) : i === 1 ? 0 : currentTime;

    tiles.push({
      index: i,
      x,
      y,
      outAngle,
      fromAngle,
      toAngle,
      deltaAngle,
      beatSpan,
      beatIndex: tileBeatIndex,
      hitTime: tileHitTime,
      direction: currentDir,
      bpm: currentBpm,
      reverse,
      speedChange,
      checkpoint: Boolean(spec.checkpoint),
      hitState: i === 0 ? 'hit' : 'pending',
    });

    if (i >= 1) {
      currentBeat += beatSpan;
      currentTime += beatSpan * (60 / currentBpm);
    }

    x += Math.cos(outAngle) * TILE_SPACING;
    y += Math.sin(outAngle) * TILE_SPACING;
  }

  // Add the terminal destination tile where the run completes
  const lastSpec = specs[specs.length - 1];
  const lastAngle = lastSpec.angleDeg * DEG2RAD;
  tiles.push({
    index: specs.length,
    x,
    y,
    outAngle: lastAngle,
    fromAngle: lastAngle + Math.PI,
    toAngle: lastAngle,
    deltaAngle: Math.PI,
    beatSpan: 0,
    beatIndex: currentBeat,
    hitTime: currentTime,
    direction: currentDir,
    bpm: currentBpm,
    reverse: false,
    speedChange: 'none',
    checkpoint: false,
    hitState: 'pending',
  });

  return {
    tiles,
    totalBeats: currentBeat,
    totalDuration: currentTime,
    hasSwirls,
    hasSpeedChanges,
    hasTriplets,
  };
}

function line(angleDeg: number, count: number): TileSpec[] {
  return Array.from({ length: count }, () => ({ angleDeg }));
}

function cornerPair(firstDeg: number, secondDeg: number, repeat: number): TileSpec[] {
  const out: TileSpec[] = [];
  for (let i = 0; i < repeat; i++) {
    out.push({ angleDeg: firstDeg }, { angleDeg: secondDeg });
  }
  return out;
}

// ---------------------------------------------------------------------------
// WORLD 1: First Spark (96 BPM) — Straight runs & warm 90° corner cadences
// Teaches steady pulse, 1.5-beat breaths, and 0.5-beat pickups.
// ---------------------------------------------------------------------------
const world1Specs: TileSpec[] = [
  // Intro straight run (8 beats)
  ...line(0, 8),
  // First gentle corner staircase down-right (1.5 / 0.5 groove)
  { angleDeg: 90 },
  { angleDeg: 0, checkpoint: true },
  ...line(0, 3),
  { angleDeg: -90 },
  { angleDeg: 0 },
  ...line(0, 3),
  // Repeating square wave motif
  ...line(90, 2),
  { angleDeg: 0, checkpoint: true },
  ...line(0, 2),
  { angleDeg: -90 },
  { angleDeg: -90 },
  ...line(0, 3),
  // Stepping cadence
  ...cornerPair(90, 0, 3),
  ...line(0, 3),
  // Wide arch climb
  { angleDeg: -90, checkpoint: true },
  ...line(-90, 2),
  ...line(0, 4),
  ...line(90, 2),
  ...line(0, 4),
  // Joyful zig-zag bridge
  ...cornerPair(-90, 0, 3),
  ...line(0, 2),
  ...cornerPair(90, 0, 2),
  // Finale straight resolve
  ...line(0, 6),
];

// ---------------------------------------------------------------------------
// WORLD 2: Glacial Turn (112 BPM) — Introduces Swirl (CW <-> CCW) reversals
// ---------------------------------------------------------------------------
const world2Specs: TileSpec[] = [
  ...line(0, 6),
  // First clear swirl on straight path so player feels the reversal immediately
  { angleDeg: 0, reverse: true },
  ...line(0, 4),
  // Flowing corner with swirl to make a crisp 0.5-beat turn
  { angleDeg: 90, reverse: true, checkpoint: true },
  ...line(90, 2),
  { angleDeg: 0 },
  ...line(0, 3),
  // Reversed staircase (now CCW so -90 is 1.5, 0 is 0.5)
  { angleDeg: -90, reverse: true },
  { angleDeg: 0 },
  { angleDeg: -90 },
  { angleDeg: 0 },
  ...line(0, 3),
  // Balanced double-swirl arch
  { angleDeg: 90, checkpoint: true },
  ...line(90, 2),
  { angleDeg: 0, reverse: true },
  ...line(0, 2),
  { angleDeg: -90, reverse: true },
  ...line(-90, 2),
  { angleDeg: 0 },
  ...line(0, 3),
  // Alternating swirl cadence
  { angleDeg: 0, reverse: true },
  ...line(0, 2),
  { angleDeg: 90 },
  { angleDeg: 0, reverse: true },
  { angleDeg: -90 },
  { angleDeg: 0, checkpoint: true },
  ...line(0, 3),
  // Mirror ribbon descent
  ...cornerPair(90, 0, 3),
  { angleDeg: 0, reverse: true },
  ...cornerPair(-90, 0, 3),
  // Crystalline finish
  { angleDeg: 0, reverse: true },
  ...line(0, 5),
];

// ---------------------------------------------------------------------------
// WORLD 3: Pulse Corridor (122 BPM) — Speed shifts + 60°/120° hexagonal triplets
// ---------------------------------------------------------------------------
const world3Specs: TileSpec[] = [
  ...line(0, 6),
  // Gentle 60° hexagonal ridge (120° = 0.67 beat feel)
  { angleDeg: -60 },
  { angleDeg: 0 },
  { angleDeg: 60 },
  { angleDeg: 0 },
  ...line(0, 3),
  // First tempo lift to 136 BPM
  { angleDeg: 0, bpm: 136, checkpoint: true },
  ...line(0, 4),
  { angleDeg: -60 },
  { angleDeg: -60 },
  { angleDeg: 0 },
  { angleDeg: 60 },
  { angleDeg: 60 },
  { angleDeg: 0 },
  ...line(0, 2),
  // Breath down to 108 BPM with wide square step
  { angleDeg: 90, bpm: 108 },
  ...line(90, 2),
  { angleDeg: 0, reverse: true },
  ...line(0, 3),
  // Build back up to 128 BPM
  { angleDeg: 0, bpm: 128, checkpoint: true },
  ...line(0, 2),
  { angleDeg: -60 },
  { angleDeg: 60 },
  { angleDeg: 0 },
  { angleDeg: -60 },
  { angleDeg: 60 },
  { angleDeg: 0 },
  ...line(0, 2),
  // Swirl + speed sprint to 142 BPM
  { angleDeg: 0, reverse: true, bpm: 142 },
  ...line(0, 4),
  { angleDeg: -90 },
  { angleDeg: 0 },
  { angleDeg: 90 },
  { angleDeg: 0 },
  ...line(0, 2),
  // Cool down resolve to 122 BPM
  { angleDeg: 0, bpm: 122, reverse: true },
  ...line(0, 6),
];

// ---------------------------------------------------------------------------
// WORLD 4: Twin Pendulum (132 BPM) — Dynamic spirals, square runs & swirl chains
// ---------------------------------------------------------------------------
const world4Specs: TileSpec[] = [
  ...line(0, 6),
  // Syncopated pendulum swing
  { angleDeg: 90 },
  { angleDeg: 0 },
  { angleDeg: -90 },
  { angleDeg: 0 },
  { angleDeg: 90, reverse: true },
  { angleDeg: 0 },
  { angleDeg: -90 },
  { angleDeg: 0, checkpoint: true },
  ...line(0, 3),
  // Speed burst 148 BPM straight corridor
  { angleDeg: 0, bpm: 148 },
  ...line(0, 6),
  { angleDeg: 0, reverse: true },
  ...line(0, 4),
  // Tight ascending chevron
  { angleDeg: -60 },
  { angleDeg: 0 },
  { angleDeg: -60 },
  { angleDeg: 0 },
  { angleDeg: 60, reverse: true, checkpoint: true },
  { angleDeg: 0 },
  { angleDeg: 60 },
  { angleDeg: 0 },
  // Half-time dramatic slowdown (110 BPM)
  { angleDeg: 0, bpm: 110 },
  ...line(0, 2),
  { angleDeg: 90 },
  { angleDeg: 90 },
  { angleDeg: 0 },
  { angleDeg: -90 },
  { angleDeg: -90 },
  { angleDeg: 0 },
  // Ramp up to 138 BPM
  { angleDeg: 0, bpm: 138, reverse: true, checkpoint: true },
  ...line(0, 3),
  ...cornerPair(90, 0, 2),
  { angleDeg: 0, reverse: true },
  ...cornerPair(-90, 0, 2),
  { angleDeg: 0, bpm: 152 },
  ...line(0, 6),
  { angleDeg: 90 },
  { angleDeg: 0 },
  { angleDeg: 0, bpm: 132 },
  ...line(0, 4),
];

// ---------------------------------------------------------------------------
// WORLD 5: Solstice Finale (140 BPM) — Master showcase of all geometry
// ---------------------------------------------------------------------------
const world5Specs: TileSpec[] = [
  ...line(0, 6),
  // Opening diamond arch
  { angleDeg: -60 },
  { angleDeg: 0 },
  { angleDeg: 60 },
  { angleDeg: 0 },
  { angleDeg: 0, reverse: true },
  { angleDeg: -60 },
  { angleDeg: 0 },
  { angleDeg: 60 },
  { angleDeg: 0, checkpoint: true },
  // Accelerate into twin corridor
  { angleDeg: 0, bpm: 156 },
  ...line(0, 5),
  { angleDeg: 90 },
  { angleDeg: 0 },
  { angleDeg: -90 },
  { angleDeg: 0 },
  { angleDeg: 0, reverse: true },
  ...line(0, 4),
  // Suspended breath (116 BPM)
  { angleDeg: 0, bpm: 116, checkpoint: true },
  ...line(0, 2),
  { angleDeg: -90 },
  { angleDeg: -90 },
  { angleDeg: 0, reverse: true },
  { angleDeg: 90 },
  { angleDeg: 90 },
  { angleDeg: 0 },
  // Hexagonal wave climb (142 BPM)
  { angleDeg: 0, bpm: 142 },
  { angleDeg: -60 },
  { angleDeg: -60 },
  { angleDeg: 0 },
  { angleDeg: 60 },
  { angleDeg: 0 },
  { angleDeg: -60, reverse: true },
  { angleDeg: 0 },
  { angleDeg: 60 },
  { angleDeg: 60 },
  { angleDeg: 0, checkpoint: true },
  // Grand finale surge (162 BPM)
  { angleDeg: 0, bpm: 162 },
  ...line(0, 6),
  { angleDeg: 0, reverse: true },
  ...cornerPair(90, 0, 2),
  { angleDeg: 0, reverse: true },
  ...cornerPair(-90, 0, 2),
  // Triumphant deceleration into final chord
  { angleDeg: 0, bpm: 132 },
  ...line(0, 6),
];

function createWorld(
  meta: Omit<WorldDefinition, 'tiles' | 'totalBeats' | 'totalDuration' | 'hasSwirls' | 'hasSpeedChanges' | 'hasTriplets'>,
  specs: TileSpec[]
): WorldDefinition {
  const compiled = buildWorldTiles(specs, meta.bpm, meta.startDirection, meta.countdownBeats);
  return {
    ...meta,
    ...compiled,
  };
}

export const WORLDS: WorldDefinition[] = [
  createWorld(
    {
      id: 'first-spark',
      number: '01',
      title: 'First Spark',
      subtitle: 'Steady pulse and warm ninety-degree cadences',
      difficultyLabel: 'Intro',
      difficultyStars: 1,
      bpm: 96,
      startDirection: 1,
      countdownBeats: 4,
      theme: {
        bgTop: '#16111B',
        bgBottom: '#0C0F17',
        horizonGlow: 'rgba(255, 114, 62, 0.14)',
        tileFill: '#241F2D',
        tileEdge: '#4B3E57',
        tileActive: '#FFB067',
        tileHit: '#393245',
        gridAccent: 'rgba(255, 179, 107, 0.08)',
        fireCore: '#FF5A2B',
        fireGlow: '#FF9E44',
        iceCore: '#2BB0FF',
        iceGlow: '#99E3FF',
        particleAccent: '#FFD199',
      },
      music: {
        chords: [
          [53, 57, 60, 64], // Fmaj7
          [50, 53, 57, 60], // Dm7
          [46, 50, 53, 57], // Bbmaj7
          [48, 52, 55, 60], // C
        ],
        beatsPerChord: 4,
        melodyBase: 65,
        melodyPattern: [0, 4, 7, 12, 9, 7, 4, 2, 0, 7, 5, 4, 2, 4, 7, 11],
        groove: 'warm',
        timbre: 'rhodes',
      },
    },
    world1Specs
  ),
  createWorld(
    {
      id: 'glacial-turn',
      number: '02',
      title: 'Glacial Turn',
      subtitle: 'Swirl tiles that reverse your orbit mid-phrase',
      difficultyLabel: 'Steady',
      difficultyStars: 2,
      bpm: 112,
      startDirection: 1,
      countdownBeats: 4,
      theme: {
        bgTop: '#0E1926',
        bgBottom: '#08101A',
        horizonGlow: 'rgba(56, 189, 248, 0.14)',
        tileFill: '#162638',
        tileEdge: '#325372',
        tileActive: '#7DD3FC',
        tileHit: '#21374F',
        gridAccent: 'rgba(125, 211, 252, 0.08)',
        fireCore: '#FF6038',
        fireGlow: '#FFA95E',
        iceCore: '#2CC2FF',
        iceGlow: '#B3EEFF',
        particleAccent: '#A5F3FC',
      },
      music: {
        chords: [
          [50, 53, 57, 60], // Dm7
          [46, 50, 53, 57], // Bbmaj7
          [48, 52, 55, 58], // C7
          [45, 48, 52, 57], // Am7
        ],
        beatsPerChord: 4,
        melodyBase: 62,
        melodyPattern: [0, 3, 7, 10, 12, 10, 7, 3, 5, 7, 12, 10, 7, 5, 3, 2],
        groove: 'crisp',
        timbre: 'marimba',
      },
    },
    world2Specs
  ),
  createWorld(
    {
      id: 'pulse-corridor',
      number: '03',
      title: 'Pulse Corridor',
      subtitle: 'Tempo shifts paired with sixty-degree triplets',
      difficultyLabel: 'Challenging',
      difficultyStars: 3,
      bpm: 122,
      startDirection: 1,
      countdownBeats: 4,
      theme: {
        bgTop: '#16142A',
        bgBottom: '#0B0C18',
        horizonGlow: 'rgba(167, 139, 250, 0.14)',
        tileFill: '#23203E',
        tileEdge: '#4B457A',
        tileActive: '#FCD34D',
        tileHit: '#322D54',
        gridAccent: 'rgba(252, 211, 77, 0.07)',
        fireCore: '#FF5430',
        fireGlow: '#FFB054',
        iceCore: '#2DA8FF',
        iceGlow: '#9EDBFF',
        particleAccent: '#FDE68A',
      },
      music: {
        chords: [
          [45, 48, 52, 55], // Am7
          [41, 45, 48, 52], // Fmaj7
          [43, 47, 50, 55], // G
          [40, 43, 47, 50], // Em7
        ],
        beatsPerChord: 4,
        melodyBase: 69,
        melodyPattern: [0, 3, 7, 5, 3, 7, 10, 12, 10, 7, 5, 3, 0, 2, 3, 7],
        groove: 'syncopated',
        timbre: 'pulse',
      },
    },
    world3Specs
  ),
  createWorld(
    {
      id: 'twin-pendulum',
      number: '04',
      title: 'Twin Pendulum',
      subtitle: 'Rapid swirl chains and alternating square waves',
      difficultyLabel: 'Intense',
      difficultyStars: 4,
      bpm: 132,
      startDirection: 1,
      countdownBeats: 4,
      theme: {
        bgTop: '#1C1117',
        bgBottom: '#0C0B10',
        horizonGlow: 'rgba(244, 63, 94, 0.14)',
        tileFill: '#2C1B24',
        tileEdge: '#5E384A',
        tileActive: '#FDA4AF',
        tileHit: '#3E2733',
        gridAccent: 'rgba(253, 164, 175, 0.07)',
        fireCore: '#FF4929',
        fireGlow: '#FFA24C',
        iceCore: '#33B5FF',
        iceGlow: '#A6E7FF',
        particleAccent: '#FECDD3',
      },
      music: {
        chords: [
          [40, 43, 47, 50], // Em7
          [48, 52, 55, 59], // Cmaj7
          [43, 47, 50, 54], // Gmaj7
          [47, 50, 54, 57], // Bm7
        ],
        beatsPerChord: 4,
        melodyBase: 64,
        melodyPattern: [0, 7, 10, 12, 7, 3, 5, 12, 10, 7, 5, 3, 2, 7, 3, 0],
        groove: 'driving',
        timbre: 'lead',
      },
    },
    world4Specs
  ),
  createWorld(
    {
      id: 'solstice-finale',
      number: '05',
      title: 'Solstice Finale',
      subtitle: 'Full orbital geometry at peak cadence',
      difficultyLabel: 'Master',
      difficultyStars: 5,
      bpm: 140,
      startDirection: 1,
      countdownBeats: 4,
      theme: {
        bgTop: '#141B29',
        bgBottom: '#0A0D16',
        horizonGlow: 'rgba(251, 191, 36, 0.14)',
        tileFill: '#212A3E',
        tileEdge: '#4A5B7C',
        tileActive: '#FBBF24',
        tileHit: '#2E3A54',
        gridAccent: 'rgba(251, 191, 36, 0.08)',
        fireCore: '#FF5324',
        fireGlow: '#FFC15E',
        iceCore: '#28BAFF',
        iceGlow: '#B8ECFF',
        particleAccent: '#FDE047',
      },
      music: {
        chords: [
          [48, 51, 55, 58], // Cm7
          [44, 48, 51, 55], // Abmaj7
          [46, 50, 53, 58], // Bb
          [43, 47, 50, 55], // G7
        ],
        beatsPerChord: 4,
        melodyBase: 60,
        melodyPattern: [0, 7, 12, 15, 14, 12, 10, 7, 8, 12, 15, 17, 15, 12, 11, 7],
        groove: 'finale',
        timbre: 'celestial',
      },
    },
    world5Specs
  ),
];

export function cloneTiles(tiles: ComputedTile[]): ComputedTile[] {
  return tiles.map((t) => ({ ...t, hitState: t.index === 0 ? 'hit' : 'pending', hitJudgment: undefined }));
}
