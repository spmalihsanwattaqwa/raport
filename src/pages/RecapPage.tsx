import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Printer, Search } from 'lucide-react';
import { DynamicTabs } from '../components/DynamicTabs';
import { ExcelIcon } from '../components/ExcelIcon';
import { SortableTh } from '../components/SortableTh';
import { TabContentReveal } from '../components/TabContentReveal';
import type { ERaporDatabase, ScoreRoundingMode } from '../types';
import { numberToArabicWords, getGradeCategory } from '../utils/arabic';
import { compareAcademicYears } from '../utils/date';
import { exportRecapToExcel, exportTranscriptToExcel } from '../utils/excel';
import { applyScoreRounding, convertScore, formatScoreNumber } from '../utils/score';
import { SortState, compareSortValues, sortClasses, sortRows, toggleSort } from '../utils/sort';
import { resolveStudentEntryYear, resolveStudentsForYear } from '../utils/students';
import { toProperCase } from '../utils/text';

type RecapSortKey =
  | 'nis'
  | 'name'
  | 'tahfidz'
  | 'total'
  | 'average'
  | 'rank'
  | 'predicate'
  | 'promotion'
  | `sub:${string}`;

type TranscriptSortKey = 'no' | 'subjectName' | 'average' | `period:${number}`;

interface RecapPageProps {
  db: Omit<ERaporDatabase, 'initialized'>;
  workingYear: string;
}

interface TranscriptPeriod {
  key: string;
  year: string;
  semester: 1 | 2;
  label: string;
}

interface TranscriptRow {
  no: number;
  subjectId: string;
  subjectName: string;
  scores: Array<number | null>;
  average: number | null;
}

interface TranscriptTahfidzRow {
  label: string;
  types: string[];
  scores: Array<number | null>;
  average: number | null;
}

interface ClassHistoryRow {
  no: number;
  academicYear: string;
  level: string;
  grade: string;
  className: string;
  homeroomTeacher: string;
  statusLabel: string;
}

interface TranscriptResult {
  periods: TranscriptPeriod[];
  rows: TranscriptRow[];
  tahfidzRow: TranscriptTahfidzRow;
  cumulativeAverage: number;
  classHistory: ClassHistoryRow[];
}

export const RecapPage: React.FC<RecapPageProps> = ({ db, workingYear }) => {
  const [tab, setTab] = useState<'class' | 'transcript' | 'transcript-converted'>('class');
  const roundingMode: ScoreRoundingMode = db.SETTINGS.SCORE_ROUNDING || 'DECIMAL';

  // Tab 1 State
  const classesInYear = useMemo(
    () => sortClasses(db.CLASSES.filter((c) => c.ACADEMIC_YEAR === workingYear && c.ACTIVE)),
    [db.CLASSES, workingYear]
  );
  const [classId, setClassId] = useState(classesInYear[0]?.CLASS_ID || '');
  useEffect(() => {
    if (!classesInYear.some((c) => c.CLASS_ID === classId)) {
      setClassId(classesInYear[0]?.CLASS_ID || '');
    }
  }, [classesInYear, classId]);
  const [semester, setSemester] = useState<1 | 2>(db.SETTINGS.ACTIVE_SEMESTER);
  const [printMode, setPrintMode] = useState<'none' | 'recap' | 'transcript' | 'transcript-converted'>('none');
  const [landscapeZoom, setLandscapeZoom] = useState(1);
  const [transcriptZoom, setTranscriptZoom] = useState(1);
  const legerTableRef = useRef<HTMLTableElement | null>(null);
  const [recapSort, setRecapSort] = useState<SortState<RecapSortKey>>({
    key: 'name',
    direction: 'asc',
  });
  const [transcriptSort, setTranscriptSort] = useState<SortState<TranscriptSortKey>>({
    key: 'no',
    direction: 'asc',
  });

  const selectedClass = useMemo(
    () => db.CLASSES.find((c) => c.CLASS_ID === classId) || null,
    [db.CLASSES, classId]
  );

  const classSubjects = useMemo(() => {
    if (!selectedClass) return [];
    return [...db.SUBJECTS]
      .filter(
        (s) =>
          s.ACTIVE &&
          s.LEVEL.split(',')
            .map((x) => x.trim())
            .includes(selectedClass.LEVEL)
      )
      .sort((a, b) => a.DISPLAY_ORDER - b.DISPLAY_ORDER);
  }, [db.SUBJECTS, selectedClass]);

  const classStudents = useMemo(
    () =>
      resolveStudentsForYear(
        db.STUDENTS,
        db.ENROLLMENTS,
        workingYear,
        db.SETTINGS.ACTIVE_YEAR,
        semester,
        db.CLASSES
      )
        .filter((s) => s.inWorkingYear && s.STATUS === 'AKTIF' && s.CLASS_ID === classId)
        .sort((a, b) => a.NAME.localeCompare(b.NAME)),
    [db.STUDENTS, db.ENROLLMENTS, db.CLASSES, workingYear, db.SETTINGS.ACTIVE_YEAR, semester, classId]
  );

  const recapRows = useMemo(() => {
    const raw = classStudents.map((stu) => {
      const stuScores: Record<string, number | null> = {};
      let totalRaw = 0;
      let count = 0;
      classSubjects.forEach((sub) => {
        const sc = db.SCORES.find(
          (x) =>
            x.STUDENT_ID === stu.STUDENT_ID &&
            x.SUBJECT_ID === sub.SUBJECT_ID &&
            x.SEMESTER === semester &&
            x.ACADEMIC_YEAR === workingYear
        );
        const val = sc?.FINAL_SCORE ?? null;
        stuScores[sub.SUBJECT_ID] = val;
        if (val !== null) {
          totalRaw += val;
          count++;
        }
      });
      const total = applyScoreRounding(totalRaw, roundingMode);
      const average = count > 0 ? applyScoreRounding(total / count, roundingMode) : 0;

      const note = db.TEACHER_NOTES.find(
        (n) =>
          n.STUDENT_ID === stu.STUDENT_ID &&
          n.SEMESTER === semester &&
          n.ACADEMIC_YEAR === workingYear
      );
      const enr = db.ENROLLMENTS.find(
        (e) =>
          e.STUDENT_ID === stu.STUDENT_ID &&
          e.CLASS_ID === classId &&
          e.ACADEMIC_YEAR === workingYear
      );
      const cat = average > 0 ? getGradeCategory(average, db.SETTINGS.GRADE_CATEGORIES, stu.GENDER) : null;

      return {
        student: stu,
        subjectScores: stuScores,
        tahfidzScore: note?.TAHFIDZ_SCORE ?? null,
        total,
        average,
        predicate: cat?.labelArab || '-',
        promotion: enr?.PROMOTION_RESULT || 'BELUM',
      };
    });

    // Rank according to SETTINGS.RANK_BASIS
    const basis = db.SETTINGS.RANK_BASIS || 'TOTAL';
    const sortedForRank = [...raw].sort((a, b) => {
      const va = basis === 'AVERAGE' ? a.average : a.total;
      const vb = basis === 'AVERAGE' ? b.average : b.total;
      return vb - va;
    });

    const rankMap = new Map<string, number>();
    let currentRank = 0;
    let lastVal: number | null = null;
    sortedForRank.forEach((r, idx) => {
      const metric = basis === 'AVERAGE' ? r.average : r.total;
      if (lastVal === null || metric < lastVal) {
        currentRank = idx + 1;
        lastVal = metric;
      }
      rankMap.set(r.student.STUDENT_ID, currentRank);
    });

    return raw.map((r, idx) => ({
      studentId: r.student.STUDENT_ID,
      no: idx + 1,
      nis: r.student.NIS,
      nisn: r.student.NISN,
      name: r.student.NAME,
      gender: r.student.GENDER,
      subjectScores: r.subjectScores,
      tahfidzScore: r.tahfidzScore,
      total: r.total,
      average: r.average,
      rank: rankMap.get(r.student.STUDENT_ID) || idx + 1,
      predicate: r.predicate,
      promotion: r.promotion,
    }));
  }, [
    classStudents,
    classSubjects,
    db.SCORES,
    db.TEACHER_NOTES,
    db.ENROLLMENTS,
    db.SETTINGS.RANK_BASIS,
    db.SETTINGS.GRADE_CATEGORIES,
    roundingMode,
    semester,
    workingYear,
    classId,
  ]);

  const sortedRecapRows = useMemo(() => {
    const sorted = [...recapRows].sort((a, b) => {
      if (recapSort.key.startsWith('sub:')) {
        const subId = recapSort.key.slice(4);
        return compareSortValues(
          a.subjectScores[subId] ?? null,
          b.subjectScores[subId] ?? null,
          recapSort.direction
        );
      }
      switch (recapSort.key) {
        case 'nis':
          return compareSortValues(a.nis || a.nisn, b.nis || b.nisn, recapSort.direction);
        case 'name':
          return compareSortValues(a.name, b.name, recapSort.direction);
        case 'tahfidz':
          return compareSortValues(a.tahfidzScore, b.tahfidzScore, recapSort.direction);
        case 'total':
          return compareSortValues(a.total, b.total, recapSort.direction);
        case 'average':
          return compareSortValues(a.average, b.average, recapSort.direction);
        case 'rank':
          return compareSortValues(a.rank, b.rank, recapSort.direction);
        case 'predicate':
          return compareSortValues(a.predicate, b.predicate, recapSort.direction);
        case 'promotion':
          return compareSortValues(a.promotion, b.promotion, recapSort.direction);
        default:
          return 0;
      }
    });
    return sorted.map((r, idx) => ({ ...r, no: idx + 1 }));
  }, [recapRows, recapSort]);

  const studentExtraYearsMap = useMemo(() => {
    const m = new Map<string, string[]>();
    const add = (sid: string, yr: string) => {
      if (!sid || !yr) return;
      const arr = m.get(sid);
      if (arr) arr.push(yr);
      else m.set(sid, [yr]);
    };
    db.SCORES.forEach((x) => add(x.STUDENT_ID, x.ACADEMIC_YEAR));
    db.RECAP.forEach((x) => add(x.STUDENT_ID, x.ACADEMIC_YEAR));
    db.TEACHER_NOTES.forEach((x) => add(x.STUDENT_ID, x.ACADEMIC_YEAR));
    db.EXTRACURRICULAR.forEach((x) => add(x.STUDENT_ID, x.ACADEMIC_YEAR));
    db.REPORT_FILES.forEach((x) => add(x.STUDENT_ID, x.ACADEMIC_YEAR));
    return m;
  }, [db.SCORES, db.RECAP, db.TEACHER_NOTES, db.EXTRACURRICULAR, db.REPORT_FILES]);

  // Tab 2 & 3 Shared Student Selector (only students whose entryYear <= workingYear)
  const sortedAllStudents = useMemo(
    () =>
      db.STUDENTS.filter((s) => {
        const entryYear = resolveStudentEntryYear(
          s,
          db.ENROLLMENTS,
          db.SETTINGS.ACTIVE_YEAR,
          studentExtraYearsMap.get(s.STUDENT_ID)
        );
        return !entryYear || !workingYear || compareAcademicYears(entryYear, workingYear) <= 0;
      }).sort((a, b) =>
        toProperCase(a.NAME).localeCompare(toProperCase(b.NAME), 'id', { sensitivity: 'base' })
      ),
    [db.STUDENTS, db.ENROLLMENTS, db.SETTINGS.ACTIVE_YEAR, workingYear, studentExtraYearsMap]
  );

  const [studentQuery, setStudentQuery] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState(
    () => sortedAllStudents[0]?.STUDENT_ID || ''
  );

  useEffect(() => {
    if (
      sortedAllStudents.length > 0 &&
      !sortedAllStudents.some((s) => s.STUDENT_ID === selectedStudentId)
    ) {
      setSelectedStudentId(sortedAllStudents[0].STUDENT_ID);
    } else if (sortedAllStudents.length === 0 && selectedStudentId) {
      setSelectedStudentId('');
    }
  }, [sortedAllStudents, selectedStudentId]);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const studentDropdownRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!dropdownOpen) return;
    const onDocDown = (e: MouseEvent) => {
      if (studentDropdownRef.current && !studentDropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocDown);
    return () => document.removeEventListener('mousedown', onDocDown);
  }, [dropdownOpen]);

  const filteredStudentsForSearch = useMemo(() => {
    const q = studentQuery.trim().toLowerCase();
    return sortedAllStudents.filter((s) =>
      q ? `${s.NAME} ${s.NIS} ${s.NISN} ${s.REGENCY}`.toLowerCase().includes(q) : true
    );
  }, [sortedAllStudents, studentQuery]);

  const transcriptStudent = useMemo(
    () => sortedAllStudents.find((s) => s.STUDENT_ID === selectedStudentId) || null,
    [sortedAllStudents, selectedStudentId]
  );

  const buildTranscriptData = useMemo(() => {
    const entryYear = transcriptStudent
      ? resolveStudentEntryYear(
          transcriptStudent,
          db.ENROLLMENTS,
          db.SETTINGS.ACTIVE_YEAR,
          studentExtraYearsMap.get(transcriptStudent.STUDENT_ID)
        )
      : '';
    const isYearAllowed = (yr: string) =>
      Boolean(yr) && (!entryYear || compareAcademicYears(yr, entryYear) >= 0);

    const buildClassHistory = (): ClassHistoryRow[] => {
      if (!transcriptStudent) return [];
      const classMap = new Map(db.CLASSES.map((c) => [c.CLASS_ID, c]));

      type YearEntry = {
        academicYear: string;
        classId: string;
        statusLabel: string;
      };
      const byYear = new Map<string, YearEntry>();

      const formatStatusLabel = (
        promo?: string,
        gradPath?: string,
        nextClassId?: string,
        diplomaNumber?: string,
        status?: string
      ): string => {
        if (promo === 'LULUS') {
          const pathText =
            gradPath === 'KE_ULYA'
              ? 'Ke Jenjang Ulya'
              : gradPath === 'KHIDMAH'
              ? 'Khidmah'
              : gradPath === 'PINDAH'
              ? 'Pindah'
              : '';
          const parts = ['Lulus'];
          if (pathText) parts.push(`(${pathText})`);
          if (diplomaNumber) parts.push(`· No. Ijazah: ${diplomaNumber}`);
          return parts.join(' ');
        }
        if (promo === 'NAIK') {
          const nextCls = nextClassId ? classMap.get(nextClassId)?.CLASS_NAME : '';
          return nextCls ? `Naik Kelas → ${nextCls}` : 'Naik Kelas';
        }
        if (promo === 'TINGGAL') return 'Tinggal Kelas';
        if (promo === 'PINDAH') return 'Pindah Sekolah';
        return status === 'NONAKTIF' ? 'Nonaktif' : 'Aktif';
      };

      // 1. Primary source: ENROLLMENTS (forward-only from entryYear)
      const validEnrollments = db.ENROLLMENTS.filter(
        (e) => e.STUDENT_ID === transcriptStudent.STUDENT_ID && isYearAllowed(e.ACADEMIC_YEAR)
      );
      validEnrollments.forEach((e) => {
        byYear.set(e.ACADEMIC_YEAR, {
          academicYear: e.ACADEMIC_YEAR,
          classId: e.CLASS_ID,
          statusLabel: formatStatusLabel(
            e.PROMOTION_RESULT,
            e.GRADUATION_PATH,
            e.NEXT_CLASS_ID,
            e.DIPLOMA_NUMBER,
            e.STATUS
          ),
        });
      });

      // 2. Fallback from RECAP, TEACHER_NOTES, SCORES for years >= entryYear without enrollment
      const inferFromRecords = (year: string, cId: string) => {
        if (!year || !cId || byYear.has(year) || !isYearAllowed(year)) return;
        byYear.set(year, {
          academicYear: year,
          classId: cId,
          statusLabel: year === db.SETTINGS.ACTIVE_YEAR && transcriptStudent.STATUS === 'NONAKTIF'
            ? 'Nonaktif'
            : 'Aktif',
        });
      };

      db.RECAP.filter((r) => r.STUDENT_ID === transcriptStudent.STUDENT_ID).forEach((r) =>
        inferFromRecords(r.ACADEMIC_YEAR, r.CLASS_ID)
      );
      db.TEACHER_NOTES.filter((n) => n.STUDENT_ID === transcriptStudent.STUDENT_ID).forEach((n) =>
        inferFromRecords(n.ACADEMIC_YEAR, n.CLASS_ID)
      );
      db.SCORES.filter((s) => s.STUDENT_ID === transcriptStudent.STUDENT_ID).forEach((s) =>
        inferFromRecords(s.ACADEMIC_YEAR, s.CLASS_ID)
      );

      // 3. Fallback for legacy active-year students with zero enrollments anywhere
      if (
        transcriptStudent.CLASS_ID &&
        db.SETTINGS.ACTIVE_YEAR &&
        isYearAllowed(db.SETTINGS.ACTIVE_YEAR) &&
        !byYear.has(db.SETTINGS.ACTIVE_YEAR) &&
        validEnrollments.length === 0
      ) {
        byYear.set(db.SETTINGS.ACTIVE_YEAR, {
          academicYear: db.SETTINGS.ACTIVE_YEAR,
          classId: transcriptStudent.CLASS_ID,
          statusLabel: transcriptStudent.STATUS === 'NONAKTIF' ? 'Nonaktif' : 'Aktif',
        });
      }

      return Array.from(byYear.values())
        .sort((a, b) => compareAcademicYears(a.academicYear, b.academicYear))
        .map((entry, idx) => {
          const cls = classMap.get(entry.classId);
          return {
            no: idx + 1,
            academicYear: entry.academicYear,
            level: cls?.LEVEL || '-',
            grade: cls?.GRADE || '-',
            className: cls?.CLASS_NAME || entry.classId || '-',
            homeroomTeacher: cls?.HOMEROOM_TEACHER || '-',
            statusLabel: entry.statusLabel,
          };
        });
    };

    const classHistory = buildClassHistory();

    const compute = (converted: boolean): TranscriptResult => {
      if (!transcriptStudent) {
        return {
          periods: [],
          rows: [],
          tahfidzRow: { label: "TAHFIDZ AL-QUR'AN", types: [], scores: [], average: null },
          cumulativeAverage: 0,
          classHistory: [],
        };
      }

      const periodKeys = new Set<string>();
      db.SCORES.filter(
        (sc) => sc.STUDENT_ID === transcriptStudent.STUDENT_ID && isYearAllowed(sc.ACADEMIC_YEAR)
      ).forEach((sc) => {
        periodKeys.add(`${sc.ACADEMIC_YEAR}::${sc.SEMESTER}`);
      });
      db.TEACHER_NOTES.filter(
        (tn) =>
          tn.STUDENT_ID === transcriptStudent.STUDENT_ID &&
          isYearAllowed(tn.ACADEMIC_YEAR) &&
          tn.TAHFIDZ_SCORE !== null &&
          tn.TAHFIDZ_SCORE !== undefined
      ).forEach((tn) => {
        periodKeys.add(`${tn.ACADEMIC_YEAR}::${tn.SEMESTER}`);
      });

      const periods: TranscriptPeriod[] = Array.from(periodKeys)
        .map((k) => {
          const [yr, sem] = k.split('::');
          return {
            key: k,
            year: yr,
            semester: Number(sem) as 1 | 2,
            label: `${yr} · Sem ${sem}`,
          };
        })
        .sort((a, b) => compareAcademicYears(a.year, b.year) || a.semester - b.semester);

      const subjectIdsWithScores = new Set(
        db.SCORES.filter(
          (sc) => sc.STUDENT_ID === transcriptStudent.STUDENT_ID && isYearAllowed(sc.ACADEMIC_YEAR)
        ).map((sc) => sc.SUBJECT_ID)
      );
      const subjects = [...db.SUBJECTS]
        .filter((s) => subjectIdsWithScores.has(s.SUBJECT_ID) || s.ACTIVE)
        .sort((a, b) => a.DISPLAY_ORDER - b.DISPLAY_ORDER);

      const rows: TranscriptRow[] = subjects.map((sub, idx) => {
        const scores = periods.map((p) => {
          const sc = db.SCORES.find(
            (x) =>
              x.STUDENT_ID === transcriptStudent.STUDENT_ID &&
              x.SUBJECT_ID === sub.SUBJECT_ID &&
              x.ACADEMIC_YEAR === p.year &&
              x.SEMESTER === p.semester
          );
          const raw = sc?.FINAL_SCORE ?? null;
          if (raw === null) return null;
          return converted ? convertScore(raw, db.SETTINGS) : applyScoreRounding(raw, roundingMode);
        });
        const valid = scores.filter((v): v is number => v !== null);
        const average =
          valid.length > 0
            ? applyScoreRounding(valid.reduce((a, b) => a + b, 0) / valid.length, roundingMode)
            : null;
        return {
          no: idx + 1,
          subjectId: sub.SUBJECT_ID,
          subjectName: sub.SUBJECT_NAME.toUpperCase(),
          scores,
          average,
        };
      });

      const tahfidzTypes: string[] = [];
      const tahfidzScores = periods.map((p) => {
        const note = db.TEACHER_NOTES.find(
          (tn) =>
            tn.STUDENT_ID === transcriptStudent.STUDENT_ID &&
            tn.ACADEMIC_YEAR === p.year &&
            tn.SEMESTER === p.semester
        );
        tahfidzTypes.push(note?.TAHFIDZ_TYPE || '');
        const raw = note?.TAHFIDZ_SCORE ?? null;
        if (raw === null || raw === undefined) return null;
        return converted ? convertScore(raw, db.SETTINGS) : applyScoreRounding(raw, roundingMode);
      });
      const validTahfidz = tahfidzScores.filter((v): v is number => v !== null);
      const tahfidzAverage =
        validTahfidz.length > 0
          ? applyScoreRounding(
              validTahfidz.reduce((a, b) => a + b, 0) / validTahfidz.length,
              roundingMode
            )
          : null;

      const sortedRowsForTranscript = [...rows].sort((a, b) => {
        if (transcriptSort.key.startsWith('period:')) {
          const idx = Number(transcriptSort.key.slice(7));
          return compareSortValues(a.scores[idx] ?? null, b.scores[idx] ?? null, transcriptSort.direction);
        }
        switch (transcriptSort.key) {
          case 'no':
            return compareSortValues(a.no, b.no, transcriptSort.direction);
          case 'subjectName':
            return compareSortValues(a.subjectName, b.subjectName, transcriptSort.direction);
          case 'average':
            return compareSortValues(a.average, b.average, transcriptSort.direction);
          default:
            return 0;
        }
      });

      const allValidAvgs = rows.map((r) => r.average).filter((v): v is number => v !== null);
      const cumulativeAverage =
        allValidAvgs.length > 0
          ? applyScoreRounding(
              allValidAvgs.reduce((a, b) => a + b, 0) / allValidAvgs.length,
              roundingMode
            )
          : 0;

      return {
        periods,
        rows: sortedRowsForTranscript,
        tahfidzRow: {
          label: "TAHFIDZ AL-QUR'AN",
          types: tahfidzTypes,
          scores: tahfidzScores,
          average: tahfidzAverage,
        },
        cumulativeAverage,
        classHistory,
      };
    };
    return {
      raw: compute(false),
      converted: compute(true),
    };
  }, [
    transcriptStudent,
    db.SCORES,
    db.TEACHER_NOTES,
    db.SUBJECTS,
    db.CLASSES,
    db.ENROLLMENTS,
    db.RECAP,
    db.SETTINGS,
    roundingMode,
    transcriptSort,
    studentExtraYearsMap,
  ]);

  const activePrintTranscript =
    printMode === 'transcript-converted' ? buildTranscriptData.converted : buildTranscriptData.raw;

  const handlePrintRecap = () => {
    if (!selectedClass) return;
    const tableWidth = legerTableRef.current?.scrollWidth || 980;
    const targetWidth = 1010;
    const zoom = tableWidth > targetWidth ? Math.max(0.5, targetWidth / tableWidth) : 1;
    setLandscapeZoom(zoom);
    setPrintMode('recap');

    const prevTitle = document.title;
    document.title = `${selectedClass.CLASS_NAME}-Semester ${semester}-${workingYear.replace('/', '-')}`;
    setTimeout(() => {
      window.print();
      setTimeout(() => {
        document.title = prevTitle;
        setPrintMode('none');
      }, 400);
    }, 150);
  };

  const handlePrintTranscript = (converted: boolean) => {
    if (!transcriptStudent) return;
    const data = converted ? buildTranscriptData.converted : buildTranscriptData.raw;
    const periodsCount = data.periods.length;
    const historyExtraRows = !converted ? Math.max(0, data.classHistory.length + 2) : 0;
    const rowsCount = data.rows.length + 1 + historyExtraRows;
    const maxSubjectLen = Math.max(
      data.tahfidzRow.label.length,
      data.rows.reduce((m, r) => Math.max(m, r.subjectName.length), 14)
    );
    const estWidth = 32 + (maxSubjectLen * 6.6 + 24) + periodsCount * 62;
    const colFactor = estWidth > 710 ? 710 / estWidth : 1;
    const rowFactor = rowsCount > 28 ? 28 / rowsCount : 1;
    const autoZoom = Math.max(0.55, Math.min(1, colFactor, rowFactor));

    const mode = converted ? 'transcript-converted' : 'transcript';
    setTranscriptZoom(autoZoom);
    setPrintMode(mode);

    const prevTitle = document.title;
    document.title = `${transcriptStudent.NAME}-${transcriptStudent.NISN || transcriptStudent.NIS}-${
      converted ? 'trskp-konversi' : 'trskp'
    }`;

    setTimeout(() => {
      window.print();
      setTimeout(() => {
        document.title = prevTitle;
        setPrintMode('none');
        setTranscriptZoom(1);
      }, 400);
    }, 150);
  };

  const renderStudentSelectorAndTranscript = (isConverted: boolean) => {
    const data = isConverted ? buildTranscriptData.converted : buildTranscriptData.raw;
    return (
      <div className="space-y-4">
        <div className="relative z-30 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#e6dcc6] bg-[#fdfaf3] p-4">
          {/* Searchable Student Selector */}
          <div ref={studentDropdownRef} className="relative w-full max-w-md">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                value={
                  dropdownOpen
                    ? studentQuery
                    : transcriptStudent
                    ? `${toProperCase(transcriptStudent.NAME)}${
                        transcriptStudent.REGENCY
                          ? ` — ${toProperCase(transcriptStudent.REGENCY)}`
                          : ''
                      }`
                    : ''
                }
                onFocus={() => {
                  setStudentQuery('');
                  setDropdownOpen(true);
                }}
                onChange={(e) => {
                  setStudentQuery(e.target.value);
                  setDropdownOpen(true);
                }}
                placeholder="Cari nama / kabupaten / NIS..."
                className="w-full rounded-lg border border-[#d9ceb4] bg-white py-2 pl-9 pr-3 text-sm font-medium text-slate-900 focus:border-[#064e3b] focus:outline-none"
              />
            </div>
            {dropdownOpen && (
              <div className="search-dropdown-popover absolute z-50 mt-1.5 max-h-72 w-full overflow-y-auto rounded-xl border border-[#d9ceb4] shadow-2xl">
                {filteredStudentsForSearch.map((s, idx) => (
                  <button
                    key={s.STUDENT_ID}
                    type="button"
                    data-selected={s.STUDENT_ID === selectedStudentId ? 'true' : undefined}
                    onClick={() => {
                      setSelectedStudentId(s.STUDENT_ID);
                      setDropdownOpen(false);
                    }}
                    className="search-dropdown-item no-hud flex w-full items-center justify-between gap-3 border-b px-3.5 py-2.5 text-left text-sm transition-colors last:border-b-0"
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <span className="w-6 shrink-0 font-mono text-xs font-semibold text-slate-600 tabular-nums">
                        {idx + 1}.
                      </span>
                      <span className="truncate font-semibold text-slate-900">
                        {toProperCase(s.NAME)}
                      </span>
                    </span>
                    <span className="shrink-0 text-right font-mono text-xs text-slate-600">
                      {s.NIS ? `${s.NIS} · ` : ''}
                      {s.REGENCY ? toProperCase(s.REGENCY) : '-'}
                    </span>
                  </button>
                ))}
                {filteredStudentsForSearch.length === 0 && (
                  <div className="p-3 text-center text-xs font-medium text-slate-600">
                    Siswa tidak ditemukan.
                  </div>
                )}
              </div>
            )}
          </div>

          {transcriptStudent && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  exportTranscriptToExcel({
                    fileName: `${transcriptStudent.NAME}-${transcriptStudent.NISN || transcriptStudent.NIS}-${
                      isConverted ? 'trskp-konversi' : 'trskp'
                    }`,
                    studentName: transcriptStudent.NAME,
                    nisn: transcriptStudent.NISN || transcriptStudent.NIS,
                    periods: data.periods,
                    rows: data.rows,
                    tahfidzRow: data.tahfidzRow,
                    cumulativeAverage: data.cumulativeAverage,
                    classHistory: isConverted ? undefined : data.classHistory,
                    sheetName: isConverted ? 'Transkrip_Konversi' : 'Transkrip_Nilai',
                  })
                }
                title="Ekspor Transkrip ke Excel"
                aria-label="Ekspor Transkrip ke Excel"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#d9ceb4] bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                <ExcelIcon className="h-4 w-4" />
                <span>Ekspor</span>
              </button>
              <button
                type="button"
                onClick={() => handlePrintTranscript(isConverted)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#064e3b] px-4 py-2 text-xs font-semibold text-white hover:bg-[#042f24]"
              >
                <Printer className="h-4 w-4" />
                <span>
                  {isConverted ? 'Cetak PDF Transkrip Konversi' : 'Cetak PDF Transkrip'}
                </span>
              </button>
            </div>
          )}
        </div>

        {isConverted && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-2.5 text-xs text-[#042f24]">
            <span>
              <strong>Rumus Konversi Aktif:</strong> Nilai Asli ({db.SETTINGS.CONVERSION_ORIG_MIN ?? 0}–
              {db.SETTINGS.CONVERSION_ORIG_MAX ?? 100}) → Nilai Konversi (
              {db.SETTINGS.CONVERSION_TARGET_MIN ?? 75}–{db.SETTINGS.CONVERSION_TARGET_MAX ?? 95})
            </span>
            <span className="font-mono font-semibold">
              Mode: {roundingMode === 'ROUND' ? 'Pembulatan' : 'Desimal (Koma)'}
            </span>
          </div>
        )}

        {transcriptStudent && (
          <div className="space-y-4 rounded-2xl border border-[#e6dcc6] bg-[#fdfaf3] p-5">
            {/* Student Identity Summary — WITHOUT "Kelas Saat Ini" text */}
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#e6dcc6] pb-4">
              <div>
                <h3 className="text-base font-bold uppercase text-slate-900">
                  {transcriptStudent.NAME}
                </h3>
                <p className="font-mono text-xs text-slate-600">
                  NIS: {transcriptStudent.NIS || '-'} · NISN: {transcriptStudent.NISN || '-'}
                </p>
              </div>
              <div className="text-right">
                <p className="text-xs text-slate-600">
                  {isConverted ? 'Rata-rata Kumulatif (Konversi)' : 'Rata-rata Kumulatif'}
                </p>
                <p className="font-mono text-xl font-bold text-[#064e3b]">
                  {formatScoreNumber(data.cumulativeAverage, roundingMode, true)}{' '}
                  <span className="font-arabic text-base text-slate-800">
                    ({numberToArabicWords(data.cumulativeAverage)})
                  </span>
                </p>
              </div>
            </div>

            {/* Matrix Table — No, Mapel (UPPERCASE), Rata-rata, Nilai Semester */}
            <div className="max-h-[65vh] overflow-auto rounded-xl border border-[#e6dcc6]">
              <table
                className="table-auto text-left text-sm"
                style={{ display: 'inline-table', width: 'auto' }}
              >
                <thead className="sticky top-0 z-20 bg-[#064e3b] text-white">
                  <tr className="border-b border-[#042f24] bg-[#064e3b] text-xs font-semibold text-white">
                    <SortableTh
                      label="No"
                      sortKey="no"
                      sort={transcriptSort}
                      onSort={(k, d) => setTranscriptSort((p) => toggleSort(p, k, d))}
                      align="center"
                      className="whitespace-nowrap px-2.5 py-2.5 text-center"
                    />
                    <SortableTh
                      label="Mata Pelajaran"
                      sortKey="subjectName"
                      sort={transcriptSort}
                      onSort={(k, d) => setTranscriptSort((p) => toggleSort(p, k, d))}
                      className="whitespace-nowrap px-3 py-2.5"
                    />
                    <SortableTh
                      label="Rata-rata"
                      sortKey="average"
                      sort={transcriptSort}
                      onSort={(k, d) => setTranscriptSort((p) => toggleSort(p, k, d))}
                      defaultDir="desc"
                      align="right"
                      className="whitespace-nowrap px-3 py-2.5 text-right"
                    />
                    {data.periods.map((p, idx) => (
                      <SortableTh
                        key={p.key}
                        label={
                          <span className="leading-tight">
                            <span className="block">Sem {p.semester}</span>
                            <span className="block text-[10px] font-normal text-emerald-100/90">
                              {p.year}
                            </span>
                          </span>
                        }
                        sortKey={`period:${idx}`}
                        sort={transcriptSort}
                        onSort={(k, d) => setTranscriptSort((p2) => toggleSort(p2, k, d))}
                        defaultDir="desc"
                        align="center"
                        className="whitespace-nowrap px-2.5 py-2 text-center font-mono"
                      />
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e6dcc6]/70">
                  {data.rows.map((r, rowIdx) => (
                    <tr key={r.subjectId} className="hover:bg-[#f6f2e8]/60">
                      <td className="whitespace-nowrap px-2.5 py-2 text-center font-mono text-xs">
                        {rowIdx + 1}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 font-semibold uppercase text-slate-900">
                        {r.subjectName}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right font-mono font-bold text-[#064e3b] tabular-nums">
                        {r.average !== null ? formatScoreNumber(r.average, roundingMode, true) : '-'}
                      </td>
                      {r.scores.map((sc, idx) => (
                        <td
                          key={idx}
                          className="whitespace-nowrap px-2.5 py-2 text-center font-mono tabular-nums"
                        >
                          {formatScoreNumber(sc, roundingMode)}
                        </td>
                      ))}
                    </tr>
                  ))}
                  {/* Baris Tahfidz Al-Qur'an */}
                  <tr className="border-t-2 border-[#d9ceb4] bg-emerald-50/40 font-semibold">
                    <td className="whitespace-nowrap px-2.5 py-2 text-center font-mono text-xs text-[#064e3b]">
                      {data.rows.length + 1}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 font-bold uppercase text-[#064e3b]">
                      {data.tahfidzRow.label}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right font-mono font-bold text-[#064e3b] tabular-nums">
                      {data.tahfidzRow.average !== null
                        ? formatScoreNumber(data.tahfidzRow.average, roundingMode, true)
                        : '-'}
                    </td>
                    {data.tahfidzRow.scores.map((sc, idx) => (
                      <td
                        key={idx}
                        title={data.tahfidzRow.types[idx] || undefined}
                        className="whitespace-nowrap px-2.5 py-2 text-center font-mono tabular-nums text-[#064e3b]"
                      >
                        {formatScoreNumber(sc, roundingMode)}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Tabel Riwayat Jenjang dan Kelas — Khusus Transkrip Nilai Asli */}
            {!isConverted && (
              <div className="border-t border-[#e6dcc6] pt-4">
                <h4 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-[#064e3b]">
                  Riwayat Jenjang dan Kelas
                </h4>
                <div className="max-h-64 overflow-auto">
                  <table
                    className="table-auto text-left text-xs"
                    style={{ display: 'inline-table', width: 'auto' }}
                  >
                    <thead className="sticky top-0 z-20 bg-[#064e3b] text-white">
                      <tr className="border-b border-[#042f24] bg-[#064e3b] font-semibold text-white">
                        <th className="whitespace-nowrap px-2.5 py-2 text-center">No</th>
                        <th className="whitespace-nowrap px-3 py-2">Tahun Ajaran</th>
                        <th className="whitespace-nowrap px-3 py-2">Jenjang</th>
                        <th className="whitespace-nowrap px-3 py-2">Kelas</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#e6dcc6]/70">
                      {data.classHistory.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="px-4 py-4 text-center text-slate-500">
                            Belum ada riwayat kelas tercatat.
                          </td>
                        </tr>
                      ) : (
                        data.classHistory.map((h) => (
                          <tr
                            key={`${h.no}-${h.academicYear}-${h.className}`}
                            className="hover:bg-[#f6f2e8]/60"
                          >
                            <td className="whitespace-nowrap px-2.5 py-2 text-center font-mono">
                              {h.no}
                            </td>
                            <td className="whitespace-nowrap px-3 py-2 font-mono font-semibold text-slate-900">
                              {h.academicYear}
                            </td>
                            <td className="whitespace-nowrap px-3 py-2 font-semibold text-[#064e3b]">
                              {h.level}
                            </td>
                            <td className="whitespace-nowrap px-3 py-2 font-semibold text-slate-900">
                              {h.className}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      {printMode === 'recap' && (
        <style>{`@media print { @page { size: A4 landscape; margin: 6mm; } }`}</style>
      )}
      {(printMode === 'transcript' || printMode === 'transcript-converted') && (
        <style>{`@media print { @page { size: A4 portrait; margin: 10mm; } }`}</style>
      )}

      <div className="no-print space-y-5">
        {/* Sub-tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <DynamicTabs
            layoutId="recap-main-tabs"
            value={tab}
            onChange={setTab}
            tabs={[
              { id: 'class', label: 'Rekapitulasi Kelas & Semester' },
              { id: 'transcript', label: 'Transkrip Nilai Siswa (Multi-Semester)' },
              { id: 'transcript-converted', label: 'Transkrip Nilai Siswa (Konversi)' },
            ]}
          />
        </div>

        {/* TAB 1: Rekapitulasi Kelas */}
        <TabContentReveal activeKey={tab}>
        {tab === 'class' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#e6dcc6] bg-[#fdfaf3] p-4">
              <div className="flex flex-wrap items-center gap-3">
                <select
                  value={classId}
                  onChange={(e) => setClassId(e.target.value)}
                  className="rounded-lg border border-[#d9ceb4] bg-white px-3 py-2 text-sm font-semibold text-slate-900"
                >
                  {classesInYear.map((c) => (
                    <option key={c.CLASS_ID} value={c.CLASS_ID}>
                      {c.CLASS_NAME}
                    </option>
                  ))}
                </select>
                <select
                  value={semester}
                  onChange={(e) => setSemester(Number(e.target.value) as 1 | 2)}
                  className="rounded-lg border border-[#d9ceb4] bg-white px-3 py-2 text-sm text-slate-900"
                >
                  <option value={1}>Semester 1</option>
                  <option value={2}>Semester 2</option>
                </select>
                <span className="text-xs text-slate-600">
                  Basis Peringkat:{' '}
                  <strong className="text-[#064e3b]">
                    {db.SETTINGS.RANK_BASIS === 'AVERAGE' ? 'Rata-rata Nilai' : 'Total Nilai'}
                  </strong>
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!selectedClass || sortedRecapRows.length === 0}
                  onClick={() =>
                    selectedClass &&
                    exportRecapToExcel({
                      fileName: `${selectedClass.CLASS_NAME}-Semester ${semester}-${workingYear.replace('/', '-')}`,
                      className: selectedClass.CLASS_NAME,
                      semester,
                      academicYear: workingYear,
                      subjects: classSubjects,
                      rows: sortedRecapRows,
                    })
                  }
                  title="Ekspor Rekap ke Excel"
                  aria-label="Ekspor Rekap ke Excel"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#d9ceb4] bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                >
                  <ExcelIcon className="h-4 w-4" />
                  <span>Ekspor</span>
                </button>
                <button
                  type="button"
                  disabled={!selectedClass || sortedRecapRows.length === 0}
                  onClick={handlePrintRecap}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#064e3b] px-4 py-2 text-xs font-semibold text-white hover:bg-[#042f24]"
                >
                  <Printer className="h-4 w-4" />
                  <span>Cetak PDF A4 Landscape</span>
                </button>
              </div>
            </div>

            <div className="overflow-hidden rounded-2xl border border-[#e6dcc6] bg-[#fdfaf3]">
              <div className="max-h-[70vh] overflow-auto">
                <table ref={legerTableRef} className="w-full text-left text-xs">
                  <thead className="sticky top-0 z-20 bg-[#064e3b] text-white">
                    <tr className="border-b border-[#042f24] bg-[#064e3b] font-semibold text-white">
                      <th className="px-2.5 py-3 text-center">No</th>
                      <SortableTh
                        label="NIS"
                        sortKey="nis"
                        sort={recapSort}
                        onSort={(k, d) => setRecapSort((p) => toggleSort(p, k, d))}
                        className="px-2.5 py-3"
                      />
                      <SortableTh
                        label="Nama Siswa"
                        sortKey="name"
                        sort={recapSort}
                        onSort={(k, d) => setRecapSort((p) => toggleSort(p, k, d))}
                        className="min-w-[160px] px-2.5 py-3"
                      />
                      {classSubjects.map((sub) => (
                        <SortableTh
                          key={sub.SUBJECT_ID}
                          label={
                            <span className="max-w-[70px] truncate" title={sub.SUBJECT_NAME}>
                              {sub.CODE || sub.SUBJECT_NAME}
                            </span>
                          }
                          sortKey={`sub:${sub.SUBJECT_ID}`}
                          sort={recapSort}
                          onSort={(k, d) => setRecapSort((p) => toggleSort(p, k, d))}
                          defaultDir="desc"
                          align="center"
                          className="px-2 py-3 text-center"
                          title={sub.SUBJECT_NAME}
                        />
                      ))}
                      <SortableTh
                        label="Tahfidz"
                        sortKey="tahfidz"
                        sort={recapSort}
                        onSort={(k, d) => setRecapSort((p) => toggleSort(p, k, d))}
                        defaultDir="desc"
                        align="center"
                        className="px-2 py-3 text-center"
                      />
                      <SortableTh
                        label="Total"
                        sortKey="total"
                        sort={recapSort}
                        onSort={(k, d) => setRecapSort((p) => toggleSort(p, k, d))}
                        defaultDir="desc"
                        align="right"
                        className="px-2.5 py-3 text-right"
                      />
                      <SortableTh
                        label="Rata²"
                        sortKey="average"
                        sort={recapSort}
                        onSort={(k, d) => setRecapSort((p) => toggleSort(p, k, d))}
                        defaultDir="desc"
                        align="right"
                        className="px-2.5 py-3 text-right"
                      />
                      <SortableTh
                        label="Peringkat"
                        sortKey="rank"
                        sort={recapSort}
                        onSort={(k, d) => setRecapSort((p) => toggleSort(p, k, d))}
                        align="center"
                        className="px-2.5 py-3 text-center"
                      />
                      <SortableTh
                        label="Predikat"
                        sortKey="predicate"
                        sort={recapSort}
                        onSort={(k, d) => setRecapSort((p) => toggleSort(p, k, d))}
                        align="center"
                        className="px-2.5 py-3 text-center"
                      />
                      <SortableTh
                        label="Keterangan"
                        sortKey="promotion"
                        sort={recapSort}
                        onSort={(k, d) => setRecapSort((p) => toggleSort(p, k, d))}
                        className="px-2.5 py-3"
                      />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e6dcc6]/70">
                    {sortedRecapRows.map((r) => (
                      <tr key={r.studentId} className="hover:bg-[#f6f2e8]/60">
                        <td className="px-2.5 py-2 text-center font-mono">{r.no}</td>
                        <td className="px-2.5 py-2 font-mono text-slate-700">{r.nis}</td>
                        <td className="px-2.5 py-2 font-semibold text-slate-900">{r.name}</td>
                        {classSubjects.map((sub) => (
                          <td key={sub.SUBJECT_ID} className="px-2 py-2 text-center font-mono tabular-nums">
                            {formatScoreNumber(r.subjectScores[sub.SUBJECT_ID], roundingMode)}
                          </td>
                        ))}
                        <td className="px-2 py-2 text-center font-mono tabular-nums">
                          {formatScoreNumber(r.tahfidzScore, roundingMode)}
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono font-bold text-slate-900 tabular-nums">
                          {formatScoreNumber(r.total, roundingMode)}
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono font-bold text-[#064e3b] tabular-nums">
                          {formatScoreNumber(r.average, roundingMode, true)}
                        </td>
                        <td className="px-2.5 py-2 text-center font-mono font-bold text-[#064e3b]">
                          {r.rank}
                        </td>
                        <td className="font-arabic px-2.5 py-2 text-center text-sm font-bold text-slate-900" dir="rtl">
                          {r.predicate}
                        </td>
                        <td className="px-2.5 py-2 text-xs text-slate-700">{r.promotion}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: Transkrip Nilai Siswa (Multi-Semester) */}
        {tab === 'transcript' && renderStudentSelectorAndTranscript(false)}

        {/* TAB 3: Transkrip Nilai Siswa (Konversi) */}
        {tab === 'transcript-converted' && renderStudentSelectorAndTranscript(true)}
        </TabContentReveal>
      </div>

      {/* Print-Only View for Recap Landscape A4 */}
      {printMode === 'recap' && selectedClass && (
        <div
          data-paper-sheet="true"
          className="print-only hidden bg-white text-black"
          style={{ zoom: landscapeZoom }}
        >
          <div className="mb-3 border-b-2 border-black pb-2 text-center">
            <p className="font-arabic text-lg font-bold text-black" dir="rtl">
              {db.SETTINGS.SCHOOL_NAME}
            </p>
            <h2 className="text-sm font-bold uppercase text-black">
              REKAPITULASI NILAI &amp; PERINGKAT — {selectedClass.CLASS_NAME} — SEMESTER {semester} ({workingYear})
            </h2>
          </div>
          <table className="w-full border-collapse border border-black text-[10px] text-black">
            <thead>
              <tr className="bg-neutral-100">
                <th className="border border-black px-1.5 py-1 text-center">No</th>
                <th className="border border-black px-1.5 py-1">NIS</th>
                <th className="border border-black px-1.5 py-1 text-left">Nama Siswa</th>
                {classSubjects.map((sub) => (
                  <th key={sub.SUBJECT_ID} className="border border-black px-1 py-1 text-center">
                    {sub.CODE || sub.SUBJECT_NAME}
                  </th>
                ))}
                <th className="border border-black px-1 py-1 text-center">Tahfidz</th>
                <th className="border border-black px-1.5 py-1 text-right">Total</th>
                <th className="border border-black px-1.5 py-1 text-right">Rata²</th>
                <th className="border border-black px-1 py-1 text-center">Rank</th>
                <th className="border border-black px-1.5 py-1 text-center">Predikat</th>
              </tr>
            </thead>
            <tbody>
              {sortedRecapRows.map((r) => (
                <tr key={r.studentId}>
                  <td className="border border-black px-1.5 py-1 text-center">{r.no}</td>
                  <td className="border border-black px-1.5 py-1 font-mono">{r.nis}</td>
                  <td className="border border-black px-1.5 py-1 font-semibold">{r.name}</td>
                  {classSubjects.map((sub) => (
                    <td key={sub.SUBJECT_ID} className="border border-black px-1 py-1 text-center font-mono">
                      {formatScoreNumber(r.subjectScores[sub.SUBJECT_ID], roundingMode)}
                    </td>
                  ))}
                  <td className="border border-black px-1 py-1 text-center font-mono">
                    {formatScoreNumber(r.tahfidzScore, roundingMode)}
                  </td>
                  <td className="border border-black px-1.5 py-1 text-right font-mono font-bold">
                    {formatScoreNumber(r.total, roundingMode)}
                  </td>
                  <td className="border border-black px-1.5 py-1 text-right font-mono font-bold">
                    {formatScoreNumber(r.average, roundingMode, true)}
                  </td>
                  <td className="border border-black px-1 py-1 text-center font-mono font-bold">
                    {r.rank}
                  </td>
                  <td className="font-arabic border border-black px-1.5 py-1 text-center" dir="rtl">
                    {r.predicate}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Print-Only View for Transcript & Converted Transcript (1 Page A4 Portrait, up to 8 Semesters, No Arabic Subject) */}
      {(printMode === 'transcript' || printMode === 'transcript-converted') && transcriptStudent && (
        <div
          data-paper-sheet="true"
          className="print-only hidden bg-white text-black"
          style={{ zoom: transcriptZoom }}
        >
          <div className="mb-2.5 border-b-2 border-black pb-2 text-center">
            <p className="font-arabic text-lg font-bold text-black" dir="rtl">
              {db.SETTINGS.SCHOOL_NAME}
            </p>
            <h2 className="text-sm font-bold uppercase text-black">
              {printMode === 'transcript-converted'
                ? 'TRANSKRIP NILAI SANTRI'
                : 'TRANSKRIP NILAI MULTI-SEMESTER'}
            </h2>
          </div>

          <div className="mb-2.5 flex items-baseline justify-between gap-4 text-[11px] text-black">
            <div>
              <p>
                <strong>Nama Lengkap:</strong>{' '}
                <span className="font-bold uppercase">{transcriptStudent.NAME}</span>
              </p>
              <p>
                <strong>NIS / NISN:</strong> {transcriptStudent.NIS || '-'} /{' '}
                {transcriptStudent.NISN || '-'}
              </p>
            </div>
            <div className="text-right text-[10px]">
              <p>
                <strong>Rata-rata Kumulatif:</strong>{' '}
                <span className="font-mono font-bold">
                  {formatScoreNumber(activePrintTranscript.cumulativeAverage, roundingMode, true)}
                </span>
              </p>
              {printMode === 'transcript-converted' && (
                <p className="font-mono text-[9.5px]">
                  Konversi: {db.SETTINGS.CONVERSION_ORIG_MIN ?? 0}–
                  {db.SETTINGS.CONVERSION_ORIG_MAX ?? 100} →{' '}
                  {db.SETTINGS.CONVERSION_TARGET_MIN ?? 75}–
                  {db.SETTINGS.CONVERSION_TARGET_MAX ?? 95}
                </p>
              )}
            </div>
          </div>

          <div>
            <table
              className="border-collapse border border-black text-[10px] text-black"
              style={
                activePrintTranscript.periods.length >= 8
                  ? { width: '100%', tableLayout: 'auto' }
                  : { display: 'inline-table', width: 'auto', tableLayout: 'auto' }
              }
            >
              <thead>
                <tr className="bg-neutral-100">
                  <th
                    className="whitespace-nowrap border border-black px-2 py-1 text-center"
                    style={
                      activePrintTranscript.periods.length >= 8 ? { width: '1px' } : undefined
                    }
                  >
                    No
                  </th>
                  <th
                    className="whitespace-nowrap border border-black px-2.5 py-1 text-left"
                    style={
                      activePrintTranscript.periods.length >= 8 ? { width: '1px' } : undefined
                    }
                  >
                    Mata Pelajaran
                  </th>
                  {activePrintTranscript.periods.map((p) => (
                    <th
                      key={p.key}
                      className="whitespace-nowrap border border-black px-2 py-1 text-center leading-tight"
                    >
                      <div>Sem {p.semester}</div>
                      <div className="text-[8.5px] font-normal">{p.year}</div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {activePrintTranscript.rows.map((r, rowIdx) => (
                  <tr key={r.subjectId}>
                    <td className="whitespace-nowrap border border-black px-2 py-0.5 text-center">
                      {rowIdx + 1}
                    </td>
                    <td className="whitespace-nowrap border border-black px-2.5 py-0.5 font-semibold uppercase">
                      {r.subjectName}
                    </td>
                    {r.scores.map((sc, idx) => (
                      <td
                        key={idx}
                        className="whitespace-nowrap border border-black px-2 py-0.5 text-center font-mono tabular-nums"
                      >
                        {formatScoreNumber(sc, roundingMode)}
                      </td>
                    ))}
                  </tr>
                ))}
                <tr className="bg-neutral-50">
                  <td className="whitespace-nowrap border border-black px-2 py-0.5 text-center font-semibold">
                    {activePrintTranscript.rows.length + 1}
                  </td>
                  <td className="whitespace-nowrap border border-black px-2.5 py-0.5 font-bold uppercase">
                    {activePrintTranscript.tahfidzRow.label}
                  </td>
                  {activePrintTranscript.tahfidzRow.scores.map((sc, idx) => (
                    <td
                      key={idx}
                      className="whitespace-nowrap border border-black px-2 py-0.5 text-center font-mono font-semibold tabular-nums"
                    >
                      {formatScoreNumber(sc, roundingMode)}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>

          {/* Tabel Riwayat Jenjang & Kelas — Khusus Transkrip Nilai Asli (Bukan Konversi) */}
          {printMode === 'transcript' && activePrintTranscript.classHistory.length > 0 && (
            <div className="mt-3">
              <div className="mb-1 text-[10px] font-bold uppercase text-black">
                Riwayat Jenjang dan Kelas
              </div>
              <table
                className="border-collapse border border-black text-[9.5px] text-black"
                style={{ display: 'inline-table', width: 'auto', tableLayout: 'auto' }}
              >
                <thead>
                  <tr className="bg-neutral-100">
                    <th className="whitespace-nowrap border border-black px-2 py-0.5 text-center">
                      No
                    </th>
                    <th className="whitespace-nowrap border border-black px-2.5 py-0.5 text-left">
                      Tahun Ajaran
                    </th>
                    <th className="whitespace-nowrap border border-black px-2.5 py-0.5 text-left">
                      Jenjang
                    </th>
                    <th className="whitespace-nowrap border border-black px-2.5 py-0.5 text-left">
                      Kelas
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {activePrintTranscript.classHistory.map((h) => (
                    <tr key={`${h.no}-${h.academicYear}-${h.className}`}>
                      <td className="whitespace-nowrap border border-black px-2 py-0.5 text-center">
                        {h.no}
                      </td>
                      <td className="whitespace-nowrap border border-black px-2.5 py-0.5 font-mono">
                        {h.academicYear}
                      </td>
                      <td className="whitespace-nowrap border border-black px-2.5 py-0.5 font-semibold">
                        {h.level}
                      </td>
                      <td className="whitespace-nowrap border border-black px-2.5 py-0.5 font-semibold">
                        {h.className}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </>
  );
};
