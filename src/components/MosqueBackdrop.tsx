import React from 'react';
import { useTheme } from '../context/ThemeContext';

/**
 * Theme-aware architectural Mosque & atmospheric backdrop for Dashboard & workspace.
 * Pure inline SVG + CSS gradients with zero external network dependencies.
 */
export const MosqueBackdrop: React.FC = () => {
  const { theme } = useTheme();

  if (theme === 'emerald-lumina') {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 overflow-hidden select-none"
      >
        {/* Rich Hijau Toska (Turquoise-Emerald) ambient clay backdrop */}
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 72% 54% at 84% 12%, rgba(94, 234, 212, 0.34) 0%, rgba(20, 184, 166, 0.14) 45%, transparent 66%), radial-gradient(ellipse 62% 50% at 14% 86%, rgba(212, 175, 55, 0.20) 0%, transparent 60%), linear-gradient(135deg, #0D9488 0%, #14B8A6 46%, #0F766E 100%)',
          }}
        />

        {/* Delicate white & gold Islamic geometric lattice over Hijau Toska */}
        <svg
          className="absolute inset-0 h-full w-full opacity-[0.085]"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <pattern id="lumina-islamic-lattice" width="84" height="84" patternUnits="userSpaceOnUse">
              <path
                d="M42 0 L52 32 L84 42 L52 52 L42 84 L32 52 L0 42 L32 32 Z"
                fill="none"
                stroke="#FFFFFF"
                strokeWidth="1.15"
              />
              <circle cx="42" cy="42" r="15" fill="none" stroke="#FDE68A" strokeWidth="0.95" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#lumina-islamic-lattice)" />
        </svg>

        {/* Minimalist luminous pearl-emerald mosque silhouette */}
        <svg
          viewBox="0 0 1440 520"
          preserveAspectRatio="xMidYMax slice"
          className="absolute right-0 bottom-0 left-0 h-[66%] w-full opacity-[0.20]"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <linearGradient id="lumina-dome" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#FDE68A" stopOpacity="0.92" />
              <stop offset="100%" stopColor="#CCFBF1" stopOpacity="0.72" />
            </linearGradient>
            <linearGradient id="lumina-facade" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.78" />
              <stop offset="100%" stopColor="#042F2E" stopOpacity="0.45" />
            </linearGradient>
          </defs>
          <rect x="640" y="130" width="22" height="390" fill="url(#lumina-facade)" />
          <path d="M634 130 L668 130 L651 78 Z" fill="url(#lumina-dome)" />
          <rect x="1312" y="112" width="26" height="408" fill="url(#lumina-facade)" />
          <path d="M1305 112 L1345 112 L1325 50 Z" fill="url(#lumina-dome)" />
          <path d="M715 310 C715 238, 810 238, 810 310 Z" fill="url(#lumina-dome)" />
          <path d="M1160 310 C1160 238, 1255 238, 1255 310 Z" fill="url(#lumina-dome)" />
          <path d="M845 300 C845 138, 1125 138, 1125 300 Z" fill="url(#lumina-dome)" />
          <rect x="670" y="300" width="635" height="220" fill="url(#lumina-facade)" />
          <rect x="670" y="300" width="635" height="5" fill="#FDE68A" />
          {[715, 795, 875, 965, 1055, 1135, 1215].map((x) => (
            <path
              key={x}
              d={`M${x} 520 L${x} 395 C${x} 355, ${x + 54} 355, ${x + 54} 395 L${x + 54} 520 Z`}
              fill="#042F2E"
              fillOpacity="0.32"
            />
          ))}
        </svg>
      </div>
    );
  }

  if (theme === 'emerald-cyber') {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 overflow-hidden select-none"
      >
        {/* Deep Emerald Cyber-Sanctuary ambient mesh */}
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 75% 55% at 78% 12%, rgba(52, 211, 153, 0.22) 0%, rgba(16, 185, 129, 0.08) 46%, rgba(3, 18, 14, 0.98) 100%), radial-gradient(circle at 18% 85%, rgba(45, 212, 191, 0.14) 0%, transparent 50%)',
          }}
        />

        {/* Neon mint geometric Islamic lattice */}
        <svg
          className="absolute inset-0 h-full w-full opacity-[0.075]"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <pattern id="cyber-islamic-lattice" width="84" height="84" patternUnits="userSpaceOnUse">
              <path
                d="M42 0 L52 32 L84 42 L52 52 L42 84 L32 52 L0 42 L32 32 Z"
                fill="none"
                stroke="#34d399"
                strokeWidth="1"
              />
              <circle cx="42" cy="42" r="14" fill="none" stroke="#5eead4" strokeWidth="0.8" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#cyber-islamic-lattice)" />
        </svg>

        {/* Luminous Cyber-Emerald Mosque Silhouette */}
        <svg
          viewBox="0 0 1440 520"
          preserveAspectRatio="xMidYMax slice"
          className="absolute right-0 bottom-0 left-0 h-[72%] w-full opacity-35"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <linearGradient id="cyber-dome" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#5eead4" stopOpacity="0.68" />
              <stop offset="55%" stopColor="#10b981" stopOpacity="0.45" />
              <stop offset="100%" stopColor="#022c22" stopOpacity="0.92" />
            </linearGradient>
            <linearGradient id="cyber-facade" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#065f46" stopOpacity="0.72" />
              <stop offset="100%" stopColor="#02140f" stopOpacity="0.96" />
            </linearGradient>
          </defs>
          <circle cx="1040" cy="180" r="165" fill="#34d399" fillOpacity="0.11" />
          <circle cx="1040" cy="180" r="95" fill="#5eead4" fillOpacity="0.12" />
          <rect x="640" y="130" width="24" height="390" fill="url(#cyber-facade)" />
          <path d="M634 130 L670 130 L652 74 Z" fill="url(#cyber-dome)" />
          <rect x="632" y="195" width="40" height="8" rx="2" fill="#34d399" fillOpacity="0.6" />
          <rect x="1310" y="110" width="28" height="410" fill="url(#cyber-facade)" />
          <path d="M1303 110 L1345 110 L1324 46 Z" fill="url(#cyber-dome)" />
          <rect x="1302" y="185" width="44" height="9" rx="2" fill="#34d399" fillOpacity="0.6" />
          <path d="M710 310 C710 235, 810 235, 810 310 Z" fill="url(#cyber-dome)" />
          <path d="M1160 310 C1160 235, 1260 235, 1260 310 Z" fill="url(#cyber-dome)" />
          <path d="M845 300 C845 135, 1125 135, 1125 300 Z" fill="url(#cyber-dome)" />
          <circle cx="985" cy="122" r="6" fill="#5eead4" />
          <rect x="670" y="300" width="635" height="220" fill="url(#cyber-facade)" />
          <rect x="670" y="300" width="635" height="4" fill="#34d399" fillOpacity="0.65" />
          {[715, 795, 875, 965, 1055, 1135, 1215].map((x) => (
            <path
              key={x}
              d={`M${x} 520 L${x} 395 C${x} 355, ${x + 54} 355, ${x + 54} 395 L${x + 54} 520 Z`}
              fill="#34d399"
              fillOpacity="0.16"
            />
          ))}
        </svg>

        <div className="absolute inset-0 bg-[#03120e]/35" />
      </div>
    );
  }

  if (theme === 'midnight-astral') {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 overflow-hidden select-none"
      >
        {/* Deep Space Aurora Gradients */}
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 80% 55% at 75% 12%, rgba(56, 189, 248, 0.22) 0%, rgba(99, 102, 241, 0.14) 42%, rgba(3, 7, 18, 0.98) 100%), radial-gradient(ellipse 65% 45% at 20% 85%, rgba(124, 58, 237, 0.18) 0%, transparent 55%)',
          }}
        />

        {/* Astral Starlight Grid */}
        <svg
          className="absolute inset-0 h-full w-full opacity-[0.07]"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <pattern id="astral-lattice" width="90" height="90" patternUnits="userSpaceOnUse">
              <path
                d="M45 0 L55 35 L90 45 L55 55 L45 90 L35 55 L0 45 L35 35 Z"
                fill="none"
                stroke="#38bdf8"
                strokeWidth="0.9"
              />
              <circle cx="45" cy="45" r="16" fill="none" stroke="#818cf8" strokeWidth="0.7" />
              <circle cx="15" cy="18" r="1.1" fill="#e0f2fe" />
              <circle cx="74" cy="24" r="0.9" fill="#c7d2fe" />
              <circle cx="24" cy="76" r="1" fill="#7dd3fc" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#astral-lattice)" />
        </svg>

        {/* Deep Space Luminous Mosque Silhouette */}
        <svg
          viewBox="0 0 1440 520"
          preserveAspectRatio="xMidYMax slice"
          className="absolute right-0 bottom-0 left-0 h-[72%] w-full opacity-35"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <linearGradient id="astral-dome" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.65" />
              <stop offset="55%" stopColor="#6366f1" stopOpacity="0.48" />
              <stop offset="100%" stopColor="#0f172a" stopOpacity="0.94" />
            </linearGradient>
            <linearGradient id="astral-facade" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#1e293b" stopOpacity="0.75" />
              <stop offset="100%" stopColor="#020617" stopOpacity="0.96" />
            </linearGradient>
          </defs>
          <circle cx="1040" cy="180" r="160" fill="#38bdf8" fillOpacity="0.11" />
          <circle cx="1040" cy="180" r="95" fill="#818cf8" fillOpacity="0.13" />
          <rect x="640" y="130" width="24" height="390" fill="url(#astral-facade)" />
          <path d="M634 130 L670 130 L652 74 Z" fill="url(#astral-dome)" />
          <rect x="632" y="195" width="40" height="8" rx="2" fill="#38bdf8" fillOpacity="0.65" />
          <rect x="1310" y="110" width="28" height="410" fill="url(#astral-facade)" />
          <path d="M1303 110 L1345 110 L1324 46 Z" fill="url(#astral-dome)" />
          <rect x="1302" y="185" width="44" height="9" rx="2" fill="#38bdf8" fillOpacity="0.65" />
          <path d="M710 310 C710 235, 810 235, 810 310 Z" fill="url(#astral-dome)" />
          <path d="M1160 310 C1160 235, 1260 235, 1260 310 Z" fill="url(#astral-dome)" />
          <path d="M845 300 C845 135, 1125 135, 1125 300 Z" fill="url(#astral-dome)" />
          <circle cx="985" cy="122" r="6" fill="#7dd3fc" />
          <rect x="670" y="300" width="635" height="220" fill="url(#astral-facade)" />
          <rect x="670" y="300" width="635" height="4" fill="#38bdf8" fillOpacity="0.7" />
          {[715, 795, 875, 965, 1055, 1135, 1215].map((x) => (
            <path
              key={x}
              d={`M${x} 520 L${x} 395 C${x} 355, ${x + 54} 355, ${x + 54} 395 L${x + 54} 520 Z`}
              fill="#38bdf8"
              fillOpacity="0.16"
            />
          ))}
        </svg>

        <div className="absolute inset-0 bg-[#030712]/35" />
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden select-none"
    >
      {/* Warm golden-emerald atmospheric sky gradient */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 80% 60% at 75% 18%, rgba(212, 175, 55, 0.24) 0%, rgba(6, 78, 59, 0.08) 52%, rgba(246, 242, 232, 0.96) 100%)',
        }}
      />

      {/* Subtle Islamic geometric star lattice overlay */}
      <svg
        className="absolute inset-0 h-full w-full opacity-[0.045]"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <pattern id="islamic-lattice" width="80" height="80" patternUnits="userSpaceOnUse">
            <path
              d="M40 0 L50 30 L80 40 L50 50 L40 80 L30 50 L0 40 L30 30 Z"
              fill="none"
              stroke="#064e3b"
              strokeWidth="1.2"
            />
            <circle cx="40" cy="40" r="14" fill="none" stroke="#b58923" strokeWidth="0.9" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#islamic-lattice)" />
      </svg>

      {/* Architectural Mosque Silhouette (Emerald & Gold) anchored bottom-right */}
      <svg
        viewBox="0 0 1440 520"
        preserveAspectRatio="xMidYMax slice"
        className="absolute bottom-0 left-0 right-0 h-[72%] w-full opacity-35"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <linearGradient id="dome-gold" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#eab308" stopOpacity="0.85" />
            <stop offset="55%" stopColor="#c89b2b" stopOpacity="0.7" />
            <stop offset="100%" stopColor="#064e3b" stopOpacity="0.9" />
          </linearGradient>
          <linearGradient id="mosque-emerald" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#065f46" stopOpacity="0.88" />
            <stop offset="100%" stopColor="#022c22" stopOpacity="0.96" />
          </linearGradient>
          <linearGradient id="arch-cream" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#f6f2e8" stopOpacity="0.7" />
            <stop offset="100%" stopColor="#d4af37" stopOpacity="0.3" />
          </linearGradient>
        </defs>

        {/* Distant golden sun halo */}
        <circle cx="1040" cy="180" r="150" fill="#d4af37" fillOpacity="0.18" />
        <circle cx="1040" cy="180" r="95" fill="#eab308" fillOpacity="0.16" />

        {/* Left Minaret */}
        <rect x="640" y="130" width="24" height="390" fill="url(#mosque-emerald)" />
        <path d="M634 130 L670 130 L652 74 Z" fill="url(#dome-gold)" />
        <rect x="632" y="195" width="40" height="10" rx="2" fill="#d4af37" />
        <rect x="632" y="275" width="40" height="10" rx="2" fill="#d4af37" />

        {/* Right Minaret */}
        <rect x="1310" y="110" width="28" height="410" fill="url(#mosque-emerald)" />
        <path d="M1303 110 L1345 110 L1324 46 Z" fill="url(#dome-gold)" />
        <rect x="1302" y="185" width="44" height="11" rx="2" fill="#d4af37" />
        <rect x="1302" y="270" width="44" height="11" rx="2" fill="#d4af37" />

        {/* Side Domes */}
        <path d="M710 310 C710 235, 810 235, 810 310 Z" fill="url(#dome-gold)" />
        <path d="M1160 310 C1160 235, 1260 235, 1260 310 Z" fill="url(#dome-gold)" />

        {/* Central Grand Dome */}
        <path d="M845 300 C845 135, 1125 135, 1125 300 Z" fill="url(#dome-gold)" />
        <rect x="983" y="128" width="4" height="32" fill="#b58923" />
        <circle cx="985" cy="122" r="7" fill="#eab308" />

        {/* Main Mosque Facade & Courtyard Arches */}
        <rect x="670" y="300" width="635" height="220" fill="url(#mosque-emerald)" />
        <rect x="670" y="300" width="635" height="8" fill="#d4af37" />

        {/* Arched Arcade Windows */}
        {[715, 795, 875, 965, 1055, 1135, 1215].map((x) => (
          <path
            key={x}
            d={`M${x} 520 L${x} 395 C${x} 355, ${x + 54} 355, ${x + 54} 395 L${x + 54} 520 Z`}
            fill="url(#arch-cream)"
          />
        ))}
      </svg>

      {/* Translucent cream-white veil for effortless text legibility */}
      <div className="absolute inset-0 bg-[#f6f2e8]/55" />
    </div>
  );
};
