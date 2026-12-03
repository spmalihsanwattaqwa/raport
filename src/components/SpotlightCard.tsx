import React, { useRef, useState } from 'react';
import { useTheme } from '../context/ThemeContext';

interface SpotlightCardProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
  spotlightSize?: number;
  interactive?: boolean;
  enableTilt?: boolean;
}

/**
 * Interactive card surface with cursor-tracking radial spotlight glow,
 * luminous perimeter border on hover, and 3D micro-tilt HUD physics in Cyber/Astral themes.
 */
export const SpotlightCard: React.FC<SpotlightCardProps> = ({
  children,
  className = '',
  spotlightSize = 360,
  interactive = true,
  enableTilt = true,
  onMouseMove,
  onMouseEnter,
  onMouseLeave,
  style,
  ...rest
}) => {
  const { theme } = useTheme();
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [hovered, setHovered] = useState(false);

  const isCyberHud = theme === 'emerald-cyber' || theme === 'midnight-astral';

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (interactive && cardRef.current) {
      const rect = cardRef.current.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      cardRef.current.style.setProperty('--spot-x', `${x}px`);
      cardRef.current.style.setProperty('--spot-y', `${y}px`);

      if (isCyberHud && enableTilt && rect.width > 0 && rect.height > 0) {
        const nx = ((x / rect.width) - 0.5) * 2; // -1 to 1
        const ny = ((y / rect.height) - 0.5) * 2; // -1 to 1
        const maxTilt = rect.width > 520 ? 1.35 : 2.6;
        const rx = (-ny * maxTilt).toFixed(2);
        const ry = (nx * maxTilt).toFixed(2);
        cardRef.current.style.setProperty('--tilt-rx', `${rx}deg`);
        cardRef.current.style.setProperty('--tilt-ry', `${ry}deg`);
      }
    }
    onMouseMove?.(e);
  };

  const handleMouseEnter = (e: React.MouseEvent<HTMLDivElement>) => {
    if (interactive) setHovered(true);
    onMouseEnter?.(e);
  };

  const handleMouseLeave = (e: React.MouseEvent<HTMLDivElement>) => {
    if (interactive) {
      setHovered(false);
      if (cardRef.current) {
        cardRef.current.style.setProperty('--tilt-rx', '0deg');
        cardRef.current.style.setProperty('--tilt-ry', '0deg');
      }
    }
    onMouseLeave?.(e);
  };

  const tiltStyle: React.CSSProperties | undefined =
    interactive && isCyberHud && enableTilt
      ? {
          transform: hovered
            ? 'perspective(950px) rotateX(var(--tilt-rx, 0deg)) rotateY(var(--tilt-ry, 0deg)) translateY(-2px)'
            : 'perspective(950px) rotateX(0deg) rotateY(0deg) translateY(0px)',
          willChange: 'transform',
        }
      : undefined;

  return (
    <div
      ref={cardRef}
      onMouseMove={handleMouseMove}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      data-hovered={hovered ? 'true' : 'false'}
      className={`spotlight-card group relative overflow-hidden rounded-2xl border border-[#e6dcc6] bg-white/65 backdrop-blur-xl transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
        interactive && !isCyberHud ? 'hover:-translate-y-0.5' : ''
      } ${className}`}
      style={{ ...tiltStyle, ...style }}
      {...rest}
    >
      {/* Cursor-following inner radial light behind glass */}
      {interactive && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-0 transition-opacity duration-200"
          style={{
            opacity: hovered ? 1 : 0,
            background: `radial-gradient(${spotlightSize}px circle at var(--spot-x, 50%) var(--spot-y, 50%), var(--spotlight-color, rgba(6, 78, 59, 0.09)), transparent 68%)`,
          }}
        />
      )}

      {/* Cursor-following luminous border ring (only bright near cursor X/Y) */}
      {interactive && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-0 rounded-[inherit] p-[1.5px] transition-opacity duration-200"
          style={{
            opacity: hovered ? 1 : 0,
            background: `radial-gradient(${Math.round(spotlightSize * 0.62)}px circle at var(--spot-x, 50%) var(--spot-y, 50%), var(--spotlight-border, rgba(234, 179, 8, 0.55)), transparent 62%)`,
            WebkitMask:
              'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
            WebkitMaskComposite: 'xor',
            maskComposite: 'exclude',
          }}
        />
      )}

      <div className="relative z-10 h-full">{children}</div>
    </div>
  );
};
