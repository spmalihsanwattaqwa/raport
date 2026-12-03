import React, { useEffect, useMemo, useState } from 'react';
import { BookOpenCheck, Check, Copy, Save } from 'lucide-react';
import { DynamicTabs } from '../components/DynamicTabs';
import { ExcelIcon } from '../components/ExcelIcon';
import { SortableTh } from '../components/SortableTh';
import { TabContentReveal } from '../components/TabContentReveal';
import type { ERaporDatabase, PublicUser, ScoreScaleMode, TahfidzType } from '../types';
import { apiFetch } from '../utils/api';
import { getGradeCategory, numberToArabicWords, toArabicDigits } from '../utils/arabic';
import { sortAcademicYearsAsc } from '../utils/date';
import {
  applyScoreRounding,
  calculateFinalScoreFromCategories,
  formatScoreNumber,
  getCategoryScore,
  getScoreScaleConfig,
  normalizeAssessmentCategories,
} from '../utils/score';
import { SortState, sortClasses, sortRows, toggleSort } from '../utils/sort';
import { resolveStudentsForYear } from '../utils/students';

type ScoreSortKey = string;
type TahfidzSortKey = 'name' | 'type' | 'score';
type NotesSortKey =
  | 'name'
  | 'sick'
  | 'permission'
  | 'absent'
  | 'suluk'
  | 'nadhafah'
  | 'muwazhabah'
  | 'note';

function normalizeTahfidzOption(raw: string | undefined): TahfidzType {
  if (raw === 'ينبعاء' || raw === 'Yanbua') return 'ينبعاء';
  if (raw === 'بالغيب' || raw === 'Bil Ghoib') return 'بالغيب';
  return 'بالنظر';
}

const NOTES_PASTE_COLUMNS = [
  'sick',
  'permission',
  'absent',
  'suluk',
  'nadhafah',
  'muwazhabah',
  'note',
] as const;

type NotesPasteCol = (typeof NOTES_PASTE_COLUMNS)[number];

function normalizeArabicPredicate(s: string): string {
  return s
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ');
}

function resolveSyakhsiyahPaste(
  raw: string,
  options: Array<{ labelArab: string; labelIndo?: string }>
): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  const exact = options.find(
    (o) =>
      o.labelArab.trim() === trimmed ||
      (o.labelIndo && o.labelIndo.trim().toLowerCase() === lower)
  );
  if (exact) return exact.labelArab;
  const norm = normalizeArabicPredicate(trimmed);
  const fuzzy = options.find((o) => normalizeArabicPredicate(o.labelArab) === norm);
  if (fuzzy) return fuzzy.labelArab;
  return trimmed;
}

function normalizeScoreDigitsAndDecimal(raw: string): string {
  return raw
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .trim()
    .replace(/,/g, '.');
}

function parseScoreCellValue(
  raw: string,
  scoreScale?: ScoreScaleMode
): { valid: boolean; value: string } {
  const s = normalizeScoreDigitsAndDecimal(raw);
  if (s === '' || s === '-' || s === '—') {
    return { valid: true, value: '' };
  }
  const num = Number(s);
  if (!Number.isFinite(num)) {
    return { valid: false, value: '' };
  }
  const { max } = getScoreScaleConfig(scoreScale);
  const clamped = Math.max(0, Math.min(max, num));
  return { valid: true, value: String(clamped) };
}

function parseTabDelimitedClipboard(text: string): string[][] {
  const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];
    if (inQuotes) {
      if (ch === '"') {
        if (normalized[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"' && cell === '') {
      inQuotes = true;
    } else if (ch === '\t') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  // Strip only trailing completely empty rows added by Excel copy, keeping middle blank rows
  while (rows.length > 0 && rows[rows.length - 1].every((c) => c.trim() === '')) {
    rows.pop();
  }
  return rows;
}

function extractExcelClipboardGrid(clipboardData: DataTransfer): string[][] {
  const plain = clipboardData.getData('text/plain') || '';
  const html = clipboardData.getData('text/html') || '';
  const plainGrid = plain ? parseTabDelimitedClipboard(plain) : [];

  if (
    plainGrid.length > 1 ||
    (plainGrid.length === 1 && plainGrid[0].length > 1)
  ) {
    return plainGrid;
  }

  if (html && /<table[\s>]/i.test(html) && typeof DOMParser !== 'undefined') {
    try {
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const trList = Array.from(doc.querySelectorAll('table tr'));
      if (trList.length > 0) {
        const htmlGrid = trList.map((tr) =>
          Array.from(tr.querySelectorAll('td, th')).map((td) =>
            (td.textContent || '').replace(/\u00a0/g, ' ').trim()
          )
        );
        while (htmlGrid.length > 0 && htmlGrid[htmlGrid.length - 1].every((c) => c === '')) {
          htmlGrid.pop();
        }
        if (htmlGrid.length > 0) return htmlGrid;
      }
    } catch {
      // ignore HTML parse fallback errors
    }
  }

  return plainGrid;
}

function trimOptionalHeaderRow(grid: string[][]): string[][] {
  if (grid.length <= 1) return grid;
  const firstRowHasNumeric = grid[0].some((cell) => {
    const s = normalizeScoreDigitsAndDecimal(cell);
    return s !== '' && s !== '-' && Number.isFinite(Number(s));
  });
  return firstRowHasNumeric ? grid : grid.slice(1);
}

function escapeClipboardHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getSelectedHeaderCellText(cell: HTMLElement, range: Range): string {
  if (!range.intersectsNode(cell)) return '';
  const cellRange = document.createRange();
  cellRange.selectNodeContents(cell);
  if (range.compareBoundaryPoints(Range.START_TO_START, cellRange) > 0) {
    cellRange.setStart(range.startContainer, range.startOffset);
  }
  if (range.compareBoundaryPoints(Range.END_TO_END, cellRange) < 0) {
    cellRange.setEnd(range.endContainer, range.endOffset);
  }
  return cellRange.toString().replace(/\s+/g, ' ').trim();
}

function handleTableHeaderCopy(e: React.ClipboardEvent<HTMLTableSectionElement>) {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return;
  const range = sel.getRangeAt(0);
  const thead = e.currentTarget;
  if (!thead.contains(range.commonAncestorContainer)) return;

  const rows = Array.from(thead.querySelectorAll('tr'));
  const rowLines: string[] = [];
  const htmlRows: string[] = [];

  rows.forEach((tr) => {
    const cells = Array.from(tr.querySelectorAll('th, td')) as HTMLElement[];
    const selectedCells = cells
      .map((cell) => getSelectedHeaderCellText(cell, range))
      .filter((text) => text.length > 0);
    if (selectedCells.length > 0) {
      rowLines.push(selectedCells.join('\t'));
      htmlRows.push(
        `<tr>${selectedCells.map((c) => `<th>${escapeClipboardHtml(c)}</th>`).join('')}</tr>`
      );
    }
  });

  if (rowLines.length === 0) return;
  e.preventDefault();
  e.clipboardData.setData('text/plain', rowLines.join('\n'));
  e.clipboardData.setData('text/html', `<table>${htmlRows.join('')}</table>`);
}

interface GradingPageProps {
  db: Omit<ERaporDatabase, 'initialized'>;
  user: PublicUser;
  workingYear: string;
  onRefresh: () => Promise<void>;
  onToast: (type: 'success' | 'error' | 'info', msg: string) => void;
}

type GradingTab = 'scores' | 'tahfidz' | 'notes';
type ScoreInputMode = 'single-subject' | 'all-subjects';

export const GradingPage: React.FC<GradingPageProps> = ({
  db,
  user: _user,
  workingYear,
  onRefresh,
  onToast,
}) => {
  const yearClasses = useMemo(
    () => sortClasses(db.CLASSES.filter((c) => c.ACADEMIC_YEAR === workingYear && c.ACTIVE)),
    [db.CLASSES, workingYear]
  );

  const [selectedYear, setSelectedYear] = useState(workingYear);
  const [classId, setClassId] = useState(yearClasses[0]?.CLASS_ID || '');
  const [semester, setSemester] = useState<1 | 2>(db.SETTINGS.ACTIVE_SEMESTER);
  const [activeTab, setActiveTab] = useState<GradingTab>('scores');
  const isArchiveYear = selectedYear !== db.SETTINGS.ACTIVE_YEAR;
  const scoreScale: ScoreScaleMode = db.SETTINGS.SCORE_SCALE || 'PULUHAN';
  const scaleCfg = getScoreScaleConfig(scoreScale);

  useEffect(() => {
    setSelectedYear(workingYear);
  }, [workingYear]);

  const classesForSelectedYear = useMemo(
    () => sortClasses(db.CLASSES.filter((c) => c.ACADEMIC_YEAR === selectedYear && c.ACTIVE)),
    [db.CLASSES, selectedYear]
  );

  useEffect(() => {
    if (!classesForSelectedYear.some((c) => c.CLASS_ID === classId)) {
      setClassId(classesForSelectedYear[0]?.CLASS_ID || '');
    }
  }, [classesForSelectedYear, classId]);

  const selectedClass = useMemo(
    () => db.CLASSES.find((c) => c.CLASS_ID === classId) || null,
    [db.CLASSES, classId]
  );

  const filteredSubjects = useMemo(() => {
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

  const [subjectId, setSubjectId] = useState(filteredSubjects[0]?.SUBJECT_ID || '');

  useEffect(() => {
    if (!filteredSubjects.some((s) => s.SUBJECT_ID === subjectId)) {
      setSubjectId(filteredSubjects[0]?.SUBJECT_ID || '');
    }
  }, [filteredSubjects, subjectId]);

  const classStudents = useMemo(
    () =>
      resolveStudentsForYear(
        db.STUDENTS,
        db.ENROLLMENTS,
        selectedYear,
        db.SETTINGS.ACTIVE_YEAR,
        semester,
        db.CLASSES
      )
        .filter((s) => s.inWorkingYear && s.STATUS === 'AKTIF' && s.CLASS_ID === classId)
        .sort((a, b) => a.NAME.localeCompare(b.NAME)),
    [db.STUDENTS, db.ENROLLMENTS, db.CLASSES, selectedYear, db.SETTINGS.ACTIVE_YEAR, semester, classId]
  );

  const categories = useMemo(
    () => normalizeAssessmentCategories(db.SETTINGS),
    [db.SETTINGS]
  );

  // Tab 1 State: Subject Scores
  const [inputMode, setInputMode] = useState<ScoreInputMode>('single-subject');
  const [scoreParam, setScoreParam] = useState<string>(() => categories[0]?.id || 'PAS');
  const [scoreGrid, setScoreGrid] = useState<Record<string, Record<string, string>>>({});
  const [matrixGrid, setMatrixGrid] = useState<Record<string, Record<string, string>>>({});
  const [matrixSort, setMatrixSort] = useState<SortState<string>>({
    key: 'name',
    direction: 'asc',
  });

  useEffect(() => {
    if (!categories.some((c) => c.id === scoreParam)) {
      setScoreParam(categories[0]?.id || 'PAS');
    }
  }, [categories, scoreParam]);

  const activeParamLabel =
    categories.find((c) => c.id === scoreParam)?.name || scoreParam;
  // Tab 2 State: Tahfidz
  const [tahfidzGrid, setTahfidzGrid] = useState<Record<string, { type: string; score: string }>>({});
  const [bulkTahfidzProgram, setBulkTahfidzProgram] = useState<TahfidzType>('بالنظر');
  // Tab 3 State: Attendance & Syakhsiyah
  const [notesGrid, setNotesGrid] = useState<
    Record<
      string,
      {
        sick: string;
        permission: string;
        absent: string;
        suluk: string;
        nadhafah: string;
        muwazhabah: string;
        note: string;
      }
    >
  >({});

  const [saving, setSaving] = useState(false);
  const [scoreSort, setScoreSort] = useState<SortState<ScoreSortKey>>({
    key: 'name',
    direction: 'asc',
  });
  const [tahfidzSort, setTahfidzSort] = useState<SortState<TahfidzSortKey>>({
    key: 'name',
    direction: 'asc',
  });
  const [notesSort, setNotesSort] = useState<SortState<NotesSortKey>>({
    key: 'name',
    direction: 'asc',
  });
  const [notesQuickPasteStartCol, setNotesQuickPasteStartCol] = useState<number>(0);
  const [scoreQuickPasteStartCol, setScoreQuickPasteStartCol] = useState<number>(0);
  const [matrixQuickPasteStartCol, setMatrixQuickPasteStartCol] = useState<number>(0);

  // Populate Tab 1 (per-subject) whenever class/subject/semester/year/categories changes
  useEffect(() => {
    const next: Record<string, Record<string, string>> = {};
    classStudents.forEach((stu) => {
      const existing = db.SCORES.find(
        (sc) =>
          sc.STUDENT_ID === stu.STUDENT_ID &&
          sc.SUBJECT_ID === subjectId &&
          sc.SEMESTER === semester &&
          sc.ACADEMIC_YEAR === selectedYear
      );
      const row: Record<string, string> = {};
      categories.forEach((cat) => {
        const val = getCategoryScore(existing, cat.id);
        row[cat.id] = val !== null && val !== undefined ? String(val) : '';
      });
      next[stu.STUDENT_ID] = row;
    });
    setScoreGrid(next);
  }, [classStudents, db.SCORES, subjectId, semester, selectedYear, categories]);

  // Populate Tab 1 (all-subjects matrix) whenever class/subjects/parameter/semester/year changes
  useEffect(() => {
    const scoreLookup = new Map<string, (typeof db.SCORES)[number]>();
    db.SCORES.forEach((sc) => {
      if (sc.SEMESTER === semester && sc.ACADEMIC_YEAR === selectedYear) {
        scoreLookup.set(`${sc.STUDENT_ID}::${sc.SUBJECT_ID}`, sc);
      }
    });

    const next: Record<string, Record<string, string>> = {};
    classStudents.forEach((stu) => {
      const row: Record<string, string> = {};
      filteredSubjects.forEach((sub) => {
        const sc = scoreLookup.get(`${stu.STUDENT_ID}::${sub.SUBJECT_ID}`);
        const rawVal = getCategoryScore(sc, scoreParam);
        row[sub.SUBJECT_ID] = rawVal !== null && rawVal !== undefined ? String(rawVal) : '';
      });
      next[stu.STUDENT_ID] = row;
    });
    setMatrixGrid(next);
  }, [classStudents, filteredSubjects, db.SCORES, semester, selectedYear, scoreParam]);

  // Populate Tab 2 & Tab 3 whenever class/semester/year changes
  useEffect(() => {
    const tNext: Record<string, { type: string; score: string }> = {};
    const nNext: Record<
      string,
      {
        sick: string;
        permission: string;
        absent: string;
        suluk: string;
        nadhafah: string;
        muwazhabah: string;
        note: string;
      }
    > = {};

    const defaultPred = db.SETTINGS.SYAKHSIYAH_CATEGORIES[1]?.labelArab || 'جيد جداً';

    classStudents.forEach((stu) => {
      const n = db.TEACHER_NOTES.find(
        (x) =>
          x.STUDENT_ID === stu.STUDENT_ID &&
          x.SEMESTER === semester &&
          x.ACADEMIC_YEAR === selectedYear
      );
      tNext[stu.STUDENT_ID] = {
        type: normalizeTahfidzOption(n?.TAHFIDZ_TYPE),
        score: n?.TAHFIDZ_SCORE !== null && n?.TAHFIDZ_SCORE !== undefined ? String(n.TAHFIDZ_SCORE) : '',
      };
      nNext[stu.STUDENT_ID] = {
        sick: String(n?.SICK ?? 0),
        permission: String(n?.PERMISSION ?? 0),
        absent: String(n?.ABSENT ?? 0),
        suluk: n?.SYAKHSIYAH_SULUK || defaultPred,
        nadhafah: n?.SYAKHSIYAH_NADHAFAH || defaultPred,
        muwazhabah: n?.SYAKHSIYAH_MUWAZHABAH || defaultPred,
        note: n?.NOTE || '',
      };
    });
    setTahfidzGrid(tNext);
    setNotesGrid(nNext);
  }, [classStudents, db.TEACHER_NOTES, semester, selectedYear, db.SETTINGS.SYAKHSIYAH_CATEGORIES]);

  const computeFinal = (row: Record<string, string> | undefined): number | null => {
    if (!row) return null;
    const values: Record<string, number | null> = {};
    for (const cat of categories) {
      const raw = row[cat.id] ?? '';
      if (raw === '') {
        values[cat.id] = null;
      } else {
        const num = Number(raw);
        if (!Number.isFinite(num)) return null;
        values[cat.id] = num;
      }
    }
    return calculateFinalScoreFromCategories(values, categories, db.SETTINGS.SCORE_ROUNDING);
  };

  const sortedScoreStudents = useMemo(() => {
    const accessors: Record<
      string,
      (stu: (typeof classStudents)[number]) => string | number | null
    > = {
      nis: (stu) => stu.NIS || stu.NISN,
      name: (stu) => stu.NAME,
      final: (stu) => computeFinal(scoreGrid[stu.STUDENT_ID]),
    };
    categories.forEach((cat) => {
      accessors[`cat:${cat.id}`] = (stu) => {
        const val = scoreGrid[stu.STUDENT_ID]?.[cat.id];
        return val !== undefined && val !== '' ? Number(val) : null;
      };
    });
    return sortRows(classStudents, scoreSort, accessors);
  }, [classStudents, scoreSort, scoreGrid, categories, db.SETTINGS.SCORE_ROUNDING]);

  const matrixAnalytics = useMemo(() => {
    const rounding = db.SETTINGS.SCORE_ROUNDING;
    const rankBasis = db.SETTINGS.RANK_BASIS || 'TOTAL';
    const byStudent = new Map<
      string,
      {
        total: number | null;
        avg: number | null;
        rank: number | null;
        predicate: string;
        count: number;
      }
    >();

    const rankedCandidates: Array<{ studentId: string; metric: number }> = [];

    classStudents.forEach((stu) => {
      const row = matrixGrid[stu.STUDENT_ID] || {};
      let sum = 0;
      let count = 0;
      filteredSubjects.forEach((sub) => {
        const raw = row[sub.SUBJECT_ID] ?? '';
        if (raw !== '') {
          const num = Number(raw);
          if (Number.isFinite(num)) {
            sum += num;
            count++;
          }
        }
      });

      const total = count > 0 ? applyScoreRounding(sum, rounding) : null;
      const avg = count > 0 ? applyScoreRounding(sum / count, rounding) : null;
      const predicate =
        avg !== null
          ? getGradeCategory(avg, db.SETTINGS.GRADE_CATEGORIES, stu.GENDER)?.labelArab || ''
          : '';

      byStudent.set(stu.STUDENT_ID, {
        total,
        avg,
        rank: null,
        predicate,
        count,
      });

      if (count > 0 && total !== null && avg !== null) {
        rankedCandidates.push({
          studentId: stu.STUDENT_ID,
          metric: rankBasis === 'AVERAGE' ? avg : total,
        });
      }
    });

    rankedCandidates.sort((a, b) => b.metric - a.metric);
    let currentRank = 0;
    let lastMetric: number | null = null;
    rankedCandidates.forEach((item, idx) => {
      if (lastMetric === null || item.metric < lastMetric) {
        currentRank = idx + 1;
        lastMetric = item.metric;
      }
      const entry = byStudent.get(item.studentId);
      if (entry) entry.rank = currentRank;
    });

    const subjectAverages = new Map<string, number | null>();
    filteredSubjects.forEach((sub) => {
      let sum = 0;
      let count = 0;
      classStudents.forEach((stu) => {
        const raw = matrixGrid[stu.STUDENT_ID]?.[sub.SUBJECT_ID] ?? '';
        if (raw !== '') {
          const num = Number(raw);
          if (Number.isFinite(num)) {
            sum += num;
            count++;
          }
        }
      });
      subjectAverages.set(sub.SUBJECT_ID, count > 0 ? applyScoreRounding(sum / count, rounding) : null);
    });

    let totalSum = 0;
    let totalCount = 0;
    let avgSum = 0;
    let avgCount = 0;
    byStudent.forEach((entry) => {
      if (entry.total !== null) {
        totalSum += entry.total;
        totalCount++;
      }
      if (entry.avg !== null) {
        avgSum += entry.avg;
        avgCount++;
      }
    });

    return {
      byStudent,
      subjectAverages,
      classAvgTotal: totalCount > 0 ? applyScoreRounding(totalSum / totalCount, rounding) : null,
      classAvgMean: avgCount > 0 ? applyScoreRounding(avgSum / avgCount, rounding) : null,
    };
  }, [
    classStudents,
    filteredSubjects,
    matrixGrid,
    db.SETTINGS.SCORE_ROUNDING,
    db.SETTINGS.RANK_BASIS,
    db.SETTINGS.GRADE_CATEGORIES,
  ]);

  const sortedMatrixStudents = useMemo(() => {
    const accessors: Record<
      string,
      (stu: (typeof classStudents)[number]) => string | number | null
    > = {
      nis: (stu) => stu.NIS || stu.NISN,
      name: (stu) => stu.NAME,
      total: (stu) => matrixAnalytics.byStudent.get(stu.STUDENT_ID)?.total ?? null,
      average: (stu) => matrixAnalytics.byStudent.get(stu.STUDENT_ID)?.avg ?? null,
      rank: (stu) => matrixAnalytics.byStudent.get(stu.STUDENT_ID)?.rank ?? null,
      predicate: (stu) => matrixAnalytics.byStudent.get(stu.STUDENT_ID)?.predicate ?? '',
    };
    filteredSubjects.forEach((sub) => {
      accessors[sub.SUBJECT_ID] = (stu) => {
        const val = matrixGrid[stu.STUDENT_ID]?.[sub.SUBJECT_ID];
        return val !== undefined && val !== '' ? Number(val) : null;
      };
    });
    return sortRows(classStudents, matrixSort, accessors);
  }, [classStudents, filteredSubjects, matrixSort, matrixGrid, matrixAnalytics]);

  const sortedTahfidzStudents = useMemo(
    () =>
      sortRows(classStudents, tahfidzSort, {
        name: (stu) => stu.NAME,
        type: (stu) => tahfidzGrid[stu.STUDENT_ID]?.type || '',
        score: (stu) => {
          const val = tahfidzGrid[stu.STUDENT_ID]?.score;
          return val !== undefined && val !== '' ? Number(val) : null;
        },
      }),
    [classStudents, tahfidzSort, tahfidzGrid]
  );

  const sortedNotesStudents = useMemo(
    () =>
      sortRows(classStudents, notesSort, {
        name: (stu) => stu.NAME,
        sick: (stu) => Number(notesGrid[stu.STUDENT_ID]?.sick ?? 0),
        permission: (stu) => Number(notesGrid[stu.STUDENT_ID]?.permission ?? 0),
        absent: (stu) => Number(notesGrid[stu.STUDENT_ID]?.absent ?? 0),
        suluk: (stu) => notesGrid[stu.STUDENT_ID]?.suluk || '',
        nadhafah: (stu) => notesGrid[stu.STUDENT_ID]?.nadhafah || '',
        muwazhabah: (stu) => notesGrid[stu.STUDENT_ID]?.muwazhabah || '',
        note: (stu) => notesGrid[stu.STUDENT_ID]?.note || '',
      }),
    [classStudents, notesSort, notesGrid]
  );

  const applyScoreGridPaste = (
    rawGrid: string[][],
    startRowIdx: number,
    startCatIdx: number
  ): { appliedRows: number; maxCols: number } => {
    const grid = trimOptionalHeaderRow(rawGrid);
    if (grid.length === 0) return { appliedRows: 0, maxCols: 0 };

    let appliedRows = 0;
    let maxCols = 0;

    setScoreGrid((prev) => {
      const next = { ...prev };
      grid.forEach((cols, rowOffset) => {
        const targetStudent = sortedScoreStudents[startRowIdx + rowOffset];
        if (!targetStudent) return;
        const cur = { ...(next[targetStudent.STUDENT_ID] || {}) };
        let rowTouched = false;
        cols.forEach((rawCol, colOffset) => {
          const targetCat = categories[startCatIdx + colOffset];
          if (!targetCat) return;
          const parsed = parseScoreCellValue(rawCol, scoreScale);
          if (parsed.valid) {
            cur[targetCat.id] = parsed.value;
            rowTouched = true;
            maxCols = Math.max(maxCols, colOffset + 1);
          }
        });
        if (rowTouched) {
          appliedRows++;
        }
        next[targetStudent.STUDENT_ID] = cur;
      });
      return next;
    });

    return { appliedRows, maxCols };
  };

  const handleExcelPaste = (
    e: React.ClipboardEvent<HTMLInputElement>,
    startRowIdx: number,
    startCatIdx: number
  ) => {
    if (isArchiveYear) {
      e.preventDefault();
      return;
    }
    const grid = extractExcelClipboardGrid(e.clipboardData);
    if (grid.length === 0) return;

    // Even for single-cell paste, normalize comma decimal / Arabic digits cleanly
    if (grid.length === 1 && grid[0].length === 1) {
      const parsed = parseScoreCellValue(grid[0][0], scoreScale);
      if (parsed.valid) {
        e.preventDefault();
        const targetStudent = sortedScoreStudents[startRowIdx];
        const targetCat = categories[startCatIdx];
        if (targetStudent && targetCat) {
          setScoreGrid((prev) => ({
            ...prev,
            [targetStudent.STUDENT_ID]: {
              ...(prev[targetStudent.STUDENT_ID] || {}),
              [targetCat.id]: parsed.value,
            },
          }));
        }
      }
      return;
    }

    e.preventDefault();
    const { appliedRows, maxCols } = applyScoreGridPaste(grid, startRowIdx, startCatIdx);
    if (appliedRows > 0) {
      onToast(
        'info',
        `Berhasil menempel ${appliedRows} baris × ${maxCols} kolom nilai dari clipboard Excel.`
      );
    } else {
      onToast('error', 'Data clipboard tidak berisi angka nilai yang valid pada posisi kolom.');
    }
  };

  const handleScoreQuickPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    if (isArchiveYear) {
      e.preventDefault();
      return;
    }
    const grid = extractExcelClipboardGrid(e.clipboardData);
    e.preventDefault();
    e.currentTarget.value = '';
    if (grid.length === 0) return;
    const { appliedRows, maxCols } = applyScoreGridPaste(grid, 0, scoreQuickPasteStartCol);
    if (appliedRows > 0) {
      onToast(
        'info',
        `Berhasil menempel ${appliedRows} baris × ${maxCols} kolom nilai dari clipboard Excel (mulai baris 1).`
      );
    } else {
      onToast('error', 'Data clipboard tidak berisi angka nilai yang valid.');
    }
  };

  const applyMatrixGridPaste = (
    rawGrid: string[][],
    startRowIdx: number,
    startSubjectIdx: number
  ): { appliedRows: number; maxCols: number } => {
    const grid = trimOptionalHeaderRow(rawGrid);
    if (grid.length === 0) return { appliedRows: 0, maxCols: 0 };

    let appliedRows = 0;
    let maxCols = 0;

    setMatrixGrid((prev) => {
      const next = { ...prev };
      grid.forEach((cols, rowOffset) => {
        const targetStudent = sortedMatrixStudents[startRowIdx + rowOffset];
        if (!targetStudent) return;
        const curRow = { ...(next[targetStudent.STUDENT_ID] || {}) };
        let rowTouched = false;
        cols.forEach((rawCol, colOffset) => {
          const targetSub = filteredSubjects[startSubjectIdx + colOffset];
          if (!targetSub) return;
          const parsed = parseScoreCellValue(rawCol, scoreScale);
          if (parsed.valid) {
            curRow[targetSub.SUBJECT_ID] = parsed.value;
            rowTouched = true;
            maxCols = Math.max(maxCols, colOffset + 1);
          }
        });
        if (rowTouched) {
          appliedRows++;
        }
        next[targetStudent.STUDENT_ID] = curRow;
      });
      return next;
    });

    return { appliedRows, maxCols };
  };

  const handleMatrixPaste = (
    e: React.ClipboardEvent<HTMLInputElement>,
    startRowIdx: number,
    startSubjectIdx: number
  ) => {
    if (isArchiveYear) {
      e.preventDefault();
      return;
    }
    const grid = extractExcelClipboardGrid(e.clipboardData);
    if (grid.length === 0) return;

    if (grid.length === 1 && grid[0].length === 1) {
      const parsed = parseScoreCellValue(grid[0][0], scoreScale);
      if (parsed.valid) {
        e.preventDefault();
        const targetStudent = sortedMatrixStudents[startRowIdx];
        const targetSub = filteredSubjects[startSubjectIdx];
        if (targetStudent && targetSub) {
          setMatrixGrid((prev) => ({
            ...prev,
            [targetStudent.STUDENT_ID]: {
              ...(prev[targetStudent.STUDENT_ID] || {}),
              [targetSub.SUBJECT_ID]: parsed.value,
            },
          }));
        }
      }
      return;
    }

    e.preventDefault();
    const { appliedRows, maxCols } = applyMatrixGridPaste(grid, startRowIdx, startSubjectIdx);
    if (appliedRows > 0) {
      onToast(
        'info',
        `Berhasil menempel ${appliedRows} baris × ${maxCols} kolom nilai ${activeParamLabel} dari clipboard Excel.`
      );
    } else {
      onToast('error', 'Data clipboard tidak berisi angka nilai yang valid pada posisi mapel.');
    }
  };

  const handleMatrixQuickPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    if (isArchiveYear) {
      e.preventDefault();
      return;
    }
    const grid = extractExcelClipboardGrid(e.clipboardData);
    e.preventDefault();
    e.currentTarget.value = '';
    if (grid.length === 0) return;
    const { appliedRows, maxCols } = applyMatrixGridPaste(grid, 0, matrixQuickPasteStartCol);
    if (appliedRows > 0) {
      onToast(
        'info',
        `Berhasil menempel ${appliedRows} baris × ${maxCols} kolom nilai ${activeParamLabel} dari clipboard Excel (mulai baris 1).`
      );
    } else {
      onToast('error', 'Data clipboard tidak berisi angka nilai yang valid.');
    }
  };

  const applyNotesClipboardText = (
    text: string,
    startRowIdx: number,
    startColIdx: number
  ): number => {
    const lines = text
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .split('\n')
      .filter((l) => l.trim() !== '');
    if (lines.length === 0) return 0;

    const defaultPred = db.SETTINGS.SYAKHSIYAH_CATEGORIES[1]?.labelArab || 'جيد جداً';
    const syakhsiyahOpts = db.SETTINGS.SYAKHSIYAH_CATEGORIES || [];

    setNotesGrid((prev) => {
      const next = { ...prev };
      lines.forEach((line, rowOffset) => {
        const targetStudent = sortedNotesStudents[startRowIdx + rowOffset];
        if (!targetStudent) return;
        const cols = line.split('\t');
        const cur = {
          ...(next[targetStudent.STUDENT_ID] || {
            sick: '0',
            permission: '0',
            absent: '0',
            suluk: defaultPred,
            nadhafah: defaultPred,
            muwazhabah: defaultPred,
            note: '',
          }),
        };
        cols.forEach((rawCol, colOffset) => {
          const targetField: NotesPasteCol | undefined =
            NOTES_PASTE_COLUMNS[startColIdx + colOffset];
          if (!targetField) return;
          const trimmed = rawCol.trim();
          if (targetField === 'sick' || targetField === 'permission' || targetField === 'absent') {
            const numStr = trimmed.replace(',', '.');
            if (numStr !== '' && !Number.isNaN(Number(numStr))) {
              cur[targetField] = String(Math.max(0, Math.round(Number(numStr))));
            }
          } else if (
            targetField === 'suluk' ||
            targetField === 'nadhafah' ||
            targetField === 'muwazhabah'
          ) {
            if (trimmed !== '') {
              cur[targetField] = resolveSyakhsiyahPaste(trimmed, syakhsiyahOpts);
            }
          } else if (targetField === 'note') {
            cur.note = trimmed;
          }
        });
        next[targetStudent.STUDENT_ID] = cur;
      });
      return next;
    });

    return lines.length;
  };

  const handleNotesInputPaste = (
    e: React.ClipboardEvent<HTMLInputElement>,
    startRowIdx: number,
    startColIdx: number
  ) => {
    if (isArchiveYear) {
      e.preventDefault();
      return;
    }
    const text = e.clipboardData.getData('text/plain');
    if (!text.includes('\t') && !text.includes('\n') && !text.includes('\r')) {
      return;
    }
    e.preventDefault();
    const count = applyNotesClipboardText(text, startRowIdx, startColIdx);
    if (count > 0) {
      onToast(
        'info',
        `Berhasil menempel ${count} baris data Absensi & Syakhsiyah dari clipboard Excel.`
      );
    }
  };

  const handleNotesSelectPaste = (
    e: React.ClipboardEvent<HTMLSelectElement>,
    startRowIdx: number,
    startColIdx: number
  ) => {
    if (isArchiveYear) {
      e.preventDefault();
      return;
    }
    const text = e.clipboardData.getData('text/plain');
    if (!text || text.trim() === '') return;
    e.preventDefault();
    const count = applyNotesClipboardText(text, startRowIdx, startColIdx);
    if (count > 0) {
      onToast(
        'info',
        `Berhasil menempel ${count} baris data Syakhsiyah dari clipboard Excel.`
      );
    }
  };

  const handleNotesQuickPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    if (isArchiveYear) {
      e.preventDefault();
      return;
    }
    const text = e.clipboardData.getData('text/plain');
    e.preventDefault();
    e.currentTarget.value = '';
    if (!text || text.trim() === '') return;
    const count = applyNotesClipboardText(text, 0, notesQuickPasteStartCol);
    if (count > 0) {
      onToast(
        'info',
        `Berhasil menempel ${count} baris data dari clipboard Excel (mulai baris 1).`
      );
    }
  };

  const handleSaveScores = async () => {
    if (isArchiveYear || !classId || !subjectId) return;
    setSaving(true);
    try {
      const entries = classStudents.map((stu) => {
        const g = scoreGrid[stu.STUDENT_ID] || {};
        const components: Record<string, number | null> = {};
        categories.forEach((cat) => {
          const parsed = parseScoreCellValue(g[cat.id] ?? '', scoreScale);
          components[cat.id] = parsed.valid && parsed.value !== '' ? Number(parsed.value) : null;
        });
        return {
          studentId: stu.STUDENT_ID,
          components,
        };
      });
      await apiFetch('/api/scores/batch', {
        method: 'POST',
        body: JSON.stringify({
          classId,
          subjectId,
          semester,
          academicYear: selectedYear,
          entries,
        }),
      });
      await onRefresh();
      onToast('success', 'Nilai mata pelajaran & rekap peringkat berhasil disimpan.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal menyimpan nilai');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveMatrixScores = async () => {
    if (isArchiveYear || !classId) return;
    setSaving(true);
    try {
      const entries: Array<{ studentId: string; subjectId: string; value: number | null }> = [];
      classStudents.forEach((stu) => {
        const row = matrixGrid[stu.STUDENT_ID] || {};
        filteredSubjects.forEach((sub) => {
          const parsed = parseScoreCellValue(row[sub.SUBJECT_ID] ?? '', scoreScale);
          entries.push({
            studentId: stu.STUDENT_ID,
            subjectId: sub.SUBJECT_ID,
            value: parsed.valid && parsed.value !== '' ? Number(parsed.value) : null,
          });
        });
      });
      await apiFetch('/api/scores/batch-matrix', {
        method: 'POST',
        body: JSON.stringify({
          classId,
          semester,
          academicYear: selectedYear,
          parameter: scoreParam,
          entries,
        }),
      });
      await onRefresh();
      onToast(
        'success',
        `Nilai ${activeParamLabel} semua mata pelajaran & rekap peringkat berhasil disimpan.`
      );
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal menyimpan nilai');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveTahfidz = async () => {
    if (isArchiveYear || !classId) return;
    setSaving(true);
    try {
      const entries = classStudents.map((stu) => {
        const g = tahfidzGrid[stu.STUDENT_ID] || { type: 'بالنظر', score: '' };
        return {
          STUDENT_ID: stu.STUDENT_ID,
          TAHFIDZ_TYPE: g.type,
          TAHFIDZ_SCORE: g.score === '' ? null : Number(g.score),
        };
      });
      await apiFetch('/api/notes/batch', {
        method: 'POST',
        body: JSON.stringify({
          classId,
          semester,
          academicYear: selectedYear,
          entries,
        }),
      });
      await onRefresh();
      onToast('success', 'Nilai Tahfidz Al-Qur’an berhasil disimpan.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal menyimpan nilai Tahfidz');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveNotes = async () => {
    if (isArchiveYear || !classId) return;
    setSaving(true);
    try {
      const entries = classStudents.map((stu) => {
        const n = notesGrid[stu.STUDENT_ID];
        return {
          STUDENT_ID: stu.STUDENT_ID,
          SICK: Number(n?.sick) || 0,
          PERMISSION: Number(n?.permission) || 0,
          ABSENT: Number(n?.absent) || 0,
          SYAKHSIYAH_SULUK: n?.suluk || 'جيد جداً',
          SYAKHSIYAH_NADHAFAH: n?.nadhafah || 'جيد جداً',
          SYAKHSIYAH_MUWAZHABAH: n?.muwazhabah || 'جيد جداً',
          NOTE: n?.note || '',
        };
      });
      await apiFetch('/api/notes/batch', {
        method: 'POST',
        body: JSON.stringify({
          classId,
          semester,
          academicYear: selectedYear,
          entries,
        }),
      });
      await onRefresh();
      onToast('success', 'Absensi, Syakhsiyah & Catatan Guru berhasil disimpan.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal menyimpan catatan');
    } finally {
      setSaving(false);
    }
  };

  const applyProgramToClass = () => {
    setTahfidzGrid((prev) => {
      const next = { ...prev };
      classStudents.forEach((stu) => {
        next[stu.STUDENT_ID] = {
          ...(next[stu.STUDENT_ID] || { score: '' }),
          type: bulkTahfidzProgram,
        };
      });
      return next;
    });
    onToast('info', `Program "${bulkTahfidzProgram}" diterapkan ke seluruh kelas.`);
  };

  const handleCopyMapelHeaders = async () => {
    const headers =
      inputMode === 'single-subject'
        ? [
            'No',
            'NIS',
            'Nama Siswa',
            ...categories.map((cat) => `${cat.name} (${cat.weight}%)`),
            'Nilai Akhir',
            'Terbilang Arab (التفقيط)',
          ]
        : [
            'No',
            'NIS',
            'Nama',
            ...filteredSubjects.map((sub) => sub.CODE?.trim() || sub.SUBJECT_NAME),
            'Total',
            'Rata²',
            'Peringkat',
            'Predikat',
          ];

    const tsv = headers.join('\t');
    try {
      await navigator.clipboard.writeText(tsv);
      onToast('success', `${headers.length} header kolom berhasil disalin (siap tempel ke Excel).`);
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = tsv;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        onToast('success', `${headers.length} header kolom berhasil disalin (siap tempel ke Excel).`);
      } catch {
        onToast('error', 'Gagal menyalin header ke clipboard.');
      }
    }
  };

  const renderSaveControl = () =>
    isArchiveYear ? (
      <span className="inline-flex items-center rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 whitespace-nowrap">
        Arsip ({selectedYear}) — Hanya Lihat
      </span>
    ) : (
      <button
        type="button"
        disabled={saving || classStudents.length === 0}
        onClick={
          activeTab === 'scores'
            ? inputMode === 'all-subjects'
              ? handleSaveMatrixScores
              : handleSaveScores
            : activeTab === 'tahfidz'
            ? handleSaveTahfidz
            : handleSaveNotes
        }
        className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-blue-700 disabled:opacity-60 whitespace-nowrap"
      >
        <Save className="h-3.5 w-3.5" />
        <span>{saving ? 'Menyimpan...' : 'Simpan Perubahan'}</span>
      </button>
    );

  return (
    <div className="space-y-3">
      {/* Compact Unified Filter + Navigation Bar */}
      <div className="space-y-2.5 rounded-2xl border border-[#e6dcc6] bg-[#fdfaf3] p-3">
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600">
              Tahun Pelajaran
            </label>
            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(e.target.value)}
              className="w-full rounded-lg border border-[#d9ceb4] bg-white px-2.5 py-1.5 font-mono text-sm text-slate-900"
            >
              {sortAcademicYearsAsc(db.ACADEMIC_YEARS).map((y) => (
                <option key={y.YEAR_ID} value={y.YEAR_NAME}>
                  {y.YEAR_NAME}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600">Kelas</label>
            <select
              value={classId}
              onChange={(e) => setClassId(e.target.value)}
              className="w-full rounded-lg border border-[#d9ceb4] bg-white px-2.5 py-1.5 text-sm text-slate-900"
            >
              <option value="">-- Pilih Kelas --</option>
              {classesForSelectedYear.map((c) => (
                <option key={c.CLASS_ID} value={c.CLASS_ID}>
                  {c.CLASS_NAME} ({c.LEVEL})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600">Semester</label>
            <select
              value={semester}
              onChange={(e) => setSemester(Number(e.target.value) as 1 | 2)}
              className="w-full rounded-lg border border-[#d9ceb4] bg-white px-2.5 py-1.5 text-sm text-slate-900"
            >
              <option value={1}>Semester 1 (الأول)</option>
              <option value={2}>Semester 2 (الثاني)</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600">
              Mata Pelajaran ({selectedClass?.LEVEL || '-'})
            </label>
            <select
              value={subjectId}
              disabled={activeTab !== 'scores' || inputMode === 'all-subjects'}
              onChange={(e) => setSubjectId(e.target.value)}
              className="w-full rounded-lg border border-[#d9ceb4] bg-white px-2.5 py-1.5 text-sm text-slate-900 disabled:bg-slate-100 disabled:text-slate-400"
            >
              {filteredSubjects.map((s) => (
                <option key={s.SUBJECT_ID} value={s.SUBJECT_ID}>
                  {s.SUBJECT_NAME} — {s.SUBJECT_NAME_ARAB}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Compact Tabs + Mode & Parameter Row */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#e6dcc6]/80 pt-2.5">
          <DynamicTabs
            layoutId="grading-main-tabs"
            size="sm"
            value={activeTab}
            onChange={setActiveTab}
            tabs={[
              { id: 'scores', label: '1. Nilai Mapel' },
              { id: 'tahfidz', label: '2. Tahfidz Al-Qur’an' },
              { id: 'notes', label: '3. Absensi & Syakhsiyah' },
            ]}
          />

          {activeTab === 'scores' && (
            <div className="flex flex-wrap items-center gap-2">
              <DynamicTabs
                layoutId="grading-input-mode"
                size="sm"
                value={inputMode}
                onChange={setInputMode}
                tabs={[
                  { id: 'single-subject', label: 'Per Mapel' },
                  { id: 'all-subjects', label: 'Semua Mapel (Per Parameter)' },
                ]}
              />

              {inputMode === 'all-subjects' && (
                <DynamicTabs
                  layoutId="grading-param-tabs"
                  size="sm"
                  variant="gold"
                  value={scoreParam}
                  onChange={setScoreParam}
                  tabs={categories.map((cat) => ({
                    id: cat.id,
                    label: cat.name,
                  }))}
                />
              )}
            </div>
          )}
        </div>
      </div>

      {/* Tab 1: Nilai Mapel */}
      <TabContentReveal activeKey={`${activeTab}-${inputMode}`}>
      {activeTab === 'scores' && (
        <div className="space-y-2.5 rounded-2xl border border-[#e6dcc6] bg-[#fdfaf3] p-3">
          {/* Compact Table Toolbar with Simpan Perubahan right above table header */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#e6dcc6] bg-white px-3 py-2 text-xs text-slate-600">
            <div className="flex flex-wrap items-center gap-2">
              <span title="Tempel dari Excel">
                <ExcelIcon className="h-4 w-4 shrink-0" />
              </span>
              {inputMode === 'single-subject' ? (
                <>
                  <select
                    value={scoreQuickPasteStartCol}
                    disabled={isArchiveYear}
                    onChange={(e) => setScoreQuickPasteStartCol(Number(e.target.value))}
                    aria-label="Kolom awal tempel nilai mapel"
                    className="rounded-lg border border-[#d9ceb4] bg-[#fdfaf3] px-2 py-1 text-xs font-semibold text-slate-800 disabled:opacity-50"
                  >
                    {categories.map((cat, idx) => (
                      <option key={cat.id} value={idx}>
                        Tempel mulai: {cat.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value=""
                    readOnly
                    disabled={isArchiveYear}
                    onPaste={handleScoreQuickPaste}
                    placeholder={isArchiveYear ? 'Mode Arsip' : 'Tempel (Ctrl+V)...'}
                    className="w-36 cursor-text rounded-lg border border-dashed border-[#064e3b]/60 bg-emerald-50/40 px-2.5 py-1 text-xs font-medium text-slate-700 placeholder:text-slate-500 focus:border-[#064e3b] focus:bg-white focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                  />
                </>
              ) : (
                <>
                  <select
                    value={matrixQuickPasteStartCol}
                    disabled={isArchiveYear}
                    onChange={(e) => setMatrixQuickPasteStartCol(Number(e.target.value))}
                    aria-label="Mapel awal tempel nilai"
                    className="max-w-[180px] rounded-lg border border-[#d9ceb4] bg-[#fdfaf3] px-2 py-1 text-xs font-semibold text-slate-800 disabled:opacity-50"
                  >
                    {filteredSubjects.map((sub, idx) => (
                      <option key={sub.SUBJECT_ID} value={idx}>
                        Tempel ({activeParamLabel}) mulai: {sub.CODE?.trim() || sub.SUBJECT_NAME}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value=""
                    readOnly
                    disabled={isArchiveYear}
                    onPaste={handleMatrixQuickPaste}
                    placeholder={isArchiveYear ? 'Mode Arsip' : 'Tempel (Ctrl+V)...'}
                    className="w-36 cursor-text rounded-lg border border-dashed border-[#064e3b]/60 bg-emerald-50/40 px-2.5 py-1 text-xs font-medium text-slate-700 placeholder:text-slate-500 focus:border-[#064e3b] focus:bg-white focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                  />
                </>
              )}
              <span className="hidden font-mono text-[11px] font-semibold text-[#064e3b] xl:inline">
                {scaleCfg.label} · {categories.map((c) => `${c.name} ${c.weight}%`).join(' · ')} ·{' '}
                {db.SETTINGS.SCORE_ROUNDING === 'ROUND' ? 'Bulat' : 'Desimal'}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopyMapelHeaders}
                title="Salin seluruh header kolom tabel ini ke clipboard untuk ditempel ke Excel (atau blok langsung teks header di tabel lalu tekan Ctrl+C)"
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#d9ceb4] bg-[#fdfaf3] px-3 py-1.5 text-xs font-semibold text-[#064e3b] transition-colors hover:bg-[#f6f2e8] whitespace-nowrap"
              >
                <Copy className="h-3.5 w-3.5" />
                <span>Salin Header</span>
              </button>
              {renderSaveControl()}
            </div>
          </div>

          {inputMode === 'single-subject' ? (
            <div className="max-h-[70vh] overflow-auto rounded-xl border border-[#e6dcc6] bg-white">
              <table className="w-full text-left text-sm">
                <thead
                  onCopy={handleTableHeaderCopy}
                  className="sticky top-0 z-20 bg-[#064e3b] text-white select-text selection:bg-[#fde047] selection:text-[#064e3b]"
                >
                  <tr className="border-b border-[#042f24] bg-[#064e3b] text-xs font-semibold text-white">
                    <th className="w-12 px-3 py-2.5 text-center select-text">No</th>
                    <SortableTh
                      label="NIS"
                      sortKey="nis"
                      sort={scoreSort}
                      onSort={(k, d) => setScoreSort((p) => toggleSort(p, k, d))}
                      className="px-3 py-2.5"
                    />
                    <SortableTh
                      label="Nama Siswa"
                      sortKey="name"
                      sort={scoreSort}
                      onSort={(k, d) => setScoreSort((p) => toggleSort(p, k, d))}
                      className="px-3 py-2.5"
                    />
                    {categories.map((cat) => (
                      <SortableTh
                        key={cat.id}
                        label={`${cat.name} (${cat.weight}%)`}
                        sortKey={`cat:${cat.id}`}
                        sort={scoreSort}
                        onSort={(k, d) => setScoreSort((p) => toggleSort(p, k, d))}
                        defaultDir="desc"
                        align="center"
                        className="w-28 px-3 py-2.5 text-center whitespace-nowrap"
                      />
                    ))}
                    <SortableTh
                      label="Nilai Akhir"
                      sortKey="final"
                      sort={scoreSort}
                      onSort={(k, d) => setScoreSort((p) => toggleSort(p, k, d))}
                      defaultDir="desc"
                      align="right"
                      className="w-28 px-3 py-2.5 text-right"
                    />
                    <th className="px-3 py-2.5 text-right">Terbilang Arab (التفقيط)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e6dcc6]/70">
                  {sortedScoreStudents.length === 0 ? (
                    <tr>
                      <td colSpan={5 + categories.length} className="py-8 text-center text-xs text-slate-500">
                        Tidak ada siswa aktif di kelas ini.
                      </td>
                    </tr>
                  ) : (
                    sortedScoreStudents.map((stu, idx) => {
                      const row = scoreGrid[stu.STUDENT_ID] || {};
                      const fin = computeFinal(row);
                      const arabWords = fin !== null ? numberToArabicWords(fin) : '';
                      return (
                        <tr key={stu.STUDENT_ID} className="hover:bg-[#f6f2e8]/60">
                          <td className="px-3 py-2 text-center font-mono text-xs text-slate-600">
                            {idx + 1}
                          </td>
                          <td className="px-3 py-2 font-mono text-xs text-slate-700">{stu.NIS}</td>
                          <td className="px-3 py-2 font-semibold text-slate-900">{stu.NAME}</td>
                          {categories.map((cat, catIdx) => (
                            <td key={cat.id} className="px-3 py-2">
                              <input
                                type="text"
                                inputMode="decimal"
                                disabled={isArchiveYear}
                                value={row[cat.id] ?? ''}
                                aria-label={`${stu.NAME} - ${cat.name}`}
                                onPaste={(e) => handleExcelPaste(e, idx, catIdx)}
                                onChange={(e) => {
                                  const raw = normalizeScoreDigitsAndDecimal(e.target.value);
                                  if (raw !== '' && !/^\d*\.?\d*$/.test(raw)) return;
                                  setScoreGrid((prev) => ({
                                    ...prev,
                                    [stu.STUDENT_ID]: {
                                      ...(prev[stu.STUDENT_ID] || {}),
                                      [cat.id]: raw,
                                    },
                                  }));
                                }}
                                onBlur={(e) => {
                                  const parsed = parseScoreCellValue(e.target.value, scoreScale);
                                  if (parsed.valid && parsed.value !== (row[cat.id] ?? '')) {
                                    setScoreGrid((prev) => ({
                                      ...prev,
                                      [stu.STUDENT_ID]: {
                                        ...(prev[stu.STUDENT_ID] || {}),
                                        [cat.id]: parsed.value,
                                      },
                                    }));
                                  }
                                }}
                                className="w-full min-w-[78px] rounded-lg border border-[#d9ceb4] bg-white px-2.5 py-1.5 text-center font-mono text-sm text-slate-900 focus:border-[#064e3b] focus:outline-none disabled:bg-slate-100 disabled:text-slate-600"
                              />
                            </td>
                          ))}
                          <td className="px-3 py-2 text-right font-mono font-bold text-[#064e3b] tabular-nums">
                            {fin !== null ? (
                              <span>
                                {fin} <span className="font-arabic text-base">({toArabicDigits(fin)})</span>
                              </span>
                            ) : (
                              '-'
                            )}
                          </td>
                          <td className="font-arabic px-3 py-2 text-right text-lg text-slate-900" dir="rtl">
                            {arabWords || '-'}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="max-h-[70vh] overflow-auto rounded-xl border border-[#e6dcc6] bg-white">
              <table className="w-full text-left text-sm">
                <thead
                  onCopy={handleTableHeaderCopy}
                  className="sticky top-0 z-20 bg-[#064e3b] text-white select-text selection:bg-[#fde047] selection:text-[#064e3b]"
                >
                  <tr className="border-b border-[#042f24] bg-[#064e3b] text-xs font-semibold text-white">
                    <th className="sticky left-0 z-30 w-12 min-w-[3rem] bg-[#064e3b] px-2 py-2.5 text-center text-white select-text">
                      No
                    </th>
                    <SortableTh
                      label="NIS"
                      sortKey="nis"
                      sort={matrixSort}
                      onSort={(k, d) => setMatrixSort((p) => toggleSort(p, k, d))}
                      className="sticky left-12 z-30 w-28 min-w-[7rem] bg-[#064e3b] px-3 py-2.5"
                    />
                    <SortableTh
                      label="Nama"
                      sortKey="name"
                      sort={matrixSort}
                      onSort={(k, d) => setMatrixSort((p) => toggleSort(p, k, d))}
                      className="sticky left-40 z-30 min-w-[200px] border-r border-emerald-700/80 bg-[#064e3b] px-3 py-2.5"
                    />
                    {filteredSubjects.map((sub) => (
                      <SortableTh
                        key={sub.SUBJECT_ID}
                        label={sub.CODE?.trim() || sub.SUBJECT_NAME}
                        title={`${sub.CODE?.trim() ? `${sub.CODE.trim()} — ` : ''}${sub.SUBJECT_NAME}`}
                        sortKey={sub.SUBJECT_ID}
                        sort={matrixSort}
                        onSort={(k, d) => setMatrixSort((p) => toggleSort(p, k, d))}
                        defaultDir="desc"
                        align="center"
                        className="min-w-[82px] px-1.5 py-2.5 text-center whitespace-nowrap font-mono"
                      />
                    ))}
                    <SortableTh
                      label="Total"
                      sortKey="total"
                      sort={matrixSort}
                      onSort={(k, d) => setMatrixSort((p) => toggleSort(p, k, d))}
                      defaultDir="desc"
                      align="right"
                      className="min-w-[78px] border-l border-[#d4af37]/70 bg-[#064e3b] px-2.5 py-2.5 text-right whitespace-nowrap"
                      buttonClassName="text-[#fde047]"
                    />
                    <SortableTh
                      label="Rata²"
                      sortKey="average"
                      sort={matrixSort}
                      onSort={(k, d) => setMatrixSort((p) => toggleSort(p, k, d))}
                      defaultDir="desc"
                      align="right"
                      className="min-w-[78px] bg-[#064e3b] px-2.5 py-2.5 text-right whitespace-nowrap"
                      buttonClassName="text-[#fde047]"
                    />
                    <SortableTh
                      label="Peringkat"
                      sortKey="rank"
                      sort={matrixSort}
                      onSort={(k, d) => setMatrixSort((p) => toggleSort(p, k, d))}
                      align="center"
                      className="min-w-[76px] bg-[#064e3b] px-2.5 py-2.5 text-center whitespace-nowrap"
                      buttonClassName="text-[#fde047]"
                    />
                    <SortableTh
                      label="Predikat"
                      sortKey="predicate"
                      sort={matrixSort}
                      onSort={(k, d) => setMatrixSort((p) => toggleSort(p, k, d))}
                      align="center"
                      className="min-w-[96px] bg-[#064e3b] px-2.5 py-2.5 text-center whitespace-nowrap"
                      buttonClassName="text-[#fde047]"
                    />
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e6dcc6]/70">
                  {sortedMatrixStudents.length === 0 ? (
                    <tr>
                      <td
                        colSpan={7 + filteredSubjects.length}
                        className="py-8 text-center text-xs text-slate-500"
                      >
                        Tidak ada siswa aktif di kelas ini.
                      </td>
                    </tr>
                  ) : filteredSubjects.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-xs text-slate-500">
                        Belum ada mata pelajaran aktif untuk jenjang {selectedClass?.LEVEL || '-'}.
                      </td>
                    </tr>
                  ) : (
                    sortedMatrixStudents.map((stu, rowIdx) => {
                      const row = matrixGrid[stu.STUDENT_ID] || {};
                      const summary = matrixAnalytics.byStudent.get(stu.STUDENT_ID);
                      return (
                        <tr key={stu.STUDENT_ID} className="group hover:bg-[#f6f2e8]/60">
                          <td className="sticky left-0 z-10 w-12 min-w-[3rem] bg-[#fdfaf3] px-2 py-2 text-center font-mono text-xs text-slate-600 group-hover:bg-[#f6f2e8]">
                            {rowIdx + 1}
                          </td>
                          <td className="sticky left-12 z-10 w-28 min-w-[7rem] bg-[#fdfaf3] px-3 py-2 font-mono text-xs text-slate-700 group-hover:bg-[#f6f2e8]">
                            {stu.NIS}
                          </td>
                          <td className="sticky left-40 z-10 min-w-[200px] border-r border-[#e6dcc6] bg-[#fdfaf3] px-3 py-2 font-semibold text-slate-900 group-hover:bg-[#f6f2e8]">
                            {stu.NAME}
                          </td>
                          {filteredSubjects.map((sub, colIdx) => {
                            const rawCell = row[sub.SUBJECT_ID] ?? '';
                            const cellNum =
                              rawCell !== '' && Number.isFinite(Number(rawCell))
                                ? Number(rawCell)
                                : null;
                            const isLowScore = cellNum !== null && cellNum <= scaleCfg.lowThreshold;
                            return (
                              <td key={sub.SUBJECT_ID} className="px-1.5 py-1.5">
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  disabled={isArchiveYear}
                                  value={rawCell}
                                  aria-label={`${stu.NAME} - ${sub.SUBJECT_NAME} (${activeParamLabel})`}
                                  onPaste={(e) => handleMatrixPaste(e, rowIdx, colIdx)}
                                  onChange={(e) => {
                                    const raw = normalizeScoreDigitsAndDecimal(e.target.value);
                                    if (raw !== '' && !/^\d*\.?\d*$/.test(raw)) return;
                                    setMatrixGrid((prev) => ({
                                      ...prev,
                                      [stu.STUDENT_ID]: {
                                        ...(prev[stu.STUDENT_ID] || {}),
                                        [sub.SUBJECT_ID]: raw,
                                      },
                                    }));
                                  }}
                                  onBlur={(e) => {
                                    const parsed = parseScoreCellValue(e.target.value, scoreScale);
                                    if (parsed.valid && parsed.value !== (row[sub.SUBJECT_ID] ?? '')) {
                                      setMatrixGrid((prev) => ({
                                        ...prev,
                                        [stu.STUDENT_ID]: {
                                          ...(prev[stu.STUDENT_ID] || {}),
                                          [sub.SUBJECT_ID]: parsed.value,
                                        },
                                      }));
                                    }
                                  }}
                                  className={`w-full min-w-[64px] rounded-lg border px-1.5 py-1.5 text-center font-mono text-sm focus:outline-none ${
                                    isLowScore
                                      ? 'border-red-400 bg-red-50 font-bold text-red-700 focus:border-red-600 disabled:bg-red-50 disabled:text-red-700'
                                      : 'border-[#d9ceb4] bg-white text-slate-900 focus:border-[#064e3b] disabled:bg-slate-100 disabled:text-slate-600'
                                  }`}
                                />
                              </td>
                            );
                          })}
                          <td className="border-l border-yellow-200 bg-yellow-50/90 px-2.5 py-2 text-right font-mono font-bold text-slate-900 tabular-nums group-hover:bg-yellow-100/80">
                            {formatScoreNumber(summary?.total, db.SETTINGS.SCORE_ROUNDING)}
                          </td>
                          <td
                            className={`bg-yellow-50/90 px-2.5 py-2 text-right font-mono font-bold tabular-nums group-hover:bg-yellow-100/80 ${
                              summary?.avg !== null && summary?.avg !== undefined && summary.avg <= scaleCfg.lowThreshold
                                ? 'text-red-700'
                                : 'text-[#064e3b]'
                            }`}
                          >
                            {formatScoreNumber(summary?.avg, db.SETTINGS.SCORE_ROUNDING, true)}
                          </td>
                          <td className="bg-yellow-50/90 px-2.5 py-2 text-center font-mono font-bold text-amber-950 group-hover:bg-yellow-100/80">
                            {summary?.rank !== null && summary?.rank !== undefined ? summary.rank : '-'}
                          </td>
                          <td
                            className="font-arabic bg-yellow-50/90 px-2.5 py-2 text-center text-sm font-bold text-slate-900 group-hover:bg-yellow-100/80"
                            dir="rtl"
                          >
                            {summary?.predicate || '-'}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
                {sortedMatrixStudents.length > 0 && filteredSubjects.length > 0 && (
                  <tfoot>
                    <tr className="border-t-2 border-[#d9ceb4] bg-[#f6f2e8] text-xs font-bold text-slate-800">
                      <td className="sticky left-0 z-10 bg-[#f6f2e8] px-2 py-2.5"></td>
                      <td className="sticky left-12 z-10 bg-[#f6f2e8] px-3 py-2.5"></td>
                      <td className="sticky left-40 z-10 border-r border-[#e6dcc6] bg-[#f6f2e8] px-3 py-2.5 text-slate-900">
                        Rata² Mapel
                      </td>
                      {filteredSubjects.map((sub) => {
                        const subAvg = matrixAnalytics.subjectAverages.get(sub.SUBJECT_ID) ?? null;
                        const isLowAvg = subAvg !== null && subAvg <= scaleCfg.lowThreshold;
                        return (
                          <td
                            key={sub.SUBJECT_ID}
                            className={`px-1.5 py-2.5 text-center font-mono tabular-nums ${
                              isLowAvg ? 'bg-red-50 text-red-700' : 'text-slate-900'
                            }`}
                          >
                            {formatScoreNumber(subAvg, db.SETTINGS.SCORE_ROUNDING, true)}
                          </td>
                        );
                      })}
                      <td className="border-l border-yellow-300 bg-yellow-100/90 px-2.5 py-2.5 text-right font-mono tabular-nums text-amber-950">
                        {formatScoreNumber(matrixAnalytics.classAvgTotal, db.SETTINGS.SCORE_ROUNDING)}
                      </td>
                      <td
                        className={`bg-yellow-100/90 px-2.5 py-2.5 text-right font-mono tabular-nums ${
                          matrixAnalytics.classAvgMean !== null && matrixAnalytics.classAvgMean <= scaleCfg.lowThreshold
                            ? 'text-red-700'
                            : 'text-amber-950'
                        }`}
                      >
                        {formatScoreNumber(matrixAnalytics.classAvgMean, db.SETTINGS.SCORE_ROUNDING, true)}
                      </td>
                      <td className="bg-yellow-100/90 px-2.5 py-2.5 text-center text-amber-950">-</td>
                      <td className="bg-yellow-100/90 px-2.5 py-2.5 text-center text-amber-950">-</td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          )}
        </div>
      )}

      {/* Tab 2: Tahfidz Al-Qur'an */}
      {activeTab === 'tahfidz' && (
        <div className="space-y-2.5 rounded-2xl border border-[#e6dcc6] bg-[#fdfaf3] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#e6dcc6] bg-white px-3 py-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <BookOpenCheck className="h-3.5 w-3.5 text-[#064e3b]" />
                <span>Program Massal:</span>
              </div>
              <select
                disabled={isArchiveYear}
                value={bulkTahfidzProgram}
                onChange={(e) => setBulkTahfidzProgram(e.target.value as TahfidzType)}
                className="rounded-lg border border-[#d9ceb4] bg-white px-2.5 py-1 text-xs font-semibold text-slate-900 disabled:bg-slate-100"
              >
                <option value="ينبعاء">ينبعاء (Yanbu&apos;a)</option>
                <option value="بالنظر">بالنظر (Binnadzor)</option>
                <option value="بالغيب">بالغيب (Bil Ghoib)</option>
              </select>
              <button
                type="button"
                disabled={isArchiveYear}
                onClick={applyProgramToClass}
                className="inline-flex items-center gap-1 rounded-lg bg-[#064e3b] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#042f24] disabled:opacity-50"
              >
                <Check className="h-3.5 w-3.5" />
                <span>Terapkan</span>
              </button>
            </div>

            {renderSaveControl()}
          </div>

          <div className="max-h-[70vh] overflow-auto rounded-xl border border-[#e6dcc6] bg-white">
            <table className="w-full text-left text-sm">
              <thead
                onCopy={handleTableHeaderCopy}
                className="sticky top-0 z-20 bg-[#064e3b] text-white select-text selection:bg-[#fde047] selection:text-[#064e3b]"
              >
                <tr className="border-b border-[#042f24] bg-[#064e3b] text-xs font-semibold text-white">
                  <th className="w-12 px-3 py-2.5 text-center select-text">No</th>
                  <SortableTh
                    label="Nama Siswa"
                    sortKey="name"
                    sort={tahfidzSort}
                    onSort={(k, d) => setTahfidzSort((p) => toggleSort(p, k, d))}
                    className="px-3 py-2.5"
                  />
                  <SortableTh
                    label="Program Tahfidz"
                    sortKey="type"
                    sort={tahfidzSort}
                    onSort={(k, d) => setTahfidzSort((p) => toggleSort(p, k, d))}
                    className="w-48 px-3 py-2.5"
                  />
                  <SortableTh
                    label="Nilai Angka"
                    sortKey="score"
                    sort={tahfidzSort}
                    onSort={(k, d) => setTahfidzSort((p) => toggleSort(p, k, d))}
                    defaultDir="desc"
                    align="center"
                    className="w-32 px-3 py-2.5 text-center"
                  />
                  <th className="px-3 py-2.5 text-right">Terbilang Arab (التفقيط)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e6dcc6]/70">
                {sortedTahfidzStudents.map((stu, idx) => {
                  const row = tahfidzGrid[stu.STUDENT_ID] || { type: 'بالنظر', score: '' };
                  const numScore =
                    row.score === ''
                      ? null
                      : applyScoreRounding(Number(row.score), db.SETTINGS.SCORE_ROUNDING);
                  return (
                    <tr key={stu.STUDENT_ID} className="hover:bg-[#f6f2e8]/60">
                      <td className="px-3 py-2 text-center font-mono text-xs text-slate-600">
                        {idx + 1}
                      </td>
                      <td className="px-3 py-2 font-semibold text-slate-900">{stu.NAME}</td>
                      <td className="px-3 py-2">
                        <select
                          disabled={isArchiveYear}
                          value={row.type}
                          onChange={(e) =>
                            setTahfidzGrid((prev) => ({
                              ...prev,
                              [stu.STUDENT_ID]: { ...row, type: e.target.value },
                            }))
                          }
                          className="w-full rounded-lg border border-[#d9ceb4] bg-white px-2.5 py-1.5 text-sm text-slate-900 disabled:bg-slate-100 disabled:text-slate-600"
                        >
                          <option value="ينبعاء">ينبعاء (Yanbu&apos;a)</option>
                          <option value="بالنظر">بالنظر (Binnadzor)</option>
                          <option value="بالغيب">بالغيب (Bil Ghoib)</option>
                        </select>
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          step="0.01"
                          disabled={isArchiveYear}
                          value={row.score}
                          onChange={(e) =>
                            setTahfidzGrid((prev) => ({
                              ...prev,
                              [stu.STUDENT_ID]: { ...row, score: e.target.value },
                            }))
                          }
                          className="w-full rounded-lg border border-[#d9ceb4] bg-white px-2.5 py-1.5 text-center font-mono text-sm text-slate-900 disabled:bg-slate-100 disabled:text-slate-600"
                        />
                      </td>
                      <td className="font-arabic px-3 py-2 text-right text-lg text-slate-900" dir="rtl">
                        {numScore !== null && Number.isFinite(numScore)
                          ? numberToArabicWords(numScore)
                          : '-'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 3: Absensi & Syakhsiyah */}
      {activeTab === 'notes' && (
        <div className="space-y-2.5 rounded-2xl border border-[#e6dcc6] bg-[#fdfaf3] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#e6dcc6] bg-white px-3 py-2 text-xs text-slate-600">
            <div className="flex flex-wrap items-center gap-2">
              <span title="Tempel dari Excel">
                <ExcelIcon className="h-4 w-4 shrink-0" />
              </span>
              <select
                value={notesQuickPasteStartCol}
                onChange={(e) => setNotesQuickPasteStartCol(Number(e.target.value))}
                aria-label="Kolom awal tempel data"
                className="rounded-lg border border-[#d9ceb4] bg-[#fdfaf3] px-2 py-1 text-xs font-semibold text-slate-800"
              >
                <option value={0}>Tempel mulai: Sakit (Absensi + Syakhsiyah)</option>
                <option value={3}>Tempel mulai: Suluk (Syakhsiyah)</option>
                <option value={6}>Tempel mulai: Catatan Wali Kelas</option>
              </select>
              <input
                type="text"
                value=""
                readOnly
                disabled={isArchiveYear}
                onPaste={handleNotesQuickPaste}
                placeholder={isArchiveYear ? 'Mode Arsip' : 'Tempel (Ctrl+V)...'}
                className="w-36 cursor-text rounded-lg border border-dashed border-[#064e3b]/60 bg-emerald-50/40 px-2.5 py-1 text-xs font-medium text-slate-700 placeholder:text-slate-500 focus:border-[#064e3b] focus:bg-white focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
              />
            </div>

            {renderSaveControl()}
          </div>

          <div className="max-h-[70vh] overflow-auto rounded-xl border border-[#e6dcc6] bg-white">
            <table className="w-full text-left text-sm">
              <thead
                onCopy={handleTableHeaderCopy}
                className="sticky top-0 z-20 bg-[#064e3b] text-white select-text selection:bg-[#fde047] selection:text-[#064e3b]"
              >
                <tr className="border-b border-[#042f24] bg-[#064e3b] text-xs font-semibold text-white">
                  <SortableTh
                    label="Nama Siswa"
                    sortKey="name"
                    sort={notesSort}
                    onSort={(k, d) => setNotesSort((p) => toggleSort(p, k, d))}
                    className="px-2 py-2.5"
                  />
                  <SortableTh
                    label="Sakit"
                    sortKey="sick"
                    sort={notesSort}
                    onSort={(k, d) => setNotesSort((p) => toggleSort(p, k, d))}
                    defaultDir="desc"
                    align="center"
                    className="w-16 px-2 py-2.5 text-center"
                  />
                  <SortableTh
                    label="Izin"
                    sortKey="permission"
                    sort={notesSort}
                    onSort={(k, d) => setNotesSort((p) => toggleSort(p, k, d))}
                    defaultDir="desc"
                    align="center"
                    className="w-16 px-2 py-2.5 text-center"
                  />
                  <SortableTh
                    label="Alpha"
                    sortKey="absent"
                    sort={notesSort}
                    onSort={(k, d) => setNotesSort((p) => toggleSort(p, k, d))}
                    defaultDir="desc"
                    align="center"
                    className="w-16 px-2 py-2.5 text-center"
                  />
                  <SortableTh
                    label="السلوك (Suluk)"
                    sortKey="suluk"
                    sort={notesSort}
                    onSort={(k, d) => setNotesSort((p) => toggleSort(p, k, d))}
                    align="center"
                    className="w-32 px-2 py-2.5 text-center"
                  />
                  <SortableTh
                    label="النظافة (Nadhafah)"
                    sortKey="nadhafah"
                    sort={notesSort}
                    onSort={(k, d) => setNotesSort((p) => toggleSort(p, k, d))}
                    align="center"
                    className="w-32 px-2 py-2.5 text-center"
                  />
                  <SortableTh
                    label="المواظبة (Muwazhabah)"
                    sortKey="muwazhabah"
                    sort={notesSort}
                    onSort={(k, d) => setNotesSort((p) => toggleSort(p, k, d))}
                    align="center"
                    className="w-32 px-2 py-2.5 text-center"
                  />
                  <SortableTh
                    label="Catatan Wali Kelas"
                    sortKey="note"
                    sort={notesSort}
                    onSort={(k, d) => setNotesSort((p) => toggleSort(p, k, d))}
                    className="min-w-[220px] px-2 py-2.5"
                  />
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e6dcc6]/70">
                {sortedNotesStudents.map((stu, rowIdx) => {
                  const n = notesGrid[stu.STUDENT_ID] || {
                    sick: '0',
                    permission: '0',
                    absent: '0',
                    suluk: 'جيد جداً',
                    nadhafah: 'جيد جداً',
                    muwazhabah: 'جيد جداً',
                    note: '',
                  };
                  return (
                    <tr key={stu.STUDENT_ID} className="hover:bg-[#f6f2e8]/60">
                      <td className="px-2 py-2 font-semibold text-slate-900">{stu.NAME}</td>
                      {(['sick', 'permission', 'absent'] as const).map((field, absIdx) => (
                        <td key={field} className="px-2 py-2">
                          <input
                            type="number"
                            min={0}
                            disabled={isArchiveYear}
                            value={n[field]}
                            onPaste={(e) => handleNotesInputPaste(e, rowIdx, absIdx)}
                            onChange={(e) =>
                              setNotesGrid((prev) => ({
                                ...prev,
                                [stu.STUDENT_ID]: { ...n, [field]: e.target.value },
                              }))
                            }
                            className="w-full rounded-lg border border-[#d9ceb4] bg-white px-2 py-1.5 text-center font-mono text-sm text-slate-900 focus:border-[#064e3b] focus:outline-none disabled:bg-slate-100 disabled:text-slate-600"
                          />
                        </td>
                      ))}
                      {(['suluk', 'nadhafah', 'muwazhabah'] as const).map((field, syIdx) => {
                        const currentVal = n[field];
                        const validSyOptions = db.SETTINGS.SYAKHSIYAH_CATEGORIES.filter(
                          (opt, i, arr) =>
                            opt.labelArab.trim() !== '' &&
                            arr.findIndex((x) => x.labelArab === opt.labelArab) === i
                        );
                        const hasInOptions = validSyOptions.some(
                          (opt) => opt.labelArab === currentVal
                        );
                        return (
                          <td key={field} className="px-2 py-2">
                            <select
                              dir="rtl"
                              disabled={isArchiveYear}
                              value={currentVal}
                              onPaste={(e) => handleNotesSelectPaste(e, rowIdx, 3 + syIdx)}
                              onChange={(e) =>
                                setNotesGrid((prev) => ({
                                  ...prev,
                                  [stu.STUDENT_ID]: { ...n, [field]: e.target.value },
                                }))
                              }
                              className="font-arabic w-full rounded-lg border border-[#d9ceb4] bg-white px-2 py-1.5 text-base text-slate-900 focus:border-[#064e3b] focus:outline-none disabled:bg-slate-100 disabled:text-slate-600"
                            >
                              {validSyOptions.map((opt, optIdx) => (
                                <option
                                  key={`${optIdx}-${opt.labelArab}`}
                                  value={opt.labelArab}
                                >
                                  {opt.labelArab}
                                </option>
                              ))}
                              {currentVal && !hasInOptions && (
                                <option key={`custom-${currentVal}`} value={currentVal}>
                                  {currentVal}
                                </option>
                              )}
                            </select>
                          </td>
                        );
                      })}
                      <td className="px-2 py-2">
                        <input
                          dir="auto"
                          disabled={isArchiveYear}
                          value={n.note}
                          onPaste={(e) => handleNotesInputPaste(e, rowIdx, 6)}
                          onChange={(e) =>
                            setNotesGrid((prev) => ({
                              ...prev,
                              [stu.STUDENT_ID]: { ...n, note: e.target.value },
                            }))
                          }
                          placeholder="Catatan pembinaan siswa..."
                          className="w-full rounded-lg border border-[#d9ceb4] bg-white px-2.5 py-1.5 text-sm text-slate-900 focus:border-[#064e3b] focus:outline-none disabled:bg-slate-100 disabled:text-slate-600"
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
      </TabContentReveal>
    </div>
  );
};
