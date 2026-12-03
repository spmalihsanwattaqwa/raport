import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { LogOut } from 'lucide-react';
import { Layout, NAV_ITEMS } from './components/Layout';
import { LoginPage } from './components/LoginPage';
import { SetupWizard } from './components/SetupWizard';
import { ToastContainer, type ToastItem } from './components/ToastContainer';
import { auth, db as firestoreDb, signOutGoogle } from './firebase';
import { AcademicYearsPage } from './pages/AcademicYearsPage';
import { ClassesPage } from './pages/ClassesPage';
import { DashboardPage } from './pages/DashboardPage';
import { ExtracurricularNotesPage } from './pages/ExtracurricularNotesPage';
import { GradingPage } from './pages/GradingPage';
import { RecapPage } from './pages/RecapPage';
import { ReportCardPage } from './pages/ReportCardPage';
import { SettingsPage } from './pages/SettingsPage';
import { StudentsPage } from './pages/StudentsPage';
import { SubjectsPage } from './pages/SubjectsPage';
import { UsersAuditPage } from './pages/UsersAuditPage';
import {
  checkAppInitializedFromFirestore,
  fetchBootstrapFromFirestore,
  getLastLocalSettingsWriteAt,
  resetBootstrapCache,
  resolveCurrentUserAccess,
} from './services/firestoreApi';
import type { AppPage, ERaporDatabase, PublicUser } from './types';
import {
  apiFetch,
  getSheetsSyncBackup,
  saveSheetsSyncBackup,
} from './utils/api';

export default function App() {
  const [checking, setChecking] = useState(true);
  const [initialized, setInitialized] = useState(false);
  const [statusMeta, setStatusMeta] = useState<{ schoolName: string; activeYear: string }>({
    schoolName: '',
    activeYear: '',
  });
  const [authUser, setAuthUser] = useState<PublicUser | null>(null);
  const [unauthorizedState, setUnauthorizedState] = useState<{ email: string; reason: string } | null>(null);
  const [user, setUser] = useState<PublicUser | null>(null);
  const [db, setDb] = useState<Omit<ERaporDatabase, 'initialized'> | null>(null);
  const [activePage, setActivePage] = useState<AppPage>('dashboard');
  const [workingYear, setWorkingYear] = useState<string>('');
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [bootstrapError, setBootstrapError] = useState<string | null>(null);
  const restoringBackupRef = useRef(false);
  const lastBootstrapAtRef = useRef(0);
  const bootstrapInFlightRef = useRef<Promise<Omit<ERaporDatabase, 'initialized'>> | null>(null);

  const pushToast = useCallback((type: ToastItem['type'], message: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const formatErrorText = (err: unknown): string => {
    const raw = err instanceof Error ? err.message : String(err || 'Terjadi kesalahan saat memuat data.');
    try {
      const parsed = JSON.parse(raw) as { error?: string; path?: string };
      if (parsed && parsed.error) {
        return parsed.path ? `${parsed.error} (${parsed.path})` : parsed.error;
      }
    } catch {
      // plain string
    }
    return raw;
  };

  const loadBootstrapData = useCallback(async (forceRefresh = false): Promise<Omit<ERaporDatabase, 'initialized'>> => {
    if (!forceRefresh && bootstrapInFlightRef.current) {
      return bootstrapInFlightRef.current;
    }

    const run = (async () => {
      setBootstrapError(null);
      const data = await fetchBootstrapFromFirestore(forceRefresh);
      const { user: u, ...rest } = data;

      if (rest.SETTINGS.APPS_SCRIPT_WEBHOOK_URL) {
        saveSheetsSyncBackup({
          schoolName: rest.SETTINGS.SCHOOL_NAME,
          webhookUrl: rest.SETTINGS.APPS_SCRIPT_WEBHOOK_URL,
          syncKey: rest.SETTINGS.APPS_SCRIPT_SYNC_KEY || '',
          autoSync: Boolean(rest.SETTINGS.GOOGLE_AUTO_SYNC),
        });
      } else if (u.ROLE === 'ADMIN' && !restoringBackupRef.current) {
        const backup = getSheetsSyncBackup();
        if (
          backup &&
          backup.webhookUrl &&
          backup.schoolName &&
          backup.schoolName === rest.SETTINGS.SCHOOL_NAME
        ) {
          restoringBackupRef.current = true;
          try {
            await apiFetch('/api/settings', {
              method: 'PUT',
              body: JSON.stringify({
                APPS_SCRIPT_WEBHOOK_URL: backup.webhookUrl,
                APPS_SCRIPT_SYNC_KEY: backup.syncKey,
                GOOGLE_AUTO_SYNC: backup.autoSync,
              }),
            });
            const refreshed = await fetchBootstrapFromFirestore();
            const { user: refreshedUser, ...refreshedRest } = refreshed;
            setUser(refreshedUser);
            setDb(refreshedRest);
            setStatusMeta({
              schoolName: refreshedRest.SETTINGS.SCHOOL_NAME,
              activeYear: refreshedRest.SETTINGS.ACTIVE_YEAR,
            });
            setWorkingYear((prev) =>
              prev && refreshedRest.ACADEMIC_YEARS.some((y) => y.YEAR_NAME === prev)
                ? prev
                : refreshedRest.SETTINGS.ACTIVE_YEAR
            );
            lastBootstrapAtRef.current = Date.now();
            return refreshedRest;
          } catch {
            // ignore fallback restore error
          } finally {
            restoringBackupRef.current = false;
          }
        }
      }

      setUser(u);
      setDb(rest);
      setStatusMeta({
        schoolName: rest.SETTINGS.SCHOOL_NAME,
        activeYear: rest.SETTINGS.ACTIVE_YEAR,
      });
      setWorkingYear((prev) =>
        prev && rest.ACADEMIC_YEARS.some((y) => y.YEAR_NAME === prev)
          ? prev
          : rest.SETTINGS.ACTIVE_YEAR
      );
      lastBootstrapAtRef.current = Date.now();
      return rest;
    })();

    bootstrapInFlightRef.current = run;
    try {
      return await run;
    } catch (err) {
      setBootstrapError(formatErrorText(err));
      throw err;
    } finally {
      bootstrapInFlightRef.current = null;
    }
  }, []);

  const loadBootstrap = useCallback(async () => {
    await loadBootstrapData(false);
  }, [loadBootstrapData]);

  useEffect(() => {
    let active = true;
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (!active) return;
      if (!fbUser) {
        resetBootstrapCache();
        setAuthUser(null);
        setUnauthorizedState(null);
        setUser(null);
        setDb(null);
        setInitialized(false);
        setChecking(false);
        return;
      }

      setChecking(true);
      try {
        const access = await resolveCurrentUserAccess();
        if (!active) return;
        if (!access.authorized || !access.user) {
          setAuthUser(null);
          setUser(null);
          setDb(null);
          setUnauthorizedState({
            email: access.email,
            reason: access.reason || 'Email Google Anda belum terdaftar.',
          });
          setChecking(false);
          return;
        }

        setUnauthorizedState(null);
        setAuthUser(access.user);

        const status = await checkAppInitializedFromFirestore();
        if (!active) return;
        setInitialized(status.initialized);
        setStatusMeta({ schoolName: status.schoolName, activeYear: status.activeYear });

        if (status.initialized) {
          await loadBootstrapData();
        }
      } catch (err) {
        if (!active) return;
        const msg = formatErrorText(err);
        setBootstrapError(msg);
        pushToast('error', msg);
      } finally {
        if (active) setChecking(false);
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [loadBootstrapData, pushToast]);

  // Real-time listener on school settings when signed in & initialized (remote updates only)
  useEffect(() => {
    if (!auth.currentUser || !authUser || !initialized) return;
    let isFirst = true;
    const unsub = onSnapshot(
      doc(firestoreDb, 'app_config', 'settings'),
      (snap) => {
        if (isFirst) {
          isFirst = false;
          return;
        }
        if (snap.metadata.hasPendingWrites) return;
        if (Date.now() - Math.max(lastBootstrapAtRef.current, getLastLocalSettingsWriteAt()) < 4000) return;
        void loadBootstrapData(true).catch(() => {});
      },
      (error) => {
        setBootstrapError(formatErrorText(error));
      }
    );
    return () => unsub();
  }, [authUser, initialized, loadBootstrapData]);

  const handleLogout = async () => {
    try {
      await signOutGoogle();
    } finally {
      resetBootstrapCache();
      setAuthUser(null);
      setUnauthorizedState(null);
      setUser(null);
      setDb(null);
      setActivePage('dashboard');
    }
  };

  const handleNavigate = (page: AppPage) => {
    if (!user) return;
    const item = NAV_ITEMS.find((i) => i.id === page);
    if (item && !item.roles.includes(user.ROLE)) {
      pushToast('error', 'Role Anda tidak memiliki akses ke menu tersebut.');
      return;
    }
    setActivePage(page);
  };

  if (checking) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f6f2e8]">
        <div className="rounded-2xl border border-[#e6dcc6] bg-[#fdfaf3] px-8 py-6 text-center shadow-sm">
          <p className="font-arabic text-2xl font-bold text-[#064e3b]" dir="rtl">
            نظام كشف الدرجات الإلكتروني
          </p>
          <p className="mt-1 text-sm font-medium text-slate-600">Menghubungkan ke Cloud Firebase...</p>
        </div>
      </div>
    );
  }

  if (!authUser) {
    return (
      <>
        <LoginPage
          schoolName={statusMeta.schoolName}
          activeYear={statusMeta.activeYear}
          unauthorizedEmail={unauthorizedState?.email}
          unauthorizedReason={unauthorizedState?.reason}
          onToast={pushToast}
        />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  if (!initialized) {
    if (authUser.ROLE !== 'ADMIN') {
      return (
        <>
          <div className="flex min-h-screen items-center justify-center bg-[#f6f2e8] p-4">
            <div className="w-full max-w-md rounded-2xl border border-[#e6dcc6] bg-[#fdfaf3] p-6 text-center shadow-xl">
              <p className="font-arabic text-2xl font-bold text-[#064e3b]" dir="rtl">
                نظام كشف الدرجات الإلكتروني
              </p>
              <h2 className="mt-2 text-base font-bold text-slate-900">Sistem Menunggu Setup Awal Admin</h2>
              <p className="mt-2 text-xs leading-relaxed text-slate-600">
                Database lembaga belum diinisialisasi. Silakan hubungi Administrator utama untuk menyelesaikan Setup Awal.
              </p>
              <button
                type="button"
                onClick={handleLogout}
                className="mt-5 inline-flex items-center gap-2 rounded-xl border border-[#d9ceb4] bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Keluar ({authUser.EMAIL})</span>
              </button>
            </div>
          </div>
          <ToastContainer toasts={toasts} onDismiss={dismissToast} />
        </>
      );
    }

    return (
      <>
        <SetupWizard
          currentUser={authUser}
          onComplete={async () => {
            await loadBootstrapData();
            setInitialized(true);
          }}
          onToast={pushToast}
        />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  if (!user || !db) {
    return (
      <>
        <div className="flex min-h-screen items-center justify-center bg-[#f6f2e8] p-4">
          <div className="w-full max-w-md rounded-2xl border border-[#e6dcc6] bg-[#fdfaf3] px-8 py-6 text-center shadow-sm">
            <p className="font-arabic text-xl font-bold text-[#064e3b]" dir="rtl">
              نظام كشف الدرجات الإلكتروني
            </p>
            {bootstrapError ? (
              <>
                <p className="mt-2 text-sm font-bold text-rose-700">Gagal memuat data dari Firebase</p>
                <p className="mt-1.5 break-words rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {bootstrapError}
                </p>
                <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => void loadBootstrapData().catch(() => {})}
                    className="rounded-xl bg-[#064e3b] px-4 py-2 text-xs font-semibold text-white hover:bg-[#053e2f]"
                  >
                    Muat Ulang Data
                  </button>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#d9ceb4] bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>Keluar</span>
                  </button>
                </div>
              </>
            ) : (
              <p className="mt-2 text-sm font-medium text-slate-600">Menyiapkan data sekolah dari Firebase...</p>
            )}
          </div>
        </div>
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  const effectiveYear = workingYear || db.SETTINGS.ACTIVE_YEAR;

  return (
    <>
      <Layout
        user={user}
        settings={db.SETTINGS}
        academicYears={db.ACADEMIC_YEARS}
        workingYear={effectiveYear}
        onChangeWorkingYear={setWorkingYear}
        activePage={activePage}
        onNavigate={handleNavigate}
        onLogout={handleLogout}
      >
        {activePage === 'dashboard' && (
          <DashboardPage
            db={db}
            user={user}
            workingYear={effectiveYear}
            onNavigate={handleNavigate}
          />
        )}
        {activePage === 'students' && (
          <StudentsPage
            db={db}
            user={user}
            workingYear={effectiveYear}
            onRefresh={loadBootstrap}
            onToast={pushToast}
          />
        )}
        {activePage === 'classes' && (
          <ClassesPage
            db={db}
            user={user}
            workingYear={effectiveYear}
            onRefresh={loadBootstrap}
            onToast={pushToast}
          />
        )}
        {activePage === 'subjects' && (
          <SubjectsPage
            db={db}
            user={user}
            workingYear={effectiveYear}
            onRefresh={loadBootstrap}
            onToast={pushToast}
          />
        )}
        {activePage === 'academic-years' && (
          <AcademicYearsPage
            db={db}
            user={user}
            workingYear={effectiveYear}
            onWorkingYearChange={setWorkingYear}
            onRefresh={loadBootstrap}
            onToast={pushToast}
          />
        )}
        {activePage === 'grading' && (
          <GradingPage
            db={db}
            user={user}
            workingYear={effectiveYear}
            onRefresh={loadBootstrap}
            onToast={pushToast}
          />
        )}
        {activePage === 'extracurricular' && (
          <ExtracurricularNotesPage
            db={db}
            user={user}
            workingYear={effectiveYear}
            onRefresh={loadBootstrap}
            onToast={pushToast}
          />
        )}
        {activePage === 'report-sem1' && (
          <ReportCardPage
            db={db}
            user={user}
            workingYear={effectiveYear}
            semester={1}
            onRefresh={loadBootstrap}
            onToast={pushToast}
          />
        )}
        {activePage === 'report-sem2' && (
          <ReportCardPage
            db={db}
            user={user}
            workingYear={effectiveYear}
            semester={2}
            onRefresh={loadBootstrap}
            onToast={pushToast}
          />
        )}
        {activePage === 'recap' && (
          <RecapPage db={db} workingYear={effectiveYear} />
        )}
        {activePage === 'settings' && user.ROLE === 'ADMIN' && (
          <SettingsPage db={db} onRefresh={loadBootstrap} onToast={pushToast} />
        )}
        {activePage === 'users' && user.ROLE === 'ADMIN' && (
          <UsersAuditPage
            db={db}
            currentUser={user}
            onRefresh={loadBootstrap}
            onToast={pushToast}
          />
        )}
      </Layout>
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </>
  );
}
