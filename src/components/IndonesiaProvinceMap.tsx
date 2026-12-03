import React, { useMemo, useRef, useState } from 'react';
import indonesiaMap from '@svg-maps/indonesia';
import { Globe2, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';

export interface ProvinceStatItem {
  province: string;
  male: number;
  female: number;
  total: number;
}

interface IndonesiaProvinceMapProps {
  provinceStats: ProvinceStatItem[];
  selectedProvince: string | null;
  onSelectProvince: (province: string | null) => void;
}

interface MapLocation {
  id: string;
  name: string;
  path: string;
}

const INDONESIA_LOCATIONS = (indonesiaMap.locations || []) as MapLocation[];

const PROVINCE_ID_ALIASES: Record<string, string> = {
  // Sumatera
  aceh: 'id-ac',
  'nanggroe aceh darussalam': 'id-ac',
  nad: 'id-ac',
  'di aceh': 'id-ac',
  'sumatera utara': 'id-su',
  sumut: 'id-su',
  'sumatera barat': 'id-sb',
  sumbar: 'id-sb',
  riau: 'id-ri',
  jambi: 'id-ja',
  'sumatera selatan': 'id-ss',
  sumsel: 'id-ss',
  bengkulu: 'id-be',
  lampung: 'id-la',
  'bangka belitung': 'id-bb',
  'kepulauan bangka belitung': 'id-bb',
  'kep bangka belitung': 'id-bb',
  babel: 'id-bb',
  'kepulauan riau': 'id-kr',
  'kep riau': 'id-kr',
  kepri: 'id-kr',

  // Jawa
  'jakarta raya': 'id-jk',
  'dki jakarta': 'id-jk',
  'daerah khusus ibukota jakarta': 'id-jk',
  jakarta: 'id-jk',
  'jawa barat': 'id-jb',
  jabar: 'id-jb',
  'jawa tengah': 'id-jt',
  jateng: 'id-jt',
  yogyakarta: 'id-yo',
  'di yogyakarta': 'id-yo',
  'daerah istimewa yogyakarta': 'id-yo',
  diy: 'id-yo',
  jogjakarta: 'id-yo',
  'jawa timur': 'id-ji',
  jatim: 'id-ji',
  banten: 'id-bt',

  // Bali & Nusa Tenggara
  bali: 'id-ba',
  'nusa tenggara barat': 'id-nb',
  ntb: 'id-nb',
  'nusa tenggara timur': 'id-nt',
  ntt: 'id-nt',

  // Kalimantan
  'kalimantan barat': 'id-kb',
  kalbar: 'id-kb',
  'kalimantan tengah': 'id-kt',
  kalteng: 'id-kt',
  'kalimantan selatan': 'id-ks',
  kalsel: 'id-ks',
  'kalimantan timur': 'id-ki',
  kaltim: 'id-ki',
  'kalimantan utara': 'id-ku',
  kaltara: 'id-ku',

  // Sulawesi
  'sulawesi utara': 'id-sa',
  sulut: 'id-sa',
  'sulawesi tengah': 'id-st',
  sulteng: 'id-st',
  'sulawesi selatan': 'id-sn',
  sulsel: 'id-sn',
  'sulawesi tenggara': 'id-sg',
  sultra: 'id-sg',
  gorontalo: 'id-go',
  'sulawesi barat': 'id-sr',
  sulbar: 'id-sr',

  // Maluku & Papua (termasuk DOB 2022)
  maluku: 'id-ma',
  'maluku utara': 'id-mu',
  malut: 'id-mu',
  papua: 'id-pa',
  'papua selatan': 'id-pa',
  'papua tengah': 'id-pa',
  'papua pegunungan': 'id-pa',
  'papua barat': 'id-pb',
  'papua barat daya': 'id-pb',
};

const DISPLAY_NAME_BY_ID: Record<string, string> = {
  'id-jk': 'DKI Jakarta',
  'id-yo': 'DI Yogyakarta',
  'id-bb': 'Kep. Bangka Belitung',
};

function normalizeProvinceKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/provinsi\s+/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function resolveProvinceMapId(name: string): string | null {
  const key = normalizeProvinceKey(name);
  if (!key || key === 'belum diisi') return null;
  if (PROVINCE_ID_ALIASES[key]) return PROVINCE_ID_ALIASES[key];

  for (const loc of INDONESIA_LOCATIONS) {
    if (normalizeProvinceKey(loc.name) === key) {
      return loc.id;
    }
  }
  return null;
}

interface AggregatedRegion {
  id: string;
  displayName: string;
  male: number;
  female: number;
  total: number;
  matchedProvinces: ProvinceStatItem[];
}

const BASE_VIEWBOX = { x: 0, y: 29, w: 793, h: 288 };
const MIN_ZOOM = 1;
const MAX_ZOOM = 6;

export const IndonesiaProvinceMap: React.FC<IndonesiaProvinceMapProps> = ({
  provinceStats,
  selectedProvince,
  onSelectProvince,
}) => {
  const { theme } = useTheme();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [hoveredLocId, setHoveredLocId] = useState<string | null>(null);
  const [tooltipPos, setTooltipPos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: BASE_VIEWBOX.x, y: BASE_VIEWBOX.y });
  const dragStateRef = useRef<{
    active: boolean;
    moved: boolean;
    startClientX: number;
    startClientY: number;
    startPanX: number;
    startPanY: number;
  } | null>(null);
  const suppressNextClickRef = useRef(false);

  const { byMapId, maxTotal, unassignedTotal, mappedProvinceCount, topProvince } = useMemo(() => {
    const map = new Map<string, AggregatedRegion>();
    let unassigned = 0;

    for (const item of provinceStats) {
      const id = resolveProvinceMapId(item.province);
      if (!id) {
        unassigned += item.total;
        continue;
      }
      const existing = map.get(id);
      if (existing) {
        existing.male += item.male;
        existing.female += item.female;
        existing.total += item.total;
        existing.matchedProvinces.push(item);
      } else {
        const loc = INDONESIA_LOCATIONS.find((l) => l.id === id);
        map.set(id, {
          id,
          displayName: item.province || DISPLAY_NAME_BY_ID[id] || loc?.name || id,
          male: item.male,
          female: item.female,
          total: item.total,
          matchedProvinces: [item],
        });
      }
    }

    let max = 0;
    let top: { name: string; total: number } | null = null;
    map.forEach((v) => {
      if (v.total > max) {
        max = v.total;
        top = { name: v.displayName, total: v.total };
      }
    });

    return {
      byMapId: map,
      maxTotal: Math.max(1, max),
      unassignedTotal: unassigned,
      mappedProvinceCount: map.size,
      topProvince: top as { name: string; total: number } | null,
    };
  }, [provinceStats]);

  const selectedMapId = useMemo(
    () => (selectedProvince ? resolveProvinceMapId(selectedProvince) : null),
    [selectedProvince]
  );

  const palette = useMemo(() => {
    if (theme === 'midnight-astral') {
      return {
        empty: '#1e293b',
        stops: ['#38bdf8', '#34d399', '#fbbf24', '#f43f5e'],
        stroke: 'rgba(203, 213, 225, 0.42)',
        activeStroke: '#fde047',
        hoverStroke: '#ffffff',
        canvasBg: 'bg-[#030a1e] border-sky-400/30',
        controlBg: 'border-sky-400/35 bg-[#091536]/90 text-slate-100 hover:bg-[#0f2354]',
      };
    }
    if (theme === 'emerald-cyber') {
      return {
        empty: '#133129',
        stops: ['#38bdf8', '#34d399', '#fbbf24', '#fb7185'],
        stroke: 'rgba(167, 243, 208, 0.40)',
        activeStroke: '#fde047',
        hoverStroke: '#ffffff',
        canvasBg: 'bg-[#021410] border-emerald-400/30',
        controlBg: 'border-emerald-400/35 bg-[#04241b]/90 text-emerald-50 hover:bg-[#073a2c]',
      };
    }
    if (theme === 'emerald-lumina') {
      return {
        empty: '#d5dde0',
        stops: ['#0ea5e9', '#10b981', '#f59e0b', '#dc2626'],
        stroke: 'rgba(15, 23, 42, 0.38)',
        activeStroke: '#0f172a',
        hoverStroke: '#0f172a',
        canvasBg:
          'bg-[#e8f0f2]/90 border-white/90 shadow-[inset_4px_4px_12px_rgba(15,118,110,0.10),inset_-4px_-4px_12px_rgba(255,255,255,0.90)]',
        controlBg:
          'border-white/95 bg-gradient-to-br from-white to-[#edf5f3] text-slate-800 shadow-[4px_6px_14px_rgba(6,78,59,0.12),inset_2px_2px_4px_rgba(255,255,255,0.95),inset_-2px_-2px_5px_rgba(15,118,110,0.08)] hover:scale-105 active:scale-95',
      };
    }
    return {
      empty: '#d6d0c4',
      stops: ['#0284c7', '#059669', '#d97706', '#dc2626'],
      stroke: 'rgba(15, 23, 42, 0.42)',
      activeStroke: '#0f172a',
      hoverStroke: '#0f172a',
      canvasBg: 'bg-[#e9f0f2] border-[#cbbda0]',
      controlBg: 'border-[#d9ceb4] bg-white/95 text-slate-800 hover:bg-[#fdfaf3]',
    };
  }, [theme]);

  const clampPan = (nx: number, ny: number, z: number) => {
    const vw = BASE_VIEWBOX.w / z;
    const vh = BASE_VIEWBOX.h / z;
    const minX = BASE_VIEWBOX.x;
    const maxX = BASE_VIEWBOX.x + BASE_VIEWBOX.w - vw;
    const minY = BASE_VIEWBOX.y;
    const maxY = BASE_VIEWBOX.y + BASE_VIEWBOX.h - vh;
    return {
      x: Math.min(Math.max(nx, minX), maxX),
      y: Math.min(Math.max(ny, minY), maxY),
    };
  };

  const applyZoom = (nextZoomRaw: number) => {
    const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number(nextZoomRaw.toFixed(2))));
    if (nextZoom === zoom) return;
    if (nextZoom <= 1) {
      setZoom(1);
      setPan({ x: BASE_VIEWBOX.x, y: BASE_VIEWBOX.y });
      return;
    }
    const curW = BASE_VIEWBOX.w / zoom;
    const curH = BASE_VIEWBOX.h / zoom;
    const centerX = pan.x + curW / 2;
    const centerY = pan.y + curH / 2;
    const nextW = BASE_VIEWBOX.w / nextZoom;
    const nextH = BASE_VIEWBOX.h / nextZoom;
    setZoom(nextZoom);
    setPan(clampPan(centerX - nextW / 2, centerY - nextH / 2, nextZoom));
  };

  const handleZoomIn = () => applyZoom(zoom * 1.45);
  const handleZoomOut = () => applyZoom(zoom / 1.45);
  const handleResetZoom = () => {
    setZoom(1);
    setPan({ x: BASE_VIEWBOX.x, y: BASE_VIEWBOX.y });
  };

  const currentViewBox = useMemo(() => {
    const vw = BASE_VIEWBOX.w / zoom;
    const vh = BASE_VIEWBOX.h / zoom;
    return `${pan.x.toFixed(2)} ${pan.y.toFixed(2)} ${vw.toFixed(2)} ${vh.toFixed(2)}`;
  }, [pan, zoom]);

  const getFillColor = (locId: string) => {
    const stat = byMapId.get(locId);
    if (!stat || stat.total <= 0) return palette.empty;
    const ratio = stat.total / maxTotal;
    if (ratio >= 0.75) return palette.stops[3];
    if (ratio >= 0.45) return palette.stops[2];
    if (ratio >= 0.18) return palette.stops[1];
    return palette.stops[0];
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (zoom <= 1) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      active: true,
      moved: false,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startPanX: pan.x,
      startPanY: pan.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      const rawX = e.clientX - rect.left;
      const rawY = e.clientY - rect.top;
      const clampedX = Math.min(Math.max(rawX, 90), Math.max(90, rect.width - 110));
      const clampedY = Math.max(rawY - 14, 48);
      setTooltipPos({ x: clampedX, y: clampedY });
    }

    const drag = dragStateRef.current;
    if (!drag || !drag.active || !containerRef.current) return;

    const dx = e.clientX - drag.startClientX;
    const dy = e.clientY - drag.startClientY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      drag.moved = true;
    }
    if (!drag.moved) return;

    const rect = containerRef.current.getBoundingClientRect();
    const vw = BASE_VIEWBOX.w / zoom;
    const vh = BASE_VIEWBOX.h / zoom;
    const scaleX = vw / Math.max(1, rect.width);
    const scaleY = vh / Math.max(1, rect.height);
    setPan(clampPan(drag.startPanX - dx * scaleX, drag.startPanY - dy * scaleY, zoom));
  };

  const handlePointerUp = () => {
    if (dragStateRef.current?.moved) {
      suppressNextClickRef.current = true;
      window.setTimeout(() => {
        suppressNextClickRef.current = false;
      }, 60);
    }
    dragStateRef.current = null;
  };

  const hoveredInfo = useMemo(() => {
    if (!hoveredLocId) return null;
    const loc = INDONESIA_LOCATIONS.find((l) => l.id === hoveredLocId);
    if (!loc) return null;
    const stat = byMapId.get(hoveredLocId);
    const label = stat?.displayName || DISPLAY_NAME_BY_ID[hoveredLocId] || loc.name;
    return {
      id: hoveredLocId,
      label,
      male: stat?.male || 0,
      female: stat?.female || 0,
      total: stat?.total || 0,
    };
  }, [hoveredLocId, byMapId]);

  const handleLocationClick = (locId: string) => {
    if (suppressNextClickRef.current) return;
    const stat = byMapId.get(locId);
    if (!stat || stat.matchedProvinces.length === 0) return;

    const primaryProvince = [...stat.matchedProvinces].sort((a, b) => b.total - a.total)[0].province;
    if (selectedProvince === primaryProvince || selectedMapId === locId) {
      onSelectProvince(null);
    } else {
      onSelectProvince(primaryProvince);
    }
  };

  return (
    <div className="flex h-full flex-col">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Globe2 className="h-4 w-4 text-[#064e3b]" />
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Peta Sebaran Siswa per Provinsi
            </h3>
            <p className="text-xs text-slate-600">
              <span className="font-mono font-semibold tabular-nums">{mappedProvinceCount}</span> provinsi terdata
              {topProvince ? (
                <>
                  {' '}· Terbanyak:{' '}
                  <span className="font-semibold text-slate-800">{topProvince.name}</span>{' '}
                  <span className="font-mono tabular-nums">({topProvince.total})</span>
                </>
              ) : null}
            </p>
          </div>
        </div>

        {selectedProvince ? (
          <button
            type="button"
            onClick={() => onSelectProvince(null)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#d9ceb4] bg-white px-3 py-1.5 text-xs font-semibold text-[#064e3b] transition-colors hover:bg-[#f6f2e8]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset Pilihan</span>
          </button>
        ) : (
          <span className="text-xs text-slate-600">
            Arahkan kursor atau klik provinsi pada peta
          </span>
        )}
      </div>

      {/* Map Viewport */}
      <div
        ref={containerRef}
        className={`relative flex-1 overflow-hidden rounded-2xl border p-3 transition-colors ${palette.canvasBg}`}
      >
        {/* Zoom In / Zoom Out / Reset Controls */}
        <div className="absolute top-3 right-3 z-20 flex flex-col gap-1.5">
          <button
            type="button"
            onClick={handleZoomIn}
            disabled={zoom >= MAX_ZOOM}
            title="Perbesar Peta (Zoom In)"
            aria-label="Perbesar Peta"
            className={`flex h-8 w-8 items-center justify-center rounded-lg border shadow-sm backdrop-blur-md transition-all disabled:cursor-not-allowed disabled:opacity-45 ${palette.controlBg}`}
          >
            <ZoomIn className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleZoomOut}
            disabled={zoom <= MIN_ZOOM}
            title="Perkecil Peta (Zoom Out)"
            aria-label="Perkecil Peta"
            className={`flex h-8 w-8 items-center justify-center rounded-lg border shadow-sm backdrop-blur-md transition-all disabled:cursor-not-allowed disabled:opacity-45 ${palette.controlBg}`}
          >
            <ZoomOut className="h-4 w-4" />
          </button>
          {zoom > 1 && (
            <button
              type="button"
              onClick={handleResetZoom}
              title="Reset Zoom Peta (1x)"
              aria-label="Reset Zoom Peta"
              className={`flex h-8 w-8 items-center justify-center rounded-lg border font-mono text-[10px] font-bold shadow-sm backdrop-blur-md transition-all ${palette.controlBg}`}
            >
              1x
            </button>
          )}
        </div>

        <svg
          viewBox={currentViewBox}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onMouseLeave={() => setHoveredLocId(null)}
          className={`h-full max-h-[340px] min-h-[220px] w-full select-none ${
            zoom > 1 ? 'cursor-grab active:cursor-grabbing' : ''
          }`}
          role="img"
          aria-label="Grafik Peta Sebaran Siswa Indonesia per Provinsi"
        >
          {INDONESIA_LOCATIONS.map((loc) => {
            const stat = byMapId.get(loc.id);
            const hasStudents = Boolean(stat && stat.total > 0);
            const isSelected = selectedMapId === loc.id;
            const isHovered = hoveredLocId === loc.id;
            const baseStroke = (isSelected ? 2.1 : isHovered ? 1.45 : 0.72) / Math.sqrt(zoom);

            return (
              <path
                key={loc.id}
                d={loc.path}
                fill={getFillColor(loc.id)}
                stroke={
                  isSelected
                    ? palette.activeStroke
                    : isHovered
                    ? palette.hoverStroke
                    : palette.stroke
                }
                strokeWidth={baseStroke}
                strokeLinejoin="round"
                onMouseEnter={() => setHoveredLocId(loc.id)}
                onClick={() => handleLocationClick(loc.id)}
                className={`transition-colors duration-150 ${
                  hasStudents ? 'cursor-pointer' : zoom > 1 ? 'cursor-grab' : 'cursor-default'
                }`}
                style={{
                  filter: isSelected
                    ? 'drop-shadow(0 0 6px rgba(250, 204, 21, 0.75))'
                    : isHovered && hasStudents
                    ? 'brightness(1.12)'
                    : undefined,
                }}
              />
            );
          })}
        </svg>

        {/* Interactive Hover Tooltip */}
        {hoveredInfo && (
          <div
            className={`pointer-events-none absolute z-30 -translate-x-1/2 -translate-y-full rounded-xl border px-3 py-2 text-xs shadow-xl backdrop-blur-md ${
              theme === 'midnight-astral'
                ? 'border-sky-400/40 bg-[#091536]/95 text-slate-100'
                : theme === 'emerald-cyber'
                ? 'border-emerald-400/40 bg-[#04241b]/95 text-emerald-50'
                : 'border-[#d9ceb4] bg-[#fdfaf3]/95 text-slate-900'
            }`}
            style={{
              left: `${tooltipPos.x}px`,
              top: `${tooltipPos.y}px`,
            }}
          >
            <p className="font-bold whitespace-nowrap">{hoveredInfo.label}</p>
            {hoveredInfo.total > 0 ? (
              <>
                <p className="mt-0.5 font-mono whitespace-nowrap opacity-90 tabular-nums">
                  Total:{' '}
                  <span
                    className={`font-bold ${
                      theme === 'midnight-astral'
                        ? 'text-sky-300'
                        : theme === 'emerald-cyber'
                        ? 'text-emerald-300'
                        : 'text-[#064e3b]'
                    }`}
                  >
                    {hoveredInfo.total}
                  </span>{' '}
                  siswa · L {hoveredInfo.male} / P {hoveredInfo.female}
                </p>
                <p className="mt-0.5 text-[10px] whitespace-nowrap opacity-75">
                  Klik untuk rincian kabupaten/kota
                </p>
              </>
            ) : (
              <p className="mt-0.5 whitespace-nowrap opacity-75">0 siswa aktif</p>
            )}
          </div>
        )}
      </div>

      {/* Choropleth Legend */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
        <div className="flex items-center gap-1.5">
          <span>0</span>
          <span
            className="inline-block h-2.5 w-4 rounded-sm border border-black/10"
            style={{ backgroundColor: palette.empty }}
            title="0 siswa"
          />
          {palette.stops.map((color, idx) => (
            <span
              key={color}
              className="inline-block h-2.5 w-4 rounded-sm border border-black/10"
              style={{ backgroundColor: color }}
              title={`Tingkat kepadatan ${idx + 1}`}
            />
          ))}
          <span className="font-mono tabular-nums">Tertinggi ({maxTotal})</span>
        </div>

        {unassignedTotal > 0 && (
          <span className="font-mono tabular-nums">
            Belum diisi provinsi: {unassignedTotal} siswa
          </span>
        )}
      </div>
    </div>
  );
};
