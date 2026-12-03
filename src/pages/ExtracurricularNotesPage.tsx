import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import { ConfirmModal } from '../components/ConfirmModal';
import { SortableTh } from '../components/SortableTh';
import type { ERaporDatabase, Extracurricular, PublicUser } from '../types';
import { apiFetch } from '../utils/api';
import { SortState, sortClasses, sortRows, toggleSort } from '../utils/sort';
import { resolveStudentsForYear } from '../utils/students';

type ExtraSortKey = 'studentName' | 'activity' | 'predicate' | 'description';
type SummarySortKey = 'name' | 'attendance' | 'suluk' | 'nadhafah' | 'muwazhabah' | 'note';

interface ExtracurricularNotesPageProps {
  db: Omit<ERaporDatabase, 'initialized'>;
  user: PublicUser;
  workingYear: string;
  onRefresh: () => Promise<void>;
  onToast: (type: 'success' | 'error' | 'info', msg: string) => void;
}

export const ExtracurricularNotesPage: React.FC<ExtracurricularNotesPageProps> = ({
  db,
  user,
  workingYear,
  onRefresh,
  onToast,
}) => {
  const isArchiveYear = workingYear !== db.SETTINGS.ACTIVE_YEAR;
  const canEditExtra = (user.ROLE === 'ADMIN' || user.ROLE === 'WALI_KELAS') && !isArchiveYear;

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
  const [modalOpen, setModalOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Extracurricular | null>(null);
  const [saving, setSaving] = useState(false);
  const [extraSort, setExtraSort] = useState<SortState<ExtraSortKey>>({
    key: 'studentName',
    direction: 'asc',
  });
  const [summarySort, setSummarySort] = useState<SortState<SummarySortKey>>({
    key: 'name',
    direction: 'asc',
  });

  const [form, setForm] = useState<{
    EXTRA_ID?: string;
    STUDENT_ID: string;
    ACTIVITY: string;
    PREDICATE: string;
    DESCRIPTION: string;
  }>({
    STUDENT_ID: '',
    ACTIVITY: '',
    PREDICATE: db.SETTINGS.EXTRA_CATEGORIES[1]?.labelArab || 'جيد جداً',
    DESCRIPTION: '',
  });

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

  const studentMap = useMemo(
    () => new Map(db.STUDENTS.map((s) => [s.STUDENT_ID, s])),
    [db.STUDENTS]
  );

  const classStudentIds = useMemo(
    () => new Set(classStudents.map((s) => s.STUDENT_ID)),
    [classStudents]
  );

  const filteredExtras = useMemo(() => {
    const filtered = db.EXTRACURRICULAR.filter(
      (e) =>
        e.ACADEMIC_YEAR === workingYear &&
        e.SEMESTER === semester &&
        classStudentIds.has(e.STUDENT_ID)
    );
    return sortRows(filtered, extraSort, {
      studentName: (e) => studentMap.get(e.STUDENT_ID)?.NAME || '',
      activity: (e) => e.ACTIVITY,
      predicate: (e) => e.PREDICATE,
      description: (e) => e.DESCRIPTION,
    });
  }, [db.EXTRACURRICULAR, workingYear, semester, classStudentIds, extraSort, studentMap]);

  const summaryRows = useMemo(() => {
    const noteMap = new Map(
      db.TEACHER_NOTES.filter(
        (x) => x.SEMESTER === semester && x.ACADEMIC_YEAR === workingYear
      ).map((x) => [x.STUDENT_ID, x])
    );
    const items = classStudents.map((stu) => ({
      stu,
      note: noteMap.get(stu.STUDENT_ID),
    }));
    return sortRows(items, summarySort, {
      name: (r) => r.stu.NAME,
      attendance: (r) =>
        (r.note?.SICK ?? 0) + (r.note?.PERMISSION ?? 0) + (r.note?.ABSENT ?? 0),
      suluk: (r) => r.note?.SYAKHSIYAH_SULUK || '',
      nadhafah: (r) => r.note?.SYAKHSIYAH_NADHAFAH || '',
      muwazhabah: (r) => r.note?.SYAKHSIYAH_MUWAZHABAH || '',
      note: (r) => r.note?.NOTE || '',
    });
  }, [classStudents, db.TEACHER_NOTES, semester, workingYear, summarySort]);

  const openAdd = () => {
    setForm({
      STUDENT_ID: classStudents[0]?.STUDENT_ID || '',
      ACTIVITY: '',
      PREDICATE: db.SETTINGS.EXTRA_CATEGORIES[1]?.labelArab || 'جيد جداً',
      DESCRIPTION: '',
    });
    setModalOpen(true);
  };

  const openEdit = (ex: Extracurricular) => {
    setForm({
      EXTRA_ID: ex.EXTRA_ID,
      STUDENT_ID: ex.STUDENT_ID,
      ACTIVITY: ex.ACTIVITY,
      PREDICATE: ex.PREDICATE,
      DESCRIPTION: ex.DESCRIPTION,
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch('/api/extracurricular', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          SEMESTER: semester,
          ACADEMIC_YEAR: workingYear,
        }),
      });
      await onRefresh();
      setModalOpen(false);
      onToast('success', 'Data ekstrakurikuler disimpan.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal menyimpan ekstrakurikuler');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await apiFetch(`/api/extracurricular/${deleteTarget.EXTRA_ID}`, { method: 'DELETE' });
      await onRefresh();
      onToast('success', 'Data ekstrakurikuler dihapus.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal menghapus');
    } finally {
      setDeleteTarget(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#e6dcc6] bg-[#fdfaf3] p-4">
        <div className="flex flex-wrap items-center gap-3">
          <select
            value={classId}
            onChange={(e) => setClassId(e.target.value)}
            className="rounded-lg border border-[#d9ceb4] bg-white px-3 py-2 text-sm text-slate-900"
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
        </div>

        {canEditExtra && (
          <button
            type="button"
            disabled={classStudents.length === 0}
            onClick={openAdd}
            className="inline-flex items-center gap-1.5 rounded-lg bg-purple-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-purple-700 disabled:opacity-60"
          >
            <Plus className="h-4 w-4" />
            <span>Tambah Ekstrakurikuler</span>
          </button>
        )}
      </div>

      {/* Extracurricular List */}
      <div className="overflow-hidden rounded-2xl border border-[#e6dcc6] bg-[#fdfaf3]">
        <div className="border-b border-[#e6dcc6] px-5 py-3.5">
          <h2 className="text-sm font-bold text-slate-900">
            Kegiatan Ekstrakurikuler Siswa (Kosong = Tabel Ekstra Tidak Dicetak di Rapor)
          </h2>
        </div>
        <div className="max-h-[65vh] overflow-auto">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 z-20 bg-[#064e3b] text-white">
              <tr className="border-b border-[#042f24] bg-[#064e3b] text-xs font-semibold text-white">
                <SortableTh
                  label="Nama Siswa"
                  sortKey="studentName"
                  sort={extraSort}
                  onSort={(k, d) => setExtraSort((p) => toggleSort(p, k, d))}
                  className="px-4 py-3"
                />
                <SortableTh
                  label="Kegiatan"
                  sortKey="activity"
                  sort={extraSort}
                  onSort={(k, d) => setExtraSort((p) => toggleSort(p, k, d))}
                  className="px-4 py-3"
                />
                <SortableTh
                  label="Predikat Arab"
                  sortKey="predicate"
                  sort={extraSort}
                  onSort={(k, d) => setExtraSort((p) => toggleSort(p, k, d))}
                  align="center"
                  className="px-4 py-3 text-center"
                />
                <SortableTh
                  label="Keterangan / Deskripsi"
                  sortKey="description"
                  sort={extraSort}
                  onSort={(k, d) => setExtraSort((p) => toggleSort(p, k, d))}
                  className="px-4 py-3"
                />
                {canEditExtra && <th className="px-4 py-3 text-right">Aksi</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e6dcc6]/70">
              {filteredExtras.length === 0 ? (
                <tr>
                  <td colSpan={canEditExtra ? 5 : 4} className="py-8 text-center text-xs text-slate-500">
                    Belum ada data ekstrakurikuler pada kelas &amp; semester ini.
                  </td>
                </tr>
              ) : (
                filteredExtras.map((ex) => (
                  <tr key={ex.EXTRA_ID} className="hover:bg-[#f6f2e8]/60">
                    <td className="px-4 py-3 font-semibold text-slate-900">
                      {studentMap.get(ex.STUDENT_ID)?.NAME || '-'}
                    </td>
                    <td className="px-4 py-3 text-slate-900">{ex.ACTIVITY}</td>
                    <td className="font-arabic px-4 py-3 text-center text-lg font-bold text-[#064e3b]" dir="rtl">
                      {ex.PREDICATE}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">{ex.DESCRIPTION || '-'}</td>
                    {canEditExtra && (
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEdit(ex)}
                            className="rounded-lg border border-[#d9ceb4] bg-white px-2.5 py-1 text-xs font-semibold text-[#064e3b] hover:bg-emerald-50"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(ex)}
                            className="rounded-lg border border-red-200 bg-white p-1.5 text-red-700 hover:bg-red-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Ringkasan Kehadiran & Catatan Guru */}
      <div className="overflow-hidden rounded-2xl border border-[#e6dcc6] bg-[#fdfaf3]">
        <div className="border-b border-[#e6dcc6] px-5 py-3.5">
          <h2 className="text-sm font-bold text-slate-900">
            Ringkasan Syakhsiyah, Kehadiran &amp; Catatan Wali Kelas
          </h2>
        </div>
        <div className="max-h-[65vh] overflow-auto">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 z-20 bg-[#064e3b] text-white">
              <tr className="border-b border-[#042f24] bg-[#064e3b] text-xs font-semibold text-white">
                <SortableTh
                  label="Nama Siswa"
                  sortKey="name"
                  sort={summarySort}
                  onSort={(k, d) => setSummarySort((p) => toggleSort(p, k, d))}
                  className="px-4 py-3"
                />
                <SortableTh
                  label="S / I / A"
                  sortKey="attendance"
                  sort={summarySort}
                  onSort={(k, d) => setSummarySort((p) => toggleSort(p, k, d))}
                  defaultDir="desc"
                  align="center"
                  className="px-3 py-3 text-center"
                />
                <SortableTh
                  label="Suluk"
                  sortKey="suluk"
                  sort={summarySort}
                  onSort={(k, d) => setSummarySort((p) => toggleSort(p, k, d))}
                  align="center"
                  className="px-3 py-3 text-center"
                />
                <SortableTh
                  label="Nadhafah"
                  sortKey="nadhafah"
                  sort={summarySort}
                  onSort={(k, d) => setSummarySort((p) => toggleSort(p, k, d))}
                  align="center"
                  className="px-3 py-3 text-center"
                />
                <SortableTh
                  label="Muwazhabah"
                  sortKey="muwazhabah"
                  sort={summarySort}
                  onSort={(k, d) => setSummarySort((p) => toggleSort(p, k, d))}
                  align="center"
                  className="px-3 py-3 text-center"
                />
                <SortableTh
                  label="Catatan Guru"
                  sortKey="note"
                  sort={summarySort}
                  onSort={(k, d) => setSummarySort((p) => toggleSort(p, k, d))}
                  className="px-4 py-3"
                />
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e6dcc6]/70">
              {summaryRows.map(({ stu, note: n }) => {
                return (
                  <tr key={stu.STUDENT_ID} className="hover:bg-[#f6f2e8]/60">
                    <td className="px-4 py-2.5 font-semibold text-slate-900">{stu.NAME}</td>
                    <td className="px-3 py-2.5 text-center font-mono text-xs text-slate-800">
                      {n?.SICK ?? 0} / {n?.PERMISSION ?? 0} / {n?.ABSENT ?? 0}
                    </td>
                    <td className="font-arabic px-3 py-2.5 text-center text-base text-slate-900" dir="rtl">
                      {n?.SYAKHSIYAH_SULUK || '-'}
                    </td>
                    <td className="font-arabic px-3 py-2.5 text-center text-base text-slate-900" dir="rtl">
                      {n?.SYAKHSIYAH_NADHAFAH || '-'}
                    </td>
                    <td className="font-arabic px-3 py-2.5 text-center text-base text-slate-900" dir="rtl">
                      {n?.SYAKHSIYAH_MUWAZHABAH || '-'}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-slate-700" dir="auto">
                      {n?.NOTE || '-'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-2xl border border-[#e6dcc6] bg-[#fdfaf3] p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {form.EXTRA_ID ? 'Edit Ekstrakurikuler' : 'Tambah Ekstrakurikuler'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-200/60"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Siswa</label>
                <select
                  required
                  value={form.STUDENT_ID}
                  onChange={(e) => setForm({ ...form, STUDENT_ID: e.target.value })}
                  className="w-full rounded-lg border border-[#d9ceb4] bg-white px-3 py-2 text-sm text-slate-900"
                >
                  {classStudents.map((s) => (
                    <option key={s.STUDENT_ID} value={s.STUDENT_ID}>
                      {s.NAME} ({s.NIS})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Nama Kegiatan *
                </label>
                <input
                  required
                  value={form.ACTIVITY}
                  onChange={(e) => setForm({ ...form, ACTIVITY: e.target.value })}
                  placeholder="Contoh: الخط العربي (Kaligrafi) / القراءة / Pramuka"
                  className="w-full rounded-lg border border-[#d9ceb4] bg-white px-3 py-2 text-sm text-slate-900"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Predikat (Bahasa Arab)
                </label>
                <select
                  dir="rtl"
                  value={form.PREDICATE}
                  onChange={(e) => setForm({ ...form, PREDICATE: e.target.value })}
                  className="font-arabic w-full rounded-lg border border-[#d9ceb4] bg-white px-3 py-2 text-lg text-slate-900"
                >
                  {db.SETTINGS.EXTRA_CATEGORIES.filter(
                    (opt, i, arr) =>
                      opt.labelArab.trim() !== '' &&
                      arr.findIndex((x) => x.labelArab === opt.labelArab) === i
                  ).map((opt, optIdx) => (
                    <option key={`${optIdx}-${opt.labelArab}`} value={opt.labelArab}>
                      {opt.labelIndo ? `${opt.labelArab} (${opt.labelIndo})` : opt.labelArab}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Deskripsi</label>
                <textarea
                  rows={2}
                  value={form.DESCRIPTION}
                  onChange={(e) => setForm({ ...form, DESCRIPTION: e.target.value })}
                  className="w-full rounded-lg border border-[#d9ceb4] bg-white px-3 py-2 text-sm text-slate-900"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-[#d9ceb4] bg-white px-4 py-2 text-sm font-medium text-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-blue-600 px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-700"
                >
                  {saving ? 'Menyimpan...' : 'Simpan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        danger
        title="Hapus Ekstrakurikuler"
        message={`Hapus kegiatan "${deleteTarget?.ACTIVITY}"?`}
        confirmLabel="Hapus"
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
