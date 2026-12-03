import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import { formatDateDDMMYYYY, normalizeDateToISO } from '../utils/date';

interface DateInputDDMMYYYYProps {
  value: string; // ISO YYYY-MM-DD
  onChange: (isoDate: string) => void;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  className?: string;
  inputClassName?: string;
}

const MONTH_NAMES = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

const WEEKDAYS = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

function parseIsoParts(iso: string): { year: number; month: number; day: number } | null {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  return {
    year: Number(m[1]),
    month: Number(m[2]) - 1,
    day: Number(m[3]),
  };
}

function toIsoDate(year: number, monthZeroBased: number, day: number): string {
  const y = String(year).padStart(4, '0');
  const m = String(monthZeroBased + 1).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Custom date input that always displays and accepts dd/mm/yyyy,
 * backed by an ISO YYYY-MM-DD value and an iframe-safe calendar popover.
 */
export const DateInputDDMMYYYY: React.FC<DateInputDDMMYYYYProps> = ({
  value,
  onChange,
  placeholder = 'dd/mm/yyyy',
  disabled = false,
  required = false,
  className = '',
  inputClassName = '',
}) => {
  const [text, setText] = useState(() => formatDateDDMMYYYY(value));
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const [popoverPos, setPopoverPos] = useState<{ top: number; left: number }>({
    top: 0,
    left: 0,
  });

  const today = useMemo(() => {
    const now = new Date();
    return {
      year: now.getFullYear(),
      month: now.getMonth(),
      day: now.getDate(),
      iso: toIsoDate(now.getFullYear(), now.getMonth(), now.getDate()),
    };
  }, []);

  const normalizedValue = useMemo(() => normalizeDateToISO(value), [value]);
  const selectedParts = useMemo(() => parseIsoParts(normalizedValue), [normalizedValue]);

  const [viewYear, setViewYear] = useState<number>(
    () => selectedParts?.year ?? today.year
  );
  const [viewMonth, setViewMonth] = useState<number>(
    () => selectedParts?.month ?? today.month
  );

  useEffect(() => {
    setText(formatDateDDMMYYYY(value));
  }, [value]);

  useEffect(() => {
    if (!open) return;
    if (selectedParts) {
      setViewYear(selectedParts.year);
      setViewMonth(selectedParts.month);
    }
  }, [open, selectedParts]);

  const updatePopoverPosition = () => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const popWidth = 276;
    const popHeight = 310;
    const spaceBelow = window.innerHeight - rect.bottom;
    const top =
      spaceBelow >= popHeight || spaceBelow >= rect.top
        ? rect.bottom + 6
        : Math.max(8, rect.top - popHeight - 6);
    const left = Math.min(
      Math.max(8, rect.left),
      Math.max(8, window.innerWidth - popWidth - 8)
    );
    setPopoverPos({ top, left });
  };

  useEffect(() => {
    if (!open) return;
    updatePopoverPosition();

    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        containerRef.current?.contains(target) ||
        popoverRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };

    const handleReposition = () => updatePopoverPosition();

    window.addEventListener('mousedown', handleOutsideClick);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      window.removeEventListener('mousedown', handleOutsideClick);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [open]);

  const handleTextChange = (raw: string) => {
    setText(raw);
    const match = raw.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (match) {
      const iso = normalizeDateToISO(raw);
      if (iso) onChange(iso);
    } else if (raw.trim() === '') {
      onChange('');
    }
  };

  const handleBlur = () => {
    if (!text.trim()) {
      onChange('');
      return;
    }
    const iso = normalizeDateToISO(text);
    if (iso) {
      onChange(iso);
      setText(formatDateDDMMYYYY(iso));
    } else {
      setText(formatDateDDMMYYYY(value));
    }
  };

  const calendarDays = useMemo(() => {
    const firstWeekday = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells: Array<number | null> = [];
    for (let i = 0; i < firstWeekday; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) cells.push(d);
    return cells;
  }, [viewYear, viewMonth]);

  const years = useMemo(() => {
    const arr: number[] = [];
    for (let y = 1950; y <= 2040; y++) arr.push(y);
    return arr;
  }, []);

  const prevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const nextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const selectDay = (day: number) => {
    const iso = toIsoDate(viewYear, viewMonth, day);
    onChange(iso);
    setText(formatDateDDMMYYYY(iso));
    setOpen(false);
  };

  return (
    <div ref={containerRef} className={`relative flex items-center ${className}`}>
      <input
        type="text"
        value={text}
        disabled={disabled}
        required={required}
        placeholder={placeholder}
        onChange={(e) => handleTextChange(e.target.value)}
        onBlur={handleBlur}
        className={`w-full rounded-lg border border-[#d9ceb4] bg-white pl-3 pr-9 font-mono text-slate-900 placeholder:text-slate-400 focus:border-[#064e3b] focus:outline-none disabled:bg-slate-100 ${
          inputClassName || 'py-2 text-sm'
        }`}
      />
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        className="absolute right-2 rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-[#064e3b] disabled:opacity-50"
        title="Pilih tanggal dari kalender"
        aria-label="Pilih tanggal dari kalender"
      >
        <Calendar className="h-4 w-4" />
      </button>

      {open &&
        !disabled &&
        createPortal(
          <div
            ref={popoverRef}
            style={{ top: popoverPos.top, left: popoverPos.left, width: 276 }}
            className="no-print fixed z-[120] rounded-xl border border-[#d9ceb4] bg-[#fdfaf3] p-3 shadow-2xl"
          >
            <div className="mb-2.5 flex items-center justify-between gap-1.5">
              <button
                type="button"
                onClick={prevMonth}
                className="rounded-lg border border-[#e6dcc6] bg-white p-1.5 text-slate-700 hover:bg-[#f6f2e8]"
                aria-label="Bulan sebelumnya"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>

              <div className="flex flex-1 items-center gap-1">
                <select
                  value={viewMonth}
                  onChange={(e) => setViewMonth(Number(e.target.value))}
                  className="w-full rounded-lg border border-[#d9ceb4] bg-white px-1.5 py-1 text-xs font-semibold text-slate-900"
                >
                  {MONTH_NAMES.map((name, idx) => (
                    <option key={name} value={idx}>
                      {name}
                    </option>
                  ))}
                </select>
                <select
                  value={viewYear}
                  onChange={(e) => setViewYear(Number(e.target.value))}
                  className="w-20 rounded-lg border border-[#d9ceb4] bg-white px-1.5 py-1 font-mono text-xs font-semibold text-slate-900"
                >
                  {years.map((yr) => (
                    <option key={yr} value={yr}>
                      {yr}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={nextMonth}
                className="rounded-lg border border-[#e6dcc6] bg-white p-1.5 text-slate-700 hover:bg-[#f6f2e8]"
                aria-label="Bulan berikutnya"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            <div className="mb-1 grid grid-cols-7 gap-0.5 text-center text-[11px] font-semibold text-slate-500">
              {WEEKDAYS.map((wd) => (
                <div key={wd} className="py-1">
                  {wd}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-0.5 text-center">
              {calendarDays.map((day, idx) => {
                if (day === null) {
                  return <div key={`blank-${idx}`} className="h-8" />;
                }
                const iso = toIsoDate(viewYear, viewMonth, day);
                const isSelected = iso === normalizedValue;
                const isToday = iso === today.iso;
                return (
                  <button
                    key={iso}
                    type="button"
                    onClick={() => selectDay(day)}
                    className={`h-8 rounded-lg font-mono text-xs transition-colors ${
                      isSelected
                        ? 'bg-[#064e3b] font-bold text-white'
                        : isToday
                        ? 'border border-[#d4af37] bg-amber-50 font-semibold text-[#064e3b] hover:bg-[#064e3b]/10'
                        : 'text-slate-800 hover:bg-[#e6dcc6]/60'
                    }`}
                  >
                    {day}
                  </button>
                );
              })}
            </div>

            <div className="mt-2.5 flex items-center justify-between border-t border-[#e6dcc6] pt-2 text-xs">
              <button
                type="button"
                onClick={() => {
                  onChange(today.iso);
                  setText(formatDateDDMMYYYY(today.iso));
                  setOpen(false);
                }}
                className="font-semibold text-[#064e3b] hover:underline"
              >
                Hari Ini
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="font-medium text-slate-600 hover:text-slate-900"
              >
                Tutup
              </button>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
