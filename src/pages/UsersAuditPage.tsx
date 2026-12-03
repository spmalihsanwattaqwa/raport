import React, { useMemo, useState } from 'react';
import { Plus, Search, Trash2, X } from 'lucide-react';
import { ConfirmModal } from '../components/ConfirmModal';
import { DynamicTabs } from '../components/DynamicTabs';
import { SortableTh } from '../components/SortableTh';
import { TabContentReveal } from '../components/TabContentReveal';
import type { ERaporDatabase, PublicUser, UserRole } from '../types';
import { apiFetch } from '../utils/api';
import { formatDateTimeDDMMYYYY } from '../utils/date';
import { SortState, sortRows, toggleSort } from '../utils/sort';

type UserSortKey = 'name' | 'email' | 'role' | 'active';
type AuditSortKey = 'timestamp' | 'username' | 'role' | 'action' | 'detail';

interface UsersAuditPageProps {
  db: Omit<ERaporDatabase, 'initialized'>;
  currentUser: PublicUser;
  onRefresh: () => Promise<void>;
  onToast: (type: 'success' | 'error' | 'info', msg: string) => void;
}

export const UsersAuditPage: React.FC<UsersAuditPageProps> = ({
  db,
  currentUser,
  onRefresh,
  onToast,
}) => {
  const [tab, setTab] = useState<'users' | 'audit'>('users');
  const [modalOpen, setModalOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<PublicUser | null>(null);
  const [logSearch, setLogSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [userSort, setUserSort] = useState<SortState<UserSortKey>>({
    key: 'name',
    direction: 'asc',
  });
  const [auditSort, setAuditSort] = useState<SortState<AuditSortKey>>({
    key: 'timestamp',
    direction: 'desc',
  });

  const [form, setForm] = useState<{
    USER_ID?: string;
    NAME: string;
    EMAIL: string;
    USERNAME: string;
    ROLE: UserRole;
    SCHOOL_LEVEL: string;
    ACTIVE: boolean;
  }>({
    NAME: '',
    EMAIL: '',
    USERNAME: '',
    ROLE: 'GURU',
    SCHOOL_LEVEL: db.SETTINGS.SCHOOL_LEVEL,
    ACTIVE: true,
  });

  const openAdd = () => {
    setForm({
      NAME: '',
      EMAIL: '',
      USERNAME: '',
      ROLE: 'GURU',
      SCHOOL_LEVEL: db.SETTINGS.SCHOOL_LEVEL,
      ACTIVE: true,
    });
    setModalOpen(true);
  };

  const openEdit = (u: PublicUser) => {
    setForm({
      USER_ID: u.USER_ID,
      NAME: u.NAME,
      EMAIL: u.EMAIL.endsWith('@akses-password.local') ? '' : u.EMAIL,
      USERNAME: u.USERNAME,
      ROLE: u.ROLE,
      SCHOOL_LEVEL: u.SCHOOL_LEVEL,
      ACTIVE: u.ACTIVE,
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch('/api/users', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      await onRefresh();
      setModalOpen(false);
      onToast('success', 'Data akses pengguna berhasil disimpan.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal menyimpan pengguna');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await apiFetch(`/api/users/${deleteTarget.USER_ID}`, { method: 'DELETE' });
      await onRefresh();
      onToast('success', `Akun ${deleteTarget.EMAIL} dihapus.`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal menghapus akun');
    } finally {
      setDeleteTarget(null);
    }
  };

  const sortedUsers = useMemo(
    () =>
      sortRows(db.USERS, userSort, {
        name: (u) => u.NAME,
        email: (u) => u.EMAIL,
        role: (u) => u.ROLE,
        active: (u) => (u.ACTIVE ? 1 : 0),
      }),
    [db.USERS, userSort]
  );

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    const filtered = db.AUDIT_LOGS.filter((l) =>
      q ? `${l.USERNAME} ${l.ACTION} ${l.DETAIL} ${l.ROLE}`.toLowerCase().includes(q) : true
    );
    return sortRows(filtered, auditSort, {
      timestamp: (l) => (l.TIMESTAMP ? new Date(l.TIMESTAMP).getTime() || l.TIMESTAMP : ''),
      username: (l) => l.USERNAME,
      role: (l) => l.ROLE,
      action: (l) => l.ACTION,
      detail: (l) => l.DETAIL,
    });
  }, [db.AUDIT_LOGS, logSearch, auditSort]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <DynamicTabs
          layoutId="users-audit-tabs"
          value={tab}
          onChange={setTab}
          tabs={[
            { id: 'users', label: `Pengguna Multi-Role (${db.USERS.length})` },
            { id: 'audit', label: `Audit Log (${db.AUDIT_LOGS.length})` },
          ]}
        />

        {tab === 'users' && (
          <button
            type="button"
            onClick={openAdd}
            className="inline-flex items-center gap-1.5 rounded-lg bg-purple-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-purple-700"
          >
            <Plus className="h-4 w-4" />
            <span>Tambah Pengguna</span>
          </button>
        )}
      </div>

      <TabContentReveal activeKey={tab}>
      {tab === 'users' && (
        <div className="space-y-3">
          <div className="rounded-xl border border-[#d4af37]/40 bg-[#fdfaf3] px-4 py-3 text-xs leading-relaxed text-slate-700">
            <div>
              • <strong>ADMIN</strong> dan <strong>KEPALA_SEKOLAH</strong> wajib login menggunakan <strong>Email Google aktif</strong> yang terdaftar di tabel ini.
            </div>
            <div className="mt-1">
              • <strong>GURU</strong> dan <strong>WALI_KELAS</strong> dapat login menggunakan tab <strong>Password Staf</strong> dengan password{' '}
              <code className="rounded bg-[#f6f2e8] px-1.5 py-0.5 font-mono font-bold text-[#064e3b]">gurualwa</code> (Guru) atau{' '}
              <code className="rounded bg-[#f6f2e8] px-1.5 py-0.5 font-mono font-bold text-[#064e3b]">walialwa</code> (Wali Kelas), atau menggunakan Email Google opsional.
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl border border-[#e6dcc6] bg-[#fdfaf3]">
            <div className="max-h-[70vh] overflow-auto">
              <table className="w-full text-left text-sm">
                <thead className="sticky top-0 z-20 bg-[#064e3b] text-white">
                  <tr className="border-b border-[#042f24] bg-[#064e3b] text-xs font-semibold text-white">
                    <SortableTh
                      label="Nama"
                      sortKey="name"
                      sort={userSort}
                      onSort={(k, d) => setUserSort((p) => toggleSort(p, k, d))}
                      className="px-4 py-3"
                    />
                    <SortableTh
                      label="Email / Metode Masuk"
                      sortKey="email"
                      sort={userSort}
                      onSort={(k, d) => setUserSort((p) => toggleSort(p, k, d))}
                      className="px-4 py-3"
                    />
                    <SortableTh
                      label="Role"
                      sortKey="role"
                      sort={userSort}
                      onSort={(k, d) => setUserSort((p) => toggleSort(p, k, d))}
                      className="px-4 py-3"
                    />
                    <SortableTh
                      label="Status"
                      sortKey="active"
                      sort={userSort}
                      onSort={(k, d) => setUserSort((p) => toggleSort(p, k, d))}
                      defaultDir="desc"
                      className="px-4 py-3"
                    />
                    <th className="px-4 py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e6dcc6]/70">
                  {sortedUsers.map((u) => {
                    const isPasswordOnly = u.EMAIL.endsWith('@akses-password.local');
                    return (
                    <tr key={u.USER_ID} className="hover:bg-[#f6f2e8]/60">
                      <td className="px-4 py-3 font-semibold text-slate-900">
                        <div>{u.NAME}</div>
                        <div className="font-mono text-xs font-normal text-slate-500">
                          {u.USERNAME || '-'}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs font-bold text-slate-800">
                        {isPasswordOnly ? (
                          <span className="font-sans text-xs font-semibold text-amber-800">
                            Login Password ({u.ROLE === 'GURU' ? 'gurualwa' : 'walialwa'})
                          </span>
                        ) : (
                          u.EMAIL
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-[#064e3b]">
                        {u.ROLE}
                      </td>
                      <td className="px-4 py-3 text-xs font-semibold">
                        <span className={u.ACTIVE ? 'text-[#064e3b]' : 'text-red-700'}>
                          {u.ACTIVE ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEdit(u)}
                            className="rounded-lg border border-[#d9ceb4] bg-white px-2.5 py-1 text-xs font-semibold text-[#064e3b] hover:bg-emerald-50"
                          >
                            Edit Akses
                          </button>
                          {u.USER_ID !== currentUser.USER_ID && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(u)}
                              className="rounded-lg border border-red-200 bg-white p-1.5 text-red-700 hover:bg-red-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'audit' && (
        <div className="space-y-3 rounded-2xl border border-[#e6dcc6] bg-[#fdfaf3] p-4">
          <div className="relative max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              value={logSearch}
              onChange={(e) => setLogSearch(e.target.value)}
              placeholder="Cari aktivitas / username..."
              className="w-full rounded-lg border border-[#d9ceb4] bg-white py-2 pl-9 pr-3 text-sm text-slate-900"
            />
          </div>

          <div className="max-h-[70vh] overflow-auto rounded-xl border border-[#e6dcc6] bg-white">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 z-20 bg-[#064e3b] text-white">
                <tr className="border-b border-[#042f24] bg-[#064e3b] font-semibold text-white">
                  <SortableTh
                    label="Waktu"
                    sortKey="timestamp"
                    sort={auditSort}
                    onSort={(k, d) => setAuditSort((p) => toggleSort(p, k, d))}
                    defaultDir="desc"
                    className="px-3 py-2.5"
                  />
                  <SortableTh
                    label="Pengguna"
                    sortKey="username"
                    sort={auditSort}
                    onSort={(k, d) => setAuditSort((p) => toggleSort(p, k, d))}
                    className="px-3 py-2.5"
                  />
                  <SortableTh
                    label="Role"
                    sortKey="role"
                    sort={auditSort}
                    onSort={(k, d) => setAuditSort((p) => toggleSort(p, k, d))}
                    className="px-3 py-2.5"
                  />
                  <SortableTh
                    label="Aksi"
                    sortKey="action"
                    sort={auditSort}
                    onSort={(k, d) => setAuditSort((p) => toggleSort(p, k, d))}
                    className="px-3 py-2.5"
                  />
                  <SortableTh
                    label="Detail Aktivitas"
                    sortKey="detail"
                    sort={auditSort}
                    onSort={(k, d) => setAuditSort((p) => toggleSort(p, k, d))}
                    className="px-3 py-2.5"
                  />
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e6dcc6]/70">
                {filteredLogs.map((l) => (
                  <tr key={l.LOG_ID} className="hover:bg-[#f6f2e8]/60">
                    <td className="px-3 py-2 font-mono text-slate-600 tabular-nums">
                      {formatDateTimeDDMMYYYY(l.TIMESTAMP)}
                    </td>
                    <td className="px-3 py-2 font-mono font-semibold text-slate-900">
                      {l.USERNAME}
                    </td>
                    <td className="px-3 py-2 font-mono text-[#064e3b]">{l.ROLE}</td>
                    <td className="px-3 py-2 font-mono font-bold text-slate-800">{l.ACTION}</td>
                    <td className="px-3 py-2 text-slate-700">{l.DETAIL}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      </TabContentReveal>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-[#e6dcc6] bg-[#fdfaf3] p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {form.USER_ID ? 'Edit Akses Pengguna' : 'Tambah Pengguna'}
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
                <label className="mb-1 block text-xs font-semibold text-slate-700">Role</label>
                <select
                  value={form.ROLE}
                  onChange={(e) => setForm({ ...form, ROLE: e.target.value as UserRole })}
                  className="w-full rounded-lg border border-[#d9ceb4] bg-white px-3 py-2 text-sm font-semibold text-slate-900"
                >
                  <option value="ADMIN">ADMIN (Wajib Email Google Aktif)</option>
                  <option value="KEPALA_SEKOLAH">KEPALA_SEKOLAH (Wajib Email Google Aktif)</option>
                  <option value="WALI_KELAS">WALI_KELAS (Bisa Password: walialwa)</option>
                  <option value="GURU">GURU (Bisa Password: gurualwa)</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Nama Lengkap *
                </label>
                <input
                  required
                  value={form.NAME}
                  onChange={(e) => setForm({ ...form, NAME: e.target.value })}
                  className="w-full rounded-lg border border-[#d9ceb4] bg-white px-3 py-2 text-sm text-slate-900"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  {form.ROLE === 'ADMIN' || form.ROLE === 'KEPALA_SEKOLAH'
                    ? 'Email Google Aktif (Wajib untuk Login) *'
                    : 'Email Google (Opsional — dapat masuk via Password)'}
                </label>
                <input
                  required={form.ROLE === 'ADMIN' || form.ROLE === 'KEPALA_SEKOLAH'}
                  type="email"
                  value={form.EMAIL}
                  onChange={(e) => setForm({ ...form, EMAIL: e.target.value })}
                  placeholder={
                    form.ROLE === 'ADMIN' || form.ROLE === 'KEPALA_SEKOLAH'
                      ? 'nama@gmail.com'
                      : 'Opsional: nama@gmail.com'
                  }
                  className="w-full rounded-lg border border-[#d9ceb4] bg-white px-3 py-2 font-mono text-sm text-slate-900"
                />
                {(form.ROLE === 'GURU' || form.ROLE === 'WALI_KELAS') && (
                  <p className="mt-1 text-[11px] text-slate-500">
                    Jika dikosongkan, {form.ROLE === 'GURU' ? 'Guru' : 'Wali Kelas'} tetap dapat masuk di tab <strong>Password Staf</strong> dengan password{' '}
                    <code className="font-mono font-bold text-[#064e3b]">
                      {form.ROLE === 'GURU' ? 'gurualwa' : 'walialwa'}
                    </code>.
                  </p>
                )}
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Kode / Nama Panggilan (Opsional)
                </label>
                <input
                  value={form.USERNAME}
                  onChange={(e) => setForm({ ...form, USERNAME: e.target.value })}
                  placeholder="ustadz_ahmad"
                  className="w-full rounded-lg border border-[#d9ceb4] bg-white px-3 py-2 font-mono text-sm text-slate-900"
                />
              </div>
              <label className="flex items-center gap-2 text-sm text-slate-800">
                <input
                  type="checkbox"
                  checked={form.ACTIVE}
                  onChange={(e) => setForm({ ...form, ACTIVE: e.target.checked })}
                  className="h-4 w-4 accent-[#064e3b]"
                />
                <span>Akun Aktif</span>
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
        title="Hapus Pengguna"
        message={`Hapus akses akun "${deleteTarget?.EMAIL}" (${deleteTarget?.ROLE})?`}
        confirmLabel="Hapus"
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
