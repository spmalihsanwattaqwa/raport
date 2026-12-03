import type { Gender, GradeCategory, PromotionResult } from '../types.ts';

const ARABIC_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];

/**
 * Converts ASCII digits 0-9 in a string or number to Arabic-Indic numerals ٠-٩.
 * Preserves multi-digit numbers > 100 and converts decimal '.' to Arabic decimal '٫'.
 */
export function toArabicDigits(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '';
  const str = String(value);
  let out = '';
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch >= '0' && ch <= '9') {
      out += ARABIC_DIGITS[ch.charCodeAt(0) - 48];
    } else if (ch === '.') {
      out += '٫';
    } else {
      out += ch;
    }
  }
  return out;
}

const ONES = [
  '',
  'واحد',
  'اثنان',
  'ثلاثة',
  'أربعة',
  'خمسة',
  'ستة',
  'سبعة',
  'ثمانية',
  'تسعة',
];

const TENS = [
  '',
  'عشرة',
  'عشرون',
  'ثلاثون',
  'أربعون',
  'خمسون',
  'ستون',
  'سبعون',
  'ثمانون',
  'تسعون',
];

const TEENS = [
  'عشرة',
  'أحد عشر',
  'اثنا عشر',
  'ثلاثة عشر',
  'أربعة عشر',
  'خمسة عشر',
  'ستة عشر',
  'سبعة عشر',
  'ثمانية عشر',
  'تسعة عشر',
];

const HUNDREDS = [
  '',
  'مائة',
  'مائتان',
  'ثلاثمائة',
  'أربعمائة',
  'خمسمائة',
  'ستمائة',
  'سبعمائة',
  'ثمانمائة',
  'تسعمائة',
];

function convertBelow1000(n: number): string {
  if (n === 0) return '';
  const parts: string[] = [];
  const h = Math.floor(n / 100);
  const rem = n % 100;

  if (h > 0) {
    parts.push(HUNDREDS[h]);
  }

  if (rem > 0) {
    if (rem < 10) {
      parts.push(ONES[rem]);
    } else if (rem >= 10 && rem < 20) {
      parts.push(TEENS[rem - 10]);
    } else {
      const o = rem % 10;
      const t = Math.floor(rem / 10);
      if (o > 0) {
        parts.push(`${ONES[o]} و${TENS[t]}`);
      } else {
        parts.push(TENS[t]);
      }
    }
  }

  return parts.join(' و');
}

function convertIntegerToArabic(n: number): string {
  if (n === 0) return 'صفر';
  if (n < 0) return `سالب ${convertIntegerToArabic(Math.abs(n))}`;

  const parts: string[] = [];
  const thousands = Math.floor(n / 1000);
  const rest = n % 1000;

  if (thousands > 0) {
    if (thousands === 1) {
      parts.push('ألف');
    } else if (thousands === 2) {
      parts.push('ألفان');
    } else if (thousands >= 3 && thousands <= 10) {
      parts.push(`${ONES[thousands]} آلاف`);
    } else if (thousands >= 11 && thousands <= 99) {
      parts.push(`${convertBelow1000(thousands)} ألفًا`);
    } else {
      parts.push(`${convertBelow1000(thousands)} ألف`);
    }
  }

  if (rest > 0) {
    parts.push(convertBelow1000(rest));
  }

  return parts.join(' و');
}

/**
 * Converts a number (integer or up to 2 decimal places) into grammatically accurate Arabic Tafqit words.
 */
export function numberToArabicWords(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '';
  const num = typeof value === 'number' ? value : Number(String(value).replace(',', '.'));
  if (!Number.isFinite(num)) return '';

  const rounded = Math.round(num * 100) / 100;
  const intPart = Math.floor(rounded);
  const fracRaw = Math.round((rounded - intPart) * 100);

  const intWords = convertIntegerToArabic(intPart);
  if (fracRaw === 0) {
    return intWords;
  }

  // Use فصلة for decimal values
  if (fracRaw % 10 === 0) {
    const tenths = fracRaw / 10;
    return `${intWords} فصلة ${convertIntegerToArabic(tenths)}`;
  }
  if (fracRaw < 10) {
    return `${intWords} فصلة صفر ${convertIntegerToArabic(fracRaw)}`;
  }
  return `${intWords} فصلة ${convertIntegerToArabic(fracRaw)}`;
}

/**
 * Formats Tahfidz score in Arabic words appended with "جزء" following
 * Arabic singular (مفرد), dual (مثنى), and plural (جمع) grammar rules.
 */
export function formatTahfidzJuzArabic(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '-';
  const num = typeof value === 'number' ? value : Number(String(value).replace(',', '.'));
  if (!Number.isFinite(num)) return '-';

  const rounded = Math.round(num * 100) / 100;
  const intPart = Math.floor(rounded);
  const fracRaw = Math.round((rounded - intPart) * 100);

  if (fracRaw === 0) {
    if (intPart === 0) return 'صفر جزء';
    if (intPart === 1) return 'جزء واحد';
    if (intPart === 2) return 'جزءان';
    if (intPart >= 3 && intPart <= 10) return `${convertIntegerToArabic(intPart)} أجزاء`;
    if (intPart >= 11 && intPart <= 99) return `${convertIntegerToArabic(intPart)} جزءًا`;

    const mod100 = intPart % 100;
    const baseWithoutMod = intPart - mod100;
    if (mod100 === 0) return `${convertIntegerToArabic(intPart)} جزء`;
    if (mod100 === 1) return `${convertIntegerToArabic(baseWithoutMod)} وجزء واحد`;
    if (mod100 === 2) return `${convertIntegerToArabic(baseWithoutMod)} وجزءان`;
    if (mod100 >= 3 && mod100 <= 10) {
      return `${convertIntegerToArabic(baseWithoutMod)} و${convertIntegerToArabic(mod100)} أجزاء`;
    }
    return `${convertIntegerToArabic(intPart)} جزءًا`;
  }

  return `${numberToArabicWords(rounded)} جزءًا`;
}

export function formatArabicGendered(gender: Gender, maleText: string, femaleText: string): string {
  return gender === 'P' ? femaleText : maleText;
}

export function applyMuannatsPredicate(labelArab: string, gender: Gender): string {
  if (gender !== 'P') return labelArab;
  const trimmed = labelArab.trim();
  const map: Record<string, string> = {
    'راسب': 'راسبة',
    'ناجح': 'ناجحة',
    'غائب': 'غائبة',
    'حاضر': 'حاضرة',
    'مقبول': 'مقبول',
    'جيد': 'جيد',
    'جيد جدا': 'جيد جدا',
    'جيد جداً': 'جيد جداً',
    'ممتاز': 'ممتاز',
    'ضعيف': 'ضعيف',
  };
  return map[trimmed] ?? trimmed;
}

export function getGradeCategory(
  score: number | null | undefined,
  categories: GradeCategory[],
  gender: Gender = 'L'
): GradeCategory | null {
  if (score === null || score === undefined || !Number.isFinite(score)) return null;
  const rounded = Math.round(score);
  const sorted = [...categories].sort((a, b) => b.min - a.min);
  const matched =
    sorted.find((c) => score >= c.min && score <= c.max) ||
    sorted.find((c) => rounded >= c.min && rounded <= c.max) ||
    sorted[sorted.length - 1] ||
    null;
  if (!matched) return null;
  return {
    ...matched,
    labelArab: applyMuannatsPredicate(matched.labelArab, gender),
  };
}

export function getPromotionTextArabic(result: PromotionResult, gender: Gender, nextGrade?: string): string {
  const isFemale = gender === 'P';
  switch (result) {
    case 'NAIK':
      if (nextGrade) {
        return isFemale
          ? `ناجحة ومرتقية إلى الفصل ${nextGrade}`
          : `ناجح ومرتقٍ إلى الفصل ${nextGrade}`;
      }
      return isFemale ? 'ناجحة ومرتقية إلى الفصل التالي' : 'ناجح ومرتقٍ إلى الفصل التالي';
    case 'TINGGAL':
      return isFemale ? 'باقية في فصلها' : 'باقٍ في فصله';
    case 'LULUS':
      return isFemale ? 'ناجحة ومتخرجة' : 'ناجح ومتخرج';
    case 'PINDAH':
      return isFemale ? 'منقولة إلى مدرسة أخرى' : 'منقول إلى مدرسة أخرى';
    default:
      return 'قيد المراجعة';
  }
}
