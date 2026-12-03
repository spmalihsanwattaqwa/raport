import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckSquare,
  Eye,
  FileCheck2,
  Printer,
  RotateCcw,
  Square,
  X,
} from 'lucide-react';
import { ArabicReportSheet } from '../components/ArabicReportSheet';
import { ConfirmModal } from '../components/ConfirmModal';
import { DateInputDDMMYYYY } from '../components/DateInputDDMMYYYY';
import { IndonesianReportSheet } from '../components/IndonesianReportSheet';
import { SortableTh } from '../components/SortableTh';
import type { ERaporDatabase, PublicUser, ReportThirdSignatureMode, Student } from '../types';
import { apiFetch } from '../utils/api';
import { formatDateTimeDDMMYYYY } from '../utils/date';
import { formatScoreNumber } from '../utils/score';
import { SortState, sortClasses, sortRows, toggleSort } from '../utils/sort';
import { resolveStudentsForYear } from '../utils/students';

type ReportSortKey = 'nis' | 'name' | 'avg' | 'rank' | 'ready' | 'generatedAt';

interface ReportCardPageProps {
  db: Omit<ERaporDatabase, 'initialized'>;
  user: PublicUser;
  workingYear: string;
  semester: 1 | 2;
  onRefresh: () => Promise<void>;
  onToast: (type: 'success' | 'error' | 'info', msg: string) => void;
}

export const ReportCardPage: React.FC<ReportCardPageProps> = ({
  db,
  user,
  workingYear,
  semester,
  onRefresh,
  onToast,
}) => {
  const isArchiveYear = workingYear !== db.SETTINGS.ACTIVE_YEAR;
  const canEditReportDate = user.ROLE === 'ADMIN' || user.ROLE === 'WALI_KELAS';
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
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [previewStudent, setPreviewStudent] = useState<Student | null>(null);
  const [printList, setPrintList] = useState<Student[]>([]);
  const [hideEmptySubjects, setHideEmptySubjects] = useState(false);
  const [reportDate, setReportDate] = useState(db.SETTINGS.REPORT_DATE || '');
  const [savingReportDate, setSavingReportDate] = useState(false);
  const [thirdSignatureMode, setThirdSignatureMode] = useState<ReportThirdSignatureMode>(
    db.SETTINGS.REPORT_SIGNATURE_OPTION || 'WALI_KELAS'
  );
  const [savingSignatureMode, setSavingSignatureMode] = useState(false);
  const [sort, setSort] = useState<SortState<ReportSortKey>>({
    key: 'name',
    direction: 'asc',
  });

  useEffect(() => {
    setReportDate(db.SETTINGS.REPORT_DATE || '');
  }, [db.SETTINGS.REPORT_DATE]);

  useEffect(() => {
    setThirdSignatureMode(db.SETTINGS.REPORT_SIGNATURE_OPTION || 'WALI_KELAS');
  }, [db.SETTINGS.REPORT_SIGNATURE_OPTION]);

  const effectiveDb = useMemo(
    () =>
      (reportDate && reportDate !== db.SETTINGS.REPORT_DATE) ||
      thirdSignatureMode !== (db.SETTINGS.REPORT_SIGNATURE_OPTION || 'WALI_KELAS')
        ? {
            ...db,
            SETTINGS: {
              ...db.SETTINGS,
              REPORT_DATE: reportDate || db.SETTINGS.REPORT_DATE,
              REPORT_SIGNATURE_OPTION: thirdSignatureMode,
            },
          }
        : db,
    [db, reportDate, thirdSignatureMode]
  );

  useEffect(() => {
    if (!previewStudent) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPreviewStudent(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [previewStudent]);

  const activeClass = useMemo(
    () => db.CLASSES.find((c) => c.CLASS_ID === classId) || null,
    [db.CLASSES, classId]
  );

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

  const reportMap = useMemo(() => {
    const m = new Map<string, { ready: boolean; generatedAt: string }>();
    db.REPORT_FILES.filter(
      (r) => r.ACADEMIC_YEAR === workingYear && r.SEMESTER === semester
    ).forEach((r) => m.set(r.STUDENT_ID, { ready: r.READY, generatedAt: r.GENERATED_AT }));
    return m;
  }, [db.REPORT_FILES, workingYear, semester]);

  const recapMap = useMemo(() => {
    const m = new Map<string, { avg: number; rank: number; predicate: string }>();
    db.RECAP.filter(
      (r) => r.ACADEMIC_YEAR === workingYear && r.SEMESTER === semester && r.CLASS_ID === classId
    ).forEach((r) => m.set(r.STUDENT_ID, { avg: r.AVERAGE_SCORE, rank: r.RANK, predicate: r.PREDICATE }));
    return m;
  }, [db.RECAP, workingYear, semester, classId]);

  const sortedClassStudents = useMemo(
    () =>
      sortRows(classStudents, sort, {
        nis: (stu) => stu.NIS || stu.NISN,
        name: (stu) => stu.NAME,
        avg: (stu) => recapMap.get(stu.STUDENT_ID)?.avg ?? null,
        rank: (stu) => {
          const r = recapMap.get(stu.STUDENT_ID)?.rank;
          return r && r > 0 ? r : null;
        },
        ready: (stu) => (reportMap.get(stu.STUDENT_ID)?.ready ? 1 : 0),
        generatedAt: (stu) => {
          const dt = reportMap.get(stu.STUDENT_ID)?.generatedAt;
          return dt ? new Date(dt).getTime() || dt : '';
        },
      }),
    [classStudents, sort, recapMap, reportMap]
  );

  const toggleAll = () => {
    if (selectedIds.size === sortedClassStudents.length && sortedClassStudents.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(sortedClassStudents.map((s) => s.STUDENT_ID)));
    }
  };

  const toggleOne = (id: string) => {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedIds(next);
  };

  const handleReportDateChange = async (nextIso: string) => {
    setReportDate(nextIso);
    if (!canEditReportDate) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(nextIso) || nextIso === db.SETTINGS.REPORT_DATE) {
      return;
    }
    setSavingReportDate(true);
    try {
      await apiFetch('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({ REPORT_DATE: nextIso }),
      });
      await onRefresh();
      onToast('success', 'Tanggal rapor berhasil disimpan.');
    } catch (err) {
      setReportDate(db.SETTINGS.REPORT_DATE || '');
      onToast('error', err instanceof Error ? err.message : 'Gagal menyimpan tanggal rapor');
    } finally {
      setSavingReportDate(false);
    }
  };

  const handleSignatureModeChange = async (nextMode: ReportThirdSignatureMode) => {
    const prevMode = thirdSignatureMode;
    setThirdSignatureMode(nextMode);
    if (!canEditReportDate) return;
    if (nextMode === (db.SETTINGS.REPORT_SIGNATURE_OPTION || 'WALI_KELAS')) return;
    setSavingSignatureMode(true);
    try {
      await apiFetch('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({ REPORT_SIGNATURE_OPTION: nextMode }),
      });
      await onRefresh();
      onToast('success', 'Pilihan tanda tangan rapor berhasil disimpan.');
    } catch (err) {
      setThirdSignatureMode(prevMode);
      onToast('error', err instanceof Error ? err.message : 'Gagal menyimpan pilihan tanda tangan');
    } finally {
      setSavingSignatureMode(false);
    }
  };

  const handleGenerate = async (ids: string[]) => {
    if (!classId || ids.length === 0) {
      onToast('info', 'Pilih minimal 1 siswa terlebih dahulu.');
      return;
    }
    setBusy(true);
    try {
      await apiFetch('/api/reports/generate', {
        method: 'POST',
        body: JSON.stringify({
          studentIds: ids,
          classId,
          semester,
          academicYear: workingYear,
        }),
      });
      await onRefresh();
      onToast(
        'success',
        `${ids.length} rapor Semester ${semester} (Arab & Indonesia Konversi) siap dicetak.`
      );
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal generate rapor');
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    setBusy(true);
    try {
      await apiFetch('/api/reports/reset', {
        method: 'POST',
        body: JSON.stringify({
          studentIds: ids,
          semester,
          academicYear: workingYear,
        }),
      });
      await onRefresh();
      setSelectedIds(new Set());
      onToast('success', `${ids.length} status rapor direset.`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal mereset rapor');
    } finally {
      setBusy(false);
      setConfirmReset(false);
    }
  };

  const triggerPrint = (studentsToPrint: Student[]) => {
    if (!activeClass || studentsToPrint.length === 0) return;
    setPrintList(studentsToPrint);
    const prevTitle = document.title;
    if (studentsToPrint.length === 1) {
      const s = studentsToPrint[0];
      document.title = `${s.NAME}-${s.NISN || s.NIS}-Semester ${semester}-${workingYear.replace('/', '-')}`;
    } else {
      document.title = `Rapor-${activeClass.CLASS_NAME}-Semester ${semester}-${workingYear.replace('/', '-')}`;
    }
    setTimeout(() => {
      window.print();
      setTimeout(() => {
        document.title = prevTitle;
        setPrintList([]);
      }, 400);
    }, 150);
  };

  return (
    <>
      {printList.length > 0 && (
        <style>{`@media print { @page { size: A4 portrait; margin: 7mm; } }`}</style>
      )}
      <div className="no-print space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#e6dcc6] bg-[#fdfaf3] p-4">
          <div className="flex flex-wrap items-center gap-3">
            <select
              value={classId}
              onChange={(e) => {
                setClassId(e.target.value);
                setSelectedIds(new Set());
              }}
              className="rounded-lg border border-[#d9ceb4] bg-white px-3 py-2 text-sm font-semibold text-slate-900"
            >
              <option value="">-- Pilih Kelas --</option>
              {classesInYear.map((c) => (
                <option key={c.CLASS_ID} value={c.CLASS_ID}>
                  {c.CLASS_NAME}
                </option>
              ))}
            </select>

            <span className="font-mono text-xs text-slate-600">
              Semester {semester} · {workingYear}
            </span>

            <button
              type="button"
              role="switch"
              aria-checked={hideEmptySubjects}
              onClick={() => setHideEmptySubjects((v) => !v)}
              className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
                hideEmptySubjects
                  ? 'border-[#064e3b] bg-emerald-50 text-[#064e3b]'
                  : 'border-[#d9ceb4] bg-white text-slate-700 hover:bg-[#f6f2e8]'
              }`}
            >
              <span
                className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors ${
                  hideEmptySubjects ? 'bg-[#064e3b]' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform ${
                    hideEmptySubjects ? 'translate-x-3.5' : 'translate-x-0.5'
                  }`}
                />
              </span>
              <span>Sembunyikan Mapel Tanpa Nilai</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-2 rounded-xl border border-[#d9ceb4] bg-white/80 px-2.5 py-1">
              <label
                htmlFor="report-signature-mode-select"
                className="whitespace-nowrap text-xs font-semibold text-slate-700"
              >
                Tanda Tangan
              </label>
              <select
                id="report-signature-mode-select"
                value={thirdSignatureMode}
                onChange={(e) => handleSignatureModeChange(e.target.value as ReportThirdSignatureMode)}
                disabled={!canEditReportDate || savingSignatureMode}
                aria-label="Pilihan Tanda Tangan"
                className="rounded-lg border border-[#d9ceb4] bg-white px-2 py-1 text-xs font-semibold text-slate-900 disabled:opacity-60"
              >
                <option value="WALI_KELAS">Wali Kelas</option>
                <option value="WALI_SISWA">Wali Siswa</option>
                <option value="KOSONG">Kosong</option>
              </select>
            </div>

            <div className="flex items-center gap-2 rounded-xl border border-[#d9ceb4] bg-white/80 px-2.5 py-1">
              <span className="whitespace-nowrap text-xs font-semibold text-slate-700">
                Tgl Rapor
              </span>
              <DateInputDDMMYYYY
                value={reportDate}
                onChange={handleReportDateChange}
                disabled={!canEditReportDate || savingReportDate}
                className="w-[138px]"
                inputClassName="py-1 text-xs"
              />
            </div>

            {!isArchiveYear && (
              <button
                type="button"
                disabled={busy || selectedIds.size === 0}
                onClick={() => handleGenerate(Array.from(selectedIds))}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white shadow-sm transition-colors hover:bg-blue-700 disabled:opacity-50"
              >
                <FileCheck2 className="h-4 w-4" />
                <span>Generate Rapor ({selectedIds.size})</span>
              </button>
            )}

            <button
              type="button"
              disabled={selectedIds.size === 0}
              onClick={() =>
                triggerPrint(sortedClassStudents.filter((s) => selectedIds.has(s.STUDENT_ID)))
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#064e3b] px-4 py-2 text-xs font-semibold text-white hover:bg-[#042f24] disabled:opacity-50"
            >
              <Printer className="h-4 w-4" />
              <span>Cetak PDF Terpilih ({selectedIds.size})</span>
            </button>

            {!isArchiveYear && (
              <button
                type="button"
                disabled={busy || selectedIds.size === 0}
                onClick={() => setConfirmReset(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-white px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
              >
                <RotateCcw className="h-4 w-4" />
                <span>Reset Terpilih</span>
              </button>
            )}
          </div>
        </div>

        <div className="overflow-hidden rounded-2xl border border-[#e6dcc6] bg-[#fdfaf3]">
          <div className="max-h-[70vh] overflow-auto">
            <table className="w-full text-left text-sm">
              <thead className="sticky top-0 z-20 bg-[#064e3b] text-white">
                <tr className="border-b border-[#042f24] bg-[#064e3b] text-xs font-semibold text-white">
                  <th className="w-10 px-4 py-3">
                    <button type="button" onClick={toggleAll} aria-label="Pilih semua siswa">
                      {selectedIds.size === sortedClassStudents.length && sortedClassStudents.length > 0 ? (
                        <CheckSquare className="h-4 w-4 text-[#fde047]" />
                      ) : (
                        <Square className="h-4 w-4 text-emerald-200/80" />
                      )}
                    </button>
                  </th>
                  <SortableTh
                    label="NIS / NISN"
                    sortKey="nis"
                    sort={sort}
                    onSort={(k, d) => setSort((p) => toggleSort(p, k, d))}
                    className="px-3 py-3"
                  />
                  <SortableTh
                    label="Nama Siswa"
                    sortKey="name"
                    sort={sort}
                    onSort={(k, d) => setSort((p) => toggleSort(p, k, d))}
                    className="px-3 py-3"
                  />
                  <SortableTh
                    label="Rata-rata"
                    sortKey="avg"
                    sort={sort}
                    onSort={(k, d) => setSort((p) => toggleSort(p, k, d))}
                    defaultDir="desc"
                    align="right"
                    className="px-3 py-3 text-right"
                  />
                  <SortableTh
                    label="Peringkat"
                    sortKey="rank"
                    sort={sort}
                    onSort={(k, d) => setSort((p) => toggleSort(p, k, d))}
                    align="center"
                    className="px-3 py-3 text-center"
                  />
                  <SortableTh
                    label="Status Rapor"
                    sortKey="ready"
                    sort={sort}
                    onSort={(k, d) => setSort((p) => toggleSort(p, k, d))}
                    defaultDir="desc"
                    className="px-3 py-3"
                  />
                  <SortableTh
                    label="Terakhir Digenerate"
                    sortKey="generatedAt"
                    sort={sort}
                    onSort={(k, d) => setSort((p) => toggleSort(p, k, d))}
                    defaultDir="desc"
                    className="px-3 py-3"
                  />
                  <th className="px-4 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e6dcc6]/70">
                {sortedClassStudents.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-sm text-slate-500">
                      Tidak ada siswa aktif di kelas ini.
                    </td>
                  </tr>
                ) : (
                  sortedClassStudents.map((stu) => {
                    const rpt = reportMap.get(stu.STUDENT_ID);
                    const rec = recapMap.get(stu.STUDENT_ID);
                    return (
                      <tr key={stu.STUDENT_ID} className="hover:bg-[#f6f2e8]/60">
                        <td className="px-4 py-2.5">
                          <button type="button" onClick={() => toggleOne(stu.STUDENT_ID)}>
                            {selectedIds.has(stu.STUDENT_ID) ? (
                              <CheckSquare className="h-4 w-4 text-[#064e3b]" />
                            ) : (
                              <Square className="h-4 w-4 text-slate-400" />
                            )}
                          </button>
                        </td>
                        <td className="px-3 py-2.5 font-mono text-xs text-slate-700">
                          {stu.NIS} / {stu.NISN}
                        </td>
                        <td className="px-3 py-2.5 font-semibold text-slate-900">{stu.NAME}</td>
                        <td className="px-3 py-2.5 text-right font-mono font-bold text-slate-900 tabular-nums">
                          {rec ? formatScoreNumber(rec.avg, db.SETTINGS.SCORE_ROUNDING, true) : '-'}
                        </td>
                        <td className="px-3 py-2.5 text-center font-mono text-sm font-bold text-[#064e3b]">
                          {rec && rec.rank > 0 ? `#${rec.rank}` : '-'}
                        </td>
                        <td className="px-3 py-2.5 text-xs font-bold">
                          <span className={rpt?.ready ? 'text-[#064e3b]' : 'text-amber-700'}>
                            {rpt?.ready ? 'READY' : 'BELUM'}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 font-mono text-xs text-slate-600 tabular-nums">
                          {rpt?.generatedAt ? formatDateTimeDDMMYYYY(rpt.generatedAt) : '-'}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setPreviewStudent(stu)}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#d9ceb4] bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              <span>Pratinjau</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => triggerPrint([stu])}
                              className="inline-flex items-center gap-1 rounded-lg bg-[#064e3b] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#042f24]"
                            >
                              <Printer className="h-3.5 w-3.5" />
                              <span>PDF</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Single Preview Modal */}
        {previewStudent &&
          activeClass &&
          createPortal(
            <div
              className="no-print fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
              onClick={() => setPreviewStudent(null)}
            >
              <div
                className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-3">
                  <span className="truncate text-sm font-bold text-slate-900">
                    Pratinjau Rapor A4 — {previewStudent.NAME} (Semester {semester} · Hal. 1 Arab &amp; Hal. 2 Indonesia Konversi)
                  </span>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={hideEmptySubjects}
                      onClick={() => setHideEmptySubjects((v) => !v)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                        hideEmptySubjects
                          ? 'border-[#064e3b] bg-emerald-50 text-[#064e3b]'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span
                        className={`relative inline-flex h-3.5 w-6 shrink-0 items-center rounded-full transition-colors ${
                          hideEmptySubjects ? 'bg-[#064e3b]' : 'bg-slate-300'
                        }`}
                      >
                        <span
                          className={`inline-block h-2.5 w-2.5 transform rounded-full bg-white transition-transform ${
                            hideEmptySubjects ? 'translate-x-3' : 'translate-x-0.5'
                          }`}
                        />
                      </span>
                      <span>Sembunyikan Mapel Kosong</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => triggerPrint([previewStudent])}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#064e3b] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#042f24]"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      <span>Cetak PDF A4</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewStudent(null)}
                      aria-label="Tutup pratinjau"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 hover:text-slate-900"
                    >
                      <X className="h-5 w-5" />
                    </button>
                  </div>
                </div>
                <div className="flex-1 overflow-y-auto bg-slate-200 p-4">
                  <div className="space-y-6">
                    <div>
                      <div className="mx-auto mb-1.5 flex max-w-[210mm] items-center justify-between text-xs font-semibold text-slate-600">
                        <span>Halaman 1 — Rapor Bahasa Arab (Nilai Asli)</span>
                      </div>
                      <ArabicReportSheet
                        db={effectiveDb}
                        student={previewStudent}
                        schoolClass={activeClass}
                        semester={semester}
                        academicYear={workingYear}
                        classSize={classStudents.length}
                        hideEmptySubjects={hideEmptySubjects}
                        thirdSignatureMode={thirdSignatureMode}
                      />
                    </div>
                    <div>
                      <div className="mx-auto mb-1.5 flex max-w-[210mm] items-center justify-between text-xs font-semibold text-slate-600">
                        <span>Halaman 2 — Rapor Bahasa Indonesia (Nilai Hasil Konversi)</span>
                      </div>
                      <IndonesianReportSheet
                        db={effectiveDb}
                        student={previewStudent}
                        schoolClass={activeClass}
                        semester={semester}
                        academicYear={workingYear}
                        classSize={classStudents.length}
                        hideEmptySubjects={hideEmptySubjects}
                        thirdSignatureMode={thirdSignatureMode}
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>,
            document.body
          )}

        <ConfirmModal
          open={confirmReset}
          danger
          title="Reset Status Rapor"
          message={`Reset status generate rapor untuk ${selectedIds.size} siswa terpilih di Semester ${semester}?`}
          confirmLabel="Ya, Reset"
          onConfirm={handleReset}
          onCancel={() => setConfirmReset(false)}
        />
      </div>

      {/* Print-Only Bulk Container: Page 1 Arabic + Page 2 Indonesian Converted per student */}
      {printList.length > 0 && activeClass && (
        <div className="print-only hidden">
          {printList.map((stu) => (
            <React.Fragment key={stu.STUDENT_ID}>
              <ArabicReportSheet
                db={effectiveDb}
                student={stu}
                schoolClass={activeClass}
                semester={semester}
                academicYear={workingYear}
                classSize={classStudents.length}
                hideEmptySubjects={hideEmptySubjects}
                thirdSignatureMode={thirdSignatureMode}
              />
              <IndonesianReportSheet
                db={effectiveDb}
                student={stu}
                schoolClass={activeClass}
                semester={semester}
                academicYear={workingYear}
                classSize={classStudents.length}
                hideEmptySubjects={hideEmptySubjects}
                thirdSignatureMode={thirdSignatureMode}
              />
            </React.Fragment>
          ))}
        </div>
      )}
    </>
  );
};
