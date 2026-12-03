import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Palette, Sparkles } from 'lucide-react';
import { THEME_OPTIONS, useTheme, type AppThemeId } from '../context/ThemeContext';
import { SpotlightCard } from './SpotlightCard';

interface ThemeSwitcherProps {
  variant?: 'compact' | 'cards';
  className?: string;
}

export const ThemeSwitcher: React.FC<ThemeSwitcherProps> = ({
  variant = 'compact',
  className = '',
}) => {
  const { theme, setTheme, meta } = useTheme();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDocDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  if (variant === 'cards') {
    return (
      <div className={`grid grid-cols-1 gap-4 md:grid-cols-3 ${className}`}>
        {THEME_OPTIONS.map((opt) => {
          const active = theme === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => setTheme(opt.id)}
              className="text-left focus:outline-none"
            >
              <SpotlightCard
                className={`h-full p-4 transition-all duration-300 ${
                  active
                    ? 'ring-2 ring-[var(--accent-primary)] shadow-lg'
                    : 'opacity-90 hover:opacity-100'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-white/20 shadow-inner"
                      style={{
                        background: `linear-gradient(135deg, ${opt.swatches[0]} 0%, ${opt.swatches[1]} 65%, ${opt.swatches[2]} 100%)`,
                      }}
                    >
                      <Sparkles className="h-4 w-4 text-white/95" />
                    </span>
                    <div>
                      <p className="text-sm font-bold text-slate-900">{opt.name}</p>
                      <p className="text-[11px] font-medium text-slate-500">{opt.badge}</p>
                    </div>
                  </div>
                  {active && (
                    <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-700">
                      <Check className="h-3.5 w-3.5" />
                    </span>
                  )}
                </div>

                {opt.subtitle && (
                  <p className="mt-3 text-xs leading-relaxed text-slate-600">{opt.subtitle}</p>
                )}

                <div className="mt-3 flex items-center gap-1.5">
                  {opt.swatches.map((hex) => (
                    <span
                      key={hex}
                      className="h-3.5 w-7 rounded-md border border-black/15"
                      style={{ backgroundColor: hex }}
                      title={hex}
                    />
                  ))}
                  <span className="ml-auto text-[11px] font-semibold text-[#064e3b]">
                    {active ? 'Tema Aktif' : 'Pilih Tema'}
                  </span>
                </div>
              </SpotlightCard>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        title="Pilih Tema Desain Aplikasi"
        className="theme-trigger inline-flex items-center gap-2 rounded-xl border border-[#d9ceb4] bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 shadow-2xs transition-all duration-200 hover:-translate-y-[1px] hover:border-[#064e3b]/50"
      >
        <Palette className="h-3.5 w-3.5 shrink-0 text-[#064e3b]" />
        <span className="flex items-center gap-1">
          <span
            className="inline-block h-2.5 w-2.5 rounded-full border border-black/15"
            style={{ backgroundColor: meta.swatches[2] }}
          />
          <span className="hidden sm:inline">{meta.shortName}</span>
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 text-slate-500 transition-transform duration-200 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Pilihan Tema Desain"
          className="theme-popover absolute right-0 z-50 mt-2 w-72 max-w-[calc(100vw-2rem)] origin-top-right rounded-2xl border border-[#e6dcc6] bg-[#fdfaf3] p-2 shadow-2xl backdrop-blur-xl"
        >
          <div className="mb-1.5 flex items-center justify-between px-2.5 py-1">
            <span className="text-[11px] font-bold tracking-wide text-slate-500 uppercase">
              Tema Desain Aplikasi
            </span>
            <Sparkles className="h-3.5 w-3.5 text-[#064e3b]" />
          </div>

          <div className="space-y-1">
            {THEME_OPTIONS.map((opt) => {
              const active = theme === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="option"
                  aria-selected={active}
                  onClick={() => {
                    setTheme(opt.id as AppThemeId);
                    setOpen(false);
                  }}
                  className={`theme-option group flex w-full items-start gap-3 rounded-xl border px-3 py-2.5 text-left transition-all duration-200 ${
                    active
                      ? 'theme-option-active border-[#064e3b]/50 bg-[#064e3b]/10'
                      : 'border-transparent hover:border-[#d9ceb4] hover:bg-white/70 dark:hover:bg-white/10'
                  }`}
                >
                  <span
                    className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/25 shadow-sm transition-transform duration-200 group-hover:scale-105"
                    style={{
                      background: `linear-gradient(135deg, ${opt.swatches[0]} 0%, ${opt.swatches[1]} 55%, ${opt.swatches[2]} 100%)`,
                    }}
                  >
                    {active && <Check className="h-3.5 w-3.5 text-white drop-shadow" />}
                  </span>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="truncate text-xs font-bold text-slate-900">
                        {opt.name}
                      </span>
                    </div>
                    {opt.subtitle ? (
                      <p className="mt-0.5 text-[11px] leading-snug text-slate-600">
                        {opt.subtitle}
                      </p>
                    ) : (
                      <p className="mt-0.5 text-[11px] leading-snug text-slate-500">
                        {opt.badge}
                      </p>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
