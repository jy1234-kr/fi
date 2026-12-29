import { useCallback, useEffect, useRef, useState } from 'react';
import { Volume2, X } from 'lucide-react';
import { RhythmAudioEngine } from '../game/audio';

interface CalibrationModalProps {
  audio: RhythmAudioEngine;
  currentOffsetMs: number;
  onSaveOffset: (offsetMs: number) => void;
  onClose: () => void;
}

const TOTAL_BEATS = 8;
const BEAT_MS = 500; // 120 BPM

export function CalibrationModal({
  audio,
  currentOffsetMs,
  onSaveOffset,
  onClose,
}: CalibrationModalProps) {
  const [phase, setPhase] = useState<'idle' | 'running' | 'done'>('idle');
  const [beatIndex, setBeatIndex] = useState(-1);
  const [draftOffset, setDraftOffset] = useState(currentOffsetMs);
  const [samples, setSamples] = useState<number[]>([]);
  const [pulse, setPulse] = useState(false);

  const beatTimesRef = useRef<number[]>([]);
  const intervalRef = useRef<number | null>(null);
  const measuredRef = useRef<number[]>([]);

  const stopTest = useCallback(() => {
    if (intervalRef.current !== null) {
      window.clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  const startTest = useCallback(() => {
    stopTest();
    audio.ensureContext();
    beatTimesRef.current = [];
    measuredRef.current = [];
    setSamples([]);
    setBeatIndex(0);
    setPhase('running');

    let count = 0;
    const tick = () => {
      const now = performance.now();
      beatTimesRef.current.push(now);
      setBeatIndex(count);
      setPulse(true);
      window.setTimeout(() => setPulse(false), 120);
      audio.playCalibrationTick(count % 4 === 0);
      count++;

      if (count >= TOTAL_BEATS) {
        stopTest();
        window.setTimeout(() => {
          const vals = measuredRef.current;
          if (vals.length >= 3) {
            // Trim outliers by taking median
            const sorted = [...vals].sort((a, b) => a - b);
            const mid = Math.floor(sorted.length / 2);
            const median =
              sorted.length % 2 === 0
                ? Math.round((sorted[mid - 1] + sorted[mid]) / 2)
                : Math.round(sorted[mid]);
            const clamped = Math.max(-250, Math.min(250, median));
            setDraftOffset(clamped);
          }
          setPhase('done');
        }, 420);
      }
    };

    tick();
    intervalRef.current = window.setInterval(tick, BEAT_MS);
  }, [audio, stopTest]);

  const recordTap = useCallback(() => {
    if (phase !== 'running' || beatTimesRef.current.length === 0) return;
    const now = performance.now();
    // Skip first 2 lead-in beats so the user locks into the tempo
    const times = beatTimesRef.current;
    let closest = times[times.length - 1];
    let bestDiff = Math.abs(now - closest);
    for (let i = Math.max(0, times.length - 2); i < times.length; i++) {
      const d = Math.abs(now - times[i]);
      if (d < bestDiff) {
        bestDiff = d;
        closest = times[i];
      }
    }
    const delta = Math.round(now - closest);
    if (times.length >= 2 && Math.abs(delta) <= 240) {
      measuredRef.current.push(delta);
      setSamples([...measuredRef.current]);
    }
  }, [phase]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.code === 'Escape') {
        stopTest();
        onClose();
        return;
      }
      if (phase === 'running') {
        e.preventDefault();
        recordTap();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [phase, recordTap, stopTest, onClose]);

  useEffect(() => {
    return () => stopTest();
  }, [stopTest]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="calibration-title"
    >
      <div className="w-full max-w-md rounded-2xl bg-[#131824] border border-white/12 p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4 mb-5">
          <div>
            <h2
              id="calibration-title"
              className="text-xl font-semibold tracking-tight text-slate-100"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Audio Calibration
            </h2>
            <p className="text-sm text-slate-400 mt-1">
              Sync input judgment to your speaker or Bluetooth latency.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              stopTest();
              onClose();
            }}
            className="p-2 -m-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/8 transition-colors"
            aria-label="Close calibration"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Visual beat pulse arena */}
        <div
          onPointerDown={() => {
            if (phase === 'running') recordTap();
          }}
          className="relative rounded-xl bg-[#0C1019] border border-white/8 p-6 flex flex-col items-center justify-center gap-4 mb-5 cursor-pointer select-none"
        >
          <div className="flex items-center gap-3">
            {Array.from({ length: TOTAL_BEATS }).map((_, i) => {
              const active = phase === 'running' && i === beatIndex;
              const passed = phase === 'running' && i < beatIndex;
              return (
                <div
                  key={i}
                  className={`w-3 h-3 rounded-full transition-transform duration-100 ${
                    active
                      ? 'bg-[#FFB347] scale-125'
                      : passed
                        ? 'bg-sky-400/70'
                        : 'bg-white/15'
                  }`}
                />
              );
            })}
          </div>

          <div
            className={`w-16 h-16 rounded-full border-2 flex items-center justify-center transition-transform duration-100 ${
              pulse
                ? 'scale-110 border-[#FFB347] bg-[#FFB347]/20'
                : 'scale-100 border-white/20 bg-white/5'
            }`}
          >
            <Volume2 className={`w-6 h-6 ${pulse ? 'text-[#FFD199]' : 'text-slate-400'}`} />
          </div>

          <p className="text-xs text-slate-400 text-center">
            {phase === 'idle' && 'Click Start and tap Space or this box on every click.'}
            {phase === 'running' &&
              `Tap along on the beat (${samples.length} sample${samples.length === 1 ? '' : 's'} captured)`}
            {phase === 'done' &&
              (samples.length >= 3
                ? `Measured ${samples.length} taps. Ready to save.`
                : 'Not enough taps recorded. Try again or adjust manually.')}
          </p>
        </div>

        {/* Manual slider */}
        <div className="mb-6">
          <div className="flex items-center justify-between text-sm mb-2">
            <label htmlFor="offset-slider" className="text-slate-300 font-medium">
              Offset
            </label>
            <span className="font-mono tabular-nums text-[#FFD199]">
              {draftOffset > 0 ? `+${draftOffset}` : draftOffset} ms
            </span>
          </div>
          <input
            id="offset-slider"
            type="range"
            min={-250}
            max={250}
            step={2}
            value={draftOffset}
            onChange={(e) => setDraftOffset(Number(e.target.value))}
            className="w-full accent-[#FF7A45] h-1.5 rounded-lg bg-white/12 cursor-pointer"
          />
          <div className="flex justify-between text-[11px] text-slate-500 mt-1.5 font-mono tabular-nums">
            <span>-250ms (earlier)</span>
            <span>0ms</span>
            <span>+250ms (later)</span>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={startTest}
            className="px-4 py-2.5 rounded-lg text-sm font-medium bg-white/8 hover:bg-white/14 text-slate-100 transition-colors whitespace-nowrap shrink-0"
          >
            {phase === 'running' ? 'Restart Test' : 'Start Test'}
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setDraftOffset(0)}
              className="px-3 py-2.5 rounded-lg text-sm font-medium text-slate-400 hover:text-white hover:bg-white/8 transition-colors whitespace-nowrap shrink-0"
            >
              Reset
            </button>
            <button
              type="button"
              onClick={() => {
                stopTest();
                onSaveOffset(draftOffset);
                onClose();
              }}
              className="px-5 py-2.5 rounded-lg text-sm font-semibold bg-[#FF5A2B] hover:bg-[#FF6E45] text-white transition-colors whitespace-nowrap shrink-0"
            >
              Save
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
