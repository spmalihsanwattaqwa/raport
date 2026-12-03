import React, { useRef } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { SortDirection, SortState } from '../utils/sort';

interface SortableThProps<K extends string = string> {
  label: React.ReactNode;
  sortKey: K;
  sort: SortState<K> | null;
  onSort: (key: K, defaultDir?: SortDirection) => void;
  defaultDir?: SortDirection;
  align?: 'left' | 'center' | 'right';
  className?: string;
  buttonClassName?: string;
  title?: string;
}

export function SortableTh<K extends string = string>({
  label,
  sortKey,
  sort,
  onSort,
  defaultDir = 'asc',
  align = 'left',
  className = '',
  buttonClassName = '',
  title,
}: SortableThProps<K>) {
  const pointerDownPosRef = useRef<{ x: number; y: number } | null>(null);
  const isActive = sort?.key === sortKey;
  const direction = isActive ? sort.direction : null;
  const ariaSort =
    direction === 'asc'
      ? 'ascending'
      : direction === 'desc'
        ? 'descending'
        : 'none';

  const justifyClass =
    align === 'center'
      ? 'justify-center text-center'
      : align === 'right'
        ? 'justify-end text-right'
        : 'justify-start text-left';

  const sortTooltip =
    title ||
    (isActive
      ? `Urutkan ${direction === 'asc' ? 'Descending (Z-A / Terbesar)' : 'Ascending (A-Z / Terkecil)'}`
      : 'Klik untuk mengurutkan (Ascending / Descending)');

  return (
    <th
      aria-sort={ariaSort}
      className={`select-text ${className}`}
    >
      <div
        title={sortTooltip}
        className={`group inline-flex w-full items-center gap-1 select-text transition-colors hover:text-[#fde047] ${justifyClass} ${
          isActive ? 'text-[#fde047] font-bold' : buttonClassName ? '' : 'text-white'
        } ${buttonClassName}`}
      >
        <span
          onMouseDown={(e) => {
            pointerDownPosRef.current = { x: e.clientX, y: e.clientY };
          }}
          onClick={(e) => {
            const down = pointerDownPosRef.current;
            pointerDownPosRef.current = null;
            if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) {
              return;
            }
            const sel = window.getSelection();
            if (sel && !sel.isCollapsed && sel.toString().trim().length > 0) {
              return;
            }
            onSort(sortKey, defaultDir);
          }}
          className="cursor-pointer select-text"
        >
          {label}
        </span>
        <button
          type="button"
          onClick={() => onSort(sortKey, defaultDir)}
          aria-label={sortTooltip}
          className={`no-hud inline-flex shrink-0 cursor-pointer items-center select-none transition-opacity focus:outline-none ${
            isActive
              ? 'text-[#fde047] opacity-100'
              : 'text-emerald-200/85 opacity-75 group-hover:text-[#fde047] group-hover:opacity-100'
          }`}
        >
          {direction === 'asc' ? (
            <ArrowUp className="w-3.5 h-3.5" />
          ) : direction === 'desc' ? (
            <ArrowDown className="w-3.5 h-3.5" />
          ) : (
            <ArrowUpDown className="w-3 h-3" />
          )}
        </button>
      </div>
    </th>
  );
}
