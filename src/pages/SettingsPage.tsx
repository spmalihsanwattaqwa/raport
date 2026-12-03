import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CloudDownload,
  CloudUpload,
  Copy,
  Download,
  Lock,
  Plus,
  Save,
  ShieldAlert,
  Trash2,
  Unlink,
  X,
} from 'lucide-react';
import { ConfirmModal } from '../components/ConfirmModal';
import { DynamicTabs } from '../components/DynamicTabs';
import { ExcelIcon } from '../components/ExcelIcon';
import { SortableTh } from '../components/SortableTh';
import { TabContentReveal } from '../components/TabContentReveal';
import type {
  AssessmentCategory,
  ERaporDatabase,
  RankBasis,
  SchoolLevel,
  SchoolSettings,
  ScoreRoundingMode,
  ScoreScaleMode,
} from '../types';
import { apiFetch, clearSheetsSyncBackup } from '../utils/api';
import {
  CODE_GS_TEMPLATE,
  INDEX_HTML_TEMPLATE,
  SYNC_WEBHOOK_GS,
} from '../utils/appsScriptTemplates';
import { formatDateTimeDDMMYYYY } from '../utils/date';
import { exportFullDatabaseWorkbook, parseFullDatabaseWorkbook } from '../utils/excel';
import {
  convertGradeCategoriesForScale,
  convertScore,
  getScoreScaleConfig,
  makeAssessmentCategoryId,
  normalizeAssessmentCategories,
} from '../utils/score';
import { SortDirection, SortState, sortRows, toggleSort } from '../utils/sort';

type GradeCatSortKey = 'min' | 'max' | 'labelArab';

interface SettingsPageProps {
  db: Omit<ERaporDatabase, 'initialized'>;
  onRefresh: () => Promise<void>;
  onToast: (type: 'success' | 'error' | 'info', msg: string) => void;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Gagal membaca file'));
    reader.readAsDataURL(file);
  });
}

function downloadTextFile(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  db,
  onRefresh,
  onToast,
}) => {
  const [tab, setTab] = useState<'school' | 'grading' | 'sync' | 'cleanup'>('school');
  const [form, setForm] = useState<SchoolSettings>(() => ({
    ...db.SETTINGS,
    ASSESSMENT_CATEGORIES: normalizeAssessmentCategories(db.SETTINGS),
  }));
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [activeScriptView, setActiveScriptView] = useState<'SyncWebhook.gs' | 'Code.gs' | 'Index.html'>('SyncWebhook.gs');
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [sampleRawScore, setSampleRawScore] = useState<string>(() =>
    getScoreScaleConfig(db.SETTINGS.SCORE_SCALE).sampleScore
  );
  const [gradeCatSort, setGradeCatSort] = useState<SortState<GradeCatSortKey> | null>(null);
  const workbookInputRef = useRef<HTMLInputElement | null>(null);

  // Tab 4: Hapus Data per Tahun Ajaran
  const availableCleanupYears = useMemo(() => {
    const yearSet = new Set<string>();
    db.ACADEMIC_YEARS.forEach((y) => {
      if (y.YEAR_NAME) yearSet.add(y.YEAR_NAME);
    });
    db.CLASSES.forEach((c) => {
      if (c.ACADEMIC_YEAR) yearSet.add(c.ACADEMIC_YEAR);
    });
    db.ENROLLMENTS.forEach((e) => {
      if (e.ACADEMIC_YEAR) yearSet.add(e.ACADEMIC_YEAR);
    });
    db.SCORES.forEach((s) => {
      if (s.ACADEMIC_YEAR) yearSet.add(s.ACADEMIC_YEAR);
    });
    db.RECAP.forEach((r) => {
      if (r.ACADEMIC_YEAR) yearSet.add(r.ACADEMIC_YEAR);
    });
    db.TEACHER_NOTES.forEach((n) => {
      if (n.ACADEMIC_YEAR) yearSet.add(n.ACADEMIC_YEAR);
    });
    db.EXTRACURRICULAR.forEach((ex) => {
      if (ex.ACADEMIC_YEAR) yearSet.add(ex.ACADEMIC_YEAR);
    });
    db.REPORT_FILES.forEach((rf) => {
      if (rf.ACADEMIC_YEAR) yearSet.add(rf.ACADEMIC_YEAR);
    });
    return Array.from(yearSet).sort();
  }, [
    db.ACADEMIC_YEARS,
    db.CLASSES,
    db.ENROLLMENTS,
    db.SCORES,
    db.RECAP,
    db.TEACHER_NOTES,
    db.EXTRACURRICULAR,
    db.REPORT_FILES,
  ]);
  const [deleteTargetYear, setDeleteTargetYear] = useState<string>(
    () => db.SETTINGS.ACTIVE_YEAR || db.ACADEMIC_YEARS[0]?.YEAR_NAME || ''
  );
  const [deleteYearRecordToo, setDeleteYearRecordToo] = useState(false);
  const [confirmDeleteYearOpen, setConfirmDeleteYearOpen] = useState(false);
  const [confirmDeletePhrase, setConfirmDeletePhrase] = useState('');
  const [deletingYearData, setDeletingYearData] = useState(false);

  useEffect(() => {
    if (availableCleanupYears.length > 0 && !availableCleanupYears.includes(deleteTargetYear)) {
      setDeleteTargetYear(
        availableCleanupYears.includes(db.SETTINGS.ACTIVE_YEAR)
          ? db.SETTINGS.ACTIVE_YEAR
          : availableCleanupYears[0]
      );
    }
  }, [availableCleanupYears, deleteTargetYear, db.SETTINGS.ACTIVE_YEAR]);

  useEffect(() => {
    if (deleteTargetYear === db.SETTINGS.ACTIVE_YEAR) {
      setDeleteYearRecordToo(false);
    }
  }, [deleteTargetYear, db.SETTINGS.ACTIVE_YEAR]);

  const cleanupSummary = useMemo(() => {
    const targetYear = deleteTargetYear;
    if (!targetYear) {
      return {
        classes: 0,
        enrollments: 0,
        exclusiveStudents: 0,
        multiYearStudents: 0,
        scores: 0,
        recaps: 0,
        notes: 0,
        extracurriculars: 0,
        reports: 0,
        hasYearRecord: false,
        totalRecords: 0,
      };
    }

    const classes = db.CLASSES.filter((c) => c.ACADEMIC_YEAR === targetYear);
    const deletedClassIds = new Set(classes.map((c) => c.CLASS_ID));
    const enrollments = db.ENROLLMENTS.filter((e) => e.ACADEMIC_YEAR === targetYear);
    const scores = db.SCORES.filter((s) => s.ACADEMIC_YEAR === targetYear);
    const recaps = db.RECAP.filter((r) => r.ACADEMIC_YEAR === targetYear);
    const notes = db.TEACHER_NOTES.filter((n) => n.ACADEMIC_YEAR === targetYear);
    const extracurriculars = db.EXTRACURRICULAR.filter((e) => e.ACADEMIC_YEAR === targetYear);
    const reports = db.REPORT_FILES.filter((r) => r.ACADEMIC_YEAR === targetYear);

    const anyEnrollmentStudentIds = new Set(db.ENROLLMENTS.map((e) => e.STUDENT_ID));
    const otherYearStudentIds = new Set<string>();
    db.ENROLLMENTS.forEach((e) => {
      if (e.ACADEMIC_YEAR !== targetYear) otherYearStudentIds.add(e.STUDENT_ID);
    });
    db.SCORES.forEach((s) => {
      if (s.ACADEMIC_YEAR !== targetYear) otherYearStudentIds.add(s.STUDENT_ID);
    });
    db.RECAP.forEach((r) => {
      if (r.ACADEMIC_YEAR !== targetYear) otherYearStudentIds.add(r.STUDENT_ID);
    });
    db.TEACHER_NOTES.forEach((n) => {
      if (n.ACADEMIC_YEAR !== targetYear) otherYearStudentIds.add(n.STUDENT_ID);
    });
    db.EXTRACURRICULAR.forEach((ex) => {
      if (ex.ACADEMIC_YEAR !== targetYear) otherYearStudentIds.add(ex.STUDENT_ID);
    });
    db.REPORT_FILES.forEach((rf) => {
      if (rf.ACADEMIC_YEAR !== targetYear) otherYearStudentIds.add(rf.STUDENT_ID);
    });

    const targetYearStudentIds = new Set<string>();
    enrollments.forEach((e) => targetYearStudentIds.add(e.STUDENT_ID));
    scores.forEach((s) => targetYearStudentIds.add(s.STUDENT_ID));
    recaps.forEach((r) => targetYearStudentIds.add(r.STUDENT_ID));
    notes.forEach((n) => targetYearStudentIds.add(n.STUDENT_ID));
    extracurriculars.forEach((ex) => targetYearStudentIds.add(ex.STUDENT_ID));
    reports.forEach((rf) => targetYearStudentIds.add(rf.STUDENT_ID));
    db.STUDENTS.forEach((s) => {
      if (
        deletedClassIds.has(s.CLASS_ID) ||
        s.ENTRY_YEAR === targetYear ||
        (targetYear === db.SETTINGS.ACTIVE_YEAR && !s.ENTRY_YEAR && !anyEnrollmentStudentIds.has(s.STUDENT_ID))
      ) {
        targetYearStudentIds.add(s.STUDENT_ID);
      }
    });

    let exclusiveStudents = 0;
    let multiYearStudents = 0;
    targetYearStudentIds.forEach((sid) => {
      if (otherYearStudentIds.has(sid)) multiYearStudents++;
      else exclusiveStudents++;
    });

    const hasYearRecord = db.ACADEMIC_YEARS.some((y) => y.YEAR_NAME === targetYear);
    const totalRecords =
      classes.length +
      enrollments.length +
      exclusiveStudents +
      scores.length +
      recaps.length +
      notes.length +
      extracurriculars.length +
      reports.length;

    return {
      classes: classes.length,
      enrollments: enrollments.length,
      exclusiveStudents,
      multiYearStudents,
      scores: scores.length,
      recaps: recaps.length,
      notes: notes.length,
      extracurriculars: extracurriculars.length,
      reports: reports.length,
      hasYearRecord,
      totalRecords,
    };
  }, [
    deleteTargetYear,
    db.CLASSES,
    db.ENROLLMENTS,
    db.SCORES,
    db.RECAP,
    db.TEACHER_NOTES,
    db.EXTRACURRICULAR,
    db.REPORT_FILES,
    db.STUDENTS,
    db.ACADEMIC_YEARS,
    db.SETTINGS.ACTIVE_YEAR,
  ]);

  useEffect(() => {
    setForm({
      ...db.SETTINGS,
      SCORE_SCALE: db.SETTINGS.SCORE_SCALE || 'PULUHAN',
      ASSESSMENT_CATEGORIES: normalizeAssessmentCategories(db.SETTINGS),
    });
    setSampleRawScore(getScoreScaleConfig(db.SETTINGS.SCORE_SCALE).sampleScore);
  }, [db.SETTINGS]);

  const handleSortGradeCategories = (key: GradeCatSortKey, defaultDir: SortDirection = 'asc') => {
    const nextSort = toggleSort(gradeCatSort, key, defaultDir);
    setGradeCatSort(nextSort);
    setForm((prev) => ({
      ...prev,
      GRADE_CATEGORIES: sortRows(prev.GRADE_CATEGORIES, nextSort, {
        min: (c) => c.min,
        max: (c) => c.max,
        labelArab: (c) => c.labelArab,
      }),
    }));
  };

  const assessmentCategories: AssessmentCategory[] =
    form.ASSESSMENT_CATEGORIES && form.ASSESSMENT_CATEGORIES.length > 0
      ? form.ASSESSMENT_CATEGORIES
      : normalizeAssessmentCategories(form);

  const totalAssessmentWeight = assessmentCategories.reduce(
    (sum, cat) => sum + (Number.isFinite(Number(cat.weight)) ? Number(cat.weight) : 0),
    0
  );

  const handleAddAssessmentCategory = (presetName?: string) => {
    const existingIds = new Set(assessmentCategories.map((c) => c.id));
    const existingNames = new Set(assessmentCategories.map((c) => c.name.trim().toLowerCase()));
    let nextName = presetName?.trim() || '';
    if (!nextName) {
      let idx = 1;
      while (existingNames.has(`kategori ${idx}`)) idx++;
      nextName = `Kategori ${idx}`;
    } else if (existingNames.has(nextName.toLowerCase())) {
      onToast('info', `Kategori "${nextName}" sudah ada di daftar.`);
      return;
    }

    const newCat: AssessmentCategory = {
      id: makeAssessmentCategoryId(nextName, existingIds),
      name: nextName,
      weight: 0,
      locked: false,
    };

    const pasIdx = assessmentCategories.findIndex((c) => c.id === 'PAS');
    const nextList = [...assessmentCategories];
    if (pasIdx >= 0) {
      nextList.splice(pasIdx, 0, newCat);
    } else {
      nextList.push(newCat);
    }
    setForm((prev) => ({
      ...prev,
      ASSESSMENT_CATEGORIES: nextList,
    }));
  };

  const handleUpdateAssessmentCategory = (
    idx: number,
    patch: Partial<Pick<AssessmentCategory, 'name' | 'weight'>>
  ) => {
    const nextList = assessmentCategories.map((cat, i) => {
      if (i !== idx) return cat;
      const isPas = cat.id === 'PAS' || cat.locked;
      return {
        ...cat,
        name: isPas ? 'PAS' : patch.name !== undefined ? patch.name : cat.name,
        weight: patch.weight !== undefined ? patch.weight : cat.weight,
        locked: isPas,
      };
    });
    const ptsWeight = nextList.find((c) => c.id === 'PTS')?.weight ?? 0;
    const pasWeight = nextList.find((c) => c.id === 'PAS')?.weight ?? form.PAS_WEIGHT;
    setForm((prev) => ({
      ...prev,
      ASSESSMENT_CATEGORIES: nextList,
      PTS_WEIGHT: ptsWeight,
      PAS_WEIGHT: pasWeight,
    }));
  };

  const handleDeleteAssessmentCategory = (idx: number) => {
    const target = assessmentCategories[idx];
    if (!target || target.id === 'PAS' || target.locked) {
      onToast('error', 'Kategori PAS bersifat wajib dan tidak dapat dihapus.');
      return;
    }
    const nextList = assessmentCategories.filter((_, i) => i !== idx);
    const ptsWeight = nextList.find((c) => c.id === 'PTS')?.weight ?? 0;
    const pasWeight = nextList.find((c) => c.id === 'PAS')?.weight ?? form.PAS_WEIGHT;
    setForm((prev) => ({
      ...prev,
      ASSESSMENT_CATEGORIES: nextList,
      PTS_WEIGHT: ptsWeight,
      PAS_WEIGHT: pasWeight,
    }));
  };

  const handleSaveSettings = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const seenNames = new Set<string>();
    for (const cat of assessmentCategories) {
      const trimmed = String(cat.name || '').trim();
      if (!trimmed) {
        onToast('error', 'Nama kategori penilaian tidak boleh kosong.');
        return;
      }
      const lower = trimmed.toLowerCase();
      if (seenNames.has(lower)) {
        onToast('error', `Nama kategori "${trimmed}" duplikat. Gunakan nama yang berbeda.`);
        return;
      }
      seenNames.add(lower);
      const w = Number(cat.weight);
      if (!Number.isFinite(w) || w < 0 || w > 100) {
        onToast('error', `Bobot kategori "${trimmed}" harus antara 0% sampai 100%.`);
        return;
      }
    }
    if (!assessmentCategories.some((c) => c.id === 'PAS')) {
      onToast('error', 'Kategori PAS wajib ada dan tidak dapat dihapus.');
      return;
    }
    if (Math.abs(totalAssessmentWeight - 100) > 0.01) {
      onToast(
        'error',
        `Total bobot seluruh kategori penilaian harus tepat 100% (saat ini ${Math.round(totalAssessmentWeight * 100) / 100}%).`
      );
      return;
    }
    if (Number(form.CONVERSION_ORIG_MAX) <= Number(form.CONVERSION_ORIG_MIN)) {
      onToast('error', 'Nilai Asli Max harus lebih besar dari Nilai Asli Min.');
      return;
    }
    setSaving(true);
    try {
      const cleanPredicates = (list: typeof form.SYAKHSIYAH_CATEGORIES) => {
        const seen = new Set<string>();
        return list
          .map((item) => ({ ...item, labelArab: item.labelArab.trim() }))
          .filter((item) => {
            if (!item.labelArab || seen.has(item.labelArab)) return false;
            seen.add(item.labelArab);
            return true;
          });
      };

      const payloadToSave: SchoolSettings = {
        ...form,
        REPORT_DATE: db.SETTINGS.REPORT_DATE || form.REPORT_DATE,
        REPORT_SIGNATURE_OPTION:
          db.SETTINGS.REPORT_SIGNATURE_OPTION || form.REPORT_SIGNATURE_OPTION || 'WALI_KELAS',
        SYAKHSIYAH_CATEGORIES: cleanPredicates(form.SYAKHSIYAH_CATEGORIES),
        EXTRA_CATEGORIES: cleanPredicates(form.EXTRA_CATEGORIES),
        ASSESSMENT_CATEGORIES: assessmentCategories.map((c) => ({
          ...c,
          name: c.id === 'PAS' ? 'PAS' : c.name.trim(),
          weight: Number(c.weight) || 0,
          locked: c.id === 'PAS',
        })),
        PTS_WEIGHT: assessmentCategories.find((c) => c.id === 'PTS')?.weight ?? 0,
        PAS_WEIGHT: assessmentCategories.find((c) => c.id === 'PAS')?.weight ?? 100,
      };
      await apiFetch('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(payloadToSave),
      });
      await onRefresh();
      onToast('success', 'Pengaturan berhasil disimpan.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal menyimpan pengaturan');
    } finally {
      setSaving(false);
    }
  };

  const handlePush = async () => {
    setSyncing(true);
    try {
      await apiFetch('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(form),
      });
      const res = await apiFetch<{ sheetName?: string }>('/api/sync/push', { method: 'POST' });
      await onRefresh();
      onToast('success', `Berhasil Push ke Google Sheets (${res.sheetName || 'Spreadsheet'}).`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal Push ke Sheets');
    } finally {
      setSyncing(false);
    }
  };

  const handlePull = async () => {
    setSyncing(true);
    try {
      await apiFetch('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(form),
      });
      await apiFetch('/api/sync/pull', { method: 'POST' });
      await onRefresh();
      onToast('success', 'Data berhasil ditarik dari Google Sheets.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal Pull dari Sheets');
    } finally {
      setSyncing(false);
    }
  };

  const handleDisconnect = async () => {
    try {
      await apiFetch('/api/sync/disconnect', { method: 'POST' });
      clearSheetsSyncBackup();
      await onRefresh();
      onToast('info', 'Tautan Google Sheets diputuskan.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal memutus tautan');
    } finally {
      setConfirmDisconnect(false);
    }
  };

  const handleImportWorkbook = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const tables = await parseFullDatabaseWorkbook(file);
      await apiFetch('/api/workbook/import', {
        method: 'POST',
        body: JSON.stringify({ tables }),
      });
      await onRefresh();
      onToast('success', 'Workbook Database 13-Sheet berhasil diimpor.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal mengimpor Workbook');
    }
  };

  const handleDeleteYearData = async () => {
    if (!deleteTargetYear) return;
    setDeletingYearData(true);
    try {
      const res = await apiFetch<{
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
      }>('/api/academic-years/delete-data', {
        method: 'POST',
        body: JSON.stringify({
          academicYear: deleteTargetYear,
          deleteYearRecord: deleteYearRecordToo,
        }),
      });
      setConfirmDeleteYearOpen(false);
      setConfirmDeletePhrase('');
      setDeleteYearRecordToo(false);
      await onRefresh();
      const c = res.deletedCounts;
      onToast(
        'success',
        `Seluruh data tahun ajaran ${res.academicYear} berhasil dihapus (${c.classes} kelas, ${c.enrollments} penempatan siswa, ${c.students} siswa eksklusif, ${c.scores} nilai, ${c.recaps} rekap, ${c.notes} catatan, ${c.extracurriculars} ekstra, ${c.reports} rapor).`
      );
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal menghapus data tahun ajaran');
    } finally {
      setDeletingYearData(false);
    }
  };

  const scriptContent =
    activeScriptView === 'SyncWebhook.gs'
      ? SYNC_WEBHOOK_GS
      : activeScriptView === 'Code.gs'
      ? CODE_GS_TEMPLATE
      : INDEX_HTML_TEMPLATE;

  const requiredDeletePhrase = `HAPUS ${deleteTargetYear}`.toUpperCase();
  const isDeletePhraseValid =
    confirmDeletePhrase.trim().toUpperCase() === requiredDeletePhrase;
  const canDeleteMasterYear =
    cleanupSummary.hasYearRecord &&
    deleteTargetYear !== db.SETTINGS.ACTIVE_YEAR &&
    db.ACADEMIC_YEARS.length > 1;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <DynamicTabs
          layoutId="settings-main-tabs"
          value={tab}
          onChange={setTab}
          tabs={[
            { id: 'school', label: '1. Pengaturan Sekolah' },
            { id: 'grading', label: '2. Pengaturan Nilai' },
            { id: 'sync', label: '3. Google Drive & Script' },
            { id: 'cleanup', label: '4. Hapus Data per Tahun Ajaran', danger: true },
          ]}
        />

        {tab !== 'cleanup' && (
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSaveSettings()}
            className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-xs font-semibold text-white transition-all duration-200 hover:-translate-y-0.5 hover:bg-blue-700 disabled:opacity-60"
          >
            <Save className="h-4 w-4" />
            <span>{saving ? 'Menyimpan...' : 'Simpan Pengaturan'}</span>
          </button>
        )}
      </div>

      {/* TAB 1: Pengaturan Sekolah */}
      <TabContentReveal activeKey={tab}>
      {tab === 'school' && (
        <form
          onSubmit={handleSaveSettings}
          className="grid grid-cols-1 gap-5 rounded-2xl border border-[#e6dcc6] bg-[#fdfaf3] p-6 md:grid-cols-2"
        >
          <div className="md:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Nama Sekolah / Pesantren (Bahasa Arab)
            </label>
            <input
              dir="rtl"
              value={form.SCHOOL_NAME}
              onChange={(e) => setForm({ ...form, SCHOOL_NAME: e.target.value })}
              className="font-arabic w-full rounded-lg border border-[#d9ceb4] bg-white px-3.5 py-2 text-xl text-slate-900"
            />
          </div>

          <div className="md:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-slate-700">Jenjang Utama</label>
            <select
              value={form.SCHOOL_LEVEL}
              onChange={(e) => setForm({ ...form, SCHOOL_LEVEL: e.target.value as SchoolLevel })}
              className="w-full rounded-lg border border-[#d9ceb4] bg-white px-3 py-2 text-sm text-slate-900"
            >
              <option value="WUSTHA">WUSTHA</option>
              <option value="ULYA">ULYA</option>
              <option value="'ALY">&apos;ALY</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              No. Statistik (SPM / NSPP / NSM)
            </label>
            <input
              value={form.STATISTIC_NUMBER || ''}
              onChange={(e) => setForm({ ...form, STATISTIC_NUMBER: e.target.value })}
              placeholder="Contoh: 232333050016"
              className="w-full rounded-lg border border-[#d9ceb4] bg-white px-3 py-2 font-mono text-sm text-slate-900"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">NPSN</label>
            <input
              value={form.NPSN}
              onChange={(e) => setForm({ ...form, NPSN: e.target.value })}
              placeholder="Contoh: 69952855"
              className="w-full rounded-lg border border-[#d9ceb4] bg-white px-3 py-2 font-mono text-sm text-slate-900"
            />
          </div>

          <div className="md:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-slate-700">Alamat Sekolah</label>
            <input
              value={form.SCHOOL_ADDRESS}
              onChange={(e) => setForm({ ...form, SCHOOL_ADDRESS: e.target.value })}
              className="w-full rounded-lg border border-[#d9ceb4] bg-white px-3 py-2 text-sm text-slate-900"
            />
          </div>

          <div className="md:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-slate-700">Kota (Untuk Rapor)</label>
            <input
              value={form.CITY}
              onChange={(e) => setForm({ ...form, CITY: e.target.value })}
              className="w-full rounded-lg border border-[#d9ceb4] bg-white px-3 py-2 text-sm text-slate-900"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Nama Pengasuh Pondok (شيخ المعهد)
            </label>
            <input
              value={form.SHEIKH_NAME}
              onChange={(e) => setForm({ ...form, SHEIKH_NAME: e.target.value })}
              className="w-full rounded-lg border border-[#d9ceb4] bg-white px-3 py-2 text-sm text-slate-900"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Upload Tanda Tangan Pengasuh Pondok (PNG/JPG)
            </label>
            <div className="flex items-center gap-3">
              {form.SHEIKH_SIGNATURE && (
                <div className="flex items-center gap-2 rounded-lg border border-[#d9ceb4] bg-white p-1.5">
                  <img
                    src={form.SHEIKH_SIGNATURE}
                    alt="TTD Pengasuh"
                    className="h-10 max-w-[100px] object-contain"
                  />
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, SHEIKH_SIGNATURE: '' })}
                    className="text-red-600 hover:text-red-800"
                    title="Hapus TTD"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              )}
              <input
                type="file"
                accept="image/png,image/jpeg"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  const b64 = await fileToBase64(f);
                  setForm((p) => ({ ...p, SHEIKH_SIGNATURE: b64 }));
                }}
                className="text-xs text-slate-600 file:mr-2 file:rounded-lg file:border-0 file:bg-[#064e3b] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Nama Kepala Sekolah (مدير المعادلة)
            </label>
            <input
              value={form.PRINCIPAL_NAME}
              onChange={(e) => setForm({ ...form, PRINCIPAL_NAME: e.target.value })}
              className="w-full rounded-lg border border-[#d9ceb4] bg-white px-3 py-2 text-sm text-slate-900"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              NIP Kepala Sekolah
            </label>
            <input
              value={form.PRINCIPAL_NIP}
              onChange={(e) => setForm({ ...form, PRINCIPAL_NIP: e.target.value })}
              className="w-full rounded-lg border border-[#d9ceb4] bg-white px-3 py-2 font-mono text-sm text-slate-900"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Logo Sekolah (Opsional)
            </label>
            <div className="flex items-center gap-3">
              {form.LOGO_FILE_ID && (
                <img
                  src={form.LOGO_FILE_ID}
                  alt="Logo"
                  className="h-10 w-10 rounded border border-[#d9ceb4] object-contain"
                />
              )}
              <input
                type="file"
                accept="image/*"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  const b64 = await fileToBase64(f);
                  setForm((p) => ({ ...p, LOGO_FILE_ID: b64 }));
                }}
                className="text-xs text-slate-600 file:mr-2 file:rounded-lg file:border-0 file:bg-[#064e3b] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white"
              />
            </div>
          </div>
        </form>
      )}

      {/* TAB 2: Pengaturan Nilai */}
      {tab === 'grading' && (
        <div className="space-y-4 rounded-2xl border border-[#e6dcc6] bg-[#fdfaf3] p-4 sm:p-5">
          {/* Baris 1: Bobot Penilaian (Kiri) + Peringkat/Pembulatan & Konversi (Kanan) */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Pengaturan Nilai Mapel: Kategori Penilaian & Bobot */}
            <div className="flex flex-col justify-between rounded-xl border border-[#e6dcc6] bg-white p-4 lg:col-span-7">
              <div>
                <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      Kategori Penilaian &amp; Bobot Nilai Mapel
                    </h3>
                    <p className="mt-0.5 text-[11px] text-slate-600">
                      Tambah/hapus kategori (<strong>PTS</strong>, <strong>Sumatif</strong>,{' '}
                      <strong>Harian</strong>, dll). Kategori <strong>PAS</strong> terkunci wajib.
                    </p>
                  </div>
                  <span
                    className={`rounded-lg border px-2.5 py-1 font-mono text-xs font-bold tabular-nums ${
                      Math.abs(totalAssessmentWeight - 100) <= 0.01
                        ? 'border-emerald-300 bg-emerald-50 text-[#064e3b]'
                        : 'border-red-300 bg-red-50 text-red-700'
                    }`}
                  >
                    Total: {Math.round(totalAssessmentWeight * 100) / 100}%
                    {Math.abs(totalAssessmentWeight - 100) > 0.01 && ' (Harus 100%)'}
                  </span>
                </div>

                <div className="max-h-72 overflow-auto rounded-xl border border-[#e6dcc6]">
                  <table className="w-full text-left text-sm">
                    <thead className="sticky top-0 z-20 bg-[#064e3b] text-white">
                      <tr className="border-b border-[#042f24] bg-[#064e3b] text-xs font-semibold text-white">
                        <th className="w-10 px-2.5 py-1.5 text-center">No</th>
                        <th className="px-2.5 py-1.5">Nama Kategori</th>
                        <th className="w-32 px-2.5 py-1.5">Bobot (%)</th>
                        <th className="w-24 px-2.5 py-1.5 text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#e6dcc6]/70">
                      {assessmentCategories.map((cat, idx) => {
                        const isPas = cat.id === 'PAS' || cat.locked;
                        return (
                          <tr key={cat.id} className={isPas ? 'bg-[#fdfaf3]/70' : ''}>
                            <td className="px-2.5 py-1.5 text-center font-mono text-xs text-slate-600">
                              {idx + 1}
                            </td>
                            <td className="px-2.5 py-1.5">
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="text"
                                  value={cat.name}
                                  disabled={isPas}
                                  placeholder="PTS, Sumatif, Harian..."
                                  onChange={(e) =>
                                    handleUpdateAssessmentCategory(idx, { name: e.target.value })
                                  }
                                  className="w-full rounded-lg border border-[#d9ceb4] bg-white px-2.5 py-1 text-xs font-semibold text-slate-900 disabled:bg-slate-100 disabled:text-slate-700"
                                />
                                {isPas && (
                                  <span className="inline-flex shrink-0 items-center gap-1 rounded border border-[#d4af37]/60 bg-[#fdfaf3] px-1.5 py-0.5 text-[10px] font-semibold text-[#064e3b]">
                                    <Lock className="h-2.5 w-2.5" />
                                    Wajib
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="px-2.5 py-1.5">
                              <div className="flex items-center gap-1">
                                <input
                                  type="number"
                                  min={0}
                                  max={100}
                                  step="any"
                                  value={cat.weight}
                                  onChange={(e) =>
                                    handleUpdateAssessmentCategory(idx, {
                                      weight: Number(e.target.value),
                                    })
                                  }
                                  className="w-20 rounded-lg border border-[#d9ceb4] bg-white px-2 py-1 font-mono text-xs font-semibold text-slate-900"
                                />
                                <span className="font-mono text-xs font-semibold text-slate-500">
                                  %
                                </span>
                              </div>
                            </td>
                            <td className="px-2.5 py-1.5 text-right">
                              {isPas ? (
                                <span
                                  title="Kategori PAS tidak dapat dihapus"
                                  className="inline-flex cursor-not-allowed items-center gap-1 rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-400"
                                >
                                  <Lock className="h-3 w-3" />
                                  <span>Terkunci</span>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteAssessmentCategory(idx)}
                                  title={`Hapus kategori ${cat.name}`}
                                  className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-red-600 hover:bg-red-50 hover:text-red-800"
                                >
                                  <Trash2 className="h-3 w-3" />
                                  <span>Hapus</span>
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-[#e6dcc6]/70 pt-2.5">
                <button
                  type="button"
                  onClick={() => handleAddAssessmentCategory()}
                  className="inline-flex items-center gap-1 rounded-lg bg-purple-600 px-2.5 py-1 text-xs font-semibold text-white transition-colors hover:bg-purple-700"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Tambah Kategori</span>
                </button>
                {(['PTS', 'Sumatif', 'Harian'] as const).map((preset) => {
                  const alreadyExists = assessmentCategories.some(
                    (c) => c.name.trim().toLowerCase() === preset.toLowerCase()
                  );
                  if (alreadyExists) return null;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => handleAddAssessmentCategory(preset)}
                      className="inline-flex items-center gap-1 rounded-lg bg-purple-600 px-2 py-1 text-xs font-semibold text-white transition-colors hover:bg-purple-700"
                    >
                      <Plus className="h-3 w-3" />
                      <span>{preset}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Kolom Kanan: Peringkat/Pembulatan + Rumus Konversi */}
            <div className="flex flex-col gap-4 lg:col-span-5">
              {/* Peringkat, Jenis Angka & Pembulatan */}
              <div className="rounded-xl border border-[#e6dcc6] bg-white p-4">
                <h3 className="mb-2.5 text-sm font-bold text-slate-900">
                  Peringkat, Jenis Angka &amp; Pembulatan Nilai
                </h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                      Jenis Angka Nilai Mapel
                    </label>
                    <select
                      value={form.SCORE_SCALE || 'PULUHAN'}
                      onChange={(e) => {
                        const nextScale = e.target.value as ScoreScaleMode;
                        const cfg = getScoreScaleConfig(nextScale);
                        setForm((prev) => {
                          const nextOrigMax =
                            nextScale === 'SATUAN' && Number(prev.CONVERSION_ORIG_MAX) === 100
                              ? 10
                              : nextScale === 'PULUHAN' && Number(prev.CONVERSION_ORIG_MAX) === 10
                                ? 100
                                : prev.CONVERSION_ORIG_MAX;
                          return {
                            ...prev,
                            SCORE_SCALE: nextScale,
                            CONVERSION_ORIG_MAX: nextOrigMax,
                            GRADE_CATEGORIES: convertGradeCategoriesForScale(
                              prev.GRADE_CATEGORIES,
                              nextScale
                            ),
                          };
                        });
                        setSampleRawScore(cfg.sampleScore);
                        onToast(
                          'info',
                          `Jenis angka diubah ke ${cfg.label}. Rentang predikat & skala konversi ikut disesuaikan (klik Simpan Pengaturan untuk menyimpan).`
                        );
                      }}
                      className="w-full rounded-lg border border-[#d9ceb4] bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900"
                    >
                      <option value="PULUHAN">Puluhan (10–100)</option>
                      <option value="SATUAN">Satuan (1–10)</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                      Basis Peringkat Kelas
                    </label>
                    <select
                      value={form.RANK_BASIS}
                      onChange={(e) =>
                        setForm({ ...form, RANK_BASIS: e.target.value as RankBasis })
                      }
                      className="w-full rounded-lg border border-[#d9ceb4] bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900"
                    >
                      <option value="TOTAL">Total Nilai</option>
                      <option value="AVERAGE">Rata-rata Nilai</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                      Format Pembulatan
                    </label>
                    <select
                      value={form.SCORE_ROUNDING || 'DECIMAL'}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          SCORE_ROUNDING: e.target.value as ScoreRoundingMode,
                        })
                      }
                      className="w-full rounded-lg border border-[#d9ceb4] bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900"
                    >
                      <option value="DECIMAL">
                        Desimal / Koma ({(form.SCORE_SCALE || 'PULUHAN') === 'SATUAN' ? '8.5' : '85.5'})
                      </option>
                      <option value="ROUND">
                        Bilangan Bulat ({(form.SCORE_SCALE || 'PULUHAN') === 'SATUAN' ? '9' : '86'})
                      </option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Rumus Konversi Nilai */}
              <div className="flex-1 rounded-xl border border-[#e6dcc6] bg-white p-4">
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900">
                    Rumus Konversi (Transkrip)
                  </h3>
                  <span
                    title="Konversi = KonversiMin + ((Asli - AsliMin) / (AsliMax - AsliMin)) * (KonversiMax - KonversiMin)"
                    className="rounded border border-[#e6dcc6] bg-[#f6f2e8] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#064e3b]"
                  >
                    Linier Min–Max
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">
                      Asli Min
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={form.CONVERSION_ORIG_MIN ?? 0}
                      onChange={(e) =>
                        setForm({ ...form, CONVERSION_ORIG_MIN: Number(e.target.value) })
                      }
                      className="w-full rounded-lg border border-[#d9ceb4] bg-white px-2.5 py-1 font-mono text-xs font-semibold text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">
                      Asli Max
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={form.CONVERSION_ORIG_MAX ?? 100}
                      onChange={(e) =>
                        setForm({ ...form, CONVERSION_ORIG_MAX: Number(e.target.value) })
                      }
                      className="w-full rounded-lg border border-[#d9ceb4] bg-white px-2.5 py-1 font-mono text-xs font-semibold text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[#064e3b]">
                      Target Min
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={form.CONVERSION_TARGET_MIN ?? 75}
                      onChange={(e) =>
                        setForm({ ...form, CONVERSION_TARGET_MIN: Number(e.target.value) })
                      }
                      className="w-full rounded-lg border border-[#d9ceb4] bg-white px-2.5 py-1 font-mono text-xs font-semibold text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[#064e3b]">
                      Target Max
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={form.CONVERSION_TARGET_MAX ?? 95}
                      onChange={(e) =>
                        setForm({ ...form, CONVERSION_TARGET_MAX: Number(e.target.value) })
                      }
                      className="w-full rounded-lg border border-[#d9ceb4] bg-white px-2.5 py-1 font-mono text-xs font-semibold text-slate-900"
                    />
                  </div>
                </div>

                {/* Simulasi Uji Rumus */}
                <div className="mt-3 flex items-center gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50/50 px-3 py-2">
                  <span className="shrink-0 text-[11px] font-bold text-[#064e3b]">
                    Simulasi:
                  </span>
                  <input
                    type="number"
                    step="any"
                    value={sampleRawScore}
                    onChange={(e) => setSampleRawScore(e.target.value)}
                    aria-label="Coba Nilai Asli"
                    className="w-20 rounded border border-[#d9ceb4] bg-white px-2 py-1 font-mono text-xs font-semibold text-slate-900"
                  />
                  <span className="text-xs font-semibold text-slate-500">→</span>
                  <span className="rounded border border-emerald-300 bg-white px-2.5 py-1 font-mono text-xs font-bold text-[#064e3b] tabular-nums">
                    {sampleRawScore === '' || Number.isNaN(Number(sampleRawScore))
                      ? '-'
                      : convertScore(Number(sampleRawScore), {
                          SCORE_ROUNDING: form.SCORE_ROUNDING || 'DECIMAL',
                          CONVERSION_ORIG_MIN: form.CONVERSION_ORIG_MIN ?? 0,
                          CONVERSION_ORIG_MAX: form.CONVERSION_ORIG_MAX ?? 100,
                          CONVERSION_TARGET_MIN: form.CONVERSION_TARGET_MIN ?? 75,
                          CONVERSION_TARGET_MAX: form.CONVERSION_TARGET_MAX ?? 95,
                        })}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Baris 2: Rentang Nilai (Kiri) + Predikat Syakhsiyah (Tengah) + Predikat Ekstra (Kanan) */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Rentang Nilai & Predikat Arab (Tanpa Keterangan Indonesia) */}
            <div className="rounded-xl border border-[#e6dcc6] bg-white p-4 lg:col-span-6">
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900">
                  Kategori Rentang Nilai &amp; Predikat Arab
                </h3>
                <button
                  type="button"
                  onClick={() =>
                    setForm({
                      ...form,
                      GRADE_CATEGORIES: [
                        ...form.GRADE_CATEGORIES,
                        { min: 0, max: 0, labelArab: 'جديد', labelIndo: '' },
                      ],
                    })
                  }
                  className="inline-flex items-center gap-1 rounded-lg bg-purple-600 px-2.5 py-1 text-xs font-semibold text-white transition-colors hover:bg-purple-700"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Tambah</span>
                </button>
              </div>
              <div className="max-h-72 overflow-auto rounded-xl border border-[#e6dcc6]">
                <table className="w-full text-left text-sm">
                  <thead className="sticky top-0 z-20 bg-[#064e3b] text-white">
                    <tr className="border-b border-[#042f24] bg-[#064e3b] text-xs font-semibold text-white">
                      <SortableTh
                        label="Nilai Min"
                        sortKey="min"
                        sort={gradeCatSort}
                        onSort={handleSortGradeCategories}
                        defaultDir="desc"
                        className="w-24 px-2.5 py-1.5"
                      />
                      <SortableTh
                        label="Nilai Max"
                        sortKey="max"
                        sort={gradeCatSort}
                        onSort={handleSortGradeCategories}
                        defaultDir="desc"
                        className="w-24 px-2.5 py-1.5"
                      />
                      <SortableTh
                        label="Predikat Arab"
                        sortKey="labelArab"
                        sort={gradeCatSort}
                        onSort={handleSortGradeCategories}
                        className="px-2.5 py-1.5"
                      />
                      <th className="w-10 px-2 py-1.5"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e6dcc6]/70">
                    {form.GRADE_CATEGORIES.map((cat, idx) => (
                      <tr key={idx}>
                        <td className="px-2.5 py-1.5">
                          <input
                            type="number"
                            step="any"
                            value={cat.min}
                            onChange={(e) => {
                              const next = [...form.GRADE_CATEGORIES];
                              next[idx] = { ...cat, min: Number(e.target.value) };
                              setForm({ ...form, GRADE_CATEGORIES: next });
                            }}
                            className="w-20 rounded border border-[#d9ceb4] bg-white px-2 py-1 font-mono text-xs font-semibold"
                          />
                        </td>
                        <td className="px-2.5 py-1.5">
                          <input
                            type="number"
                            step="any"
                            value={cat.max}
                            onChange={(e) => {
                              const next = [...form.GRADE_CATEGORIES];
                              next[idx] = { ...cat, max: Number(e.target.value) };
                              setForm({ ...form, GRADE_CATEGORIES: next });
                            }}
                            className="w-20 rounded border border-[#d9ceb4] bg-white px-2 py-1 font-mono text-xs font-semibold"
                          />
                        </td>
                        <td className="px-2.5 py-1.5">
                          <input
                            dir="rtl"
                            value={cat.labelArab}
                            onChange={(e) => {
                              const next = [...form.GRADE_CATEGORIES];
                              next[idx] = { ...cat, labelArab: e.target.value };
                              setForm({ ...form, GRADE_CATEGORIES: next });
                            }}
                            className="font-arabic w-full rounded border border-[#d9ceb4] bg-white px-2.5 py-1 text-base"
                          />
                        </td>
                        <td className="px-2 py-1.5 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              setForm({
                                ...form,
                                GRADE_CATEGORIES: form.GRADE_CATEGORIES.filter((_, i) => i !== idx),
                              })
                            }
                            title="Hapus baris"
                            className="text-red-600 hover:text-red-800"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Pilihan Predikat Syakhsiyah (1 Kolom) */}
            <div className="rounded-xl border border-[#e6dcc6] bg-white p-4 lg:col-span-3">
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <h4 className="text-xs font-bold uppercase text-[#064e3b]">
                  Predikat Syakhsiyah
                </h4>
                <button
                  type="button"
                  onClick={() =>
                    setForm({
                      ...form,
                      SYAKHSIYAH_CATEGORIES: [
                        ...form.SYAKHSIYAH_CATEGORIES,
                        { labelArab: '', labelIndo: '' },
                      ],
                    })
                  }
                  className="inline-flex items-center gap-1 rounded-md bg-purple-600 px-2 py-0.5 text-[11px] font-semibold text-white transition-colors hover:bg-purple-700"
                >
                  <Plus className="h-3 w-3" />
                  <span>Tambah</span>
                </button>
              </div>
              <div className="space-y-1.5">
                {form.SYAKHSIYAH_CATEGORIES.map((opt, idx) => (
                  <div key={idx} className="flex items-center gap-1.5">
                    <input
                      dir="rtl"
                      value={opt.labelArab}
                      onChange={(e) => {
                        const next = [...form.SYAKHSIYAH_CATEGORIES];
                        next[idx] = { ...opt, labelArab: e.target.value };
                        setForm({ ...form, SYAKHSIYAH_CATEGORIES: next });
                      }}
                      placeholder="Predikat..."
                      className="font-arabic w-full rounded border border-[#d9ceb4] bg-white px-2.5 py-1 text-base"
                    />
                    {form.SYAKHSIYAH_CATEGORIES.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setForm({
                            ...form,
                            SYAKHSIYAH_CATEGORIES: form.SYAKHSIYAH_CATEGORIES.filter(
                              (_, i) => i !== idx
                            ),
                          })
                        }
                        title="Hapus pilihan"
                        className="shrink-0 text-red-600 hover:text-red-800"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Pilihan Predikat Ekstrakurikuler (1 Kolom) */}
            <div className="rounded-xl border border-[#e6dcc6] bg-white p-4 lg:col-span-3">
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <h4 className="text-xs font-bold uppercase text-[#064e3b]">
                  Predikat Ekstrakurikuler
                </h4>
                <button
                  type="button"
                  onClick={() =>
                    setForm({
                      ...form,
                      EXTRA_CATEGORIES: [
                        ...form.EXTRA_CATEGORIES,
                        { labelArab: '', labelIndo: '' },
                      ],
                    })
                  }
                  className="inline-flex items-center gap-1 rounded-md bg-purple-600 px-2 py-0.5 text-[11px] font-semibold text-white transition-colors hover:bg-purple-700"
                >
                  <Plus className="h-3 w-3" />
                  <span>Tambah</span>
                </button>
              </div>
              <div className="space-y-1.5">
                {form.EXTRA_CATEGORIES.map((opt, idx) => (
                  <div key={idx} className="flex items-center gap-1.5">
                    <input
                      dir="rtl"
                      value={opt.labelArab}
                      onChange={(e) => {
                        const next = [...form.EXTRA_CATEGORIES];
                        next[idx] = { ...opt, labelArab: e.target.value };
                        setForm({ ...form, EXTRA_CATEGORIES: next });
                      }}
                      placeholder="Predikat..."
                      className="font-arabic w-full rounded border border-[#d9ceb4] bg-white px-2.5 py-1 text-base"
                    />
                    {form.EXTRA_CATEGORIES.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setForm({
                            ...form,
                            EXTRA_CATEGORIES: form.EXTRA_CATEGORIES.filter((_, i) => i !== idx),
                          })
                        }
                        title="Hapus pilihan"
                        className="shrink-0 text-red-600 hover:text-red-800"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Google Drive & Script (Gratis Tanpa Billing) */}
      {tab === 'sync' && (
        <div className="space-y-6">
          {/* Webhook Sync Panel */}
          <div className="rounded-2xl border border-[#e6dcc6] bg-[#fdfaf3] p-6">
            <h3 className="text-sm font-bold text-slate-900">
              Sinkronisasi Gratis ke Google Sheets via Apps Script Webhook
            </h3>
            <p className="mt-1 text-xs text-slate-600">
              100% gratis tanpa Google Cloud Billing. Pasang <code className="font-mono">SyncWebhook.gs</code> di Google Sheets Anda, lalu tempel URL Web App di bawah ini.
            </p>

            <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  URL Web App Google Apps Script
                </label>
                <input
                  value={form.APPS_SCRIPT_WEBHOOK_URL}
                  onChange={(e) =>
                    setForm({ ...form, APPS_SCRIPT_WEBHOOK_URL: e.target.value })
                  }
                  placeholder="https://script.google.com/macros/s/.../exec"
                  className="w-full rounded-lg border border-[#d9ceb4] bg-white px-3 py-2 font-mono text-xs text-slate-900"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Sync Key Pengaman (Opsional)
                </label>
                <input
                  value={form.APPS_SCRIPT_SYNC_KEY}
                  onChange={(e) => setForm({ ...form, APPS_SCRIPT_SYNC_KEY: e.target.value })}
                  placeholder="Kosongkan jika SYNC_SECRET kosong"
                  className="w-full rounded-lg border border-[#d9ceb4] bg-white px-3 py-2 font-mono text-xs text-slate-900"
                />
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
              <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-800">
                <input
                  type="checkbox"
                  checked={form.GOOGLE_AUTO_SYNC}
                  onChange={(e) => setForm({ ...form, GOOGLE_AUTO_SYNC: e.target.checked })}
                  className="h-4 w-4 accent-[#064e3b]"
                />
                <span>Aktifkan Auto-Sync Otomatis Setiap Ada Perubahan Data</span>
              </label>

              <div className="text-xs text-slate-600">
                Terakhir sinkron:{' '}
                <span className="font-mono font-semibold">
                  {form.GOOGLE_LAST_SYNC ? formatDateTimeDDMMYYYY(form.GOOGLE_LAST_SYNC) : 'Belum pernah'}
                </span>
                {form.GOOGLE_SHEET_NAME && ` · Sheet: ${form.GOOGLE_SHEET_NAME}`}
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={syncing || !form.APPS_SCRIPT_WEBHOOK_URL}
                onClick={handlePush}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#064e3b] px-4 py-2 text-xs font-semibold text-white hover:bg-[#042f24] disabled:opacity-50"
              >
                <CloudUpload className="h-4 w-4" />
                <span>Push ke Sheets</span>
              </button>
              <button
                type="button"
                disabled={syncing || !form.APPS_SCRIPT_WEBHOOK_URL}
                onClick={handlePull}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#064e3b] bg-white px-4 py-2 text-xs font-semibold text-[#064e3b] hover:bg-emerald-50 disabled:opacity-50"
              >
                <CloudDownload className="h-4 w-4" />
                <span>Pull dari Sheets</span>
              </button>
              {form.APPS_SCRIPT_WEBHOOK_URL && (
                <button
                  type="button"
                  onClick={() => setConfirmDisconnect(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3.5 py-2 text-xs font-semibold text-red-700 hover:bg-red-50"
                >
                  <Unlink className="h-4 w-4" />
                  <span>Putus Tautan</span>
                </button>
              )}
            </div>
          </div>

          {/* 13-Sheet Workbook Export / Import */}
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#e6dcc6] bg-[#fdfaf3] p-6">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Backup &amp; Restore Workbook Database 13-Sheet (.xlsx)
              </h3>
              <p className="mt-1 flex flex-wrap items-center gap-1 text-xs text-slate-600">
                <span>Ekspor seluruh 13 tabel database ke satu file</span>
                <ExcelIcon className="inline-block h-4 w-4" />
                <span>atau pulihkan database dari file backup 13-sheet.</span>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() =>
                  exportFullDatabaseWorkbook({ initialized: true, ...db } as ERaporDatabase)
                }
                title="Export Workbook 13-Sheet ke Excel"
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#064e3b] px-4 py-2 text-xs font-semibold text-white hover:bg-[#042f24]"
              >
                <ExcelIcon className="h-4 w-4" />
                <span>Export Workbook 13-Sheet</span>
              </button>
              <button
                type="button"
                onClick={() => workbookInputRef.current?.click()}
                title="Import Workbook 13-Sheet dari Excel"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#d9ceb4] bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                <ExcelIcon className="h-4 w-4" />
                <span>Import Workbook 13-Sheet</span>
              </button>
              <input
                ref={workbookInputRef}
                type="file"
                accept=".xlsx,.xls"
                onChange={handleImportWorkbook}
                className="hidden"
              />
            </div>
          </div>

          {/* Ready-to-Use Code.gs / Index.html / SyncWebhook.gs Viewer */}
          <div className="rounded-2xl border border-[#e6dcc6] bg-[#fdfaf3] p-6">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-1.5">
                {(['SyncWebhook.gs', 'Code.gs', 'Index.html'] as const).map((fname) => (
                  <button
                    key={fname}
                    type="button"
                    onClick={() => setActiveScriptView(fname)}
                    className={`rounded-lg px-3 py-1.5 font-mono text-xs font-semibold ${
                      activeScriptView === fname
                        ? 'bg-[#064e3b] text-white'
                        : 'border border-[#d9ceb4] bg-white text-slate-700'
                    }`}
                  >
                    {fname}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(scriptContent);
                    onToast('success', `Kode ${activeScriptView} disalin ke clipboard.`);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#d9ceb4] bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>Salin Kode</span>
                </button>
                <button
                  type="button"
                  onClick={() => downloadTextFile(activeScriptView, scriptContent)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#064e3b] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#042f24]"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Unduh {activeScriptView}</span>
                </button>
              </div>
            </div>
            <pre className="max-h-72 overflow-auto rounded-xl border border-[#d9ceb4] bg-slate-900 p-4 font-mono text-xs text-emerald-100">
              {scriptContent}
            </pre>
          </div>
        </div>
      )}

      {/* TAB 4: Hapus Seluruh Data per Tahun Ajaran */}
      {tab === 'cleanup' && (
        <div className="space-y-5">
          <div className="rounded-2xl border border-red-200 bg-red-50/70 p-5">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-100 text-red-700">
                <ShieldAlert className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-red-900">
                  Hapus Seluruh Data per Tahun Ajaran
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-red-800">
                  Fitur ini menghapus permanen seluruh data operasional pada tahun ajaran terpilih
                  (kelas, penempatan siswa, nilai mapel, rekap &amp; peringkat, absensi/syakhsiyah/tahfidz,
                  ekstrakurikuler, status rapor, serta biodata siswa yang hanya terdaftar di tahun ajaran tersebut).
                  Data pada tahun ajaran lain, master mata pelajaran, akun pengguna, dan pengaturan sekolah tetap aman.
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-[#e6dcc6] bg-[#fdfaf3] p-6 space-y-5">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:items-end">
              <div>
                <label className="mb-1.5 block text-xs font-bold text-slate-800">
                  Pilih Tahun Ajaran yang Akan Dihapus Datanya
                </label>
                <select
                  value={deleteTargetYear}
                  onChange={(e) => setDeleteTargetYear(e.target.value)}
                  className="w-full rounded-xl border border-[#d9ceb4] bg-white px-3.5 py-2.5 font-mono text-sm font-semibold text-slate-900"
                >
                  {availableCleanupYears.length === 0 ? (
                    <option value="">Tidak ada tahun ajaran</option>
                  ) : (
                    availableCleanupYears.map((yr) => (
                      <option key={yr} value={yr}>
                        {yr}
                        {yr === db.SETTINGS.ACTIVE_YEAR ? ' (Tahun Ajaran Aktif)' : ' (Arsip)'}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div className="rounded-xl border border-[#e6dcc6] bg-white px-4 py-2.5 text-xs text-slate-700">
                <div>
                  Status Tahun Ajaran:{' '}
                  <span
                    className={`font-bold ${
                      deleteTargetYear === db.SETTINGS.ACTIVE_YEAR
                        ? 'text-[#064e3b]'
                        : 'text-amber-700'
                    }`}
                  >
                    {deleteTargetYear === db.SETTINGS.ACTIVE_YEAR
                      ? 'Tahun Ajaran Aktif'
                      : 'Tahun Ajaran Arsip (Nonaktif)'}
                  </span>
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500">
                  Total dokumen terdampak:{' '}
                  <span className="font-mono font-bold text-slate-900">
                    {cleanupSummary.totalRecords}
                  </span>{' '}
                  data
                </div>
              </div>
            </div>

            {/* Rincian Data yang Akan Dihapus */}
            <div>
              <h4 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-slate-700">
                Rincian Data Tahun Ajaran {deleteTargetYear || '-'}
              </h4>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[
                  { label: 'Data Kelas', count: cleanupSummary.classes },
                  { label: 'Penempatan Siswa (Enrollment)', count: cleanupSummary.enrollments },
                  { label: 'Siswa Eksklusif Tahun Ini', count: cleanupSummary.exclusiveStudents },
                  { label: 'Nilai Mapel', count: cleanupSummary.scores },
                  { label: 'Rekap & Peringkat', count: cleanupSummary.recaps },
                  { label: 'Absensi, Syakhsiyah & Tahfidz', count: cleanupSummary.notes },
                  { label: 'Ekstrakurikuler', count: cleanupSummary.extracurriculars },
                  { label: 'Berkas Status Rapor', count: cleanupSummary.reports },
                ].map((item) => (
                  <div
                    key={item.label}
                    className="rounded-xl border border-[#e6dcc6] bg-white px-3.5 py-2.5"
                  >
                    <div className="text-[11px] font-medium text-slate-600">{item.label}</div>
                    <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
                      {item.count}
                    </div>
                  </div>
                ))}
              </div>
              {cleanupSummary.multiYearStudents > 0 && (
                <p className="mt-2.5 text-xs text-slate-600">
                  Catatan: Terdapat{' '}
                  <span className="font-mono font-bold text-[#064e3b]">
                    {cleanupSummary.multiYearStudents}
                  </span>{' '}
                  siswa yang juga memiliki riwayat di tahun ajaran lain — biodata induk siswa tersebut
                  tetap dipertahankan dan hanya penempatan/nilainya di tahun{' '}
                  <span className="font-mono font-semibold">{deleteTargetYear}</span> yang dihapus.
                </p>
              )}
            </div>

            {/* Opsi Hapus Master Tahun Ajaran (hanya untuk tahun arsip) */}
            <div className="rounded-xl border border-[#e6dcc6] bg-white p-3.5">
              <label
                className={`flex items-start gap-2.5 text-xs ${
                  canDeleteMasterYear
                    ? 'cursor-pointer text-slate-800'
                    : 'cursor-not-allowed text-slate-400'
                }`}
              >
                <input
                  type="checkbox"
                  disabled={!canDeleteMasterYear}
                  checked={deleteYearRecordToo}
                  onChange={(e) => setDeleteYearRecordToo(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-red-700"
                />
                <span>
                  <strong className="font-semibold">
                    Hapus juga entri Tahun Ajaran &ldquo;{deleteTargetYear}&rdquo; dari daftar master
                  </strong>
                  <span className="mt-0.5 block text-[11px]">
                    {deleteTargetYear === db.SETTINGS.ACTIVE_YEAR
                      ? 'Tidak tersedia untuk Tahun Ajaran Aktif agar sistem tetap memiliki tahun ajaran aktif.'
                      : db.ACADEMIC_YEARS.length <= 1
                        ? 'Tidak tersedia karena minimal harus tersisa 1 tahun ajaran di sistem.'
                        : 'Jika tidak dicentang, nama tahun ajaran tetap ada di daftar sehingga dapat langsung diisi/diimpor ulang.'}
                  </span>
                </span>
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#e6dcc6] pt-4">
              <span className="text-xs text-slate-600">
                Penghapusan memerlukan konfirmasi ketik kode verifikasi sebelum dieksekusi.
              </span>
              <button
                type="button"
                disabled={
                  !deleteTargetYear ||
                  (cleanupSummary.totalRecords === 0 && !deleteYearRecordToo)
                }
                onClick={() => {
                  setConfirmDeletePhrase('');
                  setConfirmDeleteYearOpen(true);
                }}
                className="inline-flex items-center gap-2 rounded-xl bg-red-700 px-5 py-2.5 text-xs font-bold text-white shadow-sm transition-colors hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Trash2 className="h-4 w-4" />
                <span>Hapus Seluruh Data Tahun {deleteTargetYear}</span>
              </button>
            </div>
          </div>
        </div>
      )}
      </TabContentReveal>

      <ConfirmModal
        open={confirmDisconnect}
        danger
        title="Putus Tautan Google Sheets"
        message="Apakah Anda yakin ingin memutus URL Web App Google Sheets dari pengaturan?"
        confirmLabel="Putus Tautan"
        onConfirm={handleDisconnect}
        onCancel={() => setConfirmDisconnect(false)}
      />

      {/* Modal Konfirmasi Penghapusan Data per Tahun Ajaran */}
      {confirmDeleteYearOpen && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-2xl border border-red-200 bg-[#fdfaf3] p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-100 text-red-700">
                  <AlertTriangle className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Konfirmasi Hapus Data Tahun Ajaran {deleteTargetYear}
                  </h3>
                  <p className="text-xs font-medium text-red-700">
                    Tindakan permanen — data yang dihapus tidak dapat dikembalikan.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={deletingYearData}
                onClick={() => setConfirmDeleteYearOpen(false)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-200/60 hover:text-slate-800 disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 rounded-xl border border-red-200 bg-white p-3.5 text-xs text-slate-700">
              <div className="font-bold text-slate-900">Data yang akan dihapus permanen:</div>
              <ul className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 font-mono text-[11px]">
                <li>Kelas: {cleanupSummary.classes}</li>
                <li>Penempatan Siswa: {cleanupSummary.enrollments}</li>
                <li>Siswa Eksklusif: {cleanupSummary.exclusiveStudents}</li>
                <li>Nilai Mapel: {cleanupSummary.scores}</li>
                <li>Rekap &amp; Peringkat: {cleanupSummary.recaps}</li>
                <li>Catatan/Tahfidz: {cleanupSummary.notes}</li>
                <li>Ekstrakurikuler: {cleanupSummary.extracurriculars}</li>
                <li>Status Rapor: {cleanupSummary.reports}</li>
              </ul>
              {deleteYearRecordToo && canDeleteMasterYear && (
                <div className="mt-2 border-t border-red-100 pt-2 font-semibold text-red-700">
                  + Master Tahun Ajaran {deleteTargetYear} juga akan dihapus.
                </div>
              )}
            </div>

            <div className="mt-4">
              <label className="mb-1.5 block text-xs font-semibold text-slate-800">
                Ketik{' '}
                <code className="rounded bg-red-100 px-1.5 py-0.5 font-mono font-bold text-red-800">
                  {requiredDeletePhrase}
                </code>{' '}
                untuk melanjutkan:
              </label>
              <input
                type="text"
                autoFocus
                disabled={deletingYearData}
                value={confirmDeletePhrase}
                onChange={(e) => setConfirmDeletePhrase(e.target.value)}
                placeholder={requiredDeletePhrase}
                className="w-full rounded-xl border border-[#d9ceb4] bg-white px-3.5 py-2 font-mono text-sm font-semibold text-slate-900 focus:border-red-600 focus:outline-none"
              />
            </div>

            <div className="mt-5 flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={deletingYearData}
                onClick={() => setConfirmDeleteYearOpen(false)}
                className="rounded-lg border border-[#e6dcc6] bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={!isDeletePhraseValid || deletingYearData}
                onClick={handleDeleteYearData}
                className="inline-flex items-center gap-2 rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Trash2 className="h-4 w-4" />
                <span>{deletingYearData ? 'Menghapus Data...' : 'Ya, Hapus Permanen'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
