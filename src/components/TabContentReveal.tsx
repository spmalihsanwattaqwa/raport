import React, { useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { useTheme } from '../context/ThemeContext';

interface TabContentRevealProps {
  activeKey: string;
  children: React.ReactNode;
  className?: string;
  isPageRoot?: boolean;
}

/**
 * Cyber-Clip & Data-Stream Reveal (Top-to-Bottom) for tab content transitions in
 * Emerald Cyber-Sanctuary and Midnight Astral themes, and clean fade-slide in light themes.
 */
export const TabContentReveal: React.FC<TabContentRevealProps> = ({
  activeKey,
  children,
  className = '',
  isPageRoot = false,
}) => {
  const { theme, scanlineSpeed, scanlineReplayNonce } = useTheme();
  const prefersReducedMotion = useReducedMotion();
  const isCyberHud = theme === 'emerald-cyber' || theme === 'midnight-astral';
  const [settledKey, setSettledKey] = useState<string | null>(null);

  if (prefersReducedMotion) {
    return (
      <div key={activeKey} className={`print:transform-none print:opacity-100 ${className}`}>
        {children}
      </div>
    );
  }

  if (!isCyberHud) {
    return (
      <motion.div
        key={activeKey}
        initial={{ opacity: 0, y: 5 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
        className={`print:transform-none print:opacity-100 ${className}`}
      >
        {children}
      </motion.div>
    );
  }

  const isSettled = settledKey === activeKey;
  const isAstral = theme === 'midnight-astral';
  const safeSpeed = Math.max(0.3, Math.min(2.5, scanlineSpeed || 1));
  const clipDuration = Math.max(0.14, Number((0.36 / safeSpeed).toFixed(3)));
  const beamDuration = Math.max(0.16, Number((0.44 / safeSpeed).toFixed(3)));

  const beamGradient = isAstral
    ? 'linear-gradient(180deg, transparent 0%, rgba(99, 102, 241, 0.12) 38%, rgba(56, 189, 248, 0.38) 84%, rgba(125, 211, 252, 0.65) 100%)'
    : 'linear-gradient(180deg, transparent 0%, rgba(16, 185, 129, 0.12) 38%, rgba(52, 211, 153, 0.38) 84%, rgba(94, 234, 212, 0.65) 100%)';

  const scanlineGradient = isAstral
    ? 'linear-gradient(90deg, transparent 0%, rgba(129, 140, 248, 0.85) 18%, rgba(56, 189, 248, 1) 50%, rgba(129, 140, 248, 0.85) 82%, transparent 100%)'
    : 'linear-gradient(90deg, transparent 0%, rgba(52, 211, 153, 0.85) 18%, rgba(94, 234, 212, 1) 50%, rgba(52, 211, 153, 0.85) 82%, transparent 100%)';

  const scanlineGlow = isAstral
    ? '0 0 14px 2px rgba(56, 189, 248, 0.75), 0 0 28px 4px rgba(129, 140, 248, 0.38)'
    : '0 0 14px 2px rgba(52, 211, 153, 0.75), 0 0 28px 4px rgba(94, 234, 212, 0.38)';

  const beamKey = isPageRoot ? `beam-${activeKey}-${scanlineReplayNonce}` : `beam-${activeKey}`;

  return (
    <div className={`relative ${className}`}>
      <motion.div
        key={activeKey}
        initial={{
          opacity: 0,
          y: -8,
          clipPath: 'inset(0 0 100% 0)',
          filter: 'brightness(1.22)',
        }}
        animate={{
          opacity: 1,
          y: 0,
          clipPath: isSettled ? 'none' : 'inset(0 0 0% 0)',
          filter: 'brightness(1)',
        }}
        transition={{
          duration: clipDuration,
          ease: [0.16, 1, 0.3, 1],
        }}
        onAnimationComplete={() => setSettledKey(activeKey)}
        className="print:[clip-path:none] print:transform-none print:opacity-100"
      >
        {children}
      </motion.div>

      {/* Transient Top-to-Bottom Data-Stream Scanline Sweep */}
      <div
        aria-hidden="true"
        className="no-print pointer-events-none absolute inset-0 z-30 overflow-hidden rounded-[inherit]"
      >
        <motion.div
          key={beamKey}
          initial={{ top: '0%', y: '-100%', opacity: 0.95 }}
          animate={{ top: '100%', y: '10%', opacity: 0 }}
          transition={{ duration: beamDuration, ease: [0.16, 1, 0.3, 1] }}
          className="absolute inset-x-0 h-24"
        >
          <div
            className="h-full w-full blur-[2px]"
            style={{ background: beamGradient }}
          />
          <div
            className="absolute inset-x-0 bottom-0 h-[2px]"
            style={{
              background: scanlineGradient,
              boxShadow: scanlineGlow,
            }}
          />
        </motion.div>
      </div>
    </div>
  );
};
