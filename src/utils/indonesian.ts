import type { GradeCategory, PromotionResult } from '../types.ts';

const ONES_ID = [
  '',
  'Satu',
  'Dua',
  'Tiga',
  'Empat',
  'Lima',
  'Enam',
  'Tujuh',
  'Delapan',
  'Sembilan',
];

function convertIntegerToIndonesian(n: number): string {
  if (n === 0) return 'Nol';
  if (n < 0) return `Minus ${convertIntegerToIndonesian(Math.abs(n))}`;
  if (n < 10) return ONES_ID[n];
  if (n === 10) return 'Sepuluh';
  if (n === 11) return 'Sebelas';
  if (n < 20) return `${ONES_ID[n - 10]} Belas`;
  if (n < 100) {
    const tens = Math.floor(n / 10);
    const rem = n % 10;
    return rem > 0 ? `${ONES_ID[tens]} Puluh ${ONES_ID[rem]}` : `${ONES_ID[tens]} Puluh`;
  }
  if (n < 200) {
    const rem = n % 100;
    return rem > 0 ? `Seratus ${convertIntegerToIndonesian(rem)}` : 'Seratus';
  }
  if (n < 1000) {
    const hundreds = Math.floor(n / 100);
    const rem = n % 100;
    return rem > 0
      ? `${ONES_ID[hundreds]} Ratus ${convertIntegerToIndonesian(rem)}`
      : `${ONES_ID[hundreds]} Ratus`;
  }
  if (n < 2000) {
    const rem = n % 1000;
    return rem > 0 ? `Seribu ${convertIntegerToIndonesian(rem)}` : 'Seribu';
  }
  if (n < 1_000_000) {
    const thousands = Math.floor(n / 1000);
    const rem = n % 1000;
    return rem > 0
      ? `${convertIntegerToIndonesian(thousands)} Ribu ${convertIntegerToIndonesian(rem)}`
      : `${convertIntegerToIndonesian(thousands)} Ribu`;
  }
  return String(n);
}

/**
 * Converts a number (integer or up to 2 decimal places) into standard Indonesian words.
 */
export function numberToIndonesianWords(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '';
  const num = typeof value === 'number' ? value : Number(String(value).replace(',', '.'));
  if (!Number.isFinite(num)) return '';

  const rounded = Math.round(num * 100) / 100;
  const intPart = Math.floor(rounded);
  const fracRaw = Math.round((rounded - intPart) * 100);

  const intWords = convertIntegerToIndonesian(intPart);
  if (fracRaw === 0) {
    return intWords;
  }

  if (fracRaw % 10 === 0) {
    const tenths = fracRaw / 10;
    return `${intWords} Koma ${ONES_ID[tenths] || 'Nol'}`;
  }
  const d1 = Math.floor(fracRaw / 10);
  const d2 = fracRaw % 10;
  return `${intWords} Koma ${d1 === 0 ? 'Nol' : ONES_ID[d1]} ${ONES_ID[d2]}`;
}

/**
 * Formats Tahfidz score in Indonesian words appended with "Juz" (e.g., "Satu Juz", "Dua Juz").
 */
export function formatTahfidzJuzIndonesian(value: number | string | null | undefined): string {
  const words = numberToIndonesianWords(value);
  return words ? `${words} Juz` : '-';
}

export function formatTahfidzTypeIndonesian(raw: string | undefined): string {
  const v = String(raw || '').trim();
  if (!v || v === 'بالنظر' || v === 'Binnadzor') return 'Binnadzor';
  if (v === 'ينبعاء' || v === 'Yanbua' || v === "Yanbu'a") return "Yanbu'a";
  if (v === 'بالغيب' || v === 'Bil Ghoib') return 'Bil Ghoib';
  return v;
}

const ARABIC_PREDICATE_FALLBACK: Record<string, string> = {
  'ممتاز': 'Istimewa',
  'ممتازة': 'Istimewa',
  'جيد جداً': 'Sangat Baik',
  'جيد جدا': 'Sangat Baik',
  'جيد': 'Baik',
  'مقبول': 'Cukup',
  'راسب': 'Kurang / Mengulang',
  'راسبة': 'Kurang / Mengulang',
  'ضعيف': 'Kurang',
  'ضعيفة': 'Kurang',
};

export function translatePredicateToIndonesian(
  raw: string | undefined,
  categories?: Array<{ labelArab: string; labelIndo?: string }>
): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '-';
  const lower = trimmed.toLowerCase();

  if (Array.isArray(categories)) {
    const found = categories.find(
      (c) =>
        c.labelArab.trim().toLowerCase() === lower ||
        (c.labelIndo && c.labelIndo.trim().toLowerCase() === lower)
    );
    if (found?.labelIndo && found.labelIndo.trim()) {
      return found.labelIndo.trim();
    }
  }

  return ARABIC_PREDICATE_FALLBACK[trimmed] ?? trimmed;
}

export function getGradePredicateIndonesian(
  score: number | null | undefined,
  categories: GradeCategory[]
): string {
  if (score === null || score === undefined || !Number.isFinite(score)) return '-';
  const rounded = Math.round(score);
  const sorted = [...categories].sort((a, b) => b.min - a.min);
  const matched =
    sorted.find((c) => score >= c.min && score <= c.max) ||
    sorted.find((c) => rounded >= c.min && rounded <= c.max) ||
    sorted[sorted.length - 1] ||
    null;
  if (!matched) return '-';
  if (matched.labelIndo && matched.labelIndo.trim()) {
    return matched.labelIndo.trim();
  }
  return translatePredicateToIndonesian(matched.labelArab, categories);
}

export function getPromotionTextIndonesian(
  result: PromotionResult,
  nextGrade?: string
): string {
  switch (result) {
    case 'NAIK':
      return nextGrade ? `Naik ke kelas ${nextGrade}` : 'Naik ke kelas berikutnya';
    case 'TINGGAL':
      return 'Tinggal di kelas';
    case 'LULUS':
      return 'Lulus';
    case 'PINDAH':
      return 'Pindah ke sekolah lain';
    default:
      return 'Dalam Peninjauan';
  }
}
