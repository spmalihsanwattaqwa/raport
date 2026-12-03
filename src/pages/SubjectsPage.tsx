import React, { useMemo, useState } from 'react';
import { Lock, Plus, Trash2, X } from 'lucide-react';
import { ConfirmModal } from '../components/ConfirmModal';
import { ExcelIcon } from '../components/ExcelIcon';
import { SortableTh } from '../components/SortableTh';
import type { ERaporDatabase, PublicUser, SchoolLevel, Subject } from '../types';
import { apiFetch } from '../utils/api';
import { exportSubjectsToExcel } from '../utils/excel';
import { SortState, sortRows, toggleSort } from '../utils/sort';
import { formatSubjectName } from '../utils/text';

type SubjectSortKey = 'order' | 'code' | 'name' | 'nameArab' | 'level' | 'group' | 'active';

interface SubjectsPageProps {
  db: Omit<ERaporDatabase, 'initialized'>;
  user: PublicUser;
  workingYear: string;
  onRefresh: () => Promise<void>;
  onToast: (type: 'success' | 'error' | 'info', msg: string) => void;
}

const ALL_LEVELS: SchoolLevel[] = ['WUSTHA', 'ULYA', "'ALY"];

export const SubjectsPage: React.FC<SubjectsPageProps> = ({
  db,
  user,
  workingYear,
  onRefresh,
  onToast,
}) => {
  const isArchiveYear = workingYear !== db.SETTINGS.ACTIVE_YEAR;
  const canEdit = user.ROLE === 'ADMIN' && !isArchiveYear;
  const [levelFilter, setLevelFilter] = useState<'ALL' | SchoolLevel>('ALL');
  const [sort, setSort] = useState<SortState<SubjectSortKey>>({
    key: 'order',
    direction: 'asc',
  });
  const [modalOpen, setModalOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Subject | null>(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState<{
    SUBJECT_ID?: string;
    levels: SchoolLevel[];
    CODE: string;
    SUBJECT_NAME: string;
    SUBJECT_NAME_ARAB: string;
    GROUP_NAME: string;
    DISPLAY_ORDER: number;
    ACTIVE: boolean;
  }>({
    levels: [db.SETTINGS.SCHOOL_LEVEL],
    CODE: '',
    SUBJECT_NAME: '',
    SUBJECT_NAME_ARAB: '',
    GROUP_NAME: 'Dirasah Islamiyah',
    DISPLAY_ORDER: 1,
    ACTIVE: true,
  });

  const sortedSubjects = useMemo(() => {
    const filtered = db.SUBJECTS.filter((s) => {
      if (levelFilter === 'ALL') return true;
      return s.LEVEL.split(',').map((x) => x.trim()).includes(levelFilter);
    });
    return sortRows(filtered, sort, {
      order: (s) => s.DISPLAY_ORDER,
      code: (s) => s.CODE,
      name: (s) => s.SUBJECT_NAME,
      nameArab: (s) => s.SUBJECT_NAME_ARAB,
      level: (s) => s.LEVEL,
      group: (s) => s.GROUP_NAME,
      active: (s) => (s.ACTIVE ? 1 : 0),
    });
  }, [db.SUBJECTS, levelFilter, sort]);

  const openAdd = () => {
    if (isArchiveYear) {
      onToast('error', `Tahun ajaran ${workingYear} berstatus arsip (hanya lihat).`);
      return;
    }
    const maxOrder = db.SUBJECTS.reduce((max, s) => Math.max(max, s.DISPLAY_ORDER || 0), 0);
    setForm({
      levels: [db.SETTINGS.SCHOOL_LEVEL],
      CODE: '',
      SUBJECT_NAME: '',
      SUBJECT_NAME_ARAB: '',
      GROUP_NAME: 'Dirasah Islamiyah',
      DISPLAY_ORDER: maxOrder + 1,
      ACTIVE: true,
    });
    setModalOpen(true);
  };

  const openEdit = (sub: Subject) => {
    if (isArchiveYear) {
      onToast('error', `Tahun ajaran ${workingYear} berstatus arsip (hanya lihat).`);
      return;
    }
    const parsedLevels = sub.LEVEL.split(',')
      .map((x) => x.trim() as SchoolLevel)
      .filter((x) => ALL_LEVELS.includes(x));
    setForm({
      SUBJECT_ID: sub.SUBJECT_ID,
      levels: parsedLevels.length > 0 ? parsedLevels : [db.SETTINGS.SCHOOL_LEVEL],
      CODE: sub.CODE,
      SUBJECT_NAME: formatSubjectName(sub.SUBJECT_NAME),
      SUBJECT_NAME_ARAB: sub.SUBJECT_NAME_ARAB,
      GROUP_NAME: sub.GROUP_NAME,
      DISPLAY_ORDER: sub.DISPLAY_ORDER,
      ACTIVE: sub.ACTIVE,
    });
    setModalOpen(true);
  };

  const toggleLevel = (lvl: SchoolLevel) => {
    setForm((prev) => {
      const exists = prev.levels.includes(lvl);
      const next = exists ? prev.levels.filter((x) => x !== lvl) : [...prev.levels, lvl];
      return { ...prev, levels: next.length > 0 ? next : prev.levels };
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isArchiveYear) {
      onToast('error', `Tahun ajaran ${workingYear} berstatus arsip (hanya lihat).`);
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch<{ subject: Subject; shiftedCount?: number }>('/api/subjects', {
        method: 'POST',
        body: JSON.stringify({
          workingYear,
          SUBJECT_ID: form.SUBJECT_ID,
          LEVEL: form.levels.join(', '),
          CODE: form.CODE,
          SUBJECT_NAME: formatSubjectName(form.SUBJECT_NAME),
          SUBJECT_NAME_ARAB: form.SUBJECT_NAME_ARAB,
          GROUP_NAME: form.GROUP_NAME,
          DISPLAY_ORDER: Math.max(1, Number(form.DISPLAY_ORDER) || 1),
          ACTIVE: form.ACTIVE,
        }),
      });
      await onRefresh();
      setModalOpen(false);
      if (res.shiftedCount && res.shiftedCount > 0) {
        onToast(
          'success',
          `Mata pelajaran disimpan. ${res.shiftedCount} nomor urut di bawahnya otomatis bergeser turun.`
        );
      } else {
        onToast('success', 'Mata pelajaran berhasil disimpan.');
      }
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal menyimpan mata pelajaran');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    if (isArchiveYear) {
      onToast('error', `Tahun ajaran ${workingYear} berstatus arsip (hanya lihat).`);
      setDeleteTarget(null);
      return;
    }
    try {
      await apiFetch(
        `/api/subjects/${deleteTarget.SUBJECT_ID}?workingYear=${encodeURIComponent(workingYear)}`,
        { method: 'DELETE' }
      );
      await onRefresh();
      onToast('success', `Mata pelajaran ${deleteTarget.SUBJECT_NAME} dihapus.`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal menghapus mata pelajaran');
    } finally {
      setDeleteTarget(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#e6dcc6] bg-[#fdfaf3] p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-slate-600">Filter Jenjang:</span>
          {(['ALL', ...ALL_LEVELS] as const).map((lvl) => (
            <button
              key={lvl}
              type="button"
              onClick={() => setLevelFilter(lvl)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                levelFilter === lvl
                  ? 'bg-[#064e3b] text-white'
                  : 'border border-[#d9ceb4] bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {lvl === 'ALL' ? 'Semua Jenjang' : lvl}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (sortedSubjects.length === 0) {
                onToast('info', 'Tidak ada data mata pelajaran untuk diekspor.');
                return;
              }
              const suffix =
                levelFilter === 'ALL' ? 'Semua' : levelFilter.replace(/[^a-zA-Z0-9]+/g, '');
              exportSubjectsToExcel(sortedSubjects, `Data_Mapel_${suffix}.xlsx`);
              onToast('success', `Berhasil mengekspor ${sortedSubjects.length} mata pelajaran.`);
            }}
            title="Ekspor Mata Pelajaran ke Excel"
            aria-label="Ekspor Mata Pelajaran ke Excel"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#d9ceb4] bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            <ExcelIcon className="h-4 w-4" />
            <span>Ekspor</span>
          </button>

          {canEdit ? (
            <button
              type="button"
              onClick={openAdd}
              className="inline-flex items-center gap-1.5 rounded-lg bg-purple-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-purple-700"
            >
              <Plus className="h-4 w-4" />
              <span>Tambah Mapel</span>
            </button>
          ) : isArchiveYear && user.ROLE === 'ADMIN' ? (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
              <Lock className="h-3.5 w-3.5" />
              <span>Terkunci (Arsip {workingYear})</span>
            </span>
          ) : null}
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-[#e6dcc6] bg-[#fdfaf3]">
        <div className="max-h-[70vh] overflow-auto">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 z-20 bg-[#064e3b] text-white">
              <tr className="border-b border-[#042f24] bg-[#064e3b] text-xs font-semibold text-white">
                <SortableTh
                  label="Urut"
                  sortKey="order"
                  sort={sort}
                  onSort={(k, d) => setSort((p) => toggleSort(p, k, d))}
                  align="center"
                  className="px-4 py-3 text-center"
                />
                <SortableTh
                  label="Kode"
                  sortKey="code"
                  sort={sort}
                  onSort={(k, d) => setSort((p) => toggleSort(p, k, d))}
                  className="px-4 py-3"
                />
                <SortableTh
                  label="Nama Indonesia"
                  sortKey="name"
                  sort={sort}
                  onSort={(k, d) => setSort((p) => toggleSort(p, k, d))}
                  className="px-4 py-3"
                />
                <SortableTh
                  label="Nama Arab"
                  sortKey="nameArab"
                  sort={sort}
                  onSort={(k, d) => setSort((p) => toggleSort(p, k, d))}
                  align="right"
                  className="px-4 py-3 text-right"
                />
                <SortableTh
                  label="Jenjang"
                  sortKey="level"
                  sort={sort}
                  onSort={(k, d) => setSort((p) => toggleSort(p, k, d))}
                  className="px-4 py-3"
                />
                <SortableTh
                  label="Kelompok"
                  sortKey="group"
                  sort={sort}
                  onSort={(k, d) => setSort((p) => toggleSort(p, k, d))}
                  className="px-4 py-3"
                />
                <SortableTh
                  label="Status"
                  sortKey="active"
                  sort={sort}
                  onSort={(k, d) => setSort((p) => toggleSort(p, k, d))}
                  defaultDir="desc"
                  className="px-4 py-3"
                />
                {canEdit && <th className="px-4 py-3 text-right">Aksi</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e6dcc6]/70">
              {sortedSubjects.map((sub) => (
                <tr key={sub.SUBJECT_ID} className="hover:bg-[#f6f2e8]/60">
                  <td className="px-4 py-3 text-center font-mono text-xs font-bold text-slate-700">
                    {sub.DISPLAY_ORDER}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-800">
                    {sub.CODE || '-'}
                  </td>
                  <td className="px-4 py-3 font-semibold text-slate-900">{formatSubjectName(sub.SUBJECT_NAME)}</td>
                  <td className="font-arabic px-4 py-3 text-right text-lg font-bold text-slate-900" dir="rtl">
                    {sub.SUBJECT_NAME_ARAB}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-[#064e3b]">{sub.LEVEL}</td>
                  <td className="px-4 py-3 text-xs text-slate-700">{sub.GROUP_NAME || '-'}</td>
                  <td className="px-4 py-3 text-xs font-semibold">
                    <span className={sub.ACTIVE ? 'text-[#064e3b]' : 'text-slate-500'}>
                      {sub.ACTIVE ? 'Aktif' : 'Nonaktif'}
                    </span>
                  </td>
                  {canEdit && (
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEdit(sub)}
                          className="rounded-lg border border-[#d9ceb4] bg-white px-2.5 py-1 text-xs font-semibold text-[#064e3b] hover:bg-emerald-50"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(sub)}
                          className="rounded-lg border border-red-200 bg-white p-1.5 text-red-700 hover:bg-red-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-2xl border border-[#e6dcc6] bg-[#fdfaf3] p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {form.SUBJECT_ID ? 'Edit Mata Pelajaran' : 'Tambah Mata Pelajaran'}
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
                <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Berlaku untuk Jenjang (Multi-Jenjang) *
                </span>
                <div className="flex flex-wrap gap-3">
                  {ALL_LEVELS.map((lvl) => (
                    <label
                      key={lvl}
                      className="flex cursor-pointer items-center gap-2 rounded-lg border border-[#d9ceb4] bg-white px-3 py-2 text-xs font-semibold text-slate-800"
                    >
                      <input
                        type="checkbox"
                        checked={form.levels.includes(lvl)}
                        onChange={() => toggleLevel(lvl)}
                        className="h-4 w-4 accent-[#064e3b]"
                      />
                      <span>{lvl}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Kode</label>
                  <input
                    value={form.CODE}
                    onChange={(e) => setForm({ ...form, CODE: e.target.value })}
                    placeholder="NAHWU"
                    className="w-full rounded-lg border border-[#d9ceb4] bg-white px-3 py-2 font-mono text-sm uppercase text-slate-900"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Urutan Tampil di Rapor
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={form.DISPLAY_ORDER}
                    onChange={(e) => setForm({ ...form, DISPLAY_ORDER: Number(e.target.value) })}
                    className="w-full rounded-lg border border-[#d9ceb4] bg-white px-3 py-2 font-mono text-sm text-slate-900"
                  />
                  {(() => {
                    const colliding = db.SUBJECTS.find(
                      (s) => s.DISPLAY_ORDER === Number(form.DISPLAY_ORDER) && s.SUBJECT_ID !== form.SUBJECT_ID
                    );
                    if (!colliding) return null;
                    return (
                      <p className="mt-1 text-[11px] font-medium text-amber-700">
                        No. {form.DISPLAY_ORDER} sudah dipakai &ldquo;{formatSubjectName(colliding.SUBJECT_NAME)}&rdquo;; nomor tersebut &amp; di bawahnya akan otomatis bergeser turun.
                      </p>
                    );
                  })()}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Nama Mata Pelajaran (Indonesia) *
                </label>
                <input
                  required
                  value={form.SUBJECT_NAME}
                  onChange={(e) => setForm({ ...form, SUBJECT_NAME: e.target.value })}
                  onBlur={() =>
                    setForm((prev) => ({
                      ...prev,
                      SUBJECT_NAME: formatSubjectName(prev.SUBJECT_NAME),
                    }))
                  }
                  className="w-full rounded-lg border border-[#d9ceb4] bg-white px-3 py-2 text-sm text-slate-900"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Nama Mata Pelajaran (Bahasa Arab) *
                </label>
                <input
                  required
                  dir="rtl"
                  value={form.SUBJECT_NAME_ARAB}
                  onChange={(e) => setForm({ ...form, SUBJECT_NAME_ARAB: e.target.value })}
                  className="font-arabic w-full rounded-lg border border-[#d9ceb4] bg-white px-3 py-2 text-lg text-slate-900"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Kelompok</label>
                <input
                  value={form.GROUP_NAME}
                  onChange={(e) => setForm({ ...form, GROUP_NAME: e.target.value })}
                  className="w-full rounded-lg border border-[#d9ceb4] bg-white px-3 py-2 text-sm text-slate-900"
                />
              </div>

              <label className="flex items-center gap-2 text-sm text-slate-800">
                <input
                  type="checkbox"
                  checked={form.ACTIVE}
                  onChange={(e) => setForm({ ...form, ACTIVE: e.target.checked })}
                  className="h-4 w-4 accent-[#064e3b]"
                />
                <span>Mata Pelajaran Aktif</span>
              </label>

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
        title="Hapus Mata Pelajaran"
        message={`Hapus mata pelajaran "${deleteTarget?.SUBJECT_NAME}"? Nilai siswa terkait mapel ini juga akan dihapus.`}
        confirmLabel="Hapus"
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
