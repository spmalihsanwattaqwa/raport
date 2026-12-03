import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { useTheme } from '../context/ThemeContext';

export interface DynamicTabOption<T extends string> {
  id: T;
  label: string;
  icon?: React.ReactNode;
  danger?: boolean;
}

interface DynamicTabsProps<T extends string> {
  tabs: ReadonlyArray<DynamicTabOption<T>>;
  value: T;
  onChange: (value: T) => void;
  layoutId: string;
  size?: 'sm' | 'md';
  variant?: 'default' | 'gold' | 'underline';
  className?: string;
}

interface PillRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface TrailState {
  id: number;
  left: number;
  top: number;
  width: number;
  height: number;
  dir: 'right' | 'left';
  stretch: number;
}

/**
 * Animated tab switcher with shared-layout active indicator pill,
 * plus Holographic Glider & Light Trail elastic neon motion in Emerald Cyber and Midnight Astral themes.
 */
export function DynamicTabs<T extends string>({
  tabs,
  value,
  onChange,
  layoutId,
  size = 'md',
  variant = 'default',
  className = '',
}: DynamicTabsProps<T>) {
  const { theme, motionSpeed } = useTheme();
  const isCyberHud = theme === 'emerald-cyber' || theme === 'midnight-astral';

  const containerRef = useRef<HTMLDivElement | null>(null);
  const tabButtonRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const prevRectRef = useRef<PillRect | null>(null);
  const prevValueRef = useRef<T>(value);
  const trailCounterRef = useRef(0);

  const [pillRect, setPillRect] = useState<PillRect | null>(null);
  const [trail, setTrail] = useState<TrailState | null>(null);

  const paddingClass =
    size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-3.5 py-2 text-xs';

  const measureActiveTab = useCallback(() => {
    const btn = tabButtonRefs.current[value];
    if (!btn) return null;
    return {
      left: btn.offsetLeft,
      top: btn.offsetTop,
      width: btn.offsetWidth,
      height: btn.offsetHeight,
    };
  }, [value]);

  useLayoutEffect(() => {
    if (!isCyberHud) return;
    const next = measureActiveTab();
    if (!next) return;

    const prev = prevRectRef.current;
    if (prev && prevValueRef.current !== value) {
      const distance = Math.abs(next.left - prev.left);
      const spanLeft = Math.min(prev.left, next.left);
      const spanRight = Math.max(prev.left + prev.width, next.left + next.width);
      const spanWidth = Math.max(next.width, spanRight - spanLeft);
      const dir: 'right' | 'left' = next.left >= prev.left ? 'right' : 'left';
      const stretchRatio = Math.min(1.42, 1 + distance / Math.max(110, next.width * 2.1));

      trailCounterRef.current += 1;
      setTrail({
        id: trailCounterRef.current,
        left: spanLeft,
        top: Math.min(prev.top, next.top),
        width: spanWidth,
        height: Math.max(prev.height, next.height),
        dir,
        stretch: stretchRatio,
      });
    }

    prevRectRef.current = next;
    prevValueRef.current = value;
    setPillRect(next);
  }, [isCyberHud, measureActiveTab, value, tabs.length]);

  useEffect(() => {
    if (!isCyberHud) return;
    const onResize = () => {
      const next = measureActiveTab();
      if (next) {
        prevRectRef.current = next;
        setPillRect(next);
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [isCyberHud, measureActiveTab]);

  const activeTabObj = tabs.find((t) => t.id === value);

  const hudGliderStyle = (() => {
    if (activeTabObj?.danger) {
      return {
        background: 'linear-gradient(135deg, #dc2626 0%, #f43f5e 100%)',
        boxShadow: '0 0 18px rgba(244, 63, 94, 0.55), inset 0 1px 1px rgba(255,255,255,0.3)',
      };
    }
    if (theme === 'midnight-astral') {
      return {
        background: 'linear-gradient(135deg, #38bdf8 0%, #6366f1 100%)',
        boxShadow:
          '0 0 22px rgba(56, 189, 248, 0.62), 0 0 8px rgba(129, 140, 248, 0.55), inset 0 1px 1px rgba(255,255,255,0.55)',
      };
    }
    return {
      background: 'linear-gradient(135deg, #10b981 0%, #2dd4bf 100%)',
      boxShadow:
        '0 0 22px rgba(52, 211, 153, 0.58), 0 0 8px rgba(94, 234, 212, 0.50), inset 0 1px 1px rgba(255,255,255,0.5)',
    };
  })();

  const trailGradient = (() => {
    if (activeTabObj?.danger) {
      return 'linear-gradient(90deg, rgba(244,63,94,0.12), rgba(244,63,94,0.72), rgba(244,63,94,0.12))';
    }
    if (theme === 'midnight-astral') {
      return trail?.dir === 'right'
        ? 'linear-gradient(90deg, rgba(99,102,241,0.10) 0%, rgba(56,189,248,0.68) 70%, rgba(125,211,252,0.92) 100%)'
        : 'linear-gradient(270deg, rgba(99,102,241,0.10) 0%, rgba(56,189,248,0.68) 70%, rgba(125,211,252,0.92) 100%)';
    }
    return trail?.dir === 'right'
      ? 'linear-gradient(90deg, rgba(16,185,129,0.10) 0%, rgba(52,211,153,0.68) 70%, rgba(153,246,228,0.92) 100%)'
      : 'linear-gradient(270deg, rgba(16,185,129,0.10) 0%, rgba(52,211,153,0.68) 70%, rgba(153,246,228,0.92) 100%)';
  })();

  return (
    <div
      ref={containerRef}
      role="tablist"
      className={`dynamic-tabs relative inline-flex flex-wrap items-center gap-1 rounded-xl border border-[#e6dcc6] bg-[#fdfaf3] p-1 ${className}`}
    >
      {/* Holographic Light Trail (Motion Blur Streak) for Cyber & Astral themes */}
      {isCyberHud && trail && (
        <motion.span
          key={`trail-${trail.id}`}
          aria-hidden="true"
          initial={{
            opacity: 0.85,
            scaleX: 1,
          }}
          animate={{
            opacity: 0,
            scaleX: 0.72,
          }}
          transition={{
            duration: Math.max(0.14, Number((0.36 / motionSpeed).toFixed(3))),
            ease: [0.16, 1, 0.3, 1],
          }}
          onAnimationComplete={() =>
            setTrail((cur) => (cur && cur.id === trail.id ? null : cur))
          }
          className="pointer-events-none absolute z-0 rounded-full blur-[7px]"
          style={{
            left: trail.left,
            top: trail.top + 3,
            width: trail.width,
            height: Math.max(8, trail.height - 6),
            transformOrigin: trail.dir === 'right' ? 'right center' : 'left center',
            background: trailGradient,
          }}
        />
      )}

      {/* Elastic Holographic Glider Pill for Cyber & Astral themes */}
      {isCyberHud && pillRect && (
        <motion.span
          aria-hidden="true"
          initial={false}
          animate={{
            left: pillRect.left,
            top: pillRect.top,
            width: pillRect.width,
            height: pillRect.height,
            scaleX: trail ? [1, trail.stretch, 0.96, 1] : 1,
            scaleY: trail ? [1, 0.88, 1.03, 1] : 1,
          }}
          transition={{
            left: {
              type: 'spring',
              stiffness: 420 * motionSpeed,
              damping: 28 * Math.sqrt(motionSpeed),
              mass: 0.75,
            },
            top: {
              type: 'spring',
              stiffness: 420 * motionSpeed,
              damping: 28 * Math.sqrt(motionSpeed),
              mass: 0.75,
            },
            width: {
              type: 'spring',
              stiffness: 360 * motionSpeed,
              damping: 25 * Math.sqrt(motionSpeed),
              mass: 0.85,
            },
            height: {
              type: 'spring',
              stiffness: 420 * motionSpeed,
              damping: 28 * Math.sqrt(motionSpeed),
            },
            scaleX: {
              duration: Math.max(0.14, Number((0.34 / motionSpeed).toFixed(3))),
              times: [0, 0.35, 0.72, 1],
              ease: 'easeOut',
            },
            scaleY: {
              duration: Math.max(0.14, Number((0.34 / motionSpeed).toFixed(3))),
              times: [0, 0.35, 0.72, 1],
              ease: 'easeOut',
            },
          }}
          className="pointer-events-none absolute z-0 rounded-lg"
          style={hudGliderStyle}
        />
      )}

      {tabs.map((tab) => {
        const active = value === tab.id;
        const activePillClass = tab.danger
          ? 'bg-red-700 shadow-sm'
          : variant === 'gold'
          ? 'dynamic-tab-pill-gold bg-[#c89b2b] shadow-sm'
          : 'dynamic-tab-pill bg-[#064e3b] shadow-sm';

        const activeTextClass = tab.danger
          ? 'text-white'
          : variant === 'gold'
          ? 'text-[#042f24] font-bold'
          : 'dynamic-tab-active-text text-white';

        const inactiveTextClass = tab.danger
          ? 'text-red-700 hover:bg-red-500/10'
          : 'text-slate-700 hover:text-slate-900 hover:bg-[#f6f2e8]/80';

        return (
          <button
            key={tab.id}
            ref={(el) => {
              tabButtonRefs.current[tab.id] = el;
            }}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(tab.id)}
            className={`no-hud relative inline-flex items-center gap-1.5 rounded-lg font-semibold whitespace-nowrap transition-colors duration-200 ${paddingClass} ${
              active ? activeTextClass : inactiveTextClass
            }`}
          >
            {!isCyberHud && active && (
              <motion.span
                layoutId={layoutId}
                transition={{
                  type: 'spring',
                  stiffness: 460 * motionSpeed,
                  damping: 34 * Math.sqrt(motionSpeed),
                  mass: 0.8,
                }}
                className={`absolute inset-0 rounded-lg ${activePillClass}`}
              />
            )}
            <span className="relative z-10 inline-flex items-center gap-1.5">
              {tab.icon}
              <span>{tab.label}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
