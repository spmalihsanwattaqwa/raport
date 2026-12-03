import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
  type DocumentReference,
  type FieldValue,
} from 'firebase/firestore';
import {
  auth,
  BOOTSTRAP_ADMIN_EMAIL,
  db,
  emailToRoleKey,
  handleFirestoreError,
  OperationType,
  PASSWORD_GURU_EMAIL,
  PASSWORD_WALI_EMAIL,
  sanitizeFirestoreId,
} from '../firebase';
import type {
  AcademicYear,
  AssessmentCategory,
  AuditLog,
  ERaporDatabase,
  Enrollment,
  Extracurricular,
  Gender,
  GradeCategory,
  GraduationPath,
  IjazahTemplateConfig,
  KkFamilyMember,
  PesantrenHistoryItem,
  PromotionResult,
  PublicUser,
  Recap,
  ReportFile,
  ReportThirdSignatureMode,
  SchoolClass,
  SchoolLevel,
  SchoolSettings,
  Score,
  ScoreRoundingMode,
  Student,
  StudentAchievementItem,
  StudentMedicalItem,
  StudentStatus,
  Subject,
  TeacherNote,
  UserRole,
  WaliMode,
} from '../types';
import { applyMuannatsPredicate, numberToArabicWords } from '../utils/arabic';
import { compareAcademicYears, normalizeDateToISO, sortAcademicYearsAsc } from '../utils/date';
import { normalizeIjazahConfig } from '../utils/ijazah';
import {
  applyScoreRounding,
  calculateFinalScoreFromCategories,
  clampScoreByScale,
  getCategoryScore,
  normalizeAssessmentCategories,
} from '../utils/score';
import { sortClasses } from '../utils/sort';
import {
  cleanHumanTextValue,
  findStudentIdentityConflicts,
  isInactivePromotion,
  normalizeNikValue,
  normalizeNisnValue,
  normalizeStudentWaliFields,
  normalizeValidKkNumber,
  normParentName,
  resolveStudentEntryYear,
  resolveStudentsForYear,
} from '../utils/students';
import { formatSubjectName, toProperCase } from '../utils/text';

export interface FirestoreUserAccess {
  authorized: boolean;
  user: PublicUser | null;
  email: string;
  reason?: string;
}

export interface SheetsSyncResult {
  ok: boolean;
  synced?: boolean;
  action?: 'push' | 'pull' | 'verified' | 'skipped';
  updated?: boolean;
  sheetName?: string;
  sheetUrl?: string;
  lastSync?: string;
  error?: string;
  SETTINGS?: SchoolSettings;
}

type OpRepairMeta = {
  colName: string;
  docId: string;
  fullData: Record<string, unknown>;
  immutableKeys: string[];
};

type BatchOp =
  | { type: 'set'; ref: DocumentReference; data: Record<string, unknown>; repairMeta?: OpRepairMeta }
  | { type: 'update'; ref: DocumentReference; data: Record<string, unknown>; repairMeta?: OpRepairMeta }
  | { type: 'delete'; ref: DocumentReference };

const utf8Encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;

function trunc(val: unknown, maxLen: number): string {
  const s = val === undefined || val === null ? '' : String(val);
  if (!utf8Encoder) {
    return s.length > maxLen ? s.slice(0, maxLen) : s;
  }
  if (utf8Encoder.encode(s).length <= maxLen) return s;
  let out = s.slice(0, maxLen);
  while (out.length > 0) {
    const byteLen = utf8Encoder.encode(out).length;
    if (byteLen <= maxLen) break;
    const excess = byteLen - maxLen;
    out = out.slice(0, Math.max(0, out.length - Math.max(1, Math.ceil(excess / 3))));
  }
  return out;
}

async function fetchLiveDoc(ref: DocumentReference) {
  try {
    return await getDocFromServer(ref);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/permission/i.test(msg)) throw err;
    return await getDoc(ref);
  }
}

function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function clampScoreOrNull(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  if (!Number.isFinite(n)) return null;
  return Math.max(0, Math.min(100, n));
}

function genDocId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return sanitizeFirestoreId(`${prefix}-${rand}`);
}

function makeEnrollmentId(studentId: string, academicYear: string): string {
  return sanitizeFirestoreId(`ENR_${studentId}_${academicYear}`);
}

function makeRecapId(studentId: string, academicYear: string, semester: 1 | 2): string {
  return sanitizeFirestoreId(`REC_${studentId}_${academicYear}_${semester}`);
}

function makeScoreId(studentId: string, subjectId: string, academicYear: string, semester: 1 | 2): string {
  return sanitizeFirestoreId(`SCR_${studentId}_${subjectId}_${academicYear}_${semester}`);
}

function makeNoteId(studentId: string, academicYear: string, semester: 1 | 2): string {
  return sanitizeFirestoreId(`NTE_${studentId}_${academicYear}_${semester}`);
}

function makeReportId(studentId: string, academicYear: string, semester: 1 | 2): string {
  return sanitizeFirestoreId(`RPT_${studentId}_${academicYear}_${semester}`);
}

function defaultGradeCategories(): GradeCategory[] {
  return [
    { min: 90, max: 100, labelArab: 'ممتاز', labelIndo: 'Istimewa' },
    { min: 80, max: 89, labelArab: 'جيد جداً', labelIndo: 'Sangat Baik' },
    { min: 70, max: 79, labelArab: 'جيد', labelIndo: 'Baik' },
    { min: 60, max: 69, labelArab: 'مقبول', labelIndo: 'Cukup' },
    { min: 0, max: 59, labelArab: 'راسب', labelIndo: 'Kurang / Mengulang' },
  ];
}

export function createDefaultSettings(): SchoolSettings {
  const today = new Date().toISOString().slice(0, 10);
  return {
    SCHOOL_NAME: '',
    SCHOOL_LEVEL: 'WUSTHA',
    STATISTIC_NUMBER: '',
    NPSN: '',
    IJAZAH_CONFIG: normalizeIjazahConfig(undefined),
    SCHOOL_ADDRESS: '',
    CITY: '',
    SHEIKH_NAME: '',
    SHEIKH_SIGNATURE: '',
    PRINCIPAL_NAME: '',
    PRINCIPAL_NIP: '',
    ACTIVE_YEAR: '2026/2027',
    ACTIVE_SEMESTER: 1,
    REPORT_DATE: today,
    REPORT_SIGNATURE_OPTION: 'WALI_KELAS',
    LOGO_FILE_ID: '',
    PTS_WEIGHT: 30,
    PAS_WEIGHT: 70,
    ASSESSMENT_CATEGORIES: [
      { id: 'PTS', name: 'PTS', weight: 30, locked: false },
      { id: 'PAS', name: 'PAS', weight: 70, locked: true },
    ],
    RANK_BASIS: 'TOTAL',
    SCORE_ROUNDING: 'DECIMAL',
    SCORE_SCALE: 'PULUHAN',
    CONVERSION_ORIG_MIN: 0,
    CONVERSION_ORIG_MAX: 100,
    CONVERSION_TARGET_MIN: 75,
    CONVERSION_TARGET_MAX: 95,
    GRADE_CATEGORIES: defaultGradeCategories(),
    SYAKHSIYAH_CATEGORIES: [
      { labelArab: 'ممتاز', labelIndo: 'Istimewa' },
      { labelArab: 'جيد جداً', labelIndo: 'Sangat Baik' },
      { labelArab: 'جيد', labelIndo: 'Baik' },
      { labelArab: 'مقبول', labelIndo: 'Cukup' },
    ],
    EXTRA_CATEGORIES: [
      { labelArab: 'ممتاز', labelIndo: 'Istimewa' },
      { labelArab: 'جيد جداً', labelIndo: 'Sangat Baik' },
      { labelArab: 'جيد', labelIndo: 'Baik' },
      { labelArab: 'مقبول', labelIndo: 'Cukup' },
    ],
    APPS_SCRIPT_WEBHOOK_URL: '',
    APPS_SCRIPT_SYNC_KEY: '',
    GOOGLE_SHEET_NAME: '',
    GOOGLE_SHEET_URL: '',
    GOOGLE_AUTO_SYNC: false,
    GOOGLE_LAST_SYNC: '',
  };
}

function cleanFirestorePayload(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      out[k] = v;
    }
  }
  return out;
}

function omitKeys(obj: Record<string, unknown>, keys: string[]): Record<string, unknown> {
  const omit = new Set(keys);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (!omit.has(k) && v !== undefined) {
      out[k] = v;
    }
  }
  return out;
}

const COLLECTION_ALLOWED_KEYS: Record<string, Set<string>> = {
  app_config: new Set([
    'initialized', 'SCHOOL_NAME', 'SCHOOL_LEVEL', 'STATISTIC_NUMBER', 'NPSN', 'SCHOOL_ADDRESS', 'CITY',
    'SHEIKH_NAME', 'SHEIKH_SIGNATURE', 'PRINCIPAL_NAME', 'PRINCIPAL_NIP',
    'ACTIVE_YEAR', 'ACTIVE_SEMESTER', 'REPORT_DATE', 'REPORT_SIGNATURE_OPTION', 'LOGO_FILE_ID', 'IJAZAH_CONFIG',
    'PTS_WEIGHT', 'PAS_WEIGHT', 'ASSESSMENT_CATEGORIES', 'RANK_BASIS', 'SCORE_ROUNDING', 'SCORE_SCALE',
    'CONVERSION_ORIG_MIN', 'CONVERSION_ORIG_MAX', 'CONVERSION_TARGET_MIN', 'CONVERSION_TARGET_MAX',
    'GRADE_CATEGORIES', 'SYAKHSIYAH_CATEGORIES', 'EXTRA_CATEGORIES',
    'GOOGLE_SHEET_NAME', 'GOOGLE_SHEET_URL', 'GOOGLE_AUTO_SYNC', 'GOOGLE_LAST_SYNC',
    'createdAt', 'updatedAt',
  ]),
  role_assignments: new Set([
    'USER_ID', 'NAME', 'EMAIL', 'USERNAME', 'ROLE', 'SCHOOL_LEVEL', 'ACTIVE', 'createdAt', 'updatedAt',
  ]),
  academic_years: new Set(['YEAR_ID', 'YEAR_NAME', 'ACTIVE_SEMESTER', 'IS_ACTIVE', 'createdAt', 'updatedAt']),
  classes: new Set([
    'CLASS_ID', 'LEVEL', 'GRADE', 'CLASS_NAME', 'HOMEROOM_TEACHER', 'ACADEMIC_YEAR', 'ACTIVE', 'createdAt', 'updatedAt',
  ]),
  students: new Set([
    'STUDENT_ID', 'NIS', 'NISN', 'NIK', 'KK_NUMBER', 'NAME',
    'FATHER_NAME', 'MOTHER_NAME', 'FATHER_DECEASED', 'MOTHER_DECEASED',
    'GENDER', 'BIRTH_PLACE', 'BIRTH_DATE', 'CHILD_ORDER', 'SIBLING_COUNT', 'RELIGION', 'CLASS_ID',
    'ADDRESS', 'RT_RW', 'VILLAGE', 'DISTRICT', 'REGENCY', 'PROVINCE',
    'KEDATANGAN', 'PARENT_NAME', 'WALI_MODE', 'WALI_NAME', 'WALI_RELATION', 'WALI_ADDRESS', 'WALI_SOURCE_KEY',
    'PHOTO', 'PHONE', 'STATUS', 'STATUS_DATE', 'ENTRY_YEAR',
    'FATHER_NIK', 'MOTHER_NIK',
    'FATHER_EDU_LEVEL', 'FATHER_EDU_SCHOOL', 'MOTHER_EDU_LEVEL', 'MOTHER_EDU_SCHOOL',
    'FATHER_JOB', 'MOTHER_JOB', 'FATHER_INCOME', 'MOTHER_INCOME',
    'FATHER_ISLAMIC_ORG', 'MOTHER_ISLAMIC_ORG',
    'FATHER_NONFORMAL_EDU', 'MOTHER_NONFORMAL_EDU',
    'KK_MEMBERS',
    'PESANTREN_HISTORY', 'ACHIEVEMENTS', 'MEDICAL_HISTORY',
    'createdAt', 'updatedAt',
  ]),
  enrollments: new Set([
    'ENROLLMENT_ID', 'STUDENT_ID', 'CLASS_ID', 'ACADEMIC_YEAR', 'STATUS', 'STATUS_SEMESTER', 'STATUS_DATE',
    'PROMOTION_RESULT', 'GRADUATION_PATH', 'NEXT_CLASS_ID', 'NEXT_ACADEMIC_YEAR', 'DIPLOMA_NUMBER', 'createdAt', 'updatedAt',
  ]),
  subjects: new Set([
    'SUBJECT_ID', 'LEVEL', 'CODE', 'SUBJECT_NAME', 'SUBJECT_NAME_ARAB',
    'GROUP_NAME', 'DISPLAY_ORDER', 'ACTIVE', 'createdAt', 'updatedAt',
  ]),
  scores: new Set([
    'SCORE_ID', 'STUDENT_ID', 'SUBJECT_ID', 'CLASS_ID', 'SEMESTER', 'ACADEMIC_YEAR',
    'PTS', 'PAS', 'COMPONENT_SCORES', 'FINAL_SCORE', 'FINAL_SCORE_ARAB', 'createdAt', 'updatedAt',
  ]),
  recaps: new Set([
    'RECAP_ID', 'STUDENT_ID', 'CLASS_ID', 'SEMESTER', 'ACADEMIC_YEAR',
    'TOTAL_SCORE', 'AVERAGE_SCORE', 'AVERAGE_ARAB', 'RANK', 'PREDICATE', 'PROMOTION_STATUS', 'updatedAt',
  ]),
  extracurriculars: new Set([
    'EXTRA_ID', 'STUDENT_ID', 'SEMESTER', 'ACADEMIC_YEAR', 'ACTIVITY',
    'PREDICATE', 'DESCRIPTION', 'createdAt', 'updatedAt',
  ]),
  teacher_notes: new Set([
    'NOTE_ID', 'STUDENT_ID', 'CLASS_ID', 'SEMESTER', 'ACADEMIC_YEAR',
    'SYAKHSIYAH_SULUK', 'SYAKHSIYAH_NADHAFAH', 'SYAKHSIYAH_MUWAZHABAH',
    'SICK', 'PERMISSION', 'ABSENT', 'NOTE', 'TAHFIDZ_TYPE', 'TAHFIDZ_SCORE', 'createdAt', 'updatedAt',
  ]),
  report_files: new Set([
    'REPORT_ID', 'STUDENT_ID', 'CLASS_ID', 'SEMESTER', 'ACADEMIC_YEAR', 'READY', 'GENERATED_AT', 'updatedAt',
  ]),
};

const COLLECTION_PRIMARY_ID_KEY: Record<string, string> = {
  academic_years: 'YEAR_ID',
  classes: 'CLASS_ID',
  students: 'STUDENT_ID',
  enrollments: 'ENROLLMENT_ID',
  subjects: 'SUBJECT_ID',
  scores: 'SCORE_ID',
  recaps: 'RECAP_ID',
  extracurriculars: 'EXTRA_ID',
  teacher_notes: 'NOTE_ID',
  report_files: 'REPORT_ID',
};

const COLLECTIONS_WITH_CREATED_AT = new Set([
  'app_config', 'role_assignments', 'academic_years', 'classes', 'students',
  'enrollments', 'subjects', 'scores', 'extracurriculars', 'teacher_notes',
]);

interface DocInspection {
  createdAt?: unknown;
  needsFullReplace: boolean;
}

const docInspectionCache = new Map<string, DocInspection>();

function isValidFirestoreTimestamp(val: unknown): boolean {
  if (val === null || val === undefined || typeof val !== 'object') return false;
  return (
    val instanceof Timestamp ||
    typeof (val as { toMillis?: unknown }).toMillis === 'function'
  );
}

const COLLECTIONS_WITH_STUDENT_ID = new Set([
  'enrollments',
  'scores',
  'recaps',
  'extracurriculars',
  'teacher_notes',
  'report_files',
]);

function isValidDocIdFormat(val: unknown): boolean {
  return typeof val === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(val);
}

function inspectRawDoc(colName: string, docId: string, raw: Record<string, unknown>): DocInspection {
  const hasCreatedAtField = COLLECTIONS_WITH_CREATED_AT.has(colName);
  const validCreatedAt = !hasCreatedAtField || isValidFirestoreTimestamp(raw.createdAt);
  const idKey = COLLECTION_PRIMARY_ID_KEY[colName];
  const validPrimaryId = !idKey || (raw[idKey] === docId && isValidDocIdFormat(docId));
  const validStudentId = !COLLECTIONS_WITH_STUDENT_ID.has(colName) || isValidDocIdFormat(raw.STUDENT_ID);
  const validSubjectId = colName !== 'scores' || isValidDocIdFormat(raw.SUBJECT_ID);
  const allowedKeys = COLLECTION_ALLOWED_KEYS[colName];
  const hasExtraKeys = allowedKeys ? Object.keys(raw).some((k) => !allowedKeys.has(k)) : false;
  const info: DocInspection = {
    createdAt: validCreatedAt ? raw.createdAt : undefined,
    needsFullReplace:
      !validCreatedAt || !validPrimaryId || !validStudentId || !validSubjectId || hasExtraKeys,
  };
  docInspectionCache.set(`${colName}/${docId}`, info);
  return info;
}

function buildExistingWriteOp(
  colName: string,
  docId: string,
  ref: DocumentReference,
  fullData: Record<string, unknown>,
  immutableKeys: string[],
  inspectionOverride?: DocInspection
): BatchOp {
  const repairMeta: OpRepairMeta = { colName, docId, fullData, immutableKeys };
  const inspection = inspectionOverride ?? docInspectionCache.get(`${colName}/${docId}`);
  if (!inspection || inspection.needsFullReplace) {
    const nextData: Record<string, unknown> = { ...fullData };
    if (COLLECTIONS_WITH_CREATED_AT.has(colName)) {
      nextData.createdAt = inspection?.createdAt || serverTimestamp();
    }
    return { type: 'set', ref, data: nextData, repairMeta };
  }
  return { type: 'update', ref, data: omitKeys(fullData, immutableKeys), repairMeta };
}

async function commitSingleOp(op: BatchOp): Promise<void> {
  try {
    if (op.type === 'set') {
      await setDoc(op.ref, cleanFirestorePayload(op.data));
    } else if (op.type === 'update') {
      await updateDoc(op.ref, cleanFirestorePayload(op.data));
    } else {
      await deleteDoc(op.ref);
    }
    return;
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    if (op.type !== 'delete' && op.repairMeta && /permission/i.test(errMsg)) {
      const { colName, docId, fullData, immutableKeys } = op.repairMeta;
      const hasCreatedAt = COLLECTIONS_WITH_CREATED_AT.has(colName);
      let liveSnap;
      try {
        liveSnap = await fetchLiveDoc(op.ref);
      } catch (readErr) {
        handleFirestoreError(readErr, OperationType.GET, op.ref.path);
      }
      if (!liveSnap.exists()) {
        const createData: Record<string, unknown> = { ...fullData };
        if (hasCreatedAt) createData.createdAt = serverTimestamp();
        try {
          await setDoc(op.ref, cleanFirestorePayload(createData));
          return;
        } catch (createErr) {
          handleFirestoreError(createErr, OperationType.WRITE, op.ref.path);
        }
      } else {
        const liveInsp = inspectRawDoc(colName, docId, liveSnap.data() as Record<string, unknown>);
        const runRepairSet = async () => {
          const repairData: Record<string, unknown> = { ...fullData };
          if (hasCreatedAt) {
            repairData.createdAt = liveInsp.createdAt || serverTimestamp();
          }
          try {
            await setDoc(op.ref, cleanFirestorePayload(repairData));
          } catch (setErr) {
            const setErrMsg = setErr instanceof Error ? setErr.message : String(setErr);
            if (hasCreatedAt && liveInsp.createdAt && /permission/i.test(setErrMsg)) {
              await setDoc(
                op.ref,
                cleanFirestorePayload({ ...fullData, createdAt: serverTimestamp() })
              );
              return;
            }
            throw setErr;
          }
        };

        try {
          if (op.type === 'set' && !liveInsp.needsFullReplace) {
            try {
              await updateDoc(op.ref, cleanFirestorePayload(omitKeys(fullData, immutableKeys)));
              return;
            } catch (updErr) {
              const updMsg = updErr instanceof Error ? updErr.message : String(updErr);
              if (!/permission/i.test(updMsg)) throw updErr;
              await runRepairSet();
              return;
            }
          }
          await runRepairSet();
          return;
        } catch (finalErr) {
          let errToReport: unknown = finalErr;
          const finalMsg = finalErr instanceof Error ? finalErr.message : String(finalErr);
          if (colName === 'students' && /permission/i.test(finalMsg)) {
            try {
              const rawExisting = liveSnap.data() as Record<string, unknown>;
              const badFields: string[] = [];
              const optMax: Record<string, number> = {
                NIS: 40, NISN: 40, NIK: 40, KK_NUMBER: 40, FATHER_NAME: 150, MOTHER_NAME: 150,
                BIRTH_PLACE: 120, BIRTH_DATE: 30, CHILD_ORDER: 10, SIBLING_COUNT: 10,
                RELIGION: 40, CLASS_ID: 128, ADDRESS: 300,
                RT_RW: 30, VILLAGE: 120, DISTRICT: 120, REGENCY: 120, PROVINCE: 120,
                KEDATANGAN: 60, PARENT_NAME: 150, WALI_NAME: 150, WALI_RELATION: 80,
                WALI_ADDRESS: 300, WALI_SOURCE_KEY: 200, PHOTO: 700000, PHONE: 40, STATUS_DATE: 30, ENTRY_YEAR: 30,
                FATHER_NIK: 40, MOTHER_NIK: 40,
                FATHER_EDU_LEVEL: 60, FATHER_EDU_SCHOOL: 180, MOTHER_EDU_LEVEL: 60, MOTHER_EDU_SCHOOL: 180,
                FATHER_JOB: 120, MOTHER_JOB: 120, FATHER_INCOME: 80, MOTHER_INCOME: 80,
                FATHER_ISLAMIC_ORG: 120, MOTHER_ISLAMIC_ORG: 120,
                FATHER_NONFORMAL_EDU: 500, MOTHER_NONFORMAL_EDU: 500,
              };
              if (fullData.STUDENT_ID !== docId || !/^[a-zA-Z0-9_-]{1,128}$/.test(String(fullData.STUDENT_ID))) {
                badFields.push('STUDENT_ID');
              }
              if (typeof fullData.NAME !== 'string' || fullData.NAME.length < 1 || fullData.NAME.length > 180) {
                badFields.push('NAME');
              }
              if (fullData.GENDER !== 'L' && fullData.GENDER !== 'P') badFields.push('GENDER');
              if (fullData.STATUS !== 'AKTIF' && fullData.STATUS !== 'NONAKTIF') badFields.push('STATUS');
              for (const [k, max] of Object.entries(optMax)) {
                const v = fullData[k];
                if (v !== undefined && (typeof v !== 'string' || (utf8Encoder ? utf8Encoder.encode(v).length : v.length) > max)) {
                  badFields.push(`${k}(${typeof v}:${String(v).length})`);
                }
              }
              let rulesV2 = 'unknown';
              try {
                await getDocFromServer(doc(db, 'test', 'rules_v2'));
                rulesV2 = 'true';
              } catch {
                rulesV2 = 'false';
              }
              const extraKeys = Object.keys(rawExisting).filter((k) => !COLLECTION_ALLOWED_KEYS.students.has(k));
              const keysOk = Object.keys(fullData).every((k) => COLLECTION_ALLOWED_KEYS.students.has(k));
              const photoLen = typeof fullData.PHOTO === 'string' ? fullData.PHOTO.length : -1;
              const diagStr = [
                `rulesV2=${rulesV2}`,
                `bad=${badFields.join(',') || 'none'}`,
                `keysOk=${String(keysOk)}`,
                `extra=${extraKeys.join(',') || 'none'}`,
                `photoLen=${photoLen}`,
              ].join(' ');
              errToReport = new Error(`${finalMsg} [${diagStr}]`);
            } catch {
              // keep original error if diagnostics fail
            }
          } else if (colName === 'app_config' && /permission/i.test(finalMsg)) {
            try {
              const rawExisting = liveSnap.data() as Record<string, unknown>;
              const extraExisting = Object.keys(rawExisting).filter((k) => !COLLECTION_ALLOWED_KEYS.app_config.has(k));
              const extraFull = Object.keys(fullData).filter((k) => !COLLECTION_ALLOWED_KEYS.app_config.has(k));
              const checkSettingsShape = (obj: Record<string, unknown>): string[] => {
                const bad: string[] = [];
                if (typeof obj.initialized !== 'boolean') bad.push('initialized');
                if (typeof obj.SCHOOL_NAME !== 'string' || obj.SCHOOL_NAME.length < 1 || obj.SCHOOL_NAME.length > 200) bad.push('SCHOOL_NAME');
                if (!['WUSTHA', 'ULYA', "'ALY"].includes(String(obj.SCHOOL_LEVEL))) bad.push(`SCHOOL_LEVEL(${String(obj.SCHOOL_LEVEL)})`);
                if (typeof obj.ACTIVE_YEAR !== 'string' || obj.ACTIVE_YEAR.length < 4 || obj.ACTIVE_YEAR.length > 30) bad.push('ACTIVE_YEAR');
                if (obj.ACTIVE_SEMESTER !== 1 && obj.ACTIVE_SEMESTER !== 2) bad.push(`ACTIVE_SEMESTER(${String(obj.ACTIVE_SEMESTER)})`);
                if ('REPORT_SIGNATURE_OPTION' in obj && !['WALI_KELAS', 'WALI_SISWA', 'KOSONG'].includes(String(obj.REPORT_SIGNATURE_OPTION))) bad.push('REPORT_SIGNATURE_OPTION');
                const strCaps: Record<string, number> = {
                  STATISTIC_NUMBER: 60, NPSN: 40, SCHOOL_ADDRESS: 400, CITY: 120, SHEIKH_NAME: 150,
                  SHEIKH_SIGNATURE: 450000, PRINCIPAL_NAME: 150, PRINCIPAL_NIP: 60, REPORT_DATE: 30,
                  LOGO_FILE_ID: 450000, GOOGLE_SHEET_NAME: 200, GOOGLE_SHEET_URL: 500, GOOGLE_LAST_SYNC: 60,
                };
                for (const [k, max] of Object.entries(strCaps)) {
                  if (k in obj && (typeof obj[k] !== 'string' || (obj[k] as string).length > max)) {
                    bad.push(`${k}(${typeof obj[k]}:${typeof obj[k] === 'string' ? (obj[k] as string).length : -1})`);
                  }
                }
                if ('ASSESSMENT_CATEGORIES' in obj && (!Array.isArray(obj.ASSESSMENT_CATEGORIES) || obj.ASSESSMENT_CATEGORIES.length < 1 || obj.ASSESSMENT_CATEGORIES.length > 15)) {
                  bad.push('ASSESSMENT_CATEGORIES');
                }
                return bad;
              };
              let rulesV3 = 'unknown';
              try {
                await getDocFromServer(doc(db, 'test', 'rules_v3'));
                rulesV3 = 'true';
              } catch {
                rulesV3 = 'false';
              }
              const diagStr = [
                `rulesV3=${rulesV3}`,
                `hasCreatedAt=${String(isValidFirestoreTimestamp(rawExisting.createdAt))}`,
                `extraExisting=${extraExisting.join(',') || 'none'}`,
                `extraFull=${extraFull.join(',') || 'none'}`,
                `badExisting=${checkSettingsShape(rawExisting).join(',') || 'none'}`,
                `badFull=${checkSettingsShape(fullData).join(',') || 'none'}`,
                `reportSig=${String(fullData.REPORT_SIGNATURE_OPTION ?? '')}`,
                `reportDate=${String(fullData.REPORT_DATE ?? '')}`,
              ].join(' ');
              errToReport = new Error(`${finalMsg} [${diagStr}]`);
            } catch {
              // keep original error
            }
          }
          handleFirestoreError(
            errToReport,
            op.type === 'update' ? OperationType.UPDATE : OperationType.WRITE,
            op.ref.path
          );
        }
      }
    }

    handleFirestoreError(
      err,
      op.type === 'delete'
        ? OperationType.DELETE
        : op.type === 'update'
          ? OperationType.UPDATE
          : OperationType.WRITE,
      op.ref.path
    );
  }
}

async function commitSingleOpsConcurrent(ops: BatchOp[], concurrency = 6): Promise<void> {
  if (ops.length === 0) return;
  let index = 0;
  const workerCount = Math.min(concurrency, ops.length);
  const workers = Array.from({ length: workerCount }, async () => {
    while (index < ops.length) {
      const current = ops[index++];
      await commitSingleOp(current);
    }
  });
  await Promise.all(workers);
}

function estimateBatchOpBytes(op: BatchOp): number {
  if (op.type === 'delete') return 128;
  let bytes = 256;
  for (const [k, v] of Object.entries(op.data)) {
    bytes += k.length + 16;
    if (typeof v === 'string') {
      bytes += v.length * 2;
    } else if (Array.isArray(v) || (v && typeof v === 'object')) {
      try {
        bytes += JSON.stringify(v).length * 2;
      } catch {
        bytes += 256;
      }
    } else {
      bytes += 16;
    }
  }
  return bytes;
}

function markDocCleanInCache(docPath: string): void {
  const prev = docInspectionCache.get(docPath);
  docInspectionCache.set(docPath, {
    createdAt: prev?.createdAt,
    needsFullReplace: false,
  });
}

function syncInspectionCacheAfterOps(ops: BatchOp[]): void {
  for (const op of ops) {
    if (op.type === 'delete') {
      docInspectionCache.delete(op.ref.path);
    } else {
      markDocCleanInCache(op.ref.path);
    }
  }
}

async function commitBatchOps(ops: BatchOp[], _pathLabel: string): Promise<void> {
  if (ops.length === 0) return;
  const dedupedMap = new Map<string, BatchOp>();
  for (const op of ops) {
    dedupedMap.set(op.ref.path, op);
  }
  const uniqueOps = Array.from(dedupedMap.values());

  const curEmailLower = String(auth.currentUser?.email || '').trim().toLowerCase();
  const isZeroLookupAccount =
    (Boolean(auth.currentUser?.emailVerified) &&
      curEmailLower === BOOTSTRAP_ADMIN_EMAIL.toLowerCase()) ||
    curEmailLower === PASSWORD_GURU_EMAIL ||
    curEmailLower === PASSWORD_WALI_EMAIL;
  const MAX_OPS_PER_BATCH = isZeroLookupAccount ? 350 : 8;
  const MAX_BYTES_PER_BATCH = 4_500_000;
  const chunks: BatchOp[][] = [];
  let currentChunk: BatchOp[] = [];
  let currentBytes = 0;

  for (const op of uniqueOps) {
    const opBytes = estimateBatchOpBytes(op);
    if (
      currentChunk.length > 0 &&
      (currentChunk.length >= MAX_OPS_PER_BATCH || currentBytes + opBytes > MAX_BYTES_PER_BATCH)
    ) {
      chunks.push(currentChunk);
      currentChunk = [];
      currentBytes = 0;
    }
    currentChunk.push(op);
    currentBytes += opBytes;
  }
  if (currentChunk.length > 0) {
    chunks.push(currentChunk);
  }

  for (const slice of chunks) {
    const batch = writeBatch(db);
    for (const op of slice) {
      if (op.type === 'set') {
        batch.set(op.ref, cleanFirestorePayload(op.data));
      } else if (op.type === 'update') {
        batch.update(op.ref, cleanFirestorePayload(op.data));
      } else {
        batch.delete(op.ref);
      }
    }
    try {
      await batch.commit();
      syncInspectionCacheAfterOps(slice);
    } catch {
      await commitSingleOpsConcurrent(slice, 6);
      syncInspectionCacheAfterOps(slice);
    }
  }
}

function sanitizeIjazahConfigForAppConfig(
  rawConfig: Partial<IjazahTemplateConfig> | undefined,
  settings: SchoolSettings
): Record<string, unknown> {
  const normalized = normalizeIjazahConfig(rawConfig, settings);
  const fieldsOut: Record<string, unknown> = {};
  for (const [k, f] of Object.entries(normalized.fields)) {
    fieldsOut[k] = {
      id: trunc(f.id, 40),
      label: trunc(f.label, 80),
      text: trunc(f.text || '', 240),
      xMm: Number(f.xMm) || 0,
      yMm: Number(f.yMm) || 0,
      widthMm: Math.max(10, Number(f.widthMm) || 40),
      align: f.align,
      fontSizePt: Math.max(5, Math.min(48, Number(f.fontSizePt) || 10.5)),
      fontFamily: f.fontFamily,
      fontWeight: f.fontWeight,
      italic: Boolean(f.italic),
      color: trunc(f.color || '#111827', 30),
      visible: f.visible !== false,
    };
  }
  return {
    showBorder: Boolean(normalized.showBorder),
    showWatermark: Boolean(normalized.showWatermark),
    showEmblem: Boolean(normalized.showEmblem),
    showPhotoBox: Boolean(normalized.showPhotoBox),
    showStudentPhoto: Boolean(normalized.showStudentPhoto),
    showUnderlines: Boolean(normalized.showUnderlines),
    blankoOnly: Boolean(normalized.blankoOnly),
    emblemYMm: Number(normalized.emblemYMm) || 31,
    emblemSizeMm: Number(normalized.emblemSizeMm) || 22,
    photoBoxXMm: Number(normalized.photoBoxXMm) || 91,
    photoBoxYMm: Number(normalized.photoBoxYMm) || 216,
    fields: fieldsOut,
  };
}

function sanitizeSettingsForAppConfig(
  settings: SchoolSettings,
  initialized: boolean,
  createdAtValue: unknown
): Record<string, unknown> {
  const schoolName = trunc(settings.SCHOOL_NAME.trim() || 'eRapor Sekolah & Pesantren', 200);
  const level: SchoolLevel =
    settings.SCHOOL_LEVEL === 'ULYA' || settings.SCHOOL_LEVEL === "'ALY" ? settings.SCHOOL_LEVEL : 'WUSTHA';
  const activeYear = trunc(settings.ACTIVE_YEAR.trim() || '2026/2027', 30);
  const gradeCats = (Array.isArray(settings.GRADE_CATEGORIES) ? settings.GRADE_CATEGORIES : defaultGradeCategories())
    .slice(0, 20)
    .map((c) => ({
      min: Number(c.min) || 0,
      max: Number(c.max) || 0,
      labelArab: trunc(c.labelArab || '', 60),
      labelIndo: trunc(c.labelIndo || '', 80),
    }));
  const syakCats = (Array.isArray(settings.SYAKHSIYAH_CATEGORIES) ? settings.SYAKHSIYAH_CATEGORIES : [])
    .slice(0, 20)
    .map((c) => ({
      labelArab: trunc(c.labelArab || '', 60),
      labelIndo: trunc(c.labelIndo || '', 80),
    }));
  const extraCats = (Array.isArray(settings.EXTRA_CATEGORIES) ? settings.EXTRA_CATEGORIES : [])
    .slice(0, 20)
    .map((c) => ({
      labelArab: trunc(c.labelArab || '', 60),
      labelIndo: trunc(c.labelIndo || '', 80),
    }));

  const assessmentCats = normalizeAssessmentCategories(settings)
    .slice(0, 15)
    .map((c) => ({
      id: sanitizeFirestoreId(c.id).slice(0, 32),
      name: trunc(c.name || 'Kategori', 50),
      weight: clampNum(c.weight, 0, 100, 0),
      locked: c.id === 'PAS',
    }));
  const resolvedPtsWeight = assessmentCats.find((c) => c.id === 'PTS')?.weight ?? 0;
  const resolvedPasWeight =
    assessmentCats.find((c) => c.id === 'PAS')?.weight ?? clampNum(settings.PAS_WEIGHT, 0, 100, 70);

  return {
    initialized: Boolean(initialized),
    SCHOOL_NAME: schoolName,
    SCHOOL_LEVEL: level,
    STATISTIC_NUMBER: trunc(settings.STATISTIC_NUMBER || '', 60),
    NPSN: trunc(settings.NPSN || '', 40),
    IJAZAH_CONFIG: sanitizeIjazahConfigForAppConfig(settings.IJAZAH_CONFIG, settings),
    SCHOOL_ADDRESS: trunc(settings.SCHOOL_ADDRESS || '', 400),
    CITY: trunc(settings.CITY || '', 120),
    SHEIKH_NAME: trunc(settings.SHEIKH_NAME || '', 150),
    SHEIKH_SIGNATURE: trunc(settings.SHEIKH_SIGNATURE || '', 350000),
    PRINCIPAL_NAME: trunc(settings.PRINCIPAL_NAME || '', 150),
    PRINCIPAL_NIP: trunc(settings.PRINCIPAL_NIP || '', 60),
    ACTIVE_YEAR: activeYear.length >= 4 ? activeYear : '2026/2027',
    ACTIVE_SEMESTER: settings.ACTIVE_SEMESTER === 2 ? 2 : 1,
    REPORT_DATE: trunc(settings.REPORT_DATE || new Date().toISOString().slice(0, 10), 30),
    REPORT_SIGNATURE_OPTION:
      settings.REPORT_SIGNATURE_OPTION === 'WALI_SISWA' || settings.REPORT_SIGNATURE_OPTION === 'KOSONG'
        ? settings.REPORT_SIGNATURE_OPTION
        : 'WALI_KELAS',
    LOGO_FILE_ID: trunc(settings.LOGO_FILE_ID || '', 350000),
    PTS_WEIGHT: resolvedPtsWeight,
    PAS_WEIGHT: resolvedPasWeight,
    ASSESSMENT_CATEGORIES: assessmentCats,
    RANK_BASIS: settings.RANK_BASIS === 'AVERAGE' ? 'AVERAGE' : 'TOTAL',
    SCORE_ROUNDING: settings.SCORE_ROUNDING === 'ROUND' ? 'ROUND' : 'DECIMAL',
    SCORE_SCALE: settings.SCORE_SCALE === 'SATUAN' ? 'SATUAN' : 'PULUHAN',
    CONVERSION_ORIG_MIN: Number.isFinite(Number(settings.CONVERSION_ORIG_MIN)) ? Number(settings.CONVERSION_ORIG_MIN) : 0,
    CONVERSION_ORIG_MAX: Number.isFinite(Number(settings.CONVERSION_ORIG_MAX)) ? Number(settings.CONVERSION_ORIG_MAX) : 100,
    CONVERSION_TARGET_MIN: Number.isFinite(Number(settings.CONVERSION_TARGET_MIN)) ? Number(settings.CONVERSION_TARGET_MIN) : 75,
    CONVERSION_TARGET_MAX: Number.isFinite(Number(settings.CONVERSION_TARGET_MAX)) ? Number(settings.CONVERSION_TARGET_MAX) : 95,
    GRADE_CATEGORIES: gradeCats,
    SYAKHSIYAH_CATEGORIES: syakCats,
    EXTRA_CATEGORIES: extraCats,
    GOOGLE_SHEET_NAME: trunc(settings.GOOGLE_SHEET_NAME || '', 200),
    GOOGLE_SHEET_URL: trunc(settings.GOOGLE_SHEET_URL || '', 500),
    GOOGLE_AUTO_SYNC: Boolean(settings.GOOGLE_AUTO_SYNC),
    GOOGLE_LAST_SYNC: trunc(settings.GOOGLE_LAST_SYNC || '', 60),
    createdAt: createdAtValue || serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

function sanitizePesantrenHistory(raw: unknown): PesantrenHistoryItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 30)
    .map((item) => {
      const rec = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      return {
        name: trunc(String(rec.name || ''), 150),
        address: trunc(String(rec.address || ''), 240),
        entryYear: trunc(String(rec.entryYear || ''), 20),
        exitYear: trunc(String(rec.exitYear || ''), 20),
      };
    })
    .filter((item) => item.name || item.address || item.entryYear || item.exitYear);
}

function sanitizeStudentAchievements(raw: unknown): StudentAchievementItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 50)
    .map((item) => {
      const rec = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      return {
        title: trunc(String(rec.title || ''), 180),
        category: trunc(String(rec.category || ''), 100),
        level: trunc(String(rec.level || ''), 80),
        year: trunc(String(rec.year || ''), 20),
        notes: trunc(String(rec.notes || ''), 240),
      };
    })
    .filter((item) => item.title || item.category || item.level || item.year || item.notes);
}

function sanitizeStudentMedicalHistory(raw: unknown): StudentMedicalItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 50)
    .map((item) => {
      const rec = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      return {
        description: trunc(String(rec.description || ''), 300),
      };
    })
    .filter((item) => item.description);
}

function sanitizeKkMembers(raw: unknown): KkFamilyMember[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 30)
    .map((item, idx) => {
      const rec = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      const rawNo = Number(rec.no);
      return {
        no: Number.isFinite(rawNo) && rawNo > 0 ? Math.floor(rawNo) : idx + 1,
        nama_lengkap: trunc(String(rec.nama_lengkap || ''), 150),
        nik: trunc(String(rec.nik || ''), 30),
        jenis_kelamin: trunc(String(rec.jenis_kelamin || ''), 30),
        tempat_lahir: trunc(String(rec.tempat_lahir || ''), 100),
        tanggal_lahir: trunc(String(rec.tanggal_lahir || ''), 30),
        agama: trunc(String(rec.agama || ''), 40),
        pendidikan: trunc(String(rec.pendidikan || ''), 100),
        jenis_pekerjaan: trunc(String(rec.jenis_pekerjaan || ''), 120),
        status_perkawinan: trunc(String(rec.status_perkawinan || ''), 60),
        status_hubungan_keluarga: trunc(String(rec.status_hubungan_keluarga || ''), 80),
        kewarganegaraan: trunc(String(rec.kewarganegaraan || ''), 40),
        nama_ayah: trunc(String(rec.nama_ayah || ''), 150),
        nama_ibu: trunc(String(rec.nama_ibu || ''), 150),
      };
    })
    .filter(
      (item) =>
        Boolean(item.nama_lengkap) ||
        Boolean(item.nik) ||
        Boolean(item.status_hubungan_keluarga) ||
        Boolean(item.nama_ayah) ||
        Boolean(item.nama_ibu)
    );
}

function sanitizeStudentDoc(stu: Student, createdAtValue?: unknown): Record<string, unknown> {
  const normStu = normalizeStudentWaliFields(stu);
  const waliMode: WaliMode =
    normStu.WALI_MODE && ['AYAH', 'IBU', 'ORANG_TUA_LAIN', 'ORANG_TUA', 'MANUAL'].includes(normStu.WALI_MODE)
      ? normStu.WALI_MODE
      : 'AYAH';
  return {
    STUDENT_ID: sanitizeFirestoreId(normStu.STUDENT_ID),
    NIS: trunc(normStu.NIS || '', 40),
    NISN: trunc(normStu.NISN || '', 40),
    NIK: trunc(normStu.NIK || '', 40),
    KK_NUMBER: trunc(normStu.KK_NUMBER || '', 40),
    NAME: trunc(toProperCase(normStu.NAME) || 'Tanpa Nama', 180),
    FATHER_NAME: trunc(normStu.FATHER_NAME || '', 150),
    MOTHER_NAME: trunc(normStu.MOTHER_NAME || '', 150),
    FATHER_DECEASED: Boolean(normStu.FATHER_DECEASED),
    MOTHER_DECEASED: Boolean(normStu.MOTHER_DECEASED),
    GENDER: normStu.GENDER === 'P' ? 'P' : 'L',
    BIRTH_PLACE: trunc(normStu.BIRTH_PLACE || '', 120),
    BIRTH_DATE: trunc(normStu.BIRTH_DATE || '', 30),
    CHILD_ORDER: trunc(String(normStu.CHILD_ORDER ?? ''), 10),
    SIBLING_COUNT: trunc(String(normStu.SIBLING_COUNT ?? ''), 10),
    RELIGION: trunc(normStu.RELIGION || 'Islam', 40),
    CLASS_ID: normStu.CLASS_ID ? sanitizeFirestoreId(normStu.CLASS_ID) : '',
    ADDRESS: trunc(normStu.ADDRESS || '', 300),
    RT_RW: trunc(normStu.RT_RW || '', 30),
    VILLAGE: trunc(normStu.VILLAGE || '', 120),
    DISTRICT: trunc(normStu.DISTRICT || '', 120),
    REGENCY: trunc(normStu.REGENCY || '', 120),
    PROVINCE: trunc(normStu.PROVINCE || '', 120),
    KEDATANGAN: trunc(normStu.KEDATANGAN || '', 60),
    PARENT_NAME: trunc(normStu.PARENT_NAME || '', 150),
    WALI_MODE: waliMode,
    WALI_NAME: trunc(normStu.WALI_NAME || '', 150),
    WALI_RELATION: trunc(normStu.WALI_RELATION || '', 80),
    WALI_ADDRESS: trunc(normStu.WALI_ADDRESS || '', 300),
    WALI_SOURCE_KEY: trunc(normStu.WALI_SOURCE_KEY || '', 200),
    PHOTO: trunc(stu.PHOTO || '', 700000),
    PHONE: trunc(stu.PHONE || '', 40),
    STATUS: stu.STATUS === 'NONAKTIF' ? 'NONAKTIF' : 'AKTIF',
    STATUS_DATE: trunc(stu.STATUS_DATE || '', 30),
    ENTRY_YEAR: trunc(stu.ENTRY_YEAR || '', 30),
    FATHER_NIK: trunc(stu.FATHER_NIK || '', 40),
    MOTHER_NIK: trunc(stu.MOTHER_NIK || '', 40),
    FATHER_EDU_LEVEL: trunc(stu.FATHER_EDU_LEVEL || '', 60),
    FATHER_EDU_SCHOOL: trunc(stu.FATHER_EDU_SCHOOL || '', 180),
    MOTHER_EDU_LEVEL: trunc(stu.MOTHER_EDU_LEVEL || '', 60),
    MOTHER_EDU_SCHOOL: trunc(stu.MOTHER_EDU_SCHOOL || '', 180),
    FATHER_JOB: trunc(stu.FATHER_JOB || '', 120),
    MOTHER_JOB: trunc(stu.MOTHER_JOB || '', 120),
    FATHER_INCOME: trunc(stu.FATHER_INCOME || '', 80),
    MOTHER_INCOME: trunc(stu.MOTHER_INCOME || '', 80),
    FATHER_ISLAMIC_ORG: trunc(stu.FATHER_ISLAMIC_ORG || '', 120),
    MOTHER_ISLAMIC_ORG: trunc(stu.MOTHER_ISLAMIC_ORG || '', 120),
    FATHER_NONFORMAL_EDU: trunc(stu.FATHER_NONFORMAL_EDU || '', 500),
    MOTHER_NONFORMAL_EDU: trunc(stu.MOTHER_NONFORMAL_EDU || '', 500),
    KK_MEMBERS: sanitizeKkMembers(stu.KK_MEMBERS),
    PESANTREN_HISTORY: sanitizePesantrenHistory(stu.PESANTREN_HISTORY),
    ACHIEVEMENTS: sanitizeStudentAchievements(stu.ACHIEVEMENTS),
    MEDICAL_HISTORY: sanitizeStudentMedicalHistory(stu.MEDICAL_HISTORY),
    createdAt: createdAtValue || serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

function sanitizeEnrollmentDoc(
  enr: Enrollment,
  createdAtValue?: unknown
): { id: string; data: Record<string, unknown> } {
  const stuId = sanitizeFirestoreId(enr.STUDENT_ID);
  const year = trunc(enr.ACADEMIC_YEAR || '2026/2027', 30);
  const id = makeEnrollmentId(stuId, year);
  const promo: PromotionResult =
    enr.PROMOTION_RESULT && ['BELUM', 'NAIK', 'TINGGAL', 'LULUS', 'PINDAH'].includes(enr.PROMOTION_RESULT)
      ? enr.PROMOTION_RESULT
      : 'BELUM';
  const gradPath: GraduationPath =
    enr.GRADUATION_PATH && ['KE_ULYA', 'KHIDMAH', 'PINDAH'].includes(enr.GRADUATION_PATH)
      ? enr.GRADUATION_PATH
      : '';
  const statusSemester =
    enr.STATUS_SEMESTER === 1 || enr.STATUS_SEMESTER === 2 ? enr.STATUS_SEMESTER : 0;
  return {
    id,
    data: {
      ENROLLMENT_ID: id,
      STUDENT_ID: stuId,
      CLASS_ID: enr.CLASS_ID ? sanitizeFirestoreId(enr.CLASS_ID) : '',
      ACADEMIC_YEAR: year.length >= 4 ? year : '2026/2027',
      STATUS: enr.STATUS === 'NONAKTIF' ? 'NONAKTIF' : 'AKTIF',
      STATUS_SEMESTER: statusSemester,
      STATUS_DATE: trunc(enr.STATUS_DATE || '', 30),
      PROMOTION_RESULT: promo,
      GRADUATION_PATH: gradPath,
      NEXT_CLASS_ID: enr.NEXT_CLASS_ID ? sanitizeFirestoreId(enr.NEXT_CLASS_ID) : '',
      NEXT_ACADEMIC_YEAR: trunc(enr.NEXT_ACADEMIC_YEAR || '', 30),
      DIPLOMA_NUMBER: trunc(enr.DIPLOMA_NUMBER || '', 80),
      createdAt: createdAtValue || serverTimestamp(),
      updatedAt: serverTimestamp(),
    },
  };
}

function sanitizeClassDoc(cls: SchoolClass, createdAtValue?: unknown): Record<string, unknown> {
  const level: SchoolLevel =
    cls.LEVEL === 'ULYA' || cls.LEVEL === "'ALY" ? cls.LEVEL : 'WUSTHA';
  const year = trunc(cls.ACADEMIC_YEAR || '2026/2027', 30);
  return {
    CLASS_ID: sanitizeFirestoreId(cls.CLASS_ID),
    LEVEL: level,
    GRADE: trunc((cls.GRADE || '1').trim() || '1', 20),
    CLASS_NAME: trunc((cls.CLASS_NAME || 'Kelas').trim() || 'Kelas', 80),
    HOMEROOM_TEACHER: trunc(cls.HOMEROOM_TEACHER || '', 150),
    ACADEMIC_YEAR: year.length >= 4 ? year : '2026/2027',
    ACTIVE: cls.ACTIVE !== false,
    createdAt: createdAtValue || serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

function sanitizeSubjectDoc(sub: Subject, createdAtValue?: unknown): Record<string, unknown> {
  return {
    SUBJECT_ID: sanitizeFirestoreId(sub.SUBJECT_ID),
    LEVEL: trunc((sub.LEVEL || 'WUSTHA').trim() || 'WUSTHA', 80),
    CODE: trunc(sub.CODE || '', 40),
    SUBJECT_NAME: trunc(formatSubjectName(sub.SUBJECT_NAME) || 'Mapel', 150),
    SUBJECT_NAME_ARAB: trunc(sub.SUBJECT_NAME_ARAB || '', 150),
    GROUP_NAME: trunc(sub.GROUP_NAME || '', 100),
    DISPLAY_ORDER: clampNum(sub.DISPLAY_ORDER, 0, 9999, 1),
    ACTIVE: sub.ACTIVE !== false,
    createdAt: createdAtValue || serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

function sanitizeAcademicYearDoc(yr: AcademicYear, createdAtValue?: unknown): Record<string, unknown> {
  const name = trunc((yr.YEAR_NAME || '2026/2027').trim(), 30);
  return {
    YEAR_ID: sanitizeFirestoreId(yr.YEAR_ID),
    YEAR_NAME: name.length >= 4 ? name : '2026/2027',
    ACTIVE_SEMESTER: yr.ACTIVE_SEMESTER === 2 ? 2 : 1,
    IS_ACTIVE: Boolean(yr.IS_ACTIVE),
    createdAt: createdAtValue || serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

function sanitizeScoreDoc(sc: Score, createdAtValue?: unknown): Record<string, unknown> {
  const year = trunc(sc.ACADEMIC_YEAR || '2026/2027', 30);
  const compScores: Record<string, number | null> = {};
  if (sc.COMPONENT_SCORES && typeof sc.COMPONENT_SCORES === 'object') {
    for (const [k, v] of Object.entries(sc.COMPONENT_SCORES).slice(0, 15)) {
      const cleanKey = sanitizeFirestoreId(k).slice(0, 32);
      if (cleanKey) {
        compScores[cleanKey] = clampScoreOrNull(v);
      }
    }
  }
  return {
    SCORE_ID: sanitizeFirestoreId(sc.SCORE_ID),
    STUDENT_ID: sanitizeFirestoreId(sc.STUDENT_ID),
    SUBJECT_ID: sanitizeFirestoreId(sc.SUBJECT_ID),
    CLASS_ID: sanitizeFirestoreId(sc.CLASS_ID || 'CLS_DEFAULT'),
    SEMESTER: sc.SEMESTER === 2 ? 2 : 1,
    ACADEMIC_YEAR: year.length >= 4 ? year : '2026/2027',
    PTS: clampScoreOrNull(sc.PTS),
    PAS: clampScoreOrNull(sc.PAS),
    ...(Object.keys(compScores).length > 0 ? { COMPONENT_SCORES: compScores } : {}),
    FINAL_SCORE: clampScoreOrNull(sc.FINAL_SCORE),
    FINAL_SCORE_ARAB: trunc(sc.FINAL_SCORE_ARAB || '', 200),
    createdAt: createdAtValue || serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

function sanitizeRecapDoc(rec: Recap): Record<string, unknown> {
  const year = trunc(rec.ACADEMIC_YEAR || '2026/2027', 30);
  const promo: PromotionResult =
    rec.PROMOTION_STATUS && ['BELUM', 'NAIK', 'TINGGAL', 'LULUS', 'PINDAH'].includes(rec.PROMOTION_STATUS)
      ? rec.PROMOTION_STATUS
      : 'BELUM';
  return {
    RECAP_ID: sanitizeFirestoreId(rec.RECAP_ID),
    STUDENT_ID: sanitizeFirestoreId(rec.STUDENT_ID),
    CLASS_ID: sanitizeFirestoreId(rec.CLASS_ID),
    SEMESTER: rec.SEMESTER === 2 ? 2 : 1,
    ACADEMIC_YEAR: year.length >= 4 ? year : '2026/2027',
    TOTAL_SCORE: Math.max(0, Number(rec.TOTAL_SCORE) || 0),
    AVERAGE_SCORE: clampNum(rec.AVERAGE_SCORE, 0, 100, 0),
    AVERAGE_ARAB: trunc(rec.AVERAGE_ARAB || '', 200),
    RANK: Math.max(0, Number(rec.RANK) || 0),
    PREDICATE: trunc(rec.PREDICATE || '', 80),
    PROMOTION_STATUS: promo,
    updatedAt: serverTimestamp(),
  };
}

function sanitizeExtraDoc(ext: Extracurricular, createdAtValue?: unknown): Record<string, unknown> {
  const year = trunc(ext.ACADEMIC_YEAR || '2026/2027', 30);
  return {
    EXTRA_ID: sanitizeFirestoreId(ext.EXTRA_ID),
    STUDENT_ID: sanitizeFirestoreId(ext.STUDENT_ID),
    SEMESTER: ext.SEMESTER === 2 ? 2 : 1,
    ACADEMIC_YEAR: year.length >= 4 ? year : '2026/2027',
    ACTIVITY: trunc((ext.ACTIVITY || 'Kegiatan').trim() || 'Kegiatan', 150),
    PREDICATE: trunc(ext.PREDICATE || '', 80),
    DESCRIPTION: trunc(ext.DESCRIPTION || '', 400),
    createdAt: createdAtValue || serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

function sanitizeTeacherNoteDoc(note: TeacherNote, createdAtValue?: unknown): Record<string, unknown> {
  const year = trunc(note.ACADEMIC_YEAR || '2026/2027', 30);
  return {
    NOTE_ID: sanitizeFirestoreId(note.NOTE_ID),
    STUDENT_ID: sanitizeFirestoreId(note.STUDENT_ID),
    CLASS_ID: sanitizeFirestoreId(note.CLASS_ID || 'CLS_DEFAULT'),
    SEMESTER: note.SEMESTER === 2 ? 2 : 1,
    ACADEMIC_YEAR: year.length >= 4 ? year : '2026/2027',
    SYAKHSIYAH_SULUK: trunc(note.SYAKHSIYAH_SULUK || '', 60),
    SYAKHSIYAH_NADHAFAH: trunc(note.SYAKHSIYAH_NADHAFAH || '', 60),
    SYAKHSIYAH_MUWAZHABAH: trunc(note.SYAKHSIYAH_MUWAZHABAH || '', 60),
    SICK: clampNum(note.SICK, 0, 366, 0),
    PERMISSION: clampNum(note.PERMISSION, 0, 366, 0),
    ABSENT: clampNum(note.ABSENT, 0, 366, 0),
    NOTE: trunc(note.NOTE || '', 600),
    TAHFIDZ_TYPE: trunc(note.TAHFIDZ_TYPE || '', 60),
    TAHFIDZ_SCORE: clampScoreOrNull(note.TAHFIDZ_SCORE),
    createdAt: createdAtValue || serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

function sanitizeReportFileDoc(rf: ReportFile): Record<string, unknown> {
  const year = trunc(rf.ACADEMIC_YEAR || '2026/2027', 30);
  return {
    REPORT_ID: sanitizeFirestoreId(rf.REPORT_ID),
    STUDENT_ID: sanitizeFirestoreId(rf.STUDENT_ID),
    CLASS_ID: sanitizeFirestoreId(rf.CLASS_ID || 'CLS_DEFAULT'),
    SEMESTER: rf.SEMESTER === 2 ? 2 : 1,
    ACADEMIC_YEAR: year.length >= 4 ? year : '2026/2027',
    READY: Boolean(rf.READY),
    GENERATED_AT: trunc(rf.GENERATED_AT || '', 60),
    updatedAt: serverTimestamp(),
  };
}

function stripSystemMeta<T>(raw: Record<string, unknown>): T {
  const { createdAt: _c, updatedAt: _u, ...rest } = raw;
  return rest as T;
}

function createAuditLogOp(
  action: string,
  detail: string,
  userOverride?: PublicUser
): { op: BatchOp; log: AuditLog } | null {
  const fbUser = auth.currentUser;
  if (!fbUser) return null;
  const activeUser = userOverride || cachedCurrentUser;
  const logId = genDocId('LOG');
  const nowIso = new Date().toISOString();
  const username = trunc(activeUser?.USERNAME || activeUser?.NAME || fbUser.email || 'user', 150) || 'user';
  const role = trunc(activeUser?.ROLE || 'ADMIN', 40) || 'ADMIN';
  const cleanAction = trunc(action || 'ACTION', 80) || 'ACTION';
  const cleanDetail = trunc(detail || '-', 500) || '-';
  const payload = {
    LOG_ID: logId,
    TIMESTAMP: trunc(nowIso, 60),
    USER_ID: sanitizeFirestoreId(fbUser.uid),
    USERNAME: username,
    ROLE: role,
    ACTION: cleanAction,
    DETAIL: cleanDetail,
    createdAt: serverTimestamp(),
  };
  return {
    op: { type: 'set', ref: doc(db, 'audit_logs', logId), data: payload },
    log: {
      LOG_ID: logId,
      TIMESTAMP: payload.TIMESTAMP,
      USER_ID: payload.USER_ID,
      USERNAME: username,
      ROLE: role,
      ACTION: cleanAction,
      DETAIL: cleanDetail,
    },
  };
}

function appendAuditLogToSnapshot(
  snapshot: BootstrapPayload,
  log: AuditLog | null | undefined
): void {
  if (!log) return;
  snapshot.AUDIT_LOGS = [log, ...snapshot.AUDIT_LOGS].slice(0, 300);
}

async function writeAuditLog(action: string, detail: string, userOverride?: PublicUser): Promise<void> {
  const created = createAuditLogOp(action, detail, userOverride);
  if (!created || created.op.type !== 'set') return;
  try {
    await setDoc(created.op.ref, created.op.data);
    if (cachedBootstrap) {
      appendAuditLogToSnapshot(cachedBootstrap, created.log);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, created.op.ref.path);
  }
}

let cachedCurrentUser: PublicUser | null = null;
let syncedAccessSignature: string | null = null;
let cachedBootstrap: BootstrapPayload | null = null;
let cachedBootstrapOwnerKey: string | null = null;
let bootstrapInFlight: Promise<BootstrapPayload> | null = null;
let lastLocalSettingsWriteAt = 0;

export function resetBootstrapCache(): void {
  cachedBootstrap = null;
  cachedBootstrapOwnerKey = null;
  bootstrapInFlight = null;
  docInspectionCache.clear();
}

export function invalidateBootstrapCache(): void {
  cachedBootstrap = null;
  cachedBootstrapOwnerKey = null;
}

export function markLocalSettingsMutation(): void {
  lastLocalSettingsWriteAt = Date.now();
}

export function getLastLocalSettingsWriteAt(): number {
  return lastLocalSettingsWriteAt;
}

export function getCachedCurrentUser(): PublicUser | null {
  return cachedCurrentUser;
}

export async function resolveCurrentUserAccess(forceSync = false): Promise<FirestoreUserAccess> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.email) {
    cachedCurrentUser = null;
    syncedAccessSignature = null;
    resetBootstrapCache();
    return { authorized: false, user: null, email: '', reason: 'Belum login.' };
  }
  const email = fbUser.email.trim();
  const emailLower = email.toLowerCase();
  const ownerKey = `${fbUser.uid}::${emailLower}`;
  if (cachedBootstrapOwnerKey && cachedBootstrapOwnerKey !== ownerKey) {
    resetBootstrapCache();
  }
  const isBootstrap = emailLower === BOOTSTRAP_ADMIN_EMAIL.toLowerCase();
  const hasPasswordProvider = fbUser.providerData.some((p) => p.providerId === 'password');
  const isPasswordGuru = hasPasswordProvider && emailLower === PASSWORD_GURU_EMAIL;
  const isPasswordWali = hasPasswordProvider && emailLower === PASSWORD_WALI_EMAIL;
  const isPasswordStaff = isPasswordGuru || isPasswordWali;
  const roleKey = emailToRoleKey(email);

  let roleSnapData: Record<string, unknown> | null = null;
  if (!isPasswordStaff) {
    try {
      const snap = await getDoc(doc(db, 'role_assignments', roleKey));
      if (snap.exists()) {
        roleSnapData = snap.data() as Record<string, unknown>;
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `role_assignments/${roleKey}`);
    }
  }

  if (!isBootstrap && !isPasswordStaff) {
    if (!roleSnapData) {
      cachedCurrentUser = null;
      syncedAccessSignature = null;
      return {
        authorized: false,
        user: null,
        email,
        reason: `Email Google "${email}" belum terdaftar di sistem sekolah. Hubungi Admin untuk menambahkan email Anda.`,
      };
    }
    if (roleSnapData.ACTIVE !== true) {
      cachedCurrentUser = null;
      syncedAccessSignature = null;
      return {
        authorized: false,
        user: null,
        email,
        reason: `Akun "${email}" saat ini dinonaktifkan oleh Admin.`,
      };
    }
  }

  const resolvedRole: UserRole = isBootstrap
    ? 'ADMIN'
    : isPasswordGuru
      ? 'GURU'
      : isPasswordWali
        ? 'WALI_KELAS'
        : (['ADMIN', 'WALI_KELAS', 'GURU', 'KEPALA_SEKOLAH'].includes(String(roleSnapData?.ROLE))
            ? String(roleSnapData?.ROLE)
            : 'GURU') as UserRole;

  if ((resolvedRole === 'ADMIN' || resolvedRole === 'KEPALA_SEKOLAH') && !fbUser.emailVerified) {
    cachedCurrentUser = null;
    syncedAccessSignature = null;
    return {
      authorized: false,
      user: null,
      email,
      reason: 'Akun Admin dan Kepala Sekolah wajib login menggunakan email Google aktif yang terverifikasi.',
    };
  }

  const userId = roleSnapData?.USER_ID ? String(roleSnapData.USER_ID) : sanitizeFirestoreId(fbUser.uid);
  const resolvedName = trunc(
    isPasswordGuru
      ? 'Guru (Akses Password)'
      : isPasswordWali
        ? 'Wali Kelas (Akses Password)'
        : String(roleSnapData?.NAME || fbUser.displayName || email.split('@')[0] || 'Pengguna'),
    150
  );
  const resolvedUsername = trunc(
    isPasswordGuru
      ? 'gurualwa'
      : isPasswordWali
        ? 'walialwa'
        : String(roleSnapData?.USERNAME || email.split('@')[0] || 'user'),
    120
  );
  const resolvedLevel = trunc(String(roleSnapData?.SCHOOL_LEVEL || 'WUSTHA'), 40);

  const signature = `${fbUser.uid}|${emailLower}|${resolvedRole}|${resolvedName}|${resolvedLevel}`;
  const needsSync = forceSync || syncedAccessSignature !== signature || (isBootstrap && !roleSnapData);

  if (needsSync) {
    if (isBootstrap) {
      try {
        const adminRef = doc(db, 'admins', fbUser.uid);
        const adminSnap = await getDoc(adminRef);
        if (!adminSnap.exists()) {
          await setDoc(adminRef, {
            uid: fbUser.uid,
            email: trunc(email, 200),
            createdAt: serverTimestamp(),
          });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `admins/${fbUser.uid}`);
      }

      if (!roleSnapData) {
        try {
          await setDoc(doc(db, 'role_assignments', roleKey), {
            USER_ID: userId,
            NAME: resolvedName,
            EMAIL: trunc(email, 200),
            USERNAME: resolvedUsername,
            ROLE: 'ADMIN',
            SCHOOL_LEVEL: resolvedLevel,
            ACTIVE: true,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `role_assignments/${roleKey}`);
        }
      }
    }

    try {
      const profileRef = doc(db, 'user_profiles', fbUser.uid);
      const profileSnap = await getDoc(profileRef);
      if (profileSnap.exists()) {
        await updateDoc(profileRef, {
          NAME: resolvedName,
          EMAIL: trunc(email, 200),
          USERNAME: resolvedUsername,
          ROLE: resolvedRole,
          SCHOOL_LEVEL: resolvedLevel,
          ACTIVE: true,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(profileRef, {
          UID: fbUser.uid,
          USER_ID: userId,
          NAME: resolvedName,
          EMAIL: trunc(email, 200),
          USERNAME: resolvedUsername,
          ROLE: resolvedRole,
          SCHOOL_LEVEL: resolvedLevel,
          ACTIVE: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      syncedAccessSignature = signature;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `user_profiles/${fbUser.uid}`);
    }
  }

  const pubUser: PublicUser = {
    USER_ID: userId,
    NAME: resolvedName,
    EMAIL: email,
    USERNAME: resolvedUsername,
    ROLE: resolvedRole,
    SCHOOL_LEVEL: resolvedLevel,
    ACTIVE: true,
  };
  cachedCurrentUser = pubUser;
  return { authorized: true, user: pubUser, email };
}

export async function checkAppInitializedFromFirestore(): Promise<{
  initialized: boolean;
  schoolName: string;
  activeYear: string;
  activeSemester: 1 | 2;
}> {
  try {
    const snap = await getDoc(doc(db, 'app_config', 'settings'));
    if (!snap.exists()) {
      return { initialized: false, schoolName: '', activeYear: '2026/2027', activeSemester: 1 };
    }
    const data = snap.data() as Partial<SchoolSettings> & { initialized?: boolean };
    return {
      initialized: Boolean(data.initialized),
      schoolName: String(data.SCHOOL_NAME || ''),
      activeYear: String(data.ACTIVE_YEAR || '2026/2027'),
      activeSemester: data.ACTIVE_SEMESTER === 2 ? 2 : 1,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'app_config/settings');
  }
}

export type BootstrapPayload = Omit<ERaporDatabase, 'initialized'> & { user: PublicUser };

function cloneBootstrapPayload(src: BootstrapPayload): BootstrapPayload {
  return {
    user: { ...src.user },
    SETTINGS: { ...src.SETTINGS },
    ACADEMIC_YEARS: src.ACADEMIC_YEARS.map((y) => ({ ...y })),
    USERS: src.USERS.map((u) => ({ ...u })),
    CLASSES: src.CLASSES.map((c) => ({ ...c })),
    STUDENTS: src.STUDENTS.map((s) => ({ ...s })),
    ENROLLMENTS: src.ENROLLMENTS.map((e) => ({ ...e })),
    SUBJECTS: src.SUBJECTS.map((sub) => ({ ...sub })),
    SCORES: src.SCORES.map((sc) => ({
      ...sc,
      ...(sc.COMPONENT_SCORES ? { COMPONENT_SCORES: { ...sc.COMPONENT_SCORES } } : {}),
    })),
    RECAP: src.RECAP.map((r) => ({ ...r })),
    EXTRACURRICULAR: src.EXTRACURRICULAR.map((ex) => ({ ...ex })),
    TEACHER_NOTES: src.TEACHER_NOTES.map((n) => ({ ...n })),
    REPORT_FILES: src.REPORT_FILES.map((rf) => ({ ...rf })),
    AUDIT_LOGS: src.AUDIT_LOGS.map((l) => ({ ...l })),
  };
}

function getCurrentOwnerKey(): string | null {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.email) return null;
  return `${fbUser.uid}::${fbUser.email.trim().toLowerCase()}`;
}

function commitMutationSnapshot(nextSnapshot: BootstrapPayload): void {
  const ownerKey = getCurrentOwnerKey();
  if (!ownerKey) return;
  cachedBootstrap = cloneBootstrapPayload(nextSnapshot);
  cachedBootstrapOwnerKey = ownerKey;
}

async function getMutationSnapshot(): Promise<BootstrapPayload> {
  const ownerKey = getCurrentOwnerKey();
  if (cachedBootstrap && ownerKey && cachedBootstrapOwnerKey === ownerKey) {
    return cloneBootstrapPayload(cachedBootstrap);
  }
  const loaded = await fetchBootstrapFromFirestore(false);
  return cloneBootstrapPayload(loaded);
}

export async function fetchBootstrapFromFirestore(forceRefresh = false): Promise<BootstrapPayload> {
  const ownerKey = getCurrentOwnerKey();
  if (!forceRefresh && cachedBootstrap && ownerKey && cachedBootstrapOwnerKey === ownerKey) {
    return cloneBootstrapPayload(cachedBootstrap);
  }
  if (!forceRefresh && bootstrapInFlight) {
    const resolved = await bootstrapInFlight;
    return cloneBootstrapPayload(resolved);
  }

  const run = (async (): Promise<BootstrapPayload> => {
    const access = await resolveCurrentUserAccess();
    if (!access.authorized || !access.user) {
      throw new Error(access.reason || 'Akses ditolak.');
    }
    const activeUser = access.user;
    const isAdmin = activeUser.ROLE === 'ADMIN';

    const readCol = async <T>(colName: string): Promise<T[]> => {
      try {
        const snap = await getDocs(collection(db, colName));
        const primaryKey = COLLECTION_PRIMARY_ID_KEY[colName];
        return snap.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          inspectRawDoc(colName, d.id, data);
          const cleaned = stripSystemMeta<Record<string, unknown>>(data);
          if (primaryKey && !cleaned[primaryKey]) {
            cleaned[primaryKey] = d.id;
          }
          return cleaned as T;
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, colName);
      }
    };

    const settingsPromise = getDoc(doc(db, 'app_config', 'settings')).then((sSnap) => {
      if (!sSnap.exists()) return null;
      const data = sSnap.data() as Record<string, unknown>;
      inspectRawDoc('app_config', 'settings', data);
      return data;
    }).catch((err) => {
      handleFirestoreError(err, OperationType.GET, 'app_config/settings');
    });

    const secretPromise = isAdmin
      ? getDoc(doc(db, 'admin_secrets', 'sheets'))
          .then((secSnap) =>
            secSnap.exists()
              ? (secSnap.data() as { APPS_SCRIPT_WEBHOOK_URL?: string; APPS_SCRIPT_SYNC_KEY?: string })
              : {}
          )
          .catch((err) => {
            handleFirestoreError(err, OperationType.GET, 'admin_secrets/sheets');
          })
      : Promise.resolve<{ APPS_SCRIPT_WEBHOOK_URL?: string; APPS_SCRIPT_SYNC_KEY?: string }>({});

    const usersPromise: Promise<ERaporDatabase['USERS']> = isAdmin
      ? getDocs(collection(db, 'role_assignments'))
          .then((uSnap) =>
            uSnap.docs.map((d) => {
              const data = d.data() as Record<string, unknown>;
              inspectRawDoc('role_assignments', d.id, data);
              const raw = stripSystemMeta<PublicUser>(data);
              return {
                ...raw,
                PASSWORD_HASH: '',
                SALT: '',
              };
            })
          )
          .catch((err) => {
            handleFirestoreError(err, OperationType.LIST, 'role_assignments');
          })
      : Promise.resolve([]);

    const logsPromise: Promise<AuditLog[]> = isAdmin
      ? getDocs(query(collection(db, 'audit_logs'), orderBy('createdAt', 'desc'), limit(300)))
          .then((lSnap) =>
            lSnap.docs.map((d) => stripSystemMeta<AuditLog>(d.data() as Record<string, unknown>))
          )
          .catch((err) => {
            handleFirestoreError(err, OperationType.LIST, 'audit_logs');
          })
      : Promise.resolve([]);

    const [
      settingsDocData,
      secretData,
      users,
      auditLogs,
      academicYears,
      classes,
      students,
      enrollments,
      subjects,
      scores,
      recaps,
      extracurriculars,
      teacherNotes,
      reportFiles,
    ] = await Promise.all([
      settingsPromise,
      secretPromise,
      usersPromise,
      logsPromise,
      readCol<AcademicYear>('academic_years'),
      readCol<SchoolClass>('classes'),
      readCol<Student>('students'),
      readCol<Enrollment>('enrollments'),
      readCol<Subject>('subjects'),
      readCol<Score>('scores'),
      readCol<Recap>('recaps'),
      readCol<Extracurricular>('extracurriculars'),
      readCol<TeacherNote>('teacher_notes'),
      readCol<ReportFile>('report_files'),
    ]);

    const defaultSettings = createDefaultSettings();
    const rawMergedSettings: SchoolSettings = {
      ...defaultSettings,
      ...(settingsDocData ? stripSystemMeta<Partial<SchoolSettings>>(settingsDocData) : {}),
      APPS_SCRIPT_WEBHOOK_URL: String(secretData.APPS_SCRIPT_WEBHOOK_URL || ''),
      APPS_SCRIPT_SYNC_KEY: String(secretData.APPS_SCRIPT_SYNC_KEY || ''),
    };
    const normalizedCats = normalizeAssessmentCategories(rawMergedSettings);
    const mergedSettings: SchoolSettings = {
      ...rawMergedSettings,
      STATISTIC_NUMBER: String(rawMergedSettings.STATISTIC_NUMBER || ''),
      IJAZAH_CONFIG: normalizeIjazahConfig(rawMergedSettings.IJAZAH_CONFIG, rawMergedSettings),
      ASSESSMENT_CATEGORIES: normalizedCats,
      PTS_WEIGHT: normalizedCats.find((c) => c.id === 'PTS')?.weight ?? rawMergedSettings.PTS_WEIGHT,
      PAS_WEIGHT: normalizedCats.find((c) => c.id === 'PAS')?.weight ?? rawMergedSettings.PAS_WEIGHT,
    };

    const normalizedStudents = students.map((s) =>
      normalizeStudentWaliFields({
        ...s,
        NAME: toProperCase(s.NAME) || s.NAME,
      })
    );
    const sortedSubjects = subjects
      .map((sub) => ({
        ...sub,
        SUBJECT_NAME: formatSubjectName(sub.SUBJECT_NAME) || sub.SUBJECT_NAME,
      }))
      .sort((a, b) => (a.DISPLAY_ORDER || 0) - (b.DISPLAY_ORDER || 0));
    const payload: BootstrapPayload = {
      user: activeUser,
      SETTINGS: mergedSettings,
      ACADEMIC_YEARS: sortAcademicYearsAsc(academicYears),
      USERS: users,
      CLASSES: sortClasses(classes),
      STUDENTS: normalizedStudents,
      ENROLLMENTS: enrollments,
      SUBJECTS: sortedSubjects,
      SCORES: scores,
      RECAP: recaps,
      EXTRACURRICULAR: extracurriculars,
      TEACHER_NOTES: teacherNotes,
      REPORT_FILES: reportFiles,
      AUDIT_LOGS: auditLogs,
    };

    if (recaps.length > 0) {
      const liveMap = new Map<string, Recap>();
      const combos = new Set<string>();
      recaps.forEach((r) => combos.add(`${r.CLASS_ID}::${r.SEMESTER}::${r.ACADEMIC_YEAR}`));
      combos.forEach((key) => {
        const [cid, semStr, yr] = key.split('::');
        const res = computeRecapsForClassInMemory(payload, cid, Number(semStr) as 1 | 2, yr);
        res.upserts.forEach((u) => liveMap.set(u.RECAP_ID, u));
      });
      payload.RECAP = recaps.map((r) => liveMap.get(r.RECAP_ID) || r);
    }

    cachedBootstrap = payload;
    cachedBootstrapOwnerKey = getCurrentOwnerKey();
    return payload;
  })();

  bootstrapInFlight = run;
  try {
    const resolved = await run;
    return cloneBootstrapPayload(resolved);
  } finally {
    bootstrapInFlight = null;
  }
}

// ---------- Score & Recap Computation Helpers ----------

function calculateFinalScore(
  pts: number | null,
  pas: number | null,
  ptsWeight: number,
  pasWeight: number,
  roundingMode: ScoreRoundingMode = 'DECIMAL'
): number | null {
  if (pts === null && pas === null) return null;
  const p1 = pts ?? 0;
  const p2 = pas ?? 0;
  const val = (p1 * ptsWeight + p2 * pasWeight) / 100;
  return applyScoreRounding(val, roundingMode);
}

function matchGradePredicate(score: number, categories: GradeCategory[], gender: 'L' | 'P'): string {
  const rounded = Math.round(score);
  const sorted = [...categories].sort((a, b) => b.min - a.min);
  const found =
    sorted.find((c) => score >= c.min && score <= c.max) ||
    sorted.find((c) => rounded >= c.min && rounded <= c.max) ||
    sorted[sorted.length - 1];
  return found ? applyMuannatsPredicate(found.labelArab, gender) : '';
}

function parseSubjectLevels(levelStr: string): string[] {
  return String(levelStr || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function computeRecapsForClassInMemory(
  snapshot: Omit<ERaporDatabase, 'initialized'>,
  classId: string,
  semester: 1 | 2,
  academicYear: string
): { upserts: Recap[]; deleteIds: string[] } {
  const cls = snapshot.CLASSES.find((c) => c.CLASS_ID === classId);
  if (!cls) return { upserts: [], deleteIds: [] };

  const classStudents = resolveStudentsForYear(
    snapshot.STUDENTS,
    snapshot.ENROLLMENTS,
    academicYear,
    snapshot.SETTINGS.ACTIVE_YEAR,
    semester,
    snapshot.CLASSES
  ).filter((s) => s.inWorkingYear && s.CLASS_ID === classId && s.STATUS === 'AKTIF');

  const levelSubjects = snapshot.SUBJECTS.filter(
    (sub) => sub.ACTIVE && parseSubjectLevels(sub.LEVEL).includes(cls.LEVEL)
  );
  const subjectIds = new Set(levelSubjects.map((s) => s.SUBJECT_ID));

  const oldRecapIds = new Set(
    snapshot.RECAP.filter(
      (r) => r.CLASS_ID === classId && r.SEMESTER === semester && r.ACADEMIC_YEAR === academicYear
    ).map((r) => r.RECAP_ID)
  );

  const computed: Array<{
    student: Student;
    total: number;
    avg: number;
    promotion: PromotionResult;
  }> = [];

  const mode: ScoreRoundingMode = snapshot.SETTINGS.SCORE_ROUNDING === 'ROUND' ? 'ROUND' : 'DECIMAL';

  for (const stu of classStudents) {
    const stuScores = snapshot.SCORES.filter(
      (sc) =>
        sc.STUDENT_ID === stu.STUDENT_ID &&
        sc.SEMESTER === semester &&
        sc.ACADEMIC_YEAR === academicYear &&
        subjectIds.has(sc.SUBJECT_ID) &&
        sc.FINAL_SCORE !== null
    );
    const total = applyScoreRounding(
      stuScores.reduce((acc, sc) => acc + (sc.FINAL_SCORE ?? 0), 0),
      mode
    );
    const denom = stuScores.length;
    const avg = denom > 0 ? applyScoreRounding(total / denom, mode) : 0;
    const enr = snapshot.ENROLLMENTS.find(
      (e) => e.STUDENT_ID === stu.STUDENT_ID && e.CLASS_ID === classId && e.ACADEMIC_YEAR === academicYear
    );
    computed.push({
      student: stu,
      total,
      avg,
      promotion: enr?.PROMOTION_RESULT || 'BELUM',
    });
  }

  const basis = snapshot.SETTINGS.RANK_BASIS || 'TOTAL';
  computed.sort((a, b) => {
    const va = basis === 'AVERAGE' ? a.avg : a.total;
    const vb = basis === 'AVERAGE' ? b.avg : b.total;
    return vb - va;
  });

  const upserts: Recap[] = [];
  const nextIds = new Set<string>();
  let currentRank = 0;
  let lastMetric: number | null = null;

  computed.forEach((item, idx) => {
    const metric = basis === 'AVERAGE' ? item.avg : item.total;
    const hasAnyScore = snapshot.SCORES.some(
      (s) => s.STUDENT_ID === item.student.STUDENT_ID && s.SEMESTER === semester && s.ACADEMIC_YEAR === academicYear
    );
    if (metric === 0 && !hasAnyScore) {
      currentRank = idx + 1;
    } else if (lastMetric === null || metric < lastMetric) {
      currentRank = idx + 1;
      lastMetric = metric;
    }

    const recapId = makeRecapId(item.student.STUDENT_ID, academicYear, semester);
    nextIds.add(recapId);
    upserts.push({
      RECAP_ID: recapId,
      STUDENT_ID: item.student.STUDENT_ID,
      CLASS_ID: classId,
      SEMESTER: semester,
      ACADEMIC_YEAR: academicYear,
      TOTAL_SCORE: item.total,
      AVERAGE_SCORE: item.avg,
      AVERAGE_ARAB: numberToArabicWords(item.avg),
      RANK: currentRank,
      PREDICATE:
        item.avg > 0 ? matchGradePredicate(item.avg, snapshot.SETTINGS.GRADE_CATEGORIES, item.student.GENDER) : '',
      PROMOTION_STATUS: item.promotion,
    });
  });

  const deleteIds = Array.from(oldRecapIds).filter((id) => !nextIds.has(id));
  return { upserts, deleteIds };
}

function isRecapEqual(a: Recap, b: Recap): boolean {
  return (
    a.CLASS_ID === b.CLASS_ID &&
    a.SEMESTER === b.SEMESTER &&
    a.ACADEMIC_YEAR === b.ACADEMIC_YEAR &&
    a.TOTAL_SCORE === b.TOTAL_SCORE &&
    a.AVERAGE_SCORE === b.AVERAGE_SCORE &&
    (a.AVERAGE_ARAB || '') === (b.AVERAGE_ARAB || '') &&
    a.RANK === b.RANK &&
    (a.PREDICATE || '') === (b.PREDICATE || '') &&
    (a.PROMOTION_STATUS || 'BELUM') === (b.PROMOTION_STATUS || 'BELUM')
  );
}

function upsertRecapOp(
  r: Recap,
  existingRecapIds: Set<string>,
  existingRecapById?: Map<string, Recap>
): BatchOp | null {
  const prev = existingRecapById?.get(r.RECAP_ID);
  if (prev && isRecapEqual(prev, r)) {
    return null;
  }
  const ref = doc(db, 'recaps', r.RECAP_ID);
  const fullData = sanitizeRecapDoc(r);
  return existingRecapIds.has(r.RECAP_ID)
    ? buildExistingWriteOp('recaps', r.RECAP_ID, ref, fullData, ['RECAP_ID', 'STUDENT_ID'])
    : { type: 'set', ref, data: fullData };
}

function applyRecapResultToSnapshot(
  snapshot: Omit<ERaporDatabase, 'initialized'>,
  res: { upserts: Recap[]; deleteIds: string[] }
): void {
  if (res.upserts.length === 0 && res.deleteIds.length === 0) return;
  const deleteSet = new Set(res.deleteIds);
  const upsertMap = new Map(res.upserts.map((r) => [r.RECAP_ID, r]));
  const next: Recap[] = [];
  for (const r of snapshot.RECAP) {
    if (deleteSet.has(r.RECAP_ID)) continue;
    const updated = upsertMap.get(r.RECAP_ID);
    if (updated) {
      next.push(updated);
      upsertMap.delete(r.RECAP_ID);
    } else {
      next.push(r);
    }
  }
  for (const remaining of upsertMap.values()) {
    next.push(remaining);
  }
  snapshot.RECAP = next;
}

function buildAllRecapsOps(
  snapshot: Omit<ERaporDatabase, 'initialized'>,
  mutateSnapshot = true
): BatchOp[] {
  const existingRecapById = new Map(snapshot.RECAP.map((r) => [r.RECAP_ID, r]));
  const existingRecapIds = new Set(existingRecapById.keys());
  const combos = new Set<string>();
  snapshot.CLASSES.forEach((c) => {
    combos.add(`${c.CLASS_ID}::1::${c.ACADEMIC_YEAR}`);
    combos.add(`${c.CLASS_ID}::2::${c.ACADEMIC_YEAR}`);
  });
  const ops: BatchOp[] = [];
  const allUpserts: Recap[] = [];
  const upsertIds = new Set<string>();
  const deleteIds = new Set<string>();

  combos.forEach((key) => {
    const [cid, semStr, yr] = key.split('::');
    const res = computeRecapsForClassInMemory(snapshot, cid, Number(semStr) as 1 | 2, yr);
    res.upserts.forEach((r) => {
      upsertIds.add(r.RECAP_ID);
      allUpserts.push(r);
      const op = upsertRecapOp(r, existingRecapIds, existingRecapById);
      if (op) ops.push(op);
    });
    res.deleteIds.forEach((id) => deleteIds.add(id));
  });

  const finalDeleteIds: string[] = [];
  deleteIds.forEach((id) => {
    if (!upsertIds.has(id)) {
      finalDeleteIds.push(id);
      ops.push({ type: 'delete', ref: doc(db, 'recaps', id) });
    }
  });

  if (mutateSnapshot) {
    applyRecapResultToSnapshot(snapshot, { upserts: allUpserts, deleteIds: finalDeleteIds });
  }
  return ops;
}

// ---------- Proxy Helpers for Stateless Server Routes ----------

async function callProxyJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Permintaan proxy gagal (${res.status})`);
  }
  return data;
}

async function parseNikOfflineClient(nik: string): Promise<{
  valid?: boolean;
  gender?: Gender;
  birthDate?: string;
  district?: string;
  regency?: string;
  province?: string;
}> {
  try {
    const res = await fetch(`/api/wilayah/parse-nik?nik=${encodeURIComponent(nik)}`);
    if (!res.ok) return {};
    return (await res.json()) as {
      valid?: boolean;
      gender?: Gender;
      birthDate?: string;
      district?: string;
      regency?: string;
      province?: string;
    };
  } catch {
    return {};
  }
}

async function parseNiksOfflineClient(niks: string[]): Promise<
  Array<{
    valid?: boolean;
    gender?: Gender;
    birthDate?: string;
    district?: string;
    regency?: string;
    province?: string;
  }>
> {
  if (niks.length === 0) return [];
  try {
    const res = await fetch('/api/wilayah/parse-niks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ niks }),
    });
    if (!res.ok) return niks.map(() => ({}));
    const json = (await res.json()) as {
      results?: Array<{
        valid?: boolean;
        gender?: Gender;
        birthDate?: string;
        district?: string;
        regency?: string;
        province?: string;
      }>;
    };
    return json.results || niks.map(() => ({}));
  } catch {
    return niks.map(() => ({}));
  }
}

async function maybeAutoSyncToSheets(settingsOverride?: SchoolSettings): Promise<void> {
  const current = cachedCurrentUser;
  if (!current || current.ROLE !== 'ADMIN') return;
  const knownSettings = settingsOverride || cachedBootstrap?.SETTINGS;
  if (knownSettings) {
    if (!knownSettings.GOOGLE_AUTO_SYNC || !knownSettings.APPS_SCRIPT_WEBHOOK_URL?.trim()) {
      return;
    }
    void syncPushFromFirestore(true).catch(() => {});
    return;
  }
  try {
    const sSnap = await getDoc(doc(db, 'app_config', 'settings'));
    if (!sSnap.exists() || !sSnap.data().GOOGLE_AUTO_SYNC) return;
    const secSnap = await getDoc(doc(db, 'admin_secrets', 'sheets'));
    if (!secSnap.exists()) return;
    const webhookUrl = String(secSnap.data().APPS_SCRIPT_WEBHOOK_URL || '').trim();
    if (!webhookUrl) return;
    void syncPushFromFirestore(true).catch(() => {});
  } catch {
    // non-fatal background auto-sync
  }
}

// ---------- Setup & Restore ----------

export async function setupNewSchoolInFirestore(payload: {
  schoolName: string;
  schoolLevel: SchoolLevel;
  npsn?: string;
  schoolAddress?: string;
  city?: string;
  sheikhName?: string;
  principalName?: string;
  principalNip?: string;
  activeYear: string;
  adminName?: string;
  createSampleData?: boolean;
}): Promise<{ user: PublicUser }> {
  const access = await resolveCurrentUserAccess();
  if (!access.authorized || !access.user || access.user.ROLE !== 'ADMIN') {
    throw new Error('Hanya Administrator terverifikasi yang dapat melakukan Setup Awal.');
  }
  const schoolName = String(payload.schoolName || '').trim();
  if (!schoolName) throw new Error('Nama sekolah (Arab) wajib diisi.');

  const level: SchoolLevel =
    payload.schoolLevel === 'ULYA' || payload.schoolLevel === "'ALY" ? payload.schoolLevel : 'WUSTHA';
  const yearName = String(payload.activeYear || '2026/2027').trim() || '2026/2027';

  const settings = createDefaultSettings();
  settings.SCHOOL_NAME = schoolName;
  settings.SCHOOL_LEVEL = level;
  settings.NPSN = String(payload.npsn || '').trim();
  settings.SCHOOL_ADDRESS = String(payload.schoolAddress || '').trim();
  settings.CITY = String(payload.city || '').trim();
  settings.SHEIKH_NAME = String(payload.sheikhName || '').trim();
  settings.PRINCIPAL_NAME = String(payload.principalName || '').trim();
  settings.PRINCIPAL_NIP = String(payload.principalNip || '').trim();
  settings.ACTIVE_YEAR = yearName;
  settings.ACTIVE_SEMESTER = 1;

  const yearId = genDocId('YR');
  const yr: AcademicYear = {
    YEAR_ID: yearId,
    YEAR_NAME: yearName,
    ACTIVE_SEMESTER: 1,
    IS_ACTIVE: true,
  };

  const settingsRef = doc(db, 'app_config', 'settings');
  const settingsSnap = await getDoc(settingsRef);
  const settingsInspection = settingsSnap.exists()
    ? inspectRawDoc('app_config', 'settings', settingsSnap.data() as Record<string, unknown>)
    : undefined;
  const settingsData = sanitizeSettingsForAppConfig(
    settings,
    true,
    settingsSnap.exists() ? settingsSnap.data().createdAt : serverTimestamp()
  );
  const ops: BatchOp[] = [
    settingsSnap.exists()
      ? buildExistingWriteOp('app_config', 'settings', settingsRef, settingsData, ['createdAt'], settingsInspection)
      : {
          type: 'set',
          ref: settingsRef,
          data: settingsData,
        },
    {
      type: 'set',
      ref: doc(db, 'academic_years', yearId),
      data: sanitizeAcademicYearDoc(yr),
    },
  ];

  // Update admin display name if provided
  const fbUser = auth.currentUser!;
  const roleKey = emailToRoleKey(fbUser.email || '');
  const adminName = trunc((payload.adminName || access.user.NAME).trim() || access.user.NAME, 150);
  const roleRef = doc(db, 'role_assignments', roleKey);
  const roleSnap = await getDoc(roleRef);
  if (roleSnap.exists()) {
    const roleInspection = inspectRawDoc('role_assignments', roleKey, roleSnap.data() as Record<string, unknown>);
    ops.push(
      buildExistingWriteOp(
        'role_assignments',
        roleKey,
        roleRef,
        {
          USER_ID: access.user.USER_ID,
          NAME: adminName,
          EMAIL: trunc(fbUser.email || '', 200),
          USERNAME: access.user.USERNAME,
          ROLE: 'ADMIN',
          SCHOOL_LEVEL: level,
          ACTIVE: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        ['USER_ID', 'createdAt'],
        roleInspection
      )
    );
  } else {
    ops.push({
      type: 'set',
      ref: roleRef,
      data: {
        USER_ID: access.user.USER_ID,
        NAME: adminName,
        EMAIL: trunc(fbUser.email || '', 200),
        USERNAME: access.user.USERNAME,
        ROLE: 'ADMIN',
        SCHOOL_LEVEL: level,
        ACTIVE: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    });
  }

  if (payload.createSampleData) {
    const c1: SchoolClass = {
      CLASS_ID: 'CLS-1A',
      LEVEL: level,
      GRADE: '1',
      CLASS_NAME: `1 ${level === "'ALY" ? 'Aly' : level === 'ULYA' ? 'Ulya' : 'Wustha'} A`,
      HOMEROOM_TEACHER: 'Ust. Ahmad Syafiq, S.Pd.I',
      ACADEMIC_YEAR: yearName,
      ACTIVE: true,
    };
    const c2: SchoolClass = {
      CLASS_ID: 'CLS-2A',
      LEVEL: level,
      GRADE: '2',
      CLASS_NAME: `2 ${level === "'ALY" ? 'Aly' : level === 'ULYA' ? 'Ulya' : 'Wustha'} A`,
      HOMEROOM_TEACHER: 'Ust. Muhammad Ridwan',
      ACADEMIC_YEAR: yearName,
      ACTIVE: true,
    };

    const subjects: Subject[] = [
      { SUBJECT_ID: 'SUB-01', LEVEL: "WUSTHA, ULYA, 'ALY", CODE: 'NAHWU', SUBJECT_NAME: 'Nahwu', SUBJECT_NAME_ARAB: 'النحو', GROUP_NAME: 'Bahasa Arab', DISPLAY_ORDER: 1, ACTIVE: true },
      { SUBJECT_ID: 'SUB-02', LEVEL: "WUSTHA, ULYA, 'ALY", CODE: 'SHARF', SUBJECT_NAME: 'Sharf', SUBJECT_NAME_ARAB: 'الصرف', GROUP_NAME: 'Bahasa Arab', DISPLAY_ORDER: 2, ACTIVE: true },
      { SUBJECT_ID: 'SUB-03', LEVEL: "WUSTHA, ULYA, 'ALY", CODE: 'FIQH', SUBJECT_NAME: 'Fiqih', SUBJECT_NAME_ARAB: 'الفقه', GROUP_NAME: 'Syariah', DISPLAY_ORDER: 3, ACTIVE: true },
      { SUBJECT_ID: 'SUB-04', LEVEL: "WUSTHA, ULYA, 'ALY", CODE: 'TAFSIR', SUBJECT_NAME: 'Tafsir', SUBJECT_NAME_ARAB: 'التفسير', GROUP_NAME: 'Al-Quran', DISPLAY_ORDER: 4, ACTIVE: true },
      { SUBJECT_ID: 'SUB-05', LEVEL: "WUSTHA, ULYA, 'ALY", CODE: 'HADITS', SUBJECT_NAME: 'Hadits', SUBJECT_NAME_ARAB: 'الحديث', GROUP_NAME: 'Dirasah', DISPLAY_ORDER: 5, ACTIVE: true },
      { SUBJECT_ID: 'SUB-06', LEVEL: "WUSTHA, ULYA, 'ALY", CODE: 'AKHLAK', SUBJECT_NAME: 'Akhlak', SUBJECT_NAME_ARAB: 'الأخلاق', GROUP_NAME: 'Tarbiyah', DISPLAY_ORDER: 6, ACTIVE: true },
    ];

    const sampleSeeds = [
      {
        id: 'STU-001',
        nis: '2026001',
        nisn: '0098765401',
        nik: '3302011505120001',
        kk: '3302011001100001',
        name: 'Ahmad Fauzan Hakim',
        father: 'H. Abdullah Hakim',
        mother: 'Hj. Siti Aminah',
        birthPlace: 'Banyumas',
        address: 'Jl. Pesantren No. 12',
        village: 'Karangpucung',
        phone: '081234567801',
        gender: 'L' as Gender,
      },
      {
        id: 'STU-002',
        nis: '2026002',
        nisn: '0098765402',
        nik: '3515085808120002',
        kk: '3515081202110002',
        name: 'Aisyah Zahra Maulida',
        father: 'K.H. Manshur Ali',
        mother: 'Nyai Fatimah Az-Zahra',
        birthPlace: 'Sidoarjo',
        address: 'Jl. KH. Mukmin No. 45',
        village: 'Sidoklumpuk',
        phone: '081234567802',
        gender: 'P' as Gender,
      },
      {
        id: 'STU-003',
        nis: '2026003',
        nisn: '0098765403',
        nik: '3201012203120003',
        kk: '3201011403100003',
        name: 'Muhammad Zayd Al-Farisi',
        father: 'Ust. Sulaiman Al-Farisi',
        mother: 'Khadijah Nur',
        birthPlace: 'Bogor',
        address: 'Jl. Raya Cibinong No. 8',
        village: 'Cibinong',
        phone: '081234567803',
        gender: 'L' as Gender,
      },
    ];

    const parsedList = await parseNiksOfflineClient(sampleSeeds.map((s) => s.nik));
    const today = new Date().toISOString().slice(0, 10);

    const students: Student[] = [];
    const enrollments: Enrollment[] = [];
    const scores: Score[] = [];
    const notes: TeacherNote[] = [];
    const extras: Extracurricular[] = [];

    sampleSeeds.forEach((item, idx) => {
      const parsed = parsedList[idx] || {};
      const stu: Student = {
        STUDENT_ID: item.id,
        NIS: item.nis,
        NISN: item.nisn,
        NIK: item.nik,
        KK_NUMBER: item.kk,
        NAME: item.name,
        FATHER_NAME: item.father,
        MOTHER_NAME: item.mother,
        GENDER: parsed.gender || item.gender,
        BIRTH_PLACE: item.birthPlace,
        BIRTH_DATE: parsed.birthDate || '2012-05-15',
        RELIGION: 'Islam',
        CLASS_ID: c1.CLASS_ID,
        ADDRESS: item.address,
        RT_RW: '002/004',
        VILLAGE: item.village,
        DISTRICT: parsed.district || 'Purwokerto Selatan',
        REGENCY: parsed.regency || 'Kabupaten Banyumas',
        PROVINCE: parsed.province || 'Jawa Tengah',
        KEDATANGAN: '2024-07-15',
        PARENT_NAME: item.father,
        WALI_MODE: 'AYAH',
        WALI_NAME: item.father,
        WALI_RELATION: 'Ayah Kandung',
        WALI_ADDRESS: item.address,
        PHOTO: '',
        PHONE: item.phone,
        STATUS: 'AKTIF',
        STATUS_DATE: today,
        ENTRY_YEAR: yearName,
      };
      students.push(stu);
      ops.push({ type: 'set', ref: doc(db, 'students', stu.STUDENT_ID), data: sanitizeStudentDoc(stu) });

      const enr: Enrollment = {
        STUDENT_ID: stu.STUDENT_ID,
        CLASS_ID: c1.CLASS_ID,
        ACADEMIC_YEAR: yearName,
        STATUS: 'AKTIF',
        PROMOTION_RESULT: 'BELUM',
        NEXT_CLASS_ID: '',
        NEXT_ACADEMIC_YEAR: '',
      };
      enrollments.push(enr);
    });

    // Classes & Subjects
    ops.push({ type: 'set', ref: doc(db, 'classes', c1.CLASS_ID), data: sanitizeClassDoc(c1) });
    ops.push({ type: 'set', ref: doc(db, 'classes', c2.CLASS_ID), data: sanitizeClassDoc(c2) });
    subjects.forEach((sub) => {
      ops.push({ type: 'set', ref: doc(db, 'subjects', sub.SUBJECT_ID), data: sanitizeSubjectDoc(sub) });
    });

    // Commit students/classes/subjects first so existsAfter(student) holds across batches
    await commitBatchOps(ops, 'setup_core');

    const depOps: BatchOp[] = [];
    enrollments.forEach((enr) => {
      const sanitized = sanitizeEnrollmentDoc(enr);
      depOps.push({ type: 'set', ref: doc(db, 'enrollments', sanitized.id), data: sanitized.data });
    });

    students.forEach((stu, idx) => {
      subjects.forEach((sub, sIdx) => {
        const pts = 82 + ((idx * 3 + sIdx * 2) % 15);
        const pas = 84 + ((idx * 4 + sIdx * 3) % 14);
        const fin = calculateFinalScore(pts, pas, settings.PTS_WEIGHT, settings.PAS_WEIGHT, settings.SCORE_ROUNDING);
        const sc: Score = {
          SCORE_ID: makeScoreId(stu.STUDENT_ID, sub.SUBJECT_ID, yearName, 1),
          STUDENT_ID: stu.STUDENT_ID,
          SUBJECT_ID: sub.SUBJECT_ID,
          CLASS_ID: c1.CLASS_ID,
          SEMESTER: 1,
          ACADEMIC_YEAR: yearName,
          PTS: pts,
          PAS: pas,
          FINAL_SCORE: fin,
          FINAL_SCORE_ARAB: fin !== null ? numberToArabicWords(fin) : '',
        };
        scores.push(sc);
        depOps.push({ type: 'set', ref: doc(db, 'scores', sc.SCORE_ID), data: sanitizeScoreDoc(sc) });
      });

      const note: TeacherNote = {
        NOTE_ID: makeNoteId(stu.STUDENT_ID, yearName, 1),
        STUDENT_ID: stu.STUDENT_ID,
        CLASS_ID: c1.CLASS_ID,
        SEMESTER: 1,
        ACADEMIC_YEAR: yearName,
        SYAKHSIYAH_SULUK: 'ممتاز',
        SYAKHSIYAH_NADHAFAH: 'جيد جداً',
        SYAKHSIYAH_MUWAZHABAH: 'ممتاز',
        SICK: idx === 1 ? 1 : 0,
        PERMISSION: 0,
        ABSENT: 0,
        NOTE:
          idx === 1
            ? 'طالبة مجتهدة ومواظبة على دروسها، بارك الله في علمها.'
            : 'طالب مجتهد ومواظب على الحضور والمذاكرة، وفقه الله.',
        TAHFIDZ_TYPE: idx === 2 ? 'بالغيب' : 'بالنظر',
        TAHFIDZ_SCORE: 88 + idx * 3,
      };
      notes.push(note);
      depOps.push({ type: 'set', ref: doc(db, 'teacher_notes', note.NOTE_ID), data: sanitizeTeacherNoteDoc(note) });

      if (idx !== 2) {
        const ext: Extracurricular = {
          EXTRA_ID: genDocId('EXT'),
          STUDENT_ID: stu.STUDENT_ID,
          SEMESTER: 1,
          ACADEMIC_YEAR: yearName,
          ACTIVITY: idx === 0 ? 'الخط العربي (Kaligrafi)' : 'الخطابة (Muhadharah)',
          PREDICATE: 'ممتاز',
          DESCRIPTION: 'Aktif berlatih setiap pekan dan menunjukkan kemajuan pesat.',
        };
        extras.push(ext);
        depOps.push({ type: 'set', ref: doc(db, 'extracurriculars', ext.EXTRA_ID), data: sanitizeExtraDoc(ext) });
      }
    });

    const recapRes = computeRecapsForClassInMemory(
      {
        SETTINGS: settings,
        ACADEMIC_YEARS: [yr],
        USERS: [],
        CLASSES: [c1, c2],
        STUDENTS: students,
        ENROLLMENTS: enrollments,
        SUBJECTS: subjects,
        SCORES: scores,
        RECAP: [],
        EXTRACURRICULAR: extras,
        TEACHER_NOTES: notes,
        REPORT_FILES: [],
        AUDIT_LOGS: [],
      },
      c1.CLASS_ID,
      1,
      yearName
    );
    recapRes.upserts.forEach((r) => {
      depOps.push({ type: 'set', ref: doc(db, 'recaps', r.RECAP_ID), data: sanitizeRecapDoc(r) });
    });

    await commitBatchOps(depOps, 'setup_sample_details');
  } else {
    await commitBatchOps(ops, 'setup_core');
  }

  const updatedUser = { ...access.user, NAME: adminName, SCHOOL_LEVEL: level };
  cachedCurrentUser = updatedUser;
  syncedAccessSignature = null;
  invalidateBootstrapCache();
  await writeAuditLog('SETUP_INITIALIZED', `Inisialisasi sekolah ${schoolName} (${yearName})`, updatedUser);
  return { user: updatedUser };
}

function findSettingsValue(rows: unknown[] | undefined, key: string): string {
  if (!Array.isArray(rows)) return '';
  const found = rows.find((r) => (r as { KEY?: string }).KEY === key) as { VALUE?: unknown } | undefined;
  return found?.VALUE !== undefined && found?.VALUE !== null ? String(found.VALUE).replace(/^'+/, '') : '';
}

export async function previewSheetsViaProxy(webhookUrl: string, syncKey: string) {
  const res = await callProxyJson<{
    ok: boolean;
    data: Record<string, unknown[]>;
    sheetName?: string;
    sheetUrl?: string;
  }>('/api/sheets-proxy/pull', { webhookUrl: webhookUrl.trim(), syncKey: syncKey.trim() });

  const tables = res.data || {};
  const settingsRows = Array.isArray(tables.SETTINGS) ? tables.SETTINGS : [];
  const schoolName = findSettingsValue(settingsRows, 'SCHOOL_NAME');
  const activeYear = findSettingsValue(settingsRows, 'ACTIVE_YEAR') || '2026/2027';
  const lastSync = findSettingsValue(settingsRows, 'GOOGLE_LAST_SYNC');
  const academicYears = Array.isArray(tables.ACADEMIC_YEARS) ? tables.ACADEMIC_YEARS : [];
  const classes = Array.isArray(tables.CLASSES) ? tables.CLASSES : [];
  const students = Array.isArray(tables.STUDENTS) ? tables.STUDENTS : [];
  const subjects = Array.isArray(tables.SUBJECTS) ? tables.SUBJECTS : [];
  const scores = Array.isArray(tables.SCORES) ? tables.SCORES : [];
  const users = Array.isArray(tables.USERS) ? tables.USERS : [];
  const adminRow = users.find((u) => String((u as { ROLE?: string }).ROLE || '').toUpperCase() === 'ADMIN') as
    | { NAME?: unknown; USERNAME?: unknown }
    | undefined;

  if (!schoolName && students.length === 0 && classes.length === 0 && subjects.length === 0) {
    throw new Error('Spreadsheet terhubung, tetapi belum berisi data database eRapor.');
  }

  return {
    ok: true,
    sheetName: res.sheetName || '',
    schoolName,
    activeYear,
    lastSync,
    suggestedAdminName: adminRow?.NAME ? String(adminRow.NAME) : '',
    suggestedAdminUsername: adminRow?.USERNAME ? String(adminRow.USERNAME) : '',
    counts: {
      academicYears: academicYears.length,
      classes: classes.length,
      students: students.length,
      subjects: subjects.length,
      scores: scores.length,
    },
  };
}

function parseImportedTablesToSnapshot(
  tables: Record<string, unknown[]>,
  currentSettings: SchoolSettings,
  preserveWebhook: boolean
): {
  settings: SchoolSettings;
  academicYears: AcademicYear[];
  classes: SchoolClass[];
  students: Student[];
  enrollments: Enrollment[];
  subjects: Subject[];
  scores: Score[];
  extracurriculars: Extracurricular[];
  teacherNotes: TeacherNote[];
  reportFiles: ReportFile[];
  staffRows: Array<{
    USER_ID: string;
    NAME: string;
    EMAIL: string;
    USERNAME: string;
    ROLE: UserRole;
    SCHOOL_LEVEL: string;
    ACTIVE: boolean;
  }>;
} {
  let settings: SchoolSettings = { ...currentSettings };

  if (Array.isArray(tables.SETTINGS) && tables.SETTINGS.length > 0) {
    const prevWebhook = settings.APPS_SCRIPT_WEBHOOK_URL;
    const prevKey = settings.APPS_SCRIPT_SYNC_KEY;
    const prevAuto = settings.GOOGLE_AUTO_SYNC;
    const prevSheetName = settings.GOOGLE_SHEET_NAME;
    const prevSheetUrl = settings.GOOGLE_SHEET_URL;
    const nextSettings = { ...settings } as Record<string, unknown>;

    tables.SETTINGS.forEach((row) => {
      const r = row as { KEY?: string; VALUE?: unknown };
      if (!r.KEY) return;
      const k = r.KEY;
      const v = r.VALUE ?? '';
      if (
        k === 'GRADE_CATEGORIES' ||
        k === 'SYAKHSIYAH_CATEGORIES' ||
        k === 'EXTRA_CATEGORIES' ||
        k === 'ASSESSMENT_CATEGORIES'
      ) {
        try {
          const parsed = typeof v === 'string' ? JSON.parse(v) : v;
          if (Array.isArray(parsed)) nextSettings[k] = parsed;
        } catch {
          // ignore
        }
      } else if (
        k === 'PTS_WEIGHT' ||
        k === 'PAS_WEIGHT' ||
        k === 'ACTIVE_SEMESTER' ||
        k === 'CONVERSION_ORIG_MIN' ||
        k === 'CONVERSION_ORIG_MAX' ||
        k === 'CONVERSION_TARGET_MIN' ||
        k === 'CONVERSION_TARGET_MAX'
      ) {
        const num = Number(v);
        if (Number.isFinite(num)) nextSettings[k] = num;
      } else if (k === 'GOOGLE_AUTO_SYNC') {
        nextSettings[k] = v === true || String(v) === 'true';
      } else {
        nextSettings[k] = String(v).replace(/^'+/, '');
      }
    });
    settings = nextSettings as unknown as SchoolSettings;
    if (preserveWebhook) {
      if (prevWebhook && !settings.APPS_SCRIPT_WEBHOOK_URL) settings.APPS_SCRIPT_WEBHOOK_URL = prevWebhook;
      if (prevKey && !settings.APPS_SCRIPT_SYNC_KEY) settings.APPS_SCRIPT_SYNC_KEY = prevKey;
      if (prevAuto) settings.GOOGLE_AUTO_SYNC = true;
      if (prevSheetName && !settings.GOOGLE_SHEET_NAME) settings.GOOGLE_SHEET_NAME = prevSheetName;
      if (prevSheetUrl && !settings.GOOGLE_SHEET_URL) settings.GOOGLE_SHEET_URL = prevSheetUrl;
    }
  }

  const academicYears: AcademicYear[] = Array.isArray(tables.ACADEMIC_YEARS)
    ? tables.ACADEMIC_YEARS.map((y) => {
        const item = y as Record<string, unknown>;
        return {
          YEAR_ID: sanitizeFirestoreId(String(item.YEAR_ID || genDocId('YR'))),
          YEAR_NAME: String(item.YEAR_NAME || settings.ACTIVE_YEAR || '2026/2027').trim(),
          ACTIVE_SEMESTER: Number(item.ACTIVE_SEMESTER) === 2 ? 2 : 1,
          IS_ACTIVE: String(item.IS_ACTIVE) === 'true' || item.IS_ACTIVE === true,
        };
      })
    : [];

  if (!settings.ACTIVE_YEAR) {
    settings.ACTIVE_YEAR = academicYears.find((y) => y.IS_ACTIVE)?.YEAR_NAME || '2026/2027';
  }
  if (academicYears.length === 0) {
    academicYears.push({
      YEAR_ID: genDocId('YR'),
      YEAR_NAME: settings.ACTIVE_YEAR,
      ACTIVE_SEMESTER: settings.ACTIVE_SEMESTER === 2 ? 2 : 1,
      IS_ACTIVE: true,
    });
  }

  const classes: SchoolClass[] = sortClasses(
    Array.isArray(tables.CLASSES)
      ? tables.CLASSES.map((c) => {
          const item = c as Record<string, unknown>;
          const lvl = String(item.LEVEL || settings.SCHOOL_LEVEL || 'WUSTHA');
          return {
            CLASS_ID: sanitizeFirestoreId(String(item.CLASS_ID || genDocId('CLS'))),
            LEVEL: (lvl === 'ULYA' || lvl === "'ALY" ? lvl : 'WUSTHA') as SchoolLevel,
            GRADE: String(item.GRADE || '1'),
            CLASS_NAME: String(item.CLASS_NAME || 'Kelas'),
            HOMEROOM_TEACHER: String(item.HOMEROOM_TEACHER || ''),
            ACADEMIC_YEAR: String(item.ACADEMIC_YEAR || settings.ACTIVE_YEAR),
            ACTIVE: String(item.ACTIVE) !== 'false' && item.ACTIVE !== false,
          };
        })
      : []
  );

  const today = new Date().toISOString().slice(0, 10);
  const students: Student[] = Array.isArray(tables.STUDENTS)
    ? tables.STUDENTS.map((s) => {
        const item = s as Record<string, unknown>;
        const rawWali = String(item.WALI_MODE || '').toUpperCase();
        const waliMode: WaliMode = ['AYAH', 'IBU', 'ORANG_TUA_LAIN', 'ORANG_TUA', 'MANUAL'].includes(rawWali)
          ? (rawWali as WaliMode)
          : 'AYAH';
        return normalizeStudentWaliFields({
          STUDENT_ID: sanitizeFirestoreId(String(item.STUDENT_ID || genDocId('STU'))),
          NIS: String(item.NIS || '').replace(/^'+/, ''),
          NISN: String(item.NISN || '').replace(/^'+/, ''),
          NIK: String(item.NIK || '').replace(/^'+/, ''),
          KK_NUMBER: String(item.KK_NUMBER || '').replace(/^'+/, ''),
          NAME: String(item.NAME || 'Siswa').trim() || 'Siswa',
          FATHER_NAME: String(item.FATHER_NAME || ''),
          MOTHER_NAME: String(item.MOTHER_NAME || ''),
          FATHER_DECEASED: item.FATHER_DECEASED === true || String(item.FATHER_DECEASED).toLowerCase() === 'true',
          MOTHER_DECEASED: item.MOTHER_DECEASED === true || String(item.MOTHER_DECEASED).toLowerCase() === 'true',
          GENDER: String(item.GENDER).toUpperCase() === 'P' ? 'P' : 'L',
          BIRTH_PLACE: String(item.BIRTH_PLACE || ''),
          BIRTH_DATE: normalizeDateToISO(item.BIRTH_DATE),
          CHILD_ORDER: String(item.CHILD_ORDER || ''),
          SIBLING_COUNT: String(item.SIBLING_COUNT || ''),
          RELIGION: String(item.RELIGION || 'Islam'),
          CLASS_ID: item.CLASS_ID ? sanitizeFirestoreId(String(item.CLASS_ID)) : '',
          ADDRESS: String(item.ADDRESS || ''),
          RT_RW: String(item.RT_RW || ''),
          VILLAGE: String(item.VILLAGE || ''),
          DISTRICT: String(item.DISTRICT || ''),
          REGENCY: String(item.REGENCY || ''),
          PROVINCE: String(item.PROVINCE || ''),
          KEDATANGAN: normalizeDateToISO(item.KEDATANGAN) || String(item.KEDATANGAN || ''),
          PARENT_NAME: String(item.PARENT_NAME || ''),
          WALI_MODE: waliMode,
          WALI_NAME: String(item.WALI_NAME || ''),
          WALI_RELATION: String(item.WALI_RELATION || ''),
          WALI_ADDRESS: String(item.WALI_ADDRESS || ''),
          WALI_SOURCE_KEY: String(item.WALI_SOURCE_KEY || ''),
          PHOTO: String(item.PHOTO || ''),
          PHONE: String(item.PHONE || '').replace(/^'+/, ''),
          STATUS: String(item.STATUS).toUpperCase() === 'NONAKTIF' ? 'NONAKTIF' : 'AKTIF',
          STATUS_DATE: normalizeDateToISO(item.STATUS_DATE) || today,
          ENTRY_YEAR: String(item.ENTRY_YEAR || '').trim(),
          FATHER_NIK: String(item.FATHER_NIK || '').replace(/^'+/, ''),
          MOTHER_NIK: String(item.MOTHER_NIK || '').replace(/^'+/, ''),
          FATHER_EDU_LEVEL: String(item.FATHER_EDU_LEVEL || ''),
          FATHER_EDU_SCHOOL: String(item.FATHER_EDU_SCHOOL || ''),
          MOTHER_EDU_LEVEL: String(item.MOTHER_EDU_LEVEL || ''),
          MOTHER_EDU_SCHOOL: String(item.MOTHER_EDU_SCHOOL || ''),
          FATHER_JOB: String(item.FATHER_JOB || ''),
          MOTHER_JOB: String(item.MOTHER_JOB || ''),
          FATHER_INCOME: String(item.FATHER_INCOME || ''),
          MOTHER_INCOME: String(item.MOTHER_INCOME || ''),
          FATHER_ISLAMIC_ORG: String(item.FATHER_ISLAMIC_ORG || ''),
          MOTHER_ISLAMIC_ORG: String(item.MOTHER_ISLAMIC_ORG || ''),
          FATHER_NONFORMAL_EDU: String(item.FATHER_NONFORMAL_EDU || ''),
          MOTHER_NONFORMAL_EDU: String(item.MOTHER_NONFORMAL_EDU || ''),
          KK_MEMBERS: sanitizeKkMembers(item.KK_MEMBERS),
          PESANTREN_HISTORY: sanitizePesantrenHistory(item.PESANTREN_HISTORY),
          ACHIEVEMENTS: sanitizeStudentAchievements(item.ACHIEVEMENTS),
          MEDICAL_HISTORY: sanitizeStudentMedicalHistory(item.MEDICAL_HISTORY),
        });
      })
    : [];

  const studentIdSet = new Set(students.map((s) => s.STUDENT_ID));

  const enrollments: Enrollment[] = Array.isArray(tables.ENROLLMENTS)
    ? tables.ENROLLMENTS.map((e) => {
        const item = e as Record<string, unknown>;
        const promo = String(item.PROMOTION_RESULT || 'BELUM').toUpperCase();
        const rawGradPath = String(item.GRADUATION_PATH || '').toUpperCase();
        const rawSem = Number(item.STATUS_SEMESTER);
        const statusSem: 0 | 1 | 2 = rawSem === 1 || rawSem === 2 ? rawSem : 0;
        return {
          STUDENT_ID: sanitizeFirestoreId(String(item.STUDENT_ID || '')),
          CLASS_ID: item.CLASS_ID ? sanitizeFirestoreId(String(item.CLASS_ID)) : '',
          ACADEMIC_YEAR: String(item.ACADEMIC_YEAR || settings.ACTIVE_YEAR),
          STATUS: (String(item.STATUS).toUpperCase() === 'NONAKTIF' ? 'NONAKTIF' : 'AKTIF') as StudentStatus,
          STATUS_SEMESTER: statusSem,
          STATUS_DATE: normalizeDateToISO(item.STATUS_DATE) || '',
          PROMOTION_RESULT: (['BELUM', 'NAIK', 'TINGGAL', 'LULUS', 'PINDAH'].includes(promo)
            ? promo
            : 'BELUM') as PromotionResult,
          GRADUATION_PATH: (['KE_ULYA', 'KHIDMAH', 'PINDAH'].includes(rawGradPath)
            ? rawGradPath
            : '') as GraduationPath,
          NEXT_CLASS_ID: item.NEXT_CLASS_ID ? sanitizeFirestoreId(String(item.NEXT_CLASS_ID)) : '',
          NEXT_ACADEMIC_YEAR: String(item.NEXT_ACADEMIC_YEAR || ''),
          DIPLOMA_NUMBER: String(item.DIPLOMA_NUMBER || '').replace(/^'+/, ''),
        };
      }).filter((e) => studentIdSet.has(e.STUDENT_ID))
    : [];

  // Keep student STATUS aligned with latest promotion PINDAH (or LULUS with PINDAH)
  for (const stu of students) {
    const stuEnrs = enrollments.filter((e) => e.STUDENT_ID === stu.STUDENT_ID);
    const hasInactiveDecision = stuEnrs.some((e) => isInactivePromotion(e));
    if (!hasInactiveDecision) continue;
    const sorted = [...stuEnrs].sort((a, b) => compareAcademicYears(a.ACADEMIC_YEAR, b.ACADEMIC_YEAR));
    const latest = sorted[sorted.length - 1];
    if (latest && isInactivePromotion(latest)) {
      stu.STATUS = 'NONAKTIF';
      latest.STATUS = 'NONAKTIF';
    }
  }

  const subjects: Subject[] = Array.isArray(tables.SUBJECTS)
    ? tables.SUBJECTS.map((sub, idx) => {
        const item = sub as Record<string, unknown>;
        return {
          SUBJECT_ID: sanitizeFirestoreId(String(item.SUBJECT_ID || genDocId('SUB'))),
          LEVEL: String(item.LEVEL || 'WUSTHA'),
          CODE: String(item.CODE || ''),
          SUBJECT_NAME: String(item.SUBJECT_NAME || `Mapel ${idx + 1}`),
          SUBJECT_NAME_ARAB: String(item.SUBJECT_NAME_ARAB || ''),
          GROUP_NAME: String(item.GROUP_NAME || ''),
          DISPLAY_ORDER: Number(item.DISPLAY_ORDER) || idx + 1,
          ACTIVE: String(item.ACTIVE).toLowerCase() !== 'false' && item.ACTIVE !== false,
        };
      })
    : [];

  const scores: Score[] = Array.isArray(tables.SCORES)
    ? tables.SCORES.map((sc) => {
        const item = sc as Record<string, unknown>;
        const stuId = sanitizeFirestoreId(String(item.STUDENT_ID || ''));
        const subId = sanitizeFirestoreId(String(item.SUBJECT_ID || ''));
        const sem: 1 | 2 = Number(item.SEMESTER) === 2 ? 2 : 1;
        const yr = String(item.ACADEMIC_YEAR || settings.ACTIVE_YEAR);
        const pts = item.PTS === '' || item.PTS === null || item.PTS === undefined ? null : Number(item.PTS);
        const pas = item.PAS === '' || item.PAS === null || item.PAS === undefined ? null : Number(item.PAS);
        const fin =
          item.FINAL_SCORE === '' || item.FINAL_SCORE === null || item.FINAL_SCORE === undefined
            ? null
            : Number(item.FINAL_SCORE);
        let compScores: Record<string, number | null> | undefined;
        if (item.COMPONENT_SCORES) {
          try {
            const parsedComp =
              typeof item.COMPONENT_SCORES === 'string'
                ? JSON.parse(item.COMPONENT_SCORES)
                : item.COMPONENT_SCORES;
            if (parsedComp && typeof parsedComp === 'object' && !Array.isArray(parsedComp)) {
              const cleanedComp: Record<string, number | null> = {};
              for (const [ck, cv] of Object.entries(parsedComp as Record<string, unknown>).slice(0, 15)) {
                cleanedComp[sanitizeFirestoreId(ck).slice(0, 32)] = clampScoreOrNull(cv);
              }
              if (Object.keys(cleanedComp).length > 0) compScores = cleanedComp;
            }
          } catch {
            // ignore
          }
        }
        return {
          SCORE_ID: sanitizeFirestoreId(String(item.SCORE_ID || makeScoreId(stuId, subId, yr, sem))),
          STUDENT_ID: stuId,
          SUBJECT_ID: subId,
          CLASS_ID: sanitizeFirestoreId(String(item.CLASS_ID || 'CLS_DEFAULT')),
          SEMESTER: sem,
          ACADEMIC_YEAR: yr,
          PTS: clampScoreOrNull(pts),
          PAS: clampScoreOrNull(pas),
          ...(compScores ? { COMPONENT_SCORES: compScores } : {}),
          FINAL_SCORE: clampScoreOrNull(fin),
          FINAL_SCORE_ARAB: String(item.FINAL_SCORE_ARAB || (fin !== null ? numberToArabicWords(fin) : '')),
        };
      }).filter((sc) => studentIdSet.has(sc.STUDENT_ID))
    : [];

  const extracurriculars: Extracurricular[] = Array.isArray(tables.EXTRACURRICULAR)
    ? tables.EXTRACURRICULAR.map((ex) => {
        const item = ex as Record<string, unknown>;
        return {
          EXTRA_ID: sanitizeFirestoreId(String(item.EXTRA_ID || genDocId('EXT'))),
          STUDENT_ID: sanitizeFirestoreId(String(item.STUDENT_ID || '')),
          SEMESTER: (Number(item.SEMESTER) === 2 ? 2 : 1) as 1 | 2,
          ACADEMIC_YEAR: String(item.ACADEMIC_YEAR || settings.ACTIVE_YEAR),
          ACTIVITY: String(item.ACTIVITY || 'Ekstrakurikuler'),
          PREDICATE: String(item.PREDICATE || ''),
          DESCRIPTION: String(item.DESCRIPTION || ''),
        };
      }).filter((ex) => studentIdSet.has(ex.STUDENT_ID))
    : [];

  const teacherNotes: TeacherNote[] = Array.isArray(tables.TEACHER_NOTES)
    ? tables.TEACHER_NOTES.map((n) => {
        const item = n as Record<string, unknown>;
        const stuId = sanitizeFirestoreId(String(item.STUDENT_ID || ''));
        const sem: 1 | 2 = Number(item.SEMESTER) === 2 ? 2 : 1;
        const yr = String(item.ACADEMIC_YEAR || settings.ACTIVE_YEAR);
        return {
          NOTE_ID: sanitizeFirestoreId(String(item.NOTE_ID || makeNoteId(stuId, yr, sem))),
          STUDENT_ID: stuId,
          CLASS_ID: sanitizeFirestoreId(String(item.CLASS_ID || 'CLS_DEFAULT')),
          SEMESTER: sem,
          ACADEMIC_YEAR: yr,
          SYAKHSIYAH_SULUK: String(item.SYAKHSIYAH_SULUK || ''),
          SYAKHSIYAH_NADHAFAH: String(item.SYAKHSIYAH_NADHAFAH || ''),
          SYAKHSIYAH_MUWAZHABAH: String(item.SYAKHSIYAH_MUWAZHABAH || ''),
          SICK: Number(item.SICK) || 0,
          PERMISSION: Number(item.PERMISSION) || 0,
          ABSENT: Number(item.ABSENT) || 0,
          NOTE: String(item.NOTE || ''),
          TAHFIDZ_TYPE: String(item.TAHFIDZ_TYPE || ''),
          TAHFIDZ_SCORE:
            item.TAHFIDZ_SCORE === '' || item.TAHFIDZ_SCORE === null || item.TAHFIDZ_SCORE === undefined
              ? null
              : clampScoreOrNull(Number(item.TAHFIDZ_SCORE)),
        };
      }).filter((n) => studentIdSet.has(n.STUDENT_ID))
    : [];

  const reportFiles: ReportFile[] = Array.isArray(tables.REPORT_FILES)
    ? tables.REPORT_FILES.map((rf) => {
        const item = rf as Record<string, unknown>;
        const stuId = sanitizeFirestoreId(String(item.STUDENT_ID || ''));
        const sem: 1 | 2 = Number(item.SEMESTER) === 2 ? 2 : 1;
        const yr = String(item.ACADEMIC_YEAR || settings.ACTIVE_YEAR);
        return {
          REPORT_ID: sanitizeFirestoreId(String(item.REPORT_ID || makeReportId(stuId, yr, sem))),
          STUDENT_ID: stuId,
          CLASS_ID: sanitizeFirestoreId(String(item.CLASS_ID || 'CLS_DEFAULT')),
          SEMESTER: sem,
          ACADEMIC_YEAR: yr,
          READY: item.READY === true || String(item.READY).toLowerCase() === 'true',
          GENERATED_AT: String(item.GENERATED_AT || ''),
        };
      }).filter((rf) => studentIdSet.has(rf.STUDENT_ID))
    : [];

  // Resolve ENTRY_YEAR for imported students and prune any stray history earlier than ENTRY_YEAR
  const extraYearsByStu = new Map<string, string[]>();
  const addExtraYr = (sid: string, yr: string) => {
    if (!sid || !yr) return;
    const arr = extraYearsByStu.get(sid);
    if (arr) arr.push(yr);
    else extraYearsByStu.set(sid, [yr]);
  };
  scores.forEach((x) => addExtraYr(x.STUDENT_ID, x.ACADEMIC_YEAR));
  extracurriculars.forEach((x) => addExtraYr(x.STUDENT_ID, x.ACADEMIC_YEAR));
  teacherNotes.forEach((x) => addExtraYr(x.STUDENT_ID, x.ACADEMIC_YEAR));
  reportFiles.forEach((x) => addExtraYr(x.STUDENT_ID, x.ACADEMIC_YEAR));

  const entryYearByStu = new Map<string, string>();
  students.forEach((stu) => {
    const resolved = resolveStudentEntryYear(
      stu,
      enrollments,
      settings.ACTIVE_YEAR,
      extraYearsByStu.get(stu.STUDENT_ID)
    );
    stu.ENTRY_YEAR = resolved || settings.ACTIVE_YEAR;
    entryYearByStu.set(stu.STUDENT_ID, stu.ENTRY_YEAR);
  });

  const isAllowedStudentYear = (sid: string, yr: string) => {
    const ey = entryYearByStu.get(sid);
    return !ey || !yr || compareAcademicYears(yr, ey) >= 0;
  };
  const filteredEnrollments = enrollments.filter((e) => isAllowedStudentYear(e.STUDENT_ID, e.ACADEMIC_YEAR));
  const filteredScores = scores.filter((sc) => isAllowedStudentYear(sc.STUDENT_ID, sc.ACADEMIC_YEAR));
  const filteredExtras = extracurriculars.filter((ex) => isAllowedStudentYear(ex.STUDENT_ID, ex.ACADEMIC_YEAR));
  const filteredNotes = teacherNotes.filter((n) => isAllowedStudentYear(n.STUDENT_ID, n.ACADEMIC_YEAR));
  const filteredReports = reportFiles.filter((rf) => isAllowedStudentYear(rf.STUDENT_ID, rf.ACADEMIC_YEAR));

  enrollments.splice(0, enrollments.length, ...filteredEnrollments);
  scores.splice(0, scores.length, ...filteredScores);
  extracurriculars.splice(0, extracurriculars.length, ...filteredExtras);
  teacherNotes.splice(0, teacherNotes.length, ...filteredNotes);
  reportFiles.splice(0, reportFiles.length, ...filteredReports);

  const staffRows: Array<{
    USER_ID: string;
    NAME: string;
    EMAIL: string;
    USERNAME: string;
    ROLE: UserRole;
    SCHOOL_LEVEL: string;
    ACTIVE: boolean;
  }> = [];

  if (Array.isArray(tables.USERS)) {
    for (const raw of tables.USERS) {
      const item = raw as Record<string, unknown>;
      const email = String(item.EMAIL || '').trim();
      const uname = String(item.USERNAME || '').trim();
      if (!email && !uname) continue;
      const effectiveEmail = email || `${uname}@erapor.local`;
      if (effectiveEmail.length < 3) continue;
      const rawRole = String(item.ROLE || 'GURU').toUpperCase();
      const role: UserRole =
        rawRole === 'ADMIN' || rawRole === 'WALI_KELAS' || rawRole === 'GURU' || rawRole === 'KEPALA_SEKOLAH'
          ? rawRole
          : 'GURU';
      staffRows.push({
        USER_ID: sanitizeFirestoreId(String(item.USER_ID || genDocId('USR'))),
        NAME: trunc(String(item.NAME || uname || effectiveEmail).trim(), 150),
        EMAIL: trunc(effectiveEmail, 200),
        USERNAME: trunc(uname || effectiveEmail.split('@')[0], 120),
        ROLE: role,
        SCHOOL_LEVEL: trunc(String(item.SCHOOL_LEVEL || settings.SCHOOL_LEVEL || 'WUSTHA'), 40),
        ACTIVE: String(item.ACTIVE).toLowerCase() !== 'false' && item.ACTIVE !== false,
      });
    }
  }

  return {
    settings,
    academicYears,
    classes,
    students,
    enrollments,
    subjects,
    scores,
    extracurriculars,
    teacherNotes,
    reportFiles,
    staffRows,
  };
}

async function replaceFirestoreWithParsedSnapshot(
  parsed: ReturnType<typeof parseImportedTablesToSnapshot>,
  options: {
    webhookUrl?: string;
    syncKey?: string;
    autoSync?: boolean;
    sheetName?: string;
    sheetUrl?: string;
    lastSync?: string;
    replaceUsers?: boolean;
  }
) {
  const existingSnapshot = await getMutationSnapshot();
  const settings = { ...parsed.settings };

  if (!settings.SCHOOL_NAME) {
    settings.SCHOOL_NAME = options.sheetName || 'eRapor Sekolah & Pesantren';
  }
  if (options.webhookUrl !== undefined) settings.APPS_SCRIPT_WEBHOOK_URL = options.webhookUrl;
  if (options.syncKey !== undefined) settings.APPS_SCRIPT_SYNC_KEY = options.syncKey;
  if (options.autoSync !== undefined) settings.GOOGLE_AUTO_SYNC = options.autoSync;
  if (options.sheetName) settings.GOOGLE_SHEET_NAME = options.sheetName;
  if (options.sheetUrl) settings.GOOGLE_SHEET_URL = options.sheetUrl;
  if (options.lastSync) settings.GOOGLE_LAST_SYNC = options.lastSync;

  const settingsRef = doc(db, 'app_config', 'settings');
  const settingsSnap = await getDoc(settingsRef);
  const settingsInspection = settingsSnap.exists()
    ? inspectRawDoc('app_config', 'settings', settingsSnap.data() as Record<string, unknown>)
    : undefined;
  const settingsDocData = sanitizeSettingsForAppConfig(
    settings,
    true,
    settingsSnap.exists() ? settingsSnap.data().createdAt : serverTimestamp()
  );

  // Phase 1: Write settings, secrets, years, classes, subjects, students FIRST (and delete removed students last!)
  const phase1Ops: BatchOp[] = [
    settingsSnap.exists()
      ? buildExistingWriteOp('app_config', 'settings', settingsRef, settingsDocData, ['createdAt'], settingsInspection)
      : {
          type: 'set',
          ref: settingsRef,
          data: settingsDocData,
        },
    {
      type: 'set',
      ref: doc(db, 'admin_secrets', 'sheets'),
      data: {
        APPS_SCRIPT_WEBHOOK_URL: trunc(settings.APPS_SCRIPT_WEBHOOK_URL || '', 500),
        APPS_SCRIPT_SYNC_KEY: trunc(settings.APPS_SCRIPT_SYNC_KEY || '', 200),
        updatedAt: serverTimestamp(),
      },
    },
  ];

  // Academic years
  const existingYearIds = new Set(existingSnapshot.ACADEMIC_YEARS.map((y) => y.YEAR_ID));
  const newYearIds = new Set(parsed.academicYears.map((y) => y.YEAR_ID));
  existingSnapshot.ACADEMIC_YEARS.forEach((y) => {
    if (!newYearIds.has(y.YEAR_ID)) {
      phase1Ops.push({ type: 'delete', ref: doc(db, 'academic_years', y.YEAR_ID) });
    }
  });
  parsed.academicYears.forEach((y) => {
    const data = sanitizeAcademicYearDoc(y);
    const ref = doc(db, 'academic_years', y.YEAR_ID);
    phase1Ops.push(
      existingYearIds.has(y.YEAR_ID)
        ? buildExistingWriteOp('academic_years', y.YEAR_ID, ref, data, ['YEAR_ID', 'createdAt'])
        : { type: 'set', ref, data }
    );
  });

  // Classes
  const existingClassIds = new Set(existingSnapshot.CLASSES.map((c) => c.CLASS_ID));
  const newClassIds = new Set(parsed.classes.map((c) => c.CLASS_ID));
  existingSnapshot.CLASSES.forEach((c) => {
    if (!newClassIds.has(c.CLASS_ID)) {
      phase1Ops.push({ type: 'delete', ref: doc(db, 'classes', c.CLASS_ID) });
    }
  });
  parsed.classes.forEach((c) => {
    const data = sanitizeClassDoc(c);
    const ref = doc(db, 'classes', c.CLASS_ID);
    phase1Ops.push(
      existingClassIds.has(c.CLASS_ID)
        ? buildExistingWriteOp('classes', c.CLASS_ID, ref, data, ['CLASS_ID', 'createdAt'])
        : { type: 'set', ref, data }
    );
  });

  // Subjects
  const existingSubIds = new Set(existingSnapshot.SUBJECTS.map((s) => s.SUBJECT_ID));
  const newSubIds = new Set(parsed.subjects.map((s) => s.SUBJECT_ID));
  existingSnapshot.SUBJECTS.forEach((s) => {
    if (!newSubIds.has(s.SUBJECT_ID)) {
      phase1Ops.push({ type: 'delete', ref: doc(db, 'subjects', s.SUBJECT_ID) });
    }
  });
  parsed.subjects.forEach((s) => {
    const data = sanitizeSubjectDoc(s);
    const ref = doc(db, 'subjects', s.SUBJECT_ID);
    phase1Ops.push(
      existingSubIds.has(s.SUBJECT_ID)
        ? buildExistingWriteOp('subjects', s.SUBJECT_ID, ref, data, ['SUBJECT_ID', 'createdAt'])
        : { type: 'set', ref, data }
    );
  });

  // Students (upserts first)
  const existingStuIds = new Set(existingSnapshot.STUDENTS.map((s) => s.STUDENT_ID));
  const newStuIds = new Set(parsed.students.map((s) => s.STUDENT_ID));
  parsed.students.forEach((s) => {
    const data = sanitizeStudentDoc(s);
    const ref = doc(db, 'students', s.STUDENT_ID);
    phase1Ops.push(
      existingStuIds.has(s.STUDENT_ID)
        ? buildExistingWriteOp('students', s.STUDENT_ID, ref, data, ['STUDENT_ID', 'createdAt'])
        : { type: 'set', ref, data }
    );
  });

  // Optional staff role_assignments restore (never remove current signed-in admin!)
  if (options.replaceUsers && parsed.staffRows.length > 0) {
    const currentEmailKey = emailToRoleKey(auth.currentUser?.email || '');
    const seenKeys = new Set<string>();
    for (const row of parsed.staffRows) {
      const rKey = emailToRoleKey(row.EMAIL);
      if (!rKey || rKey === currentEmailKey || seenKeys.has(rKey)) continue;
      seenKeys.add(rKey);
      const existingRole = existingSnapshot.USERS.find((u) => emailToRoleKey(u.EMAIL) === rKey);
      const roleRef = doc(db, 'role_assignments', rKey);
      if (existingRole) {
        phase1Ops.push(
          buildExistingWriteOp(
            'role_assignments',
            rKey,
            roleRef,
            {
              USER_ID: existingRole.USER_ID || row.USER_ID,
              NAME: row.NAME,
              EMAIL: row.EMAIL,
              USERNAME: row.USERNAME,
              ROLE: row.ROLE,
              SCHOOL_LEVEL: row.SCHOOL_LEVEL,
              ACTIVE: row.ACTIVE,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            },
            ['USER_ID', 'createdAt']
          )
        );
      } else {
        phase1Ops.push({
          type: 'set',
          ref: roleRef,
          data: {
            USER_ID: row.USER_ID,
            NAME: row.NAME,
            EMAIL: row.EMAIL,
            USERNAME: row.USERNAME,
            ROLE: row.ROLE,
            SCHOOL_LEVEL: row.SCHOOL_LEVEL,
            ACTIVE: row.ACTIVE,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
        });
      }
    }
  }

  await commitBatchOps(phase1Ops, 'restore_phase1_core');

  // Phase 2: Dependent collections (enrollments, scores, extracurriculars, notes, report_files, recaps)
  const phase2Ops: BatchOp[] = [];

  const existingEnrIds = new Set(
    existingSnapshot.ENROLLMENTS.map((e) => makeEnrollmentId(e.STUDENT_ID, e.ACADEMIC_YEAR))
  );
  const newEnrIds = new Set<string>();
  parsed.enrollments.forEach((e) => {
    const s = sanitizeEnrollmentDoc(e);
    newEnrIds.add(s.id);
    const ref = doc(db, 'enrollments', s.id);
    phase2Ops.push(
      existingEnrIds.has(s.id)
        ? buildExistingWriteOp('enrollments', s.id, ref, s.data, ['ENROLLMENT_ID', 'STUDENT_ID', 'createdAt'])
        : { type: 'set', ref, data: s.data }
    );
  });
  existingSnapshot.ENROLLMENTS.forEach((e) => {
    const eid = makeEnrollmentId(e.STUDENT_ID, e.ACADEMIC_YEAR);
    if (!newEnrIds.has(eid)) phase2Ops.push({ type: 'delete', ref: doc(db, 'enrollments', eid) });
  });

  const existingScoreIds = new Set(existingSnapshot.SCORES.map((s) => s.SCORE_ID));
  const newScoreIds = new Set(parsed.scores.map((s) => s.SCORE_ID));
  existingSnapshot.SCORES.forEach((s) => {
    if (!newScoreIds.has(s.SCORE_ID)) phase2Ops.push({ type: 'delete', ref: doc(db, 'scores', s.SCORE_ID) });
  });
  parsed.scores.forEach((s) => {
    const data = sanitizeScoreDoc(s);
    const ref = doc(db, 'scores', s.SCORE_ID);
    phase2Ops.push(
      existingScoreIds.has(s.SCORE_ID)
        ? buildExistingWriteOp('scores', s.SCORE_ID, ref, data, ['SCORE_ID', 'STUDENT_ID', 'SUBJECT_ID', 'createdAt'])
        : { type: 'set', ref, data }
    );
  });

  const existingExtIds = new Set(existingSnapshot.EXTRACURRICULAR.map((e) => e.EXTRA_ID));
  const newExtIds = new Set(parsed.extracurriculars.map((e) => e.EXTRA_ID));
  existingSnapshot.EXTRACURRICULAR.forEach((e) => {
    if (!newExtIds.has(e.EXTRA_ID)) phase2Ops.push({ type: 'delete', ref: doc(db, 'extracurriculars', e.EXTRA_ID) });
  });
  parsed.extracurriculars.forEach((e) => {
    const data = sanitizeExtraDoc(e);
    const ref = doc(db, 'extracurriculars', e.EXTRA_ID);
    phase2Ops.push(
      existingExtIds.has(e.EXTRA_ID)
        ? buildExistingWriteOp('extracurriculars', e.EXTRA_ID, ref, data, ['EXTRA_ID', 'STUDENT_ID', 'createdAt'])
        : { type: 'set', ref, data }
    );
  });

  const existingNoteIds = new Set(existingSnapshot.TEACHER_NOTES.map((n) => n.NOTE_ID));
  const newNoteIds = new Set(parsed.teacherNotes.map((n) => n.NOTE_ID));
  existingSnapshot.TEACHER_NOTES.forEach((n) => {
    if (!newNoteIds.has(n.NOTE_ID)) phase2Ops.push({ type: 'delete', ref: doc(db, 'teacher_notes', n.NOTE_ID) });
  });
  parsed.teacherNotes.forEach((n) => {
    const data = sanitizeTeacherNoteDoc(n);
    const ref = doc(db, 'teacher_notes', n.NOTE_ID);
    phase2Ops.push(
      existingNoteIds.has(n.NOTE_ID)
        ? buildExistingWriteOp('teacher_notes', n.NOTE_ID, ref, data, ['NOTE_ID', 'STUDENT_ID', 'createdAt'])
        : { type: 'set', ref, data }
    );
  });

  const existingRptIds = new Set(existingSnapshot.REPORT_FILES.map((r) => r.REPORT_ID));
  const newRptIds = new Set(parsed.reportFiles.map((r) => r.REPORT_ID));
  existingSnapshot.REPORT_FILES.forEach((r) => {
    if (!newRptIds.has(r.REPORT_ID)) phase2Ops.push({ type: 'delete', ref: doc(db, 'report_files', r.REPORT_ID) });
  });
  parsed.reportFiles.forEach((r) => {
    const data = sanitizeReportFileDoc(r);
    const ref = doc(db, 'report_files', r.REPORT_ID);
    phase2Ops.push(
      existingRptIds.has(r.REPORT_ID)
        ? buildExistingWriteOp('report_files', r.REPORT_ID, ref, data, ['REPORT_ID', 'STUDENT_ID'])
        : { type: 'set', ref, data }
    );
  });

  const nextSnapshot: Omit<ERaporDatabase, 'initialized'> = {
    SETTINGS: settings,
    ACADEMIC_YEARS: parsed.academicYears,
    USERS: existingSnapshot.USERS,
    CLASSES: sortClasses(parsed.classes),
    STUDENTS: parsed.students,
    ENROLLMENTS: parsed.enrollments,
    SUBJECTS: parsed.subjects,
    SCORES: parsed.scores,
    RECAP: existingSnapshot.RECAP,
    EXTRACURRICULAR: parsed.extracurriculars,
    TEACHER_NOTES: parsed.teacherNotes,
    REPORT_FILES: parsed.reportFiles,
    AUDIT_LOGS: existingSnapshot.AUDIT_LOGS,
  };
  phase2Ops.push(...buildAllRecapsOps(nextSnapshot));

  // Delete obsolete students after dependents
  existingSnapshot.STUDENTS.forEach((s) => {
    if (!newStuIds.has(s.STUDENT_ID)) {
      phase2Ops.push({ type: 'delete', ref: doc(db, 'students', s.STUDENT_ID) });
    }
  });

  await commitBatchOps(phase2Ops, 'restore_phase2_dependents');
  markLocalSettingsMutation();
  invalidateBootstrapCache();
  return settings;
}

export async function restoreSheetsToFirestore(payload: {
  webhookUrl: string;
  syncKey?: string;
  adminName?: string;
  autoSync?: boolean;
}): Promise<{
  user: PublicUser;
  counts: { classes: number; students: number; subjects: number; scores: number };
}> {
  const access = await resolveCurrentUserAccess();
  if (!access.authorized || !access.user || access.user.ROLE !== 'ADMIN') {
    throw new Error('Hanya Administrator terverifikasi yang dapat memulihkan database.');
  }

  const cleanUrl = String(payload.webhookUrl || '').trim();
  const cleanKey = String(payload.syncKey || '').trim();
  if (!cleanUrl || !/^https?:\/\//i.test(cleanUrl)) {
    throw new Error('URL Web App Google Apps Script wajib diisi dengan format http/https.');
  }

  const pulled = await callProxyJson<{
    ok: boolean;
    data: Record<string, unknown[]>;
    sheetName?: string;
    sheetUrl?: string;
  }>('/api/sheets-proxy/pull', { webhookUrl: cleanUrl, syncKey: cleanKey });

  const tables = pulled.data || {};
  const settingsRows = Array.isArray(tables.SETTINGS) ? tables.SETTINGS : [];
  const hasSchoolSetting = Boolean(findSettingsValue(settingsRows, 'SCHOOL_NAME'));
  const hasCoreRows =
    (Array.isArray(tables.STUDENTS) && tables.STUDENTS.length > 0) ||
    (Array.isArray(tables.CLASSES) && tables.CLASSES.length > 0) ||
    (Array.isArray(tables.SUBJECTS) && tables.SUBJECTS.length > 0) ||
    (Array.isArray(tables.ACADEMIC_YEARS) && tables.ACADEMIC_YEARS.length > 0);

  if (!hasSchoolSetting && !hasCoreRows) {
    throw new Error('Spreadsheet tidak berisi data eRapor yang dapat dipulihkan.');
  }

  const parsed = parseImportedTablesToSnapshot(tables, createDefaultSettings(), false);
  await replaceFirestoreWithParsedSnapshot(parsed, {
    webhookUrl: cleanUrl,
    syncKey: cleanKey,
    autoSync: payload.autoSync !== false,
    sheetName: pulled.sheetName || '',
    sheetUrl: pulled.sheetUrl || '',
    lastSync: new Date().toISOString(),
    replaceUsers: true,
  });

  if (payload.adminName?.trim()) {
    const fbUser = auth.currentUser!;
    const roleKey = emailToRoleKey(fbUser.email || '');
    const roleRef = doc(db, 'role_assignments', roleKey);
    const roleSnap = await getDoc(roleRef);
    if (roleSnap.exists()) {
      await updateDoc(roleRef, {
        NAME: trunc(payload.adminName.trim(), 150),
        EMAIL: trunc(fbUser.email || '', 200),
        USERNAME: access.user.USERNAME,
        ROLE: 'ADMIN',
        SCHOOL_LEVEL: parsed.settings.SCHOOL_LEVEL || 'WUSTHA',
        ACTIVE: true,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(roleRef, {
        USER_ID: access.user.USER_ID,
        NAME: trunc(payload.adminName.trim(), 150),
        EMAIL: trunc(fbUser.email || '', 200),
        USERNAME: access.user.USERNAME,
        ROLE: 'ADMIN',
        SCHOOL_LEVEL: parsed.settings.SCHOOL_LEVEL || 'WUSTHA',
        ACTIVE: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    syncedAccessSignature = null;
  }

  await writeAuditLog(
    'SETUP_RESTORED_SHEETS',
    `Memulihkan database dari Google Sheets (${parsed.students.length} siswa, ${parsed.classes.length} kelas, ${parsed.scores.length} nilai)`
  );

  return {
    user: access.user,
    counts: {
      classes: parsed.classes.length,
      students: parsed.students.length,
      subjects: parsed.subjects.length,
      scores: parsed.scores.length,
    },
  };
}

// ---------- Students CRUD & Bulk ----------

function assertActiveYearMutation(
  snapshot: Pick<ERaporDatabase, 'SETTINGS'>,
  targetYear: string | undefined,
  actionLabel: string
): void {
  const activeYear = snapshot.SETTINGS.ACTIVE_YEAR;
  if (targetYear && targetYear !== activeYear) {
    throw new Error(
      `Tahun ajaran ${targetYear} berstatus arsip (hanya lihat). ${actionLabel} hanya diperbolehkan pada tahun ajaran aktif (${activeYear}).`
    );
  }
}

function getStudentExtraRecordYears(
  snapshot: Pick<ERaporDatabase, 'SCORES' | 'RECAP' | 'TEACHER_NOTES' | 'EXTRACURRICULAR' | 'REPORT_FILES'>,
  studentId: string
): string[] {
  const yrs: string[] = [];
  snapshot.SCORES.forEach((x) => {
    if (x.STUDENT_ID === studentId && x.ACADEMIC_YEAR) yrs.push(x.ACADEMIC_YEAR);
  });
  snapshot.RECAP.forEach((x) => {
    if (x.STUDENT_ID === studentId && x.ACADEMIC_YEAR) yrs.push(x.ACADEMIC_YEAR);
  });
  snapshot.TEACHER_NOTES.forEach((x) => {
    if (x.STUDENT_ID === studentId && x.ACADEMIC_YEAR) yrs.push(x.ACADEMIC_YEAR);
  });
  snapshot.EXTRACURRICULAR.forEach((x) => {
    if (x.STUDENT_ID === studentId && x.ACADEMIC_YEAR) yrs.push(x.ACADEMIC_YEAR);
  });
  snapshot.REPORT_FILES.forEach((x) => {
    if (x.STUDENT_ID === studentId && x.ACADEMIC_YEAR) yrs.push(x.ACADEMIC_YEAR);
  });
  return yrs;
}

function getSnapshotStudentEntryYear(
  snapshot: Pick<
    ERaporDatabase,
    'SETTINGS' | 'ENROLLMENTS' | 'SCORES' | 'RECAP' | 'TEACHER_NOTES' | 'EXTRACURRICULAR' | 'REPORT_FILES'
  >,
  stu: Student
): string {
  return resolveStudentEntryYear(
    stu,
    snapshot.ENROLLMENTS,
    snapshot.SETTINGS.ACTIVE_YEAR,
    getStudentExtraRecordYears(snapshot, stu.STUDENT_ID)
  );
}

function assertStudentYearForwardOnly(
  snapshot: Pick<
    ERaporDatabase,
    'SETTINGS' | 'STUDENTS' | 'ENROLLMENTS' | 'SCORES' | 'RECAP' | 'TEACHER_NOTES' | 'EXTRACURRICULAR' | 'REPORT_FILES'
  >,
  studentId: string,
  targetYear: string,
  actionLabel: string
): void {
  const stu = snapshot.STUDENTS.find((s) => s.STUDENT_ID === studentId);
  if (!stu || !targetYear) return;
  const entryYear = getSnapshotStudentEntryYear(snapshot, stu);
  if (entryYear && compareAcademicYears(targetYear, entryYear) < 0) {
    throw new Error(
      `${actionLabel} ditolak: siswa ${stu.NAME} mulai masuk pada tahun ajaran ${entryYear} dan tidak dapat memiliki riwayat pada tahun ajaran sebelumnya (${targetYear}).`
    );
  }
}

export async function saveStudentInFirestore(body: Partial<Student> & { WORKING_YEAR?: string }): Promise<{ student: Student }> {
  const snapshot = await getMutationSnapshot();
  const name = toProperCase(body.NAME);
  if (!name) throw new Error('Nama lengkap siswa wajib diisi.');

  const workingYear = body.WORKING_YEAR || snapshot.SETTINGS.ACTIVE_YEAR;
  assertActiveYearMutation(snapshot, workingYear, 'Perubahan data siswa');
  const activeSemester: 1 | 2 = snapshot.SETTINGS.ACTIVE_SEMESTER === 1 ? 1 : 2;
  const existing = body.STUDENT_ID
    ? snapshot.STUDENTS.find((s) => s.STUDENT_ID === body.STUDENT_ID)
    : undefined;

  if (existing) {
    assertStudentYearForwardOnly(snapshot, existing.STUDENT_ID, workingYear, 'Perubahan data siswa');
  }

  const candidateNik = body.NIK !== undefined ? body.NIK : existing?.NIK;
  const candidateNisn = body.NISN !== undefined ? body.NISN : existing?.NISN;
  const identityConflicts = findStudentIdentityConflicts(snapshot.STUDENTS, {
    STUDENT_ID: existing?.STUDENT_ID,
    NIK: candidateNik,
    NISN: candidateNisn,
  });
  if (identityConflicts.length > 0) {
    const first = identityConflicts[0];
    throw new Error(
      `${first.field} "${first.value}" sudah terdaftar pada siswa ${first.student.NAME}${first.student.NIS ? ` (NIS: ${first.student.NIS})` : ''}. Penyimpanan dibatalkan.`
    );
  }

  let saved: Student;
  const ops: BatchOp[] = [];

  const existingRecapById = new Map(snapshot.RECAP.map((r) => [r.RECAP_ID, r]));
  const existingRecapIds = new Set(existingRecapById.keys());

  if (existing) {
    const stuDocId = sanitizeFirestoreId(existing.STUDENT_ID);
    const preservedEntryYear = getSnapshotStudentEntryYear(snapshot, existing) || workingYear;
    saved = normalizeStudentWaliFields({
      ...existing,
      ...body,
      STUDENT_ID: stuDocId,
      ENTRY_YEAR: preservedEntryYear,
      CLASS_ID:
        body.CLASS_ID !== undefined
          ? body.CLASS_ID
            ? sanitizeFirestoreId(body.CLASS_ID)
            : ''
          : existing.CLASS_ID
            ? sanitizeFirestoreId(existing.CLASS_ID)
            : '',
      NAME: name,
      FATHER_DECEASED: Boolean(body.FATHER_DECEASED ?? existing.FATHER_DECEASED),
      MOTHER_DECEASED: Boolean(body.MOTHER_DECEASED ?? existing.MOTHER_DECEASED),
      BIRTH_DATE: normalizeDateToISO(body.BIRTH_DATE ?? existing.BIRTH_DATE),
      KEDATANGAN:
        body.KEDATANGAN !== undefined
          ? normalizeDateToISO(body.KEDATANGAN) || String(body.KEDATANGAN || '').trim()
          : existing.KEDATANGAN,
      STATUS_DATE: normalizeDateToISO(body.STATUS_DATE ?? existing.STATUS_DATE) || new Date().toISOString().slice(0, 10),
    });
    saved.PARENT_NAME = String(body.PARENT_NAME ?? saved.FATHER_NAME ?? existing.PARENT_NAME ?? '').trim();
    const stuRef = doc(db, 'students', saved.STUDENT_ID);
    const stuData = sanitizeStudentDoc(saved, serverTimestamp());
    ops.push(
      buildExistingWriteOp('students', saved.STUDENT_ID, stuRef, stuData, ['STUDENT_ID', 'createdAt'])
    );

    const stuIdx = snapshot.STUDENTS.findIndex((s) => s.STUDENT_ID === existing.STUDENT_ID);
    if (stuIdx >= 0) {
      snapshot.STUDENTS[stuIdx] = saved;
    } else {
      snapshot.STUDENTS.push(saved);
    }
  } else {
    const kkNumber = String(body.KK_NUMBER || '').trim();
    const validKkNumber = normalizeValidKkNumber(kkNumber);
    const kkSibling =
      validKkNumber.length >= 10
        ? snapshot.STUDENTS.find(
            (s) =>
              normalizeValidKkNumber(s.KK_NUMBER) === validKkNumber &&
              (cleanHumanTextValue(s.FATHER_NAME) || cleanHumanTextValue(s.MOTHER_NAME))
          )
        : undefined;
    const resolvedFatherName = String(body.FATHER_NAME || '').trim() || kkSibling?.FATHER_NAME?.trim() || '';
    const resolvedMotherName = String(body.MOTHER_NAME || '').trim() || kkSibling?.MOTHER_NAME?.trim() || '';
    const resolvedFatherDeceased = String(body.FATHER_NAME || '').trim()
      ? Boolean(body.FATHER_DECEASED)
      : Boolean(
          body.FATHER_DECEASED ||
            kkSibling?.FATHER_DECEASED ||
            /\b(?:alm\.?|almarhum(?:ah)?)\s*\)?$/i.test(resolvedFatherName)
        );
    const resolvedMotherDeceased = String(body.MOTHER_NAME || '').trim()
      ? Boolean(body.MOTHER_DECEASED)
      : Boolean(
          body.MOTHER_DECEASED ||
            kkSibling?.MOTHER_DECEASED ||
            /\b(?:alm\.?|almarhum(?:ah)?)\s*\)?$/i.test(resolvedMotherName)
        );

    saved = normalizeStudentWaliFields({
      STUDENT_ID: genDocId('STU'),
      NIS: String(body.NIS || '').trim(),
      NISN: String(body.NISN || '').trim(),
      NIK: String(body.NIK || '').trim(),
      KK_NUMBER: kkNumber,
      NAME: name,
      FATHER_NAME: resolvedFatherName,
      MOTHER_NAME: resolvedMotherName,
      FATHER_DECEASED: resolvedFatherDeceased,
      MOTHER_DECEASED: resolvedMotherDeceased,
      GENDER: body.GENDER === 'P' ? 'P' : 'L',
      BIRTH_PLACE: String(body.BIRTH_PLACE || '').trim(),
      BIRTH_DATE: normalizeDateToISO(body.BIRTH_DATE),
      CHILD_ORDER: String(body.CHILD_ORDER ?? '').replace(/\D/g, ''),
      SIBLING_COUNT: String(body.SIBLING_COUNT ?? '').replace(/\D/g, ''),
      RELIGION: String(body.RELIGION || 'Islam').trim(),
      CLASS_ID: String(body.CLASS_ID || ''),
      ADDRESS: String(body.ADDRESS || '').trim(),
      RT_RW: String(body.RT_RW || '').trim(),
      VILLAGE: String(body.VILLAGE || '').trim(),
      DISTRICT: String(body.DISTRICT || '').trim(),
      REGENCY: String(body.REGENCY || '').trim(),
      PROVINCE: String(body.PROVINCE || '').trim(),
      KEDATANGAN:
        normalizeDateToISO(body.KEDATANGAN) || String(body.KEDATANGAN || '').trim() || new Date().toISOString().slice(0, 10),
      PARENT_NAME: String(body.PARENT_NAME || resolvedFatherName || '').trim(),
      WALI_MODE: body.WALI_MODE || 'AYAH',
      WALI_NAME: String(body.WALI_NAME || '').trim(),
      WALI_RELATION: String(body.WALI_RELATION || '').trim(),
      WALI_ADDRESS: String(body.WALI_ADDRESS || '').trim(),
      WALI_SOURCE_KEY: String(body.WALI_SOURCE_KEY || '').trim(),
      PHOTO: String(body.PHOTO || ''),
      PHONE: String(body.PHONE || '').trim(),
      STATUS: body.STATUS === 'NONAKTIF' ? 'NONAKTIF' : 'AKTIF',
      STATUS_DATE: normalizeDateToISO(body.STATUS_DATE) || new Date().toISOString().slice(0, 10),
      ENTRY_YEAR: workingYear,
      FATHER_NIK: String(body.FATHER_NIK || '').trim(),
      MOTHER_NIK: String(body.MOTHER_NIK || '').trim(),
      FATHER_EDU_LEVEL: String(body.FATHER_EDU_LEVEL || '').trim(),
      FATHER_EDU_SCHOOL: String(body.FATHER_EDU_SCHOOL || '').trim(),
      MOTHER_EDU_LEVEL: String(body.MOTHER_EDU_LEVEL || '').trim(),
      MOTHER_EDU_SCHOOL: String(body.MOTHER_EDU_SCHOOL || '').trim(),
      FATHER_JOB: String(body.FATHER_JOB || '').trim(),
      MOTHER_JOB: String(body.MOTHER_JOB || '').trim(),
      FATHER_INCOME: String(body.FATHER_INCOME || '').trim(),
      MOTHER_INCOME: String(body.MOTHER_INCOME || '').trim(),
      FATHER_ISLAMIC_ORG: String(body.FATHER_ISLAMIC_ORG || '').trim(),
      MOTHER_ISLAMIC_ORG: String(body.MOTHER_ISLAMIC_ORG || '').trim(),
      FATHER_NONFORMAL_EDU: String(body.FATHER_NONFORMAL_EDU || '').trim(),
      MOTHER_NONFORMAL_EDU: String(body.MOTHER_NONFORMAL_EDU || '').trim(),
      KK_MEMBERS: sanitizeKkMembers(body.KK_MEMBERS),
      PESANTREN_HISTORY: sanitizePesantrenHistory(body.PESANTREN_HISTORY),
      ACHIEVEMENTS: sanitizeStudentAchievements(body.ACHIEVEMENTS),
      MEDICAL_HISTORY: sanitizeStudentMedicalHistory(body.MEDICAL_HISTORY),
    });
    ops.push({ type: 'set', ref: doc(db, 'students', saved.STUDENT_ID), data: sanitizeStudentDoc(saved, serverTimestamp()) });
    snapshot.STUDENTS.push(saved);
  }

  // Sync enrollment for workingYear (always create/update so student belongs cleanly to workingYear)
  const existingEnr = snapshot.ENROLLMENTS.find(
    (e) => e.STUDENT_ID === saved.STUDENT_ID && e.ACADEMIC_YEAR === workingYear
  );
  if (existingEnr) {
    existingEnr.CLASS_ID = saved.CLASS_ID;
    existingEnr.STATUS = saved.STATUS;
    if (saved.STATUS === 'NONAKTIF') {
      existingEnr.STATUS_SEMESTER =
        existingEnr.STATUS_SEMESTER === 1 || existingEnr.STATUS_SEMESTER === 2
          ? existingEnr.STATUS_SEMESTER
          : activeSemester;
      existingEnr.STATUS_DATE = saved.STATUS_DATE;
    } else {
      existingEnr.STATUS_SEMESTER = 0;
      existingEnr.STATUS_DATE = '';
      if (existingEnr.PROMOTION_RESULT === 'PINDAH') {
        existingEnr.PROMOTION_RESULT = 'BELUM';
      }
    }
    const sanitized = sanitizeEnrollmentDoc(existingEnr, serverTimestamp());
    const enrRef = doc(db, 'enrollments', sanitized.id);
    ops.push(
      buildExistingWriteOp(
        'enrollments',
        sanitized.id,
        enrRef,
        sanitized.data,
        ['ENROLLMENT_ID', 'STUDENT_ID', 'createdAt']
      )
    );
  } else {
    const newEnr: Enrollment = {
      STUDENT_ID: saved.STUDENT_ID,
      CLASS_ID: saved.CLASS_ID,
      ACADEMIC_YEAR: workingYear,
      STATUS: saved.STATUS,
      STATUS_SEMESTER: saved.STATUS === 'NONAKTIF' ? activeSemester : 0,
      STATUS_DATE: saved.STATUS === 'NONAKTIF' ? saved.STATUS_DATE : '',
      PROMOTION_RESULT: 'BELUM',
      NEXT_CLASS_ID: '',
      NEXT_ACADEMIC_YEAR: '',
    };
    snapshot.ENROLLMENTS.push(newEnr);
    const sanitized = sanitizeEnrollmentDoc(newEnr, serverTimestamp());
    const enrRef = doc(db, 'enrollments', sanitized.id);
    ops.push({ type: 'set', ref: enrRef, data: sanitized.data });
  }

  const recapPayloadsByPath = new Map<string, Record<string, unknown>>();
  if (saved.CLASS_ID) {
    [1, 2].forEach((sem) => {
      const res = computeRecapsForClassInMemory(snapshot, saved.CLASS_ID, sem as 1 | 2, workingYear);
      res.upserts.forEach((r) => {
        const op = upsertRecapOp(r, existingRecapIds, existingRecapById);
        if (op) {
          recapPayloadsByPath.set(op.ref.path, sanitizeRecapDoc(r));
          ops.push(op);
        }
      });
      res.deleteIds.forEach((id) => ops.push({ type: 'delete', ref: doc(db, 'recaps', id) }));
      applyRecapResultToSnapshot(snapshot, res);
    });
  }

  const auditEntry = createAuditLogOp(
    existing ? 'UPDATE_STUDENT' : 'CREATE_STUDENT',
    `${existing ? 'Memperbarui' : 'Menambahkan'} siswa ${saved.NAME}`
  );
  if (auditEntry) ops.push(auditEntry.op);

  try {
    await commitBatchOps(ops, 'students');
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    if (!/permission/i.test(errMsg)) {
      throw err;
    }

    const stuRef = doc(db, 'students', saved.STUDENT_ID);
    const failedOnStudentAlready = errMsg.includes(stuRef.path);
    const studentOp = ops.find((op) => op.ref.path === stuRef.path);

    const runStudentDiag = async (finalErr: unknown): Promise<never> => {
      const stuData = sanitizeStudentDoc(saved, serverTimestamp());
      let rawExisting: Record<string, unknown> = {};
      if (existing) {
        try {
          const snap = await fetchLiveDoc(stuRef);
          if (snap.exists()) {
            rawExisting = snap.data() as Record<string, unknown>;
          }
        } catch {
          // ignore diagnostic read error
        }
      }
      return buildAndThrowStudentPermissionDiag(stuData, rawExisting, saved.STUDENT_ID, finalErr);
    };

    if (failedOnStudentAlready) {
      if (errMsg.includes('rulesV2=')) {
        throw err;
      }
      await runStudentDiag(err);
    }

    if (studentOp) {
      try {
        await commitSingleOp(studentOp);
      } catch (stuErr) {
        const stuErrMsg = stuErr instanceof Error ? stuErr.message : String(stuErr);
        if (!existing || !/permission/i.test(stuErrMsg)) {
          throw stuErr;
        }
        await runStudentDiag(stuErr);
      }
    }

    const remainingOps = ops.filter((op) => op.ref.path !== stuRef.path);
    for (const remOp of remainingOps) {
      try {
        await commitSingleOp(remOp);
      } catch (remErr) {
        const remErrMsg = remErr instanceof Error ? remErr.message : String(remErr);
        if (!/permission/i.test(remErrMsg) || remOp.type === 'delete') {
          throw remErr;
        }
        const [colName, docId] = remOp.ref.path.split('/');
        let remSnap;
        try {
          remSnap = await fetchLiveDoc(remOp.ref);
        } catch (readErr) {
          handleFirestoreError(readErr, OperationType.GET, remOp.ref.path);
        }
        if (colName === 'enrollments') {
          const enrObj = snapshot.ENROLLMENTS.find(
            (e) => makeEnrollmentId(e.STUDENT_ID, e.ACADEMIC_YEAR) === docId
          );
          if (!enrObj) throw remErr;
          if (!remSnap.exists()) {
            await commitSingleOp({
              type: 'set',
              ref: remOp.ref,
              data: sanitizeEnrollmentDoc(enrObj, serverTimestamp()).data,
            });
          } else {
            const remInsp = inspectRawDoc(
              'enrollments',
              docId,
              remSnap.data() as Record<string, unknown>
            );
            const full = sanitizeEnrollmentDoc(
              enrObj,
              remInsp.createdAt || serverTimestamp()
            ).data;
            await commitSingleOp(
              remInsp.needsFullReplace
                ? { type: 'set', ref: remOp.ref, data: full }
                : { type: 'update', ref: remOp.ref, data: omitKeys(full, ['ENROLLMENT_ID', 'STUDENT_ID', 'createdAt']) }
            );
          }
        } else if (colName === 'recaps') {
          const fullRecap = recapPayloadsByPath.get(remOp.ref.path);
          if (!fullRecap) throw remErr;
          if (!remSnap.exists()) {
            await commitSingleOp({ type: 'set', ref: remOp.ref, data: fullRecap });
          } else {
            const remInsp = inspectRawDoc('recaps', docId, remSnap.data() as Record<string, unknown>);
            await commitSingleOp(
              remInsp.needsFullReplace
                ? { type: 'set', ref: remOp.ref, data: fullRecap }
                : { type: 'update', ref: remOp.ref, data: omitKeys(fullRecap, ['RECAP_ID', 'STUDENT_ID']) }
            );
          }
        } else {
          throw remErr;
        }
      }
    }
  }
  if (auditEntry) appendAuditLogToSnapshot(snapshot, auditEntry.log);
  commitMutationSnapshot(snapshot);
  void maybeAutoSyncToSheets(snapshot.SETTINGS);
  return { student: saved };
}

async function buildAndThrowStudentPermissionDiag(
  stuData: Record<string, unknown>,
  rawExisting: Record<string, unknown>,
  targetStudentId: string,
  finalErr: unknown
): Promise<never> {
  const badFields: string[] = [];
  if (stuData.STUDENT_ID !== targetStudentId || !/^[a-zA-Z0-9_-]{1,128}$/.test(String(stuData.STUDENT_ID))) {
    badFields.push('STUDENT_ID');
  }
  if (typeof stuData.NAME !== 'string' || stuData.NAME.length < 1 || stuData.NAME.length > 180) {
    badFields.push('NAME');
  }
  if (stuData.GENDER !== 'L' && stuData.GENDER !== 'P') badFields.push('GENDER');
  if (stuData.STATUS !== 'AKTIF' && stuData.STATUS !== 'NONAKTIF') badFields.push('STATUS');
  if (!['AYAH', 'IBU', 'ORANG_TUA_LAIN', 'ORANG_TUA', 'MANUAL'].includes(String(stuData.WALI_MODE))) {
    badFields.push('WALI_MODE');
  }
  const optMax: Record<string, number> = {
    NIS: 40, NISN: 40, NIK: 40, KK_NUMBER: 40, FATHER_NAME: 150, MOTHER_NAME: 150,
    BIRTH_PLACE: 120, BIRTH_DATE: 30, CHILD_ORDER: 10, SIBLING_COUNT: 10,
    RELIGION: 40, CLASS_ID: 128, ADDRESS: 300,
    RT_RW: 30, VILLAGE: 120, DISTRICT: 120, REGENCY: 120, PROVINCE: 120,
    KEDATANGAN: 60, PARENT_NAME: 150, WALI_NAME: 150, WALI_RELATION: 80,
    WALI_ADDRESS: 300, WALI_SOURCE_KEY: 200, PHOTO: 700000, PHONE: 40, STATUS_DATE: 30, ENTRY_YEAR: 30,
    FATHER_NIK: 40, MOTHER_NIK: 40,
    FATHER_EDU_LEVEL: 60, FATHER_EDU_SCHOOL: 180, MOTHER_EDU_LEVEL: 60, MOTHER_EDU_SCHOOL: 180,
    FATHER_JOB: 120, MOTHER_JOB: 120, FATHER_INCOME: 80, MOTHER_INCOME: 80,
    FATHER_ISLAMIC_ORG: 120, MOTHER_ISLAMIC_ORG: 120,
    FATHER_NONFORMAL_EDU: 500, MOTHER_NONFORMAL_EDU: 500,
  };
  for (const [k, max] of Object.entries(optMax)) {
    const v = stuData[k];
    if (v !== undefined && (typeof v !== 'string' || (utf8Encoder ? utf8Encoder.encode(v).length : v.length) > max)) {
      badFields.push(`${k}(${typeof v}:${String(v).length})`);
    }
  }
  let adminRule = 'unknown';
  try {
    await getDocs(query(collection(db, 'role_assignments'), limit(1)));
    adminRule = 'true';
  } catch {
    adminRule = 'false';
  }
  let roleOk = 'unknown';
  try {
    const curEmail = auth.currentUser?.email || '';
    const rSnap = await getDocFromServer(doc(db, 'role_assignments', emailToRoleKey(curEmail)));
    if (!rSnap.exists()) {
      roleOk = 'missing';
    } else {
      const rd = rSnap.data() as Record<string, unknown>;
      roleOk = `act:${String(rd.ACTIVE === true)},em:${String(String(rd.EMAIL || '').toLowerCase() === curEmail.toLowerCase())},r:${String(rd.ROLE)}`;
    }
  } catch {
    roleOk = 'err';
  }
  let rulesV2 = 'unknown';
  try {
    await getDocFromServer(doc(db, 'test', 'rules_v2'));
    rulesV2 = 'true';
  } catch {
    rulesV2 = 'false';
  }
  const stuKeysOk = Object.keys(stuData).every((k) => COLLECTION_ALLOWED_KEYS.students.has(k))
    && ['STUDENT_ID', 'NAME', 'GENDER', 'STATUS', 'createdAt', 'updatedAt'].every((k) => k in stuData)
    && typeof stuData.FATHER_DECEASED === 'boolean'
    && typeof stuData.MOTHER_DECEASED === 'boolean';
  const extraKeys = Object.keys(rawExisting).filter(
    (k) => !COLLECTION_ALLOWED_KEYS.students.has(k)
  );
  const diag = [
    `email=${auth.currentUser?.email || '-'}`,
    `verified=${String(auth.currentUser?.emailVerified)}`,
    `role=${cachedCurrentUser?.ROLE || '-'}`,
    `rulesV2=${rulesV2}`,
    `adminRule=${adminRule}`,
    `roleOk=${roleOk}`,
    `bad=${badFields.join(',') || 'none'}`,
    `keysOk=${String(stuKeysOk)}`,
    `stuIdMatch=${String(rawExisting.STUDENT_ID === targetStudentId)}`,
    `hasCreatedAt=${String(isValidFirestoreTimestamp(rawExisting.createdAt))}`,
    `extra=${extraKeys.join(',') || 'none'}`,
  ].join(' ');
  const baseMsg = finalErr instanceof Error ? finalErr.message : String(finalErr);
  if (baseMsg.startsWith('{')) {
    try {
      const parsed = JSON.parse(baseMsg) as { error?: string; [k: string]: unknown };
      if (parsed && typeof parsed.error === 'string') {
        parsed.error = `${parsed.error} [${diag}]`;
        throw new Error(JSON.stringify(parsed));
      }
    } catch (jsonOrThrownErr) {
      if (jsonOrThrownErr instanceof Error && jsonOrThrownErr.message.includes(`[${diag}]`)) {
        throw jsonOrThrownErr;
      }
    }
  }
  throw new Error(`${baseMsg} [${diag}]`);
}

export async function importStudentsInFirestore(body: {
  rows: Array<Record<string, unknown>>;
  academicYear?: string;
  defaultClassId?: string;
}): Promise<{
  created: number;
  updated: number;
  skipped: number;
  skippedDetails: string[];
}> {
  const snapshot = cloneBootstrapPayload(await fetchBootstrapFromFirestore(true));
  const rows = Array.isArray(body.rows) ? body.rows : [];
  const workingYear = String(body.academicYear || snapshot.SETTINGS.ACTIVE_YEAR);
  assertActiveYearMutation(snapshot, workingYear, 'Impor data siswa');
  const activeSemester: 1 | 2 = snapshot.SETTINGS.ACTIVE_SEMESTER === 1 ? 1 : 2;
  const defaultClassId = String(body.defaultClassId || '').trim();

  const isUsableIdentity = (val: string): boolean => {
    const trimmed = val.trim();
    if (!trimmed) return false;
    if (/^[-_.\s0]+$/.test(trimmed)) return false;
    if (/^(n\/?a|null|none|kosong)$/i.test(trimmed)) return false;
    return true;
  };

  const normalizeNisIdentity = (val: unknown): string => {
    const raw = String(val ?? '').trim();
    if (!isUsableIdentity(raw)) return '';
    return raw.replace(/\s+/g, '').toUpperCase();
  };

  const makeExactBioKey = (nameVal: unknown, birthDateVal: unknown, fatherVal: unknown): string => {
    const n = cleanHumanTextValue(nameVal).toLowerCase();
    const bd = normalizeDateToISO(birthDateVal);
    const f = normParentName(String(fatherVal ?? ''));
    if (!n || !bd || !f) return '';
    return `${n}|${bd}|${f}`;
  };

  // Build immutable lookup indices of ALL existing students so import NEVER overwrites existing records
  const usedStudentIds = new Set<string>(snapshot.STUDENTS.map((s) => s.STUDENT_ID));
  const usedEnrollmentIds = new Set<string>(
    snapshot.ENROLLMENTS.map((e) => makeEnrollmentId(e.STUDENT_ID, e.ACADEMIC_YEAR))
  );

  const existingByNis = new Map<string, Student>();
  const existingByNisn = new Map<string, Student>();
  const existingByNik = new Map<string, Student>();
  const existingByBio = new Map<string, Student>();

  for (const s of snapshot.STUDENTS) {
    const sNis = normalizeNisIdentity(s.NIS);
    if (sNis && !existingByNis.has(sNis)) existingByNis.set(sNis, s);
    const sNisn = normalizeNisnValue(s.NISN);
    if (sNisn && !existingByNisn.has(sNisn)) existingByNisn.set(sNisn, s);
    const sNik = normalizeNikValue(s.NIK);
    if (sNik && !existingByNik.has(sNik)) existingByNik.set(sNik, s);
    const bioKey = makeExactBioKey(s.NAME, s.BIRTH_DATE, s.FATHER_NAME);
    if (bioKey && !existingByBio.has(bioKey)) existingByBio.set(bioKey, s);
  }

  const kkParentsMap = new Map<
    string,
    { father: string; mother: string; fatherDec: boolean; motherDec: boolean }
  >();
  for (const s of snapshot.STUDENTS) {
    const kk = normalizeValidKkNumber(s.KK_NUMBER);
    if (kk.length < 10) continue;
    if (!cleanHumanTextValue(s.FATHER_NAME) && !cleanHumanTextValue(s.MOTHER_NAME)) continue;
    const cur = kkParentsMap.get(kk) || { father: '', mother: '', fatherDec: false, motherDec: false };
    if (!cur.father && cleanHumanTextValue(s.FATHER_NAME)) {
      cur.father = cleanHumanTextValue(s.FATHER_NAME);
      cur.fatherDec = Boolean(s.FATHER_DECEASED);
    }
    if (!cur.mother && cleanHumanTextValue(s.MOTHER_NAME)) {
      cur.mother = cleanHumanTextValue(s.MOTHER_NAME);
      cur.motherDec = Boolean(s.MOTHER_DECEASED);
    }
    kkParentsMap.set(kk, cur);
  }
  for (const r of rows) {
    const kk = normalizeValidKkNumber(r.KK_NUMBER);
    if (kk.length < 10) continue;
    const f = cleanHumanTextValue(r.FATHER_NAME);
    const m = cleanHumanTextValue(r.MOTHER_NAME);
    if (!f && !m) continue;
    const cur = kkParentsMap.get(kk) || { father: '', mother: '', fatherDec: false, motherDec: false };
    if (!cur.father && f) {
      cur.father = f;
      cur.fatherDec = /\b(?:alm\.?|almarhum(?:ah)?)\s*\)?$/i.test(f);
    }
    if (!cur.mother && m) {
      cur.mother = m;
      cur.motherDec = /\b(?:alm\.?|almarhum(?:ah)?)\s*\)?$/i.test(m);
    }
    kkParentsMap.set(kk, cur);
  }

  const niksToParse = Array.from(
    new Set(
      rows
        .filter((r) => !r.PROVINCE || !r.REGENCY || !r.BIRTH_DATE || !r.GENDER)
        .map((r) => String(r.NIK || '').replace(/\D/g, ''))
        .filter((n) => n.length === 16 && !/^0+$/.test(n))
    )
  );
  const parsedResults = await parseNiksOfflineClient(niksToParse);
  const nikInfoMap = new Map<string, (typeof parsedResults)[number]>();
  niksToParse.forEach((n, idx) => nikInfoMap.set(n, parsedResults[idx] || {}));

  // Track identities seen in this import file so later rows cannot overwrite earlier rows
  const seenNisInFile = new Map<string, { rowNum: number; name: string }>();
  const seenNisnInFile = new Map<string, { rowNum: number; name: string }>();
  const seenNikInFile = new Map<string, { rowNum: number; name: string }>();
  const seenBioInFile = new Map<string, { rowNum: number; name: string }>();

  let created = 0;
  let skipped = 0;
  const skippedDetails: string[] = [];
  const studentOps: BatchOp[] = [];
  const enrOps: BatchOp[] = [];
  const affectedClassIds = new Set<string>();

  const recordSkip = (msg: string) => {
    skipped++;
    if (skippedDetails.length < 15) {
      skippedDetails.push(msg);
    }
  };

  for (let idx = 0; idx < rows.length; idx++) {
    const r = rows[idx];
    const rowNum = idx + 1;
    const nis = String(r.NIS || '').trim();
    const nisn = String(r.NISN || '').trim();
    const nik = String(r.NIK || '').replace(/\D/g, '');
    const name = toProperCase(cleanHumanTextValue(r.NAME));
    if (!name) {
      if (isUsableIdentity(nis) || isUsableIdentity(nisn) || normalizeNikValue(nik)) {
        recordSkip(`Baris ${rowNum}: Nama Lengkap kosong`);
      }
      continue;
    }

    const parsed = nik.length === 16 ? nikInfoMap.get(nik) : undefined;
    const normNis = normalizeNisIdentity(nis);
    const normNisn = normalizeNisnValue(nisn);
    const normNik = normalizeNikValue(nik);

    const kkNumber = String(r.KK_NUMBER || '').trim();
    const validKkNumber = normalizeValidKkNumber(kkNumber);
    const kkParents = validKkNumber.length >= 10 ? kkParentsMap.get(validKkNumber) : undefined;

    const fatherName = cleanHumanTextValue(r.FATHER_NAME) || kkParents?.father || '';
    const motherName = cleanHumanTextValue(r.MOTHER_NAME) || kkParents?.mother || '';
    const birthDate = normalizeDateToISO(r.BIRTH_DATE) || (parsed?.valid ? parsed.birthDate || '' : '') || '';
    const bioKey = makeExactBioKey(name, birthDate, fatherName);

    // Check against existing DB records first — NEVER overwrite old data
    const nisConflictDb = normNis ? existingByNis.get(normNis) : undefined;
    if (nisConflictDb) {
      recordSkip(`Baris ${rowNum} (${name}): NIS "${nis}" sudah terdaftar pada ${nisConflictDb.NAME}`);
      continue;
    }
    const nisnConflictDb = normNisn ? existingByNisn.get(normNisn) : undefined;
    if (nisnConflictDb) {
      recordSkip(`Baris ${rowNum} (${name}): NISN "${nisn}" sudah terdaftar pada ${nisnConflictDb.NAME}`);
      continue;
    }
    const nikConflictDb = normNik ? existingByNik.get(normNik) : undefined;
    if (nikConflictDb) {
      recordSkip(`Baris ${rowNum} (${name}): NIK "${nik}" sudah terdaftar pada ${nikConflictDb.NAME}`);
      continue;
    }
    if (!normNis && !normNisn && !normNik && bioKey) {
      const bioConflictDb = existingByBio.get(bioKey);
      if (bioConflictDb) {
        recordSkip(`Baris ${rowNum} (${name}): data identik sudah terdaftar pada ${bioConflictDb.NAME}`);
        continue;
      }
    }

    // Check against earlier rows in the same Excel file
    const nisConflictFile = normNis ? seenNisInFile.get(normNis) : undefined;
    if (nisConflictFile) {
      recordSkip(
        `Baris ${rowNum} (${name}): NIS "${nis}" ganda dengan baris ${nisConflictFile.rowNum} (${nisConflictFile.name})`
      );
      continue;
    }
    const nisnConflictFile = normNisn ? seenNisnInFile.get(normNisn) : undefined;
    if (nisnConflictFile) {
      recordSkip(
        `Baris ${rowNum} (${name}): NISN "${nisn}" ganda dengan baris ${nisnConflictFile.rowNum} (${nisnConflictFile.name})`
      );
      continue;
    }
    const nikConflictFile = normNik ? seenNikInFile.get(normNik) : undefined;
    if (nikConflictFile) {
      recordSkip(
        `Baris ${rowNum} (${name}): NIK "${nik}" ganda dengan baris ${nikConflictFile.rowNum} (${nikConflictFile.name})`
      );
      continue;
    }
    if (!normNis && !normNisn && !normNik && bioKey) {
      const bioConflictFile = seenBioInFile.get(bioKey);
      if (bioConflictFile) {
        recordSkip(
          `Baris ${rowNum} (${name}): data identik ganda dengan baris ${bioConflictFile.rowNum} (${bioConflictFile.name})`
        );
        continue;
      }
    }

    const rawClassName = String(r.CLASS_NAME || '').trim().replace(/\s+/g, ' ').toLowerCase();
    const clsMatch = rawClassName
      ? snapshot.CLASSES.find(
          (c) =>
            c.ACADEMIC_YEAR === workingYear &&
            c.CLASS_NAME.trim().replace(/\s+/g, ' ').toLowerCase() === rawClassName
        )
      : undefined;
    const rawClassId = clsMatch?.CLASS_ID || String(r.CLASS_ID || '').trim() || defaultClassId || '';
    const classId = rawClassId ? sanitizeFirestoreId(rawClassId) : '';

    const fatherDeceased = cleanHumanTextValue(r.FATHER_NAME)
      ? /\b(?:alm\.?|almarhum(?:ah)?)\s*\)?$/i.test(fatherName)
      : Boolean(kkParents?.fatherDec) || /\b(?:alm\.?|almarhum(?:ah)?)\s*\)?$/i.test(fatherName);
    const motherDeceased = cleanHumanTextValue(r.MOTHER_NAME)
      ? /\b(?:alm\.?|almarhum(?:ah)?)\s*\)?$/i.test(motherName)
      : Boolean(kkParents?.motherDec) || /\b(?:alm\.?|almarhum(?:ah)?)\s*\)?$/i.test(motherName);

    const excelGender = r.GENDER === 'P' || r.GENDER === 'L' ? r.GENDER : undefined;
    const gender: Gender =
      excelGender || (parsed?.valid && parsed.gender ? parsed.gender : undefined) || 'L';
    const status: StudentStatus = r.STATUS === 'NONAKTIF' ? 'NONAKTIF' : 'AKTIF';

    const address = cleanHumanTextValue(r.ADDRESS);
    const rawWaliName = cleanHumanTextValue(r.WALI_NAME);
    const rawWaliRel = cleanHumanTextValue(r.WALI_RELATION);
    const rawWaliAddr = cleanHumanTextValue(r.WALI_ADDRESS);
    const fNorm = normParentName(fatherName);
    const mNorm = normParentName(motherName);
    const wNorm = normParentName(rawWaliName);
    const isFatherRoleWord = /^(?:ayah|ayah\s+kandung|bapak|orang\s+tua|ortu)$/i.test(rawWaliName);
    const isMotherRoleWord = /^(?:ibu|ibu\s+kandung)$/i.test(rawWaliName);

    let waliMode: WaliMode = 'AYAH';
    let waliName = fatherName;
    let waliRelation = fatherName ? 'Ayah Kandung' : '';
    const waliAddress = rawWaliAddr || address;

    if (!rawWaliName || isFatherRoleWord) {
      waliMode = 'AYAH';
      waliName = fatherName;
      waliRelation = fatherName ? 'Ayah Kandung' : '';
    } else if (
      isMotherRoleWord ||
      (mNorm && wNorm === mNorm && (!rawWaliRel || /^(?:ibu(?:\s+kandung)?|wali)$/i.test(rawWaliRel)))
    ) {
      waliMode = 'IBU';
      waliName = motherName || rawWaliName;
      waliRelation = rawWaliRel || (waliName ? 'Ibu Kandung' : '');
    } else if (
      fNorm &&
      wNorm === fNorm &&
      (!rawWaliRel || /^(?:ayah(?:\s+kandung)?|wali)$/i.test(rawWaliRel))
    ) {
      waliMode = 'AYAH';
      waliName = fatherName;
      waliRelation = rawWaliRel || 'Ayah Kandung';
    } else {
      waliMode = 'MANUAL';
      waliName = rawWaliName;
      waliRelation = rawWaliRel || 'Wali';
    }

    let newStudentId = genDocId('STU');
    while (usedStudentIds.has(newStudentId)) {
      newStudentId = genDocId('STU');
    }
    usedStudentIds.add(newStudentId);

    const stuPayload: Student = normalizeStudentWaliFields({
      STUDENT_ID: newStudentId,
      NIS: nis,
      NISN: nisn,
      NIK: nik,
      KK_NUMBER: kkNumber,
      NAME: name,
      FATHER_NAME: fatherName,
      MOTHER_NAME: motherName,
      FATHER_DECEASED: fatherDeceased,
      MOTHER_DECEASED: motherDeceased,
      GENDER: gender,
      BIRTH_PLACE: String(r.BIRTH_PLACE || '').trim(),
      BIRTH_DATE: birthDate,
      CHILD_ORDER: '',
      SIBLING_COUNT: '',
      RELIGION: String(r.RELIGION || 'Islam').trim(),
      CLASS_ID: classId,
      ADDRESS: address,
      RT_RW: String(r.RT_RW || '').trim(),
      VILLAGE: String(r.VILLAGE || '').trim(),
      DISTRICT: String(r.DISTRICT || (parsed?.valid ? parsed.district : '') || '').trim(),
      REGENCY: String(r.REGENCY || (parsed?.valid ? parsed.regency : '') || '').trim(),
      PROVINCE: String(r.PROVINCE || (parsed?.valid ? parsed.province : '') || '').trim(),
      KEDATANGAN:
        normalizeDateToISO(r.KEDATANGAN) ||
        String(r.KEDATANGAN || '').trim() ||
        new Date().toISOString().slice(0, 10),
      PARENT_NAME: fatherName,
      WALI_MODE: waliMode,
      WALI_NAME: waliName,
      WALI_RELATION: waliRelation,
      WALI_ADDRESS: waliAddress,
      WALI_SOURCE_KEY: '',
      PHOTO: '',
      PHONE: String(r.PHONE || '').trim(),
      STATUS: status,
      STATUS_DATE: normalizeDateToISO(r.STATUS_DATE) || new Date().toISOString().slice(0, 10),
      ENTRY_YEAR: workingYear,
      FATHER_NIK: '',
      MOTHER_NIK: '',
      FATHER_EDU_LEVEL: '',
      FATHER_EDU_SCHOOL: '',
      MOTHER_EDU_LEVEL: '',
      MOTHER_EDU_SCHOOL: '',
      FATHER_JOB: '',
      MOTHER_JOB: '',
      FATHER_INCOME: '',
      MOTHER_INCOME: '',
      FATHER_ISLAMIC_ORG: '',
      MOTHER_ISLAMIC_ORG: '',
      FATHER_NONFORMAL_EDU: '',
      MOTHER_NONFORMAL_EDU: '',
      KK_MEMBERS: [],
      PESANTREN_HISTORY: [],
      ACHIEVEMENTS: [],
      MEDICAL_HISTORY: [],
    });

    if (normNis) seenNisInFile.set(normNis, { rowNum, name });
    if (normNisn) seenNisnInFile.set(normNisn, { rowNum, name });
    if (normNik) seenNikInFile.set(normNik, { rowNum, name });
    if (bioKey) seenBioInFile.set(bioKey, { rowNum, name });

    snapshot.STUDENTS.push(stuPayload);
    created++;

    const stuDocId = sanitizeFirestoreId(stuPayload.STUDENT_ID);
    const stuData = sanitizeStudentDoc({ ...stuPayload, STUDENT_ID: stuDocId }, serverTimestamp());
    studentOps.push({
      type: 'set',
      ref: doc(db, 'students', stuDocId),
      data: stuData,
    });

    const newEnr: Enrollment = {
      STUDENT_ID: stuDocId,
      CLASS_ID: stuPayload.CLASS_ID,
      ACADEMIC_YEAR: workingYear,
      STATUS: stuPayload.STATUS,
      STATUS_SEMESTER: stuPayload.STATUS === 'NONAKTIF' ? activeSemester : 0,
      STATUS_DATE: stuPayload.STATUS === 'NONAKTIF' ? stuPayload.STATUS_DATE : '',
      PROMOTION_RESULT: 'BELUM',
      NEXT_CLASS_ID: '',
      NEXT_ACADEMIC_YEAR: '',
    };
    const sanitizedEnr = sanitizeEnrollmentDoc(newEnr, serverTimestamp());
    if (!usedEnrollmentIds.has(sanitizedEnr.id)) {
      usedEnrollmentIds.add(sanitizedEnr.id);
      snapshot.ENROLLMENTS.push(newEnr);
      enrOps.push({
        type: 'set',
        ref: doc(db, 'enrollments', sanitizedEnr.id),
        data: sanitizedEnr.data,
      });
    }

    if (stuPayload.CLASS_ID && stuPayload.STATUS === 'AKTIF') {
      affectedClassIds.add(stuPayload.CLASS_ID);
    }
  }

  if (created === 0) {
    return { created: 0, updated: 0, skipped, skippedDetails };
  }

  try {
    await commitBatchOps(studentOps, 'students');
  } catch (err) {
    invalidateBootstrapCache();
    const errMsg = err instanceof Error ? err.message : String(err);
    if (/permission/i.test(errMsg) && !errMsg.includes('rulesV2=')) {
      const matchedOp =
        studentOps.find((op) => errMsg.includes(op.ref.path)) || studentOps[0];
      if (matchedOp && matchedOp.type !== 'delete') {
        const targetId = matchedOp.ref.id;
        await buildAndThrowStudentPermissionDiag(matchedOp.data, {}, targetId, err);
      }
    }
    throw err;
  }

  try {
    await commitBatchOps(enrOps, 'enrollments');
  } catch (err) {
    invalidateBootstrapCache();
    throw err;
  }

  const existingRecapById = new Map(snapshot.RECAP.map((r) => [r.RECAP_ID, r]));
  const existingRecapIds = new Set(existingRecapById.keys());
  const recapOps: BatchOp[] = [];
  affectedClassIds.forEach((cid) => {
    ([1, 2] as const).forEach((sem) => {
      const res = computeRecapsForClassInMemory(snapshot, cid, sem, workingYear);
      res.upserts.forEach((rec) => {
        const op = upsertRecapOp(rec, existingRecapIds, existingRecapById);
        if (op) recapOps.push(op);
      });
      applyRecapResultToSnapshot(snapshot, { upserts: res.upserts, deleteIds: [] });
    });
  });

  const importAudit = createAuditLogOp(
    'IMPORT_STUDENTS',
    `Impor Excel siswa (tanpa menimpa data lama): ${created} baru${skipped > 0 ? `, ${skipped} dilewati` : ''}`
  );
  if (importAudit) recapOps.push(importAudit.op);
  try {
    await commitBatchOps(recapOps, 'recaps');
  } catch (err) {
    invalidateBootstrapCache();
    throw err;
  }
  if (importAudit) appendAuditLogToSnapshot(snapshot, importAudit.log);
  commitMutationSnapshot(snapshot);
  void maybeAutoSyncToSheets(snapshot.SETTINGS);
  return { created, updated: 0, skipped, skippedDetails };
}

export async function deleteStudentInFirestore(studentId: string, workingYear?: string): Promise<{ ok: true }> {
  const snapshot = await getMutationSnapshot();
  assertActiveYearMutation(snapshot, workingYear, 'Penghapusan data siswa');
  const stu = snapshot.STUDENTS.find((s) => s.STUDENT_ID === studentId);
  if (!stu) throw new Error('Siswa tidak ditemukan.');

  const affectedCombos = new Set<string>();
  snapshot.RECAP.filter((r) => r.STUDENT_ID === studentId).forEach((r) => {
    if (r.CLASS_ID) affectedCombos.add(`${r.CLASS_ID}::${r.SEMESTER}::${r.ACADEMIC_YEAR}`);
  });
  snapshot.ENROLLMENTS.filter((e) => e.STUDENT_ID === studentId).forEach((e) => {
    if (e.CLASS_ID) {
      affectedCombos.add(`${e.CLASS_ID}::1::${e.ACADEMIC_YEAR}`);
      affectedCombos.add(`${e.CLASS_ID}::2::${e.ACADEMIC_YEAR}`);
    }
  });

  const ops: BatchOp[] = [{ type: 'delete', ref: doc(db, 'students', studentId) }];
  snapshot.ENROLLMENTS.filter((e) => e.STUDENT_ID === studentId).forEach((e) => {
    ops.push({ type: 'delete', ref: doc(db, 'enrollments', makeEnrollmentId(e.STUDENT_ID, e.ACADEMIC_YEAR)) });
  });
  snapshot.SCORES.filter((s) => s.STUDENT_ID === studentId).forEach((s) => {
    ops.push({ type: 'delete', ref: doc(db, 'scores', s.SCORE_ID) });
  });
  snapshot.RECAP.filter((r) => r.STUDENT_ID === studentId).forEach((r) => {
    ops.push({ type: 'delete', ref: doc(db, 'recaps', r.RECAP_ID) });
  });
  snapshot.EXTRACURRICULAR.filter((e) => e.STUDENT_ID === studentId).forEach((e) => {
    ops.push({ type: 'delete', ref: doc(db, 'extracurriculars', e.EXTRA_ID) });
  });
  snapshot.TEACHER_NOTES.filter((n) => n.STUDENT_ID === studentId).forEach((n) => {
    ops.push({ type: 'delete', ref: doc(db, 'teacher_notes', n.NOTE_ID) });
  });
  snapshot.REPORT_FILES.filter((r) => r.STUDENT_ID === studentId).forEach((r) => {
    ops.push({ type: 'delete', ref: doc(db, 'report_files', r.REPORT_ID) });
  });

  snapshot.STUDENTS = snapshot.STUDENTS.filter((s) => s.STUDENT_ID !== studentId);
  snapshot.ENROLLMENTS = snapshot.ENROLLMENTS.filter((e) => e.STUDENT_ID !== studentId);
  snapshot.SCORES = snapshot.SCORES.filter((s) => s.STUDENT_ID !== studentId);
  snapshot.RECAP = snapshot.RECAP.filter((r) => r.STUDENT_ID !== studentId);
  snapshot.EXTRACURRICULAR = snapshot.EXTRACURRICULAR.filter((e) => e.STUDENT_ID !== studentId);
  snapshot.TEACHER_NOTES = snapshot.TEACHER_NOTES.filter((n) => n.STUDENT_ID !== studentId);
  snapshot.REPORT_FILES = snapshot.REPORT_FILES.filter((r) => r.STUDENT_ID !== studentId);

  const existingRecapById = new Map(snapshot.RECAP.map((r) => [r.RECAP_ID, r]));
  const existingRecapIds = new Set(existingRecapById.keys());
  affectedCombos.forEach((key) => {
    const [cid, semStr, yr] = key.split('::');
    const res = computeRecapsForClassInMemory(snapshot, cid, Number(semStr) as 1 | 2, yr);
    res.upserts.forEach((r) => {
      const op = upsertRecapOp(r, existingRecapIds, existingRecapById);
      if (op) ops.push(op);
    });
    res.deleteIds.forEach((id) => ops.push({ type: 'delete', ref: doc(db, 'recaps', id) }));
    applyRecapResultToSnapshot(snapshot, res);
  });

  const auditEntry = createAuditLogOp('DELETE_STUDENT', `Menghapus data siswa ${stu.NAME}`);
  if (auditEntry) ops.push(auditEntry.op);

  await commitBatchOps(ops, `students/${studentId}`);
  if (auditEntry) appendAuditLogToSnapshot(snapshot, auditEntry.log);
  commitMutationSnapshot(snapshot);
  void maybeAutoSyncToSheets(snapshot.SETTINGS);
  return { ok: true };
}

export async function bulkDeleteStudentsInFirestore(
  studentIds: string[],
  workingYear?: string
): Promise<{ ok: true; deleted: number }> {
  const idSet = new Set((studentIds || []).map((id) => String(id || '').trim()).filter(Boolean));
  if (idSet.size === 0) throw new Error('Tidak ada siswa yang dipilih untuk dihapus.');

  const snapshot = await getMutationSnapshot();
  assertActiveYearMutation(snapshot, workingYear, 'Penghapusan data siswa massal');
  const toDelete = snapshot.STUDENTS.filter((s) => idSet.has(s.STUDENT_ID));
  if (toDelete.length === 0) throw new Error('Data siswa terpilih tidak ditemukan.');

  const ops: BatchOp[] = [];
  toDelete.forEach((s) => ops.push({ type: 'delete', ref: doc(db, 'students', s.STUDENT_ID) }));
  snapshot.ENROLLMENTS.filter((e) => idSet.has(e.STUDENT_ID)).forEach((e) => {
    ops.push({ type: 'delete', ref: doc(db, 'enrollments', makeEnrollmentId(e.STUDENT_ID, e.ACADEMIC_YEAR)) });
  });
  snapshot.SCORES.filter((s) => idSet.has(s.STUDENT_ID)).forEach((s) => {
    ops.push({ type: 'delete', ref: doc(db, 'scores', s.SCORE_ID) });
  });
  snapshot.RECAP.filter((r) => idSet.has(r.STUDENT_ID)).forEach((r) => {
    ops.push({ type: 'delete', ref: doc(db, 'recaps', r.RECAP_ID) });
  });
  snapshot.EXTRACURRICULAR.filter((e) => idSet.has(e.STUDENT_ID)).forEach((e) => {
    ops.push({ type: 'delete', ref: doc(db, 'extracurriculars', e.EXTRA_ID) });
  });
  snapshot.TEACHER_NOTES.filter((n) => idSet.has(n.STUDENT_ID)).forEach((n) => {
    ops.push({ type: 'delete', ref: doc(db, 'teacher_notes', n.NOTE_ID) });
  });
  snapshot.REPORT_FILES.filter((r) => idSet.has(r.STUDENT_ID)).forEach((r) => {
    ops.push({ type: 'delete', ref: doc(db, 'report_files', r.REPORT_ID) });
  });

  snapshot.STUDENTS = snapshot.STUDENTS.filter((s) => !idSet.has(s.STUDENT_ID));
  snapshot.ENROLLMENTS = snapshot.ENROLLMENTS.filter((e) => !idSet.has(e.STUDENT_ID));
  snapshot.SCORES = snapshot.SCORES.filter((s) => !idSet.has(s.STUDENT_ID));
  snapshot.RECAP = snapshot.RECAP.filter((r) => !idSet.has(r.STUDENT_ID));
  snapshot.EXTRACURRICULAR = snapshot.EXTRACURRICULAR.filter((e) => !idSet.has(e.STUDENT_ID));
  snapshot.TEACHER_NOTES = snapshot.TEACHER_NOTES.filter((n) => !idSet.has(n.STUDENT_ID));
  snapshot.REPORT_FILES = snapshot.REPORT_FILES.filter((r) => !idSet.has(r.STUDENT_ID));
  ops.push(...buildAllRecapsOps(snapshot));

  const auditEntry = createAuditLogOp('DELETE_STUDENT_BULK', `Menghapus ${toDelete.length} data siswa terpilih secara massal`);
  if (auditEntry) ops.push(auditEntry.op);

  await commitBatchOps(ops, 'students');
  if (auditEntry) appendAuditLogToSnapshot(snapshot, auditEntry.log);
  commitMutationSnapshot(snapshot);
  void maybeAutoSyncToSheets(snapshot.SETTINGS);
  return { ok: true, deleted: toDelete.length };
}

// ---------- Classes CRUD + Clone ----------

export async function saveClassInFirestore(body: Partial<SchoolClass>): Promise<{ cls: SchoolClass }> {
  if (!body.CLASS_NAME?.trim()) throw new Error('Nama kelas wajib diisi.');
  const snapshot = await getMutationSnapshot();
  const existingIdx = body.CLASS_ID ? snapshot.CLASSES.findIndex((c) => c.CLASS_ID === body.CLASS_ID) : -1;
  const existing = existingIdx >= 0 ? snapshot.CLASSES[existingIdx] : undefined;

  const cls: SchoolClass = existing
    ? {
        ...existing,
        ...body,
        CLASS_ID: existing.CLASS_ID,
        CLASS_NAME: body.CLASS_NAME.trim(),
      }
    : {
        CLASS_ID: genDocId('CLS'),
        LEVEL: (body.LEVEL || snapshot.SETTINGS.SCHOOL_LEVEL) as SchoolLevel,
        GRADE: String(body.GRADE || '1').trim(),
        CLASS_NAME: body.CLASS_NAME.trim(),
        HOMEROOM_TEACHER: String(body.HOMEROOM_TEACHER || '').trim(),
        ACADEMIC_YEAR: String(body.ACADEMIC_YEAR || snapshot.SETTINGS.ACTIVE_YEAR),
        ACTIVE: body.ACTIVE !== false,
      };
  assertActiveYearMutation(snapshot, cls.ACADEMIC_YEAR, 'Perubahan data kelas');

  const classRef = doc(db, 'classes', cls.CLASS_ID);
  const classData = sanitizeClassDoc(cls, serverTimestamp());
  const ops: BatchOp[] = [
    existing
      ? buildExistingWriteOp('classes', cls.CLASS_ID, classRef, classData, ['CLASS_ID', 'createdAt'])
      : { type: 'set', ref: classRef, data: classData },
  ];
  const auditEntry = createAuditLogOp(
    existing ? 'UPDATE_CLASS' : 'CREATE_CLASS',
    `${existing ? 'Memperbarui' : 'Menambahkan'} kelas ${cls.CLASS_NAME} (${cls.ACADEMIC_YEAR})`
  );
  if (auditEntry) ops.push(auditEntry.op);

  await commitBatchOps(ops, `classes/${cls.CLASS_ID}`);
  if (existingIdx >= 0) {
    snapshot.CLASSES[existingIdx] = cls;
  } else {
    snapshot.CLASSES.push(cls);
  }
  snapshot.CLASSES = sortClasses(snapshot.CLASSES);
  if (auditEntry) appendAuditLogToSnapshot(snapshot, auditEntry.log);
  commitMutationSnapshot(snapshot);
  void maybeAutoSyncToSheets(snapshot.SETTINGS);
  return { cls };
}

export async function cloneClassesInFirestore(body: {
  sourceYear?: string;
  targetYear?: string;
}): Promise<{ cloned: number }> {
  const { sourceYear, targetYear } = body;
  if (!sourceYear || !targetYear || sourceYear === targetYear) {
    throw new Error('Tahun ajaran sumber dan tujuan harus berbeda.');
  }
  const snapshot = await getMutationSnapshot();
  assertActiveYearMutation(snapshot, targetYear, 'Penyalinan kelas');
  const sourceClasses = snapshot.CLASSES.filter((c) => c.ACADEMIC_YEAR === sourceYear);
  if (sourceClasses.length === 0) throw new Error(`Tidak ada kelas di tahun ajaran ${sourceYear}.`);

  const ops: BatchOp[] = [];
  let cloned = 0;
  sourceClasses.forEach((sc) => {
    const exists = snapshot.CLASSES.some(
      (c) => c.ACADEMIC_YEAR === targetYear && c.CLASS_NAME.toLowerCase() === sc.CLASS_NAME.toLowerCase()
    );
    if (!exists) {
      const nextCls: SchoolClass = {
        ...sc,
        CLASS_ID: genDocId('CLS'),
        ACADEMIC_YEAR: targetYear,
      };
      snapshot.CLASSES.push(nextCls);
      ops.push({ type: 'set', ref: doc(db, 'classes', nextCls.CLASS_ID), data: sanitizeClassDoc(nextCls) });
      cloned++;
    }
  });

  const auditEntry = createAuditLogOp('CLONE_CLASSES', `Menyalin ${cloned} kelas dari ${sourceYear} ke ${targetYear}`);
  if (auditEntry) ops.push(auditEntry.op);
  await commitBatchOps(ops, 'classes');
  snapshot.CLASSES = sortClasses(snapshot.CLASSES);
  if (auditEntry) appendAuditLogToSnapshot(snapshot, auditEntry.log);
  commitMutationSnapshot(snapshot);
  void maybeAutoSyncToSheets(snapshot.SETTINGS);
  return { cloned };
}

export async function deleteClassInFirestore(classId: string): Promise<{ ok: true }> {
  const snapshot = await getMutationSnapshot();
  const cls = snapshot.CLASSES.find((c) => c.CLASS_ID === classId);
  if (!cls) throw new Error('Kelas tidak ditemukan.');
  assertActiveYearMutation(snapshot, cls.ACADEMIC_YEAR, 'Penghapusan kelas');

  const ops: BatchOp[] = [{ type: 'delete', ref: doc(db, 'classes', classId) }];
  const auditEntry = createAuditLogOp('DELETE_CLASS', `Menghapus kelas ${cls.CLASS_NAME}`);
  if (auditEntry) ops.push(auditEntry.op);
  await commitBatchOps(ops, `classes/${classId}`);

  snapshot.CLASSES = snapshot.CLASSES.filter((c) => c.CLASS_ID !== classId);
  if (auditEntry) appendAuditLogToSnapshot(snapshot, auditEntry.log);
  commitMutationSnapshot(snapshot);
  void maybeAutoSyncToSheets(snapshot.SETTINGS);
  return { ok: true };
}

// ---------- Subjects CRUD ----------

export async function saveSubjectInFirestore(
  body: Partial<Subject> & { workingYear?: string }
): Promise<{ subject: Subject; shiftedCount: number }> {
  if (!body.SUBJECT_NAME?.trim() || !body.SUBJECT_NAME_ARAB?.trim()) {
    throw new Error('Nama mapel Indonesia dan Arab wajib diisi.');
  }
  const snapshot = await getMutationSnapshot();
  if (body.workingYear) {
    assertActiveYearMutation(snapshot, body.workingYear, 'Perubahan mata pelajaran');
  }
  const existingIdx = body.SUBJECT_ID
    ? snapshot.SUBJECTS.findIndex((s) => s.SUBJECT_ID === body.SUBJECT_ID)
    : -1;

  const requestedOrder = Math.max(
    1,
    Math.round(
      Number(body.DISPLAY_ORDER) ||
        (existingIdx >= 0 ? snapshot.SUBJECTS[existingIdx].DISPLAY_ORDER : snapshot.SUBJECTS.length + 1)
    )
  );

  const normalizedSubName = formatSubjectName(body.SUBJECT_NAME);
  const subject: Subject =
    existingIdx >= 0
      ? {
          ...snapshot.SUBJECTS[existingIdx],
          ...body,
          SUBJECT_ID: snapshot.SUBJECTS[existingIdx].SUBJECT_ID,
          SUBJECT_NAME: normalizedSubName,
          SUBJECT_NAME_ARAB: body.SUBJECT_NAME_ARAB.trim(),
          DISPLAY_ORDER: requestedOrder,
        }
      : {
          SUBJECT_ID: genDocId('SUB'),
          LEVEL: String(body.LEVEL || snapshot.SETTINGS.SCHOOL_LEVEL),
          CODE: String(body.CODE || '').trim().toUpperCase(),
          SUBJECT_NAME: normalizedSubName,
          SUBJECT_NAME_ARAB: body.SUBJECT_NAME_ARAB.trim(),
          GROUP_NAME: String(body.GROUP_NAME || 'Umum').trim(),
          DISPLAY_ORDER: requestedOrder,
          ACTIVE: body.ACTIVE !== false,
        };

  // Cascading auto-shift when target DISPLAY_ORDER collides with an existing subject:
  // the colliding subject moves to +1, and any subsequent colliding subjects cascade down (+1 each).
  const otherSubjects = snapshot.SUBJECTS
    .filter((s) => s.SUBJECT_ID !== subject.SUBJECT_ID)
    .sort((a, b) => (a.DISPLAY_ORDER || 0) - (b.DISPLAY_ORDER || 0) || a.SUBJECT_NAME.localeCompare(b.SUBJECT_NAME));

  const shiftedSubjects: Subject[] = [];
  let occupied = requestedOrder;
  let shifting = false;
  for (const other of otherSubjects) {
    const curOrder = Math.max(1, Math.round(Number(other.DISPLAY_ORDER) || 1));
    if (!shifting) {
      if (curOrder < requestedOrder) continue;
      if (curOrder === requestedOrder) {
        shifting = true;
        occupied = requestedOrder + 1;
        shiftedSubjects.push({ ...other, DISPLAY_ORDER: occupied });
      } else {
        break;
      }
    } else {
      if (curOrder <= occupied) {
        occupied += 1;
        shiftedSubjects.push({ ...other, DISPLAY_ORDER: occupied });
      } else {
        break;
      }
    }
  }

  const shiftedMap = new Map(shiftedSubjects.map((s) => [s.SUBJECT_ID, s]));
  snapshot.SUBJECTS = snapshot.SUBJECTS.map((s) => shiftedMap.get(s.SUBJECT_ID) || s);
  if (existingIdx >= 0) {
    snapshot.SUBJECTS[existingIdx] = subject;
  } else {
    snapshot.SUBJECTS.push(subject);
  }
  snapshot.SUBJECTS.sort((a, b) => (a.DISPLAY_ORDER || 0) - (b.DISPLAY_ORDER || 0));

  const subRef = doc(db, 'subjects', subject.SUBJECT_ID);
  const subData = sanitizeSubjectDoc(subject, serverTimestamp());
  const ops: BatchOp[] = [
    existingIdx >= 0
      ? buildExistingWriteOp('subjects', subject.SUBJECT_ID, subRef, subData, ['SUBJECT_ID', 'createdAt'])
      : { type: 'set', ref: subRef, data: subData },
    ...shiftedSubjects.map((shifted) =>
      buildExistingWriteOp(
        'subjects',
        shifted.SUBJECT_ID,
        doc(db, 'subjects', shifted.SUBJECT_ID),
        sanitizeSubjectDoc(shifted, serverTimestamp()),
        ['SUBJECT_ID', 'createdAt']
      )
    ),
    ...buildAllRecapsOps(snapshot),
  ];
  const auditEntry = createAuditLogOp(
    existingIdx >= 0 ? 'UPDATE_SUBJECT' : 'CREATE_SUBJECT',
    `${existingIdx >= 0 ? 'Memperbarui' : 'Menambahkan'} mapel ${subject.SUBJECT_NAME} (urut ${subject.DISPLAY_ORDER}${
      shiftedSubjects.length > 0 ? `, menggeser ${shiftedSubjects.length} mapel di bawahnya` : ''
    })`
  );
  if (auditEntry) ops.push(auditEntry.op);

  await commitBatchOps(ops, 'subjects');
  if (auditEntry) appendAuditLogToSnapshot(snapshot, auditEntry.log);
  commitMutationSnapshot(snapshot);
  void maybeAutoSyncToSheets(snapshot.SETTINGS);
  return { subject, shiftedCount: shiftedSubjects.length };
}

export async function deleteSubjectInFirestore(
  subjectId: string,
  workingYear?: string
): Promise<{ ok: true }> {
  const snapshot = await getMutationSnapshot();
  if (workingYear) {
    assertActiveYearMutation(snapshot, workingYear, 'Penghapusan mata pelajaran');
  }
  const sub = snapshot.SUBJECTS.find((s) => s.SUBJECT_ID === subjectId);
  if (!sub) throw new Error('Mata pelajaran tidak ditemukan.');

  const ops: BatchOp[] = [{ type: 'delete', ref: doc(db, 'subjects', subjectId) }];
  snapshot.SCORES.filter((sc) => sc.SUBJECT_ID === subjectId).forEach((sc) => {
    ops.push({ type: 'delete', ref: doc(db, 'scores', sc.SCORE_ID) });
  });
  snapshot.SUBJECTS = snapshot.SUBJECTS.filter((s) => s.SUBJECT_ID !== subjectId);
  snapshot.SCORES = snapshot.SCORES.filter((sc) => sc.SUBJECT_ID !== subjectId);
  ops.push(...buildAllRecapsOps(snapshot));

  const auditEntry = createAuditLogOp('DELETE_SUBJECT', `Menghapus mapel ${sub.SUBJECT_NAME}`);
  if (auditEntry) ops.push(auditEntry.op);

  await commitBatchOps(ops, `subjects/${subjectId}`);
  if (auditEntry) appendAuditLogToSnapshot(snapshot, auditEntry.log);
  commitMutationSnapshot(snapshot);
  void maybeAutoSyncToSheets(snapshot.SETTINGS);
  return { ok: true };
}

// ---------- Academic Years & Promotions ----------

export async function createAcademicYearInFirestore(body: Partial<AcademicYear>) {
  const name = String(body.YEAR_NAME || '').trim();
  if (!name) throw new Error('Nama tahun ajaran wajib diisi.');

  const snapshot = await getMutationSnapshot();
  if (snapshot.ACADEMIC_YEARS.some((y) => y.YEAR_NAME === name)) {
    throw new Error(`Tahun ajaran ${name} sudah ada.`);
  }
  const newYr: AcademicYear = {
    YEAR_ID: genDocId('YR'),
    YEAR_NAME: name,
    ACTIVE_SEMESTER: body.ACTIVE_SEMESTER === 2 ? 2 : 1,
    IS_ACTIVE: false,
  };
  const ops: BatchOp[] = [
    { type: 'set', ref: doc(db, 'academic_years', newYr.YEAR_ID), data: sanitizeAcademicYearDoc(newYr) },
  ];
  const auditEntry = createAuditLogOp('CREATE_YEAR', `Menambahkan tahun ajaran ${name}`);
  if (auditEntry) ops.push(auditEntry.op);

  await commitBatchOps(ops, `academic_years/${newYr.YEAR_ID}`);
  snapshot.ACADEMIC_YEARS = sortAcademicYearsAsc([...snapshot.ACADEMIC_YEARS, newYr]);
  if (auditEntry) appendAuditLogToSnapshot(snapshot, auditEntry.log);
  commitMutationSnapshot(snapshot);
  void maybeAutoSyncToSheets(snapshot.SETTINGS);
  return { year: newYr, ACADEMIC_YEARS: snapshot.ACADEMIC_YEARS };
}

export async function updateAcademicYearInFirestore(yearId: string, body: Partial<AcademicYear>) {
  const snapshot = await getMutationSnapshot();
  const yr = snapshot.ACADEMIC_YEARS.find((y) => y.YEAR_ID === yearId);
  if (!yr) throw new Error('Tahun ajaran tidak ditemukan.');

  const newName = String(body.YEAR_NAME || '').trim();
  if (!newName) throw new Error('Nama tahun ajaran wajib diisi.');
  if (snapshot.ACADEMIC_YEARS.some((y) => y.YEAR_ID !== yearId && y.YEAR_NAME === newName)) {
    throw new Error(`Tahun ajaran ${newName} sudah ada.`);
  }

  const oldName = yr.YEAR_NAME;
  yr.YEAR_NAME = newName;
  const ops: BatchOp[] = [];
  ops.push(
    buildExistingWriteOp(
      'academic_years',
      yearId,
      doc(db, 'academic_years', yearId),
      sanitizeAcademicYearDoc(yr),
      ['YEAR_ID', 'createdAt']
    )
  );

  let updatedSettings = false;
  if (oldName !== newName) {
    if (snapshot.SETTINGS.ACTIVE_YEAR === oldName) {
      updatedSettings = true;
      snapshot.SETTINGS.ACTIVE_YEAR = newName;
      const settingsInspection = docInspectionCache.get('app_config/settings');
      if (settingsInspection?.needsFullReplace && snapshot.user.ROLE === 'ADMIN') {
        ops.push(
          buildExistingWriteOp(
            'app_config',
            'settings',
            doc(db, 'app_config', 'settings'),
            sanitizeSettingsForAppConfig(snapshot.SETTINGS, true, serverTimestamp()),
            ['createdAt']
          )
        );
      } else {
        const fullSettings = sanitizeSettingsForAppConfig(snapshot.SETTINGS, true, serverTimestamp());
        ops.push({
          type: 'update',
          ref: doc(db, 'app_config', 'settings'),
          data: {
            ACTIVE_YEAR: trunc(newName, 30),
            updatedAt: serverTimestamp(),
          },
          ...(snapshot.user.ROLE === 'ADMIN'
            ? {
                repairMeta: {
                  colName: 'app_config',
                  docId: 'settings',
                  fullData: fullSettings,
                  immutableKeys: ['createdAt'],
                },
              }
            : {}),
        });
      }
    }
    snapshot.CLASSES.forEach((c) => {
      if (c.ACADEMIC_YEAR === oldName) {
        c.ACADEMIC_YEAR = newName;
        ops.push(
          buildExistingWriteOp(
            'classes',
            c.CLASS_ID,
            doc(db, 'classes', c.CLASS_ID),
            sanitizeClassDoc(c),
            ['CLASS_ID', 'createdAt']
          )
        );
      }
    });
    snapshot.STUDENTS.forEach((s) => {
      if (s.ENTRY_YEAR === oldName) {
        s.ENTRY_YEAR = newName;
        ops.push(
          buildExistingWriteOp(
            'students',
            s.STUDENT_ID,
            doc(db, 'students', s.STUDENT_ID),
            sanitizeStudentDoc(s),
            ['STUDENT_ID', 'createdAt']
          )
        );
      }
    });
    snapshot.ENROLLMENTS.forEach((e) => {
      if (e.ACADEMIC_YEAR === oldName || e.NEXT_ACADEMIC_YEAR === oldName) {
        const oldId = makeEnrollmentId(e.STUDENT_ID, e.ACADEMIC_YEAR);
        if (e.ACADEMIC_YEAR === oldName) e.ACADEMIC_YEAR = newName;
        if (e.NEXT_ACADEMIC_YEAR === oldName) e.NEXT_ACADEMIC_YEAR = newName;
        const s = sanitizeEnrollmentDoc(e, serverTimestamp());
        if (oldId !== s.id) {
          ops.push({ type: 'delete', ref: doc(db, 'enrollments', oldId) });
          ops.push({ type: 'set', ref: doc(db, 'enrollments', s.id), data: s.data });
        } else {
          ops.push(
            buildExistingWriteOp(
              'enrollments',
              s.id,
              doc(db, 'enrollments', s.id),
              s.data,
              ['ENROLLMENT_ID', 'STUDENT_ID', 'createdAt']
            )
          );
        }
      }
    });
    snapshot.SCORES.forEach((sc) => {
      if (sc.ACADEMIC_YEAR === oldName) {
        sc.ACADEMIC_YEAR = newName;
        ops.push(
          buildExistingWriteOp(
            'scores',
            sc.SCORE_ID,
            doc(db, 'scores', sc.SCORE_ID),
            sanitizeScoreDoc(sc),
            ['SCORE_ID', 'STUDENT_ID', 'SUBJECT_ID', 'createdAt']
          )
        );
      }
    });
    snapshot.RECAP.forEach((r) => {
      if (r.ACADEMIC_YEAR === oldName) {
        r.ACADEMIC_YEAR = newName;
        ops.push(
          buildExistingWriteOp(
            'recaps',
            r.RECAP_ID,
            doc(db, 'recaps', r.RECAP_ID),
            sanitizeRecapDoc(r),
            ['RECAP_ID', 'STUDENT_ID']
          )
        );
      }
    });
    snapshot.EXTRACURRICULAR.forEach((ex) => {
      if (ex.ACADEMIC_YEAR === oldName) {
        ex.ACADEMIC_YEAR = newName;
        ops.push(
          buildExistingWriteOp(
            'extracurriculars',
            ex.EXTRA_ID,
            doc(db, 'extracurriculars', ex.EXTRA_ID),
            sanitizeExtraDoc(ex),
            ['EXTRA_ID', 'STUDENT_ID', 'createdAt']
          )
        );
      }
    });
    snapshot.TEACHER_NOTES.forEach((n) => {
      if (n.ACADEMIC_YEAR === oldName) {
        n.ACADEMIC_YEAR = newName;
        ops.push(
          buildExistingWriteOp(
            'teacher_notes',
            n.NOTE_ID,
            doc(db, 'teacher_notes', n.NOTE_ID),
            sanitizeTeacherNoteDoc(n),
            ['NOTE_ID', 'STUDENT_ID', 'createdAt']
          )
        );
      }
    });
    snapshot.REPORT_FILES.forEach((rf) => {
      if (rf.ACADEMIC_YEAR === oldName) {
        rf.ACADEMIC_YEAR = newName;
        ops.push(
          buildExistingWriteOp(
            'report_files',
            rf.REPORT_ID,
            doc(db, 'report_files', rf.REPORT_ID),
            sanitizeReportFileDoc(rf),
            ['REPORT_ID', 'STUDENT_ID']
          )
        );
      }
    });
  }

  const auditEntry = createAuditLogOp('UPDATE_YEAR', `Mengubah tahun ajaran ${oldName} menjadi ${newName}`);
  if (auditEntry) ops.push(auditEntry.op);
  if (updatedSettings) markLocalSettingsMutation();

  await commitBatchOps(ops, 'academic_years');
  snapshot.ACADEMIC_YEARS = sortAcademicYearsAsc(snapshot.ACADEMIC_YEARS);
  if (auditEntry) appendAuditLogToSnapshot(snapshot, auditEntry.log);
  commitMutationSnapshot(snapshot);
  void maybeAutoSyncToSheets(snapshot.SETTINGS);
  return {
    year: yr,
    SETTINGS: snapshot.SETTINGS,
    ACADEMIC_YEARS: snapshot.ACADEMIC_YEARS,
  };
}

export async function deleteAcademicYearDataInFirestore(body: {
  academicYear: string;
  deleteYearRecord?: boolean;
}): Promise<{
  ok: true;
  academicYear: string;
  deletedCounts: {
    classes: number;
    enrollments: number;
    students: number;
    scores: number;
    recaps: number;
    notes: number;
    extracurriculars: number;
    reports: number;
    academicYearRecord: boolean;
  };
}> {
  const snapshot = await getMutationSnapshot();
  if (snapshot.user.ROLE !== 'ADMIN') {
    throw new Error('Hanya Administrator yang dapat menghapus seluruh data per tahun ajaran.');
  }

  const targetYear = String(body.academicYear || '').trim();
  if (!targetYear) {
    throw new Error('Pilih tahun ajaran yang datanya akan dihapus.');
  }

  const yrRecord = snapshot.ACADEMIC_YEARS.find((y) => y.YEAR_NAME === targetYear);
  const classesToDelete = snapshot.CLASSES.filter((c) => c.ACADEMIC_YEAR === targetYear);
  const deletedClassIds = new Set(classesToDelete.map((c) => c.CLASS_ID));

  const enrollmentsToDelete = snapshot.ENROLLMENTS.filter((e) => e.ACADEMIC_YEAR === targetYear);
  const scoresToDelete = snapshot.SCORES.filter((s) => s.ACADEMIC_YEAR === targetYear);
  const recapsToDelete = snapshot.RECAP.filter((r) => r.ACADEMIC_YEAR === targetYear);
  const extrasToDelete = snapshot.EXTRACURRICULAR.filter((e) => e.ACADEMIC_YEAR === targetYear);
  const notesToDelete = snapshot.TEACHER_NOTES.filter((n) => n.ACADEMIC_YEAR === targetYear);
  const reportsToDelete = snapshot.REPORT_FILES.filter((r) => r.ACADEMIC_YEAR === targetYear);

  const anyEnrollmentStudentIds = new Set(snapshot.ENROLLMENTS.map((e) => e.STUDENT_ID));
  const otherYearStudentIds = new Set<string>();
  const latestOtherEnrollmentByStudent = new Map<string, Enrollment>();

  snapshot.ENROLLMENTS.forEach((e) => {
    if (e.ACADEMIC_YEAR !== targetYear) {
      otherYearStudentIds.add(e.STUDENT_ID);
      const prev = latestOtherEnrollmentByStudent.get(e.STUDENT_ID);
      if (!prev || compareAcademicYears(e.ACADEMIC_YEAR, prev.ACADEMIC_YEAR) > 0) {
        latestOtherEnrollmentByStudent.set(e.STUDENT_ID, e);
      }
    }
  });
  snapshot.SCORES.forEach((s) => {
    if (s.ACADEMIC_YEAR !== targetYear) otherYearStudentIds.add(s.STUDENT_ID);
  });
  snapshot.RECAP.forEach((r) => {
    if (r.ACADEMIC_YEAR !== targetYear) otherYearStudentIds.add(r.STUDENT_ID);
  });
  snapshot.EXTRACURRICULAR.forEach((e) => {
    if (e.ACADEMIC_YEAR !== targetYear) otherYearStudentIds.add(e.STUDENT_ID);
  });
  snapshot.TEACHER_NOTES.forEach((n) => {
    if (n.ACADEMIC_YEAR !== targetYear) otherYearStudentIds.add(n.STUDENT_ID);
  });
  snapshot.REPORT_FILES.forEach((r) => {
    if (r.ACADEMIC_YEAR !== targetYear) otherYearStudentIds.add(r.STUDENT_ID);
  });

  const targetYearStudentIds = new Set<string>();
  enrollmentsToDelete.forEach((e) => targetYearStudentIds.add(e.STUDENT_ID));
  scoresToDelete.forEach((s) => targetYearStudentIds.add(s.STUDENT_ID));
  recapsToDelete.forEach((r) => targetYearStudentIds.add(r.STUDENT_ID));
  extrasToDelete.forEach((e) => targetYearStudentIds.add(e.STUDENT_ID));
  notesToDelete.forEach((n) => targetYearStudentIds.add(n.STUDENT_ID));
  reportsToDelete.forEach((r) => targetYearStudentIds.add(r.STUDENT_ID));
  snapshot.STUDENTS.forEach((s) => {
    if (
      deletedClassIds.has(s.CLASS_ID) ||
      s.ENTRY_YEAR === targetYear ||
      (targetYear === snapshot.SETTINGS.ACTIVE_YEAR && !s.ENTRY_YEAR && !anyEnrollmentStudentIds.has(s.STUDENT_ID))
    ) {
      targetYearStudentIds.add(s.STUDENT_ID);
    }
  });

  const studentsToDelete = snapshot.STUDENTS.filter(
    (s) => targetYearStudentIds.has(s.STUDENT_ID) && !otherYearStudentIds.has(s.STUDENT_ID)
  );
  const deletedStudentIds = new Set(studentsToDelete.map((s) => s.STUDENT_ID));

  const ops: BatchOp[] = [];

  classesToDelete.forEach((c) => {
    ops.push({ type: 'delete', ref: doc(db, 'classes', c.CLASS_ID) });
  });
  enrollmentsToDelete.forEach((e) => {
    const docId =
      (e as Enrollment & { ENROLLMENT_ID?: string }).ENROLLMENT_ID ||
      makeEnrollmentId(e.STUDENT_ID, e.ACADEMIC_YEAR);
    ops.push({ type: 'delete', ref: doc(db, 'enrollments', docId) });
  });
  scoresToDelete.forEach((s) => {
    ops.push({ type: 'delete', ref: doc(db, 'scores', s.SCORE_ID) });
  });
  recapsToDelete.forEach((r) => {
    ops.push({ type: 'delete', ref: doc(db, 'recaps', r.RECAP_ID) });
  });
  extrasToDelete.forEach((e) => {
    ops.push({ type: 'delete', ref: doc(db, 'extracurriculars', e.EXTRA_ID) });
  });
  notesToDelete.forEach((n) => {
    ops.push({ type: 'delete', ref: doc(db, 'teacher_notes', n.NOTE_ID) });
  });
  reportsToDelete.forEach((r) => {
    ops.push({ type: 'delete', ref: doc(db, 'report_files', r.REPORT_ID) });
  });
  studentsToDelete.forEach((s) => {
    ops.push({ type: 'delete', ref: doc(db, 'students', s.STUDENT_ID) });
  });

  // Clean up CLASS_ID references on preserved multi-year students whose CLASS_ID belonged to targetYear
  snapshot.STUDENTS = snapshot.STUDENTS.filter((s) => !deletedStudentIds.has(s.STUDENT_ID));
  snapshot.STUDENTS.forEach((s) => {
    if (deletedClassIds.has(s.CLASS_ID)) {
      const fallbackEnr = latestOtherEnrollmentByStudent.get(s.STUDENT_ID);
      s.CLASS_ID = fallbackEnr?.CLASS_ID || '';
      ops.push(
        buildExistingWriteOp(
          'students',
          s.STUDENT_ID,
          doc(db, 'students', s.STUDENT_ID),
          sanitizeStudentDoc(s),
          ['STUDENT_ID', 'createdAt']
        )
      );
    }
  });

  // Clear NEXT_CLASS_ID / NEXT_ACADEMIC_YEAR links from other years that pointed into deleted targetYear
  snapshot.ENROLLMENTS = snapshot.ENROLLMENTS.filter((e) => e.ACADEMIC_YEAR !== targetYear);
  snapshot.ENROLLMENTS.forEach((e) => {
    if (e.NEXT_ACADEMIC_YEAR === targetYear || (e.NEXT_CLASS_ID && deletedClassIds.has(e.NEXT_CLASS_ID))) {
      e.NEXT_CLASS_ID = '';
      e.NEXT_ACADEMIC_YEAR = '';
      const san = sanitizeEnrollmentDoc(e);
      ops.push(
        buildExistingWriteOp(
          'enrollments',
          san.id,
          doc(db, 'enrollments', san.id),
          san.data,
          ['ENROLLMENT_ID', 'STUDENT_ID', 'createdAt']
        )
      );
    }
  });

  snapshot.CLASSES = snapshot.CLASSES.filter((c) => c.ACADEMIC_YEAR !== targetYear);
  snapshot.SCORES = snapshot.SCORES.filter((s) => s.ACADEMIC_YEAR !== targetYear);
  snapshot.RECAP = snapshot.RECAP.filter((r) => r.ACADEMIC_YEAR !== targetYear);
  snapshot.EXTRACURRICULAR = snapshot.EXTRACURRICULAR.filter((e) => e.ACADEMIC_YEAR !== targetYear);
  snapshot.TEACHER_NOTES = snapshot.TEACHER_NOTES.filter((n) => n.ACADEMIC_YEAR !== targetYear);
  snapshot.REPORT_FILES = snapshot.REPORT_FILES.filter((r) => r.ACADEMIC_YEAR !== targetYear);

  let deletedYearRecord = false;
  if (
    body.deleteYearRecord === true &&
    yrRecord &&
    targetYear !== snapshot.SETTINGS.ACTIVE_YEAR &&
    snapshot.ACADEMIC_YEARS.length > 1
  ) {
    ops.push({ type: 'delete', ref: doc(db, 'academic_years', yrRecord.YEAR_ID) });
    snapshot.ACADEMIC_YEARS = snapshot.ACADEMIC_YEARS.filter((y) => y.YEAR_ID !== yrRecord.YEAR_ID);
    deletedYearRecord = true;
  }

  if (ops.length === 0) {
    throw new Error(`Tidak ada data yang ditemukan untuk tahun ajaran ${targetYear}.`);
  }

  const auditEntry = createAuditLogOp(
    'DELETE_YEAR_DATA',
    `Menghapus seluruh data tahun ajaran ${targetYear} (Kelas: ${classesToDelete.length}, Enrollment: ${enrollmentsToDelete.length}, Siswa eksklusif: ${studentsToDelete.length}, Nilai: ${scoresToDelete.length}, Rekap: ${recapsToDelete.length}, Catatan: ${notesToDelete.length}, Ekstra: ${extrasToDelete.length}, Rapor: ${reportsToDelete.length}${deletedYearRecord ? ', Master Tahun Ajaran dihapus' : ''})`
  );
  if (auditEntry) ops.push(auditEntry.op);

  await commitBatchOps(ops, `academic_years/${targetYear}`);
  if (auditEntry) appendAuditLogToSnapshot(snapshot, auditEntry.log);
  commitMutationSnapshot(snapshot);
  void maybeAutoSyncToSheets(snapshot.SETTINGS);

  return {
    ok: true,
    academicYear: targetYear,
    deletedCounts: {
      classes: classesToDelete.length,
      enrollments: enrollmentsToDelete.length,
      students: studentsToDelete.length,
      scores: scoresToDelete.length,
      recaps: recapsToDelete.length,
      notes: notesToDelete.length,
      extracurriculars: extrasToDelete.length,
      reports: reportsToDelete.length,
      academicYearRecord: deletedYearRecord,
    },
  };
}

export async function activateAcademicYearInFirestore(body: { yearId: string; activeSemester?: 1 | 2 }) {
  const snapshot = await getMutationSnapshot();
  const yr = snapshot.ACADEMIC_YEARS.find((y) => y.YEAR_ID === body.yearId);
  if (!yr) throw new Error('Tahun ajaran tidak ditemukan.');

  const ops: BatchOp[] = [];
  for (const y of snapshot.ACADEMIC_YEARS) {
    const nextIsActive = y.YEAR_ID === body.yearId;
    const nextSem = nextIsActive && body.activeSemester ? body.activeSemester : y.ACTIVE_SEMESTER;
    if (y.IS_ACTIVE !== nextIsActive || y.ACTIVE_SEMESTER !== nextSem) {
      y.IS_ACTIVE = nextIsActive;
      y.ACTIVE_SEMESTER = nextSem;
      ops.push(
        buildExistingWriteOp(
          'academic_years',
          y.YEAR_ID,
          doc(db, 'academic_years', y.YEAR_ID),
          sanitizeAcademicYearDoc(y),
          ['YEAR_ID', 'createdAt']
        )
      );
    }
  }

  snapshot.SETTINGS.ACTIVE_YEAR = yr.YEAR_NAME;
  snapshot.SETTINGS.ACTIVE_SEMESTER = yr.ACTIVE_SEMESTER;
  const settingsInspection = docInspectionCache.get('app_config/settings');
  if (settingsInspection?.needsFullReplace && snapshot.user.ROLE === 'ADMIN') {
    ops.push(
      buildExistingWriteOp(
        'app_config',
        'settings',
        doc(db, 'app_config', 'settings'),
        sanitizeSettingsForAppConfig(snapshot.SETTINGS, true, serverTimestamp()),
        ['createdAt']
      )
    );
  } else {
    const fullSettings = sanitizeSettingsForAppConfig(snapshot.SETTINGS, true, serverTimestamp());
    ops.push({
      type: 'update',
      ref: doc(db, 'app_config', 'settings'),
      data: {
        ACTIVE_YEAR: trunc(yr.YEAR_NAME.trim() || '2026/2027', 30),
        ACTIVE_SEMESTER: yr.ACTIVE_SEMESTER === 2 ? 2 : 1,
        updatedAt: serverTimestamp(),
      },
      ...(snapshot.user.ROLE === 'ADMIN'
        ? {
            repairMeta: {
              colName: 'app_config',
              docId: 'settings',
              fullData: fullSettings,
              immutableKeys: ['createdAt'],
            },
          }
        : {}),
    });
  }

  const auditEntry = createAuditLogOp('ACTIVATE_YEAR', `Mengaktifkan ${yr.YEAR_NAME} Semester ${yr.ACTIVE_SEMESTER}`);
  if (auditEntry) ops.push(auditEntry.op);
  markLocalSettingsMutation();

  await commitBatchOps(ops, 'academic_years');
  if (auditEntry) appendAuditLogToSnapshot(snapshot, auditEntry.log);
  commitMutationSnapshot(snapshot);
  void maybeAutoSyncToSheets(snapshot.SETTINGS);
  return {
    SETTINGS: snapshot.SETTINGS,
    ACADEMIC_YEARS: sortAcademicYearsAsc(snapshot.ACADEMIC_YEARS),
  };
}

export interface PromotionUndoEntry {
  studentId: string;
  academicYear: string;
  sourceClassId: string;
  prevStudent: {
    CLASS_ID: string;
    STATUS: StudentStatus;
    STATUS_DATE: string;
  } | null;
  hadSourceEnr: boolean;
  prevSourceEnr: Enrollment | null;
  nextAcademicYear: string;
  hadNextEnr: boolean;
  prevNextEnr: Enrollment | null;
  createdNextEnr: boolean;
  deletedNextEnrSnapshots: Enrollment[];
}

function isClassEligibleForLulus(cls: SchoolClass | undefined): boolean {
  if (!cls) return false;
  const g = (cls.GRADE || '').trim().toUpperCase();
  if (cls.LEVEL === 'WUSTHA') return g === '3' || g === 'III';
  if (cls.LEVEL === 'ULYA') return g === '6' || g === 'VI';
  return false;
}

function hasStudentYearActivity(
  snapshot: Omit<ERaporDatabase, 'initialized'>,
  studentId: string,
  academicYear: string
): boolean {
  return (
    snapshot.SCORES.some((sc) => sc.STUDENT_ID === studentId && sc.ACADEMIC_YEAR === academicYear) ||
    snapshot.TEACHER_NOTES.some((n) => n.STUDENT_ID === studentId && n.ACADEMIC_YEAR === academicYear) ||
    snapshot.EXTRACURRICULAR.some((ex) => ex.STUDENT_ID === studentId && ex.ACADEMIC_YEAR === academicYear)
  );
}

export async function processPromotionsInFirestore(body: {
  academicYear: string;
  items: Array<{
    studentId: string;
    sourceClassId: string;
    result: PromotionResult;
    graduationPath?: GraduationPath;
    nextClassId: string;
    nextAcademicYear: string;
    statusDate?: string;
    diplomaNumber?: string;
  }>;
}): Promise<{ processed: number; undoItems: PromotionUndoEntry[] }> {
  const snapshot = await getMutationSnapshot();
  const { academicYear, items } = body;
  assertActiveYearMutation(snapshot, academicYear, 'Proses kenaikan/kelulusan');
  const activeSemester: 1 | 2 = snapshot.SETTINGS.ACTIVE_SEMESTER === 1 ? 1 : 2;
  const classById = new Map(snapshot.CLASSES.map((c) => [c.CLASS_ID, c]));

  for (const item of items || []) {
    assertStudentYearForwardOnly(snapshot, item.studentId, academicYear, 'Proses kenaikan/kelulusan');
    const stu = snapshot.STUDENTS.find((s) => s.STUDENT_ID === item.studentId);
    const srcCls = classById.get(item.sourceClassId);

    if (item.result === 'NAIK' || item.result === 'TINGGAL') {
      if (!item.nextAcademicYear || compareAcademicYears(item.nextAcademicYear, academicYear) <= 0) {
        throw new Error(
          `Tahun ajaran tujuan (${item.nextAcademicYear || '-'}) harus lebih tinggi dari tahun ajaran asal (${academicYear}).`
        );
      }
    }

    if (item.result === 'LULUS') {
      if (!isClassEligibleForLulus(srcCls)) {
        throw new Error(
          `Pilihan LULUS hanya untuk 3 WUSTHA dan 6 ULYA (siswa ${stu?.NAME || item.studentId}).`
        );
      }
      if (srcCls?.LEVEL === 'WUSTHA') {
        if (item.graduationPath !== 'KE_ULYA' && item.graduationPath !== 'PINDAH') {
          throw new Error(
            `Pilih kelulusan Wustha (Ke Jenjang Ulya atau Pindah Sekolah) untuk siswa ${stu?.NAME || item.studentId}.`
          );
        }
      } else if (srcCls?.LEVEL === 'ULYA') {
        if (item.graduationPath !== 'KHIDMAH' && item.graduationPath !== 'PINDAH') {
          throw new Error(
            `Pilih kelulusan Ulya (Khidmah atau Pindah) untuk siswa ${stu?.NAME || item.studentId}.`
          );
        }
      }
      if (item.graduationPath === 'KE_ULYA' && item.nextClassId) {
        if (!item.nextAcademicYear || compareAcademicYears(item.nextAcademicYear, academicYear) <= 0) {
          throw new Error(
            `Tahun ajaran tujuan (${item.nextAcademicYear || '-'}) harus lebih tinggi dari tahun ajaran asal (${academicYear}).`
          );
        }
      }
    }

    if (item.result === 'LULUS' || item.result === 'PINDAH') {
      const parsedDate = normalizeDateToISO(item.statusDate);
      if (!parsedDate) {
        throw new Error(
          `Tanggal ${item.result === 'LULUS' ? 'kelulusan' : 'pindah'} wajib diisi untuk siswa ${stu?.NAME || item.studentId}.`
        );
      }
    }
  }

  const existingRecapById = new Map(snapshot.RECAP.map((r) => [r.RECAP_ID, r]));
  const existingRecapIds = new Set(existingRecapById.keys());
  const ops: BatchOp[] = [];
  const touchedClasses = new Set<string>();
  const undoItems: PromotionUndoEntry[] = [];
  let processed = 0;

  for (const item of items || []) {
    const gradPath: GraduationPath =
      item.result === 'LULUS' &&
      item.graduationPath &&
      ['KE_ULYA', 'KHIDMAH', 'PINDAH'].includes(item.graduationPath)
        ? item.graduationPath
        : '';
    const isPindahInactive =
      item.result === 'PINDAH' || (item.result === 'LULUS' && gradPath === 'PINDAH');
    const movesToNextClass =
      (item.result === 'NAIK' ||
        item.result === 'TINGGAL' ||
        (item.result === 'LULUS' && gradPath === 'KE_ULYA')) &&
      Boolean(item.nextClassId) &&
      Boolean(item.nextAcademicYear);
    const hasStatusDate = item.result === 'LULUS' || item.result === 'PINDAH';
    const parsedStatusDate = hasStatusDate
      ? normalizeDateToISO(item.statusDate) || new Date().toISOString().slice(0, 10)
      : '';

    const stu = snapshot.STUDENTS.find((s) => s.STUDENT_ID === item.studentId);
    const prevStudentSnapshot = stu
      ? {
          CLASS_ID: stu.CLASS_ID,
          STATUS: stu.STATUS,
          STATUS_DATE: stu.STATUS_DATE,
        }
      : null;

    let enr = snapshot.ENROLLMENTS.find(
      (e) =>
        e.STUDENT_ID === item.studentId &&
        e.CLASS_ID === item.sourceClassId &&
        e.ACADEMIC_YEAR === academicYear
    );
    if (!enr) {
      enr = snapshot.ENROLLMENTS.find(
        (e) => e.STUDENT_ID === item.studentId && e.ACADEMIC_YEAR === academicYear
      );
    }
    const hadSourceEnr = Boolean(enr);
    const prevSourceEnrSnapshot: Enrollment | null = enr ? { ...enr } : null;

    const targetNextYear = movesToNextClass ? item.nextAcademicYear : '';
    const existingNextEnr = targetNextYear
      ? snapshot.ENROLLMENTS.find(
          (e) => e.STUDENT_ID === item.studentId && e.ACADEMIC_YEAR === targetNextYear
        )
      : undefined;
    const prevNextEnrSnapshot: Enrollment | null = existingNextEnr ? { ...existingNextEnr } : null;
    const deletedNextEnrSnapshots: Enrollment[] = [];

    const effectiveNonInactiveStatus: StudentStatus =
      item.result === 'BELUM' && stu?.STATUS === 'NONAKTIF' ? 'NONAKTIF' : 'AKTIF';

    const resolvedDiploma =
      item.result === 'LULUS'
        ? trunc(
            String(item.diplomaNumber !== undefined ? item.diplomaNumber : enr?.DIPLOMA_NUMBER || '').trim(),
            80
          )
        : '';

    const prevNextAcademicYear = enr?.NEXT_ACADEMIC_YEAR || '';

    const statusSemester: 0 | 1 | 2 = isPindahInactive
      ? item.result === 'LULUS'
        ? 2
        : activeSemester
      : 0;
    const enrStatusDate = isPindahInactive || item.result === 'LULUS' ? parsedStatusDate : '';

    if (enr) {
      enr.CLASS_ID = item.sourceClassId;
      enr.PROMOTION_RESULT = item.result;
      enr.GRADUATION_PATH = gradPath;
      enr.NEXT_CLASS_ID = movesToNextClass ? sanitizeFirestoreId(item.nextClassId) : '';
      enr.NEXT_ACADEMIC_YEAR = movesToNextClass ? item.nextAcademicYear : '';
      enr.STATUS = isPindahInactive ? 'NONAKTIF' : effectiveNonInactiveStatus;
      enr.STATUS_SEMESTER = statusSemester;
      enr.STATUS_DATE = enrStatusDate;
      enr.DIPLOMA_NUMBER = resolvedDiploma;
    } else {
      enr = {
        STUDENT_ID: item.studentId,
        CLASS_ID: item.sourceClassId,
        ACADEMIC_YEAR: academicYear,
        STATUS: isPindahInactive ? 'NONAKTIF' : effectiveNonInactiveStatus,
        STATUS_SEMESTER: statusSemester,
        STATUS_DATE: enrStatusDate,
        PROMOTION_RESULT: item.result,
        GRADUATION_PATH: gradPath,
        NEXT_CLASS_ID: movesToNextClass ? sanitizeFirestoreId(item.nextClassId) : '',
        NEXT_ACADEMIC_YEAR: movesToNextClass ? item.nextAcademicYear : '',
        DIPLOMA_NUMBER: resolvedDiploma,
      };
      snapshot.ENROLLMENTS.push(enr);
    }
    const sanEnr = sanitizeEnrollmentDoc(enr, serverTimestamp());
    const enrRef = doc(db, 'enrollments', sanEnr.id);
    ops.push(
      hadSourceEnr
        ? buildExistingWriteOp('enrollments', sanEnr.id, enrRef, sanEnr.data, ['ENROLLMENT_ID', 'STUDENT_ID', 'createdAt'])
        : { type: 'set', ref: enrRef, data: sanEnr.data }
    );

    let createdNextEnr = false;

    if (stu) {
      if (isPindahInactive) {
        stu.STATUS = 'NONAKTIF';
        stu.STATUS_DATE = parsedStatusDate;
        ops.push(
          buildExistingWriteOp(
            'students',
            stu.STUDENT_ID,
            doc(db, 'students', stu.STUDENT_ID),
            sanitizeStudentDoc(stu),
            ['STUDENT_ID', 'createdAt']
          )
        );

        snapshot.ENROLLMENTS = snapshot.ENROLLMENTS.filter((e) => {
          if (e.STUDENT_ID !== item.studentId) return true;
          if (e.ACADEMIC_YEAR === academicYear) {
            e.STATUS = 'NONAKTIF';
            return true;
          }
          if (
            compareAcademicYears(e.ACADEMIC_YEAR, academicYear) > 0 &&
            e.PROMOTION_RESULT === 'BELUM' &&
            !hasStudentYearActivity(snapshot, e.STUDENT_ID, e.ACADEMIC_YEAR)
          ) {
            deletedNextEnrSnapshots.push({ ...e });
            ops.push({
              type: 'delete',
              ref: doc(db, 'enrollments', makeEnrollmentId(e.STUDENT_ID, e.ACADEMIC_YEAR)),
            });
            return false;
          }
          if (compareAcademicYears(e.ACADEMIC_YEAR, academicYear) > 0) {
            e.STATUS = 'NONAKTIF';
            const s2 = sanitizeEnrollmentDoc(e);
            ops.push(
              buildExistingWriteOp(
                'enrollments',
                s2.id,
                doc(db, 'enrollments', s2.id),
                s2.data,
                ['ENROLLMENT_ID', 'STUDENT_ID', 'createdAt']
              )
            );
          }
          return true;
        });
      } else if (movesToNextClass) {
        stu.CLASS_ID = sanitizeFirestoreId(item.nextClassId);
        stu.STATUS = 'AKTIF';
        if (item.result === 'LULUS' && parsedStatusDate) {
          stu.STATUS_DATE = parsedStatusDate;
        }
        ops.push(
          buildExistingWriteOp(
            'students',
            stu.STUDENT_ID,
            doc(db, 'students', stu.STUDENT_ID),
            sanitizeStudentDoc(stu),
            ['STUDENT_ID', 'createdAt']
          )
        );

        let nextEnr = snapshot.ENROLLMENTS.find(
          (e) => e.STUDENT_ID === item.studentId && e.ACADEMIC_YEAR === item.nextAcademicYear
        );
        const hadNextEnr = Boolean(nextEnr);
        if (nextEnr) {
          nextEnr.CLASS_ID = stu.CLASS_ID;
          nextEnr.STATUS = 'AKTIF';
        } else {
          createdNextEnr = true;
          nextEnr = {
            STUDENT_ID: item.studentId,
            CLASS_ID: stu.CLASS_ID,
            ACADEMIC_YEAR: item.nextAcademicYear,
            STATUS: 'AKTIF',
            PROMOTION_RESULT: 'BELUM',
            GRADUATION_PATH: '',
            NEXT_CLASS_ID: '',
            NEXT_ACADEMIC_YEAR: '',
          };
          snapshot.ENROLLMENTS.push(nextEnr);
        }
        const sanNext = sanitizeEnrollmentDoc(nextEnr, serverTimestamp());
        const nextEnrRef = doc(db, 'enrollments', sanNext.id);
        ops.push(
          hadNextEnr
            ? buildExistingWriteOp('enrollments', sanNext.id, nextEnrRef, sanNext.data, ['ENROLLMENT_ID', 'STUDENT_ID', 'createdAt'])
            : { type: 'set', ref: nextEnrRef, data: sanNext.data }
        );
      } else if (item.result === 'LULUS') {
        // LULUS dengan KHIDMAH atau KE_ULYA tanpa kelas tujuan eksplisit -> siswa tetap AKTIF
        stu.STATUS = 'AKTIF';
        if (parsedStatusDate) {
          stu.STATUS_DATE = parsedStatusDate;
        }
        ops.push(
          buildExistingWriteOp(
            'students',
            stu.STUDENT_ID,
            doc(db, 'students', stu.STUDENT_ID),
            sanitizeStudentDoc(stu),
            ['STUDENT_ID', 'createdAt']
          )
        );
        if (
          prevNextAcademicYear &&
          compareAcademicYears(prevNextAcademicYear, academicYear) > 0
        ) {
          snapshot.ENROLLMENTS = snapshot.ENROLLMENTS.filter((e) => {
            if (
              e.STUDENT_ID === item.studentId &&
              e.ACADEMIC_YEAR === prevNextAcademicYear &&
              e.PROMOTION_RESULT === 'BELUM' &&
              !hasStudentYearActivity(snapshot, e.STUDENT_ID, e.ACADEMIC_YEAR)
            ) {
              deletedNextEnrSnapshots.push({ ...e });
              ops.push({
                type: 'delete',
                ref: doc(db, 'enrollments', makeEnrollmentId(e.STUDENT_ID, e.ACADEMIC_YEAR)),
              });
              return false;
            }
            return true;
          });
        }
      }
    }

    undoItems.push({
      studentId: item.studentId,
      academicYear,
      sourceClassId: item.sourceClassId,
      prevStudent: prevStudentSnapshot,
      hadSourceEnr,
      prevSourceEnr: prevSourceEnrSnapshot,
      nextAcademicYear: targetNextYear,
      hadNextEnr: Boolean(existingNextEnr),
      prevNextEnr: prevNextEnrSnapshot,
      createdNextEnr,
      deletedNextEnrSnapshots,
    });

    touchedClasses.add(item.sourceClassId);
    processed++;
  }

  touchedClasses.forEach((cid) => {
    const res = computeRecapsForClassInMemory(snapshot, cid, 2, academicYear);
    res.upserts.forEach((r) => {
      const op = upsertRecapOp(r, existingRecapIds, existingRecapById);
      if (op) ops.push(op);
    });
    res.deleteIds.forEach((id) => ops.push({ type: 'delete', ref: doc(db, 'recaps', id) }));
    applyRecapResultToSnapshot(snapshot, res);
  });

  const auditEntry = createAuditLogOp(
    'PROCESS_PROMOTION',
    `Memproses kenaikan/kelulusan ${processed} siswa (${academicYear})`
  );
  if (auditEntry) ops.push(auditEntry.op);

  await commitBatchOps(ops, 'promotions');
  if (auditEntry) appendAuditLogToSnapshot(snapshot, auditEntry.log);
  commitMutationSnapshot(snapshot);
  void maybeAutoSyncToSheets(snapshot.SETTINGS);
  return { processed, undoItems };
}

export async function undoPromotionsInFirestore(body: {
  academicYear: string;
  studentIds?: string[];
  sourceClassIds?: string[];
  undoItems?: PromotionUndoEntry[];
}): Promise<{ reverted: number }> {
  const snapshot = await getMutationSnapshot();
  const { academicYear, studentIds, sourceClassIds, undoItems } = body;
  assertActiveYearMutation(snapshot, academicYear, 'Pembatalan kenaikan/kelulusan');
  const existingRecapById = new Map(snapshot.RECAP.map((r) => [r.RECAP_ID, r]));
  const existingRecapIds = new Set(existingRecapById.keys());
  const ops: BatchOp[] = [];
  const touchedClasses = new Set<string>();
  let reverted = 0;

  if (Array.isArray(undoItems) && undoItems.length > 0) {
    for (const entry of undoItems) {
      const stu = snapshot.STUDENTS.find((s) => s.STUDENT_ID === entry.studentId);
      if (stu && entry.prevStudent) {
        stu.CLASS_ID = entry.prevStudent.CLASS_ID;
        stu.STATUS = entry.prevStudent.STATUS;
        stu.STATUS_DATE = entry.prevStudent.STATUS_DATE;
        ops.push(
          buildExistingWriteOp(
            'students',
            stu.STUDENT_ID,
            doc(db, 'students', stu.STUDENT_ID),
            sanitizeStudentDoc(stu),
            ['STUDENT_ID', 'createdAt']
          )
        );
      }

      const sourceEnrId = makeEnrollmentId(entry.studentId, entry.academicYear || academicYear);
      const currentSourceEnr = snapshot.ENROLLMENTS.find(
        (e) => e.STUDENT_ID === entry.studentId && e.ACADEMIC_YEAR === (entry.academicYear || academicYear)
      );

      if (entry.hadSourceEnr && entry.prevSourceEnr) {
        const restored = { ...entry.prevSourceEnr };
        if (currentSourceEnr) {
          Object.assign(currentSourceEnr, restored);
        } else {
          snapshot.ENROLLMENTS.push(restored);
        }
        const san = sanitizeEnrollmentDoc(restored, serverTimestamp());
        ops.push(
          currentSourceEnr
            ? buildExistingWriteOp('enrollments', san.id, doc(db, 'enrollments', san.id), san.data, ['ENROLLMENT_ID', 'STUDENT_ID', 'createdAt'])
            : { type: 'set', ref: doc(db, 'enrollments', san.id), data: san.data }
        );
      } else if (!entry.hadSourceEnr && currentSourceEnr) {
        snapshot.ENROLLMENTS = snapshot.ENROLLMENTS.filter(
          (e) => !(e.STUDENT_ID === entry.studentId && e.ACADEMIC_YEAR === (entry.academicYear || academicYear))
        );
        ops.push({ type: 'delete', ref: doc(db, 'enrollments', sourceEnrId) });
      }

      if (entry.nextAcademicYear) {
        const nextEnrId = makeEnrollmentId(entry.studentId, entry.nextAcademicYear);
        const currentNextEnr = snapshot.ENROLLMENTS.find(
          (e) => e.STUDENT_ID === entry.studentId && e.ACADEMIC_YEAR === entry.nextAcademicYear
        );
        if (entry.createdNextEnr) {
          if (
            currentNextEnr &&
            !hasStudentYearActivity(snapshot, entry.studentId, entry.nextAcademicYear)
          ) {
            snapshot.ENROLLMENTS = snapshot.ENROLLMENTS.filter(
              (e) => !(e.STUDENT_ID === entry.studentId && e.ACADEMIC_YEAR === entry.nextAcademicYear)
            );
            ops.push({ type: 'delete', ref: doc(db, 'enrollments', nextEnrId) });
          }
        } else if (entry.hadNextEnr && entry.prevNextEnr) {
          const restoredNext = { ...entry.prevNextEnr };
          if (currentNextEnr) {
            Object.assign(currentNextEnr, restoredNext);
          } else {
            snapshot.ENROLLMENTS.push(restoredNext);
          }
          const sanNext = sanitizeEnrollmentDoc(restoredNext, serverTimestamp());
          ops.push(
            currentNextEnr
              ? buildExistingWriteOp('enrollments', sanNext.id, doc(db, 'enrollments', sanNext.id), sanNext.data, ['ENROLLMENT_ID', 'STUDENT_ID', 'createdAt'])
              : { type: 'set', ref: doc(db, 'enrollments', sanNext.id), data: sanNext.data }
          );
        }
      }

      for (const deletedEnr of entry.deletedNextEnrSnapshots || []) {
        const existsNow = snapshot.ENROLLMENTS.some(
          (e) => e.STUDENT_ID === deletedEnr.STUDENT_ID && e.ACADEMIC_YEAR === deletedEnr.ACADEMIC_YEAR
        );
        if (!existsNow) {
          const restoredDeleted = { ...deletedEnr };
          snapshot.ENROLLMENTS.push(restoredDeleted);
          const sanDel = sanitizeEnrollmentDoc(restoredDeleted, serverTimestamp());
          ops.push({ type: 'set', ref: doc(db, 'enrollments', sanDel.id), data: sanDel.data });
        }
      }

      if (entry.sourceClassId) touchedClasses.add(entry.sourceClassId);
      reverted++;
    }
  } else {
    const stuIdSet = studentIds && studentIds.length > 0 ? new Set(studentIds) : null;
    const classIdSet = sourceClassIds && sourceClassIds.length > 0 ? new Set(sourceClassIds) : null;

    const targetEnrollments = snapshot.ENROLLMENTS.filter(
      (e) =>
        e.ACADEMIC_YEAR === academicYear &&
        e.PROMOTION_RESULT !== 'BELUM' &&
        (!stuIdSet || stuIdSet.has(e.STUDENT_ID)) &&
        (!classIdSet || classIdSet.has(e.CLASS_ID))
    );

    for (const enr of targetEnrollments) {
      const prevNextYear = enr.NEXT_ACADEMIC_YEAR;
      enr.PROMOTION_RESULT = 'BELUM';
      enr.GRADUATION_PATH = '';
      enr.NEXT_CLASS_ID = '';
      enr.NEXT_ACADEMIC_YEAR = '';
      enr.DIPLOMA_NUMBER = '';
      enr.STATUS = 'AKTIF';
      enr.STATUS_SEMESTER = 0;
      enr.STATUS_DATE = '';

      const san = sanitizeEnrollmentDoc(enr, serverTimestamp());
      ops.push(
        buildExistingWriteOp(
          'enrollments',
          san.id,
          doc(db, 'enrollments', san.id),
          san.data,
          ['ENROLLMENT_ID', 'STUDENT_ID', 'createdAt']
        )
      );

      const stu = snapshot.STUDENTS.find((s) => s.STUDENT_ID === enr.STUDENT_ID);
      if (stu) {
        if (enr.CLASS_ID) {
          stu.CLASS_ID = enr.CLASS_ID;
        }
        stu.STATUS = 'AKTIF';
        ops.push(
          buildExistingWriteOp(
            'students',
            stu.STUDENT_ID,
            doc(db, 'students', stu.STUDENT_ID),
            sanitizeStudentDoc(stu),
            ['STUDENT_ID', 'createdAt']
          )
        );
      }

      if (prevNextYear && compareAcademicYears(prevNextYear, academicYear) > 0) {
        snapshot.ENROLLMENTS = snapshot.ENROLLMENTS.filter((futureEnr) => {
          if (
            futureEnr.STUDENT_ID === enr.STUDENT_ID &&
            futureEnr.ACADEMIC_YEAR === prevNextYear &&
            futureEnr.PROMOTION_RESULT === 'BELUM' &&
            !hasStudentYearActivity(snapshot, enr.STUDENT_ID, prevNextYear)
          ) {
            ops.push({
              type: 'delete',
              ref: doc(db, 'enrollments', makeEnrollmentId(enr.STUDENT_ID, prevNextYear)),
            });
            return false;
          }
          return true;
        });
      }

      if (enr.CLASS_ID) touchedClasses.add(enr.CLASS_ID);
      reverted++;
    }
  }

  touchedClasses.forEach((cid) => {
    const res = computeRecapsForClassInMemory(snapshot, cid, 2, academicYear);
    res.upserts.forEach((r) => {
      const op = upsertRecapOp(r, existingRecapIds, existingRecapById);
      if (op) ops.push(op);
    });
    res.deleteIds.forEach((id) => ops.push({ type: 'delete', ref: doc(db, 'recaps', id) }));
    applyRecapResultToSnapshot(snapshot, res);
  });

  if (ops.length > 0) {
    const auditEntry = createAuditLogOp(
      'UNDO_PROMOTION',
      `Membatalkan proses kenaikan/kelulusan ${reverted} siswa (${academicYear})`
    );
    if (auditEntry) ops.push(auditEntry.op);
    await commitBatchOps(ops, 'promotions_undo');
    if (auditEntry) appendAuditLogToSnapshot(snapshot, auditEntry.log);
    commitMutationSnapshot(snapshot);
    void maybeAutoSyncToSheets(snapshot.SETTINGS);
  }
  return { reverted };
}

export async function saveDiplomasInFirestore(body: {
  academicYear: string;
  items: Array<{
    studentId: string;
    classId: string;
    diplomaNumber: string;
    lulusDate?: string;
  }>;
}): Promise<{ updated: number }> {
  const snapshot = await getMutationSnapshot();
  const { academicYear, items } = body;
  assertActiveYearMutation(snapshot, academicYear, 'Penyimpanan nomor ijazah');
  const ops: BatchOp[] = [];
  let updated = 0;

  for (const item of items || []) {
    assertStudentYearForwardOnly(snapshot, item.studentId, academicYear, 'Penyimpanan nomor ijazah');
    const diplomaNumber = trunc(String(item.diplomaNumber || '').trim(), 80);
    const existingEnr = snapshot.ENROLLMENTS.find(
      (e) => e.STUDENT_ID === item.studentId && e.ACADEMIC_YEAR === academicYear
    );
    if (existingEnr) {
      if ((existingEnr.DIPLOMA_NUMBER || '') !== diplomaNumber) {
        existingEnr.DIPLOMA_NUMBER = diplomaNumber;
        const sanEnr = sanitizeEnrollmentDoc(existingEnr, serverTimestamp());
        const enrRef = doc(db, 'enrollments', sanEnr.id);
        ops.push(
          buildExistingWriteOp('enrollments', sanEnr.id, enrRef, sanEnr.data, ['ENROLLMENT_ID', 'STUDENT_ID', 'createdAt'])
        );
      }
    } else {
      const enrObj: Enrollment = {
        STUDENT_ID: item.studentId,
        CLASS_ID: item.classId || '',
        ACADEMIC_YEAR: academicYear,
        STATUS: 'AKTIF',
        PROMOTION_RESULT: 'LULUS',
        GRADUATION_PATH: '',
        NEXT_CLASS_ID: '',
        NEXT_ACADEMIC_YEAR: '',
        DIPLOMA_NUMBER: diplomaNumber,
      };
      snapshot.ENROLLMENTS.push(enrObj);
      const sanEnr = sanitizeEnrollmentDoc(enrObj, serverTimestamp());
      ops.push({ type: 'set', ref: doc(db, 'enrollments', sanEnr.id), data: sanEnr.data });
    }

    if (item.lulusDate) {
      const parsedDate = normalizeDateToISO(item.lulusDate);
      const stu = snapshot.STUDENTS.find((s) => s.STUDENT_ID === item.studentId);
      if (parsedDate && stu && stu.STATUS_DATE !== parsedDate) {
        stu.STATUS_DATE = parsedDate;
        ops.push(
          buildExistingWriteOp(
            'students',
            stu.STUDENT_ID,
            doc(db, 'students', stu.STUDENT_ID),
            sanitizeStudentDoc(stu),
            ['STUDENT_ID', 'createdAt']
          )
        );
      }
    }
    updated++;
  }

  if (ops.length > 0) {
    const auditEntry = createAuditLogOp('SAVE_DIPLOMAS', `Menyimpan nomor ijazah ${updated} siswa (${academicYear})`);
    if (auditEntry) ops.push(auditEntry.op);
    await commitBatchOps(ops, 'diplomas');
    if (auditEntry) appendAuditLogToSnapshot(snapshot, auditEntry.log);
    commitMutationSnapshot(snapshot);
    void maybeAutoSyncToSheets(snapshot.SETTINGS);
  }
  return { updated };
}

// ---------- Grading, Notes, Extracurricular ----------

export async function saveScoresBatchInFirestore(body: {
  classId: string;
  subjectId: string;
  semester: 1 | 2;
  academicYear: string;
  entries: Array<{
    studentId: string;
    pts?: number | null;
    pas?: number | null;
    components?: Record<string, number | null>;
  }>;
}): Promise<{ ok: true }> {
  const snapshot = await getMutationSnapshot();
  const { classId, subjectId, semester, academicYear, entries } = body;
  assertActiveYearMutation(snapshot, academicYear, 'Penyimpanan nilai');
  const categories = normalizeAssessmentCategories(snapshot.SETTINGS);
  const roundingMode = snapshot.SETTINGS.SCORE_ROUNDING;
  const scoreScale = snapshot.SETTINGS.SCORE_SCALE || 'PULUHAN';

  const scoreByStudent = new Map<string, Score>();
  for (const s of snapshot.SCORES) {
    if (s.SUBJECT_ID === subjectId && s.SEMESTER === semester && s.ACADEMIC_YEAR === academicYear) {
      scoreByStudent.set(s.STUDENT_ID, s);
    }
  }
  const existingRecapById = new Map(snapshot.RECAP.map((r) => [r.RECAP_ID, r]));
  const existingRecapIds = new Set(existingRecapById.keys());
  const ops: BatchOp[] = [];

  for (const ent of entries || []) {
    assertStudentYearForwardOnly(snapshot, ent.studentId, academicYear, 'Penyimpanan nilai');
    const existing = scoreByStudent.get(ent.studentId);

    const nextComponents: Record<string, number | null> = {
      ...(existing?.COMPONENT_SCORES || {}),
    };
    if (existing?.PTS !== undefined && !Object.prototype.hasOwnProperty.call(nextComponents, 'PTS')) {
      nextComponents.PTS = existing.PTS;
    }
    if (existing?.PAS !== undefined && !Object.prototype.hasOwnProperty.call(nextComponents, 'PAS')) {
      nextComponents.PAS = existing.PAS;
    }

    if (ent.components && typeof ent.components === 'object') {
      for (const [rawKey, rawVal] of Object.entries(ent.components)) {
        const cleanKey = sanitizeFirestoreId(rawKey).slice(0, 32);
        if (cleanKey) {
          nextComponents[cleanKey] = clampScoreByScale(rawVal, scoreScale);
        }
      }
    }
    if (ent.pts !== undefined) {
      nextComponents.PTS = clampScoreByScale(ent.pts, scoreScale);
    }
    if (ent.pas !== undefined) {
      nextComponents.PAS = clampScoreByScale(ent.pas, scoreScale);
    }

    const activeValues: Record<string, number | null> = {};
    let hasAnyActiveValue = false;
    for (const cat of categories) {
      const val = Object.prototype.hasOwnProperty.call(nextComponents, cat.id)
        ? nextComponents[cat.id]
        : getCategoryScore(existing, cat.id);
      activeValues[cat.id] = val ?? null;
      if (val !== null && val !== undefined) hasAnyActiveValue = true;
    }

    const fin = calculateFinalScoreFromCategories(activeValues, categories, roundingMode);
    const finArab = fin !== null ? numberToArabicWords(fin) : '';
    const pts = Object.prototype.hasOwnProperty.call(nextComponents, 'PTS')
      ? nextComponents.PTS
      : existing?.PTS ?? null;
    const pas = Object.prototype.hasOwnProperty.call(nextComponents, 'PAS')
      ? nextComponents.PAS
      : existing?.PAS ?? null;

    if (existing) {
      const prevCompMap = existing.COMPONENT_SCORES || {};
      const allCompKeys = new Set([...Object.keys(prevCompMap), ...Object.keys(nextComponents)]);
      let compsUnchanged = true;
      for (const k of allCompKeys) {
        const prevV = Object.prototype.hasOwnProperty.call(prevCompMap, k)
          ? prevCompMap[k] ?? null
          : getCategoryScore(existing, k) ?? null;
        const nextV = Object.prototype.hasOwnProperty.call(nextComponents, k)
          ? nextComponents[k] ?? null
          : null;
        if (prevV !== nextV) {
          compsUnchanged = false;
          break;
        }
      }
      const isUnchanged =
        existing.CLASS_ID === classId &&
        (existing.PTS ?? null) === (pts ?? null) &&
        (existing.PAS ?? null) === (pas ?? null) &&
        (existing.FINAL_SCORE ?? null) === (fin ?? null) &&
        (existing.FINAL_SCORE_ARAB || '') === finArab &&
        compsUnchanged;

      if (isUnchanged) continue;

      existing.CLASS_ID = classId;
      existing.PTS = pts;
      existing.PAS = pas;
      existing.COMPONENT_SCORES = nextComponents;
      existing.FINAL_SCORE = fin;
      existing.FINAL_SCORE_ARAB = finArab;
      ops.push(
        buildExistingWriteOp(
          'scores',
          existing.SCORE_ID,
          doc(db, 'scores', existing.SCORE_ID),
          sanitizeScoreDoc(existing),
          ['SCORE_ID', 'STUDENT_ID', 'SUBJECT_ID', 'createdAt']
        )
      );
    } else if (hasAnyActiveValue || pts !== null || pas !== null) {
      const scoreId = makeScoreId(ent.studentId, subjectId, academicYear, semester);
      const nextScore: Score = {
        SCORE_ID: scoreId,
        STUDENT_ID: ent.studentId,
        SUBJECT_ID: subjectId,
        CLASS_ID: classId,
        SEMESTER: semester,
        ACADEMIC_YEAR: academicYear,
        PTS: pts,
        PAS: pas,
        COMPONENT_SCORES: nextComponents,
        FINAL_SCORE: fin,
        FINAL_SCORE_ARAB: finArab,
      };
      snapshot.SCORES.push(nextScore);
      scoreByStudent.set(ent.studentId, nextScore);
      ops.push({ type: 'set', ref: doc(db, 'scores', scoreId), data: sanitizeScoreDoc(nextScore, serverTimestamp()) });
    }
  }

  const recapRes = computeRecapsForClassInMemory(snapshot, classId, semester, academicYear);
  recapRes.upserts.forEach((r) => {
    const op = upsertRecapOp(r, existingRecapIds, existingRecapById);
    if (op) ops.push(op);
  });
  recapRes.deleteIds.forEach((id) => ops.push({ type: 'delete', ref: doc(db, 'recaps', id) }));
  applyRecapResultToSnapshot(snapshot, recapRes);

  if (ops.length > 0) {
    const sub = snapshot.SUBJECTS.find((s) => s.SUBJECT_ID === subjectId);
    const auditEntry = createAuditLogOp(
      'SAVE_SCORES',
      `Menyimpan nilai ${sub?.SUBJECT_NAME || subjectId} (${academicYear} Sem ${semester})`
    );
    if (auditEntry) ops.push(auditEntry.op);
    await commitBatchOps(ops, 'scores');
    if (auditEntry) appendAuditLogToSnapshot(snapshot, auditEntry.log);
    commitMutationSnapshot(snapshot);
    void maybeAutoSyncToSheets(snapshot.SETTINGS);
  }
  return { ok: true };
}

export async function saveScoresMatrixInFirestore(body: {
  classId: string;
  semester: 1 | 2;
  academicYear: string;
  parameter: string;
  entries: Array<{ studentId: string; subjectId: string; value: number | null }>;
}): Promise<{ ok: true; updated: number }> {
  const snapshot = await getMutationSnapshot();
  const { classId, semester, academicYear, entries } = body;
  assertActiveYearMutation(snapshot, academicYear, 'Penyimpanan nilai');
  const parameter = sanitizeFirestoreId(String(body.parameter || 'PAS')).slice(0, 32);
  const categories = normalizeAssessmentCategories(snapshot.SETTINGS);
  const roundingMode = snapshot.SETTINGS.SCORE_ROUNDING;
  const scoreScale = snapshot.SETTINGS.SCORE_SCALE || 'PULUHAN';

  const scoreByKey = new Map<string, Score>();
  for (const s of snapshot.SCORES) {
    if (s.SEMESTER === semester && s.ACADEMIC_YEAR === academicYear) {
      scoreByKey.set(`${s.STUDENT_ID}::${s.SUBJECT_ID}`, s);
    }
  }

  const existingRecapById = new Map(snapshot.RECAP.map((r) => [r.RECAP_ID, r]));
  const existingRecapIds = new Set(existingRecapById.keys());
  const ops: BatchOp[] = [];
  let updatedCount = 0;

  for (const ent of entries || []) {
    assertStudentYearForwardOnly(snapshot, ent.studentId, academicYear, 'Penyimpanan nilai');
    const val = clampScoreByScale(ent.value, scoreScale);
    const key = `${ent.studentId}::${ent.subjectId}`;
    const existing = scoreByKey.get(key);

    if (existing) {
      const prevParamVal = getCategoryScore(existing, parameter);
      if (prevParamVal === val && existing.CLASS_ID === classId) {
        continue;
      }
      const nextComponents: Record<string, number | null> = {
        ...(existing.COMPONENT_SCORES || {}),
      };
      if (existing.PTS !== undefined && !Object.prototype.hasOwnProperty.call(nextComponents, 'PTS')) {
        nextComponents.PTS = existing.PTS;
      }
      if (existing.PAS !== undefined && !Object.prototype.hasOwnProperty.call(nextComponents, 'PAS')) {
        nextComponents.PAS = existing.PAS;
      }
      nextComponents[parameter] = val;

      const nextPts = parameter === 'PTS' ? val : existing.PTS;
      const nextPas = parameter === 'PAS' ? val : existing.PAS;
      const activeValues: Record<string, number | null> = {};
      for (const cat of categories) {
        activeValues[cat.id] = Object.prototype.hasOwnProperty.call(nextComponents, cat.id)
          ? nextComponents[cat.id]
          : getCategoryScore(existing, cat.id);
      }
      const fin = calculateFinalScoreFromCategories(activeValues, categories, roundingMode);
      const finArab = fin !== null ? numberToArabicWords(fin) : '';

      existing.CLASS_ID = classId;
      existing.PTS = nextPts;
      existing.PAS = nextPas;
      existing.COMPONENT_SCORES = nextComponents;
      existing.FINAL_SCORE = fin;
      existing.FINAL_SCORE_ARAB = finArab;

      ops.push(
        buildExistingWriteOp(
          'scores',
          existing.SCORE_ID,
          doc(db, 'scores', existing.SCORE_ID),
          sanitizeScoreDoc(existing),
          ['SCORE_ID', 'STUDENT_ID', 'SUBJECT_ID', 'createdAt']
        )
      );
      updatedCount++;
    } else if (val !== null) {
      const nextComponents: Record<string, number | null> = { [parameter]: val };
      const nextPts = parameter === 'PTS' ? val : null;
      const nextPas = parameter === 'PAS' ? val : null;
      const fin = calculateFinalScoreFromCategories(nextComponents, categories, roundingMode);
      const finArab = fin !== null ? numberToArabicWords(fin) : '';
      const scoreId = makeScoreId(ent.studentId, ent.subjectId, academicYear, semester);

      const nextScore: Score = {
        SCORE_ID: scoreId,
        STUDENT_ID: ent.studentId,
        SUBJECT_ID: ent.subjectId,
        CLASS_ID: classId,
        SEMESTER: semester,
        ACADEMIC_YEAR: academicYear,
        PTS: nextPts,
        PAS: nextPas,
        COMPONENT_SCORES: nextComponents,
        FINAL_SCORE: fin,
        FINAL_SCORE_ARAB: finArab,
      };
      snapshot.SCORES.push(nextScore);
      scoreByKey.set(key, nextScore);
      ops.push({
        type: 'set',
        ref: doc(db, 'scores', scoreId),
        data: sanitizeScoreDoc(nextScore, serverTimestamp()),
      });
      updatedCount++;
    }
  }

  if (ops.length > 0) {
    const recapRes = computeRecapsForClassInMemory(snapshot, classId, semester, academicYear);
    recapRes.upserts.forEach((r) => {
      const op = upsertRecapOp(r, existingRecapIds, existingRecapById);
      if (op) ops.push(op);
    });
    recapRes.deleteIds.forEach((id) => ops.push({ type: 'delete', ref: doc(db, 'recaps', id) }));
    applyRecapResultToSnapshot(snapshot, recapRes);

    const catLabel = categories.find((c) => c.id === parameter)?.name || parameter;
    const auditEntry = createAuditLogOp(
      'SAVE_SCORES',
      `Menyimpan nilai ${catLabel} semua mapel (${academicYear} Sem ${semester})`
    );
    if (auditEntry) ops.push(auditEntry.op);
    await commitBatchOps(ops, 'scores');
    if (auditEntry) appendAuditLogToSnapshot(snapshot, auditEntry.log);
    commitMutationSnapshot(snapshot);
    void maybeAutoSyncToSheets(snapshot.SETTINGS);
  }

  return { ok: true, updated: updatedCount };
}

export async function saveNotesBatchInFirestore(body: {
  classId: string;
  semester: 1 | 2;
  academicYear: string;
  entries: Array<Partial<TeacherNote> & { STUDENT_ID: string }>;
}): Promise<{ ok: true }> {
  const snapshot = await getMutationSnapshot();
  const { classId, semester, academicYear, entries } = body;
  assertActiveYearMutation(snapshot, academicYear, 'Penyimpanan catatan dan tahfidz');
  const noteByStudent = new Map<string, TeacherNote>();
  for (const n of snapshot.TEACHER_NOTES) {
    if (n.SEMESTER === semester && n.ACADEMIC_YEAR === academicYear) {
      noteByStudent.set(n.STUDENT_ID, n);
    }
  }
  const ops: BatchOp[] = [];

  for (const ent of entries || []) {
    assertStudentYearForwardOnly(snapshot, ent.STUDENT_ID, academicYear, 'Penyimpanan catatan/tahfidz');
    const existing = noteByStudent.get(ent.STUDENT_ID);
    if (existing) {
      const nextSuluk = ent.SYAKHSIYAH_SULUK !== undefined ? ent.SYAKHSIYAH_SULUK : existing.SYAKHSIYAH_SULUK;
      const nextNadhafah = ent.SYAKHSIYAH_NADHAFAH !== undefined ? ent.SYAKHSIYAH_NADHAFAH : existing.SYAKHSIYAH_NADHAFAH;
      const nextMuwazhabah =
        ent.SYAKHSIYAH_MUWAZHABAH !== undefined ? ent.SYAKHSIYAH_MUWAZHABAH : existing.SYAKHSIYAH_MUWAZHABAH;
      const nextSick = ent.SICK !== undefined ? Number(ent.SICK) || 0 : existing.SICK;
      const nextPermission = ent.PERMISSION !== undefined ? Number(ent.PERMISSION) || 0 : existing.PERMISSION;
      const nextAbsent = ent.ABSENT !== undefined ? Number(ent.ABSENT) || 0 : existing.ABSENT;
      const nextNoteText = ent.NOTE !== undefined ? ent.NOTE : existing.NOTE;
      const nextTahfidzType = ent.TAHFIDZ_TYPE !== undefined ? ent.TAHFIDZ_TYPE : existing.TAHFIDZ_TYPE;
      const nextTahfidzScore =
        ent.TAHFIDZ_SCORE !== undefined
          ? ent.TAHFIDZ_SCORE === null
            ? null
            : applyScoreRounding(Math.max(0, Math.min(100, Number(ent.TAHFIDZ_SCORE))), snapshot.SETTINGS.SCORE_ROUNDING)
          : existing.TAHFIDZ_SCORE;

      const isUnchanged =
        existing.CLASS_ID === classId &&
        existing.SYAKHSIYAH_SULUK === nextSuluk &&
        existing.SYAKHSIYAH_NADHAFAH === nextNadhafah &&
        existing.SYAKHSIYAH_MUWAZHABAH === nextMuwazhabah &&
        existing.SICK === nextSick &&
        existing.PERMISSION === nextPermission &&
        existing.ABSENT === nextAbsent &&
        existing.NOTE === nextNoteText &&
        existing.TAHFIDZ_TYPE === nextTahfidzType &&
        (existing.TAHFIDZ_SCORE ?? null) === (nextTahfidzScore ?? null);

      if (isUnchanged) continue;

      existing.CLASS_ID = classId;
      existing.SYAKHSIYAH_SULUK = nextSuluk;
      existing.SYAKHSIYAH_NADHAFAH = nextNadhafah;
      existing.SYAKHSIYAH_MUWAZHABAH = nextMuwazhabah;
      existing.SICK = nextSick;
      existing.PERMISSION = nextPermission;
      existing.ABSENT = nextAbsent;
      existing.NOTE = nextNoteText;
      existing.TAHFIDZ_TYPE = nextTahfidzType;
      existing.TAHFIDZ_SCORE = nextTahfidzScore;
      ops.push(
        buildExistingWriteOp(
          'teacher_notes',
          existing.NOTE_ID,
          doc(db, 'teacher_notes', existing.NOTE_ID),
          sanitizeTeacherNoteDoc(existing),
          ['NOTE_ID', 'STUDENT_ID', 'createdAt']
        )
      );
    } else {
      const noteId = makeNoteId(ent.STUDENT_ID, academicYear, semester);
      const nextNote: TeacherNote = {
        NOTE_ID: noteId,
        STUDENT_ID: ent.STUDENT_ID,
        CLASS_ID: classId,
        SEMESTER: semester,
        ACADEMIC_YEAR: academicYear,
        SYAKHSIYAH_SULUK: ent.SYAKHSIYAH_SULUK || 'جيد جداً',
        SYAKHSIYAH_NADHAFAH: ent.SYAKHSIYAH_NADHAFAH || 'جيد جداً',
        SYAKHSIYAH_MUWAZHABAH: ent.SYAKHSIYAH_MUWAZHABAH || 'جيد جداً',
        SICK: Number(ent.SICK) || 0,
        PERMISSION: Number(ent.PERMISSION) || 0,
        ABSENT: Number(ent.ABSENT) || 0,
        NOTE: ent.NOTE || '',
        TAHFIDZ_TYPE: ent.TAHFIDZ_TYPE || 'بالنظر',
        TAHFIDZ_SCORE:
          ent.TAHFIDZ_SCORE === undefined || ent.TAHFIDZ_SCORE === null
            ? null
            : applyScoreRounding(Math.max(0, Math.min(100, Number(ent.TAHFIDZ_SCORE))), snapshot.SETTINGS.SCORE_ROUNDING),
      };
      snapshot.TEACHER_NOTES.push(nextNote);
      noteByStudent.set(ent.STUDENT_ID, nextNote);
      ops.push({
        type: 'set',
        ref: doc(db, 'teacher_notes', noteId),
        data: sanitizeTeacherNoteDoc(nextNote, serverTimestamp()),
      });
    }
  }

  if (ops.length > 0) {
    const auditEntry = createAuditLogOp(
      'SAVE_NOTES',
      `Menyimpan Tahfidz/Syakhsiyah/Catatan kelas (${academicYear} Sem ${semester})`
    );
    if (auditEntry) ops.push(auditEntry.op);
    await commitBatchOps(ops, 'teacher_notes');
    if (auditEntry) appendAuditLogToSnapshot(snapshot, auditEntry.log);
    commitMutationSnapshot(snapshot);
    void maybeAutoSyncToSheets(snapshot.SETTINGS);
  }
  return { ok: true };
}

export async function saveExtracurricularInFirestore(body: Partial<Extracurricular>): Promise<{ item: Extracurricular }> {
  if (!body.STUDENT_ID || !body.ACTIVITY?.trim()) {
    throw new Error('Siswa dan nama kegiatan ekstrakurikuler wajib diisi.');
  }
  const snapshot = await getMutationSnapshot();
  const existing = body.EXTRA_ID ? snapshot.EXTRACURRICULAR.find((e) => e.EXTRA_ID === body.EXTRA_ID) : undefined;

  const item: Extracurricular = existing
    ? {
        ...existing,
        ...body,
        EXTRA_ID: existing.EXTRA_ID,
        ACTIVITY: body.ACTIVITY.trim(),
      }
    : {
        EXTRA_ID: genDocId('EXT'),
        STUDENT_ID: body.STUDENT_ID,
        SEMESTER: body.SEMESTER === 2 ? 2 : 1,
        ACADEMIC_YEAR: String(body.ACADEMIC_YEAR || snapshot.SETTINGS.ACTIVE_YEAR),
        ACTIVITY: body.ACTIVITY.trim(),
        PREDICATE: String(body.PREDICATE || 'جيد جداً'),
        DESCRIPTION: String(body.DESCRIPTION || '').trim(),
      };
  assertActiveYearMutation(snapshot, item.ACADEMIC_YEAR, 'Penyimpanan ekstrakurikuler');
  assertStudentYearForwardOnly(snapshot, item.STUDENT_ID, item.ACADEMIC_YEAR, 'Penyimpanan ekstrakurikuler');

  const extRef = doc(db, 'extracurriculars', item.EXTRA_ID);
  const extData = sanitizeExtraDoc(item, serverTimestamp());
  const dataOp: BatchOp = existing
    ? buildExistingWriteOp('extracurriculars', item.EXTRA_ID, extRef, extData, ['EXTRA_ID', 'STUDENT_ID', 'createdAt'])
    : { type: 'set', ref: extRef, data: extData };

  const ops: BatchOp[] = [dataOp];
  const auditEntry = createAuditLogOp(
    existing ? 'UPDATE_EXTRA' : 'CREATE_EXTRA',
    `${existing ? 'Memperbarui' : 'Menambahkan'} ekstra ${item.ACTIVITY}`
  );
  if (auditEntry) ops.push(auditEntry.op);

  await commitBatchOps(ops, `extracurriculars/${item.EXTRA_ID}`);
  if (existing) {
    Object.assign(existing, item);
  } else {
    snapshot.EXTRACURRICULAR.push(item);
  }
  if (auditEntry) appendAuditLogToSnapshot(snapshot, auditEntry.log);
  commitMutationSnapshot(snapshot);
  void maybeAutoSyncToSheets(snapshot.SETTINGS);
  return { item };
}

export async function deleteExtracurricularInFirestore(extraId: string): Promise<{ ok: true }> {
  const snapshot = await getMutationSnapshot();
  const existing = snapshot.EXTRACURRICULAR.find((e) => e.EXTRA_ID === extraId);
  if (existing) {
    assertActiveYearMutation(snapshot, existing.ACADEMIC_YEAR, 'Penghapusan ekstrakurikuler');
  }
  const ops: BatchOp[] = [{ type: 'delete', ref: doc(db, 'extracurriculars', extraId) }];
  const auditEntry = createAuditLogOp('DELETE_EXTRA', `Menghapus data ekstrakurikuler ${extraId}`);
  if (auditEntry) ops.push(auditEntry.op);

  await commitBatchOps(ops, `extracurriculars/${extraId}`);
  snapshot.EXTRACURRICULAR = snapshot.EXTRACURRICULAR.filter((e) => e.EXTRA_ID !== extraId);
  if (auditEntry) appendAuditLogToSnapshot(snapshot, auditEntry.log);
  commitMutationSnapshot(snapshot);
  void maybeAutoSyncToSheets(snapshot.SETTINGS);
  return { ok: true };
}

// ---------- Reports ----------

export async function generateReportsInFirestore(body: {
  studentIds: string[];
  classId: string;
  semester: 1 | 2;
  academicYear: string;
}): Promise<{ ok: true; generatedAt: string }> {
  const snapshot = await getMutationSnapshot();
  const { studentIds, classId, semester, academicYear } = body;
  assertActiveYearMutation(snapshot, academicYear, 'Generate rapor');
  const now = new Date().toISOString();
  const existingRecapById = new Map(snapshot.RECAP.map((r) => [r.RECAP_ID, r]));
  const existingRecapIds = new Set(existingRecapById.keys());
  const ops: BatchOp[] = [];

  const recapRes = computeRecapsForClassInMemory(snapshot, classId, semester, academicYear);
  recapRes.upserts.forEach((r) => {
    const op = upsertRecapOp(r, existingRecapIds, existingRecapById);
    if (op) ops.push(op);
  });
  recapRes.deleteIds.forEach((id) => ops.push({ type: 'delete', ref: doc(db, 'recaps', id) }));
  applyRecapResultToSnapshot(snapshot, recapRes);

  const reportByStudent = new Map<string, ReportFile>();
  for (const r of snapshot.REPORT_FILES) {
    if (r.SEMESTER === semester && r.ACADEMIC_YEAR === academicYear) {
      reportByStudent.set(r.STUDENT_ID, r);
    }
  }

  for (const sid of studentIds || []) {
    assertStudentYearForwardOnly(snapshot, sid, academicYear, 'Generate rapor');
    const existing = reportByStudent.get(sid);
    const rf: ReportFile = {
      REPORT_ID: existing ? existing.REPORT_ID : makeReportId(sid, academicYear, semester),
      STUDENT_ID: sid,
      CLASS_ID: classId,
      SEMESTER: semester,
      ACADEMIC_YEAR: academicYear,
      READY: true,
      GENERATED_AT: now,
    };
    const rptData = sanitizeReportFileDoc(rf);
    const rptRef = doc(db, 'report_files', rf.REPORT_ID);
    ops.push(
      existing
        ? buildExistingWriteOp('report_files', rf.REPORT_ID, rptRef, rptData, ['REPORT_ID', 'STUDENT_ID'])
        : { type: 'set', ref: rptRef, data: rptData }
    );
    if (existing) {
      Object.assign(existing, rf);
    } else {
      snapshot.REPORT_FILES.push(rf);
      reportByStudent.set(sid, rf);
    }
  }

  const auditEntry = createAuditLogOp(
    'GENERATE_REPORTS',
    `Generate ${studentIds?.length || 0} rapor (Arab & Indonesia Konversi) Sem ${semester} (${academicYear})`
  );
  if (auditEntry) ops.push(auditEntry.op);

  await commitBatchOps(ops, 'report_files');
  if (auditEntry) appendAuditLogToSnapshot(snapshot, auditEntry.log);
  commitMutationSnapshot(snapshot);
  void maybeAutoSyncToSheets(snapshot.SETTINGS);
  return { ok: true, generatedAt: now };
}

export async function resetReportsInFirestore(body: {
  studentIds: string[];
  semester: 1 | 2;
  academicYear: string;
}): Promise<{ ok: true }> {
  const snapshot = await getMutationSnapshot();
  assertActiveYearMutation(snapshot, body.academicYear, 'Reset status rapor');
  const setIds = new Set(body.studentIds || []);
  const ops: BatchOp[] = [];
  const nextReportFiles: ReportFile[] = [];
  for (const r of snapshot.REPORT_FILES) {
    if (setIds.has(r.STUDENT_ID) && r.SEMESTER === body.semester && r.ACADEMIC_YEAR === body.academicYear) {
      ops.push({ type: 'delete', ref: doc(db, 'report_files', r.REPORT_ID) });
    } else {
      nextReportFiles.push(r);
    }
  }
  snapshot.REPORT_FILES = nextReportFiles;

  if (ops.length > 0) {
    const auditEntry = createAuditLogOp(
      'RESET_REPORTS',
      `Reset status rapor ${setIds.size} siswa Sem ${body.semester} (${body.academicYear})`
    );
    if (auditEntry) ops.push(auditEntry.op);
    await commitBatchOps(ops, 'report_files');
    if (auditEntry) appendAuditLogToSnapshot(snapshot, auditEntry.log);
    commitMutationSnapshot(snapshot);
    void maybeAutoSyncToSheets(snapshot.SETTINGS);
  }
  return { ok: true };
}

// ---------- Settings ----------

export async function updateSettingsInFirestore(incoming: Partial<SchoolSettings>): Promise<{ SETTINGS: SchoolSettings }> {
  const snapshot = await getMutationSnapshot();
  const oldCats = normalizeAssessmentCategories(snapshot.SETTINGS);

  let nextCats: AssessmentCategory[] = oldCats;
  if (Array.isArray(incoming.ASSESSMENT_CATEGORIES)) {
    if (incoming.ASSESSMENT_CATEGORIES.length === 0) {
      throw new Error('Minimal harus ada 1 kategori penilaian (PAS).');
    }
    const seenNames = new Set<string>();
    const seenIds = new Set<string>();
    const validated: AssessmentCategory[] = [];
    for (const raw of incoming.ASSESSMENT_CATEGORIES) {
      const name = String(raw?.name || '').trim();
      if (!name) {
        throw new Error('Nama kategori penilaian tidak boleh kosong.');
      }
      const lowerName = name.toLowerCase();
      if (seenNames.has(lowerName)) {
        throw new Error(`Nama kategori "${name}" duplikat.`);
      }
      seenNames.add(lowerName);

      const isPas = String(raw?.id || '').toUpperCase() === 'PAS' || lowerName === 'pas';
      const id = isPas
        ? 'PAS'
        : sanitizeFirestoreId(String(raw?.id || name).toUpperCase()).slice(0, 32);
      const uniqueId = seenIds.has(id) ? `${id}_${validated.length + 1}`.slice(0, 32) : id;
      seenIds.add(uniqueId);

      const weight = Number(raw?.weight);
      if (!Number.isFinite(weight) || weight < 0 || weight > 100) {
        throw new Error(`Bobot kategori "${name}" harus antara 0% sampai 100%.`);
      }
      validated.push({
        id: uniqueId,
        name: isPas ? 'PAS' : trunc(name, 50),
        weight,
        locked: isPas,
      });
    }
    if (!validated.some((c) => c.id === 'PAS')) {
      throw new Error('Kategori PAS wajib ada dan tidak dapat dihapus.');
    }
    const totalWeight = validated.reduce((acc, c) => acc + c.weight, 0);
    if (Math.abs(totalWeight - 100) > 0.01) {
      throw new Error(`Total bobot seluruh kategori penilaian harus tepat 100% (saat ini ${totalWeight}%).`);
    }
    nextCats = validated;
  } else if (incoming.PTS_WEIGHT !== undefined || incoming.PAS_WEIGHT !== undefined) {
    const pts = Number(incoming.PTS_WEIGHT ?? snapshot.SETTINGS.PTS_WEIGHT);
    const pas = Number(incoming.PAS_WEIGHT ?? snapshot.SETTINGS.PAS_WEIGHT);
    if (Math.abs(pts + pas - 100) > 0.01) {
      throw new Error('Total bobot PTS dan PAS harus tepat 100%.');
    }
    nextCats = oldCats.map((c) => {
      if (c.id === 'PTS') return { ...c, weight: pts };
      if (c.id === 'PAS') return { ...c, weight: pas };
      return c;
    });
  }

  const oldBasis = snapshot.SETTINGS.RANK_BASIS;
  const oldRounding = snapshot.SETTINGS.SCORE_ROUNDING;

  const syncedPtsWeight = nextCats.find((c) => c.id === 'PTS')?.weight ?? 0;
  const syncedPasWeight = nextCats.find((c) => c.id === 'PAS')?.weight ?? snapshot.SETTINGS.PAS_WEIGHT;

  const merged: SchoolSettings = {
    ...snapshot.SETTINGS,
    ...incoming,
    ASSESSMENT_CATEGORIES: nextCats,
    PTS_WEIGHT: syncedPtsWeight,
    PAS_WEIGHT: syncedPasWeight,
    APPS_SCRIPT_WEBHOOK_URL:
      incoming.APPS_SCRIPT_WEBHOOK_URL !== undefined
        ? String(incoming.APPS_SCRIPT_WEBHOOK_URL).trim()
        : snapshot.SETTINGS.APPS_SCRIPT_WEBHOOK_URL,
    APPS_SCRIPT_SYNC_KEY:
      incoming.APPS_SCRIPT_SYNC_KEY !== undefined
        ? String(incoming.APPS_SCRIPT_SYNC_KEY).trim()
        : snapshot.SETTINGS.APPS_SCRIPT_SYNC_KEY,
    GOOGLE_LAST_SYNC: snapshot.SETTINGS.GOOGLE_LAST_SYNC || incoming.GOOGLE_LAST_SYNC || '',
    GOOGLE_SHEET_NAME: snapshot.SETTINGS.GOOGLE_SHEET_NAME || incoming.GOOGLE_SHEET_NAME || '',
    GOOGLE_SHEET_URL: snapshot.SETTINGS.GOOGLE_SHEET_URL || incoming.GOOGLE_SHEET_URL || '',
    SCORE_ROUNDING:
      incoming.SCORE_ROUNDING === 'ROUND'
        ? 'ROUND'
        : incoming.SCORE_ROUNDING === 'DECIMAL'
          ? 'DECIMAL'
          : snapshot.SETTINGS.SCORE_ROUNDING,
    SCORE_SCALE:
      incoming.SCORE_SCALE === 'SATUAN'
        ? 'SATUAN'
        : incoming.SCORE_SCALE === 'PULUHAN'
          ? 'PULUHAN'
          : snapshot.SETTINGS.SCORE_SCALE || 'PULUHAN',
    CONVERSION_ORIG_MIN:
      incoming.CONVERSION_ORIG_MIN !== undefined
        ? Number(incoming.CONVERSION_ORIG_MIN)
        : snapshot.SETTINGS.CONVERSION_ORIG_MIN,
    CONVERSION_ORIG_MAX:
      incoming.CONVERSION_ORIG_MAX !== undefined
        ? Number(incoming.CONVERSION_ORIG_MAX)
        : snapshot.SETTINGS.CONVERSION_ORIG_MAX,
    CONVERSION_TARGET_MIN:
      incoming.CONVERSION_TARGET_MIN !== undefined
        ? Number(incoming.CONVERSION_TARGET_MIN)
        : snapshot.SETTINGS.CONVERSION_TARGET_MIN,
    CONVERSION_TARGET_MAX:
      incoming.CONVERSION_TARGET_MAX !== undefined
        ? Number(incoming.CONVERSION_TARGET_MAX)
        : snapshot.SETTINGS.CONVERSION_TARGET_MAX,
    REPORT_DATE: incoming.REPORT_DATE ? normalizeDateToISO(incoming.REPORT_DATE) : snapshot.SETTINGS.REPORT_DATE,
    REPORT_SIGNATURE_OPTION: ((): ReportThirdSignatureMode => {
      const val = incoming.REPORT_SIGNATURE_OPTION ?? snapshot.SETTINGS.REPORT_SIGNATURE_OPTION;
      return val === 'WALI_SISWA' || val === 'KOSONG' ? val : 'WALI_KELAS';
    })(),
  };

  const incomingKeys = Object.keys(incoming);
  const isQuickReportSettingOnlyUpdate =
    incomingKeys.length > 0 &&
    incomingKeys.every((k) => k === 'REPORT_DATE' || k === 'REPORT_SIGNATURE_OPTION');

  const quickUpdateFields: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (incoming.REPORT_DATE !== undefined) {
    quickUpdateFields.REPORT_DATE = trunc(merged.REPORT_DATE || new Date().toISOString().slice(0, 10), 30);
  }
  if (incoming.REPORT_SIGNATURE_OPTION !== undefined) {
    quickUpdateFields.REPORT_SIGNATURE_OPTION = merged.REPORT_SIGNATURE_OPTION;
  }

  snapshot.SETTINGS = merged;
  const fullSettingsPayload = sanitizeSettingsForAppConfig(merged, true, serverTimestamp());
  const settingsInsp = docInspectionCache.get('app_config/settings');
  const settingsWriteOp: BatchOp = isQuickReportSettingOnlyUpdate
    ? snapshot.user.ROLE === 'ADMIN' && settingsInsp?.needsFullReplace
      ? buildExistingWriteOp(
          'app_config',
          'settings',
          doc(db, 'app_config', 'settings'),
          fullSettingsPayload,
          ['createdAt']
        )
      : {
          type: 'update',
          ref: doc(db, 'app_config', 'settings'),
          data: quickUpdateFields,
          ...(snapshot.user.ROLE === 'ADMIN'
            ? {
                repairMeta: {
                  colName: 'app_config',
                  docId: 'settings',
                  fullData: fullSettingsPayload,
                  immutableKeys: ['createdAt'],
                },
              }
            : {}),
        }
    : buildExistingWriteOp(
        'app_config',
        'settings',
        doc(db, 'app_config', 'settings'),
        fullSettingsPayload,
        ['createdAt']
      );

  const ops: BatchOp[] = [settingsWriteOp];
  if (snapshot.user.ROLE === 'ADMIN' && !isQuickReportSettingOnlyUpdate) {
    ops.push({
      type: 'set',
      ref: doc(db, 'admin_secrets', 'sheets'),
      data: {
        APPS_SCRIPT_WEBHOOK_URL: trunc(merged.APPS_SCRIPT_WEBHOOK_URL || '', 500),
        APPS_SCRIPT_SYNC_KEY: trunc(merged.APPS_SCRIPT_SYNC_KEY || '', 200),
        updatedAt: serverTimestamp(),
      },
    });
  }

  const categoriesChanged =
    oldCats.length !== nextCats.length ||
    oldCats.some((oc, idx) => {
      const nc = nextCats[idx];
      return !nc || oc.id !== nc.id || oc.weight !== nc.weight;
    });

  if (categoriesChanged || merged.SCORE_ROUNDING !== oldRounding) {
    snapshot.SCORES.forEach((sc) => {
      const valuesMap: Record<string, number | null> = {};
      for (const cat of nextCats) {
        valuesMap[cat.id] = getCategoryScore(sc, cat.id);
      }
      const nextFinal = calculateFinalScoreFromCategories(valuesMap, nextCats, merged.SCORE_ROUNDING);
      const nextArab = nextFinal !== null ? numberToArabicWords(nextFinal) : '';
      if ((sc.FINAL_SCORE ?? null) !== (nextFinal ?? null) || (sc.FINAL_SCORE_ARAB || '') !== nextArab) {
        sc.FINAL_SCORE = nextFinal;
        sc.FINAL_SCORE_ARAB = nextArab;
        ops.push(
          buildExistingWriteOp(
            'scores',
            sc.SCORE_ID,
            doc(db, 'scores', sc.SCORE_ID),
            sanitizeScoreDoc(sc),
            ['SCORE_ID', 'STUDENT_ID', 'SUBJECT_ID', 'createdAt']
          )
        );
      }
    });
    ops.push(...buildAllRecapsOps(snapshot));
  } else if (merged.RANK_BASIS !== oldBasis) {
    ops.push(...buildAllRecapsOps(snapshot));
  }

  const auditEntry = createAuditLogOp(
    isQuickReportSettingOnlyUpdate ? 'UPDATE_REPORT_SETTINGS' : 'UPDATE_SETTINGS',
    isQuickReportSettingOnlyUpdate
      ? incoming.REPORT_SIGNATURE_OPTION !== undefined && incoming.REPORT_DATE === undefined
        ? `Mengubah opsi tanda tangan rapor menjadi ${merged.REPORT_SIGNATURE_OPTION}`
        : `Mengubah tanggal/pengaturan rapor (${merged.REPORT_DATE})`
      : 'Memperbarui pengaturan sekolah & penilaian'
  );
  if (auditEntry) ops.push(auditEntry.op);
  markLocalSettingsMutation();

  await commitBatchOps(ops, 'app_config/settings');
  if (auditEntry) appendAuditLogToSnapshot(snapshot, auditEntry.log);
  commitMutationSnapshot(snapshot);
  void maybeAutoSyncToSheets(snapshot.SETTINGS);
  return { SETTINGS: merged };
}

// ---------- Google Sheets Sync ----------

export async function syncPushFromFirestore(silent = false): Promise<{ ok: boolean; sheetName?: string; sheetUrl?: string }> {
  const snapshot = silent ? await getMutationSnapshot() : await fetchBootstrapFromFirestore(true);
  const url = snapshot.SETTINGS.APPS_SCRIPT_WEBHOOK_URL?.trim();
  if (!url) throw new Error('URL Web App Apps Script belum dikonfigurasi.');

  const syncTime = new Date().toISOString();
  const outgoingDb: ERaporDatabase = {
    initialized: true,
    ...snapshot,
    SETTINGS: {
      ...snapshot.SETTINGS,
      GOOGLE_LAST_SYNC: syncTime,
      SYNC_PENDING: false,
    },
    USERS: snapshot.USERS.map((u) => ({ ...u, PASSWORD_HASH: '***', SALT: '***' })),
  };

  const json = await callProxyJson<{
    ok: boolean;
    sheetName?: string;
    sheetUrl?: string;
    error?: string;
  }>('/api/sheets-proxy/push', {
    webhookUrl: url,
    syncKey: snapshot.SETTINGS.APPS_SCRIPT_SYNC_KEY || '',
    data: outgoingDb,
  });

  if (!json.ok) {
    throw new Error(json.error || 'Gagal sinkronisasi ke Google Sheets.');
  }

  const nextSettings: SchoolSettings = {
    ...snapshot.SETTINGS,
    GOOGLE_LAST_SYNC: syncTime,
    GOOGLE_SHEET_NAME: json.sheetName || snapshot.SETTINGS.GOOGLE_SHEET_NAME,
    GOOGLE_SHEET_URL: json.sheetUrl || snapshot.SETTINGS.GOOGLE_SHEET_URL,
  };
  const settingsOp = buildExistingWriteOp(
    'app_config',
    'settings',
    doc(db, 'app_config', 'settings'),
    sanitizeSettingsForAppConfig(nextSettings, true, serverTimestamp()),
    ['createdAt']
  );

  markLocalSettingsMutation();
  snapshot.SETTINGS = nextSettings;

  if (!silent) {
    const auditEntry = createAuditLogOp(
      'SYNC_PUSH',
      `Push data ke Google Sheets (${nextSettings.GOOGLE_SHEET_NAME || 'Spreadsheet'})`
    );
    const ops: BatchOp[] = auditEntry ? [settingsOp, auditEntry.op] : [settingsOp];
    await commitBatchOps(ops, 'app_config/settings');
    if (auditEntry) appendAuditLogToSnapshot(snapshot, auditEntry.log);
  } else {
    await commitSingleOp(settingsOp);
  }

  commitMutationSnapshot(snapshot);
  return { ok: true, sheetName: nextSettings.GOOGLE_SHEET_NAME, sheetUrl: nextSettings.GOOGLE_SHEET_URL };
}

export async function syncPullIntoFirestore(): Promise<{ ok: true; sheetName: string }> {
  const snapshot = await getMutationSnapshot();
  const url = snapshot.SETTINGS.APPS_SCRIPT_WEBHOOK_URL?.trim();
  if (!url) throw new Error('URL Web App Apps Script belum dikonfigurasi.');

  const pulled = await callProxyJson<{
    ok: boolean;
    data: Record<string, unknown[]>;
    sheetName?: string;
    sheetUrl?: string;
    error?: string;
  }>('/api/sheets-proxy/pull', {
    webhookUrl: url,
    syncKey: snapshot.SETTINGS.APPS_SCRIPT_SYNC_KEY || '',
  });

  if (!pulled.ok || !pulled.data) {
    throw new Error(pulled.error || 'Gagal menarik data dari Google Sheets.');
  }

  const parsed = parseImportedTablesToSnapshot(pulled.data, snapshot.SETTINGS, true);
  const updatedSettings = await replaceFirestoreWithParsedSnapshot(parsed, {
    webhookUrl: snapshot.SETTINGS.APPS_SCRIPT_WEBHOOK_URL,
    syncKey: snapshot.SETTINGS.APPS_SCRIPT_SYNC_KEY,
    autoSync: snapshot.SETTINGS.GOOGLE_AUTO_SYNC,
    sheetName: pulled.sheetName || snapshot.SETTINGS.GOOGLE_SHEET_NAME,
    sheetUrl: pulled.sheetUrl || snapshot.SETTINGS.GOOGLE_SHEET_URL,
    lastSync: new Date().toISOString(),
    replaceUsers: false,
  });

  await writeAuditLog('SYNC_PULL', 'Menarik & memperbarui database dari Google Sheets');
  return { ok: true, sheetName: updatedSettings.GOOGLE_SHEET_NAME };
}

export async function syncDisconnectInFirestore(): Promise<{ SETTINGS: SchoolSettings }> {
  const snapshot = await getMutationSnapshot();
  const nextSettings: SchoolSettings = {
    ...snapshot.SETTINGS,
    APPS_SCRIPT_WEBHOOK_URL: '',
    APPS_SCRIPT_SYNC_KEY: '',
    GOOGLE_SHEET_NAME: '',
    GOOGLE_SHEET_URL: '',
    GOOGLE_AUTO_SYNC: false,
  };
  const ops: BatchOp[] = [
    buildExistingWriteOp(
      'app_config',
      'settings',
      doc(db, 'app_config', 'settings'),
      sanitizeSettingsForAppConfig(nextSettings, true, serverTimestamp()),
      ['createdAt']
    ),
    {
      type: 'set',
      ref: doc(db, 'admin_secrets', 'sheets'),
      data: {
        APPS_SCRIPT_WEBHOOK_URL: '',
        APPS_SCRIPT_SYNC_KEY: '',
        updatedAt: serverTimestamp(),
      },
    },
  ];
  const auditEntry = createAuditLogOp('SYNC_DISCONNECT', 'Memutuskan tautan Google Sheets');
  if (auditEntry) ops.push(auditEntry.op);
  markLocalSettingsMutation();

  await commitBatchOps(ops, 'admin_secrets/sheets');
  snapshot.SETTINGS = nextSettings;
  if (auditEntry) appendAuditLogToSnapshot(snapshot, auditEntry.log);
  commitMutationSnapshot(snapshot);
  return { SETTINGS: nextSettings };
}

export async function syncEnsureInFirestore(): Promise<SheetsSyncResult> {
  const snapshot = await getMutationSnapshot();
  const url = snapshot.SETTINGS.APPS_SCRIPT_WEBHOOK_URL?.trim();
  if (!url || !snapshot.SETTINGS.GOOGLE_AUTO_SYNC || cachedCurrentUser?.ROLE !== 'ADMIN') {
    return { ok: true, synced: false, action: 'skipped', SETTINGS: snapshot.SETTINGS };
  }

  try {
    const pulled = await callProxyJson<{
      ok: boolean;
      data?: Record<string, unknown[]>;
      sheetName?: string;
      sheetUrl?: string;
    }>('/api/sheets-proxy/pull', {
      webhookUrl: url,
      syncKey: snapshot.SETTINGS.APPS_SCRIPT_SYNC_KEY || '',
    });
    if (!pulled.ok || !pulled.data) {
      return { ok: false, synced: false, action: 'verified', SETTINGS: snapshot.SETTINGS };
    }
    const remoteSettings = Array.isArray(pulled.data.SETTINGS) ? pulled.data.SETTINGS : [];
    const remoteLastSyncStr = findSettingsValue(remoteSettings, 'GOOGLE_LAST_SYNC');
    const remoteMs = remoteLastSyncStr ? Date.parse(remoteLastSyncStr) || 0 : 0;
    const localMs = snapshot.SETTINGS.GOOGLE_LAST_SYNC ? Date.parse(snapshot.SETTINGS.GOOGLE_LAST_SYNC) || 0 : 0;

    const remoteStudents = Array.isArray(pulled.data.STUDENTS) ? pulled.data.STUDENTS : [];
    const remoteClasses = Array.isArray(pulled.data.CLASSES) ? pulled.data.CLASSES : [];
    const hasLocal =
      snapshot.STUDENTS.length > 0 || snapshot.CLASSES.length > 0 || snapshot.SCORES.length > 0;
    const remoteHas = remoteStudents.length > 0 || remoteClasses.length > 0;

    if (remoteHas && (remoteMs > localMs + 2000 || (!hasLocal && remoteStudents.length > 0))) {
      const parsed = parseImportedTablesToSnapshot(pulled.data, snapshot.SETTINGS, true);
      const updated = await replaceFirestoreWithParsedSnapshot(parsed, {
        webhookUrl: url,
        syncKey: snapshot.SETTINGS.APPS_SCRIPT_SYNC_KEY,
        autoSync: true,
        sheetName: pulled.sheetName || snapshot.SETTINGS.GOOGLE_SHEET_NAME,
        sheetUrl: pulled.sheetUrl || snapshot.SETTINGS.GOOGLE_SHEET_URL,
        lastSync: new Date(remoteMs || Date.now()).toISOString(),
        replaceUsers: false,
      });
      return { ok: true, synced: true, action: 'pull', updated: true, SETTINGS: updated };
    }

    return { ok: true, synced: true, action: 'verified', updated: false, SETTINGS: snapshot.SETTINGS };
  } catch (err) {
    return {
      ok: false,
      synced: false,
      action: 'verified',
      error: err instanceof Error ? err.message : 'Gagal sinkronisasi',
      SETTINGS: snapshot.SETTINGS,
    };
  }
}

export async function importWorkbookToFirestore(tables: Record<string, unknown[]>): Promise<{ ok: true }> {
  if (!tables || typeof tables !== 'object') throw new Error('Format workbook tidak valid.');
  const snapshot = await getMutationSnapshot();
  const parsed = parseImportedTablesToSnapshot(tables, snapshot.SETTINGS, true);
  await replaceFirestoreWithParsedSnapshot(parsed, {
    webhookUrl: snapshot.SETTINGS.APPS_SCRIPT_WEBHOOK_URL,
    syncKey: snapshot.SETTINGS.APPS_SCRIPT_SYNC_KEY,
    autoSync: snapshot.SETTINGS.GOOGLE_AUTO_SYNC,
    sheetName: snapshot.SETTINGS.GOOGLE_SHEET_NAME,
    sheetUrl: snapshot.SETTINGS.GOOGLE_SHEET_URL,
    replaceUsers: false,
  });
  await writeAuditLog('IMPORT_WORKBOOK', 'Mengimpor Workbook Database 13-Sheet');
  void maybeAutoSyncToSheets();
  return { ok: true };
}

// ---------- Users (Role Assignments) Management ----------

export async function saveUserInFirestore(
  body: Partial<PublicUser> & { PREVIOUS_EMAIL?: string }
): Promise<{ user: PublicUser }> {
  const name = String(body.NAME || '').trim();
  const snapshot = await getMutationSnapshot();
  const existing = body.USER_ID
    ? snapshot.USERS.find((u) => u.USER_ID === body.USER_ID)
    : undefined;

  const role: UserRole =
    body.ROLE && ['ADMIN', 'WALI_KELAS', 'GURU', 'KEPALA_SEKOLAH'].includes(body.ROLE)
      ? body.ROLE
      : existing?.ROLE || 'GURU';
  const requiresActiveEmail = role === 'ADMIN' || role === 'KEPALA_SEKOLAH';

  const userId = existing?.USER_ID || genDocId('USR');
  const rawEmail = String(body.EMAIL || '').trim().toLowerCase();

  if (!name) {
    throw new Error('Nama lengkap wajib diisi.');
  }
  if (requiresActiveEmail) {
    if (!rawEmail || !rawEmail.includes('@') || rawEmail.endsWith('.local')) {
      throw new Error(`Role ${role} wajib menggunakan alamat Email Google aktif yang valid.`);
    }
  } else if (rawEmail && !rawEmail.includes('@')) {
    throw new Error('Format Email Google tidak valid.');
  }

  const email =
    rawEmail ||
    `${role === 'GURU' ? 'guru' : 'wali'}.${sanitizeFirestoreId(userId).toLowerCase()}@akses-password.local`;
  const username = String(
    body.USERNAME || (email.endsWith('@akses-password.local') ? (role === 'GURU' ? 'gurualwa' : 'walialwa') : email.split('@')[0]) || ''
  ).trim();

  const roleKey = emailToRoleKey(email);
  const existingByEmail = !existing
    ? snapshot.USERS.find((u) => emailToRoleKey(u.EMAIL) === roleKey)
    : undefined;
  const resolvedExisting = existing || existingByEmail;

  const duplicateEmail = snapshot.USERS.find(
    (u) => emailToRoleKey(u.EMAIL) === roleKey && u.USER_ID !== (resolvedExisting?.USER_ID || '')
  );
  if (duplicateEmail) {
    throw new Error('Email Google tersebut sudah digunakan akun lain.');
  }

  const schoolLevel = trunc(String(body.SCHOOL_LEVEL || resolvedExisting?.SCHOOL_LEVEL || snapshot.SETTINGS.SCHOOL_LEVEL), 40);
  const active = body.ACTIVE !== undefined ? Boolean(body.ACTIVE) : resolvedExisting?.ACTIVE ?? true;

  const ops: BatchOp[] = [];
  if (resolvedExisting && emailToRoleKey(resolvedExisting.EMAIL) !== roleKey) {
    ops.push({ type: 'delete', ref: doc(db, 'role_assignments', emailToRoleKey(resolvedExisting.EMAIL)) });
  }

  const isSameKey = resolvedExisting && emailToRoleKey(resolvedExisting.EMAIL) === roleKey;
  if (isSameKey) {
    ops.push(
      buildExistingWriteOp(
        'role_assignments',
        roleKey,
        doc(db, 'role_assignments', roleKey),
        {
          USER_ID: sanitizeFirestoreId(userId),
          NAME: trunc(name, 150),
          EMAIL: trunc(email, 200),
          USERNAME: trunc(username, 120),
          ROLE: role,
          SCHOOL_LEVEL: schoolLevel,
          ACTIVE: active,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        ['USER_ID', 'createdAt']
      )
    );
  } else {
    ops.push({
      type: 'set',
      ref: doc(db, 'role_assignments', roleKey),
      data: {
        USER_ID: sanitizeFirestoreId(userId),
        NAME: trunc(name, 150),
        EMAIL: trunc(email, 200),
        USERNAME: trunc(username, 120),
        ROLE: role,
        SCHOOL_LEVEL: schoolLevel,
        ACTIVE: active,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    });
  }

  const savedUser: PublicUser = {
    USER_ID: sanitizeFirestoreId(userId),
    NAME: trunc(name, 150),
    EMAIL: email,
    USERNAME: trunc(username, 120),
    ROLE: role,
    SCHOOL_LEVEL: schoolLevel,
    ACTIVE: active,
  };

  const auditEntry = createAuditLogOp(
    existing ? 'UPDATE_USER' : 'CREATE_USER',
    `${existing ? 'Memperbarui' : 'Menambahkan'} akun ${email} (${role})`
  );
  if (auditEntry) ops.push(auditEntry.op);

  await commitBatchOps(ops, `role_assignments/${roleKey}`);

  const storedUser = { ...savedUser, PASSWORD_HASH: '', SALT: '' };
  const targetIdx = resolvedExisting
    ? snapshot.USERS.findIndex((u) => u.USER_ID === resolvedExisting.USER_ID)
    : -1;
  if (targetIdx >= 0) {
    snapshot.USERS[targetIdx] = storedUser;
  } else {
    snapshot.USERS.push(storedUser);
  }
  if (auditEntry) appendAuditLogToSnapshot(snapshot, auditEntry.log);
  commitMutationSnapshot(snapshot);
  void maybeAutoSyncToSheets(snapshot.SETTINGS);
  return { user: savedUser };
}

export async function deleteUserInFirestore(userId: string): Promise<{ ok: true }> {
  const snapshot = await getMutationSnapshot();
  if (userId === cachedCurrentUser?.USER_ID) {
    throw new Error('Tidak dapat menghapus akun yang sedang digunakan.');
  }
  const target = snapshot.USERS.find((u) => u.USER_ID === userId);
  if (!target) throw new Error('Pengguna tidak ditemukan.');
  if (target.EMAIL.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase()) {
    throw new Error('Akun Administrator Utama tidak dapat dihapus.');
  }

  const rKey = emailToRoleKey(target.EMAIL);
  const ops: BatchOp[] = [{ type: 'delete', ref: doc(db, 'role_assignments', rKey) }];
  const auditEntry = createAuditLogOp('DELETE_USER', `Menghapus akun ${target.EMAIL}`);
  if (auditEntry) ops.push(auditEntry.op);

  await commitBatchOps(ops, `role_assignments/${rKey}`);
  snapshot.USERS = snapshot.USERS.filter((u) => u.USER_ID !== userId);
  if (auditEntry) appendAuditLogToSnapshot(snapshot, auditEntry.log);
  commitMutationSnapshot(snapshot);
  void maybeAutoSyncToSheets(snapshot.SETTINGS);
  return { ok: true };
}

// Keep unused FieldValue import quiet if not directly annotated
export type _FirestoreFieldValue = FieldValue;
