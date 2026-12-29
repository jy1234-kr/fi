import { ChevronRight, RotateCcw, List } from 'lucide-react';
import { RunSummary, WorldDefinition } from '../game/types';

interface ResultsOverlayProps {
  world: WorldDefinition;
  summary: RunSummary;
  hasNextWorld: boolean;
  onRetry: () => void;
  onRetryCheckpoint?: () => void;
  onNextWorld: () => void;
  onBackToMenu: () => void;
}

export function ResultsOverlay({
  world,
  summary,
  hasNextWorld,
  onRetry,
  onRetryCheckpoint,
  onNextWorld,
  onBackToMenu,
}: ResultsOverlayProps) {
  const rankColor =
    summary.rank === 'S+'
      ? 'text-[#FDE047]'
      : summary.rank === 'S'
        ? 'text-[#FDBA74]'
        : summary.rank === 'A'
          ? 'text-[#7DD3FC]'
          : summary.rank === 'B'
            ? 'text-[#86EFAC]'
            : summary.cleared
              ? 'text-slate-200'
              : 'text-[#FCA5A5]';

  const biasHint =
    Math.abs(summary.avgOffsetMs) <= 8
      ? 'Centered timing'
      : summary.avgOffsetMs < 0
        ? `${summary.avgOffsetMs}ms avg · Slightly early`
        : `+${summary.avgOffsetMs}ms avg · Slightly late`;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/58 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label={summary.cleared ? 'World Cleared' : 'Run Ended'}
    >
      <div className="w-full max-w-lg rounded-2xl bg-[#121723]/95 border border-white/12 p-7 shadow-2xl">
        <div className="flex items-start justify-between gap-4 pb-5 border-b border-white/10">
          <div>
            <p className="text-xs text-slate-400 tracking-wide">
              {world.number}. {world.title}
              <span className="mx-2 text-slate-600">·</span>
              {summary.cleared ? 'Cleared' : summary.failReason === 'too_early' ? 'Too early' : 'Too late'}
            </p>
            <h2
              className="text-3xl font-semibold tracking-tight text-white mt-1"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {summary.cleared ? 'Perfect Orbit' : 'Orbit Shattered'}
            </h2>
          </div>

          <div
            className={`text-5xl font-bold leading-none tabular-nums ${rankColor}`}
            style={{ fontFamily: 'var(--font-display)' }}
          >
            {summary.rank}
          </div>
        </div>

        {/* Core metrics row */}
        <div className="grid grid-cols-3 gap-4 py-5 border-b border-white/10">
          <div>
            <div className="text-xs text-slate-400">Progress</div>
            <div className="text-2xl font-semibold font-mono tabular-nums text-white mt-1">
              {summary.progress.toFixed(1)}%
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">Accuracy</div>
            <div className="text-2xl font-semibold font-mono tabular-nums text-white mt-1">
              {summary.accuracy.toFixed(1)}%
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">Max Combo</div>
            <div className="text-2xl font-semibold font-mono tabular-nums text-white mt-1">
              {summary.maxCombo}
            </div>
          </div>
        </div>

        {/* Judgment breakdown */}
        <div className="py-5 space-y-2 text-sm">
          <div className="flex items-center justify-between text-slate-300">
            <span>Perfect</span>
            <span className="font-mono tabular-nums text-[#FDE047]">{summary.counts.perfect}</span>
          </div>
          <div className="flex items-center justify-between text-slate-300">
            <span>Early / Late</span>
            <span className="font-mono tabular-nums text-sky-300">
              {summary.counts.earlyPerfect + summary.counts.latePerfect}
              <span className="text-slate-500 text-xs ml-2">
                ({summary.counts.earlyPerfect} E / {summary.counts.latePerfect} L)
              </span>
            </span>
          </div>
          <div className="flex items-center justify-between text-slate-300">
            <span>Too Early / Late</span>
            <span className="font-mono tabular-nums text-rose-300">
              {summary.counts.tooEarly + summary.counts.tooLate + summary.counts.miss}
            </span>
          </div>
          <div className="pt-2 flex items-center justify-between text-xs text-slate-400 font-mono tabular-nums">
            <span>Timing Bias</span>
            <span>{biasHint}</span>
          </div>
        </div>

        {/* Flags for non-standard run */}
        {(summary.noFail || summary.speedScale !== 1) && (
          <div className="text-xs text-slate-400 pb-4">
            {summary.speedScale !== 1 && <span>{summary.speedScale}x speed</span>}
            {summary.speedScale !== 1 && summary.noFail && <span className="mx-2">·</span>}
            {summary.noFail && <span>No-fail practice run (best rank not overwritten)</span>}
          </div>
        )}

        {/* Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2">
          <button
            type="button"
            onClick={onBackToMenu}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium text-slate-300 hover:text-white hover:bg-white/8 transition-colors whitespace-nowrap shrink-0"
          >
            <List className="w-4 h-4" />
            Worlds
          </button>

          <div className="flex items-center gap-2.5">
            {!summary.cleared && onRetryCheckpoint && (
              <button
                type="button"
                onClick={onRetryCheckpoint}
                className="px-4 py-2.5 rounded-lg text-sm font-medium bg-white/8 hover:bg-white/14 text-slate-100 transition-colors whitespace-nowrap shrink-0"
              >
                Checkpoint
              </button>
            )}

            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium bg-white/10 hover:bg-white/18 text-white transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-4 h-4" />
              Play Again
            </button>

            {summary.cleared && hasNextWorld && (
              <button
                type="button"
                onClick={onNextWorld}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg text-sm font-semibold bg-[#FF5A2B] hover:bg-[#FF6E45] text-white transition-colors whitespace-nowrap shrink-0"
              >
                Next World
                <ChevronRight className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        <p className="text-[11px] text-slate-500 text-center mt-4">
          Press Space or Enter to play again
        </p>
      </div>
    </div>
  );
}
