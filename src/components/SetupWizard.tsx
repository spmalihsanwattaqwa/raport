import React, { useState } from 'react';
import {
  BookOpenCheck,
  CheckCircle2,
  CloudDownload,
  LogOut,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { signOutGoogle } from '../firebase';
import type { PublicUser, SchoolLevel } from '../types';
import {
  apiFetch,
  getSheetsSyncBackup,
  saveSheetsSyncBackup,
} from '../utils/api';
import { formatDateTimeDDMMYYYY } from '../utils/date';

interface SetupWizardProps {
  currentUser: PublicUser;
  onComplete: (user: PublicUser) => Promise<void> | void;
  onToast: (type: 'success' | 'error' | 'info', msg: string) => void;
}

interface SheetsPreviewResult {
  ok: boolean;
  sheetName: string;
  schoolName: string;
  activeYear: string;
  lastSync: string;
  suggestedAdminName: string;
  suggestedAdminUsername: string;
  counts: {
    academicYears: number;
    classes: number;
    students: number;
    subjects: number;
    scores: number;
  };
}

export const SetupWizard: React.FC<SetupWizardProps> = ({ currentUser, onComplete, onToast }) => {
  const initialBackup = getSheetsSyncBackup();
  const [mode, setMode] = useState<'new' | 'restore'>(initialBackup ? 'restore' : 'new');

  // Setup Baru state
  const [schoolName, setSchoolName] = useState('المدرسة الدينية الوسطى دار السلام');
  const [schoolLevel, setSchoolLevel] = useState<SchoolLevel>('WUSTHA');
  const [npsn, setNpsn] = useState('69901234');
  const [schoolAddress, setSchoolAddress] = useState('Jl. Pesantren Raya No. 1');
  const [city, setCity] = useState('Banyumas');
  const [sheikhName, setSheikhName] = useState('K.H. Ahmad Muhaimin');
  const [principalName, setPrincipalName] = useState('Ust. H. Abdul Malik, M.Pd.I');
  const [principalNip, setPrincipalNip] = useState('198204122009011005');
  const [activeYear, setActiveYear] = useState('2026/2027');
  const [adminName, setAdminName] = useState(currentUser.NAME || 'Administrator Utama');
  const [createSampleData, setCreateSampleData] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  // Restore dari Google Sheets state
  const [webhookUrl, setWebhookUrl] = useState(initialBackup?.webhookUrl || '');
  const [syncKey, setSyncKey] = useState(initialBackup?.syncKey || '');
  const [restoreAutoSync, setRestoreAutoSync] = useState(initialBackup ? initialBackup.autoSync : true);
  const [restoreAdminName, setRestoreAdminName] = useState(currentUser.NAME || 'Administrator Utama');
  const [previewing, setPreviewing] = useState(false);
  const [previewData, setPreviewData] = useState<SheetsPreviewResult | null>(null);

  const handleSubmitNew = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await apiFetch<{ user: PublicUser }>('/api/setup', {
        method: 'POST',
        body: JSON.stringify({
          schoolName,
          schoolLevel,
          npsn,
          schoolAddress,
          city,
          sheikhName,
          principalName,
          principalNip,
          activeYear,
          adminName: adminName.trim(),
          createSampleData,
        }),
      });
      onToast('success', 'Inisialisasi database cloud Firebase berhasil.');
      await onComplete(res.user);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal menyimpan setup awal');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePreviewSheets = async () => {
    if (!webhookUrl.trim()) {
      onToast('error', 'Masukkan URL Web App Google Apps Script terlebih dahulu.');
      return;
    }
    setPreviewing(true);
    setPreviewData(null);
    try {
      const res = await apiFetch<SheetsPreviewResult>('/api/setup/preview-sheets', {
        method: 'POST',
        body: JSON.stringify({
          webhookUrl: webhookUrl.trim(),
          syncKey: syncKey.trim(),
        }),
      });
      setPreviewData(res);
      if (res.suggestedAdminName) setRestoreAdminName(res.suggestedAdminName);
      onToast('success', `Koneksi berhasil (${res.sheetName || 'Spreadsheet'}).`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal memeriksa koneksi Google Sheets');
    } finally {
      setPreviewing(false);
    }
  };

  const handleSubmitRestore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!webhookUrl.trim()) {
      onToast('error', 'URL Web App Google Apps Script wajib diisi.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch<{
        user: PublicUser;
        counts?: { classes: number; students: number; subjects: number; scores: number };
      }>('/api/setup/restore-sheets', {
        method: 'POST',
        body: JSON.stringify({
          webhookUrl: webhookUrl.trim(),
          syncKey: syncKey.trim(),
          adminName: restoreAdminName.trim(),
          autoSync: restoreAutoSync,
        }),
      });
      saveSheetsSyncBackup({
        schoolName: previewData?.schoolName || '',
        webhookUrl: webhookUrl.trim(),
        syncKey: syncKey.trim(),
        autoSync: restoreAutoSync,
      });
      const c = res.counts;
      onToast(
        'success',
        c
          ? `Database dipulihkan ke Firebase (${c.students} siswa, ${c.classes} kelas, ${c.scores} nilai).`
          : 'Database berhasil dipulihkan dari Google Sheets ke Firebase.'
      );
      await onComplete(res.user);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal memulihkan database dari Google Sheets');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f6f2e8] px-4 py-8 md:py-12">
      <div className="mx-auto max-w-4xl overflow-hidden rounded-2xl border border-[#e6dcc6] bg-[#fdfaf3] shadow-xl">
        <div
          className="border-b border-[#d4af37]/40 px-6 py-6 text-white md:px-8"
          style={{ background: 'linear-gradient(135deg, #064e3b 0%, #042f24 100%)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-[#d4af37]/50 bg-white/10 text-[#eab308]">
                <BookOpenCheck className="h-6 w-6" />
              </div>
              <div>
                <p className="font-arabic text-xl font-bold text-[#eab308]" dir="rtl">
                  إعداد نظام كشف الدرجات الإلكتروني
                </p>
                <h1 className="text-xl font-bold tracking-tight">Setup Awal Cloud Firebase</h1>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <span className="font-mono text-xs text-emerald-100/90">{currentUser.EMAIL}</span>
              <button
                type="button"
                onClick={() => void signOutGoogle()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/25 bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/20"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Ganti Akun</span>
              </button>
            </div>
          </div>

          <div className="mt-5 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setMode('new')}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-all ${
                mode === 'new'
                  ? 'bg-[#eab308] text-[#042f24] shadow-sm'
                  : 'border border-white/20 bg-white/10 text-emerald-50 hover:bg-white/20'
              }`}
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>Setup Lembaga Baru</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('restore')}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-all ${
                mode === 'restore'
                  ? 'bg-[#eab308] text-[#042f24] shadow-sm'
                  : 'border border-white/20 bg-white/10 text-emerald-50 hover:bg-white/20'
              }`}
            >
              <CloudDownload className="h-4 w-4" />
              <span>Pulihkan dari Google Sheets</span>
            </button>
          </div>
        </div>

        {mode === 'restore' ? (
          <form onSubmit={handleSubmitRestore} className="space-y-6 p-6 md:p-8">
            <div className="rounded-xl border border-[#d4af37]/40 bg-[#f6f2e8]/90 p-4 text-xs leading-relaxed text-slate-700">
              <p className="font-bold text-[#064e3b]">
                Pulihkan Seluruh Data dari Google Spreadsheet ke Firebase Firestore
              </p>
              <p className="mt-1">
                Data akan langsung disimpan permanen di database cloud Firebase sehingga tidak akan hilang saat sesi berakhir atau server dimulai ulang.
              </p>
              {initialBackup?.webhookUrl && (
                <p className="mt-2 font-semibold text-emerald-800">
                  URL Webhook Google Sheets dari sesi sebelumnya terdeteksi otomatis di browser ini.
                </p>
              )}
            </div>

            <section className="space-y-4">
              <h2 className="border-b border-[#e6dcc6] pb-2 text-sm font-bold uppercase tracking-wider text-[#064e3b]">
                1. Koneksi Google Apps Script Webhook
              </h2>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    URL Web App Google Apps Script *
                  </label>
                  <input
                    required
                    value={webhookUrl}
                    onChange={(e) => {
                      setWebhookUrl(e.target.value);
                      setPreviewData(null);
                    }}
                    placeholder="https://script.google.com/macros/s/.../exec"
                    className="w-full rounded-lg border border-[#d9ceb4] bg-white px-3.5 py-2 font-mono text-xs text-slate-900 focus:border-[#064e3b] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Sync Key Pengaman (Opsional)
                  </label>
                  <input
                    value={syncKey}
                    onChange={(e) => {
                      setSyncKey(e.target.value);
                      setPreviewData(null);
                    }}
                    placeholder="Kosongkan jika SYNC_SECRET kosong"
                    className="w-full rounded-lg border border-[#d9ceb4] bg-white px-3.5 py-2 font-mono text-xs text-slate-900 focus:border-[#064e3b] focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={previewing || !webhookUrl.trim()}
                  onClick={handlePreviewSheets}
                  className="inline-flex items-center gap-2 rounded-lg border border-[#064e3b] bg-white px-4 py-2 text-xs font-semibold text-[#064e3b] hover:bg-emerald-50 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${previewing ? 'animate-spin' : ''}`} />
                  <span>{previewing ? 'Memeriksa Spreadsheet...' : 'Cek Koneksi & Pratinjau Data'}</span>
                </button>
              </div>

              {previewData && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-xs text-slate-800">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold text-[#064e3b]">
                        Spreadsheet Terhubung: {previewData.sheetName || 'Google Sheets'}
                      </p>
                      {previewData.schoolName && (
                        <p className="font-arabic mt-0.5 text-base font-bold text-slate-900" dir="rtl">
                          {previewData.schoolName}
                        </p>
                      )}
                    </div>
                    <div className="text-right font-mono text-[11px] text-slate-600">
                      <p>TA Aktif: {previewData.activeYear}</p>
                      {previewData.lastSync && (
                        <p>Sync Terakhir: {formatDateTimeDDMMYYYY(previewData.lastSync)}</p>
                      )}
                    </div>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
                    <div className="rounded-lg border border-emerald-200 bg-white px-3 py-2 text-center">
                      <p className="font-mono text-base font-bold text-[#064e3b]">
                        {previewData.counts.academicYears}
                      </p>
                      <p className="text-[11px] text-slate-600">Tahun Ajaran</p>
                    </div>
                    <div className="rounded-lg border border-emerald-200 bg-white px-3 py-2 text-center">
                      <p className="font-mono text-base font-bold text-[#064e3b]">
                        {previewData.counts.classes}
                      </p>
                      <p className="text-[11px] text-slate-600">Kelas</p>
                    </div>
                    <div className="rounded-lg border border-emerald-200 bg-white px-3 py-2 text-center">
                      <p className="font-mono text-base font-bold text-[#064e3b]">
                        {previewData.counts.students}
                      </p>
                      <p className="text-[11px] text-slate-600">Siswa</p>
                    </div>
                    <div className="rounded-lg border border-emerald-200 bg-white px-3 py-2 text-center">
                      <p className="font-mono text-base font-bold text-[#064e3b]">
                        {previewData.counts.subjects}
                      </p>
                      <p className="text-[11px] text-slate-600">Mapel</p>
                    </div>
                    <div className="rounded-lg border border-emerald-200 bg-white px-3 py-2 text-center">
                      <p className="font-mono text-base font-bold text-[#064e3b]">
                        {previewData.counts.scores}
                      </p>
                      <p className="text-[11px] text-slate-600">Data Nilai</p>
                    </div>
                  </div>
                </div>
              )}
            </section>

            <section>
              <h2 className="mb-4 border-b border-[#e6dcc6] pb-2 text-sm font-bold uppercase tracking-wider text-[#064e3b]">
                2. Profil Administrator Utama (Google Sign-In)
              </h2>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Nama Lengkap Admin *
                  </label>
                  <input
                    required
                    value={restoreAdminName}
                    onChange={(e) => setRestoreAdminName(e.target.value)}
                    className="w-full rounded-lg border border-[#d9ceb4] bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#064e3b] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Email Google Admin Terverifikasi
                  </label>
                  <input
                    disabled
                    value={currentUser.EMAIL}
                    className="w-full rounded-lg border border-[#d9ceb4] bg-slate-100 px-3 py-2 font-mono text-xs text-slate-700"
                  />
                </div>
              </div>

              <div className="mt-4 rounded-xl border border-[#e6dcc6] bg-[#f6f2e8]/80 p-4 text-xs text-slate-700">
                <div className="flex items-center gap-2 font-semibold text-[#064e3b]">
                  <ShieldCheck className="h-4 w-4" />
                  <span>Akses Multi-Role via Email Google:</span>
                </div>
                <p className="mt-1.5 leading-relaxed">
                  Setelah pemulihan selesai, Anda dapat mendaftarkan email Google Wali Kelas, Guru, dan Kepala Sekolah di menu <strong>Pengguna</strong> agar mereka dapat login langsung dengan akun Google masing-masing.
                </p>
              </div>
            </section>

            <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-[#e6dcc6] bg-white p-4 text-sm font-medium text-slate-800">
              <input
                type="checkbox"
                checked={restoreAutoSync}
                onChange={(e) => setRestoreAutoSync(e.target.checked)}
                className="h-4 w-4 accent-[#064e3b]"
              />
              <span>Aktifkan Auto-Sync Otomatis ke Google Sheets setelah database dipulihkan</span>
            </label>

            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-2 rounded-xl px-6 py-3 text-sm font-bold text-[#042f24] shadow-md transition-all hover:brightness-105 disabled:opacity-60"
                style={{ background: 'linear-gradient(135deg, #c89b2b 0%, #dfb547 100%)' }}
              >
                <CloudDownload className="h-4 w-4" />
                {submitting ? 'Memulihkan ke Firebase...' : 'Pulihkan Database & Masuk Aplikasi'}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleSubmitNew} className="space-y-7 p-6 md:p-8">
            <section>
              <h2 className="mb-4 border-b border-[#e6dcc6] pb-2 text-sm font-bold uppercase tracking-wider text-[#064e3b]">
                1. Identitas Lembaga &amp; Pimpinan
              </h2>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="md:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Nama Sekolah / Pesantren (Bahasa Arab) *
                  </label>
                  <input
                    required
                    dir="rtl"
                    value={schoolName}
                    onChange={(e) => setSchoolName(e.target.value)}
                    className="font-arabic w-full rounded-lg border border-[#d9ceb4] bg-white px-3.5 py-2.5 text-lg text-slate-900 focus:border-[#064e3b] focus:outline-none"
                    placeholder="المدرسة الدينية الوسطى..."
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Jenjang Utama *
                  </label>
                  <select
                    value={schoolLevel}
                    onChange={(e) => setSchoolLevel(e.target.value as SchoolLevel)}
                    className="w-full rounded-lg border border-[#d9ceb4] bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#064e3b] focus:outline-none"
                  >
                    <option value="WUSTHA">WUSTHA (MTs / SMP)</option>
                    <option value="ULYA">ULYA (MA / SMA)</option>
                    <option value="'ALY">&apos;ALY (Ma&apos;had Aly)</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    NPSN / NSPP
                  </label>
                  <input
                    value={npsn}
                    onChange={(e) => setNpsn(e.target.value)}
                    className="w-full rounded-lg border border-[#d9ceb4] bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-[#064e3b] focus:outline-none"
                  />
                </div>

                <div className="md:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Alamat Lengkap Lembaga
                  </label>
                  <input
                    value={schoolAddress}
                    onChange={(e) => setSchoolAddress(e.target.value)}
                    className="w-full rounded-lg border border-[#d9ceb4] bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#064e3b] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Nama Pengasuh / Syeikh Ma&apos;had *
                  </label>
                  <input
                    required
                    value={sheikhName}
                    onChange={(e) => setSheikhName(e.target.value)}
                    className="w-full rounded-lg border border-[#d9ceb4] bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#064e3b] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Kota / Kabupaten (untuk Tanggal Rapor) *
                  </label>
                  <input
                    required
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full rounded-lg border border-[#d9ceb4] bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#064e3b] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Nama Kepala Sekolah / Mudir Muadalah *
                  </label>
                  <input
                    required
                    value={principalName}
                    onChange={(e) => setPrincipalName(e.target.value)}
                    className="w-full rounded-lg border border-[#d9ceb4] bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#064e3b] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    NIP Kepala Sekolah
                  </label>
                  <input
                    value={principalNip}
                    onChange={(e) => setPrincipalNip(e.target.value)}
                    className="w-full rounded-lg border border-[#d9ceb4] bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-[#064e3b] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Tahun Ajaran Aktif *
                  </label>
                  <input
                    required
                    value={activeYear}
                    onChange={(e) => setActiveYear(e.target.value)}
                    placeholder="2026/2027"
                    className="w-full rounded-lg border border-[#d9ceb4] bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-[#064e3b] focus:outline-none"
                  />
                </div>
              </div>
            </section>

            <section>
              <h2 className="mb-4 border-b border-[#e6dcc6] pb-2 text-sm font-bold uppercase tracking-wider text-[#064e3b]">
                2. Profil Administrator Utama
              </h2>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Nama Lengkap Admin *
                  </label>
                  <input
                    required
                    value={adminName}
                    onChange={(e) => setAdminName(e.target.value)}
                    className="w-full rounded-lg border border-[#d9ceb4] bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#064e3b] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Akun Google Admin
                  </label>
                  <input
                    disabled
                    value={currentUser.EMAIL}
                    className="w-full rounded-lg border border-[#d9ceb4] bg-slate-100 px-3 py-2 font-mono text-xs text-slate-700"
                  />
                </div>
              </div>

              <div className="mt-4 rounded-xl border border-[#e6dcc6] bg-[#f6f2e8]/80 p-4 text-xs text-slate-700">
                <div className="flex items-center gap-2 font-semibold text-[#064e3b]">
                  <ShieldCheck className="h-4 w-4" />
                  <span>Otentikasi Google &amp; Multi-Role Cloud:</span>
                </div>
                <p className="mt-1.5 leading-relaxed">
                  Setelah setup selesai, Admin dapat menambahkan alamat email Google untuk akun <strong>Wali Kelas</strong>, <strong>Guru</strong>, dan <strong>Kepala Sekolah</strong> di menu Pengguna.
                </p>
              </div>
            </section>

            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-[#e6dcc6] bg-white p-4">
              <input
                type="checkbox"
                checked={createSampleData}
                onChange={(e) => setCreateSampleData(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-[#064e3b]"
              />
              <div>
                <span className="text-sm font-semibold text-slate-900">
                  Buat 3 Data Siswa Sampel, Kelas, Mapel &amp; Nilai Awal
                </span>
                <p className="mt-0.5 text-xs text-slate-600">
                  Disarankan untuk mencoba fitur cetak rapor Bahasa Arab, statistik wilayah NIK, dan rekapitulasi secara langsung.
                </p>
              </div>
            </label>

            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-2 rounded-xl px-6 py-3 text-sm font-bold text-[#042f24] shadow-md transition-all hover:brightness-105 disabled:opacity-60"
                style={{ background: 'linear-gradient(135deg, #c89b2b 0%, #dfb547 100%)' }}
              >
                <CheckCircle2 className="h-4 w-4" />
                {submitting ? 'Menyimpan ke Firebase...' : 'Selesaikan Setup & Masuk Aplikasi'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
