import type {
  Enrollment,
  IjazahFieldConfig,
  IjazahFontFamily,
  IjazahTemplateConfig,
  SchoolSettings,
  Student,
} from '../types';
import { normalizeDateToISO } from './date';

export const IJAZAH_FONT_OPTIONS: Array<{
  id: IjazahFontFamily;
  label: string;
  cssFamily: string;
}> = [
  { id: 'sans', label: 'Plus Jakarta Sans (Modern)', cssFamily: '"Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif' },
  { id: 'arial', label: 'Arial / Helvetica', cssFamily: 'Arial, Helvetica, sans-serif' },
  { id: 'times', label: 'Times New Roman (Resmi)', cssFamily: '"Times New Roman", Times, serif' },
  { id: 'georgia', label: 'Georgia (Klasik)', cssFamily: 'Georgia, serif' },
  { id: 'garamond', label: 'Cormorant Garamond', cssFamily: '"Cormorant Garamond", Garamond, Georgia, serif' },
  { id: 'playfair', label: 'Playfair Display', cssFamily: '"Playfair Display", Georgia, serif' },
  { id: 'mono', label: 'JetBrains Mono', cssFamily: '"JetBrains Mono", ui-monospace, monospace' },
  { id: 'arabic', label: 'Amiri (Arab)', cssFamily: '"Amiri", "Traditional Arabic", serif' },
];

export function getIjazahFontCss(family: IjazahFontFamily | undefined): string {
  return (
    IJAZAH_FONT_OPTIONS.find((opt) => opt.id === family)?.cssFamily ||
    '"Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif'
  );
}

const INDONESIAN_MONTHS = [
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

export function formatIndonesianLongDate(raw: string | undefined | null): string {
  const iso = normalizeDateToISO(raw || '');
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map((n) => Number(n));
  if (!y || !m || !d) return String(raw || '');
  return `${d} ${INDONESIAN_MONTHS[m - 1] || ''} ${y}`;
}

export function resolveStudentParentLine(student: Student): string {
  if (student.FATHER_NAME?.trim()) return student.FATHER_NAME.trim();
  if (student.PARENT_NAME?.trim()) return student.PARENT_NAME.trim();
  if (student.WALI_NAME?.trim()) return student.WALI_NAME.trim();
  if (student.MOTHER_NAME?.trim()) return student.MOTHER_NAME.trim();
  return '-';
}

export const IJAZAH_FIELD_ORDER = [
  'header1',
  'header2',
  'header3',
  'statisticLine',
  'npsnLine',
  'title',
  'diplomaNumber',
  'intro',
  'label_name',
  'val_name',
  'label_ttl',
  'val_ttl',
  'label_parent',
  'val_parent',
  'label_nis',
  'val_nis',
  'label_nisn',
  'val_nisn',
  'statement',
  'lulusTitle',
  'cityDate',
  'leftRole1',
  'leftRole2',
  'leftRole3',
  'leftSigner',
  'rightRole1',
  'rightRole2',
  'rightRole3',
  'rightSigner',
] as const;

export const IJAZAH_PREPRINTED_FIELD_IDS = new Set([
  'header1',
  'header2',
  'header3',
  'title',
  'intro',
  'label_name',
  'label_ttl',
  'label_parent',
  'label_nis',
  'label_nisn',
  'statement',
  'lulusTitle',
  'leftRole1',
  'leftRole2',
  'leftRole3',
  'rightRole1',
  'rightRole2',
  'rightRole3',
]);

export function createDefaultIjazahConfig(_settings?: Partial<SchoolSettings>): IjazahTemplateConfig {
  const fields: Record<string, IjazahFieldConfig> = {
    header1: {
      id: 'header1',
      label: 'Judul Lembaga 1',
      text: 'SATUAN PENDIDIKAN MUADALAH',
      xMm: 22,
      yMm: 57,
      widthMm: 166,
      align: 'center',
      fontSizePt: 13.5,
      fontFamily: 'sans',
      fontWeight: 'bold',
      color: '#111827',
      visible: true,
    },
    header2: {
      id: 'header2',
      label: 'Judul Lembaga 2',
      text: "KULLIYATUL MU'ALLIMIN AL-ISLAMIYAH",
      xMm: 22,
      yMm: 63.5,
      widthMm: 166,
      align: 'center',
      fontSizePt: 13.5,
      fontFamily: 'sans',
      fontWeight: 'bold',
      color: '#111827',
      visible: true,
    },
    header3: {
      id: 'header3',
      label: 'Nama Pondok / Madrasah',
      text: 'PONDOK TAHFIDZ AL IHSAN WAT TAQWA KEBUMEN',
      xMm: 20,
      yMm: 70,
      widthMm: 170,
      align: 'center',
      fontSizePt: 12.5,
      fontFamily: 'sans',
      fontWeight: 'bold',
      color: '#111827',
      visible: true,
    },
    statisticLine: {
      id: 'statisticLine',
      label: 'Nomor Statistik SPM',
      text: 'Nomor Statistik SPM: {{STATISTIC_NUMBER}}',
      xMm: 25,
      yMm: 78.5,
      widthMm: 160,
      align: 'center',
      fontSizePt: 10.5,
      fontFamily: 'sans',
      fontWeight: 'semibold',
      color: '#1f2937',
      visible: true,
    },
    npsnLine: {
      id: 'npsnLine',
      label: 'NPSN',
      text: 'Nomor Pokok Sekolah Nasional: {{NPSN}}',
      xMm: 25,
      yMm: 84,
      widthMm: 160,
      align: 'center',
      fontSizePt: 10.5,
      fontFamily: 'sans',
      fontWeight: 'semibold',
      color: '#1f2937',
      visible: true,
    },
    title: {
      id: 'title',
      label: 'Judul IJAZAH',
      text: 'IJAZAH',
      xMm: 25,
      yMm: 93,
      widthMm: 160,
      align: 'center',
      fontSizePt: 27,
      fontFamily: 'times',
      fontWeight: 'bold',
      color: '#0b8a45',
      visible: true,
    },
    diplomaNumber: {
      id: 'diplomaNumber',
      label: 'Nomor Ijazah',
      text: 'Nomor: {{DIPLOMA_NUMBER}}',
      xMm: 25,
      yMm: 105.5,
      widthMm: 160,
      align: 'center',
      fontSizePt: 10.5,
      fontFamily: 'sans',
      fontWeight: 'semibold',
      color: '#111827',
      visible: true,
    },
    intro: {
      id: 'intro',
      label: 'Kalimat Pembuka',
      text: 'Diberikan kepada :',
      xMm: 28,
      yMm: 114,
      widthMm: 75,
      align: 'left',
      fontSizePt: 10.5,
      fontFamily: 'sans',
      fontWeight: 'normal',
      color: '#111827',
      visible: true,
    },
    label_name: {
      id: 'label_name',
      label: 'Label Nama',
      text: 'Nama',
      xMm: 34,
      yMm: 122,
      widthMm: 56,
      align: 'left',
      fontSizePt: 10.5,
      fontFamily: 'sans',
      fontWeight: 'normal',
      color: '#111827',
      visible: true,
    },
    val_name: {
      id: 'val_name',
      label: 'Isi Nama Santri',
      text: '{{STUDENT_NAME}}',
      xMm: 94,
      yMm: 122,
      widthMm: 84,
      align: 'left',
      fontSizePt: 10.5,
      fontFamily: 'sans',
      fontWeight: 'bold',
      color: '#0f172a',
      visible: true,
    },
    label_ttl: {
      id: 'label_ttl',
      label: 'Label Tempat & Tgl Lahir',
      text: 'Tempat dan Tanggal Lahir',
      xMm: 34,
      yMm: 130,
      widthMm: 56,
      align: 'left',
      fontSizePt: 10.5,
      fontFamily: 'sans',
      fontWeight: 'normal',
      color: '#111827',
      visible: true,
    },
    val_ttl: {
      id: 'val_ttl',
      label: 'Isi Tempat & Tgl Lahir',
      text: '{{TTL}}',
      xMm: 94,
      yMm: 130,
      widthMm: 84,
      align: 'left',
      fontSizePt: 10.5,
      fontFamily: 'sans',
      fontWeight: 'semibold',
      color: '#0f172a',
      visible: true,
    },
    label_parent: {
      id: 'label_parent',
      label: 'Label Orang Tua/Wali',
      text: 'Nama Orang Tua/Wali',
      xMm: 34,
      yMm: 138,
      widthMm: 56,
      align: 'left',
      fontSizePt: 10.5,
      fontFamily: 'sans',
      fontWeight: 'normal',
      color: '#111827',
      visible: true,
    },
    val_parent: {
      id: 'val_parent',
      label: 'Isi Nama Orang Tua/Wali',
      text: '{{PARENT_NAME}}',
      xMm: 94,
      yMm: 138,
      widthMm: 84,
      align: 'left',
      fontSizePt: 10.5,
      fontFamily: 'sans',
      fontWeight: 'semibold',
      color: '#0f172a',
      visible: true,
    },
    label_nis: {
      id: 'label_nis',
      label: 'Label NIS',
      text: 'Nomor Induk Santri',
      xMm: 34,
      yMm: 146,
      widthMm: 56,
      align: 'left',
      fontSizePt: 10.5,
      fontFamily: 'sans',
      fontWeight: 'normal',
      color: '#111827',
      visible: true,
    },
    val_nis: {
      id: 'val_nis',
      label: 'Isi Nomor Induk Santri',
      text: '{{NIS}}',
      xMm: 94,
      yMm: 146,
      widthMm: 84,
      align: 'left',
      fontSizePt: 10.5,
      fontFamily: 'sans',
      fontWeight: 'semibold',
      color: '#0f172a',
      visible: true,
    },
    label_nisn: {
      id: 'label_nisn',
      label: 'Label NISN',
      text: 'Nomor Induk Siswa Nasional',
      xMm: 34,
      yMm: 154,
      widthMm: 56,
      align: 'left',
      fontSizePt: 10.5,
      fontFamily: 'sans',
      fontWeight: 'normal',
      color: '#111827',
      visible: true,
    },
    val_nisn: {
      id: 'val_nisn',
      label: 'Isi NISN',
      text: '{{NISN}}',
      xMm: 94,
      yMm: 154,
      widthMm: 84,
      align: 'left',
      fontSizePt: 10.5,
      fontFamily: 'sans',
      fontWeight: 'semibold',
      color: '#0f172a',
      visible: true,
    },
    statement: {
      id: 'statement',
      label: 'Kalimat Penutup',
      text: 'telah dinyatakan',
      xMm: 28,
      yMm: 164,
      widthMm: 70,
      align: 'left',
      fontSizePt: 10.5,
      fontFamily: 'sans',
      fontWeight: 'normal',
      color: '#111827',
      visible: true,
    },
    lulusTitle: {
      id: 'lulusTitle',
      label: 'Teks LULUS',
      text: 'LULUS',
      xMm: 25,
      yMm: 174,
      widthMm: 160,
      align: 'center',
      fontSizePt: 20,
      fontFamily: 'sans',
      fontWeight: 'bold',
      color: '#111827',
      visible: true,
    },
    cityDate: {
      id: 'cityDate',
      label: 'Kota & Tanggal Lulus',
      text: '{{CITY}}, {{LULUS_DATE}}',
      xMm: 112,
      yMm: 203,
      widthMm: 70,
      align: 'left',
      fontSizePt: 10.5,
      fontFamily: 'sans',
      fontWeight: 'normal',
      color: '#111827',
      visible: true,
    },
    leftRole1: {
      id: 'leftRole1',
      label: 'Jabatan Kiri (Baris 1)',
      text: 'Pimpinan',
      xMm: 24,
      yMm: 217,
      widthMm: 62,
      align: 'center',
      fontSizePt: 10,
      fontFamily: 'sans',
      fontWeight: 'semibold',
      color: '#111827',
      visible: true,
    },
    leftRole2: {
      id: 'leftRole2',
      label: 'Jabatan Kiri (Baris 2)',
      text: 'Pondok Tahfidz Al Ihsan',
      xMm: 24,
      yMm: 222.5,
      widthMm: 62,
      align: 'center',
      fontSizePt: 10,
      fontFamily: 'sans',
      fontWeight: 'semibold',
      color: '#111827',
      visible: true,
    },
    leftRole3: {
      id: 'leftRole3',
      label: 'Jabatan Kiri (Baris 3)',
      text: 'Wat Taqwa Kebumen',
      xMm: 24,
      yMm: 228,
      widthMm: 62,
      align: 'center',
      fontSizePt: 10,
      fontFamily: 'sans',
      fontWeight: 'semibold',
      color: '#111827',
      visible: true,
    },
    leftSigner: {
      id: 'leftSigner',
      label: 'Nama Pimpinan (Kiri)',
      text: '{{SHEIKH_NAME}}',
      xMm: 24,
      yMm: 251,
      widthMm: 62,
      align: 'center',
      fontSizePt: 10.5,
      fontFamily: 'sans',
      fontWeight: 'bold',
      color: '#111827',
      visible: true,
    },
    rightRole1: {
      id: 'rightRole1',
      label: 'Jabatan Kanan (Baris 1)',
      text: 'Direktur KMI',
      xMm: 124,
      yMm: 217,
      widthMm: 62,
      align: 'center',
      fontSizePt: 10,
      fontFamily: 'sans',
      fontWeight: 'semibold',
      color: '#111827',
      visible: true,
    },
    rightRole2: {
      id: 'rightRole2',
      label: 'Jabatan Kanan (Baris 2)',
      text: 'Pondok Tahfidz Al Ihsan',
      xMm: 124,
      yMm: 222.5,
      widthMm: 62,
      align: 'center',
      fontSizePt: 10,
      fontFamily: 'sans',
      fontWeight: 'semibold',
      color: '#111827',
      visible: true,
    },
    rightRole3: {
      id: 'rightRole3',
      label: 'Jabatan Kanan (Baris 3)',
      text: 'Wat Taqwa Kebumen',
      xMm: 124,
      yMm: 228,
      widthMm: 62,
      align: 'center',
      fontSizePt: 10,
      fontFamily: 'sans',
      fontWeight: 'semibold',
      color: '#111827',
      visible: true,
    },
    rightSigner: {
      id: 'rightSigner',
      label: 'Nama Direktur KMI (Kanan)',
      text: '{{PRINCIPAL_NAME}}',
      xMm: 124,
      yMm: 251,
      widthMm: 62,
      align: 'center',
      fontSizePt: 10.5,
      fontFamily: 'sans',
      fontWeight: 'bold',
      color: '#111827',
      visible: true,
    },
  };

  return {
    showBorder: true,
    showWatermark: true,
    showEmblem: true,
    showPhotoBox: true,
    showStudentPhoto: false,
    showUnderlines: true,
    blankoOnly: false,
    emblemYMm: 31,
    emblemSizeMm: 22,
    photoBoxXMm: 91,
    photoBoxYMm: 216,
    fields,
  };
}

export function normalizeIjazahConfig(
  raw: Partial<IjazahTemplateConfig> | undefined | null,
  settings?: Partial<SchoolSettings>
): IjazahTemplateConfig {
  const def = createDefaultIjazahConfig(settings);
  if (!raw || typeof raw !== 'object') return def;

  const mergedFields: Record<string, IjazahFieldConfig> = {};
  for (const key of Object.keys(def.fields)) {
    const base = def.fields[key];
    const incoming = raw.fields && typeof raw.fields === 'object' ? raw.fields[key] : undefined;
    mergedFields[key] = incoming
      ? {
          id: key,
          label: String(incoming.label || base.label).slice(0, 80),
          text: incoming.text !== undefined ? String(incoming.text).slice(0, 240) : base.text,
          xMm: Number.isFinite(Number(incoming.xMm)) ? Number(incoming.xMm) : base.xMm,
          yMm: Number.isFinite(Number(incoming.yMm)) ? Number(incoming.yMm) : base.yMm,
          widthMm: Number.isFinite(Number(incoming.widthMm)) ? Math.max(10, Number(incoming.widthMm)) : base.widthMm,
          align: incoming.align === 'center' || incoming.align === 'right' ? incoming.align : incoming.align === 'left' ? 'left' : base.align,
          fontSizePt: Number.isFinite(Number(incoming.fontSizePt)) ? Math.max(5, Math.min(48, Number(incoming.fontSizePt))) : base.fontSizePt,
          fontFamily: IJAZAH_FONT_OPTIONS.some((o) => o.id === incoming.fontFamily)
            ? incoming.fontFamily
            : base.fontFamily,
          fontWeight:
            incoming.fontWeight === 'bold' || incoming.fontWeight === 'semibold' || incoming.fontWeight === 'normal'
              ? incoming.fontWeight
              : base.fontWeight,
          italic: Boolean(incoming.italic),
          color: typeof incoming.color === 'string' && incoming.color.trim() ? incoming.color.trim().slice(0, 30) : base.color,
          visible: incoming.visible !== false,
        }
      : base;
  }

  return {
    showBorder: raw.showBorder !== false,
    showWatermark: raw.showWatermark !== false,
    showEmblem: raw.showEmblem !== false,
    showPhotoBox: raw.showPhotoBox !== false,
    showStudentPhoto: Boolean(raw.showStudentPhoto),
    showUnderlines: raw.showUnderlines !== false,
    blankoOnly: Boolean(raw.blankoOnly),
    emblemYMm: Number.isFinite(Number(raw.emblemYMm)) ? Number(raw.emblemYMm) : def.emblemYMm,
    emblemSizeMm: Number.isFinite(Number(raw.emblemSizeMm)) ? Math.max(10, Math.min(45, Number(raw.emblemSizeMm))) : def.emblemSizeMm,
    photoBoxXMm: Number.isFinite(Number(raw.photoBoxXMm)) ? Number(raw.photoBoxXMm) : def.photoBoxXMm,
    photoBoxYMm: Number.isFinite(Number(raw.photoBoxYMm)) ? Number(raw.photoBoxYMm) : def.photoBoxYMm,
    fields: mergedFields,
  };
}

export function resolveIjazahText(
  templateText: string | undefined,
  ctx: {
    student: Student;
    enrollment?: Enrollment;
    settings: SchoolSettings;
    lulusDateOverride?: string;
  }
): string {
  const { student, enrollment, settings, lulusDateOverride } = ctx;
  const birthDateFmt = formatIndonesianLongDate(student.BIRTH_DATE);
  const ttl = [student.BIRTH_PLACE?.trim(), birthDateFmt].filter(Boolean).join(', ') || '-';
  const lulusRaw = lulusDateOverride || student.STATUS_DATE || settings.REPORT_DATE;
  const lulusDate = formatIndonesianLongDate(lulusRaw) || '.................................';
  const city = (settings.CITY || 'Kebumen').trim() || 'Kebumen';
  const diplomaNo = (enrollment?.DIPLOMA_NUMBER || '').trim() || '........................................';
  const statNo = (settings.STATISTIC_NUMBER || '').trim() || '........................';
  const npsn = (settings.NPSN || '').trim() || '................';

  const replacements: Record<string, string> = {
    '{{STATISTIC_NUMBER}}': statNo,
    '{{NPSN}}': npsn,
    '{{DIPLOMA_NUMBER}}': diplomaNo,
    '{{STUDENT_NAME}}': student.NAME || '-',
    '{{TTL}}': ttl,
    '{{PARENT_NAME}}': resolveStudentParentLine(student),
    '{{NIS}}': student.NIS || '-',
    '{{NISN}}': student.NISN || '-',
    '{{CITY}}': city,
    '{{LULUS_DATE}}': lulusDate,
    '{{SHEIKH_NAME}}': settings.SHEIKH_NAME?.trim() || '........................................',
    '{{PRINCIPAL_NAME}}': settings.PRINCIPAL_NAME?.trim() || '........................................',
    '{{SCHOOL_NAME}}': settings.SCHOOL_NAME || '',
  };

  let out = String(templateText || '');
  for (const [token, val] of Object.entries(replacements)) {
    out = out.split(token).join(val);
  }
  return out;
}
