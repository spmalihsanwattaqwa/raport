import React from 'react';
import { Gauge } from 'lucide-react';
import { MOTION_SPEED_OPTIONS, useTheme } from '../context/ThemeContext';

interface MotionSpeedButtonProps {
  className?: string;
}

/**
 * Compact header button to cycle transition & reveal speed (0.5x, 1x, 1.5x, 2x).
 */
export const MotionSpeedButton: React.FC<MotionSpeedButtonProps> = ({ className = '' }) => {
  const { motionSpeed, cycleMotionSpeed, theme } = useTheme();
  const currentOption =
    MOTION_SPEED_OPTIONS.find((o) => o.value === motionSpeed) || MOTION_SPEED_OPTIONS[1];

  const iconColorClass =
    theme === 'midnight-astral'
      ? 'text-sky-400'
      : theme === 'emerald-cyber'
      ? 'text-emerald-400'
      : 'text-[#064e3b]';

  return (
    <button
      type="button"
      onClick={cycleMotionSpeed}
      title={`Kecepatan Transisi: ${currentOption.label} — Klik untuk ubah`}
      aria-label={`Kecepatan Transisi ${currentOption.label}. Klik untuk mengubah kecepatan.`}
      className={`theme-trigger inline-flex items-center gap-1.5 rounded-xl border border-[#d9ceb4] bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 shadow-2xs whitespace-nowrap shrink-0 transition-all duration-200 hover:-translate-y-[1px] hover:border-[#064e3b]/50 active:scale-95 ${className}`}
    >
      <Gauge className={`h-3.5 w-3.5 shrink-0 ${iconColorClass}`} />
      <span className="font-mono text-[11px] font-bold tabular-nums">
        {currentOption.shortLabel}
      </span>
    </button>
  );
};
