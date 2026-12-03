const ROMAN_NUMERALS = new Set(['II', 'III', 'IV', 'VI', 'VII', 'VIII', 'IX', 'XI', 'XII']);
const SUBJECT_ACRONYMS = new Set(['IPA', 'IPS', 'PPKN']);

/**
 * Formats names (students, subjects, regions) to clean Proper Case / Title Case
 * while preserving apostrophes (e.g. Rabi'ah, Al-Qur'an, Al Imla') and multi-char Roman numerals (II, III, IV).
 */
export function toProperCase(val: string | null | undefined): string {
  const cleaned = String(val ?? '')
    .trim()
    .replace(/^'+/, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';

  return cleaned
    .split(' ')
    .map((token) => {
      if (!token) return '';
      const upper = token.toUpperCase();
      if (ROMAN_NUMERALS.has(upper)) return upper;

      return token
        .toLowerCase()
        .split(/([-./])/)
        .map((part) => {
          if (part === '-' || part === '.' || part === '/') return part;
          if (!part) return '';
          return part.replace(/^[a-z]/, (ch) => ch.toUpperCase());
        })
        .join('');
    })
    .join(' ');
}

/**
 * Formats Indonesian subject names while keeping acronyms such as IPA, IPS, and PPKN in uppercase.
 */
export function formatSubjectName(val: string | null | undefined): string {
  const proper = toProperCase(val);
  if (!proper) return '';
  return proper.replace(/\b([A-Za-z]+)\b/g, (word) => {
    const upper = word.toUpperCase();
    return SUBJECT_ACRONYMS.has(upper) ? upper : word;
  });
}
