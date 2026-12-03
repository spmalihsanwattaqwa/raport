import React, { useState } from 'react';
import {
  AlertCircle,
  BookOpenCheck,
  Cloud,
  Eye,
  EyeOff,
  KeyRound,
  LogIn,
  LogOut,
} from 'lucide-react';
import {
  FIREBASE_PROJECT_ID,
  signInWithGoogle,
  signInWithStaffPassword,
  signOutGoogle,
} from '../firebase';

import { useTheme } from '../context/ThemeContext';
import { DynamicTabs } from './DynamicTabs';
import { SpotlightCard } from './SpotlightCard';
import { MotionSpeedButton } from './MotionSpeedButton';
import { ScanlineSpeedButton } from './ScanlineSpeedButton';
import { TabContentReveal } from './TabContentReveal';
import { ThemeSwitcher } from './ThemeSwitcher';

export interface LoginSyncInfo {
  ok?: boolean;
  synced?: boolean;
  action?: 'push' | 'pull' | 'verified' | 'skipped';
  updated?: boolean;
  sheetName?: string;
  error?: string;
}

interface LoginPageProps {
  schoolName: string;
  activeYear: string;
  unauthorizedEmail?: string;
  unauthorizedReason?: string;
  onToast: (type: 'success' | 'error' | 'info', msg: string) => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({
  schoolName,
  activeYear,
  unauthorizedEmail,
  unauthorizedReason,
  onToast,
}) => {
  const { theme } = useTheme();
  const [loginMode, setLoginMode] = useState<'google' | 'password'>('google');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [passwordConfigNotice, setPasswordConfigNotice] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleGoogleSignIn = async () => {
    setLoading(true);
    setPasswordConfigNotice(false);
    try {
      await signInWithGoogle();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal masuk dengan Google';
      if (!msg.includes('popup-closed-by-user')) {
        onToast('error', msg);
      }
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.trim()) {
      onToast('error', 'Masukkan password Guru atau Wali Kelas.');
      return;
    }
    setLoading(true);
    setPasswordConfigNotice(false);
    try {
      await signInWithStaffPassword(password);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal masuk dengan password';
      if (msg.includes('operation-not-allowed')) {
        setPasswordConfigNotice(true);
        onToast(
          'error',
          'Login Email/Password belum diaktifkan oleh Admin di Firebase Console.'
        );
      } else {
        onToast('error', msg);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSwitchAccount = async () => {
    setLoading(true);
    try {
      await signOutGoogle();
      await signInWithGoogle();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mengganti akun Google';
      if (!msg.includes('popup-closed-by-user')) {
        onToast('error', msg);
      }
    } finally {
      setLoading(false);
    }
  };

  const headerGradient =
    theme === 'midnight-astral'
      ? 'linear-gradient(145deg, #0b1636 0%, #172554 55%, #091229 100%)'
      : theme === 'emerald-cyber'
      ? 'linear-gradient(145deg, #064e3b 0%, #043226 55%, #021a14 100%)'
      : theme === 'emerald-lumina'
      ? 'linear-gradient(145deg, #064E3B 0%, #0F766E 65%, #115E59 100%)'
      : 'linear-gradient(155deg, #064e3b 0%, #042f24 100%)';

  const ambientBg =
    theme === 'midnight-astral'
      ? 'radial-gradient(circle at 22% 18%, rgba(56,189,248,0.28), transparent 48%), radial-gradient(circle at 80% 80%, rgba(99,102,241,0.30), transparent 55%)'
      : theme === 'emerald-cyber'
      ? 'radial-gradient(circle at 22% 18%, rgba(52,211,153,0.26), transparent 48%), radial-gradient(circle at 80% 80%, rgba(45,212,191,0.20), transparent 55%)'
      : theme === 'emerald-lumina'
      ? 'radial-gradient(circle at 22% 18%, rgba(94,234,212,0.32), transparent 48%), radial-gradient(circle at 80% 80%, rgba(212,175,55,0.22), transparent 55%), linear-gradient(135deg, #0D9488 0%, #14B8A6 48%, #0F766E 100%)'
      : 'radial-gradient(circle at 25% 20%, rgba(212,175,55,0.45), transparent 50%), radial-gradient(circle at 80% 80%, rgba(6,78,59,0.35), transparent 55%)';

  return (
    <div
      className={`relative flex min-h-screen items-center justify-center p-4 ${
        theme === 'emerald-lumina' ? 'bg-[#0D9488]' : 'bg-[#f6f2e8]'
      }`}
    >
      <div
        className={`pointer-events-none fixed inset-0 ${
          theme === 'emerald-lumina' ? 'opacity-100' : 'opacity-35'
        }`}
        style={{ background: ambientBg }}
      />

      {/* Top-right Theme Switcher & Speed Controls */}
      <div className="fixed top-4 right-4 z-30 flex items-center gap-1.5">
        <ScanlineSpeedButton />
        <MotionSpeedButton />
        <ThemeSwitcher variant="compact" />
      </div>

      <SpotlightCard
        spotlightSize={480}
        className="relative z-10 w-full max-w-md border-[#e6dcc6] bg-[#fdfaf3] shadow-2xl"
      >
        <div
          className="border-b border-[#d4af37]/40 px-7 py-7 text-center text-white"
          style={{ background: headerGradient }}
        >
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl border border-[#d4af37]/60 bg-white/10 text-[#eab308]">
            <BookOpenCheck className="h-7 w-7" />
          </div>
          {schoolName && (
            <p className="font-arabic text-2xl font-bold leading-relaxed text-[#eab308]" dir="rtl">
              {schoolName}
            </p>
          )}
          <h1 className="mt-1 text-lg font-bold tracking-tight">eRapor Sekolah &amp; Pesantren v2</h1>
          <p className="mt-1 text-xs text-emerald-100/80">
            Tahun Ajaran Aktif: <span className="font-mono font-semibold">{activeYear || '2026/2027'}</span>
          </p>
        </div>

        <div className="space-y-5 p-7">
          {unauthorizedReason ? (
            <>
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs leading-relaxed text-amber-950">
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                  <div>
                    <p className="font-bold">Akses Akun Belum Diizinkan</p>
                    <p className="mt-1">{unauthorizedReason}</p>
                    {unauthorizedEmail && (
                      <p className="mt-1 font-mono text-[11px] text-amber-800">
                        Akun aktif: {unauthorizedEmail}
                      </p>
                    )}
                  </div>
                </div>
              </div>

              <div className="space-y-2.5">
                <button
                  type="button"
                  disabled={loading}
                  onClick={handleSwitchAccount}
                  className="flex w-full items-center justify-center gap-2.5 rounded-xl bg-[#064e3b] py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#042f24] disabled:opacity-60"
                >
                  <LogIn className="h-4 w-4" />
                  <span>{loading ? 'Memproses...' : 'Ganti Akun Google'}</span>
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void signOutGoogle()}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#d9ceb4] bg-white py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Keluar dari Akun Ini</span>
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="flex justify-center">
                <DynamicTabs
                  layoutId="login-mode-tabs"
                  value={loginMode}
                  onChange={(m) => {
                    setLoginMode(m);
                    setPasswordConfigNotice(false);
                  }}
                  className="grid w-full grid-cols-2"
                  tabs={[
                    { id: 'google', label: 'Email Google', icon: <Cloud className="h-3.5 w-3.5" /> },
                    { id: 'password', label: 'Password Staf', icon: <KeyRound className="h-3.5 w-3.5" /> },
                  ]}
                />
              </div>

              <TabContentReveal activeKey={loginMode}>
                {loginMode === 'google' ? (
                  <div className="space-y-4">
                    <div className="rounded-xl border border-[#e6dcc6] bg-[#f6f2e8]/80 p-4 text-xs leading-relaxed text-slate-700">
                      <p className="font-bold text-[#064e3b]">Login Email Google Aktif</p>
                      <p className="mt-1">
                        <strong>Admin</strong> dan <strong>Kepala Sekolah</strong> wajib masuk menggunakan akun Google aktif yang terdaftar di sekolah.
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={loading}
                      onClick={handleGoogleSignIn}
                      className="flex w-full items-center justify-center gap-2.5 rounded-xl bg-[#064e3b] py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#042f24] disabled:opacity-60"
                    >
                      <LogIn className="h-4 w-4" />
                      <span>{loading ? 'Menghubungkan ke Google...' : 'Masuk dengan Google'}</span>
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handlePasswordSignIn} className="space-y-4">
                    <div className="rounded-xl border border-[#e6dcc6] bg-[#f6f2e8]/80 p-4 text-xs leading-relaxed text-slate-700">
                      <p className="font-bold text-[#064e3b]">Login Password Guru &amp; Wali Kelas</p>
                      <p className="mt-1">
                        Masukkan password akses sekolah untuk role <strong>Guru</strong> atau <strong>Wali Kelas</strong>.
                      </p>
                    </div>

                    {passwordConfigNotice && (
                      <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs leading-relaxed text-amber-950">
                        <p className="font-bold">Provider Email/Password Belum Aktif</p>
                        <p className="mt-1">
                          Aktifkan metode <strong>Email/Password</strong> di Firebase Console (project{' '}
                          <span className="font-mono font-semibold">{FIREBASE_PROJECT_ID}</span> → Authentication → Sign-in method → Email/Password → Enable).
                        </p>
                      </div>
                    )}

                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                        Password Akses (Guru / Wali Kelas)
                      </label>
                      <div className="relative">
                        <input
                          type={showPassword ? 'text' : 'password'}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Masukkan password akses..."
                          autoComplete="current-password"
                          className="w-full rounded-xl border border-[#d9ceb4] bg-white py-2.5 pl-3.5 pr-10 text-sm text-slate-900 focus:border-[#064e3b] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          className="no-hud absolute right-2.5 top-2.5 rounded p-0.5 text-slate-500 hover:text-slate-800"
                          title={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                        >
                          {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={loading}
                      className="flex w-full items-center justify-center gap-2.5 rounded-xl bg-[#064e3b] py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#042f24] disabled:opacity-60"
                    >
                      <KeyRound className="h-4 w-4" />
                      <span>{loading ? 'Memeriksa Password...' : 'Masuk dengan Password'}</span>
                    </button>
                  </form>
                )}
              </TabContentReveal>
            </>
          )}

          <p className="text-center text-xs text-slate-500">
            Mendukung Multi-Role: Admin, Wali Kelas, Guru, Kepala Sekolah
          </p>
        </div>
      </SpotlightCard>
    </div>
  );
};
