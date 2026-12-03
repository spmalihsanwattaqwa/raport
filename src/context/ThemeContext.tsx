import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';

export type AppThemeId = 'classic' | 'emerald-cyber' | 'midnight-astral' | 'emerald-lumina';

export interface ThemeOptionMeta {
  id: AppThemeId;
  name: string;
  shortName: string;
  subtitle: string;
  badge: string;
  swatches: [string, string, string];
}

export const THEME_OPTIONS: ThemeOptionMeta[] = [
  {
    id: 'classic',
    name: 'Klasik Zamrud & Krem',
    shortName: 'Klasik',
    subtitle: '',
    badge: 'Light Classic',
    swatches: ['#f6f2e8', '#064e3b', '#eab308'],
  },
  {
    id: 'emerald-lumina',
    name: 'Emerald Lumina',
    shortName: 'Lumina Clay',
    subtitle: '',
    badge: 'Toska · Glass + Clay',
    swatches: ['#0D9488', '#FFFFFF', '#D4AF37'],
  },
  {
    id: 'emerald-cyber',
    name: 'Emerald Cyber-Sanctuary',
    shortName: 'Cyber Emerald',
    subtitle: '',
    badge: 'Dark Glassmorphism',
    swatches: ['#031510', '#064e3b', '#34d399'],
  },
  {
    id: 'midnight-astral',
    name: 'Midnight Astral',
    shortName: 'Midnight Astral',
    subtitle: '',
    badge: 'Deep Space',
    swatches: ['#04091a', '#4338ca', '#38bdf8'],
  },
];

const THEME_STORAGE_KEY = 'erapor_ui_theme';
const MOTION_SPEED_STORAGE_KEY = 'erapor_motion_speed';
const SCANLINE_SPEED_STORAGE_KEY = 'erapor_scanline_speed';

export type MotionSpeed = 0.5 | 1 | 1.5 | 2;

export interface MotionSpeedOptionMeta {
  value: MotionSpeed;
  shortLabel: string;
  label: string;
}

export const MOTION_SPEED_OPTIONS: MotionSpeedOptionMeta[] = [
  { value: 0.5, shortLabel: '0.5×', label: 'Lambat (0.5×)' },
  { value: 1, shortLabel: '1×', label: 'Normal (1×)' },
  { value: 1.5, shortLabel: '1.5×', label: 'Cepat (1.5×)' },
  { value: 2, shortLabel: '2×', label: 'Kilat (2×)' },
];

export interface ScanlineSpeedPresetMeta {
  value: number;
  shortLabel: string;
  label: string;
}

export const SCANLINE_SPEED_PRESETS: ScanlineSpeedPresetMeta[] = [
  { value: 0.5, shortLabel: '0.5×', label: 'Lambat' },
  { value: 1, shortLabel: '1×', label: 'Normal' },
  { value: 1.5, shortLabel: '1.5×', label: 'Cepat' },
  { value: 2, shortLabel: '2×', label: 'Kilat' },
];

function clampScanlineSpeed(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(2.5, Math.max(0.3, Math.round(value * 10) / 10));
}

function readInitialScanlineSpeed(): number {
  try {
    const raw = localStorage.getItem(SCANLINE_SPEED_STORAGE_KEY);
    if (raw) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed) && parsed >= 0.3 && parsed <= 2.5) {
        return clampScanlineSpeed(parsed);
      }
    }
  } catch {
    // ignore storage errors
  }
  return 1;
}

function isValidMotionSpeed(value: unknown): value is MotionSpeed {
  return value === 0.5 || value === 1 || value === 1.5 || value === 2;
}

function readInitialMotionSpeed(): MotionSpeed {
  try {
    const raw = localStorage.getItem(MOTION_SPEED_STORAGE_KEY);
    if (raw) {
      const parsed = Number(raw);
      if (isValidMotionSpeed(parsed)) return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return 1;
}

function isValidTheme(value: unknown): value is AppThemeId {
  return (
    value === 'classic' ||
    value === 'emerald-lumina' ||
    value === 'emerald-cyber' ||
    value === 'midnight-astral'
  );
}

function readInitialTheme(): AppThemeId {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (isValidTheme(saved)) return saved;
  } catch {
    // ignore storage errors
  }
  return 'classic';
}

function applyThemeToDocument(theme: AppThemeId) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.theme = theme;
  if (theme === 'classic' || theme === 'emerald-lumina') {
    root.classList.remove('dark');
    root.style.colorScheme = 'light';
  } else {
    root.classList.add('dark');
    root.style.colorScheme = 'dark';
  }
}

interface ThemeContextValue {
  theme: AppThemeId;
  setTheme: (next: AppThemeId) => void;
  isDark: boolean;
  meta: ThemeOptionMeta;
  motionSpeed: MotionSpeed;
  setMotionSpeed: (speed: MotionSpeed) => void;
  cycleMotionSpeed: () => void;
  scanlineSpeed: number;
  setScanlineSpeed: (speed: number) => void;
  scanlineReplayNonce: number;
  triggerScanlineReplay: () => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: 'classic',
  setTheme: () => {},
  isDark: false,
  meta: THEME_OPTIONS[0],
  motionSpeed: 1,
  setMotionSpeed: () => {},
  cycleMotionSpeed: () => {},
  scanlineSpeed: 1,
  setScanlineSpeed: () => {},
  scanlineReplayNonce: 0,
  triggerScanlineReplay: () => {},
});

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setThemeState] = useState<AppThemeId>(() => {
    const initial = readInitialTheme();
    applyThemeToDocument(initial);
    return initial;
  });
  const [motionSpeed, setMotionSpeedState] = useState<MotionSpeed>(() =>
    readInitialMotionSpeed()
  );
  const [scanlineSpeed, setScanlineSpeedState] = useState<number>(() =>
    readInitialScanlineSpeed()
  );
  const [scanlineReplayNonce, setScanlineReplayNonce] = useState(0);

  useEffect(() => {
    applyThemeToDocument(theme);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.style.setProperty('--motion-speed', String(motionSpeed));
    }
    try {
      localStorage.setItem(MOTION_SPEED_STORAGE_KEY, String(motionSpeed));
    } catch {
      // ignore storage errors
    }
  }, [motionSpeed]);

  useEffect(() => {
    try {
      localStorage.setItem(SCANLINE_SPEED_STORAGE_KEY, String(scanlineSpeed));
    } catch {
      // ignore storage errors
    }
  }, [scanlineSpeed]);

  const setScanlineSpeed = (speed: number) => {
    setScanlineSpeedState(clampScanlineSpeed(speed));
  };

  const triggerScanlineReplay = () => {
    setScanlineReplayNonce((n) => n + 1);
  };

  const cycleMotionSpeed = () => {
    setMotionSpeedState((prev) => {
      const idx = MOTION_SPEED_OPTIONS.findIndex((o) => o.value === prev);
      const nextIdx = (idx + 1) % MOTION_SPEED_OPTIONS.length;
      return MOTION_SPEED_OPTIONS[nextIdx].value;
    });
  };

  // Global Cursor-Tracking Spotlight, Micro-Tilt & Glowing Border HUD for Emerald Cyber & Midnight Astral
  useEffect(() => {
    const isCyberHud = theme === 'emerald-cyber' || theme === 'midnight-astral';
    if (!isCyberHud || typeof window === 'undefined') return;

    const prefersReducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let activeEl: HTMLElement | null = null;
    let rafId: number | null = null;
    let lastEvent: PointerEvent | null = null;

    const HUD_SELECTOR = [
      'button:not(.no-hud):not(.absolute):not(.fixed):not(.sticky):not([data-paper-sheet] *):not([role="switch"]):not(:disabled)',
      '.hud-card:not([data-paper-sheet])',
      '.bg-\\[\\#fdfaf3\\].rounded-2xl:not(.theme-popover):not(.absolute):not(.fixed):not(.sticky):not([data-paper-sheet])',
      '.bg-\\[\\#fdfaf3\\].rounded-xl:not(.theme-popover):not(.absolute):not(.fixed):not(.sticky):not([data-paper-sheet])',
    ].join(', ');

    const clearActive = () => {
      if (!activeEl) return;
      activeEl.dataset.hudHover = 'false';
      activeEl.style.removeProperty('--hud-rx');
      activeEl.style.removeProperty('--hud-ry');
      activeEl = null;
    };

    const applyUpdate = () => {
      rafId = null;
      const e = lastEvent;
      if (!e) return;

      const target = e.target instanceof Element ? e.target.closest(HUD_SELECTOR) : null;
      const hudEl = target instanceof HTMLElement ? target : null;

      if (activeEl && activeEl !== hudEl) {
        clearActive();
      }
      if (!hudEl) return;

      const rect = hudEl.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;

      hudEl.style.setProperty('--hud-x', `${x.toFixed(1)}px`);
      hudEl.style.setProperty('--hud-y', `${y.toFixed(1)}px`);
      hudEl.dataset.hudHover = 'true';

      const isButton = hudEl.tagName === 'BUTTON';
      if (!prefersReducedMotion && isButton) {
        const nx = (x / rect.width - 0.5) * 2;
        const ny = (y / rect.height - 0.5) * 2;
        const maxTilt = rect.width > 190 ? 2.4 : 4.6;
        hudEl.style.setProperty('--hud-rx', `${(-ny * maxTilt).toFixed(2)}deg`);
        hudEl.style.setProperty('--hud-ry', `${(nx * maxTilt).toFixed(2)}deg`);
      }

      activeEl = hudEl;
    };

    const onPointerMove = (e: PointerEvent) => {
      lastEvent = e;
      if (rafId === null) {
        rafId = window.requestAnimationFrame(applyUpdate);
      }
    };

    const onPointerLeave = () => {
      lastEvent = null;
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      clearActive();
    };

    document.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('pointerleave', onPointerLeave);
    window.addEventListener('blur', onPointerLeave);

    return () => {
      document.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('pointerleave', onPointerLeave);
      window.removeEventListener('blur', onPointerLeave);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      clearActive();
    };
  }, [theme]);

  const value = useMemo<ThemeContextValue>(() => {
    const meta = THEME_OPTIONS.find((t) => t.id === theme) || THEME_OPTIONS[0];
    return {
      theme,
      setTheme: setThemeState,
      isDark: theme === 'emerald-cyber' || theme === 'midnight-astral',
      meta,
      motionSpeed,
      setMotionSpeed: setMotionSpeedState,
      cycleMotionSpeed,
      scanlineSpeed,
      setScanlineSpeed,
      scanlineReplayNonce,
      triggerScanlineReplay,
    };
  }, [theme, motionSpeed, scanlineSpeed, scanlineReplayNonce]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
