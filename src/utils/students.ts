import type { Enrollment, SchoolClass, Student, StudentStatus, WaliMode } from '../types';
import { compareAcademicYears } from './date';

type SemesterNumber = 1 | 2;

export interface ResolvedYearStudent extends Student {
  inWorkingYear: boolean;
  promotionResult: string;
}

export interface StudentIdentityConflict {
  field: 'NIK' | 'NISN';
  value: string;
  student: Student;
}

export function cleanHumanTextValue(val: unknown): string {
  const s = String(val ?? '').trim().replace(/\s+/g, ' ').trim();
  if (!s) return '';
  if (/^[-–—_.\s/0]+$/.test(s)) return '';
  const lower = s.toLowerCase();
  if (
    lower === 'n/a' ||
    lower === 'na' ||
    lower === 'null' ||
    lower === 'undefined' ||
    lower === 'none' ||
    lower === 'kosong' ||
    lower === 'tidak ada' ||
    lower === 'tidak diketahui'
  ) {
    return '';
  }
  return s;
}

export function stripDeceasedSuffix(name?: string): string {
  return (name || '')
    .trim()
    .replace(/\s*(?:\(?\s*alm\.?\s*\)?|almarhum(?:ah)?)\s*$/i, '')
    .trim();
}

export function normParentName(val?: string): string {
  const base = stripDeceasedSuffix(val);
  const cleaned = cleanHumanTextValue(base).toLowerCase();
  if (!cleaned) return '';
  return cleaned;
}

export function normalizeValidKkNumber(val?: unknown): string {
  const cleaned = cleanHumanTextValue(val);
  if (!cleaned) return '';
  const compact = cleaned.replace(/[\s-]+/g, '').toLowerCase();
  if (compact.length < 6 || /^0+$/.test(compact)) return '';
  return compact;
}

export function normalizeStudentWaliFields<
  T extends Pick<
    Student,
    | 'FATHER_NAME'
    | 'MOTHER_NAME'
    | 'ADDRESS'
    | 'WALI_MODE'
    | 'WALI_NAME'
    | 'WALI_RELATION'
    | 'WALI_ADDRESS'
    | 'WALI_SOURCE_KEY'
  >,
>(stu: T): T {
  const rawMode = String(stu.WALI_MODE || '').trim().toUpperCase();
  const father = cleanHumanTextValue(stu.FATHER_NAME);
  const mother = cleanHumanTextValue(stu.MOTHER_NAME);
  const address = cleanHumanTextValue(stu.ADDRESS);
  const rawWaliName = cleanHumanTextValue(stu.WALI_NAME);
  const rawWaliRel = cleanHumanTextValue(stu.WALI_RELATION);
  const rawWaliAddr = cleanHumanTextValue(stu.WALI_ADDRESS);
  const rawSourceKey = cleanHumanTextValue(stu.WALI_SOURCE_KEY);

  const fNorm = normParentName(father);
  const mNorm = normParentName(mother);
  const wNorm = normParentName(rawWaliName);

  const isFatherRoleWord = /^(?:ayah|ayah\s+kandung|bapak|orang\s+tua|ortu)$/i.test(rawWaliName);
  const isMotherRoleWord = /^(?:ibu|ibu\s+kandung)$/i.test(rawWaliName);

  let nextMode: WaliMode = 'AYAH';
  if (rawMode === 'IBU') {
    nextMode = 'IBU';
  } else if (rawMode === 'ORANG_TUA_LAIN') {
    nextMode = 'ORANG_TUA_LAIN';
  } else if (rawMode === 'MANUAL') {
    nextMode = 'MANUAL';
  } else {
    nextMode = 'AYAH';
  }

  if (nextMode === 'ORANG_TUA_LAIN') {
    if (!rawWaliName || isFatherRoleWord) {
      nextMode = 'AYAH';
    } else if (isMotherRoleWord) {
      nextMode = 'IBU';
    } else if (!rawSourceKey && fNorm && wNorm === fNorm) {
      nextMode = 'AYAH';
    } else if (!rawSourceKey && mNorm && wNorm === mNorm) {
      nextMode = 'IBU';
    }
  }

  if (nextMode === 'MANUAL') {
    if (!rawWaliName || isFatherRoleWord) {
      nextMode = 'AYAH';
    } else if (isMotherRoleWord) {
      nextMode = 'IBU';
    } else if (
      fNorm &&
      wNorm === fNorm &&
      (!rawWaliRel || /^(?:ayah(?:\s+kandung)?|wali)$/i.test(rawWaliRel))
    ) {
      nextMode = 'AYAH';
    } else if (
      mNorm &&
      wNorm === mNorm &&
      (!rawWaliRel || /^(?:ibu(?:\s+kandung)?|wali)$/i.test(rawWaliRel))
    ) {
      nextMode = 'IBU';
    }
  }

  if (nextMode === 'AYAH') {
    return {
      ...stu,
      WALI_MODE: 'AYAH',
      WALI_NAME: father,
      WALI_RELATION: father ? 'Ayah Kandung' : '',
      WALI_ADDRESS: address || rawWaliAddr,
      WALI_SOURCE_KEY: '',
    };
  }

  if (nextMode === 'IBU') {
    return {
      ...stu,
      WALI_MODE: 'IBU',
      WALI_NAME: mother,
      WALI_RELATION: mother ? 'Ibu Kandung' : '',
      WALI_ADDRESS: address || rawWaliAddr,
      WALI_SOURCE_KEY: '',
    };
  }

  if (nextMode === 'ORANG_TUA_LAIN') {
    return {
      ...stu,
      WALI_MODE: 'ORANG_TUA_LAIN',
      WALI_NAME: rawWaliName,
      WALI_RELATION: rawWaliRel || 'Wali (Orang Tua Siswa Lain)',
      WALI_ADDRESS: rawWaliAddr || address,
      WALI_SOURCE_KEY: rawSourceKey,
    };
  }

  return {
    ...stu,
    WALI_MODE: 'MANUAL',
    WALI_NAME: rawWaliName,
    WALI_RELATION: rawWaliRel || 'Wali',
    WALI_ADDRESS: rawWaliAddr || address,
    WALI_SOURCE_KEY: '',
  };
}

export function isUsableIdentityValue(val: unknown): boolean {
  const s = String(val ?? '').trim();
  if (!s) return false;
  if (/^[-_.\s0]+$/.test(s)) return false;
  const lower = s.toLowerCase();
  if (lower === 'n/a' || lower === 'null' || lower === 'none' || lower === 'kosong') return false;
  return true;
}

export function normalizeNikValue(val: unknown): string {
  const raw = String(val ?? '').trim();
  if (!isUsableIdentityValue(raw)) return '';
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 6 || /^0+$/.test(digits)) return '';
  return digits;
}

export function normalizeNisnValue(val: unknown): string {
  const raw = String(val ?? '').trim();
  if (!isUsableIdentityValue(raw)) return '';
  const compact = raw.replace(/\s+/g, '');
  if (/^[-_.\s0]+$/.test(compact)) return '';
  return compact.toUpperCase();
}

export function findStudentIdentityConflicts(
  students: Student[],
  candidate: { STUDENT_ID?: string; NIK?: unknown; NISN?: unknown }
): StudentIdentityConflict[] {
  const candNik = normalizeNikValue(candidate.NIK);
  const candNisn = normalizeNisnValue(candidate.NISN);
  const conflicts: StudentIdentityConflict[] = [];

  if (!candNik && !candNisn) return conflicts;

  for (const s of students) {
    if (candidate.STUDENT_ID && s.STUDENT_ID === candidate.STUDENT_ID) continue;
    if (candNik) {
      const existingNik = normalizeNikValue(s.NIK);
      if (existingNik && existingNik === candNik) {
        conflicts.push({ field: 'NIK', value: String(candidate.NIK ?? candNik).trim(), student: s });
      }
    }
    if (candNisn) {
      const existingNisn = normalizeNisnValue(s.NISN);
      if (existingNisn && existingNisn === candNisn) {
        conflicts.push({ field: 'NISN', value: String(candidate.NISN ?? candNisn).trim(), student: s });
      }
    }
  }

  return conflicts;
}

export function isInactivePromotion(
  enr: Pick<Enrollment, 'PROMOTION_RESULT' | 'GRADUATION_PATH'>
): boolean {
  if (enr.PROMOTION_RESULT === 'PINDAH') return true;
  if (enr.PROMOTION_RESULT === 'LULUS' && enr.GRADUATION_PATH === 'PINDAH') return true;
  return false;
}

export function getInactiveReasonLabel(
  enr: Pick<Enrollment, 'PROMOTION_RESULT' | 'GRADUATION_PATH'>
): string {
  if (enr.PROMOTION_RESULT === 'PINDAH') return 'PINDAH';
  if (enr.PROMOTION_RESULT === 'LULUS' && enr.GRADUATION_PATH === 'PINDAH') {
    return 'LULUS (Pindah)';
  }
  return '';
}

export function getEnrollmentInactiveTransition(
  enr: Pick<Enrollment, 'STATUS' | 'STATUS_SEMESTER' | 'STATUS_DATE' | 'PROMOTION_RESULT' | 'GRADUATION_PATH'>
): { semester: SemesterNumber; reason: string; date: string } | null {
  const promoInactive = isInactivePromotion(enr);
  if (enr.STATUS !== 'NONAKTIF' && !promoInactive) {
    return null;
  }
  const semester: SemesterNumber =
    enr.STATUS_SEMESTER === 1 || enr.STATUS_SEMESTER === 2
      ? enr.STATUS_SEMESTER
      : promoInactive
      ? 2
      : 1;
  const reason = getInactiveReasonLabel(enr) || 'NONAKTIF';
  return {
    semester,
    reason,
    date: String(enr.STATUS_DATE || ''),
  };
}

/**
 * Resolves the earliest academic year from which a student may have records/history.
 * Priority: explicit ENTRY_YEAR -> earliest ENROLLMENT.ACADEMIC_YEAR -> earliest extraYears -> fallbackYear.
 */
export function resolveStudentEntryYear(
  student: Pick<Student, 'STUDENT_ID' | 'ENTRY_YEAR'>,
  enrollments: Array<Pick<Enrollment, 'STUDENT_ID' | 'ACADEMIC_YEAR'>>,
  fallbackYear?: string,
  extraYears?: string[]
): string {
  const explicit = String(student.ENTRY_YEAR || '').trim();
  if (explicit) return explicit;

  const candidateYears: string[] = [];
  for (const e of enrollments) {
    if (e.STUDENT_ID === student.STUDENT_ID && e.ACADEMIC_YEAR) {
      candidateYears.push(e.ACADEMIC_YEAR);
    }
  }
  if (extraYears) {
    for (const y of extraYears) {
      if (y) candidateYears.push(y);
    }
  }
  if (candidateYears.length > 0) {
    candidateYears.sort((a, b) => compareAcademicYears(a, b));
    return candidateYears[0];
  }
  return String(fallbackYear || '').trim();
}

/**
 * Resolves each student's effective class, status, and membership for a given workingYear
 * and workingSemester consistently across Dashboard, Data Kelas, Data Siswa, and Penilaian.
 * Enforces forward-only history: a student never exists or has history in years before ENTRY_YEAR.
 */
export function resolveStudentsForYear(
  students: Student[],
  enrollments: Enrollment[],
  workingYear: string,
  activeYear: string,
  workingSemester: SemesterNumber = 2,
  classes?: SchoolClass[]
): ResolvedYearStudent[] {
  const yearClassIdSet = classes
    ? new Set(classes.filter((c) => c.ACADEMIC_YEAR === workingYear).map((c) => c.CLASS_ID))
    : null;

  const enrollmentsByStudent = new Map<string, Enrollment[]>();

  for (const e of enrollments) {
    const list = enrollmentsByStudent.get(e.STUDENT_ID) || [];
    list.push(e);
    enrollmentsByStudent.set(e.STUDENT_ID, list);
  }

  for (const list of enrollmentsByStudent.values()) {
    list.sort((a, b) => compareAcademicYears(a.ACADEMIC_YEAR, b.ACADEMIC_YEAR));
  }

  const normalizeClassId = (rawClassId: string): string => {
    const cid = String(rawClassId || '').trim();
    if (!cid) return '';
    if (yearClassIdSet && !yearClassIdSet.has(cid)) return '';
    return cid;
  };

  return students.map((s) => {
    const rawStudentEnrs = enrollmentsByStudent.get(s.STUDENT_ID) || [];
    const entryYear = resolveStudentEntryYear(s, rawStudentEnrs, activeYear);

    // Hard guard: student cannot exist or have history in an academic year earlier than entryYear
    if (entryYear && compareAcademicYears(workingYear, entryYear) < 0) {
      return {
        ...s,
        ENTRY_YEAR: entryYear,
        CLASS_ID: '',
        STATUS: 'AKTIF' as StudentStatus,
        STATUS_DATE: '',
        inWorkingYear: false,
        promotionResult: '',
      };
    }

    const studentEnrs = entryYear
      ? rawStudentEnrs.filter((e) => compareAcademicYears(e.ACADEMIC_YEAR, entryYear) >= 0)
      : rawStudentEnrs;
    const enr = studentEnrs.find((e) => e.ACADEMIC_YEAR === workingYear);

    // Evaluate status chronologically up to (workingYear, workingSemester)
    let effectiveInactive = false;
    let effectiveReason = '';
    let effectiveStatusDate = '';

    for (const e of studentEnrs) {
      const cmp = compareAcademicYears(e.ACADEMIC_YEAR, workingYear);
      if (cmp > 0) break;

      const transition = getEnrollmentInactiveTransition(e);
      if (cmp < 0) {
        if (transition) {
          effectiveInactive = true;
          effectiveReason = transition.reason;
          effectiveStatusDate = transition.date || effectiveStatusDate;
        } else {
          effectiveInactive = false;
          effectiveReason = '';
          effectiveStatusDate = '';
        }
      } else {
        // Same workingYear
        if (transition) {
          if (transition.semester <= workingSemester) {
            effectiveInactive = true;
            effectiveReason = transition.reason;
            effectiveStatusDate = transition.date || s.STATUS_DATE || effectiveStatusDate;
          }
          // If transition happened in a later semester (e.g., Sem 2 while viewing Sem 1),
          // student remains in whatever state carried over from prior year (typically AKTIF).
        } else {
          effectiveInactive = false;
          effectiveReason = '';
          effectiveStatusDate = '';
        }
      }
    }

    if (enr) {
      const enrTransition = getEnrollmentInactiveTransition(enr);
      const hiddenLaterTransition = Boolean(enrTransition && enrTransition.semester > workingSemester);
      const promoLabel = hiddenLaterTransition
        ? ''
        : getInactiveReasonLabel(enr) || enr.PROMOTION_RESULT || effectiveReason;

      return {
        ...s,
        ENTRY_YEAR: entryYear || s.ENTRY_YEAR || '',
        CLASS_ID: normalizeClassId(enr.CLASS_ID),
        STATUS: effectiveInactive ? ('NONAKTIF' as StudentStatus) : ('AKTIF' as StudentStatus),
        STATUS_DATE: effectiveInactive ? (effectiveStatusDate || s.STATUS_DATE || '') : '',
        inWorkingYear: true,
        promotionResult: promoLabel,
      };
    }

    // Student has NO enrollment record in workingYear:
    // Only legacy students with zero valid enrollments belong to activeYear automatically
    // (and only if workingYear >= entryYear, already guarded above).
    const isLegacyUnenrolled = studentEnrs.length === 0;
    const inWorkingYear = workingYear === activeYear && isLegacyUnenrolled;
    const legacyGlobalInactive =
      isLegacyUnenrolled &&
      compareAcademicYears(workingYear, activeYear) >= 0 &&
      s.STATUS === 'NONAKTIF';
    const isInactive = effectiveInactive || legacyGlobalInactive;

    return {
      ...s,
      ENTRY_YEAR: entryYear || s.ENTRY_YEAR || '',
      CLASS_ID: inWorkingYear ? normalizeClassId(s.CLASS_ID) : '',
      STATUS: isInactive ? ('NONAKTIF' as StudentStatus) : ('AKTIF' as StudentStatus),
      STATUS_DATE: isInactive ? (effectiveStatusDate || s.STATUS_DATE || '') : '',
      inWorkingYear,
      promotionResult: effectiveReason,
    };
  });
}

