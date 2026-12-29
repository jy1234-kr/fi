import { BestRecord, DEFAULT_SETTINGS, GameSettings, RankGrade } from './types';

const SETTINGS_KEY = 'solstice_orbit_settings_v1';
const RECORDS_KEY = 'solstice_orbit_records_v1';

export function loadSettings(): GameSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<GameSettings>;
    return {
      audioOffsetMs:
        typeof parsed.audioOffsetMs === 'number' && Number.isFinite(parsed.audioOffsetMs)
          ? Math.max(-250, Math.min(250, Math.round(parsed.audioOffsetMs)))
          : DEFAULT_SETTINGS.audioOffsetMs,
      difficulty:
        parsed.difficulty === 'lenient' ||
        parsed.difficulty === 'standard' ||
        parsed.difficulty === 'strict'
          ? parsed.difficulty
          : DEFAULT_SETTINGS.difficulty,
      speedScale:
        typeof parsed.speedScale === 'number' &&
        [0.75, 0.9, 1, 1.15].includes(parsed.speedScale)
          ? parsed.speedScale
          : DEFAULT_SETTINGS.speedScale,
      noFail: typeof parsed.noFail === 'boolean' ? parsed.noFail : DEFAULT_SETTINGS.noFail,
      hitSound: typeof parsed.hitSound === 'boolean' ? parsed.hitSound : DEFAULT_SETTINGS.hitSound,
      muted: typeof parsed.muted === 'boolean' ? parsed.muted : DEFAULT_SETTINGS.muted,
      showTimingBar:
        typeof parsed.showTimingBar === 'boolean'
          ? parsed.showTimingBar
          : DEFAULT_SETTINGS.showTimingBar,
      musicVolume:
        typeof parsed.musicVolume === 'number' && Number.isFinite(parsed.musicVolume)
          ? Math.max(0, Math.min(1, parsed.musicVolume))
          : DEFAULT_SETTINGS.musicVolume,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: GameSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors in restricted frames
  }
}

export function loadRecords(): Record<string, BestRecord> {
  try {
    const raw = localStorage.getItem(RECORDS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, BestRecord>;
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed;
  } catch {
    return {};
  }
}

export function saveRecords(records: Record<string, BestRecord>): void {
  try {
    localStorage.setItem(RECORDS_KEY, JSON.stringify(records));
  } catch {
    // Ignore storage quota errors
  }
}

export function computeRank(accuracy: number, cleared: boolean): RankGrade {
  if (!cleared) return 'F';
  if (accuracy >= 98.5) return 'S+';
  if (accuracy >= 94) return 'S';
  if (accuracy >= 86) return 'A';
  if (accuracy >= 75) return 'B';
  return 'C';
}

export function mergeBestRecord(
  existing: BestRecord | undefined,
  accuracy: number,
  progress: number,
  maxCombo: number,
  cleared: boolean,
  isCountedRun: boolean
): BestRecord {
  const rank = computeRank(accuracy, cleared);
  const attempts = (existing?.attempts ?? 0) + 1;
  if (!existing) {
    return {
      bestAccuracy: isCountedRun ? accuracy : 0,
      bestProgress: progress,
      bestCombo: isCountedRun ? maxCombo : 0,
      cleared: isCountedRun && cleared,
      rank: isCountedRun ? rank : 'F',
      attempts,
    };
  }
  if (!isCountedRun) {
    return {
      ...existing,
      bestProgress: Math.max(existing.bestProgress, progress),
      attempts,
    };
  }
  const bestAccuracy = cleared
    ? existing.cleared
      ? Math.max(existing.bestAccuracy, accuracy)
      : accuracy
    : existing.cleared
      ? existing.bestAccuracy
      : Math.max(existing.bestAccuracy, accuracy);
  const nowCleared = existing.cleared || cleared;
  return {
    bestAccuracy,
    bestProgress: Math.max(existing.bestProgress, progress),
    bestCombo: Math.max(existing.bestCombo, maxCombo),
    cleared: nowCleared,
    rank: nowCleared ? computeRank(bestAccuracy, true) : 'F',
    attempts,
  };
}
