import React, { useRef } from 'react';
import type {
  Enrollment,
  IjazahFieldConfig,
  IjazahTemplateConfig,
  SchoolSettings,
  Student,
} from '../types';
import {
  getIjazahFontCss,
  IJAZAH_FIELD_ORDER,
  IJAZAH_PREPRINTED_FIELD_IDS,
  resolveIjazahText,
} from '../utils/ijazah';

interface IjazahSheetProps {
  student: Student;
  enrollment?: Enrollment;
  settings: SchoolSettings;
  config: IjazahTemplateConfig;
  lulusDateOverride?: string;
  interactive?: boolean;
  previewScale?: number;
  selectedFieldId?: string | null;
  onSelectField?: (fieldId: string) => void;
  onMoveField?: (fieldId: string, xMm: number, yMm: number) => void;
}

const BIODATA_VAL_IDS = new Set([
  'val_name',
  'val_ttl',
  'val_parent',
  'val_nis',
  'val_nisn',
]);

const GarudaEmblemSvg: React.FC<{ sizeMm: number }> = ({ sizeMm }) => (
  <svg
    viewBox="0 0 120 120"
    style={{ width: `${sizeMm}mm`, height: `${sizeMm}mm` }}
    aria-hidden="true"
  >
    <defs>
      <linearGradient id="garudaGold" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#e6c35c" />
        <stop offset="45%" stopColor="#c5972c" />
        <stop offset="100%" stopColor="#8c6414" />
      </linearGradient>
      <linearGradient id="garudaGoldLight" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stopColor="#f4dc8c" />
        <stop offset="100%" stopColor="#b3841f" />
      </linearGradient>
    </defs>
    {/* Outer Halo / Crown */}
    <path
      d="M60 12 C56 12, 53 16, 53 20 C53 24, 56 27, 60 27 C64 27, 67 24, 67 20 C67 16, 64 12, 60 12 Z"
      fill="url(#garudaGold)"
    />
    {/* Left & Right Wings (17 feathers style silhouette) */}
    <path
      d="M48 34 C34 22, 16 20, 8 26 C14 31, 20 33, 28 34 C16 35, 10 38, 8 42 C16 44, 24 44, 32 43 C19 46, 13 49, 12 53 C21 54, 29 52, 36 50 C25 55, 19 59, 19 63 C28 63, 36 59, 43 56 L48 44 Z"
      fill="url(#garudaGold)"
      stroke="#7b560e"
      strokeWidth="0.7"
    />
    <path
      d="M72 34 C86 22, 104 20, 112 26 C106 31, 100 33, 92 34 C104 35, 110 38, 112 42 C104 44, 96 44, 88 43 C101 46, 107 49, 108 53 C99 54, 91 52, 84 50 C95 55, 101 59, 101 63 C92 63, 84 59, 77 56 L72 44 Z"
      fill="url(#garudaGold)"
      stroke="#7b560e"
      strokeWidth="0.7"
    />
    {/* Neck & Head */}
    <path
      d="M55 24 C53 21, 56 17, 61 17 C65 17, 68 20, 66 23 C65 25, 65 28, 66 31 L54 31 Z"
      fill="url(#garudaGoldLight)"
      stroke="#7b560e"
      strokeWidth="0.7"
    />
    {/* Tail Feathers */}
    <path
      d="M50 74 L44 96 L52 93 L54 102 L60 96 L66 102 L68 93 L76 96 L70 74 Z"
      fill="url(#garudaGold)"
      stroke="#7b560e"
      strokeWidth="0.7"
    />
    {/* Feet & Ribbon Scroll */}
    <path
      d="M46 80 L40 89 M74 80 L80 89"
      stroke="#8c6414"
      strokeWidth="2.5"
      strokeLinecap="round"
    />
    <path
      d="M32 88 Q60 97 88 88 L85 95 Q60 104 35 95 Z"
      fill="url(#garudaGoldLight)"
      stroke="#7b560e"
      strokeWidth="0.8"
    />
    {/* Central Shield */}
    <path
      d="M44 36 H76 V56 C76 69 68 77 60 81 C52 77 44 69 44 56 Z"
      fill="#fdf8e6"
      stroke="#8c6414"
      strokeWidth="2"
    />
    <line x1="60" y1="36" x2="60" y2="81" stroke="#8c6414" strokeWidth="1.2" />
    <line x1="44" y1="54" x2="76" y2="54" stroke="#8c6414" strokeWidth="1.8" />
    {/* Center Star */}
    <polygon
      points="60,46 62.5,51.5 68,52 63.8,55.8 65,61.5 60,58.5 55,61.5 56.2,55.8 52,52 57.5,51.5"
      fill="#c5972c"
      stroke="#7b560e"
      strokeWidth="0.6"
    />
  </svg>
);

const OrnateCertificateFrame: React.FC = () => (
  <svg
    className="pointer-events-none absolute inset-0 h-full w-full"
    viewBox="0 0 210 297"
    preserveAspectRatio="none"
    aria-hidden="true"
  >
    <defs>
      <pattern id="ijazahTileTop" width="12" height="10" patternUnits="userSpaceOnUse">
        <path
          d="M0 10 L6 2 L12 10 Z"
          fill="#d9be72"
          fillOpacity="0.45"
          stroke="#9e7a22"
          strokeWidth="0.3"
        />
        <circle cx="6" cy="6.2" r="2.2" fill="#0f7a43" fillOpacity="0.55" stroke="#c79e33" strokeWidth="0.3" />
        <circle cx="0" cy="5" r="1.2" fill="#c79e33" fillOpacity="0.7" />
        <circle cx="12" cy="5" r="1.2" fill="#c79e33" fillOpacity="0.7" />
      </pattern>
      <pattern id="ijazahTileSide" width="10" height="12" patternUnits="userSpaceOnUse">
        <path
          d="M10 0 L2 6 L10 12 Z"
          fill="#d9be72"
          fillOpacity="0.45"
          stroke="#9e7a22"
          strokeWidth="0.3"
        />
        <circle cx="6.2" cy="6" r="2.2" fill="#0f7a43" fillOpacity="0.55" stroke="#c79e33" strokeWidth="0.3" />
        <circle cx="5" cy="0" r="1.2" fill="#c79e33" fillOpacity="0.7" />
        <circle cx="5" cy="12" r="1.2" fill="#c79e33" fillOpacity="0.7" />
      </pattern>
    </defs>

    {/* Outer cream tint border band */}
    <rect x="6" y="6" width="198" height="285" fill="none" stroke="#b58d28" strokeWidth="0.7" />
    <rect x="7.5" y="7.5" width="195" height="282" fill="none" stroke="#0b6b3a" strokeWidth="0.45" />

    {/* Top & Bottom ornamental pattern bands */}
    <rect x="16" y="7.5" width="178" height="10" fill="url(#ijazahTileTop)" />
    <rect x="16" y="279.5" width="178" height="10" fill="url(#ijazahTileTop)" />

    {/* Left & Right ornamental pattern bands */}
    <rect x="7.5" y="17.5" width="10" height="262" fill="url(#ijazahTileSide)" />
    <rect x="192.5" y="17.5" width="10" height="262" fill="url(#ijazahTileSide)" />

    {/* Inner double border frames */}
    <rect x="17.5" y="17.5" width="175" height="262" fill="none" stroke="#0b6b3a" strokeWidth="0.55" />
    <rect x="19" y="19" width="172" height="259" fill="none" stroke="#b58d28" strokeWidth="0.65" />
    <rect x="20.4" y="20.4" width="169.2" height="256.2" fill="none" stroke="#d4af37" strokeWidth="0.3" />

    {/* 4 Corner Rosette Medallions */}
    {[
      [12.5, 12.5],
      [197.5, 12.5],
      [12.5, 284.5],
      [197.5, 284.5],
    ].map(([cx, cy], idx) => (
      <g key={idx}>
        <circle cx={cx} cy={cy} r="5.2" fill="#0f7a43" stroke="#b58d28" strokeWidth="0.6" />
        <circle cx={cx} cy={cy} r="3.1" fill="#e7cb77" stroke="#8a6513" strokeWidth="0.4" />
        <circle cx={cx} cy={cy} r="1.2" fill="#0b6b3a" />
      </g>
    ))}
  </svg>
);

const WatermarkLayer: React.FC<{ logoSrc?: string }> = ({ logoSrc }) => (
  <div className="pointer-events-none absolute inset-[21mm] overflow-hidden" aria-hidden="true">
    <svg className="h-full w-full" viewBox="0 0 168 255" preserveAspectRatio="none">
      <defs>
        <pattern id="muadalahMicroText" width="56" height="9" patternUnits="userSpaceOnUse">
          <text
            x="0"
            y="6"
            fontSize="2.35"
            fontWeight="700"
            letterSpacing="0.25"
            fill="#b79b4b"
            fillOpacity="0.16"
            fontFamily="Plus Jakarta Sans, sans-serif"
          >
            SATUAN PENDIDIKAN MUADALAH
          </text>
        </pattern>
      </defs>
      <rect x="0" y="0" width="168" height="255" fill="url(#muadalahMicroText)" />
    </svg>

    {/* Centered Faint Logo / Calligraphic Arch Watermark */}
    <div className="absolute inset-0 flex items-center justify-center">
      {logoSrc ? (
        <img
          src={logoSrc}
          alt=""
          className="h-[88mm] w-[88mm] object-contain opacity-[0.11] grayscale"
        />
      ) : (
        <svg viewBox="0 0 140 160" className="h-[96mm] w-[86mm] opacity-[0.11]">
          <path
            d="M25 142 V64 C25 32 50 14 70 10 C90 14 115 32 115 64 V142"
            fill="none"
            stroke="#334155"
            strokeWidth="7"
          />
          <path
            d="M42 135 V70 C42 48 56 35 70 30 C84 35 98 48 98 70 V135"
            fill="none"
            stroke="#334155"
            strokeWidth="4.5"
          />
          <line x1="32" y1="92" x2="108" y2="92" stroke="#334155" strokeWidth="5" />
          <line x1="38" y1="112" x2="102" y2="112" stroke="#334155" strokeWidth="5" />
          <circle cx="70" cy="60" r="10" fill="none" stroke="#334155" strokeWidth="4" />
        </svg>
      )}
    </div>
  </div>
);

export const IjazahSheet: React.FC<IjazahSheetProps> = ({
  student,
  enrollment,
  settings,
  config,
  lulusDateOverride,
  interactive = false,
  previewScale = 1,
  selectedFieldId,
  onSelectField,
  onMoveField,
}) => {
  const sheetRef = useRef<HTMLDivElement | null>(null);

  const handleFieldPointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    field: IjazahFieldConfig
  ) => {
    if (!interactive) return;
    e.stopPropagation();
    onSelectField?.(field.id);
    if (!onMoveField) return;

    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const startXMm = field.xMm;
    const startYMm = field.yMm;
    const rectWidthPx = sheetRef.current?.getBoundingClientRect().width || 210 * 3.7795 * previewScale;
    const pxPerMm = rectWidthPx / 210;

    const onMove = (ev: PointerEvent) => {
      const dxMm = (ev.clientX - startClientX) / pxPerMm;
      const dyMm = (ev.clientY - startClientY) / pxPerMm;
      const nextX = Math.round(Math.max(0, Math.min(200, startXMm + dxMm)) * 2) / 2;
      const nextY = Math.round(Math.max(0, Math.min(290, startYMm + dyMm)) * 2) / 2;
      onMoveField(field.id, nextX, nextY);
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const orderedFields = IJAZAH_FIELD_ORDER.map((id) => config.fields[id]).filter(Boolean);

  return (
    <div
      ref={sheetRef}
      data-paper-sheet="true"
      onClick={() => interactive && onSelectField?.('')}
      className="relative bg-white text-slate-950 select-none"
      style={{
        width: '210mm',
        height: '297mm',
        overflow: 'hidden',
        boxSizing: 'border-box',
      }}
    >
      {config.showWatermark && !config.blankoOnly && (
        <WatermarkLayer logoSrc={settings.LOGO_FILE_ID} />
      )}

      {config.showBorder && !config.blankoOnly && <OrnateCertificateFrame />}

      {config.showEmblem && !config.blankoOnly && (
        <div
          className="pointer-events-none absolute left-1/2 -translate-x-1/2"
          style={{ top: `${config.emblemYMm}mm` }}
        >
          <GarudaEmblemSvg sizeMm={config.emblemSizeMm} />
        </div>
      )}

      {/* Photo & Fingerprint Box */}
      {config.showPhotoBox && !config.blankoOnly && (
        <div
          className="absolute flex flex-col items-center justify-center overflow-hidden border border-slate-400 bg-white/80 text-center"
          style={{
            left: `${config.photoBoxXMm}mm`,
            top: `${config.photoBoxYMm}mm`,
            width: '28mm',
            height: '37mm',
            fontFamily: getIjazahFontCss('sans'),
          }}
        >
          {config.showStudentPhoto && student.PHOTO ? (
            <img
              src={student.PHOTO}
              alt={student.NAME}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="px-1.5 text-[7.5pt] leading-[1.35] text-slate-600">
              <div>Pasfoto 3x4</div>
              <div>hitam putih atau</div>
              <div>berwarna</div>
              <div className="my-1 border-t border-slate-300" />
              <div>cap tiga jari</div>
              <div>tangan kiri</div>
              <div>pemilik</div>
              <div>ijazah</div>
            </div>
          )}
        </div>
      )}

      {/* Text Fields */}
      {orderedFields.map((field) => {
        if (field.visible === false) return null;
        if (config.blankoOnly && IJAZAH_PREPRINTED_FIELD_IDS.has(field.id)) return null;

        const isSelected = interactive && selectedFieldId === field.id;
        const resolved = resolveIjazahText(field.text, {
          student,
          enrollment,
          settings,
          lulusDateOverride,
        });
        const isBioVal = BIODATA_VAL_IDS.has(field.id);
        const lineHeightFactor = 1.25;

        return (
          <React.Fragment key={field.id}>
            {isBioVal && config.showUnderlines && !config.blankoOnly && (
              <>
                <span
                  className="pointer-events-none absolute"
                  style={{
                    left: `${Math.max(0, field.xMm - 4)}mm`,
                    top: `${field.yMm}mm`,
                    fontSize: `${field.fontSizePt}pt`,
                    fontFamily: getIjazahFontCss(field.fontFamily),
                    color: '#111827',
                    lineHeight: lineHeightFactor,
                  }}
                >
                  :
                </span>
                <div
                  className="pointer-events-none absolute border-b border-slate-700"
                  style={{
                    left: `${field.xMm}mm`,
                    top: `${field.yMm + Math.max(4.4, field.fontSizePt * 0.44)}mm`,
                    width: `${field.widthMm}mm`,
                  }}
                />
              </>
            )}

            <div
              onPointerDown={(e) => handleFieldPointerDown(e, field)}
              style={{
                position: 'absolute',
                left: `${field.xMm}mm`,
                top: `${field.yMm}mm`,
                width: `${field.widthMm}mm`,
                textAlign: field.align,
                fontSize: `${field.fontSizePt}pt`,
                fontFamily: getIjazahFontCss(field.fontFamily),
                fontWeight:
                  field.fontWeight === 'bold'
                    ? 700
                    : field.fontWeight === 'semibold'
                      ? 600
                      : 400,
                fontStyle: field.italic ? 'italic' : 'normal',
                color: field.color || '#111827',
                lineHeight: lineHeightFactor,
                whiteSpace: 'pre-wrap',
                cursor: interactive ? 'move' : 'default',
                outline: isSelected
                  ? '1.5px dashed #064e3b'
                  : interactive
                    ? '1px dashed transparent'
                    : 'none',
                backgroundColor: isSelected ? 'rgba(6, 78, 59, 0.06)' : 'transparent',
                padding: '0.3mm 0.8mm',
                borderRadius: '1mm',
                zIndex: isSelected ? 20 : 10,
              }}
              className={interactive ? 'hover:outline hover:outline-1 hover:outline-amber-500/70' : ''}
              title={interactive ? `${field.label} (Klik & seret untuk menggeser)` : undefined}
            >
              {resolved || (interactive ? `[${field.label}]` : '')}
            </div>
          </React.Fragment>
        );
      })}
    </div>
  );
};
