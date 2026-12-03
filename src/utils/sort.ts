import type { SchoolClass } from '../types';

export type SortDirection = 'asc' | 'desc';

export const SCHOOL_LEVEL_RANK: Record<string, number> = {
  WUSTHA: 1,
  ULYA: 2,
  "'ALY": 3,
  ALY: 3,
};

export function getSchoolLevelRank(level: string | undefined): number {
  const key = String(level || '').trim().toUpperCase();
  return SCHOOL_LEVEL_RANK[key] ?? 99;
}

export function getClassGradeRank(grade: string | undefined): number {
  const g = String(grade || '').trim().toUpperCase();
  if (!g) return 999;
  if (/^\d+$/.test(g)) return Number(g);
  const romanMap: Record<string, number> = {
    I: 1,
    II: 2,
    III: 3,
    IV: 4,
    V: 5,
    VI: 6,
    VII: 7,
    VIII: 8,
    IX: 9,
    X: 10,
    XI: 11,
    XII: 12,
  };
  return romanMap[g] ?? 999;
}

export function getClassSortKey(
  cls: Pick<SchoolClass, 'LEVEL' | 'GRADE' | 'CLASS_NAME'>
): string {
  const levelPart = String(getSchoolLevelRank(cls.LEVEL)).padStart(2, '0');
  const gradeNum = getClassGradeRank(cls.GRADE);
  const gradePart =
    gradeNum < 999
      ? String(gradeNum).padStart(4, '0')
      : `9999_${String(cls.GRADE || '').trim()}`;
  return `${levelPart}|${gradePart}|${String(cls.CLASS_NAME || '').trim()}`;
}

export function compareClasses(
  a: Pick<SchoolClass, 'LEVEL' | 'GRADE' | 'CLASS_NAME'> &
    Partial<Pick<SchoolClass, 'ACADEMIC_YEAR'>>,
  b: Pick<SchoolClass, 'LEVEL' | 'GRADE' | 'CLASS_NAME'> &
    Partial<Pick<SchoolClass, 'ACADEMIC_YEAR'>>
): number {
  const levelDiff = getSchoolLevelRank(a.LEVEL) - getSchoolLevelRank(b.LEVEL);
  if (levelDiff !== 0) return levelDiff;

  const gradeDiff = getClassGradeRank(a.GRADE) - getClassGradeRank(b.GRADE);
  if (gradeDiff !== 0) return gradeDiff;

  const gradeTextDiff = String(a.GRADE || '')
    .trim()
    .localeCompare(String(b.GRADE || '').trim(), 'id', {
      numeric: true,
      sensitivity: 'base',
    });
  if (gradeTextDiff !== 0) return gradeTextDiff;

  const nameDiff = String(a.CLASS_NAME || '')
    .trim()
    .localeCompare(String(b.CLASS_NAME || '').trim(), 'id', {
      numeric: true,
      sensitivity: 'base',
    });
  if (nameDiff !== 0) return nameDiff;

  return String(a.ACADEMIC_YEAR || '')
    .trim()
    .localeCompare(String(b.ACADEMIC_YEAR || '').trim(), 'id', {
      numeric: true,
      sensitivity: 'base',
    });
}

export function sortClasses<
  T extends Pick<SchoolClass, 'LEVEL' | 'GRADE' | 'CLASS_NAME'> &
    Partial<Pick<SchoolClass, 'ACADEMIC_YEAR'>>,
>(classes: readonly T[]): T[] {
  return [...classes].sort(compareClasses);
}

export interface SortState<K extends string = string> {
  key: K;
  direction: SortDirection;
}

export function toggleSort<K extends string>(
  prev: SortState<K> | null,
  key: K,
  defaultDir: SortDirection = 'asc'
): SortState<K> {
  if (prev && prev.key === key) {
    return {
      key,
      direction: prev.direction === 'asc' ? 'desc' : 'asc',
    };
  }
  return { key, direction: defaultDir };
}

export type SortValue = string | number | boolean | Date | null | undefined;

function isEmptySortValue(v: SortValue): boolean {
  if (v === null || v === undefined) return true;
  if (typeof v === 'number') return Number.isNaN(v);
  if (typeof v === 'string') return v.trim() === '';
  if (v instanceof Date) return Number.isNaN(v.getTime());
  return false;
}

export function compareSortValues(
  a: SortValue,
  b: SortValue,
  direction: SortDirection = 'asc'
): number {
  const emptyA = isEmptySortValue(a);
  const emptyB = isEmptySortValue(b);
  if (emptyA && emptyB) return 0;
  if (emptyA) return 1; // Always place empty/null values last
  if (emptyB) return -1;

  let cmp = 0;
  if (a instanceof Date && b instanceof Date) {
    cmp = a.getTime() - b.getTime();
  } else if (typeof a === 'number' && typeof b === 'number') {
    cmp = a - b;
  } else if (typeof a === 'boolean' && typeof b === 'boolean') {
    cmp = (a ? 1 : 0) - (b ? 1 : 0);
  } else {
    cmp = String(a)
      .trim()
      .localeCompare(String(b).trim(), 'id', {
        numeric: true,
        sensitivity: 'base',
      });
  }

  return direction === 'asc' ? cmp : -cmp;
}

export function sortRows<T, K extends string>(
  rows: readonly T[],
  sort: SortState<K> | null,
  getters: Partial<Record<K, (row: T) => SortValue>>
): T[] {
  if (!sort) return [...rows];
  const getter = getters[sort.key];
  if (!getter) return [...rows];
  return [...rows].sort((a, b) =>
    compareSortValues(getter(a), getter(b), sort.direction)
  );
}
