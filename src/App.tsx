import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { RhythmAudioEngine } from './game/audio';
import { cloneTiles, TILE_SPACING, WORLDS } from './game/levels';
import { GameRenderer } from './game/renderer';
import {
  computeRank,
  loadRecords,
  loadSettings,
  mergeBestRecord,
  saveRecords,
  saveSettings,
} from './game/storage';
import {
  BestRecord,
  ComputedTile,
  FloatingText,
  GameScreen,
  GameSettings,
  JUDGMENT_PRESETS,
  JudgmentCounts,
  JudgmentDifficulty,
  JudgmentKind,
  Particle,
  Ripple,
  RunSummary,
  TimingTick,
  TrailPoint,
  WorldDefinition,
} from './game/types';
import { CalibrationModal } from './components/CalibrationModal';
import { PauseOverlay } from './components/PauseOverlay';
import { ResultsOverlay } from './components/ResultsOverlay';

const SPEED_OPTIONS = [0.75, 0.9, 1, 1.15];
const DIFFICULTY_OPTIONS: { id: JudgmentDifficulty; label: string }[] = [
  { id: 'lenient', label: 'Lenient' },
  { id: 'standard', label: 'Standard' },
  { id: 'strict', label: 'Strict' },
];

const IGNORED_GAME_KEYS = new Set([
  'ShiftLeft',
  'ShiftRight',
  'ControlLeft',
  'ControlRight',
  'AltLeft',
  'AltRight',
  'MetaLeft',
  'MetaRight',
  'CapsLock',
  'Tab',
  'NumLock',
  'ScrollLock',
]);

function emptyCounts(): JudgmentCounts {
  return {
    perfect: 0,
    earlyPerfect: 0,
    latePerfect: 0,
    tooEarly: 0,
    tooLate: 0,
    miss: 0,
  };
}

function calcAccuracy(counts: JudgmentCounts): number {
  const total =
    counts.perfect +
    counts.earlyPerfect +
    counts.latePerfect +
    counts.tooEarly +
    counts.tooLate +
    counts.miss;
  if (total === 0) return 100;
  const weighted =
    counts.perfect * 1.0 +
    (counts.earlyPerfect + counts.latePerfect) * 0.72 +
    (counts.tooEarly + counts.tooLate) * 0.25;
  return (weighted / total) * 100;
}

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioRef = useRef<RhythmAudioEngine | null>(null);
  const rendererRef = useRef<GameRenderer | null>(null);

  if (!audioRef.current) {
    audioRef.current = new RhythmAudioEngine();
  }
  if (!rendererRef.current) {
    rendererRef.current = new GameRenderer();
  }

  const [selectedWorldId, setSelectedWorldId] = useState<string>(WORLDS[0].id);
  const [screen, setScreen] = useState<GameScreen>('TITLE');
  const [settings, setSettings] = useState<GameSettings>(() => {
    const loaded = loadSettings();
    audioRef.current?.setMuted(loaded.muted);
    audioRef.current?.setMusicVolume(loaded.musicVolume);
    return loaded;
  });
  const [records, setRecords] = useState<Record<string, BestRecord>>(() => loadRecords());
  const [calibrationOpen, setCalibrationOpen] = useState(false);
  const [summary, setSummary] = useState<RunSummary | null>(null);
  const [timingTicks, setTimingTicks] = useState<TimingTick[]>([]);

  // Live HUD state synced smoothly on hits / transitions (not every frame)
  const [hudProgress, setHudProgress] = useState(0);
  const [hudAccuracy, setHudAccuracy] = useState(100);
  const [hudCombo, setHudCombo] = useState(0);
  const [hudBpm, setHudBpm] = useState(WORLDS[0].bpm);
  const [hudHintsVisible, setHudHintsVisible] = useState(true);
  const [hasCheckpoint, setHasCheckpoint] = useState(false);

  const selectedWorld = useMemo<WorldDefinition>(
    () => WORLDS.find((w) => w.id === selectedWorldId) ?? WORLDS[0],
    [selectedWorldId]
  );

  // Authoritative mutable simulation refs (avoid React re-renders inside 60fps loop)
  const screenRef = useRef<GameScreen>('TITLE');
  const worldRef = useRef<WorldDefinition>(selectedWorld);
  const settingsRef = useRef<GameSettings>(settings);
  const tilesRef = useRef<ComputedTile[]>(cloneTiles(selectedWorld.tiles));
  const pivotIndexRef = useRef(0);
  const pivotIsFireRef = useRef(true);
  const countsRef = useRef<JudgmentCounts>(emptyCounts());
  const comboRef = useRef(0);
  const maxComboRef = useRef(0);
  const offsetSumRef = useRef(0);
  const offsetCountRef = useRef(0);
  const lastCheckpointRef = useRef(0);
  const startedFromCheckpointRef = useRef(false);
  const resultLockUntilRef = useRef(0);
  const failStateRef = useRef(false);

  // Visual / juice refs
  const cameraXRef = useRef(0);
  const cameraYRef = useRef(0);
  const beatPulseRef = useRef(0);
  const lastWholeBeatRef = useRef(-999);
  const shakePowerRef = useRef(0);
  const particlesRef = useRef<Particle[]>([]);
  const ripplesRef = useRef<Ripple[]>([]);
  const floatingRef = useRef<FloatingText[]>([]);
  const fireTrailRef = useRef<TrailPoint[]>([]);
  const iceTrailRef = useRef<TrailPoint[]>([]);
  const previewTimeRef = useRef(0);
  const lastFrameMsRef = useRef(performance.now());
  const reducedMotionRef = useRef(false);
  const canvasSizeRef = useRef({ width: window.innerWidth, height: window.innerHeight, dpr: 1 });

  // Sync refs
  useEffect(() => {
    screenRef.current = screen;
  }, [screen]);

  useEffect(() => {
    worldRef.current = selectedWorld;
    setHudBpm(Math.round(selectedWorld.bpm * settings.speedScale));
    if (screenRef.current === 'TITLE') {
      tilesRef.current = cloneTiles(selectedWorld.tiles);
      pivotIndexRef.current = 0;
      cameraXRef.current = 120;
      cameraYRef.current = 0;
      fireTrailRef.current = [];
      iceTrailRef.current = [];
      previewTimeRef.current = 0;
    }
  }, [selectedWorld, settings.speedScale]);

  useEffect(() => {
    settingsRef.current = settings;
    audioRef.current?.setMuted(settings.muted);
    audioRef.current?.setMusicVolume(settings.musicVolume);
    saveSettings(settings);
  }, [settings]);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    reducedMotionRef.current = mq.matches;
    const onChange = (e: MediaQueryListEvent) => {
      reducedMotionRef.current = e.matches;
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Visual spawn helpers
  const spawnHitBurst = useCallback(
    (x: number, y: number, color: string, isPerfect: boolean) => {
      ripplesRef.current.push({
        x,
        y,
        radius: 14,
        maxRadius: isPerfect ? 78 : 56,
        color,
        alpha: isPerfect ? 0.9 : 0.65,
        lineWidth: isPerfect ? 3.2 : 2,
      });

      const count = reducedMotionRef.current ? 4 : isPerfect ? 14 : 8;
      for (let i = 0; i < count; i++) {
        const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
        const speed = (isPerfect ? 130 : 85) + Math.random() * 140;
        particlesRef.current.push({
          x,
          y,
          vx: Math.cos(ang) * speed,
          vy: Math.sin(ang) * speed,
          size: isPerfect ? 3.5 + Math.random() * 2.5 : 2.5 + Math.random() * 2,
          color: i % 3 === 0 ? '#FFFFFF' : color,
          alpha: 1,
          life: 0,
          maxLife: 0.34 + Math.random() * 0.22,
          shape: i % 2 === 0 ? 'shard' : 'circle',
        });
      }
    },
    []
  );

  const spawnShatter = useCallback((fx: number, fy: number, ix: number, iy: number, world: WorldDefinition) => {
    const bursts: Array<[number, number, string]> = [
      [fx, fy, world.theme.fireCore],
      [fx, fy, world.theme.fireGlow],
      [ix, iy, world.theme.iceCore],
      [ix, iy, world.theme.iceGlow],
    ];
    for (const [bx, by, col] of bursts) {
      ripplesRef.current.push({
        x: bx,
        y: by,
        radius: 12,
        maxRadius: 110,
        color: col,
        alpha: 0.9,
        lineWidth: 3.5,
      });
      for (let i = 0; i < 12; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 90 + Math.random() * 260;
        particlesRef.current.push({
          x: bx,
          y: by,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          size: 3.5 + Math.random() * 4,
          color: i % 4 === 0 ? '#FFFFFF' : col,
          alpha: 1,
          life: 0,
          maxLife: 0.65 + Math.random() * 0.45,
          shape: 'shard',
        });
      }
    }
    if (!reducedMotionRef.current) {
      shakePowerRef.current = 14;
    }
  }, []);

  const pushFloating = useCallback(
    (x: number, y: number, text: string, color: string, subtext?: string, duration = 680) => {
      floatingRef.current.push({
        x,
        y,
        text,
        subtext,
        color,
        createdAt: performance.now(),
        duration,
      });
      if (floatingRef.current.length > 10) {
        floatingRef.current.shift();
      }
    },
    []
  );

  // Compute planet coordinates at a given songTime
  const getOrbitalPositions = useCallback(
    (tiles: ComputedTile[], pivotIndex: number, songTime: number) => {
      const pivotTile = tiles[Math.min(pivotIndex, tiles.length - 1)];
      const beatDur = 60 / pivotTile.bpm;
      const dir = pivotTile.direction;

      let orbitAngle: number;
      if (pivotIndex === 0) {
        const firstHitTime = tiles[1]?.hitTime ?? 0;
        orbitAngle = pivotTile.toAngle + (songTime - firstHitTime) * (Math.PI / beatDur) * dir;
      } else {
        orbitAngle = pivotTile.fromAngle + (songTime - pivotTile.hitTime) * (Math.PI / beatDur) * dir;
      }

      const pivotX = pivotTile.x;
      const pivotY = pivotTile.y;
      const orbitX = pivotX + Math.cos(orbitAngle) * TILE_SPACING;
      const orbitY = pivotY + Math.sin(orbitAngle) * TILE_SPACING;
      return { pivotX, pivotY, orbitX, orbitY, orbitAngle };
    },
    []
  );

  const finishRun = useCallback(
    (cleared: boolean, failReason?: 'too_early' | 'too_late', failTileIndex?: number) => {
      const world = worldRef.current;
      const audio = audioRef.current!;
      const tiles = tilesRef.current;
      const totalPlayable = Math.max(1, tiles.length - 1);
      const tilesHit = cleared ? totalPlayable : Math.max(0, pivotIndexRef.current);
      const progress = cleared ? 100 : Math.min(99.9, (tilesHit / totalPlayable) * 100);
      const accuracy = calcAccuracy(countsRef.current);
      const avgOffsetMs =
        offsetCountRef.current > 0 ? Math.round(offsetSumRef.current / offsetCountRef.current) : 0;

      const isCountedRun = !settingsRef.current.noFail && !startedFromCheckpointRef.current;
      const rank = computeRank(accuracy, cleared);

      audio.stop();
      if (cleared) {
        audio.playVictorySound();
        const endTile = tiles[tiles.length - 1];
        spawnHitBurst(endTile.x, endTile.y, '#FDE047', true);
        spawnHitBurst(endTile.x, endTile.y, world.theme.iceGlow, true);
      } else {
        failStateRef.current = true;
        audio.playFailSound();
        const pos = getOrbitalPositions(tiles, pivotIndexRef.current, audio.getSongTime());
        const fx = pivotIsFireRef.current ? pos.pivotX : pos.orbitX;
        const fy = pivotIsFireRef.current ? pos.pivotY : pos.orbitY;
        const ix = pivotIsFireRef.current ? pos.orbitX : pos.pivotX;
        const iy = pivotIsFireRef.current ? pos.orbitY : pos.pivotY;
        spawnShatter(fx, fy, ix, iy, world);
      }

      const runSummary: RunSummary = {
        worldId: world.id,
        cleared,
        progress,
        accuracy,
        rank,
        combo: comboRef.current,
        maxCombo: maxComboRef.current,
        counts: { ...countsRef.current },
        avgOffsetMs,
        failReason,
        failTileIndex,
        totalTiles: totalPlayable,
        tilesHit,
        speedScale: settingsRef.current.speedScale,
        noFail: settingsRef.current.noFail,
      };

      setRecords((prev) => {
        const next = {
          ...prev,
          [world.id]: mergeBestRecord(
            prev[world.id],
            accuracy,
            progress,
            maxComboRef.current,
            cleared,
            isCountedRun
          ),
        };
        saveRecords(next);
        return next;
      });

      setHudProgress(progress);
      setHudAccuracy(accuracy);
      setSummary(runSummary);
      setHasCheckpoint(lastCheckpointRef.current > 0);
      resultLockUntilRef.current = performance.now() + 380;
      const nextScreen: GameScreen = cleared ? 'VICTORY' : 'FAILED';
      screenRef.current = nextScreen;
      setScreen(nextScreen);
    },
    [getOrbitalPositions, spawnHitBurst, spawnShatter]
  );

  const startWorld = useCallback((world: WorldDefinition, fromCheckpoint = false) => {
    const startIdx = fromCheckpoint ? lastCheckpointRef.current : 0;
    const isCheckpointStart = fromCheckpoint && startIdx > 0;
    startedFromCheckpointRef.current = isCheckpointStart;

    if (!isCheckpointStart) {
      lastCheckpointRef.current = 0;
      setHasCheckpoint(false);
    }

    const freshTiles = cloneTiles(world.tiles);
    for (let i = 0; i <= startIdx; i++) {
      freshTiles[i].hitState = 'hit';
    }
    tilesRef.current = freshTiles;
    pivotIndexRef.current = startIdx;
    pivotIsFireRef.current = startIdx % 2 === 0;
    countsRef.current = emptyCounts();
    comboRef.current = 0;
    maxComboRef.current = 0;
    offsetSumRef.current = 0;
    offsetCountRef.current = 0;
    failStateRef.current = false;
    beatPulseRef.current = 0;
    lastWholeBeatRef.current = -999;
    shakePowerRef.current = 0;
    particlesRef.current = [];
    ripplesRef.current = [];
    floatingRef.current = [];
    fireTrailRef.current = [];
    iceTrailRef.current = [];

    const anchor = freshTiles[startIdx];
    cameraXRef.current = anchor.x + 60;
    cameraYRef.current = anchor.y;

    setSummary(null);
    setTimingTicks([]);
    setHudProgress((startIdx / Math.max(1, freshTiles.length - 1)) * 100);
    setHudAccuracy(100);
    setHudCombo(0);
    setHudBpm(Math.round(anchor.bpm * settingsRef.current.speedScale));
    setHudHintsVisible(true);

    audioRef.current?.start(world, settingsRef.current.speedScale, startIdx);
    screenRef.current = 'COUNTDOWN';
    setScreen('COUNTDOWN');
  }, []);

  const pauseGame = useCallback(() => {
    if (screenRef.current !== 'PLAYING' && screenRef.current !== 'COUNTDOWN') return;
    audioRef.current?.stop();
    screenRef.current = 'PAUSED';
    setScreen('PAUSED');
  }, []);

  const resumeGame = useCallback(() => {
    if (screenRef.current !== 'PAUSED') return;
    const world = worldRef.current;
    const resumeIdx = pivotIndexRef.current;
    audioRef.current?.start(world, settingsRef.current.speedScale, resumeIdx);
    screenRef.current = 'COUNTDOWN';
    setScreen('COUNTDOWN');
  }, []);

  const handleBackToMenu = useCallback(() => {
    audioRef.current?.stop();
    failStateRef.current = false;
    setSummary(null);
    screenRef.current = 'TITLE';
    setScreen('TITLE');
    tilesRef.current = cloneTiles(worldRef.current.tiles);
    pivotIndexRef.current = 0;
    fireTrailRef.current = [];
    iceTrailRef.current = [];
  }, []);

  // Core player input handler (fires synchronously on keydown / pointerdown!)
  const handleBeatTap = useCallback(() => {
    const curScreen = screenRef.current;
    if (curScreen !== 'COUNTDOWN' && curScreen !== 'PLAYING') return;

    const audio = audioRef.current!;
    const world = worldRef.current;
    const tiles = tilesRef.current;
    const curSettings = settingsRef.current;
    const windows = JUDGMENT_PRESETS[curSettings.difficulty];

    const targetIndex = pivotIndexRef.current + 1;
    if (targetIndex >= tiles.length) return;
    const targetTile = tiles[targetIndex];

    const errMs = audio.getTimingErrorMs(targetTile.hitTime, curSettings.audioOffsetMs);
    const absErr = Math.abs(errMs);

    // Ignore ultra-early taps far before the beat (prevents stray accidental taps during early countdown)
    if (errMs < -windows.earlyReject) {
      if (curScreen === 'PLAYING' && targetTile.beatSpan >= 0.45) {
        // Gentle visual ripple so input feels noticed
        pushFloating(
          targetTile.x,
          targetTile.y,
          'Too Early',
          '#FCA5A5',
          `${Math.round(errMs)}ms`,
          420
        );
      }
      return;
    }

    // Record timing tick for the offset bar
    const pushTick = (kind: JudgmentKind) => {
      const tick: TimingTick = {
        offsetMs: Math.max(-140, Math.min(140, errMs)),
        judgment: kind,
        createdAt: performance.now(),
      };
      setTimingTicks((prev) => [...prev.slice(-13), tick]);
    };

    // Determine judgment quality
    let judgment: JudgmentKind;
    let label: string;
    let color: string;
    let isFail = false;

    if (absErr <= windows.perfect) {
      judgment = 'perfect';
      label = 'Perfect';
      color = '#FDE047';
      countsRef.current.perfect++;
    } else if (absErr <= windows.good) {
      judgment = errMs < 0 ? 'early_perfect' : 'late_perfect';
      label = errMs < 0 ? 'Early' : 'Late';
      color = errMs < 0 ? '#7DD3FC' : '#FDBA74';
      if (errMs < 0) countsRef.current.earlyPerfect++;
      else countsRef.current.latePerfect++;
    } else if (absErr <= windows.miss) {
      judgment = errMs < 0 ? 'too_early' : 'too_late';
      label = errMs < 0 ? 'Too Early' : 'Too Late';
      color = '#FB7185';
      if (errMs < 0) countsRef.current.tooEarly++;
      else countsRef.current.tooLate++;
    } else {
      judgment = 'too_early';
      label = 'Too Early';
      color = '#F87171';
      countsRef.current.tooEarly++;
      isFail = true;
    }

    offsetSumRef.current += errMs;
    offsetCountRef.current += 1;
    pushTick(judgment);

    if (isFail && !curSettings.noFail) {
      pushFloating(targetTile.x, targetTile.y, label, color, `${Math.round(errMs)}ms`);
      finishRun(false, 'too_early', targetIndex);
      return;
    }

    // Successful step! Advance pivot onto target tile
    targetTile.hitState = isFail ? 'missed' : 'hit';
    targetTile.hitJudgment = judgment;

    if (isFail) {
      comboRef.current = 0;
    } else {
      comboRef.current++;
      if (comboRef.current > maxComboRef.current) {
        maxComboRef.current = comboRef.current;
      }
    }

    if (targetTile.checkpoint) {
      lastCheckpointRef.current = targetIndex;
      setHasCheckpoint(true);
    }

    pivotIndexRef.current = targetIndex;
    pivotIsFireRef.current = !pivotIsFireRef.current;

    if (curSettings.hitSound) {
      audio.playHitSound(
        judgment === 'perfect' ? 'perfect' : absErr <= windows.good ? 'good' : 'edge',
        pivotIsFireRef.current
      );
    }

    // Juice & visual feedback
    const planetColor = pivotIsFireRef.current ? world.theme.fireGlow : world.theme.iceGlow;
    spawnHitBurst(targetTile.x, targetTile.y, judgment === 'perfect' ? color : planetColor, judgment === 'perfect');
    pushFloating(
      targetTile.x,
      targetTile.y,
      label,
      color,
      `${errMs > 0 ? '+' : ''}${Math.round(errMs)}ms`
    );

    if (!reducedMotionRef.current) {
      shakePowerRef.current = judgment === 'perfect' ? 2.4 : 1.4;
      beatPulseRef.current = Math.max(beatPulseRef.current, judgment === 'perfect' ? 0.78 : 0.5);
    }

    if (targetIndex >= 4) {
      setHudHintsVisible(false);
    }

    // Sync compact HUD metrics
    const totalPlayable = Math.max(1, tiles.length - 1);
    setHudProgress((targetIndex / totalPlayable) * 100);
    setHudAccuracy(calcAccuracy(countsRef.current));
    setHudCombo(comboRef.current);
    setHudBpm(Math.round(targetTile.bpm * curSettings.speedScale));

    if (curScreen === 'COUNTDOWN') {
      screenRef.current = 'PLAYING';
      setScreen('PLAYING');
    }

    // Check world completion!
    if (targetIndex >= tiles.length - 1) {
      finishRun(true);
    }
  }, [finishRun, pushFloating, spawnHitBurst]);

  // Global keyboard shortcuts & multi-key rolling input
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (calibrationOpen) return;
      if (e.repeat) return;

      if (e.code === 'KeyM') {
        setSettings((prev) => ({ ...prev, muted: !prev.muted }));
        return;
      }

      if (e.code === 'Escape') {
        if (screenRef.current === 'PLAYING' || screenRef.current === 'COUNTDOWN') {
          e.preventDefault();
          pauseGame();
        } else if (screenRef.current === 'PAUSED') {
          e.preventDefault();
          resumeGame();
        }
        return;
      }

      if (e.code === 'KeyR') {
        if (
          screenRef.current === 'PLAYING' ||
          screenRef.current === 'COUNTDOWN' ||
          screenRef.current === 'PAUSED' ||
          screenRef.current === 'FAILED' ||
          screenRef.current === 'VICTORY'
        ) {
          e.preventDefault();
          startWorld(worldRef.current, false);
        }
        return;
      }

      if (screenRef.current === 'VICTORY' || screenRef.current === 'FAILED') {
        if (
          (e.code === 'Space' || e.code === 'Enter') &&
          performance.now() >= resultLockUntilRef.current
        ) {
          e.preventDefault();
          startWorld(worldRef.current, false);
        }
        return;
      }

      if (screenRef.current === 'COUNTDOWN' || screenRef.current === 'PLAYING') {
        if (IGNORED_GAME_KEYS.has(e.code)) return;
        e.preventDefault();
        handleBeatTap();
      }
    };

    window.addEventListener('keydown', onKeyDown, { passive: false });
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [calibrationOpen, handleBeatTap, pauseGame, resumeGame, startWorld]);

  // Responsive HiDPI canvas sizing
  useEffect(() => {
    const updateSize = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = window.innerWidth;
      const height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      canvasSizeRef.current = { width, height, dpr };
    };
    updateSize();
    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, []);

  // Main 60fps animation & rhythm-pump loop
  useEffect(() => {
    let rafId = 0;

    const frame = (nowMs: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastFrameMsRef.current) / 1000));
      lastFrameMsRef.current = nowMs;

      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      const renderer = rendererRef.current;
      const audio = audioRef.current;

      if (canvas && ctx && renderer && audio) {
        const { width, height, dpr } = canvasSizeRef.current;
        const curScreen = screenRef.current;
        const world = worldRef.current;
        const tiles = tilesRef.current;
        const curSettings = settingsRef.current;

        // Keep Web Audio lookahead queue fed on every frame
        if (curScreen === 'COUNTDOWN' || curScreen === 'PLAYING') {
          audio.pump();
        }

        let pivotIndex = pivotIndexRef.current;
        let pivotX = 0;
        let pivotY = 0;
        let orbitX = TILE_SPACING;
        let orbitY = 0;
        let orbitAngle = 0;
        let songTime = 0;
        let countdownLabel: string | null = null;
        let countdownProgress = 0;
        let pivotIsFire = pivotIsFireRef.current;

        if (curScreen === 'TITLE') {
          // Autonomous smooth preview choreography orbiting along the active world track
          previewTimeRef.current += dt * 0.85;
          const totalPreview = Math.max(4, world.totalDuration * 0.72);
          const loopT = (previewTimeRef.current % totalPreview) + 0.5;
          songTime = loopT;

          let idx = 1;
          while (idx < tiles.length - 2 && tiles[idx + 1].hitTime <= loopT) {
            idx++;
          }
          pivotIndex = idx;
          pivotIsFire = idx % 2 === 0;
          const pos = getOrbitalPositions(tiles, idx, loopT);
          pivotX = pos.pivotX;
          pivotY = pos.pivotY;
          orbitX = pos.orbitX;
          orbitY = pos.orbitY;
          orbitAngle = pos.orbitAngle;

          // Subtle beat pulse in background preview
          const beatDur = 60 / tiles[idx].bpm;
          const beatFrac = ((loopT % beatDur) + beatDur) % beatDur;
          if (beatFrac < dt * 1.4) {
            beatPulseRef.current = Math.max(beatPulseRef.current, 0.35);
          }
        } else if (curScreen === 'COUNTDOWN' || curScreen === 'PLAYING') {
          songTime = audio.getSongTime();
          const targetIdx = pivotIndex + 1;

          // Check auto-miss (player waited too long past target tile)
          if (targetIdx < tiles.length) {
            const targetTile = tiles[targetIdx];
            const errMs = audio.getTimingErrorMs(targetTile.hitTime, curSettings.audioOffsetMs);
            const windows = JUDGMENT_PRESETS[curSettings.difficulty];

            if (errMs > windows.miss) {
              if (curSettings.noFail) {
                targetTile.hitState = 'missed';
                targetTile.hitJudgment = 'miss';
                countsRef.current.miss++;
                comboRef.current = 0;
                pivotIndexRef.current = targetIdx;
                pivotIsFireRef.current = !pivotIsFireRef.current;
                pivotIndex = targetIdx;
                pivotIsFire = pivotIsFireRef.current;
                pushFloating(targetTile.x, targetTile.y, 'Miss', '#FCA5A5', 'Missed beat');
                setHudCombo(0);
                setHudAccuracy(calcAccuracy(countsRef.current));
                setHudProgress((targetIdx / Math.max(1, tiles.length - 1)) * 100);
                if (curScreen === 'COUNTDOWN') {
                  screenRef.current = 'PLAYING';
                  setScreen('PLAYING');
                }
                if (targetIdx >= tiles.length - 1) {
                  finishRun(true);
                }
              } else {
                pushFloating(targetTile.x, targetTile.y, 'Too Late', '#F87171', `${Math.round(errMs)}ms`);
                finishRun(false, 'too_late', targetIdx);
              }
            }
          }

          // Countdown text above starting ring
          const baseTile = tiles[pivotIndex];
          const firstTargetTime =
            pivotIndex === 0 ? (tiles[1]?.hitTime ?? 0) : baseTile.hitTime;
          const beatDur = 60 / baseTile.bpm;
          if (songTime < firstTargetTime && (pivotIndex === 0 || curScreen === 'COUNTDOWN')) {
            const beatsRemaining = (firstTargetTime - songTime) / beatDur;
            if (beatsRemaining <= world.countdownBeats && beatsRemaining > 0) {
              const num = Math.ceil(beatsRemaining);
              countdownLabel = String(num);
              countdownProgress = num - beatsRemaining;
            }
          } else if (
            pivotIndex === 0 &&
            songTime >= firstTargetTime &&
            songTime < firstTargetTime + beatDur * 0.6
          ) {
            countdownLabel = 'Go';
            countdownProgress = (songTime - firstTargetTime) / (beatDur * 0.6);
          }

          const pos = getOrbitalPositions(tiles, pivotIndex, songTime);
          pivotX = pos.pivotX;
          pivotY = pos.pivotY;
          orbitX = pos.orbitX;
          orbitY = pos.orbitY;
          orbitAngle = pos.orbitAngle;

          // Whole-beat subtle visual kick
          const wholeBeat = Math.floor(songTime / beatDur);
          if (wholeBeat !== lastWholeBeatRef.current && wholeBeat >= -world.countdownBeats) {
            lastWholeBeatRef.current = wholeBeat;
            if (!reducedMotionRef.current) {
              beatPulseRef.current = Math.max(beatPulseRef.current, 0.45);
            }
          }
        } else {
          // PAUSED / FAILED / VICTORY: freeze cleanly around current tile
          const anchor = tiles[Math.min(pivotIndex, tiles.length - 1)];
          pivotX = anchor.x;
          pivotY = anchor.y;
          orbitAngle = anchor.fromAngle;
          orbitX = pivotX + Math.cos(orbitAngle) * TILE_SPACING;
          orbitY = pivotY + Math.sin(orbitAngle) * TILE_SPACING;
        }

        // Smooth camera tracking with upcoming lookahead
        const lookTile = tiles[Math.min(pivotIndex + 2, tiles.length - 1)];
        const desiredCamX =
          curScreen === 'TITLE'
            ? pivotX * 0.7 + lookTile.x * 0.3
            : pivotX * 0.64 + lookTile.x * 0.36;
        const desiredCamY =
          curScreen === 'TITLE'
            ? pivotY * 0.7 + lookTile.y * 0.3 + 18
            : pivotY * 0.68 + lookTile.y * 0.32;
        const camSmooth = 1 - Math.exp(-7.5 * dt);
        cameraXRef.current += (desiredCamX - cameraXRef.current) * camSmooth;
        cameraYRef.current += (desiredCamY - cameraYRef.current) * camSmooth;

        // Update comet trails (ignore huge jumps on reset/loop)
        const firePos = pivotIsFire ? { x: pivotX, y: pivotY } : { x: orbitX, y: orbitY };
        const icePos = pivotIsFire ? { x: orbitX, y: orbitY } : { x: pivotX, y: pivotY };
        const appendTrail = (arr: TrailPoint[], x: number, y: number) => {
          const prev = arr[arr.length - 1];
          if (prev && Math.hypot(x - prev.x, y - prev.y) > 220) {
            arr.length = 0;
          }
          arr.push({ x, y, age: 0 });
          if (arr.length > 18) arr.shift();
        };
        if (curScreen !== 'FAILED' && curScreen !== 'PAUSED') {
          appendTrail(fireTrailRef.current, firePos.x, firePos.y);
          appendTrail(iceTrailRef.current, icePos.x, icePos.y);
        }

        // Decay beat pulse & screen shake
        beatPulseRef.current = Math.max(0, beatPulseRef.current - dt * 3.8);
        shakePowerRef.current = Math.max(0, shakePowerRef.current - dt * 36);
        const shakeX =
          shakePowerRef.current > 0.2 ? (Math.random() - 0.5) * shakePowerRef.current : 0;
        const shakeY =
          shakePowerRef.current > 0.2 ? (Math.random() - 0.5) * shakePowerRef.current : 0;

        // Update ripples
        for (let i = ripplesRef.current.length - 1; i >= 0; i--) {
          const r = ripplesRef.current[i];
          r.radius += (r.maxRadius - r.radius) * Math.min(1, dt * 11);
          r.alpha -= dt * 2.4;
          if (r.alpha <= 0.01) {
            ripplesRef.current.splice(i, 1);
          }
        }

        // Update particles
        for (let i = particlesRef.current.length - 1; i >= 0; i--) {
          const p = particlesRef.current[i];
          p.life += dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.vx *= 0.94;
          p.vy *= 0.94;
          p.vy += 80 * dt;
          p.alpha = Math.max(0, 1 - p.life / p.maxLife);
          if (p.life >= p.maxLife) {
            particlesRef.current.splice(i, 1);
          }
        }

        // Prune finished floating texts
        floatingRef.current = floatingRef.current.filter((f) => nowMs - f.createdAt < f.duration);

        renderer.render(ctx, width, height, dpr, {
          world,
          tiles,
          pivotIndex,
          pivotX,
          pivotY,
          orbitX,
          orbitY,
          orbitAngle,
          pivotIsFire,
          cameraX: cameraXRef.current,
          cameraY: cameraYRef.current,
          beatPulse: beatPulseRef.current,
          shakeX,
          shakeY,
          songTime,
          countdownLabel,
          countdownProgress,
          isTitlePreview: curScreen === 'TITLE',
          failed: failStateRef.current,
          particles: particlesRef.current,
          ripples: ripplesRef.current,
          floatingTexts: floatingRef.current,
          fireTrail: fireTrailRef.current,
          iceTrail: iceTrailRef.current,
          showDirectionHint: hudHintsVisible,
          nowMs,
          reducedMotion: reducedMotionRef.current,
        });
      }

      rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);
    return () => window.cancelAnimationFrame(rafId);
  }, [finishRun, getOrbitalPositions, hudHintsVisible, pushFloating]);

  const currentWorldIndex = WORLDS.findIndex((w) => w.id === selectedWorld.id);
  const hasNextWorld = currentWorldIndex >= 0 && currentWorldIndex < WORLDS.length - 1;
  const activeRun = screen === 'PLAYING' || screen === 'COUNTDOWN';
  const offsetDisplay =
    settings.audioOffsetMs > 0 ? `+${settings.audioOffsetMs}ms` : `${settings.audioOffsetMs}ms`;

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#0E1118] text-slate-100 select-none">
      {/* Live full-viewport rhythm canvas */}
      <canvas
        ref={canvasRef}
        className="absolute inset-0 w-full h-full touch-none block"
        onPointerDown={(e) => {
          if (screenRef.current === 'PLAYING' || screenRef.current === 'COUNTDOWN') {
            e.preventDefault();
            handleBeatTap();
          }
        }}
        aria-label="Solstice Orbit game arena"
      />

      {/* Active Play Minimal Edge HUD */}
      {activeRun && (
        <>
          <header className="pointer-events-none fixed top-0 left-0 right-0 z-20 flex items-center justify-between gap-4 px-5 py-4">
            <div className="pointer-events-auto flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={pauseGame}
                className="p-2 rounded-lg bg-[#0E121B]/70 hover:bg-[#192030]/90 border border-white/10 text-slate-200 transition-colors shrink-0"
                aria-label="Pause game"
              >
                <Pause className="w-4 h-4" />
              </button>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-white truncate">
                  {selectedWorld.number}. {selectedWorld.title}
                </div>
                <div className="text-xs text-slate-400 font-mono tabular-nums">
                  {hudBpm} BPM
                  {settings.noFail && (
                    <>
                      <span className="mx-1.5 text-slate-600">·</span>
                      <span>Practice</span>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Thin progress bar in center */}
            <div className="hidden sm:flex flex-col items-center gap-1 flex-1 max-w-xs px-4">
              <div className="w-full h-1.5 rounded-full bg-white/12 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-[#FF5A2B] via-[#FFB347] to-[#2BB0FF] transition-transform duration-100 origin-left"
                  style={{ transform: `scaleX(${Math.max(0.01, hudProgress / 100)})` }}
                />
              </div>
              <div className="text-[11px] font-mono tabular-nums text-slate-400">
                {hudProgress.toFixed(0)}%
              </div>
            </div>

            <div className="pointer-events-auto flex items-center gap-4 shrink-0">
              <div className="text-right">
                <div className="text-sm font-semibold font-mono tabular-nums text-white">
                  {hudAccuracy.toFixed(1)}%
                </div>
                <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                  {hudCombo} combo
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setSettings((s) => ({ ...s, muted: !s.muted }))}
                  className="p-2 rounded-lg bg-[#0E121B]/70 hover:bg-[#192030]/90 border border-white/10 text-slate-200 transition-colors"
                  aria-label={settings.muted ? 'Unmute audio' : 'Mute audio'}
                >
                  {settings.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => startWorld(selectedWorld, false)}
                  className="p-2 rounded-lg bg-[#0E121B]/70 hover:bg-[#192030]/90 border border-white/10 text-slate-200 transition-colors"
                  aria-label="Restart level"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              </div>
            </div>
          </header>

          {/* Bottom live offset timing meter */}
          <div className="pointer-events-none fixed bottom-5 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center gap-2">
            {hudHintsVisible && (
              <p className="text-xs text-slate-300/85 tracking-wide bg-[#0B0F18]/55 px-3 py-1 rounded-md">
                Press any key or tap when the orbiting planet reaches the glowing ring
              </p>
            )}

            {settings.showTimingBar && (
              <div className="relative w-56 sm:w-64 h-4 flex items-center" aria-hidden="true">
                <div className="w-full h-[2px] bg-white/18 rounded-full" />
                {/* Center 0ms target line */}
                <div className="absolute left-1/2 -translate-x-1/2 w-[2px] h-3.5 bg-[#FDE047]/90 rounded-full" />
                {/* Subtle good-window markers */}
                <div className="absolute left-[26%] w-[1px] h-2 bg-white/25" />
                <div className="absolute left-[74%] w-[1px] h-2 bg-white/25" />

                {timingTicks.map((t, idx) => {
                  const pct = 50 + (t.offsetMs / 130) * 48;
                  const fade = 0.25 + (idx / Math.max(1, timingTicks.length - 1)) * 0.75;
                  const color =
                    t.judgment === 'perfect'
                      ? '#FDE047'
                      : t.judgment === 'early_perfect'
                        ? '#7DD3FC'
                        : t.judgment === 'late_perfect'
                          ? '#FDBA74'
                          : '#FB7185';
                  return (
                    <div
                      key={`${t.createdAt}-${idx}`}
                      className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-[3px] h-2.5 rounded-full"
                      style={{
                        left: `${Math.max(2, Math.min(98, pct))}%`,
                        backgroundColor: color,
                        opacity: fade,
                      }}
                    />
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}

      {/* Title Screen & World Selector floating gracefully over the live orbiting canvas */}
      {screen === 'TITLE' && (
        <div className="relative z-20 flex flex-col justify-between h-full w-full pointer-events-none">
          {/* Minimal 3-zone top bar */}
          <header className="pointer-events-auto flex items-center justify-between gap-6 px-6 sm:px-10 py-5">
            <span
              className="text-lg font-semibold tracking-tight text-white whitespace-nowrap shrink-0"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Solstice Orbit
            </span>

            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setCalibrationOpen(true)}
                className="inline-flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-white/10 transition-colors whitespace-nowrap shrink-0"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Calibrate</span>
                <span className="font-mono tabular-nums text-slate-400">{offsetDisplay}</span>
              </button>

              <button
                type="button"
                onClick={() => setSettings((s) => ({ ...s, muted: !s.muted }))}
                className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
                aria-label={settings.muted ? 'Unmute audio' : 'Mute audio'}
              >
                {settings.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
            </div>
          </header>

          {/* Bottom-docked clean title + world selector deck (leaves upper 55% pure live orbit!) */}
          <main className="pointer-events-auto w-full px-6 sm:px-10 pb-8 pt-10 bg-gradient-to-t from-[#0A0D15]/95 via-[#0A0D15]/78 to-transparent">
            <div className="max-w-6xl mx-auto">
              {/* Hero lockup + Primary Play CTA */}
              <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-7">
                <div className="max-w-xl">
                  <p className="text-xs text-slate-400 tracking-wide mb-2">
                    {selectedWorld.number}. {selectedWorld.title}
                    <span className="mx-2 text-slate-600">·</span>
                    <span className="font-mono tabular-nums">{Math.round(selectedWorld.bpm * settings.speedScale)} BPM</span>
                    <span className="mx-2 text-slate-600">·</span>
                    <span>{selectedWorld.difficultyLabel}</span>
                  </p>
                  <h1
                    className="text-4xl sm:text-5xl font-bold tracking-tight text-white leading-[1.06]"
                    style={{ fontFamily: 'var(--font-display)', textWrap: 'balance' }}
                  >
                    Two planets, one exact beat.
                  </h1>
                  <p className="text-sm sm:text-base text-slate-300/90 mt-2.5 max-w-lg">
                    {selectedWorld.subtitle}. Tap any key or screen right as the orbiting sphere lands on the lit tile.
                  </p>
                </div>

                <div className="flex items-center gap-4 shrink-0">
                  <button
                    type="button"
                    onClick={() => startWorld(selectedWorld, false)}
                    className="inline-flex items-center justify-center gap-2.5 px-8 py-3.5 rounded-xl text-base font-semibold bg-[#FF5A2B] hover:bg-[#FF6E45] text-white shadow-lg shadow-[#FF5A2B]/25 transition-all duration-150 active:scale-[0.98] whitespace-nowrap shrink-0"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    Play
                  </button>
                </div>
              </div>

              {/* World selector strip (5 crisp selectable cards) */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 mb-5">
                {WORLDS.map((w) => {
                  const isSelected = w.id === selectedWorld.id;
                  const rec = records[w.id];
                  return (
                    <button
                      key={w.id}
                      type="button"
                      onClick={() => setSelectedWorldId(w.id)}
                      className={`text-left rounded-xl px-4 py-3.5 border transition-all duration-150 ${
                        isSelected
                          ? 'bg-white/12 border-[#FFB347]/70 text-white'
                          : 'bg-[#121723]/65 border-white/10 text-slate-300 hover:bg-white/8 hover:border-white/20'
                      }`}
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-xs font-mono tabular-nums text-slate-400">
                          {w.number}
                        </span>
                        {rec && rec.cleared ? (
                          <span
                            className="text-xs font-bold font-mono tabular-nums text-[#FDE047]"
                            title={`Best accuracy ${rec.bestAccuracy.toFixed(1)}%`}
                          >
                            {rec.rank} · {rec.bestAccuracy.toFixed(0)}%
                          </span>
                        ) : rec && rec.bestProgress > 0 ? (
                          <span className="text-[11px] font-mono tabular-nums text-slate-400">
                            {rec.bestProgress.toFixed(0)}%
                          </span>
                        ) : (
                          <span className="text-[11px] font-mono tabular-nums text-slate-500">
                            {w.bpm} BPM
                          </span>
                        )}
                      </div>
                      <div
                        className="text-sm font-semibold mt-1 truncate"
                        style={{ fontFamily: 'var(--font-display)' }}
                      >
                        {w.title}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-1 truncate">
                        {w.difficultyLabel}
                        {w.hasSwirls && ' · Swirls'}
                        {w.hasSpeedChanges && ' · Tempo'}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Clean compact toolbar row for Judgment, Speed, Practice */}
              <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-white/10 text-xs">
                <div className="flex flex-wrap items-center gap-5">
                  {/* Judgment tightness segmented buttons */}
                  <div className="flex items-center gap-2">
                    <span className="text-slate-400">Timing</span>
                    <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-white/6">
                      {DIFFICULTY_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setSettings((s) => ({ ...s, difficulty: opt.id }))}
                          className={`px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap shrink-0 ${
                            settings.difficulty === opt.id
                              ? 'bg-white/16 text-white'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Speed multiplier segmented buttons */}
                  <div className="flex items-center gap-2">
                    <span className="text-slate-400">Speed</span>
                    <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-white/6">
                      {SPEED_OPTIONS.map((spd) => (
                        <button
                          key={spd}
                          type="button"
                          onClick={() => setSettings((s) => ({ ...s, speedScale: spd }))}
                          className={`px-2 py-1 rounded-md font-mono tabular-nums transition-colors whitespace-nowrap shrink-0 ${
                            settings.speedScale === spd
                              ? 'bg-white/16 text-white'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {spd}x
                        </button>
                      ))}
                    </div>
                  </div>

                  <label className="inline-flex items-center gap-2 cursor-pointer text-slate-300 hover:text-white">
                    <input
                      type="checkbox"
                      checked={settings.noFail}
                      onChange={() => setSettings((s) => ({ ...s, noFail: !s.noFail }))}
                      className="w-3.5 h-3.5 accent-[#FF5A2B]"
                    />
                    <span>No-fail practice</span>
                  </label>
                </div>

                <div className="text-slate-400">
                  Any key or click to orbit · R restart · Esc pause
                </div>
              </div>
            </div>
          </main>
        </div>
      )}

      {/* Pause Overlay */}
      {screen === 'PAUSED' && (
        <PauseOverlay
          world={selectedWorld}
          settings={settings}
          onResume={resumeGame}
          onRestart={() => startWorld(selectedWorld, false)}
          onOpenCalibration={() => setCalibrationOpen(true)}
          onToggleSetting={(key) => setSettings((s) => ({ ...s, [key]: !s[key] }))}
          onBackToMenu={handleBackToMenu}
        />
      )}

      {/* Results Overlay */}
      {(screen === 'VICTORY' || screen === 'FAILED') && summary && (
        <ResultsOverlay
          world={selectedWorld}
          summary={summary}
          hasNextWorld={hasNextWorld}
          onRetry={() => startWorld(selectedWorld, false)}
          onRetryCheckpoint={
            hasCheckpoint ? () => startWorld(selectedWorld, true) : undefined
          }
          onNextWorld={() => {
            if (hasNextWorld) {
              const next = WORLDS[currentWorldIndex + 1];
              setSelectedWorldId(next.id);
              startWorld(next, false);
            }
          }}
          onBackToMenu={handleBackToMenu}
        />
      )}

      {/* Audio Calibration Modal */}
      {calibrationOpen && (
        <CalibrationModal
          audio={audioRef.current!}
          currentOffsetMs={settings.audioOffsetMs}
          onSaveOffset={(offsetMs) => setSettings((s) => ({ ...s, audioOffsetMs: offsetMs }))}
          onClose={() => setCalibrationOpen(false)}
        />
      )}
    </div>
  );
}
