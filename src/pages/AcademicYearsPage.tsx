import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowRightCircle,
  ArrowUp,
  Award,
  Calendar,
  CalendarCheck,
  Check,
  CheckCircle2,
  ChevronDown,
  Layers,
  Move,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Type,
  Users,
  X,
} from 'lucide-react';
import { ConfirmModal } from '../components/ConfirmModal';
import { DateInputDDMMYYYY } from '../components/DateInputDDMMYYYY';
import { DynamicTabs } from '../components/DynamicTabs';
import { IjazahSheet } from '../components/IjazahSheet';
import { SortableTh } from '../components/SortableTh';
import { TabContentReveal } from '../components/TabContentReveal';
import type { PromotionUndoEntry } from '../services/firestoreApi';
import type {
  ERaporDatabase,
  GraduationPath,
  IjazahFieldConfig,
  IjazahFontFamily,
  IjazahTemplateConfig,
  PromotionResult,
  PublicUser,
  SchoolClass,
  SchoolLevel,
  Student,
} from '../types';
import { apiFetch } from '../utils/api';
import { getGradeCategory } from '../utils/arabic';
import { compareAcademicYears, normalizeDateToISO, sortAcademicYearsAsc } from '../utils/date';
import {
  createDefaultIjazahConfig,
  IJAZAH_FIELD_ORDER,
  IJAZAH_FONT_OPTIONS,
  normalizeIjazahConfig,
} from '../utils/ijazah';
import { applyScoreRounding, formatScoreNumber } from '../utils/score';
import { resolveStudentsForYear } from '../utils/students';
import {
  SortDirection,
  SortState,
  getClassSortKey,
  sortClasses,
  sortRows,
  toggleSort,
} from '../utils/sort';
import { toProperCase } from '../utils/text';

type PromoSortKey =
  | 'name'
  | 'className'
  | 'avg1'
  | 'pred1'
  | 'avg2'
  | 'pred2'
  | 'result'
  | 'status'
  | 'target'
  | 'diploma';

interface AcademicYearsPageProps {
  db: Omit<ERaporDatabase, 'initialized'>;
  user: PublicUser;
  workingYear: string;
  onWorkingYearChange?: (yearName: string) => void;
  onRefresh: () => Promise<void>;
  onToast: (type: 'success' | 'error' | 'info', msg: string) => void;
}

interface PromotionDecision {
  result: PromotionResult;
  graduationPath: GraduationPath;
  targetGrade: string;
  nextClassId: string;
  statusDate: string;
  diplomaNumber: string;
}

interface ClassPromotionDecision {
  selected: boolean;
  result: PromotionResult;
  graduationPath: GraduationPath;
  nextClassId: string;
  statusDate: string;
  diplomaPrefix: string;
}

type UndoConfirmScope =
  | { mode: 'grade' }
  | { mode: 'per-class-batch' }
  | { mode: 'single-class'; classId: string; className: string };

const PROMO_UNDO_STORAGE_PREFIX = 'erapor_promo_undo::';
const PER_CLASS_UNDO_KEY = '__PER_CLASS__';

function parseNumericGrade(grade: string | undefined): number | null {
  const g = (grade || '').trim().toUpperCase();
  if (/^\d+$/.test(g)) return Number(g);
  const romanMap: Record<string, number> = {
    I: 1,
    II: 2,
    III: 3,
    IV: 4,
    V: 5,
    VI: 6,
  };
  return romanMap[g] ?? null;
}

function extractClassSuffix(className: string): string {
  return className.replace(/^\S+\s*/, '').trim().toLowerCase();
}

function suggestTargetClassForClass(
  cls: SchoolClass,
  result: PromotionResult,
  targetClasses: SchoolClass[]
): string {
  if (targetClasses.length === 0) return '';
  if (result === 'TINGGAL') {
    const sameLevelGrade = targetClasses.filter(
      (tc) => tc.LEVEL === cls.LEVEL && (tc.GRADE || '').trim() === (cls.GRADE || '').trim()
    );
    if (sameLevelGrade.length > 0) {
      const exact = sameLevelGrade.find(
        (tc) => tc.CLASS_NAME.trim().toLowerCase() === cls.CLASS_NAME.trim().toLowerCase()
      );
      if (exact) return exact.CLASS_ID;
      const suffix = extractClassSuffix(cls.CLASS_NAME);
      const suffixMatch = suffix
        ? sameLevelGrade.find((tc) => tc.CLASS_NAME.toLowerCase().includes(suffix))
        : undefined;
      return suffixMatch?.CLASS_ID || sameLevelGrade[0].CLASS_ID;
    }
    return '';
  }

  if (result === 'NAIK') {
    const curNum = parseNumericGrade(cls.GRADE);
    if (curNum === null) return '';
    const nextNum = curNum + 1;
    const sameLevelNextGrade = targetClasses.filter(
      (tc) => tc.LEVEL === cls.LEVEL && parseNumericGrade(tc.GRADE) === nextNum
    );
    if (sameLevelNextGrade.length > 0) {
      const suffix = extractClassSuffix(cls.CLASS_NAME);
      const suffixMatch = suffix
        ? sameLevelNextGrade.find((tc) => tc.CLASS_NAME.toLowerCase().includes(suffix))
        : undefined;
      if (suffixMatch) return suffixMatch.CLASS_ID;
      const lastToken = cls.CLASS_NAME.trim().slice(-1).toLowerCase();
      const tailMatch = lastToken
        ? sameLevelNextGrade.find((tc) => tc.CLASS_NAME.trim().toLowerCase().endsWith(lastToken))
        : undefined;
      return tailMatch?.CLASS_ID || sameLevelNextGrade[0].CLASS_ID;
    }
  }

  return '';
}

function isLulusEligibleClass(
  level: SchoolLevel | string | undefined,
  grade: string | undefined
): boolean {
  const g = (grade || '').trim().toUpperCase();
  if (level === 'WUSTHA') return g === '3' || g === 'III';
  if (level === 'ULYA') return g === '6' || g === 'VI';
  return false;
}

function getDefaultGraduationPath(
  level: SchoolLevel | string | undefined,
  existing?: GraduationPath
): GraduationPath {
  if (level === 'WUSTHA') {
    return existing === 'KE_ULYA' || existing === 'PINDAH' ? existing : 'KE_ULYA';
  }
  if (level === 'ULYA') {
    return existing === 'KHIDMAH' || existing === 'PINDAH' ? existing : 'KHIDMAH';
  }
  return existing || '';
}

function loadSavedUndoItems(year: string, grade: string): PromotionUndoEntry[] {
  if (!year || !grade) return [];
  try {
    const raw = localStorage.getItem(`${PROMO_UNDO_STORAGE_PREFIX}${year}::${grade}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PromotionUndoEntry[]) : [];
  } catch {
    return [];
  }
}

function saveUndoItems(year: string, grade: string, items: PromotionUndoEntry[]): void {
  if (!year || !grade) return;
  try {
    localStorage.setItem(`${PROMO_UNDO_STORAGE_PREFIX}${year}::${grade}`, JSON.stringify(items));
  } catch {
    // ignore storage quota errors
  }
}

function clearSavedUndoItems(year: string, grade: string): void {
  if (!year || !grade) return;
  try {
    localStorage.removeItem(`${PROMO_UNDO_STORAGE_PREFIX}${year}::${grade}`);
  } catch {
    // ignore
  }
}

const IJAZAH_PLACEHOLDER_TOKENS = [
  '{{DIPLOMA_NUMBER}}',
  '{{STATISTIC_NUMBER}}',
  '{{NPSN}}',
  '{{STUDENT_NAME}}',
  '{{TTL}}',
  '{{PARENT_NAME}}',
  '{{NIS}}',
  '{{NISN}}',
  '{{CITY}}',
  '{{LULUS_DATE}}',
  '{{SHEIKH_NAME}}',
  '{{PRINCIPAL_NAME}}',
];

export const AcademicYearsPage: React.FC<AcademicYearsPageProps> = ({
  db,
  user,
  workingYear,
  onWorkingYearChange,
  onRefresh,
  onToast,
}) => {
  const isArchiveYear = workingYear !== db.SETTINGS.ACTIVE_YEAR;
  const [activeTab, setActiveTab] = useState<'years' | 'promotion' | 'ijazah'>('years');
  const [promotionMode, setPromotionMode] = useState<'per-class' | 'per-student'>('per-class');
  const [classLevelFilter, setClassLevelFilter] = useState<'ALL' | SchoolLevel>('ALL');

  const [newYearName, setNewYearName] = useState('');
  const [newYearSem, setNewYearSem] = useState<1 | 2>(1);
  const [adding, setAdding] = useState(false);

  const [editingYearId, setEditingYearId] = useState<string | null>(null);
  const [editingYearName, setEditingYearName] = useState('');
  const [savingEditYear, setSavingEditYear] = useState(false);
  const [yearOrder, setYearOrder] = useState<SortDirection>('asc');
  const [promoSort, setPromoSort] = useState<SortState<PromoSortKey>>({
    key: 'className',
    direction: 'asc',
  });

  // ---------- Ijazah Tab State ----------
  const [ijazahScope, setIjazahScope] = useState<'LULUS' | 'ALL'>('LULUS');
  const [ijazahClassFilter, setIjazahClassFilter] = useState<string>('');
  const [ijazahSearch, setIjazahSearch] = useState<string>('');
  const [ijazahDateOverride, setIjazahDateOverride] = useState<string>('');
  const [diplomaEdits, setDiplomaEdits] = useState<Record<string, string>>({});
  const [selectedPrintIds, setSelectedPrintIds] = useState<Set<string>>(new Set());
  const [previewStudentId, setPreviewStudentId] = useState<string>('');
  const [ijazahConfig, setIjazahConfig] = useState<IjazahTemplateConfig>(() =>
    normalizeIjazahConfig(db.SETTINGS.IJAZAH_CONFIG, db.SETTINGS)
  );
  const [selectedFieldId, setSelectedFieldId] = useState<string>('val_name');
  const [previewScale, setPreviewScale] = useState<number>(0.72);
  const [savingDiplomas, setSavingDiplomas] = useState(false);
  const [savingLayout, setSavingLayout] = useState(false);
  const [printModeIds, setPrintModeIds] = useState<string[] | null>(null);

  useEffect(() => {
    setIjazahConfig(normalizeIjazahConfig(db.SETTINGS.IJAZAH_CONFIG, db.SETTINGS));
  }, [db.SETTINGS]);

  const sortedAcademicYears = useMemo(
    () => sortAcademicYearsAsc(db.ACADEMIC_YEARS),
    [db.ACADEMIC_YEARS]
  );

  const displayedAcademicYears = useMemo(
    () => (yearOrder === 'asc' ? sortedAcademicYears : [...sortedAcademicYears].reverse()),
    [sortedAcademicYears, yearOrder]
  );

  const classesInYear = useMemo(
    () => sortClasses(db.CLASSES.filter((c) => c.ACADEMIC_YEAR === workingYear)),
    [db.CLASSES, workingYear]
  );

  const [sourceClassId, setSourceClassId] = useState<string>('ALL');
  const [studentFilterQuery, setStudentFilterQuery] = useState<string>('');
  const [selectedStudentFilterId, setSelectedStudentFilterId] = useState<string>('');
  const [studentSearchOpen, setStudentSearchOpen] = useState<boolean>(false);
  const studentSearchRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (sourceClassId !== 'ALL' && !classesInYear.some((c) => c.CLASS_ID === sourceClassId)) {
      setSourceClassId('ALL');
    }
  }, [classesInYear, sourceClassId]);

  useEffect(() => {
    setSelectedStudentFilterId('');
    setStudentFilterQuery('');
  }, [workingYear, sourceClassId]);

  useEffect(() => {
    if (!studentSearchOpen) return;
    const onDocDown = (e: MouseEvent) => {
      if (studentSearchRef.current && !studentSearchRef.current.contains(e.target as Node)) {
        setStudentSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocDown);
    return () => document.removeEventListener('mousedown', onDocDown);
  }, [studentSearchOpen]);

  const higherTargetYears = useMemo(
    () => sortedAcademicYears.filter((y) => compareAcademicYears(y.YEAR_NAME, workingYear) > 0),
    [sortedAcademicYears, workingYear]
  );

  const [targetYear, setTargetYear] = useState<string>(higherTargetYears[0]?.YEAR_NAME || '');

  useEffect(() => {
    if (!higherTargetYears.some((y) => y.YEAR_NAME === targetYear)) {
      setTargetYear(higherTargetYears[0]?.YEAR_NAME || '');
    }
  }, [higherTargetYears, targetYear]);

  const targetClasses = useMemo(
    () => sortClasses(db.CLASSES.filter((c) => c.ACADEMIC_YEAR === targetYear)),
    [db.CLASSES, targetYear]
  );

  const targetGradeOptions = useMemo(() => {
    const map = new Map<string, typeof targetClasses>();
    targetClasses.forEach((c) => {
      const g = (c.GRADE || '').trim() || '-';
      const list = map.get(g) || [];
      list.push(c);
      map.set(g, list);
    });
    return Array.from(map.entries())
      .sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }))
      .map(([grade, classes]) => ({ grade, classes }));
  }, [targetClasses]);

  const [bulkTargetGrade, setBulkTargetGrade] = useState<string>('');

  useEffect(() => {
    setBulkTargetGrade('');
  }, [workingYear, targetYear, sourceClassId]);

  const sourceClasses = useMemo(
    () =>
      sourceClassId === 'ALL'
        ? classesInYear
        : classesInYear.filter((c) => c.CLASS_ID === sourceClassId),
    [classesInYear, sourceClassId]
  );

  const sourceClassLabel = useMemo(() => {
    if (sourceClassId === 'ALL') return 'Semua Kelas';
    return classesInYear.find((c) => c.CLASS_ID === sourceClassId)?.CLASS_NAME || '-';
  }, [classesInYear, sourceClassId]);

  const ulyaTargetClasses = useMemo(
    () => targetClasses.filter((c) => c.LEVEL === 'ULYA'),
    [targetClasses]
  );

  const studentRowsInSource = useMemo(() => {
    const classById = new Map(sourceClasses.map((c) => [c.CLASS_ID, c]));
    const resolved = resolveStudentsForYear(
      db.STUDENTS,
      db.ENROLLMENTS,
      workingYear,
      db.SETTINGS.ACTIVE_YEAR,
      2,
      db.CLASSES
    ).filter((s) => s.inWorkingYear);

    const rows: Array<{
      student: (typeof db.STUDENTS)[number];
      sourceClassId: string;
      sourceClassName: string;
      sourceClassLevel: SchoolLevel;
      sourceClassGrade: string;
    }> = [];

    resolved.forEach((s) => {
      const matchedClass = classById.get(s.CLASS_ID);
      if (matchedClass) {
        rows.push({
          student: s,
          sourceClassId: matchedClass.CLASS_ID,
          sourceClassName: matchedClass.CLASS_NAME,
          sourceClassLevel: matchedClass.LEVEL,
          sourceClassGrade: matchedClass.GRADE,
        });
      }
    });

    return rows.sort(
      (a, b) =>
        a.sourceClassName.localeCompare(b.sourceClassName, undefined, { numeric: true }) ||
        toProperCase(a.student.NAME).localeCompare(toProperCase(b.student.NAME), 'id', {
          sensitivity: 'base',
        })
    );
  }, [db.STUDENTS, db.ENROLLMENTS, db.CLASSES, sourceClasses, workingYear, db.SETTINGS.ACTIVE_YEAR]);

  const studentDropdownOptions = useMemo(() => {
    const q = studentFilterQuery.trim().toLowerCase();
    return [...studentRowsInSource]
      .sort((a, b) =>
        toProperCase(a.student.NAME).localeCompare(toProperCase(b.student.NAME), 'id', {
          sensitivity: 'base',
        })
      )
      .filter((r) =>
        q
          ? `${r.student.NAME} ${r.student.NIS} ${r.student.NISN} ${r.sourceClassName}`
              .toLowerCase()
              .includes(q)
          : true
      );
  }, [studentRowsInSource, studentFilterQuery]);

  const selectedFilterRow = useMemo(
    () =>
      selectedStudentFilterId
        ? studentRowsInSource.find((r) => r.student.STUDENT_ID === selectedStudentFilterId) || null
        : null,
    [studentRowsInSource, selectedStudentFilterId]
  );

  const displayedStudentRows = useMemo(() => {
    if (selectedStudentFilterId) {
      return studentRowsInSource.filter((r) => r.student.STUDENT_ID === selectedStudentFilterId);
    }
    const q = studentFilterQuery.trim().toLowerCase();
    if (!q) return studentRowsInSource;
    return studentRowsInSource.filter((r) =>
      `${r.student.NAME} ${r.student.NIS} ${r.student.NISN} ${r.sourceClassName}`
        .toLowerCase()
        .includes(q)
    );
  }, [studentRowsInSource, selectedStudentFilterId, studentFilterQuery]);

  const [decisions, setDecisions] = useState<Record<string, PromotionDecision>>({});
  const [classDecisions, setClassDecisions] = useState<Record<string, ClassPromotionDecision>>({});
  const [bulkStatusDate, setBulkStatusDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [bulkDiplomaPrefix, setBulkDiplomaPrefix] = useState<string>('');
  const [processing, setProcessing] = useState(false);
  const [processingClassId, setProcessingClassId] = useState<string | null>(null);
  const [undoing, setUndoing] = useState(false);
  const [undoConfirmScope, setUndoConfirmScope] = useState<UndoConfirmScope | null>(null);
  const [savedUndoItems, setSavedUndoItems] = useState<PromotionUndoEntry[]>(() =>
    loadSavedUndoItems(workingYear, `CLASS::${sourceClassId}`)
  );
  const [savedClassUndoItems, setSavedClassUndoItems] = useState<PromotionUndoEntry[]>(() =>
    loadSavedUndoItems(workingYear, PER_CLASS_UNDO_KEY)
  );

  useEffect(() => {
    setSavedUndoItems(loadSavedUndoItems(workingYear, `CLASS::${sourceClassId}`));
  }, [workingYear, sourceClassId]);

  useEffect(() => {
    setSavedClassUndoItems(loadSavedUndoItems(workingYear, PER_CLASS_UNDO_KEY));
  }, [workingYear]);

  const resolvedWorkingStudents = useMemo(
    () =>
      resolveStudentsForYear(
        db.STUDENTS,
        db.ENROLLMENTS,
        workingYear,
        db.SETTINGS.ACTIVE_YEAR,
        2,
        db.CLASSES
      ).filter((s) => s.inWorkingYear),
    [db.STUDENTS, db.ENROLLMENTS, db.CLASSES, workingYear, db.SETTINGS.ACTIVE_YEAR]
  );

  const classPromotionRows = useMemo(() => {
    const filteredClasses = sortClasses(
      classesInYear.filter((c) => classLevelFilter === 'ALL' || c.LEVEL === classLevelFilter)
    );

    return filteredClasses.map((cls) => {
      const studentsInClass = resolvedWorkingStudents
        .filter((s) => s.CLASS_ID === cls.CLASS_ID)
        .sort((a, b) => a.NAME.localeCompare(b.NAME));
      const activeStudents = studentsInClass.filter((s) => s.STATUS === 'AKTIF');
      const inactiveCount = studentsInClass.length - activeStudents.length;
      const enrollmentsInClass = db.ENROLLMENTS.filter(
        (e) => e.ACADEMIC_YEAR === workingYear && e.CLASS_ID === cls.CLASS_ID
      );
      const processedEnrollments = enrollmentsInClass.filter(
        (e) => e.PROMOTION_RESULT !== 'BELUM'
      );
      return {
        cls,
        studentsInClass,
        activeStudents,
        inactiveCount,
        enrollmentsInClass,
        processedEnrollments,
        lulusEligible: isLulusEligibleClass(cls.LEVEL, cls.GRADE),
      };
    });
  }, [classesInYear, classLevelFilter, resolvedWorkingStudents, db.ENROLLMENTS, workingYear]);

  const processedCountInYearClasses = useMemo(
    () => classPromotionRows.filter((r) => r.processedEnrollments.length > 0).length,
    [classPromotionRows]
  );

  useEffect(() => {
    const todayIso = normalizeDateToISO(db.SETTINGS.REPORT_DATE) || new Date().toISOString().slice(0, 10);
    const next: Record<string, ClassPromotionDecision> = {};
    classPromotionRows.forEach(({ cls, studentsInClass, activeStudents, processedEnrollments, lulusEligible }) => {
      const sampleEnr = processedEnrollments[0];
      const rawRes = sampleEnr?.PROMOTION_RESULT;
      const defaultRes: PromotionResult =
        rawRes && (rawRes !== 'LULUS' || lulusEligible)
          ? rawRes
          : lulusEligible
            ? 'LULUS'
            : 'NAIK';
      const gradPath: GraduationPath =
        defaultRes === 'LULUS'
          ? getDefaultGraduationPath(cls.LEVEL, sampleEnr?.GRADUATION_PATH)
          : '';
      const existingTargetId =
        sampleEnr?.NEXT_CLASS_ID && targetClasses.some((tc) => tc.CLASS_ID === sampleEnr.NEXT_CLASS_ID)
          ? sampleEnr.NEXT_CLASS_ID
          : '';
      const suggestedTargetId =
        existingTargetId ||
        (defaultRes === 'NAIK' || defaultRes === 'TINGGAL'
          ? suggestTargetClassForClass(cls, defaultRes, targetClasses)
          : '');
      const sampleStatusDate =
        studentsInClass.find((s) => normalizeDateToISO(s.STATUS_DATE))?.STATUS_DATE || todayIso;

      next[cls.CLASS_ID] = {
        selected: activeStudents.length > 0,
        result: defaultRes,
        graduationPath: gradPath,
        nextClassId: suggestedTargetId,
        statusDate: normalizeDateToISO(sampleStatusDate) || todayIso,
        diplomaPrefix: '',
      };
    });
    setClassDecisions(next);
  }, [classPromotionRows, targetClasses, db.SETTINGS.REPORT_DATE]);

  const processedCountInSource = useMemo(
    () =>
      displayedStudentRows.filter(({ student: s, sourceClassId: sCid }) => {
        const enr = db.ENROLLMENTS.find(
          (e) =>
            e.STUDENT_ID === s.STUDENT_ID &&
            e.ACADEMIC_YEAR === workingYear &&
            e.CLASS_ID === sCid
        );
        return Boolean(enr && enr.PROMOTION_RESULT !== 'BELUM');
      }).length,
    [displayedStudentRows, db.ENROLLMENTS, workingYear]
  );

  const suggestClassInGrade = (grade: string, sourceClassName: string): string => {
    if (!grade) return '';
    const classesInGrade = targetClasses.filter(
      (c) => ((c.GRADE || '').trim() || '-') === grade
    );
    if (classesInGrade.length === 0) return '';
    if (classesInGrade.length === 1) return classesInGrade[0].CLASS_ID;
    const sameSuffix = sourceClassName.replace(/^\S+\s*/, '').trim().toLowerCase();
    const suffixMatch = sameSuffix
      ? classesInGrade.find((c) => c.CLASS_NAME.toLowerCase().includes(sameSuffix))
      : undefined;
    return suffixMatch?.CLASS_ID || classesInGrade[0].CLASS_ID;
  };

  useEffect(() => {
    const next: Record<string, PromotionDecision> = {};
    studentRowsInSource.forEach(
      ({ student: s, sourceClassId: rowClassId, sourceClassLevel, sourceClassGrade }) => {
        const enr = db.ENROLLMENTS.find(
          (e) =>
            e.STUDENT_ID === s.STUDENT_ID &&
            e.ACADEMIC_YEAR === workingYear &&
            e.CLASS_ID === rowClassId
        );
        const eligibleLulus = isLulusEligibleClass(sourceClassLevel, sourceClassGrade);
        const rawRes: PromotionResult =
          enr?.PROMOTION_RESULT || (s.STATUS === 'NONAKTIF' ? 'BELUM' : 'NAIK');
        const res: PromotionResult = !eligibleLulus && rawRes === 'LULUS' ? 'NAIK' : rawRes;
        const existingClass = enr?.NEXT_CLASS_ID
          ? targetClasses.find((tc) => tc.CLASS_ID === enr.NEXT_CLASS_ID)
          : undefined;
        next[s.STUDENT_ID] = {
          result: res,
          graduationPath:
            res === 'LULUS' ? getDefaultGraduationPath(sourceClassLevel, enr?.GRADUATION_PATH) : '',
          targetGrade: existingClass ? (existingClass.GRADE || '').trim() || '-' : '',
          nextClassId: existingClass?.CLASS_ID || '',
          statusDate:
            res === 'LULUS' || res === 'PINDAH'
              ? normalizeDateToISO(s.STATUS_DATE) || ''
              : '',
          diplomaNumber: res === 'LULUS' ? enr?.DIPLOMA_NUMBER || '' : '',
        };
      }
    );
    setDecisions(next);
  }, [studentRowsInSource, db.ENROLLMENTS, workingYear, targetClasses]);

  const applyBulkTargetGrade = (selectedGrade: string) => {
    setBulkTargetGrade(selectedGrade);
    setDecisions((prev) => {
      const next = { ...prev };
      displayedStudentRows.forEach(({ student: s, sourceClassName }) => {
        const cur = next[s.STUDENT_ID];
        if (cur && (cur.result === 'NAIK' || cur.result === 'TINGGAL')) {
          next[s.STUDENT_ID] = {
            ...cur,
            targetGrade: selectedGrade,
            nextClassId: selectedGrade ? suggestClassInGrade(selectedGrade, sourceClassName) : '',
          };
        }
      });
      return next;
    });
  };

  const hasDateDecisions = useMemo(
    () =>
      displayedStudentRows.some(({ student: s }) => {
        const res = decisions[s.STUDENT_ID]?.result;
        return res === 'LULUS' || res === 'PINDAH';
      }),
    [displayedStudentRows, decisions]
  );

  const hasLulusDecisions = useMemo(
    () =>
      displayedStudentRows.some(({ student: s }) => {
        const res = decisions[s.STUDENT_ID]?.result;
        return res === 'LULUS';
      }),
    [displayedStudentRows, decisions]
  );

  const applyBulkDateToSelected = () => {
    const iso = normalizeDateToISO(bulkStatusDate);
    if (!iso) {
      onToast('error', 'Masukkan tanggal massal yang valid (dd/mm/yyyy).');
      return;
    }
    setDecisions((prev) => {
      const next = { ...prev };
      displayedStudentRows.forEach(({ student: s }) => {
        const cur = next[s.STUDENT_ID];
        if (cur && (cur.result === 'LULUS' || cur.result === 'PINDAH')) {
          next[s.STUDENT_ID] = { ...cur, statusDate: iso };
        }
      });
      return next;
    });
    onToast('info', 'Tanggal lulus/pindah diterapkan ke semua siswa terpilih.');
  };

  const applyBulkDiplomaNumbers = () => {
    const prefix = bulkDiplomaPrefix.trim();
    if (!prefix) {
      onToast('error', 'Masukkan awalan No. Ijazah terlebih dahulu (contoh: SPM-2026-).');
      return;
    }
    let seq = 1;
    setDecisions((prev) => {
      const next = { ...prev };
      displayedStudentRows.forEach(({ student: s }) => {
        const cur = next[s.STUDENT_ID];
        if (cur && cur.result === 'LULUS') {
          next[s.STUDENT_ID] = {
            ...cur,
            diplomaNumber: `${prefix}${String(seq).padStart(3, '0')}`,
          };
          seq++;
        }
      });
      return next;
    });
    onToast('info', `Nomor ijazah otomatis diterapkan ke ${seq - 1} siswa LULUS.`);
  };

  const handleAddYear = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newYearName.trim()) return;
    setAdding(true);
    try {
      await apiFetch('/api/academic-years', {
        method: 'POST',
        body: JSON.stringify({ YEAR_NAME: newYearName.trim(), ACTIVE_SEMESTER: newYearSem }),
      });
      setNewYearName('');
      await onRefresh();
      onToast('success', 'Tahun ajaran baru ditambahkan.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal menambah tahun ajaran');
    } finally {
      setAdding(false);
    }
  };

  const handleSaveEditYear = async (yearId: string, oldYearName: string) => {
    const trimmed = editingYearName.trim();
    if (!trimmed) {
      onToast('error', 'Nama tahun ajaran tidak boleh kosong.');
      return;
    }
    setSavingEditYear(true);
    try {
      await apiFetch(`/api/academic-years/${yearId}`, {
        method: 'PUT',
        body: JSON.stringify({ YEAR_NAME: trimmed }),
      });
      if (oldYearName === workingYear && onWorkingYearChange) {
        onWorkingYearChange(trimmed);
      }
      setEditingYearId(null);
      setEditingYearName('');
      await onRefresh();
      onToast('success', `Tahun ajaran berhasil diperbarui menjadi ${trimmed}.`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal mengubah tahun ajaran');
    } finally {
      setSavingEditYear(false);
    }
  };

  const handleActivateYear = async (yearId: string, sem: 1 | 2) => {
    try {
      await apiFetch('/api/academic-years/activate', {
        method: 'POST',
        body: JSON.stringify({ yearId, activeSemester: sem }),
      });
      await onRefresh();
      onToast('success', `Tahun ajaran & Semester ${sem} diaktifkan.`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal mengaktifkan tahun ajaran');
    }
  };

  const handleProcessPromotion = async () => {
    if (isArchiveYear) {
      onToast('error', `Tahun ajaran ${workingYear} berstatus arsip (hanya lihat).`);
      return;
    }
    if (displayedStudentRows.length === 0) return;

    const needsHigherTarget = displayedStudentRows.some(({ student: s }) => {
      const dec = decisions[s.STUDENT_ID];
      return (
        dec?.result === 'NAIK' ||
        dec?.result === 'TINGGAL' ||
        (dec?.result === 'LULUS' && dec.graduationPath === 'KE_ULYA' && Boolean(dec.nextClassId))
      );
    });

    if (needsHigherTarget && (!targetYear || compareAcademicYears(targetYear, workingYear) <= 0)) {
      onToast(
        'error',
        `Tahun ajaran tujuan harus lebih tinggi dari tahun ajaran asal (${workingYear}). Tambahkan tahun ajaran baru terlebih dahulu.`
      );
      return;
    }

    for (const { student: s, sourceClassLevel, sourceClassGrade } of displayedStudentRows) {
      const dec = decisions[s.STUDENT_ID];
      if (!dec) continue;
      if (dec.result === 'NAIK' || dec.result === 'TINGGAL') {
        if (!dec.targetGrade || !dec.nextClassId) {
          onToast(
            'error',
            `Harap pilih Tingkat Tujuan dan Nama Kelas untuk siswa ${toProperCase(s.NAME)}.`
          );
          return;
        }
      }
      if (dec.result === 'LULUS') {
        if (!isLulusEligibleClass(sourceClassLevel, sourceClassGrade)) {
          onToast(
            'error',
            `LULUS hanya 3 WUSTHA dan  6 ULYA (${toProperCase(s.NAME)}).`
          );
          return;
        }
        if (sourceClassLevel === 'WUSTHA' && dec.graduationPath !== 'KE_ULYA' && dec.graduationPath !== 'PINDAH') {
          onToast(
            'error',
            `Pilih lanjutan kelulusan (Ke Jenjang Ulya atau Pindah Sekolah) untuk siswa ${toProperCase(s.NAME)}.`
          );
          return;
        }
        if (sourceClassLevel === 'ULYA' && dec.graduationPath !== 'KHIDMAH' && dec.graduationPath !== 'PINDAH') {
          onToast(
            'error',
            `Pilih lanjutan kelulusan (Khidmah atau Pindah) untuk siswa ${toProperCase(s.NAME)}.`
          );
          return;
        }
      }
      if (dec.result === 'LULUS' || dec.result === 'PINDAH') {
        if (!normalizeDateToISO(dec.statusDate)) {
          onToast(
            'error',
            `Harap masukkan tanggal ${dec.result === 'LULUS' ? 'kelulusan' : 'pindah'} untuk siswa ${toProperCase(s.NAME)}.`
          );
          return;
        }
      }
    }

    setProcessing(true);
    try {
      const items = displayedStudentRows.map(({ student: s, sourceClassId: rowClassId }) => {
        const dec = decisions[s.STUDENT_ID] || {
          result: 'NAIK' as PromotionResult,
          graduationPath: '' as GraduationPath,
          targetGrade: '',
          nextClassId: '',
          statusDate: '',
          diplomaNumber: '',
        };
        const keepsNextClass =
          dec.result === 'NAIK' ||
          dec.result === 'TINGGAL' ||
          (dec.result === 'LULUS' && dec.graduationPath === 'KE_ULYA' && Boolean(dec.nextClassId));
        return {
          studentId: s.STUDENT_ID,
          sourceClassId: rowClassId,
          result: dec.result,
          graduationPath: dec.result === 'LULUS' ? dec.graduationPath : ('' as GraduationPath),
          nextClassId: keepsNextClass ? dec.nextClassId || '' : '',
          nextAcademicYear: keepsNextClass ? targetYear : '',
          statusDate:
            dec.result === 'LULUS' || dec.result === 'PINDAH'
              ? normalizeDateToISO(dec.statusDate)
              : undefined,
          diplomaNumber: dec.result === 'LULUS' ? dec.diplomaNumber.trim() : '',
        };
      });
      const res = await apiFetch<{ processed: number; undoItems?: PromotionUndoEntry[] }>(
        '/api/promotions/process',
        {
          method: 'POST',
          body: JSON.stringify({ academicYear: workingYear, items }),
        }
      );
      if (Array.isArray(res.undoItems) && res.undoItems.length > 0) {
        saveUndoItems(workingYear, `CLASS::${sourceClassId}`, res.undoItems);
        setSavedUndoItems(res.undoItems);
      }
      await onRefresh();
      onToast(
        'success',
        `Berhasil memproses kenaikan/kelulusan ${res.processed} siswa. Gunakan tombol Undo jika ada kesalahan.`
      );
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal memproses kenaikan kelas');
    } finally {
      setProcessing(false);
    }
  };

  const handleProcessClassRows = async (targetClassIds?: string[]) => {
    if (isArchiveYear) {
      onToast('error', `Tahun ajaran ${workingYear} berstatus arsip (hanya lihat).`);
      return;
    }
    const rowsToProcess = classPromotionRows.filter((row) => {
      if (targetClassIds && targetClassIds.length > 0) {
        return targetClassIds.includes(row.cls.CLASS_ID);
      }
      return Boolean(classDecisions[row.cls.CLASS_ID]?.selected);
    });

    if (rowsToProcess.length === 0) {
      onToast('info', 'Centang minimal 1 kelas yang memiliki siswa aktif untuk diproses.');
      return;
    }

    const nonEmptyRows = rowsToProcess.filter((r) => r.activeStudents.length > 0);
    if (nonEmptyRows.length === 0) {
      onToast('info', 'Kelas yang dipilih belum memiliki siswa berstatus AKTIF.');
      return;
    }

    for (const row of nonEmptyRows) {
      const dec = classDecisions[row.cls.CLASS_ID];
      if (!dec) continue;

      const needsTargetClass =
        dec.result === 'NAIK' ||
        dec.result === 'TINGGAL' ||
        (dec.result === 'LULUS' && dec.graduationPath === 'KE_ULYA' && Boolean(dec.nextClassId));

      if (needsTargetClass && (!targetYear || compareAcademicYears(targetYear, workingYear) <= 0)) {
        onToast(
          'error',
          `Tahun ajaran tujuan harus lebih tinggi dari ${workingYear} untuk memproses kelas ${row.cls.CLASS_NAME}.`
        );
        return;
      }

      if (dec.result === 'NAIK' || dec.result === 'TINGGAL') {
        if (!dec.nextClassId) {
          onToast(
            'error',
            `Harap pilih Kelas Tujuan untuk kelas ${row.cls.CLASS_NAME}.`
          );
          return;
        }
      }

      if (dec.result === 'LULUS') {
        if (!row.lulusEligible) {
          onToast(
            'error',
            `LULUS hanya berlaku untuk Tingkat 3 WUSTHA dan Tingkat 6 ULYA (${row.cls.CLASS_NAME}).`
          );
          return;
        }
        if (row.cls.LEVEL === 'WUSTHA' && dec.graduationPath !== 'KE_ULYA' && dec.graduationPath !== 'PINDAH') {
          onToast('error', `Pilih lanjutan kelulusan untuk kelas ${row.cls.CLASS_NAME}.`);
          return;
        }
        if (row.cls.LEVEL === 'ULYA' && dec.graduationPath !== 'KHIDMAH' && dec.graduationPath !== 'PINDAH') {
          onToast('error', `Pilih lanjutan kelulusan untuk kelas ${row.cls.CLASS_NAME}.`);
          return;
        }
        if (!normalizeDateToISO(dec.statusDate)) {
          onToast('error', `Harap isi tanggal kelulusan untuk kelas ${row.cls.CLASS_NAME}.`);
          return;
        }
      }
    }

    const items: Array<{
      studentId: string;
      sourceClassId: string;
      result: PromotionResult;
      graduationPath: GraduationPath;
      nextClassId: string;
      nextAcademicYear: string;
      statusDate?: string;
      diplomaNumber?: string;
    }> = [];

    for (const row of nonEmptyRows) {
      const dec = classDecisions[row.cls.CLASS_ID];
      if (!dec) continue;
      const keepsNextClass =
        dec.result === 'NAIK' ||
        dec.result === 'TINGGAL' ||
        (dec.result === 'LULUS' && dec.graduationPath === 'KE_ULYA' && Boolean(dec.nextClassId));
      const prefix = dec.diplomaPrefix.trim();
      row.activeStudents.forEach((stu, idx) => {
        items.push({
          studentId: stu.STUDENT_ID,
          sourceClassId: row.cls.CLASS_ID,
          result: dec.result,
          graduationPath: dec.result === 'LULUS' ? dec.graduationPath : '',
          nextClassId: keepsNextClass ? dec.nextClassId : '',
          nextAcademicYear: keepsNextClass ? targetYear : '',
          statusDate: dec.result === 'LULUS' ? normalizeDateToISO(dec.statusDate) : undefined,
          diplomaNumber:
            dec.result === 'LULUS' && prefix
              ? `${prefix}${String(idx + 1).padStart(3, '0')}`
              : undefined,
        });
      });
    }

    if (items.length === 0) return;

    const singleId = targetClassIds && targetClassIds.length === 1 ? targetClassIds[0] : null;
    if (singleId) setProcessingClassId(singleId);
    setProcessing(true);
    try {
      const res = await apiFetch<{ processed: number; undoItems?: PromotionUndoEntry[] }>(
        '/api/promotions/process',
        {
          method: 'POST',
          body: JSON.stringify({ academicYear: workingYear, items }),
        }
      );
      if (Array.isArray(res.undoItems) && res.undoItems.length > 0) {
        saveUndoItems(workingYear, PER_CLASS_UNDO_KEY, res.undoItems);
        setSavedClassUndoItems(res.undoItems);
      }
      await onRefresh();
      onToast(
        'success',
        `Berhasil memproses ${res.processed} siswa dari ${nonEmptyRows.length} kelas.`
      );
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal memproses kenaikan per kelas');
    } finally {
      setProcessing(false);
      setProcessingClassId(null);
    }
  };

  const applyBulkDateToLulusClasses = () => {
    const iso = normalizeDateToISO(bulkStatusDate);
    if (!iso) {
      onToast('error', 'Masukkan tanggal yang valid (dd/mm/yyyy).');
      return;
    }
    setClassDecisions((prev) => {
      const next = { ...prev };
      classPromotionRows.forEach(({ cls }) => {
        const cur = next[cls.CLASS_ID];
        if (cur && cur.result === 'LULUS') {
          next[cls.CLASS_ID] = { ...cur, statusDate: iso };
        }
      });
      return next;
    });
    onToast('info', 'Tanggal kelulusan diterapkan ke semua kelas LULUS.');
  };

  const handleUndoPromotion = async () => {
    const scope = undoConfirmScope;
    setUndoConfirmScope(null);
    if (!scope || isArchiveYear) return;

    setUndoing(true);
    try {
      let bodyPayload: {
        academicYear: string;
        studentIds?: string[];
        sourceClassIds?: string[];
        undoItems?: PromotionUndoEntry[];
      };

      if (scope.mode === 'per-class-batch') {
        bodyPayload = {
          academicYear: workingYear,
          sourceClassIds: classPromotionRows.map((r) => r.cls.CLASS_ID),
          undoItems: savedClassUndoItems.length > 0 ? savedClassUndoItems : undefined,
        };
      } else if (scope.mode === 'single-class') {
        bodyPayload = {
          academicYear: workingYear,
          sourceClassIds: [scope.classId],
        };
      } else {
        bodyPayload = {
          academicYear: workingYear,
          studentIds: displayedStudentRows.map((r) => r.student.STUDENT_ID),
          sourceClassIds: Array.from(new Set(displayedStudentRows.map((r) => r.sourceClassId))),
          undoItems:
            !selectedStudentFilterId && !studentFilterQuery.trim() && savedUndoItems.length > 0
              ? savedUndoItems
              : undefined,
        };
      }

      const res = await apiFetch<{ reverted: number }>('/api/promotions/undo', {
        method: 'POST',
        body: JSON.stringify(bodyPayload),
      });

      if (scope.mode === 'per-class-batch') {
        clearSavedUndoItems(workingYear, PER_CLASS_UNDO_KEY);
        setSavedClassUndoItems([]);
      } else if (scope.mode === 'grade') {
        clearSavedUndoItems(workingYear, `CLASS::${sourceClassId}`);
        setSavedUndoItems([]);
      }

      await onRefresh();
      onToast(
        'success',
        res.reverted > 0
          ? `Berhasil membatalkan proses kenaikan/kelulusan untuk ${res.reverted} siswa.`
          : 'Tidak ada data proses kenaikan/kelulusan yang perlu dibatalkan.'
      );
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal membatalkan proses kenaikan kelas');
    } finally {
      setUndoing(false);
    }
  };

  const semesterMetricsByStudent = useMemo(() => {
    const roundingMode = db.SETTINGS.SCORE_ROUNDING || 'DECIMAL';
    const subjectsByLevel = new Map<string, Set<string>>();
    (['WUSTHA', 'ULYA', "'ALY"] as SchoolLevel[]).forEach((lvl) => {
      subjectsByLevel.set(
        lvl,
        new Set(
          db.SUBJECTS.filter(
            (sub) =>
              sub.ACTIVE &&
              sub.LEVEL.split(',')
                .map((x) => x.trim())
                .includes(lvl)
          ).map((sub) => sub.SUBJECT_ID)
        )
      );
    });

    const recapExact = new Map<string, { avg: number; pred: string }>();
    const recapByStudentSem = new Map<string, { avg: number; pred: string }>();
    db.RECAP.filter((r) => r.ACADEMIC_YEAR === workingYear).forEach((r) => {
      recapExact.set(`${r.SEMESTER}::${r.CLASS_ID}::${r.STUDENT_ID}`, {
        avg: r.AVERAGE_SCORE,
        pred: r.PREDICATE,
      });
      recapByStudentSem.set(`${r.SEMESTER}::${r.STUDENT_ID}`, {
        avg: r.AVERAGE_SCORE,
        pred: r.PREDICATE,
      });
    });

    const computeSem = (
      student: Student,
      classId: string,
      level: SchoolLevel,
      sem: 1 | 2
    ): { avg: number | null; predArab: string; predIndo: string } => {
      const levelSubIds = subjectsByLevel.get(level) || new Set<string>();
      const validScores = db.SCORES.filter(
        (sc) =>
          sc.STUDENT_ID === student.STUDENT_ID &&
          sc.ACADEMIC_YEAR === workingYear &&
          sc.SEMESTER === sem &&
          sc.FINAL_SCORE !== null &&
          (levelSubIds.size === 0 || levelSubIds.has(sc.SUBJECT_ID))
      );

      let avg: number | null = null;
      if (validScores.length > 0) {
        const total = applyScoreRounding(
          validScores.reduce((acc, sc) => acc + (sc.FINAL_SCORE ?? 0), 0),
          roundingMode
        );
        avg = applyScoreRounding(total / validScores.length, roundingMode);
      } else {
        const fallback =
          recapExact.get(`${sem}::${classId}::${student.STUDENT_ID}`) ||
          recapByStudentSem.get(`${sem}::${student.STUDENT_ID}`);
        if (fallback && fallback.avg > 0) {
          avg = applyScoreRounding(fallback.avg, roundingMode);
        }
      }

      if (avg === null || avg <= 0) {
        return { avg: null, predArab: '', predIndo: '' };
      }

      const cat = getGradeCategory(avg, db.SETTINGS.GRADE_CATEGORIES, student.GENDER);
      return {
        avg,
        predArab: cat?.labelArab || '',
        predIndo: cat?.labelIndo || '',
      };
    };

    const result = new Map<
      string,
      {
        sem1: { avg: number | null; predArab: string; predIndo: string };
        sem2: { avg: number | null; predArab: string; predIndo: string };
      }
    >();

    studentRowsInSource.forEach(({ student, sourceClassId: cid, sourceClassLevel }) => {
      result.set(student.STUDENT_ID, {
        sem1: computeSem(student, cid, sourceClassLevel, 1),
        sem2: computeSem(student, cid, sourceClassLevel, 2),
      });
    });

    return result;
  }, [
    db.SCORES,
    db.SUBJECTS,
    db.RECAP,
    db.SETTINGS.SCORE_ROUNDING,
    db.SETTINGS.GRADE_CATEGORIES,
    workingYear,
    studentRowsInSource,
  ]);

  const sortedPromotionRows = useMemo(() => {
    const targetClassMap = new Map(targetClasses.map((c) => [c.CLASS_ID, c.CLASS_NAME]));
    return sortRows(displayedStudentRows, promoSort, {
      name: (r) => toProperCase(r.student.NAME),
      className: (r) =>
        `${getClassSortKey({
          LEVEL: r.sourceClassLevel,
          GRADE: r.sourceClassGrade,
          CLASS_NAME: r.sourceClassName,
        })} ${toProperCase(r.student.NAME)}`,
      avg1: (r) => semesterMetricsByStudent.get(r.student.STUDENT_ID)?.sem1.avg ?? null,
      pred1: (r) => semesterMetricsByStudent.get(r.student.STUDENT_ID)?.sem1.predArab || '',
      avg2: (r) => semesterMetricsByStudent.get(r.student.STUDENT_ID)?.sem2.avg ?? null,
      pred2: (r) => semesterMetricsByStudent.get(r.student.STUDENT_ID)?.sem2.predArab || '',
      result: (r) =>
        decisions[r.student.STUDENT_ID]?.result ||
        (r.student.STATUS === 'NONAKTIF' ? 'BELUM' : 'NAIK'),
      status: (r) => {
        const dec = decisions[r.student.STUDENT_ID];
        const res = dec?.result || (r.student.STATUS === 'NONAKTIF' ? 'BELUM' : 'NAIK');
        const isInactive =
          res === 'PINDAH' ||
          (res === 'LULUS' && dec?.graduationPath === 'PINDAH') ||
          (res === 'BELUM' && r.student.STATUS === 'NONAKTIF');
        return isInactive ? 0 : 1;
      },
      target: (r) => {
        const dec = decisions[r.student.STUDENT_ID];
        if (!dec) return '';
        if (dec.result === 'LULUS' || dec.result === 'PINDAH') {
          return normalizeDateToISO(dec.statusDate) || '';
        }
        return targetClassMap.get(dec.nextClassId) || dec.targetGrade || '';
      },
      diploma: (r) => decisions[r.student.STUDENT_ID]?.diplomaNumber || '',
    });
  }, [displayedStudentRows, promoSort, semesterMetricsByStudent, decisions, targetClasses]);

  // ---------- Ijazah Candidate Students ----------
  const ijazahCandidates = useMemo(() => {
    const resolved = resolveStudentsForYear(
      db.STUDENTS,
      db.ENROLLMENTS,
      workingYear,
      db.SETTINGS.ACTIVE_YEAR,
      2,
      db.CLASSES
    ).filter((s) => s.inWorkingYear);

    const enrByStudent = new Map(
      db.ENROLLMENTS.filter((e) => e.ACADEMIC_YEAR === workingYear).map((e) => [e.STUDENT_ID, e])
    );
    const classById = new Map(db.CLASSES.map((c) => [c.CLASS_ID, c.CLASS_NAME]));

    return resolved
      .map((stu) => {
        const enr = enrByStudent.get(stu.STUDENT_ID);
        return {
          student: stu,
          enrollment: enr,
          className: classById.get(stu.CLASS_ID) || '-',
        };
      })
      .filter((row) => {
        if (ijazahScope === 'LULUS' && row.enrollment?.PROMOTION_RESULT !== 'LULUS') {
          return false;
        }
        if (ijazahClassFilter && row.student.CLASS_ID !== ijazahClassFilter) {
          return false;
        }
        if (ijazahSearch.trim()) {
          const q = ijazahSearch.trim().toLowerCase();
          const text = `${row.student.NAME} ${row.student.NIS} ${row.student.NISN} ${row.className} ${row.enrollment?.DIPLOMA_NUMBER || ''}`.toLowerCase();
          if (!text.includes(q)) return false;
        }
        return true;
      })
      .sort(
        (a, b) =>
          a.className.localeCompare(b.className, undefined, { numeric: true }) ||
          a.student.NAME.localeCompare(b.student.NAME)
      );
  }, [
    db.STUDENTS,
    db.ENROLLMENTS,
    db.CLASSES,
    db.SETTINGS.ACTIVE_YEAR,
    workingYear,
    ijazahScope,
    ijazahClassFilter,
    ijazahSearch,
  ]);

  useEffect(() => {
    const nextMap: Record<string, string> = {};
    db.ENROLLMENTS.filter((e) => e.ACADEMIC_YEAR === workingYear).forEach((e) => {
      nextMap[e.STUDENT_ID] = e.DIPLOMA_NUMBER || '';
    });
    setDiplomaEdits(nextMap);
  }, [db.ENROLLMENTS, workingYear]);

  useEffect(() => {
    if (
      ijazahCandidates.length > 0 &&
      !ijazahCandidates.some((c) => c.student.STUDENT_ID === previewStudentId)
    ) {
      setPreviewStudentId(ijazahCandidates[0].student.STUDENT_ID);
    } else if (ijazahCandidates.length === 0 && previewStudentId) {
      setPreviewStudentId('');
    }
  }, [ijazahCandidates, previewStudentId]);

  const sampleFallbackStudent: Student = useMemo(
    () => ({
      STUDENT_ID: 'PREVIEW-SAMPLE',
      NIS: '2026001',
      NISN: '0098765401',
      NIK: '',
      KK_NUMBER: '',
      NAME: 'Ahmad Fauzan Hakim',
      FATHER_NAME: 'H. Abdullah Hakim',
      MOTHER_NAME: 'Hj. Siti Aminah',
      GENDER: 'L',
      BIRTH_PLACE: 'Kebumen',
      BIRTH_DATE: '2010-05-15',
      RELIGION: 'Islam',
      CLASS_ID: '',
      ADDRESS: '',
      RT_RW: '',
      VILLAGE: '',
      DISTRICT: '',
      REGENCY: '',
      PROVINCE: '',
      KEDATANGAN: '',
      PARENT_NAME: 'H. Abdullah Hakim',
      WALI_MODE: 'AYAH',
      WALI_NAME: 'H. Abdullah Hakim',
      WALI_RELATION: '',
      WALI_ADDRESS: '',
      PHOTO: '',
      PHONE: '',
      STATUS: 'NONAKTIF',
      STATUS_DATE: ijazahDateOverride || db.SETTINGS.REPORT_DATE || new Date().toISOString().slice(0, 10),
    }),
    [db.SETTINGS.REPORT_DATE, ijazahDateOverride]
  );

  const previewIndex = ijazahCandidates.findIndex(
    (c) => c.student.STUDENT_ID === previewStudentId
  );
  const activeCandidate = previewIndex >= 0 ? ijazahCandidates[previewIndex] : undefined;
  const previewStudent = activeCandidate?.student || sampleFallbackStudent;
  const previewEnrollment = activeCandidate
    ? {
        ...(activeCandidate.enrollment || {
          STUDENT_ID: activeCandidate.student.STUDENT_ID,
          CLASS_ID: activeCandidate.student.CLASS_ID,
          ACADEMIC_YEAR: workingYear,
          STATUS: activeCandidate.student.STATUS,
          PROMOTION_RESULT: 'LULUS' as PromotionResult,
          NEXT_CLASS_ID: '',
          NEXT_ACADEMIC_YEAR: '',
        }),
        DIPLOMA_NUMBER:
          diplomaEdits[activeCandidate.student.STUDENT_ID] ??
          activeCandidate.enrollment?.DIPLOMA_NUMBER ??
          '',
      }
    : {
        STUDENT_ID: sampleFallbackStudent.STUDENT_ID,
        CLASS_ID: '',
        ACADEMIC_YEAR: workingYear,
        STATUS: 'NONAKTIF' as const,
        PROMOTION_RESULT: 'LULUS' as const,
        NEXT_CLASS_ID: '',
        NEXT_ACADEMIC_YEAR: '',
        DIPLOMA_NUMBER: 'SPM/2026/001',
      };

  const activeField: IjazahFieldConfig | undefined =
    (selectedFieldId && ijazahConfig.fields[selectedFieldId]) || ijazahConfig.fields.val_name;

  const updateFieldConfig = (fieldId: string, patch: Partial<IjazahFieldConfig>) => {
    setIjazahConfig((prev) => {
      const target = prev.fields[fieldId];
      if (!target) return prev;
      return {
        ...prev,
        fields: {
          ...prev.fields,
          [fieldId]: {
            ...target,
            ...patch,
          },
        },
      };
    });
  };

  const nudgeAllFields = (dxMm: number, dyMm: number) => {
    setIjazahConfig((prev) => {
      const nextFields: Record<string, IjazahFieldConfig> = {};
      for (const [k, f] of Object.entries(prev.fields)) {
        nextFields[k] = {
          ...f,
          xMm: Math.round(Math.max(0, Math.min(200, f.xMm + dxMm)) * 2) / 2,
          yMm: Math.round(Math.max(0, Math.min(290, f.yMm + dyMm)) * 2) / 2,
        };
      }
      return {
        ...prev,
        emblemYMm: Math.round(Math.max(5, Math.min(250, prev.emblemYMm + dyMm)) * 2) / 2,
        photoBoxXMm: Math.round(Math.max(5, Math.min(180, prev.photoBoxXMm + dxMm)) * 2) / 2,
        photoBoxYMm: Math.round(Math.max(5, Math.min(255, prev.photoBoxYMm + dyMm)) * 2) / 2,
        fields: nextFields,
      };
    });
  };

  const handleSaveDiplomas = async () => {
    if (isArchiveYear) {
      onToast('error', `Tahun ajaran ${workingYear} berstatus arsip (hanya lihat).`);
      return;
    }
    if (ijazahCandidates.length === 0) {
      onToast('info', 'Tidak ada siswa pada daftar untuk disimpan.');
      return;
    }
    setSavingDiplomas(true);
    try {
      const items = ijazahCandidates.map((c) => ({
        studentId: c.student.STUDENT_ID,
        classId: c.student.CLASS_ID,
        diplomaNumber: (diplomaEdits[c.student.STUDENT_ID] ?? '').trim(),
        lulusDate: normalizeDateToISO(ijazahDateOverride) || undefined,
      }));
      const res = await apiFetch<{ updated: number }>('/api/diplomas/save', {
        method: 'POST',
        body: JSON.stringify({ academicYear: workingYear, items }),
      });
      await onRefresh();
      onToast('success', `No. Ijazah ${res.updated} siswa berhasil disimpan.`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal menyimpan No. Ijazah');
    } finally {
      setSavingDiplomas(false);
    }
  };

  const handleSaveIjazahLayout = async () => {
    if (user.ROLE !== 'ADMIN') {
      onToast(
        'info',
        'Pengaturan tata letak aktif untuk sesi cetak ini. Hanya Admin yang dapat menyimpan sebagai default sekolah.'
      );
      return;
    }
    setSavingLayout(true);
    try {
      await apiFetch('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({
          IJAZAH_CONFIG: ijazahConfig,
        }),
      });
      await onRefresh();
      onToast('success', 'Tata letak & jenis font Ijazah berhasil disimpan ke Pengaturan Sekolah.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal menyimpan tata letak Ijazah');
    } finally {
      setSavingLayout(false);
    }
  };

  const triggerPrintIjazah = (ids: string[]) => {
    if (ids.length === 0) {
      onToast('info', 'Pilih minimal 1 siswa (atau klik tombol cetak siswa saat pratinjau) untuk mencetak.');
      return;
    }
    setPrintModeIds(ids);
    setTimeout(() => {
      window.print();
    }, 150);
  };

  useEffect(() => {
    const onAfterPrint = () => {
      setPrintModeIds(null);
    };
    window.addEventListener('afterprint', onAfterPrint);
    return () => window.removeEventListener('afterprint', onAfterPrint);
  }, []);

  const allSelectedChecked =
    ijazahCandidates.length > 0 &&
    ijazahCandidates.every((c) => selectedPrintIds.has(c.student.STUDENT_ID));

  const toggleSelectAllIjazah = () => {
    if (allSelectedChecked) {
      setSelectedPrintIds(new Set());
    } else {
      setSelectedPrintIds(new Set(ijazahCandidates.map((c) => c.student.STUDENT_ID)));
    }
  };

  const printItems = useMemo(() => {
    if (!printModeIds || printModeIds.length === 0) return [];
    const byId = new Map(ijazahCandidates.map((c) => [c.student.STUDENT_ID, c]));
    return printModeIds
      .map((id) => byId.get(id))
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
  }, [printModeIds, ijazahCandidates]);

  return (
    <div className="space-y-5">
      {activeTab === 'ijazah' && (
        <style>{`@media print { @page { size: A4 portrait; margin: 0mm; } }`}</style>
      )}

      {/* Tabs Navigation */}
      <DynamicTabs
        layoutId="academic-years-tabs"
        className="no-print"
        value={activeTab}
        onChange={setActiveTab}
        tabs={[
          { id: 'years', label: 'Kelola Tahun Ajaran', icon: <Calendar className="h-4 w-4" /> },
          { id: 'promotion', label: 'Proses Kenaikan Kelas', icon: <ArrowRightCircle className="h-4 w-4" /> },
          { id: 'ijazah', label: 'Ijazah', icon: <Award className="h-4 w-4" /> },
        ]}
      />

      {/* TAB 1: Kelola Tahun Ajaran */}
      <TabContentReveal activeKey={activeTab}>
      {activeTab === 'years' && (
        <div className="no-print grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="rounded-2xl border border-[#e6dcc6] bg-[#fdfaf3] p-5 lg:col-span-7">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900">
                Daftar Tahun Ajaran ({yearOrder === 'asc' ? 'Terendah → Tertinggi' : 'Tertinggi → Terendah'})
              </h2>
              <button
                type="button"
                onClick={() => setYearOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'))}
                className="inline-flex items-center gap-1 rounded-lg border border-[#d9ceb4] bg-white px-2.5 py-1 text-xs font-semibold text-[#064e3b] hover:bg-[#f6f2e8]"
              >
                {yearOrder === 'asc' ? (
                  <ArrowUp className="h-3.5 w-3.5" />
                ) : (
                  <ArrowDown className="h-3.5 w-3.5" />
                )}
                <span>{yearOrder === 'asc' ? 'Asc' : 'Desc'}</span>
              </button>
            </div>
            <div className="divide-y divide-[#e6dcc6]/70">
              {displayedAcademicYears.map((yr) => {
                const isEditing = editingYearId === yr.YEAR_ID;
                return (
                  <div
                    key={yr.YEAR_ID}
                    className="flex flex-wrap items-center justify-between gap-3 py-3"
                  >
                    <div className="min-w-0 flex-1">
                      {isEditing ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            value={editingYearName}
                            onChange={(e) => setEditingYearName(e.target.value)}
                            placeholder="Contoh: 2026/2027"
                            autoFocus
                            className="w-40 rounded-lg border border-[#064e3b] bg-white px-2.5 py-1 font-mono text-sm font-bold text-slate-900 focus:outline-none"
                          />
                          <button
                            type="button"
                            disabled={savingEditYear}
                            onClick={() => handleSaveEditYear(yr.YEAR_ID, yr.YEAR_NAME)}
                            className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-60"
                          >
                            <Check className="h-3.5 w-3.5" />
                            <span>{savingEditYear ? 'Menyimpan...' : 'Simpan'}</span>
                          </button>
                          <button
                            type="button"
                            disabled={savingEditYear}
                            onClick={() => {
                              setEditingYearId(null);
                              setEditingYearName('');
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#d9ceb4] bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <X className="h-3.5 w-3.5" />
                            <span>Batal</span>
                          </button>
                        </div>
                      ) : (
                        <p className="font-mono text-sm font-bold text-slate-900">
                          {yr.YEAR_NAME}{' '}
                          {yr.IS_ACTIVE && (
                            <span className="ml-2 font-sans text-xs font-semibold text-[#064e3b]">
                              (Aktif · Semester {yr.ACTIVE_SEMESTER})
                            </span>
                          )}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {!isEditing && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingYearId(yr.YEAR_ID);
                            setEditingYearName(yr.YEAR_NAME);
                          }}
                          title="Edit Tahun Ajaran"
                          className="inline-flex items-center gap-1 rounded-lg border border-[#d9ceb4] bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          <span>Edit</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleActivateYear(yr.YEAR_ID, 1)}
                        className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                          yr.IS_ACTIVE && yr.ACTIVE_SEMESTER === 1
                            ? 'bg-[#064e3b] text-white'
                            : 'border border-[#d9ceb4] bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        Aktifkan Sem 1
                      </button>
                      <button
                        type="button"
                        onClick={() => handleActivateYear(yr.YEAR_ID, 2)}
                        className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                          yr.IS_ACTIVE && yr.ACTIVE_SEMESTER === 2
                            ? 'bg-[#064e3b] text-white'
                            : 'border border-[#d9ceb4] bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        Aktifkan Sem 2
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="rounded-2xl border border-[#e6dcc6] bg-[#fdfaf3] p-5 lg:col-span-5">
            <h2 className="mb-3 text-sm font-bold text-slate-900">Tambah Tahun Ajaran Baru</h2>
            <form onSubmit={handleAddYear} className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Tahun Ajaran (contoh: 2027/2028)
                </label>
                <input
                  required
                  value={newYearName}
                  onChange={(e) => setNewYearName(e.target.value)}
                  placeholder="2027/2028"
                  className="w-full rounded-lg border border-[#d9ceb4] bg-white px-3 py-2 font-mono text-sm text-slate-900"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Semester Awal
                </label>
                <select
                  value={newYearSem}
                  onChange={(e) => setNewYearSem(Number(e.target.value) as 1 | 2)}
                  className="w-full rounded-lg border border-[#d9ceb4] bg-white px-3 py-2 text-sm text-slate-900"
                >
                  <option value={1}>Semester 1 (Ganjil)</option>
                  <option value={2}>Semester 2 (Genap)</option>
                </select>
              </div>
              <button
                type="submit"
                disabled={adding}
                className="inline-flex items-center gap-1.5 rounded-lg bg-purple-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-purple-700"
              >
                <Plus className="h-4 w-4" />
                <span>{adding ? 'Menambahkan...' : 'Tambah Tahun Ajaran'}</span>
              </button>
            </form>
          </div>
        </div>
      )}

      {/* TAB 2: Proses Kenaikan Kelas */}
      {activeTab === 'promotion' && (
        <div className="no-print space-y-4 rounded-2xl border border-[#e6dcc6] bg-[#fdfaf3] p-5">
          {/* Header + Mode Switch */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e6dcc6] pb-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Kenaikan Kelas &amp; Kelulusan (Evaluasi Semester 2 · {workingYear})
              </h2>
              <p className="text-xs text-slate-600">
                Pilihan <strong>LULUS</strong> hanya muncul untuk <strong>Tingkat 3 Wustha</strong> dan <strong>Tingkat 6 Ulya</strong>. Hanya keputusan <strong>PINDAH</strong> yang otomatis mengubah status siswa menjadi <strong>NON AKTIF</strong>.
              </p>
            </div>
            <div className="inline-flex rounded-xl border border-[#d9ceb4] bg-white p-1">
              <button
                type="button"
                onClick={() => setPromotionMode('per-class')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold transition-colors ${
                  promotionMode === 'per-class'
                    ? 'bg-[#064e3b] text-white shadow-xs'
                    : 'text-slate-700 hover:bg-[#f6f2e8]'
                }`}
              >
                <Layers className="h-3.5 w-3.5" />
                <span>Per Kelas (Cepat)</span>
              </button>
              <button
                type="button"
                onClick={() => setPromotionMode('per-student')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold transition-colors ${
                  promotionMode === 'per-student'
                    ? 'bg-[#064e3b] text-white shadow-xs'
                    : 'text-slate-700 hover:bg-[#f6f2e8]'
                }`}
              >
                <Users className="h-3.5 w-3.5" />
                <span>Per Siswa (Rincian)</span>
              </button>
            </div>
          </div>

          {promotionMode === 'per-class' ? (
            <div className="space-y-4">
              {/* Toolbar Per Kelas */}
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Filter Jenjang ({workingYear})
                    </label>
                    <select
                      value={classLevelFilter}
                      onChange={(e) => setClassLevelFilter(e.target.value as 'ALL' | SchoolLevel)}
                      className="w-full rounded-lg border border-[#d9ceb4] bg-white px-3 py-2 text-sm text-slate-900"
                    >
                      <option value="ALL">Semua Jenjang ({classesInYear.length} kelas)</option>
                      <option value="WUSTHA">WUSTHA</option>
                      <option value="ULYA">ULYA</option>
                      <option value="'ALY">&apos;ALY</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Tahun Ajaran Tujuan (Lebih Tinggi dari {workingYear})
                    </label>
                    <select
                      value={targetYear}
                      onChange={(e) => setTargetYear(e.target.value)}
                      className="w-full rounded-lg border border-[#d9ceb4] bg-white px-3 py-2 font-mono text-sm text-slate-900"
                    >
                      {higherTargetYears.length === 0 ? (
                        <option value="">-- Belum ada tahun ajaran lebih tinggi --</option>
                      ) : (
                        higherTargetYears.map((y) => (
                          <option key={y.YEAR_ID} value={y.YEAR_NAME}>
                            {y.YEAR_NAME}
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                  <div className="flex items-end gap-2">
                    <div className="flex-1">
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        Tgl Lulus Massal (Opsional)
                      </label>
                      <DateInputDDMMYYYY value={bulkStatusDate} onChange={setBulkStatusDate} />
                    </div>
                    <button
                      type="button"
                      onClick={applyBulkDateToLulusClasses}
                      className="rounded-lg border border-[#064e3b] bg-white px-3 py-2 text-xs font-semibold text-[#064e3b] hover:bg-emerald-50"
                    >
                      Terapkan
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={
                      isArchiveYear ||
                      undoing ||
                      processing ||
                      (savedClassUndoItems.length === 0 && processedCountInYearClasses === 0)
                    }
                    onClick={() => setUndoConfirmScope({ mode: 'per-class-batch' })}
                    title="Batalkan proses kenaikan/kelulusan per kelas"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-red-300 bg-white px-3.5 py-2.5 text-xs font-bold text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <RotateCcw className="h-4 w-4" />
                    <span>
                      {undoing
                        ? 'Membatalkan...'
                        : savedClassUndoItems.length > 0
                          ? 'Undo Proses Terakhir'
                          : 'Batalkan Semua Proses'}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={
                      isArchiveYear ||
                      processing ||
                      undoing ||
                      classPromotionRows.filter(
                        (r) => classDecisions[r.cls.CLASS_ID]?.selected && r.activeStudents.length > 0
                      ).length === 0
                    }
                    onClick={() => handleProcessClassRows()}
                    className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition-colors hover:bg-blue-700 disabled:opacity-60"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    <span>
                      {processing && !processingClassId
                        ? 'Memproses...'
                        : `Proses Kelas Terpilih (${
                            classPromotionRows.filter(
                              (r) =>
                                classDecisions[r.cls.CLASS_ID]?.selected &&
                                r.activeStudents.length > 0
                            ).length
                          })`}
                    </span>
                  </button>
                </div>
              </div>

              {higherTargetYears.length === 0 && (
                <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
                    <span>
                      Belum ada tahun ajaran tujuan yang lebih tinggi dari <strong>{workingYear}</strong>. Tambahkan tahun ajaran berikutnya pada tab <strong>Kelola Tahun Ajaran</strong> untuk memproses Naik / Tinggal Kelas.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('years')}
                    className="shrink-0 rounded-lg bg-purple-600 px-3 py-1.5 font-semibold text-white transition-colors hover:bg-purple-700"
                  >
                    Tambah Tahun Ajaran
                  </button>
                </div>
              )}

              {/* Tabel Kenaikan Per Kelas */}
              <div className="max-h-[65vh] overflow-auto rounded-xl border border-[#e6dcc6] bg-white">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 z-20 bg-[#064e3b] text-white">
                    <tr className="border-b border-[#042f24] bg-[#064e3b] font-semibold text-white">
                      <th className="w-10 px-3 py-2.5 text-center">
                        <input
                          type="checkbox"
                          checked={
                            classPromotionRows.some((r) => r.activeStudents.length > 0) &&
                            classPromotionRows
                              .filter((r) => r.activeStudents.length > 0)
                              .every((r) => classDecisions[r.cls.CLASS_ID]?.selected)
                          }
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setClassDecisions((prev) => {
                              const next = { ...prev };
                              classPromotionRows.forEach((r) => {
                                if (next[r.cls.CLASS_ID] && r.activeStudents.length > 0) {
                                  next[r.cls.CLASS_ID] = {
                                    ...next[r.cls.CLASS_ID],
                                    selected: checked,
                                  };
                                }
                              });
                              return next;
                            });
                          }}
                          className="h-3.5 w-3.5 accent-[#eab308]"
                        />
                      </th>
                      <th className="px-3 py-2.5">Kelas Asal ({workingYear})</th>
                      <th className="px-3 py-2.5">Siswa</th>
                      <th className="px-3 py-2.5">Keputusan Kelas</th>
                      <th className="px-3 py-2.5">Kelas Tujuan / Lanjutan &amp; Tgl</th>
                      <th className="px-3 py-2.5">Status Proses</th>
                      <th className="px-3 py-2.5 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e6dcc6]/70">
                    {classPromotionRows.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-8 text-center text-xs text-slate-500">
                          Belum ada kelas terdaftar pada tahun ajaran {workingYear}.
                        </td>
                      </tr>
                    ) : (
                      classPromotionRows.map(
                        ({
                          cls,
                          activeStudents,
                          inactiveCount,
                          processedEnrollments,
                          lulusEligible,
                        }) => {
                          const dec = classDecisions[cls.CLASS_ID] || {
                            selected: activeStudents.length > 0,
                            result: (lulusEligible ? 'LULUS' : 'NAIK') as PromotionResult,
                            graduationPath: lulusEligible
                              ? getDefaultGraduationPath(cls.LEVEL)
                              : ('' as GraduationPath),
                            nextClassId: '',
                            statusDate: new Date().toISOString().slice(0, 10),
                            diplomaPrefix: '',
                          };
                          const isAutoNonaktif =
                            dec.result === 'LULUS' && dec.graduationPath === 'PINDAH';
                          const targetClsName = targetClasses.find(
                            (tc) => tc.CLASS_ID === processedEnrollments[0]?.NEXT_CLASS_ID
                          )?.CLASS_NAME;

                          return (
                            <tr key={cls.CLASS_ID} className="hover:bg-[#f6f2e8]/50">
                              <td className="px-3 py-2.5 text-center">
                                <input
                                  type="checkbox"
                                  disabled={activeStudents.length === 0}
                                  checked={Boolean(dec.selected && activeStudents.length > 0)}
                                  onChange={(e) =>
                                    setClassDecisions((prev) => ({
                                      ...prev,
                                      [cls.CLASS_ID]: { ...dec, selected: e.target.checked },
                                    }))
                                  }
                                  className="h-3.5 w-3.5 accent-[#064e3b] disabled:opacity-40"
                                />
                              </td>
                              <td className="px-3 py-2.5">
                                <div className="flex items-center gap-2">
                                  <span className="font-bold text-slate-900">{cls.CLASS_NAME}</span>
                                  <span className="rounded bg-[#f6f2e8] px-1.5 py-0.5 text-[10px] font-semibold text-[#064e3b]">
                                    {cls.LEVEL} · Tkt {cls.GRADE}
                                  </span>
                                </div>
                                {cls.HOMEROOM_TEACHER && (
                                  <div className="text-[11px] text-slate-500">
                                    Wali: {cls.HOMEROOM_TEACHER}
                                  </div>
                                )}
                              </td>
                              <td className="px-3 py-2.5 whitespace-nowrap">
                                <div className="font-semibold text-slate-900">
                                  {activeStudents.length} siswa aktif
                                </div>
                                {inactiveCount > 0 && (
                                  <div className="text-[10px] text-slate-500">
                                    +{inactiveCount} nonaktif dilewati
                                  </div>
                                )}
                              </td>
                              <td className="px-3 py-2.5">
                                <select
                                  value={dec.result}
                                  onChange={(e) => {
                                    const nextRes = e.target.value as PromotionResult;
                                    const nextGradPath =
                                      nextRes === 'LULUS'
                                        ? getDefaultGraduationPath(cls.LEVEL, dec.graduationPath)
                                        : '';
                                    const nextSuggestedId =
                                      nextRes === 'NAIK' || nextRes === 'TINGGAL'
                                        ? suggestTargetClassForClass(cls, nextRes, targetClasses)
                                        : '';
                                    setClassDecisions((prev) => ({
                                      ...prev,
                                      [cls.CLASS_ID]: {
                                        ...dec,
                                        result: nextRes,
                                        graduationPath: nextGradPath,
                                        nextClassId: nextSuggestedId,
                                      },
                                    }));
                                  }}
                                  className="rounded-lg border border-[#d9ceb4] bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900"
                                >
                                  <option value="NAIK">NAIK KELAS</option>
                                  <option value="TINGGAL">TINGGAL KELAS</option>
                                  {lulusEligible && <option value="LULUS">LULUS</option>}
                                  <option value="BELUM">BELUM DIPUTUSKAN</option>
                                </select>
                              </td>
                              <td className="px-3 py-2.5">
                                {dec.result === 'NAIK' || dec.result === 'TINGGAL' ? (
                                  <div className="flex flex-wrap items-center gap-2">
                                    <ArrowRightCircle className="h-4 w-4 shrink-0 text-[#064e3b]" />
                                    <select
                                      value={dec.nextClassId}
                                      onChange={(e) =>
                                        setClassDecisions((prev) => ({
                                          ...prev,
                                          [cls.CLASS_ID]: { ...dec, nextClassId: e.target.value },
                                        }))
                                      }
                                      className="rounded-lg border border-[#d9ceb4] bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900"
                                    >
                                      <option value="">
                                        {targetClasses.length === 0
                                          ? `-- Belum ada kelas di ${targetYear || 'TA tujuan'} --`
                                          : `-- Pilih Kelas Tujuan (${targetYear}) --`}
                                      </option>
                                      {targetClasses.map((tc) => (
                                        <option key={tc.CLASS_ID} value={tc.CLASS_ID}>
                                          {tc.CLASS_NAME} ({tc.LEVEL} · Tkt {tc.GRADE})
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                ) : dec.result === 'LULUS' ? (
                                  <div className="flex flex-wrap items-center gap-2">
                                    <select
                                      value={dec.graduationPath}
                                      onChange={(e) => {
                                        const nextPath = e.target.value as GraduationPath;
                                        setClassDecisions((prev) => ({
                                          ...prev,
                                          [cls.CLASS_ID]: {
                                            ...dec,
                                            graduationPath: nextPath,
                                            nextClassId:
                                              nextPath === 'KE_ULYA' ? dec.nextClassId : '',
                                          },
                                        }));
                                      }}
                                      className="rounded-lg border border-[#d9ceb4] bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900"
                                    >
                                      {cls.LEVEL === 'WUSTHA' ? (
                                        <>
                                          <option value="KE_ULYA">Ke Jenjang Ulya (AKTIF)</option>
                                          <option value="PINDAH">Pindah Sekolah (NON AKTIF)</option>
                                        </>
                                      ) : (
                                        <>
                                          <option value="KHIDMAH">Khidmah (AKTIF)</option>
                                          <option value="PINDAH">Pindah (NON AKTIF)</option>
                                        </>
                                      )}
                                    </select>

                                    {dec.graduationPath === 'KE_ULYA' &&
                                      ulyaTargetClasses.length > 0 && (
                                        <select
                                          value={dec.nextClassId}
                                          onChange={(e) =>
                                            setClassDecisions((prev) => ({
                                              ...prev,
                                              [cls.CLASS_ID]: {
                                                ...dec,
                                                nextClassId: e.target.value,
                                              },
                                            }))
                                          }
                                          className="rounded-lg border border-[#d9ceb4] bg-white px-2.5 py-1.5 text-xs text-slate-900"
                                        >
                                          <option value="">-- Kelas Ulya (Opsional) --</option>
                                          {ulyaTargetClasses.map((tc) => (
                                            <option key={tc.CLASS_ID} value={tc.CLASS_ID}>
                                              {tc.CLASS_NAME}
                                            </option>
                                          ))}
                                        </select>
                                      )}

                                    <div className="w-36">
                                      <DateInputDDMMYYYY
                                        required
                                        value={dec.statusDate}
                                        onChange={(v) =>
                                          setClassDecisions((prev) => ({
                                            ...prev,
                                            [cls.CLASS_ID]: { ...dec, statusDate: v },
                                          }))
                                        }
                                      />
                                    </div>

                                    <input
                                      type="text"
                                      value={dec.diplomaPrefix}
                                      onChange={(e) =>
                                        setClassDecisions((prev) => ({
                                          ...prev,
                                          [cls.CLASS_ID]: { ...dec, diplomaPrefix: e.target.value },
                                        }))
                                      }
                                      placeholder="Awalan No. Ijazah (opsional)"
                                      className="w-44 rounded-lg border border-[#d9ceb4] bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900"
                                    />

                                    <span
                                      className={`text-[10px] font-bold ${
                                        isAutoNonaktif ? 'text-red-700' : 'text-[#064e3b]'
                                      }`}
                                    >
                                      {isAutoNonaktif ? 'Auto NON AKTIF' : 'Tetap AKTIF'}
                                    </span>
                                  </div>
                                ) : (
                                  <span className="text-xs text-slate-500">
                                    Direset ke BELUM DIPUTUSKAN
                                  </span>
                                )}
                              </td>
                              <td className="px-3 py-2.5 whitespace-nowrap">
                                {processedEnrollments.length > 0 ? (
                                  <div>
                                    <span className="inline-flex rounded bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-[#064e3b]">
                                      Sudah Diproses ({processedEnrollments.length})
                                    </span>
                                    <div className="mt-0.5 text-[10px] text-slate-600">
                                      {processedEnrollments[0].PROMOTION_RESULT}
                                      {targetClsName ? ` → ${targetClsName}` : ''}
                                      {processedEnrollments[0].GRADUATION_PATH
                                        ? ` (${
                                            processedEnrollments[0].GRADUATION_PATH === 'KE_ULYA'
                                              ? 'Ke Ulya'
                                              : processedEnrollments[0].GRADUATION_PATH === 'KHIDMAH'
                                                ? 'Khidmah'
                                                : 'Pindah'
                                          })`
                                        : ''}
                                    </div>
                                  </div>
                                ) : (
                                  <span className="inline-flex rounded bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                                    Belum Diproses
                                  </span>
                                )}
                              </td>
                              <td className="px-3 py-2.5 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1.5">
                                  {processedEnrollments.length > 0 && (
                                    <button
                                      type="button"
                                      disabled={isArchiveYear || processing || undoing}
                                      onClick={() =>
                                        setUndoConfirmScope({
                                          mode: 'single-class',
                                          classId: cls.CLASS_ID,
                                          className: cls.CLASS_NAME,
                                        })
                                      }
                                      title={`Batalkan proses kelas ${cls.CLASS_NAME}`}
                                      className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
                                    >
                                      <RotateCcw className="h-3 w-3" />
                                      <span>Undo</span>
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    disabled={
                                      isArchiveYear ||
                                      processing ||
                                      undoing ||
                                      activeStudents.length === 0
                                    }
                                    onClick={() => handleProcessClassRows([cls.CLASS_ID])}
                                    className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-50"
                                  >
                                    <Check className="h-3.5 w-3.5" />
                                    <span>
                                      {processingClassId === cls.CLASS_ID ? 'Memproses...' : 'Proses'}
                                    </span>
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        }
                      )
                    )}
                  </tbody>
                </table>
              </div>

              <p className="text-[11px] text-slate-500">
                Butuh pengecualian untuk 1-2 siswa tertentu (misal Tinggal Kelas, Pindah, atau edit No. Ijazah satuan)? Beralih ke tab <strong>Per Siswa (Rincian)</strong> di kanan atas.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-slate-600">
                  Atur keputusan per siswa (termasuk pengecualian <strong>Tinggal Kelas</strong>, <strong>Pindah</strong>, atau penomoran <strong>No. Ijazah</strong> individual).
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={
                      isArchiveYear ||
                      undoing ||
                      processing ||
                      (savedUndoItems.length === 0 && processedCountInSource === 0)
                    }
                    onClick={() => setUndoConfirmScope({ mode: 'grade' })}
                    title="Batalkan proses kenaikan atau kelulusan"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-red-300 bg-white px-3.5 py-2.5 text-xs font-bold text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <RotateCcw className="h-4 w-4" />
                    <span>
                      {undoing
                        ? 'Membatalkan...'
                        : savedUndoItems.length > 0 && !selectedStudentFilterId
                          ? 'Undo Proses Terakhir'
                          : selectedStudentFilterId
                            ? 'Batalkan Proses Siswa Ini'
                            : 'Batalkan Proses Kelas Ini'}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={isArchiveYear || processing || undoing || displayedStudentRows.length === 0}
                    onClick={handleProcessPromotion}
                    className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition-colors hover:bg-blue-700 disabled:opacity-60"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    <span>
                      {processing
                        ? 'Memproses...'
                        : `Simpan & Proses Kenaikan (${displayedStudentRows.length})`}
                    </span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Kelas Asal ({workingYear})
                  </label>
                  <select
                    value={sourceClassId}
                    onChange={(e) => setSourceClassId(e.target.value)}
                    className="w-full rounded-lg border border-[#d9ceb4] bg-white px-3 py-2 text-sm text-slate-900"
                  >
                    <option value="ALL">Semua Kelas ({classesInYear.length} kelas)</option>
                    {classesInYear.map((c) => (
                      <option key={c.CLASS_ID} value={c.CLASS_ID}>
                        {c.CLASS_NAME} ({c.LEVEL} · Tkt {c.GRADE})
                      </option>
                    ))}
                  </select>
                </div>

                <div ref={studentSearchRef} className="relative z-30">
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Cari / Pilih Nama Siswa
                  </label>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                    <input
                      value={
                        studentSearchOpen
                          ? studentFilterQuery
                          : selectedFilterRow
                            ? `${toProperCase(selectedFilterRow.student.NAME)} (${selectedFilterRow.sourceClassName})`
                            : studentFilterQuery
                      }
                      onFocus={() => setStudentSearchOpen(true)}
                      onChange={(e) => {
                        setSelectedStudentFilterId('');
                        setStudentFilterQuery(e.target.value);
                        setStudentSearchOpen(true);
                      }}
                      placeholder={`Cari nama / NIS siswa (${studentRowsInSource.length})...`}
                      className="w-full rounded-lg border border-[#d9ceb4] bg-white py-2 pl-9 pr-14 text-sm text-slate-900 focus:border-[#064e3b] focus:outline-none"
                    />
                    <div className="absolute right-1.5 top-1.5 flex items-center gap-0.5">
                      {(selectedStudentFilterId || studentFilterQuery) && (
                        <button
                          type="button"
                          aria-label="Reset filter siswa"
                          onClick={() => {
                            setSelectedStudentFilterId('');
                            setStudentFilterQuery('');
                            setStudentSearchOpen(false);
                          }}
                          className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        aria-label="Buka daftar siswa"
                        onClick={() => setStudentSearchOpen((o) => !o)}
                        className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                      >
                        <ChevronDown className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                  {studentSearchOpen && (
                    <div className="search-dropdown-popover absolute z-50 mt-1.5 max-h-64 w-full overflow-y-auto rounded-xl border border-[#d9ceb4] shadow-2xl">
                      <button
                        type="button"
                        data-selected={!selectedStudentFilterId ? 'true' : undefined}
                        onClick={() => {
                          setSelectedStudentFilterId('');
                          setStudentFilterQuery('');
                          setStudentSearchOpen(false);
                        }}
                        className={`search-dropdown-item no-hud flex w-full items-center justify-between border-b px-3 py-2 text-left text-xs font-semibold ${
                          !selectedStudentFilterId ? 'text-[#064e3b]' : 'text-slate-700'
                        }`}
                      >
                        <span>Tampilkan Semua Siswa ({studentRowsInSource.length})</span>
                      </button>
                      {studentDropdownOptions.map((r, idx) => (
                        <button
                          key={r.student.STUDENT_ID}
                          type="button"
                          data-selected={selectedStudentFilterId === r.student.STUDENT_ID ? 'true' : undefined}
                          onClick={() => {
                            setSelectedStudentFilterId(r.student.STUDENT_ID);
                            setStudentFilterQuery('');
                            setStudentSearchOpen(false);
                          }}
                          className="search-dropdown-item no-hud flex w-full items-center justify-between gap-2 border-b px-3 py-2 text-left text-xs last:border-b-0"
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <span className="w-5 shrink-0 font-mono text-[11px] text-slate-600 tabular-nums">
                              {idx + 1}.
                            </span>
                            <span className="truncate font-semibold text-slate-900">
                              {toProperCase(r.student.NAME)}
                            </span>
                          </span>
                          <span className="shrink-0 font-mono text-[11px] text-slate-600">
                            {r.student.NIS || '-'} · {r.sourceClassName}
                          </span>
                        </button>
                      ))}
                      {studentDropdownOptions.length === 0 && (
                        <div className="px-3 py-3 text-center text-xs text-slate-600">
                          Siswa tidak ditemukan.
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Tahun Ajaran Tujuan (Lebih Tinggi dari {workingYear})
                  </label>
                  <select
                    value={targetYear}
                    onChange={(e) => setTargetYear(e.target.value)}
                    className="w-full rounded-lg border border-[#d9ceb4] bg-white px-3 py-2 font-mono text-sm text-slate-900"
                  >
                    {higherTargetYears.length === 0 ? (
                      <option value="">
                        -- Belum ada tahun ajaran lebih tinggi --
                      </option>
                    ) : (
                      higherTargetYears.map((y) => (
                        <option key={y.YEAR_ID} value={y.YEAR_NAME}>
                          {y.YEAR_NAME}
                        </option>
                      ))
                    )}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Tingkat Tujuan Massal ({targetYear || '-'})
                  </label>
                  <select
                    value={bulkTargetGrade}
                    disabled={higherTargetYears.length === 0}
                    onChange={(e) => applyBulkTargetGrade(e.target.value)}
                    className="w-full rounded-lg border border-[#d9ceb4] bg-white px-3 py-2 text-sm text-slate-900 disabled:bg-slate-100"
                  >
                    <option value="">-- Pilih Tingkat Tujuan --</option>
                    {targetGradeOptions.map((g) => (
                      <option key={g.grade} value={g.grade}>
                        Tingkat {g.grade} ({g.classes.map((c) => c.CLASS_NAME).join(', ')})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {higherTargetYears.length === 0 && (
                <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
                    <span>
                      Belum ada tahun ajaran tujuan yang lebih tinggi dari <strong>{workingYear}</strong>. Tambahkan tahun ajaran berikutnya pada tab <strong>Kelola Tahun Ajaran</strong> untuk memproses Naik / Tinggal Kelas.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('years')}
                    className="shrink-0 rounded-lg bg-purple-600 px-3 py-1.5 font-semibold text-white transition-colors hover:bg-purple-700"
                  >
                    Tambah Tahun Ajaran
                  </button>
                </div>
              )}

              {hasDateDecisions && (
                <div className="space-y-2.5 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                      <CalendarCheck className="h-4 w-4 text-[#064e3b]" />
                      <span>Terapkan Tanggal Lulus / Pindah ke Semua Siswa LULUS/PINDAH:</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="w-40">
                        <DateInputDDMMYYYY value={bulkStatusDate} onChange={setBulkStatusDate} />
                      </div>
                      <button
                        type="button"
                        onClick={applyBulkDateToSelected}
                        className="rounded-lg bg-[#064e3b] px-3 py-2 text-xs font-semibold text-white hover:bg-[#042f24]"
                      >
                        Terapkan Tanggal
                      </button>
                    </div>
                  </div>

                  {hasLulusDecisions && (
                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-amber-200/80 pt-2.5">
                      <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                        <Sparkles className="h-4 w-4 text-[#064e3b]" />
                        <span>Isi Otomatis No. Ijazah Berurutan (Siswa LULUS):</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          value={bulkDiplomaPrefix}
                          onChange={(e) => setBulkDiplomaPrefix(e.target.value)}
                          placeholder="Awalan, misal: SPM-2026-"
                          className="w-48 rounded-lg border border-[#d9ceb4] bg-white px-3 py-1.5 font-mono text-xs text-slate-900"
                        />
                        <button
                          type="button"
                          onClick={applyBulkDiplomaNumbers}
                          className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-blue-700"
                        >
                          Generate No. Ijazah
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

          <div className="max-h-[70vh] overflow-auto rounded-xl border border-[#e6dcc6] bg-white">
            <table className="w-full text-left text-sm">
              <thead className="sticky top-0 z-20 bg-[#064e3b] text-white">
                <tr className="border-b border-[#042f24] bg-[#064e3b] text-xs font-semibold text-white">
                  <th className="w-12 px-3 py-2.5 text-center whitespace-nowrap">No</th>
                  <SortableTh
                    label="Nama Siswa"
                    sortKey="name"
                    sort={promoSort}
                    onSort={(k, d) => setPromoSort((p) => toggleSort(p, k, d))}
                    className="min-w-[160px] px-3 py-2.5"
                  />
                  <SortableTh
                    label="Kelas"
                    sortKey="className"
                    sort={promoSort}
                    onSort={(k, d) => setPromoSort((p) => toggleSort(p, k, d))}
                    className="px-3 py-2.5"
                  />
                  <SortableTh
                    label="Rata² Sem 1"
                    sortKey="avg1"
                    sort={promoSort}
                    onSort={(k, d) => setPromoSort((p) => toggleSort(p, k, d))}
                    defaultDir="desc"
                    align="right"
                    className="px-3 py-2.5 text-right whitespace-nowrap"
                  />
                  <SortableTh
                    label="Predikat Sem 1"
                    sortKey="pred1"
                    sort={promoSort}
                    onSort={(k, d) => setPromoSort((p) => toggleSort(p, k, d))}
                    align="center"
                    className="px-3 py-2.5 text-center whitespace-nowrap"
                  />
                  <SortableTh
                    label="Rata² Sem 2"
                    sortKey="avg2"
                    sort={promoSort}
                    onSort={(k, d) => setPromoSort((p) => toggleSort(p, k, d))}
                    defaultDir="desc"
                    align="right"
                    className="px-3 py-2.5 text-right whitespace-nowrap"
                  />
                  <SortableTh
                    label="Predikat Sem 2"
                    sortKey="pred2"
                    sort={promoSort}
                    onSort={(k, d) => setPromoSort((p) => toggleSort(p, k, d))}
                    align="center"
                    className="px-3 py-2.5 text-center whitespace-nowrap"
                  />
                  <SortableTh
                    label="Keputusan"
                    sortKey="result"
                    sort={promoSort}
                    onSort={(k, d) => setPromoSort((p) => toggleSort(p, k, d))}
                    className="px-3 py-2.5"
                  />
                  <SortableTh
                    label="Status Siswa"
                    sortKey="status"
                    sort={promoSort}
                    onSort={(k, d) => setPromoSort((p) => toggleSort(p, k, d))}
                    defaultDir="desc"
                    className="px-3 py-2.5"
                  />
                  <SortableTh
                    label="Tingkat Tujuan / Tgl Lulus-Pindah"
                    sortKey="target"
                    sort={promoSort}
                    onSort={(k, d) => setPromoSort((p) => toggleSort(p, k, d))}
                    className="px-3 py-2.5"
                  />
                  {hasLulusDecisions && (
                    <SortableTh
                      label="No. Ijazah"
                      sortKey="diploma"
                      sort={promoSort}
                      onSort={(k, d) => setPromoSort((p) => toggleSort(p, k, d))}
                      className="px-3 py-2.5"
                    />
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e6dcc6]/70">
                {sortedPromotionRows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={hasLulusDecisions ? 11 : 10}
                      className="py-8 text-center text-xs text-slate-500"
                    >
                      Pilih kelas asal atau nama siswa yang sesuai.
                    </td>
                  </tr>
                ) : (
                  sortedPromotionRows.map(
                    ({
                      student: s,
                      sourceClassName,
                      sourceClassLevel,
                      sourceClassGrade,
                    }, idx) => {
                      const lulusEligible = isLulusEligibleClass(
                        sourceClassLevel,
                        sourceClassGrade
                      );
                      const dec = decisions[s.STUDENT_ID] || {
                        result: 'NAIK' as PromotionResult,
                        graduationPath: '' as GraduationPath,
                        targetGrade: '',
                        nextClassId: '',
                        statusDate: '',
                        diplomaNumber: '',
                      };
                      const metrics = semesterMetricsByStudent.get(s.STUDENT_ID);
                      const sem1 = metrics?.sem1;
                      const sem2 = metrics?.sem2;
                      const isAutoNonaktif =
                        dec.result === 'PINDAH' ||
                        (dec.result === 'LULUS' && dec.graduationPath === 'PINDAH');
                      const effectiveRowStatus =
                        isAutoNonaktif || (dec.result === 'BELUM' && s.STATUS === 'NONAKTIF')
                          ? 'NONAKTIF'
                          : 'AKTIF';
                      const classesInSelectedTargetGrade = dec.targetGrade
                        ? targetClasses.filter(
                            (tc) => ((tc.GRADE || '').trim() || '-') === dec.targetGrade
                          )
                        : [];
                      return (
                        <tr key={s.STUDENT_ID} className="hover:bg-[#f6f2e8]/60">
                          <td className="px-3 py-2.5 text-center font-mono text-xs text-slate-500">
                            {idx + 1}
                          </td>
                          <td className="px-3 py-2.5 font-semibold text-slate-900">
                            {toProperCase(s.NAME)}
                          </td>
                          <td className="px-3 py-2.5 text-xs font-medium text-slate-700 whitespace-nowrap">
                            {sourceClassName}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-slate-900 tabular-nums">
                            {sem1?.avg !== null && sem1?.avg !== undefined
                              ? formatScoreNumber(sem1.avg, db.SETTINGS.SCORE_ROUNDING, true)
                              : '-'}
                          </td>
                          <td className="px-3 py-2.5 text-center whitespace-nowrap">
                            {sem1?.predArab ? (
                              <div>
                                <div className="font-arabic text-sm font-bold text-slate-900" dir="rtl">
                                  {sem1.predArab}
                                </div>
                                {sem1.predIndo && (
                                  <div className="text-[10px] text-slate-500">{sem1.predIndo}</div>
                                )}
                              </div>
                            ) : (
                              <span className="text-xs text-slate-400">-</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-slate-900 tabular-nums">
                            {sem2?.avg !== null && sem2?.avg !== undefined
                              ? formatScoreNumber(sem2.avg, db.SETTINGS.SCORE_ROUNDING, true)
                              : '-'}
                          </td>
                          <td className="px-3 py-2.5 text-center whitespace-nowrap">
                            {sem2?.predArab ? (
                              <div>
                                <div className="font-arabic text-sm font-bold text-slate-900" dir="rtl">
                                  {sem2.predArab}
                                </div>
                                {sem2.predIndo && (
                                  <div className="text-[10px] text-slate-500">{sem2.predIndo}</div>
                                )}
                              </div>
                            ) : (
                              <span className="text-xs text-slate-400">-</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5">
                            <select
                              value={dec.result}
                              onChange={(e) => {
                                const nextRes = e.target.value as PromotionResult;
                                const nextGradPath: GraduationPath =
                                  nextRes === 'LULUS'
                                    ? getDefaultGraduationPath(sourceClassLevel, dec.graduationPath)
                                    : '';
                                setDecisions((prev) => ({
                                  ...prev,
                                  [s.STUDENT_ID]: {
                                    ...dec,
                                    result: nextRes,
                                    graduationPath: nextGradPath,
                                    targetGrade:
                                      nextRes === 'NAIK' || nextRes === 'TINGGAL'
                                        ? dec.targetGrade || bulkTargetGrade
                                        : '',
                                    nextClassId:
                                      nextRes === 'NAIK' || nextRes === 'TINGGAL'
                                        ? dec.targetGrade
                                          ? dec.nextClassId ||
                                            suggestClassInGrade(dec.targetGrade, sourceClassName)
                                          : bulkTargetGrade
                                            ? suggestClassInGrade(bulkTargetGrade, sourceClassName)
                                            : ''
                                        : '',
                                    statusDate:
                                      nextRes === 'LULUS' || nextRes === 'PINDAH'
                                        ? dec.statusDate || normalizeDateToISO(s.STATUS_DATE) || ''
                                        : '',
                                    diplomaNumber: nextRes === 'LULUS' ? dec.diplomaNumber : '',
                                  },
                                }));
                              }}
                              className="rounded-lg border border-[#d9ceb4] bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900"
                            >
                              <option value="NAIK">NAIK KELAS</option>
                              <option value="TINGGAL">TINGGAL KELAS</option>
                              {lulusEligible && <option value="LULUS">LULUS</option>}
                              <option value="PINDAH">PINDAH</option>
                              <option value="BELUM">BELUM DIPUTUSKAN</option>
                            </select>
                          </td>
                          <td className="px-3 py-2.5">
                            <span
                              className={`inline-flex rounded px-2 py-0.5 text-[11px] font-bold ${
                                effectiveRowStatus === 'NONAKTIF'
                                  ? 'bg-red-100 text-red-700'
                                  : 'bg-emerald-100 text-[#064e3b]'
                              }`}
                            >
                              {effectiveRowStatus === 'NONAKTIF' ? 'NON AKTIF' : 'AKTIF'}
                            </span>
                            {isAutoNonaktif ? (
                              <div className="mt-0.5 text-[10px] font-semibold text-red-700">
                                Otomatis ({dec.result === 'LULUS' ? 'Lulus · Pindah' : 'Pindah'})
                              </div>
                            ) : dec.result === 'LULUS' ? (
                              <div className="mt-0.5 text-[10px] font-semibold text-[#064e3b]">
                                {dec.graduationPath === 'KE_ULYA'
                                  ? 'Lulus · Ke Jenjang Ulya'
                                  : dec.graduationPath === 'KHIDMAH'
                                    ? 'Lulus · Khidmah'
                                    : 'Lulus'}
                              </div>
                            ) : null}
                          </td>
                          <td className="px-3 py-2.5">
                            {dec.result === 'NAIK' || dec.result === 'TINGGAL' ? (
                              <div className="flex flex-wrap items-center gap-2">
                                <select
                                  value={dec.targetGrade}
                                  onChange={(e) => {
                                    const nextGrade = e.target.value;
                                    setDecisions((prev) => ({
                                      ...prev,
                                      [s.STUDENT_ID]: {
                                        ...dec,
                                        targetGrade: nextGrade,
                                        nextClassId: nextGrade
                                          ? suggestClassInGrade(nextGrade, sourceClassName)
                                          : '',
                                      },
                                    }));
                                  }}
                                  className="rounded-lg border border-[#d9ceb4] bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900"
                                >
                                  <option value="">-- Pilih Tingkat Tujuan --</option>
                                  {targetGradeOptions.map((g) => (
                                    <option key={g.grade} value={g.grade}>
                                      Tingkat {g.grade}
                                    </option>
                                  ))}
                                </select>

                                {dec.targetGrade && (
                                  <div className="flex items-center gap-1.5">
                                    <ArrowRightCircle className="h-4 w-4 shrink-0 text-[#064e3b]" />
                                    <select
                                      value={dec.nextClassId}
                                      onChange={(e) =>
                                        setDecisions((prev) => ({
                                          ...prev,
                                          [s.STUDENT_ID]: { ...dec, nextClassId: e.target.value },
                                        }))
                                      }
                                      className="rounded-lg border border-[#d9ceb4] bg-white px-2.5 py-1.5 text-xs text-slate-900"
                                    >
                                      <option value="">-- Pilih Nama Kelas --</option>
                                      {classesInSelectedTargetGrade.map((tc) => (
                                        <option key={tc.CLASS_ID} value={tc.CLASS_ID}>
                                          {tc.CLASS_NAME}
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                )}
                              </div>
                            ) : dec.result === 'LULUS' ? (
                              <div className="flex flex-wrap items-center gap-2">
                                <select
                                  value={dec.graduationPath}
                                  onChange={(e) => {
                                    const nextPath = e.target.value as GraduationPath;
                                    setDecisions((prev) => ({
                                      ...prev,
                                      [s.STUDENT_ID]: {
                                        ...dec,
                                        graduationPath: nextPath,
                                        nextClassId: nextPath === 'KE_ULYA' ? dec.nextClassId : '',
                                      },
                                    }));
                                  }}
                                  className="rounded-lg border border-[#d9ceb4] bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900"
                                >
                                  {sourceClassLevel === 'WUSTHA' ? (
                                    <>
                                      <option value="KE_ULYA">Ke Jenjang Ulya (AKTIF)</option>
                                      <option value="PINDAH">Pindah Sekolah (NON AKTIF)</option>
                                    </>
                                  ) : (
                                    <>
                                      <option value="KHIDMAH">Khidmah (AKTIF)</option>
                                      <option value="PINDAH">Pindah (NON AKTIF)</option>
                                    </>
                                  )}
                                </select>

                                {dec.graduationPath === 'KE_ULYA' && ulyaTargetClasses.length > 0 && (
                                  <select
                                    value={dec.nextClassId}
                                    onChange={(e) =>
                                      setDecisions((prev) => ({
                                        ...prev,
                                        [s.STUDENT_ID]: { ...dec, nextClassId: e.target.value },
                                      }))
                                    }
                                    className="rounded-lg border border-[#d9ceb4] bg-white px-2.5 py-1.5 text-xs text-slate-900"
                                  >
                                    <option value="">-- Kelas Ulya (Opsional) --</option>
                                    {ulyaTargetClasses.map((tc) => (
                                      <option key={tc.CLASS_ID} value={tc.CLASS_ID}>
                                        {tc.CLASS_NAME}
                                      </option>
                                    ))}
                                  </select>
                                )}

                                <div className="w-36">
                                  <DateInputDDMMYYYY
                                    required
                                    value={dec.statusDate}
                                    onChange={(v) =>
                                      setDecisions((prev) => ({
                                        ...prev,
                                        [s.STUDENT_ID]: { ...dec, statusDate: v },
                                      }))
                                    }
                                  />
                                </div>
                                <span
                                  className={`text-[11px] font-semibold ${
                                    isAutoNonaktif ? 'text-red-700' : 'text-[#064e3b]'
                                  }`}
                                >
                                  {isAutoNonaktif ? 'Tgl Lulus · Auto NONAKTIF' : 'Tgl Lulus · Tetap AKTIF'}
                                </span>
                              </div>
                            ) : dec.result === 'PINDAH' ? (
                              <div className="flex flex-wrap items-center gap-2">
                                <div className="w-40">
                                  <DateInputDDMMYYYY
                                    required
                                    value={dec.statusDate}
                                    onChange={(v) =>
                                      setDecisions((prev) => ({
                                        ...prev,
                                        [s.STUDENT_ID]: { ...dec, statusDate: v },
                                      }))
                                    }
                                  />
                                </div>
                                <span className="text-[11px] font-semibold text-red-700">
                                  Tgl Pindah · Auto NONAKTIF
                                </span>
                              </div>
                            ) : (
                              <span className="text-xs text-slate-500">Menunggu keputusan</span>
                            )}
                          </td>
                          {hasLulusDecisions && (
                            <td className="px-3 py-2.5">
                              {dec.result === 'LULUS' ? (
                                <input
                                  type="text"
                                  value={dec.diplomaNumber}
                                  onChange={(e) =>
                                    setDecisions((prev) => ({
                                      ...prev,
                                      [s.STUDENT_ID]: { ...dec, diplomaNumber: e.target.value },
                                    }))
                                  }
                                  placeholder="Contoh: SPM-2026-001"
                                  className="w-44 rounded-lg border border-[#d9ceb4] bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-[#064e3b] focus:outline-none"
                                />
                              ) : (
                                <span className="text-xs text-slate-400">-</span>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    }
                  )
                )}
                </tbody>
              </table>
            </div>
          </div>
          )}
        </div>
      )}

      {/* TAB 3: Cetak & Pengaturan Tata Letak Ijazah */}
      {activeTab === 'ijazah' && (
        <div className="no-print space-y-5">
          {/* Student Selection & Diploma Number Table */}
          <div className="rounded-2xl border border-[#e6dcc6] bg-[#fdfaf3] p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Cetak Ijazah Santri (Tahun Ajaran {workingYear})
                </h2>
                <p className="text-xs text-slate-600">
                  Pilih siswa lulusan, lengkapi atau sunting <strong>No. Ijazah</strong>, atur tata letak teks &amp; font pada pratinjau A4 di bawah, lalu cetak.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isArchiveYear || savingDiplomas || ijazahCandidates.length === 0}
                  onClick={handleSaveDiplomas}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition-colors hover:bg-blue-700 disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>{savingDiplomas ? 'Menyimpan...' : 'Simpan No. Ijazah'}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    triggerPrintIjazah(
                      selectedPrintIds.size > 0
                        ? Array.from(selectedPrintIds)
                        : activeCandidate
                          ? [activeCandidate.student.STUDENT_ID]
                          : []
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#064e3b] px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-[#042f24]"
                >
                  <Printer className="h-4 w-4" />
                  <span>
                    {selectedPrintIds.size > 0
                      ? `Cetak Ijazah Terpilih (${selectedPrintIds.size})`
                      : 'Cetak Ijazah Pratinjau'}
                  </span>
                </button>
              </div>
            </div>

            <div className="mb-4 grid grid-cols-1 gap-3 md:grid-cols-4">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Tampilkan Siswa
                </label>
                <select
                  value={ijazahScope}
                  onChange={(e) => setIjazahScope(e.target.value as 'LULUS' | 'ALL')}
                  className="w-full rounded-lg border border-[#d9ceb4] bg-white px-3 py-2 text-xs font-semibold text-slate-900"
                >
                  <option value="LULUS">Hanya Berstatus LULUS</option>
                  <option value="ALL">Semua Siswa ({workingYear})</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Filter Kelas
                </label>
                <select
                  value={ijazahClassFilter}
                  onChange={(e) => setIjazahClassFilter(e.target.value)}
                  className="w-full rounded-lg border border-[#d9ceb4] bg-white px-3 py-2 text-xs text-slate-900"
                >
                  <option value="">-- Semua Kelas --</option>
                  {classesInYear.map((c) => (
                    <option key={c.CLASS_ID} value={c.CLASS_ID}>
                      {c.CLASS_NAME}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Cari Nama / NIS / No. Ijazah
                </label>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                  <input
                    value={ijazahSearch}
                    onChange={(e) => setIjazahSearch(e.target.value)}
                    placeholder="Ketik nama atau NIS..."
                    className="w-full rounded-lg border border-[#d9ceb4] bg-white py-2 pl-8 pr-3 text-xs text-slate-900"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Override Tanggal Kelulusan (Opsional)
                </label>
                <DateInputDDMMYYYY
                  value={ijazahDateOverride}
                  onChange={setIjazahDateOverride}
                />
              </div>
            </div>

            <div className="max-h-64 overflow-auto rounded-xl border border-[#e6dcc6] bg-white">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-20 border-b border-[#042f24] bg-[#064e3b] font-semibold text-white">
                  <tr>
                    <th className="w-10 px-3 py-2.5 text-center">
                      <input
                        type="checkbox"
                        checked={allSelectedChecked}
                        onChange={toggleSelectAllIjazah}
                        className="h-3.5 w-3.5 accent-[#eab308]"
                      />
                    </th>
                    <th className="px-3 py-2.5">NIS / NISN</th>
                    <th className="px-3 py-2.5">Nama Santri</th>
                    <th className="px-3 py-2.5">Kelas</th>
                    <th className="px-3 py-2.5">Tgl Lulus</th>
                    <th className="px-3 py-2.5">No. Ijazah</th>
                    <th className="px-3 py-2.5 text-right">Pratinjau</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e6dcc6]/60">
                  {ijazahCandidates.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-6 text-center text-xs text-slate-500">
                        Belum ada siswa berstatus <strong>LULUS</strong> di tahun ajaran {workingYear}. Proses kelulusan terlebih dahulu pada tab <strong>Proses Kenaikan Kelas</strong>, atau ubah filter ke <em>Semua Siswa</em>.
                      </td>
                    </tr>
                  ) : (
                    ijazahCandidates.map(({ student: s, className, enrollment }) => {
                      const isPreviewed = s.STUDENT_ID === previewStudentId;
                      return (
                        <tr
                          key={s.STUDENT_ID}
                          className={isPreviewed ? 'bg-emerald-50/70' : 'hover:bg-[#f6f2e8]/40'}
                        >
                          <td className="px-3 py-2 text-center">
                            <input
                              type="checkbox"
                              checked={selectedPrintIds.has(s.STUDENT_ID)}
                              onChange={(e) => {
                                setSelectedPrintIds((prev) => {
                                  const next = new Set(prev);
                                  if (e.target.checked) next.add(s.STUDENT_ID);
                                  else next.delete(s.STUDENT_ID);
                                  return next;
                                });
                              }}
                              className="h-3.5 w-3.5 accent-[#064e3b]"
                            />
                          </td>
                          <td className="px-3 py-2 font-mono text-slate-700">
                            {s.NIS || '-'} / {s.NISN || '-'}
                          </td>
                          <td className="px-3 py-2 font-semibold text-slate-900">
                            {s.NAME}
                            {enrollment?.PROMOTION_RESULT === 'LULUS' && (
                              <span className="ml-2 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-[#064e3b]">
                                LULUS
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-slate-700">{className}</td>
                          <td className="px-3 py-2 font-mono text-slate-600">
                            {ijazahDateOverride || s.STATUS_DATE || '-'}
                          </td>
                          <td className="px-3 py-2">
                            <input
                              type="text"
                              value={diplomaEdits[s.STUDENT_ID] ?? ''}
                              onChange={(e) =>
                                setDiplomaEdits((prev) => ({
                                  ...prev,
                                  [s.STUDENT_ID]: e.target.value,
                                }))
                              }
                              placeholder="Isi No. Ijazah..."
                              className="w-44 rounded border border-[#d9ceb4] bg-white px-2 py-1 font-mono text-xs text-slate-900 focus:border-[#064e3b] focus:outline-none"
                            />
                          </td>
                          <td className="px-3 py-2 text-right">
                            <button
                              type="button"
                              onClick={() => setPreviewStudentId(s.STUDENT_ID)}
                              className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                                isPreviewed
                                  ? 'bg-[#064e3b] text-white'
                                  : 'border border-[#d9ceb4] bg-white text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              {isPreviewed ? 'Sedang Dilihat' : 'Pilih'}
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Interactive Layout & Font Designer + Live A4 Preview */}
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
            {/* Left Designer Panel */}
            <div className="space-y-4 rounded-2xl border border-[#e6dcc6] bg-[#fdfaf3] p-5 xl:col-span-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e6dcc6] pb-3">
                <div className="flex items-center gap-2">
                  <Type className="h-4 w-4 text-[#064e3b]" />
                  <h3 className="text-sm font-bold text-slate-900">
                    Desainer Posisi &amp; Font Ijazah (A4)
                  </h3>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setIjazahConfig(createDefaultIjazahConfig(db.SETTINGS));
                      onToast('info', 'Tata letak dikembalikan ke setelan awal.');
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#d9ceb4] bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>Reset</span>
                  </button>
                  <button
                    type="button"
                    disabled={savingLayout}
                    onClick={handleSaveIjazahLayout}
                    className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-60"
                  >
                    <Save className="h-3 w-3" />
                    <span>{savingLayout ? 'Menyimpan...' : 'Simpan Tata Letak'}</span>
                  </button>
                </div>
              </div>

              {/* Layer Visibility & Blanko Options */}
              <div className="rounded-xl border border-[#e6dcc6] bg-white p-3.5">
                <p className="mb-2 text-xs font-bold text-slate-800">Opsi Tampilan &amp; Blangko</p>
                <div className="grid grid-cols-2 gap-2 text-xs text-slate-700">
                  {[
                    { key: 'blankoOnly' as const, label: 'Hanya Data Isi (Blangko Asli)' },
                    { key: 'showBorder' as const, label: 'Bingkai Ornamen' },
                    { key: 'showWatermark' as const, label: 'Watermark Teks & Logo' },
                    { key: 'showEmblem' as const, label: 'Lambang Garuda' },
                    { key: 'showUnderlines' as const, label: 'Garis Bawah & Titik Dua' },
                    { key: 'showPhotoBox' as const, label: 'Kotak Pasfoto 3x4' },
                    { key: 'showStudentPhoto' as const, label: 'Cetak Foto Santri' },
                  ].map((opt) => (
                    <label key={opt.key} className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={Boolean(ijazahConfig[opt.key])}
                        onChange={(e) =>
                          setIjazahConfig((prev) => ({
                            ...prev,
                            [opt.key]: e.target.checked,
                          }))
                        }
                        className="h-3.5 w-3.5 accent-[#064e3b]"
                      />
                      <span>{opt.label}</span>
                    </label>
                  ))}
                </div>

                {/* Emblem & Photo Position */}
                <div className="mt-3 grid grid-cols-4 gap-2 border-t border-[#e6dcc6]/60 pt-3">
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-600">
                      Y Garuda (mm)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      value={ijazahConfig.emblemYMm}
                      onChange={(e) =>
                        setIjazahConfig((p) => ({ ...p, emblemYMm: Number(e.target.value) || 0 }))
                      }
                      className="mt-0.5 w-full rounded border border-[#d9ceb4] px-2 py-1 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-600">
                      Ukuran Garuda
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min={10}
                      max={45}
                      value={ijazahConfig.emblemSizeMm}
                      onChange={(e) =>
                        setIjazahConfig((p) => ({ ...p, emblemSizeMm: Number(e.target.value) || 22 }))
                      }
                      className="mt-0.5 w-full rounded border border-[#d9ceb4] px-2 py-1 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-600">
                      X Pasfoto (mm)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      value={ijazahConfig.photoBoxXMm}
                      onChange={(e) =>
                        setIjazahConfig((p) => ({ ...p, photoBoxXMm: Number(e.target.value) || 0 }))
                      }
                      className="mt-0.5 w-full rounded border border-[#d9ceb4] px-2 py-1 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-600">
                      Y Pasfoto (mm)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      value={ijazahConfig.photoBoxYMm}
                      onChange={(e) =>
                        setIjazahConfig((p) => ({ ...p, photoBoxYMm: Number(e.target.value) || 0 }))
                      }
                      className="mt-0.5 w-full rounded border border-[#d9ceb4] px-2 py-1 font-mono text-xs"
                    />
                  </div>
                </div>
              </div>

              {/* Global Offset Nudge */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#e6dcc6] bg-white px-3.5 py-2.5">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                  <Move className="h-3.5 w-3.5 text-[#064e3b]" />
                  <span>Geser Semua Elemen (0.5mm):</span>
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => nudgeAllFields(-0.5, 0)}
                    className="rounded border border-[#d9ceb4] px-2 py-1 text-xs font-bold hover:bg-[#f6f2e8]"
                    title="Geser semua ke kiri 0.5mm"
                  >
                    ◀
                  </button>
                  <button
                    type="button"
                    onClick={() => nudgeAllFields(0.5, 0)}
                    className="rounded border border-[#d9ceb4] px-2 py-1 text-xs font-bold hover:bg-[#f6f2e8]"
                    title="Geser semua ke kanan 0.5mm"
                  >
                    ▶
                  </button>
                  <button
                    type="button"
                    onClick={() => nudgeAllFields(0, -0.5)}
                    className="rounded border border-[#d9ceb4] px-2 py-1 text-xs font-bold hover:bg-[#f6f2e8]"
                    title="Geser semua ke atas 0.5mm"
                  >
                    ▲
                  </button>
                  <button
                    type="button"
                    onClick={() => nudgeAllFields(0, 0.5)}
                    className="rounded border border-[#d9ceb4] px-2 py-1 text-xs font-bold hover:bg-[#f6f2e8]"
                    title="Geser semua ke bawah 0.5mm"
                  >
                    ▼
                  </button>
                </div>
              </div>

              {/* Active Element Selector & Detailed Controls */}
              <div className="space-y-3 rounded-xl border border-[#064e3b]/30 bg-white p-4">
                <div>
                  <label className="mb-1 block text-xs font-bold text-[#064e3b]">
                    Pilih Elemen Teks yang Diatur (atau klik langsung di pratinjau)
                  </label>
                  <select
                    value={activeField?.id || ''}
                    onChange={(e) => setSelectedFieldId(e.target.value)}
                    className="w-full rounded-lg border border-[#d9ceb4] bg-[#fdfaf3] px-3 py-2 text-xs font-semibold text-slate-900"
                  >
                    {IJAZAH_FIELD_ORDER.map((fid) => {
                      const f = ijazahConfig.fields[fid];
                      if (!f) return null;
                      return (
                        <option key={fid} value={fid}>
                          {f.label} ({f.visible === false ? 'Tersembunyi' : `${f.xMm}mm, ${f.yMm}mm`})
                        </option>
                      );
                    })}
                  </select>
                </div>

                {activeField && (
                  <div className="space-y-3 border-t border-[#e6dcc6]/60 pt-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-800">{activeField.label}</span>
                      <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                        <input
                          type="checkbox"
                          checked={activeField.visible !== false}
                          onChange={(e) =>
                            updateFieldConfig(activeField.id, { visible: e.target.checked })
                          }
                          className="h-3.5 w-3.5 accent-[#064e3b]"
                        />
                        <span>Tampilkan</span>
                      </label>
                    </div>

                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                        Isi Teks / Variabel
                      </label>
                      <input
                        type="text"
                        value={activeField.text || ''}
                        onChange={(e) =>
                          updateFieldConfig(activeField.id, { text: e.target.value })
                        }
                        className="w-full rounded-lg border border-[#d9ceb4] bg-white px-2.5 py-1.5 text-xs text-slate-900"
                      />
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {IJAZAH_PLACEHOLDER_TOKENS.map((tok) => (
                          <button
                            key={tok}
                            type="button"
                            onClick={() =>
                              updateFieldConfig(activeField.id, {
                                text: `${activeField.text || ''}${activeField.text ? ' ' : ''}${tok}`,
                              })
                            }
                            className="rounded border border-[#e6dcc6] bg-[#fdfaf3] px-1.5 py-0.5 font-mono text-[10px] text-[#064e3b] hover:bg-emerald-50"
                          >
                            {tok}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Horizontal, Vertical, Width */}
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700">
                          Horizontal X (mm)
                        </label>
                        <div className="mt-0.5 flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              updateFieldConfig(activeField.id, {
                                xMm: Math.max(0, Math.round((activeField.xMm - 0.5) * 2) / 2),
                              })
                            }
                            className="rounded border border-[#d9ceb4] px-1.5 py-1 text-xs"
                          >
                            ◀
                          </button>
                          <input
                            type="number"
                            step="0.5"
                            min={0}
                            max={200}
                            value={activeField.xMm}
                            onChange={(e) =>
                              updateFieldConfig(activeField.id, {
                                xMm: Number(e.target.value) || 0,
                              })
                            }
                            className="w-full rounded border border-[#d9ceb4] px-1.5 py-1 font-mono text-xs"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              updateFieldConfig(activeField.id, {
                                xMm: Math.min(200, Math.round((activeField.xMm + 0.5) * 2) / 2),
                              })
                            }
                            className="rounded border border-[#d9ceb4] px-1.5 py-1 text-xs"
                          >
                            ▶
                          </button>
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700">
                          Vertikal Y (mm)
                        </label>
                        <div className="mt-0.5 flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              updateFieldConfig(activeField.id, {
                                yMm: Math.max(0, Math.round((activeField.yMm - 0.5) * 2) / 2),
                              })
                            }
                            className="rounded border border-[#d9ceb4] px-1.5 py-1 text-xs"
                          >
                            ▲
                          </button>
                          <input
                            type="number"
                            step="0.5"
                            min={0}
                            max={290}
                            value={activeField.yMm}
                            onChange={(e) =>
                              updateFieldConfig(activeField.id, {
                                yMm: Number(e.target.value) || 0,
                              })
                            }
                            className="w-full rounded border border-[#d9ceb4] px-1.5 py-1 font-mono text-xs"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              updateFieldConfig(activeField.id, {
                                yMm: Math.min(290, Math.round((activeField.yMm + 0.5) * 2) / 2),
                              })
                            }
                            className="rounded border border-[#d9ceb4] px-1.5 py-1 text-xs"
                          >
                            ▼
                          </button>
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700">
                          Lebar Area (mm)
                        </label>
                        <input
                          type="number"
                          step="1"
                          min={10}
                          max={200}
                          value={activeField.widthMm}
                          onChange={(e) =>
                            updateFieldConfig(activeField.id, {
                              widthMm: Math.max(10, Number(e.target.value) || 40),
                            })
                          }
                          className="mt-0.5 w-full rounded border border-[#d9ceb4] px-2 py-1 font-mono text-xs"
                        />
                      </div>
                    </div>

                    {/* Font Family & Size */}
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-semibold text-slate-700">
                          Jenis Font
                        </label>
                        <select
                          value={activeField.fontFamily}
                          onChange={(e) =>
                            updateFieldConfig(activeField.id, {
                              fontFamily: e.target.value as IjazahFontFamily,
                            })
                          }
                          className="mt-0.5 w-full rounded border border-[#d9ceb4] bg-white px-2 py-1.5 text-xs text-slate-900"
                        >
                          {IJAZAH_FONT_OPTIONS.map((opt) => (
                            <option key={opt.id} value={opt.id}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700">
                          Ukuran Font (pt)
                        </label>
                        <input
                          type="number"
                          step="0.5"
                          min={5}
                          max={48}
                          value={activeField.fontSizePt}
                          onChange={(e) =>
                            updateFieldConfig(activeField.id, {
                              fontSizePt: Math.max(5, Math.min(48, Number(e.target.value) || 10.5)),
                            })
                          }
                          className="mt-0.5 w-full rounded border border-[#d9ceb4] px-2 py-1.5 font-mono text-xs"
                        />
                      </div>
                    </div>

                    {/* Alignment, Weight, Italic, Color */}
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700">
                          Perataan
                        </label>
                        <select
                          value={activeField.align}
                          onChange={(e) =>
                            updateFieldConfig(activeField.id, {
                              align: e.target.value as 'left' | 'center' | 'right',
                            })
                          }
                          className="mt-0.5 w-full rounded border border-[#d9ceb4] bg-white px-2 py-1 text-xs"
                        >
                          <option value="left">Kiri</option>
                          <option value="center">Tengah</option>
                          <option value="right">Kanan</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700">
                          Ketebalan
                        </label>
                        <select
                          value={activeField.fontWeight}
                          onChange={(e) =>
                            updateFieldConfig(activeField.id, {
                              fontWeight: e.target.value as 'normal' | 'semibold' | 'bold',
                            })
                          }
                          className="mt-0.5 w-full rounded border border-[#d9ceb4] bg-white px-2 py-1 text-xs"
                        >
                          <option value="normal">Normal</option>
                          <option value="semibold">SemiBold</option>
                          <option value="bold">Tebal (Bold)</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700">
                          Gaya
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            updateFieldConfig(activeField.id, { italic: !activeField.italic })
                          }
                          className={`mt-0.5 w-full rounded border px-2 py-1 text-xs font-semibold italic ${
                            activeField.italic
                              ? 'border-[#064e3b] bg-[#064e3b] text-white'
                              : 'border-[#d9ceb4] bg-white text-slate-700'
                          }`}
                        >
                          Italic
                        </button>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700">
                          Warna Teks
                        </label>
                        <input
                          type="color"
                          value={activeField.color || '#111827'}
                          onChange={(e) =>
                            updateFieldConfig(activeField.id, { color: e.target.value })
                          }
                          className="mt-0.5 h-7 w-full cursor-pointer rounded border border-[#d9ceb4] bg-white p-0.5"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Right Live Scaled A4 Preview */}
            <div className="flex flex-col rounded-2xl border border-[#e6dcc6] bg-[#fdfaf3] p-4 xl:col-span-7">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={previewIndex <= 0}
                    onClick={() =>
                      previewIndex > 0 &&
                      setPreviewStudentId(ijazahCandidates[previewIndex - 1].student.STUDENT_ID)
                    }
                    className="rounded-lg border border-[#d9ceb4] bg-white p-1.5 text-slate-700 disabled:opacity-40"
                    title="Siswa Sebelumnya"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                  </button>
                  <span className="text-xs font-bold text-slate-900">
                    {activeCandidate
                      ? `${activeCandidate.student.NAME} (${previewIndex + 1}/${ijazahCandidates.length})`
                      : 'Contoh Pratinjau Template Ijazah'}
                  </span>
                  <button
                    type="button"
                    disabled={previewIndex < 0 || previewIndex >= ijazahCandidates.length - 1}
                    onClick={() =>
                      previewIndex >= 0 &&
                      previewIndex < ijazahCandidates.length - 1 &&
                      setPreviewStudentId(ijazahCandidates[previewIndex + 1].student.STUDENT_ID)
                    }
                    className="rounded-lg border border-[#d9ceb4] bg-white p-1.5 text-slate-700 disabled:opacity-40"
                    title="Siswa Berikutnya"
                  >
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-slate-500">
                    Klik atau seret teks pada kertas untuk mengatur posisi
                  </span>
                  <select
                    value={previewScale}
                    onChange={(e) => setPreviewScale(Number(e.target.value))}
                    className="rounded-lg border border-[#d9ceb4] bg-white px-2 py-1 text-xs font-semibold text-slate-800"
                  >
                    <option value={0.55}>Zoom 55%</option>
                    <option value={0.72}>Zoom 72%</option>
                    <option value={0.85}>Zoom 85%</option>
                    <option value={1}>Zoom 100%</option>
                  </select>
                </div>
              </div>

              <div className="flex-1 overflow-auto rounded-xl border border-[#d9ceb4] bg-slate-200/70 p-4">
                <div
                  className="mx-auto shadow-2xl"
                  style={{
                    width: `${210 * previewScale}mm`,
                    height: `${297 * previewScale}mm`,
                  }}
                >
                  <div
                    style={{
                      transform: `scale(${previewScale})`,
                      transformOrigin: 'top left',
                      width: '210mm',
                      height: '297mm',
                    }}
                  >
                    <IjazahSheet
                      student={previewStudent}
                      enrollment={previewEnrollment}
                      settings={db.SETTINGS}
                      config={ijazahConfig}
                      lulusDateOverride={ijazahDateOverride}
                      interactive
                      previewScale={previewScale}
                      selectedFieldId={selectedFieldId}
                      onSelectField={(fid) => fid && setSelectedFieldId(fid)}
                      onMoveField={(fid, xMm, yMm) => updateFieldConfig(fid, { xMm, yMm })}
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
      </TabContentReveal>

      {/* Print Portal (A4 Portrait Full Page) */}
      {printModeIds &&
        printItems.length > 0 &&
        createPortal(
          <div className="print-only hidden">
            {printItems.map(({ student, enrollment }) => (
              <div key={student.STUDENT_ID} className="print-page-break">
                <IjazahSheet
                  student={student}
                  enrollment={{
                    ...(enrollment || {
                      STUDENT_ID: student.STUDENT_ID,
                      CLASS_ID: student.CLASS_ID,
                      ACADEMIC_YEAR: workingYear,
                      STATUS: student.STATUS,
                      PROMOTION_RESULT: 'LULUS',
                      NEXT_CLASS_ID: '',
                      NEXT_ACADEMIC_YEAR: '',
                    }),
                    DIPLOMA_NUMBER:
                      diplomaEdits[student.STUDENT_ID] ?? enrollment?.DIPLOMA_NUMBER ?? '',
                  }}
                  settings={db.SETTINGS}
                  config={ijazahConfig}
                  lulusDateOverride={ijazahDateOverride}
                />
              </div>
            ))}
          </div>,
          document.body
        )}
      <ConfirmModal
        open={undoConfirmScope !== null}
        danger
        title="Batalkan Proses Kenaikan / Kelulusan?"
        message={
          undoConfirmScope?.mode === 'single-class'
            ? `Tindakan ini akan membatalkan keputusan kenaikan/kelulusan pada kelas ${undoConfirmScope.className} (${workingYear}), mengembalikan siswa ke kelas asal dengan status AKTIF, serta membersihkan pendaftaran di tahun ajaran berikutnya yang belum memiliki nilai.`
            : undoConfirmScope?.mode === 'per-class-batch'
              ? savedClassUndoItems.length > 0
                ? `Tindakan ini akan mengembalikan status siswa, kelas, dan keputusan kenaikan/kelulusan ${savedClassUndoItems.length} siswa pada proses per kelas terakhir (${workingYear}) ke kondisi sebelum diproses.`
                : `Tindakan ini akan mereset semua keputusan kenaikan/kelulusan yang sudah diproses pada ${workingYear}, mengaktifkan kembali siswa ke kelas asal, serta menghapus pendaftaran di tahun ajaran berikutnya yang belum memiliki nilai.`
              : savedUndoItems.length > 0 && !selectedStudentFilterId
                ? `Tindakan ini akan mengembalikan status siswa, kelas, dan keputusan kenaikan/kelulusan ${savedUndoItems.length} siswa pada proses terakhir ${sourceClassLabel} (${workingYear}) ke kondisi sebelum diproses.`
                : `Tindakan ini akan mereset keputusan kenaikan/kelulusan pada ${
                    selectedFilterRow
                      ? toProperCase(selectedFilterRow.student.NAME)
                      : sourceClassLabel
                  } (${workingYear}) kembali ke BELUM DIPUTUSKAN, mengaktifkan kembali siswa ke kelas asal, serta menghapus pendaftaran di tahun ajaran berikutnya yang belum memiliki nilai.`
        }
        confirmLabel="Ya, Batalkan (Undo)"
        cancelLabel="Tutup"
        onConfirm={handleUndoPromotion}
        onCancel={() => setUndoConfirmScope(null)}
      />
    </div>
  );
};
