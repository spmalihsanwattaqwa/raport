/**
 * Formats ISO YYYY-MM-DD or common date strings into dd/mm/yyyy
 */
export function formatDateDDMMYYYY(input: string | null | undefined): string {
  if (!input) return '';
  const trimmed = String(input).trim();
  if (!trimmed) return '';

  // Already dd/mm/yyyy
  const dmyMatch = trimmed.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (dmyMatch) {
    const d = dmyMatch[1].padStart(2, '0');
    const m = dmyMatch[2].padStart(2, '0');
    const y = dmyMatch[3];
    return `${d}/${m}/${y}`;
  }

  // ISO YYYY-MM-DD or YYYY-MM-DDTHH:mm...
  const isoMatch = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) {
    const y = isoMatch[1];
    const m = isoMatch[2].padStart(2, '0');
    const d = isoMatch[3].padStart(2, '0');
    return `${d}/${m}/${y}`;
  }

  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    const d = String(parsed.getDate()).padStart(2, '0');
    const m = String(parsed.getMonth() + 1).padStart(2, '0');
    const y = parsed.getFullYear();
    return `${d}/${m}/${y}`;
  }

  return trimmed;
}

/**
 * Formats ISO timestamp into dd/mm/yyyy HH:mm
 */
export function formatDateTimeDDMMYYYY(input: string | null | undefined): string {
  if (!input) return '-';
  const parsed = new Date(input);
  if (Number.isNaN(parsed.getTime())) return formatDateDDMMYYYY(input);
  const d = String(parsed.getDate()).padStart(2, '0');
  const m = String(parsed.getMonth() + 1).padStart(2, '0');
  const y = parsed.getFullYear();
  const hh = String(parsed.getHours()).padStart(2, '0');
  const mm = String(parsed.getMinutes()).padStart(2, '0');
  return `${d}/${m}/${y} ${hh}:${mm}`;
}

/**
 * Normalizes various date inputs (including dd/mm/yyyy, YYYY-MM-DD, Excel serial numbers) into ISO YYYY-MM-DD
 */
export function normalizeDateToISO(input: unknown): string {
  if (input === null || input === undefined || input === '') return '';

  if (input instanceof Date) {
    if (!Number.isNaN(input.getTime())) {
      const y = input.getFullYear();
      const m = String(input.getMonth() + 1).padStart(2, '0');
      const d = String(input.getDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
    return '';
  }

  if (typeof input === 'number' && Number.isFinite(input) && input > 1000 && input < 100000) {
    // Excel serial date (epoch 1899-12-30)
    const utcDays = Math.floor(input - 25569);
    const d = new Date(utcDays * 86400 * 1000);
    if (!Number.isNaN(d.getTime())) {
      return d.toISOString().slice(0, 10);
    }
  }

  const str = String(input).trim().replace(/^'+/, '');
  if (!str) return '';

  // YYYY-MM-DD or YYYY/MM/DD
  const ymd = str.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
  if (ymd) {
    return `${ymd[1]}-${ymd[2].padStart(2, '0')}-${ymd[3].padStart(2, '0')}`;
  }

  // dd/mm/yyyy or dd-mm-yyyy
  const dmy = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }

  const parsed = new Date(str);
  if (!Number.isNaN(parsed.getTime())) {
    const y = parsed.getFullYear();
    const m = String(parsed.getMonth() + 1).padStart(2, '0');
    const d = String(parsed.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  return '';
}

/**
 * Calculates study duration (Masa Belajar) from startDate (Tanggal Masuk) until:
 * - today if status === 'AKTIF'
 * - statusDate (Tanggal Nonaktif: Lulus/Pindah) if status === 'NONAKTIF'
 */
export function calculateStudyDuration(
  startDateInput: string | null | undefined,
  status: 'AKTIF' | 'NONAKTIF',
  statusDateInput?: string | null
): { label: string; endDateFormatted: string; valid: boolean } {
  const startISO = normalizeDateToISO(startDateInput);
  if (!startISO) {
    return { label: '-', endDateFormatted: '', valid: false };
  }

  const todayISO = new Date().toISOString().slice(0, 10);
  const endISO =
    status === 'NONAKTIF'
      ? normalizeDateToISO(statusDateInput) || todayISO
      : todayISO;

  const [sy, sm, sd] = startISO.split('-').map(Number);
  const [ey, em, ed] = endISO.split('-').map(Number);
  const startUtc = Date.UTC(sy, sm - 1, sd);
  const endUtc = Date.UTC(ey, em - 1, ed);

  if (Number.isNaN(startUtc) || Number.isNaN(endUtc) || endUtc < startUtc) {
    return {
      label: endUtc < startUtc ? '0 hari' : '-',
      endDateFormatted: formatDateDDMMYYYY(endISO),
      valid: endUtc >= startUtc,
    };
  }

  const startDate = new Date(startUtc);
  const endDate = new Date(endUtc);

  let years = endDate.getUTCFullYear() - startDate.getUTCFullYear();
  let months = endDate.getUTCMonth() - startDate.getUTCMonth();
  let days = endDate.getUTCDate() - startDate.getUTCDate();

  if (days < 0) {
    const prevMonthLastDay = new Date(
      Date.UTC(endDate.getUTCFullYear(), endDate.getUTCMonth(), 0)
    ).getUTCDate();
    days += prevMonthLastDay;
    months -= 1;
  }
  if (months < 0) {
    months += 12;
    years -= 1;
  }

  const parts: string[] = [];
  if (years > 0) parts.push(`${years} thn`);
  if (months > 0) parts.push(`${months} bln`);
  if (days > 0 || parts.length === 0) parts.push(`${days} hr`);

  return {
    label: parts.join(' '),
    endDateFormatted: formatDateDDMMYYYY(endISO),
    valid: true,
  };
}

export function compareAcademicYears(a: string, b: string): number {
  const numA = parseInt(String(a || '').match(/\d{4}/)?.[0] || '0', 10);
  const numB = parseInt(String(b || '').match(/\d{4}/)?.[0] || '0', 10);
  if (numA !== numB) return numA - numB;
  return String(a || '').localeCompare(String(b || ''), undefined, { numeric: true });
}

export function sortAcademicYearsAsc<T extends { YEAR_NAME: string }>(years: T[]): T[] {
  return [...years].sort((a, b) => compareAcademicYears(a.YEAR_NAME, b.YEAR_NAME));
}

