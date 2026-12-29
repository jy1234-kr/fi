import { Play, RotateCcw, SlidersHorizontal, List } from 'lucide-react';
import { GameSettings, WorldDefinition } from '../game/types';

interface PauseOverlayProps {
  world: WorldDefinition;
  settings: GameSettings;
  onResume: () => void;
  onRestart: () => void;
  onOpenCalibration: () => void;
  onToggleSetting: (key: 'noFail' | 'hitSound' | 'muted' | 'showTimingBar') => void;
  onBackToMenu: () => void;
}

export function PauseOverlay({
  world,
  settings,
  onResume,
  onRestart,
  onOpenCalibration,
  onToggleSetting,
  onBackToMenu,
}: PauseOverlayProps) {
  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/58 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Paused"
    >
      <div className="w-full max-w-sm rounded-2xl bg-[#121723]/95 border border-white/12 p-6 shadow-2xl">
        <div className="mb-5">
          <p className="text-xs text-slate-400">
            {world.number}. {world.title}
          </p>
          <h2
            className="text-2xl font-semibold tracking-tight text-white mt-0.5"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Paused
          </h2>
        </div>

        <div className="space-y-2 mb-5">
          <button
            type="button"
            onClick={onResume}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold bg-[#FF5A2B] hover:bg-[#FF6E45] text-white transition-colors"
          >
            <Play className="w-4 h-4 fill-current" />
            Resume
          </button>

          <button
            type="button"
            onClick={onRestart}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium bg-white/8 hover:bg-white/14 text-slate-100 transition-colors"
          >
            <RotateCcw className="w-4 h-4" />
            Restart
          </button>
        </div>

        <div className="border-t border-white/10 pt-4 pb-3 space-y-2.5 text-sm">
          <label className="flex items-center justify-between cursor-pointer text-slate-300 hover:text-white">
            <span>No-fail practice</span>
            <input
              type="checkbox"
              checked={settings.noFail}
              onChange={() => onToggleSetting('noFail')}
              className="w-4 h-4 accent-[#FF5A2B]"
            />
          </label>
          <label className="flex items-center justify-between cursor-pointer text-slate-300 hover:text-white">
            <span>Hit click sound</span>
            <input
              type="checkbox"
              checked={settings.hitSound}
              onChange={() => onToggleSetting('hitSound')}
              className="w-4 h-4 accent-[#FF5A2B]"
            />
          </label>
          <label className="flex items-center justify-between cursor-pointer text-slate-300 hover:text-white">
            <span>Offset timing bar</span>
            <input
              type="checkbox"
              checked={settings.showTimingBar}
              onChange={() => onToggleSetting('showTimingBar')}
              className="w-4 h-4 accent-[#FF5A2B]"
            />
          </label>
        </div>

        <div className="border-t border-white/10 pt-4 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onOpenCalibration}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-white/8 transition-colors whitespace-nowrap shrink-0"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Calibrate ({settings.audioOffsetMs > 0 ? `+${settings.audioOffsetMs}` : settings.audioOffsetMs}ms)
          </button>

          <button
            type="button"
            onClick={onBackToMenu}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-white/8 transition-colors whitespace-nowrap shrink-0"
          >
            <List className="w-3.5 h-3.5" />
            Worlds
          </button>
        </div>
      </div>
    </div>
  );
}
