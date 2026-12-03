import React, { useEffect, useState } from 'react';
import {
  Award,
  BookOpen,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Eye,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Menu,
  School,
  Settings,
  Users,
  UserCog,
  X,
} from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import type { AcademicYear, AppPage, PublicUser, SchoolSettings, UserRole } from '../types';
import { MotionSpeedButton } from './MotionSpeedButton';
import { ScanlineSpeedButton } from './ScanlineSpeedButton';
import { TabContentReveal } from './TabContentReveal';
import { ThemeSwitcher } from './ThemeSwitcher';

interface NavItem {
  id: AppPage;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  roles: UserRole[];
  group: 'Utama' | 'Penilaian & Rapor' | 'Sistem';
}

export const NAV_ITEMS: NavItem[] = [
  {
    id: 'dashboard',
    label: 'Dashboard',
    icon: LayoutDashboard,
    roles: ['ADMIN', 'WALI_KELAS', 'GURU', 'KEPALA_SEKOLAH'],
    group: 'Utama',
  },
  {
    id: 'students',
    label: 'Data Siswa',
    icon: Users,
    roles: ['ADMIN', 'WALI_KELAS', 'GURU', 'KEPALA_SEKOLAH'],
    group: 'Utama',
  },
  {
    id: 'classes',
    label: 'Data Kelas',
    icon: School,
    roles: ['ADMIN', 'WALI_KELAS', 'GURU', 'KEPALA_SEKOLAH'],
    group: 'Utama',
  },
  {
    id: 'subjects',
    label: 'Mata Pelajaran',
    icon: BookOpen,
    roles: ['ADMIN', 'WALI_KELAS', 'GURU', 'KEPALA_SEKOLAH'],
    group: 'Utama',
  },
  {
    id: 'academic-years',
    label: 'Tahun Ajaran & Kenaikan',
    icon: CalendarRange,
    roles: ['ADMIN', 'WALI_KELAS'],
    group: 'Utama',
  },
  {
    id: 'grading',
    label: 'Penilaian',
    icon: ClipboardCheck,
    roles: ['ADMIN', 'WALI_KELAS', 'GURU'],
    group: 'Penilaian & Rapor',
  },
  {
    id: 'extracurricular',
    label: 'Ekstra & Catatan Guru',
    icon: Award,
    roles: ['ADMIN', 'WALI_KELAS', 'GURU'],
    group: 'Penilaian & Rapor',
  },
  {
    id: 'report-sem1',
    label: 'Rapor Semester 1',
    icon: FileText,
    roles: ['ADMIN', 'WALI_KELAS', 'KEPALA_SEKOLAH'],
    group: 'Penilaian & Rapor',
  },
  {
    id: 'report-sem2',
    label: 'Rapor Semester 2',
    icon: GraduationCap,
    roles: ['ADMIN', 'WALI_KELAS', 'KEPALA_SEKOLAH'],
    group: 'Penilaian & Rapor',
  },
  {
    id: 'recap',
    label: 'Rekapitulasi',
    icon: FileSpreadsheet,
    roles: ['ADMIN', 'WALI_KELAS', 'GURU', 'KEPALA_SEKOLAH'],
    group: 'Penilaian & Rapor',
  },
  {
    id: 'settings',
    label: 'Pengaturan',
    icon: Settings,
    roles: ['ADMIN'],
    group: 'Sistem',
  },
  {
    id: 'users',
    label: 'Pengguna & Audit Log',
    icon: UserCog,
    roles: ['ADMIN'],
    group: 'Sistem',
  },
];

interface LayoutProps {
  user: PublicUser;
  settings: SchoolSettings;
  academicYears: AcademicYear[];
  workingYear: string;
  onChangeWorkingYear: (yr: string) => void;
  activePage: AppPage;
  onNavigate: (page: AppPage) => void;
  onLogout: () => void;
  children: React.ReactNode;
}

const SIDEBAR_COLLAPSED_KEY = 'erapor_sidebar_collapsed';

export const Layout: React.FC<LayoutProps> = ({
  user,
  settings,
  academicYears,
  workingYear,
  onChangeWorkingYear,
  activePage,
  onNavigate,
  onLogout,
  children,
}) => {
  const { theme } = useTheme();
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(collapsed));
    } catch {
      // ignore
    }
  }, [collapsed]);

  const allowedItems = NAV_ITEMS.filter((item) => item.roles.includes(user.ROLE));
  const groups: Array<'Utama' | 'Penilaian & Rapor' | 'Sistem'> = [
    'Utama',
    'Penilaian & Rapor',
    'Sistem',
  ];

  const currentTitle =
    NAV_ITEMS.find((i) => i.id === activePage)?.label || 'Dashboard';

  const roleLabel: Record<UserRole, string> = {
    ADMIN: 'Administrator',
    WALI_KELAS: 'Wali Kelas',
    GURU: 'Guru Mapel',
    KEPALA_SEKOLAH: 'Kepala Sekolah',
  };

  // Theme-specific sidebar & header tokens
  const isLumina = theme === 'emerald-lumina';

  const sidebarShellClass =
    theme === 'midnight-astral'
      ? 'border-r border-sky-400/30 bg-gradient-to-b from-[#070f26]/95 via-[#091536]/92 to-[#040917]/96 shadow-[4px_0_32px_rgba(56,189,248,0.12)] backdrop-blur-2xl'
      : theme === 'emerald-cyber'
      ? 'border-r border-emerald-400/30 bg-gradient-to-b from-[#04241b]/90 via-[#031c15]/88 to-[#02120e]/94 shadow-[4px_0_30px_rgba(16,185,129,0.16)] backdrop-blur-2xl'
      : isLumina
      ? 'border-[1.5px] border-white/95 bg-gradient-to-b from-white/95 via-[#f6fcfa]/92 to-[#edf8f5]/90 shadow-[16px_24px_48px_rgba(4,47,40,0.24),inset_6px_6px_14px_rgba(255,255,255,0.98),inset_-5px_-5px_14px_rgba(13,148,136,0.10)] backdrop-blur-[30px] lg:my-3 lg:ml-3 lg:h-[calc(100vh-1.5rem)] lg:rounded-[28px]'
      : 'border-r-2 border-[#eab308] bg-gradient-to-b from-[#064e3b]/90 via-[#053e2f]/88 to-[#03291f]/92 shadow-[4px_0_24px_rgba(4,47,36,0.16)] backdrop-blur-xl';

  const navDividerBorder =
    theme === 'midnight-astral'
      ? 'border-sky-400/25'
      : theme === 'emerald-cyber'
      ? 'border-emerald-400/25'
      : isLumina
      ? 'border-[#0F766E]/15'
      : 'border-[#eab308]/60';

  const navButtonActive =
    theme === 'midnight-astral'
      ? 'border-sky-300/75 bg-gradient-to-r from-sky-400/95 to-indigo-400/95 font-bold text-[#030712] shadow-[0_6px_22px_rgba(56,189,248,0.32)]'
      : theme === 'emerald-cyber'
      ? 'border-emerald-300/80 bg-gradient-to-r from-emerald-400/95 to-teal-300/90 font-bold text-[#022c22] shadow-[0_6px_22px_rgba(52,211,153,0.30)]'
      : isLumina
      ? 'rounded-[18px] border-teal-300/50 bg-gradient-to-br from-[#0D9488] via-[#0F766E] to-[#064E3B] font-bold text-white shadow-[0_10px_22px_rgba(6,78,59,0.28),inset_2px_3px_6px_rgba(255,255,255,0.38),inset_-3px_-4px_8px_rgba(4,47,36,0.32)]'
      : 'border-[#fde047] bg-gradient-to-r from-[#eab308]/95 to-[#facc15]/90 font-bold text-[#042f24] shadow-[0_6px_20px_rgba(234,179,8,0.28)]';

  const navButtonIdle =
    theme === 'midnight-astral'
      ? 'border-sky-400/20 bg-white/[0.04] text-slate-200 hover:translate-x-1 hover:bg-sky-400/10 hover:text-white hover:shadow-[0_4px_16px_rgba(56,189,248,0.18)]'
      : theme === 'emerald-cyber'
      ? 'border-emerald-400/20 bg-white/[0.04] text-emerald-50/90 hover:translate-x-1 hover:bg-emerald-400/10 hover:text-white hover:shadow-[0_4px_16px_rgba(52,211,153,0.18)]'
      : isLumina
      ? 'rounded-[18px] border-[#0F766E]/12 bg-white/86 text-[#062923] font-semibold shadow-[4px_6px_14px_rgba(6,78,59,0.06),inset_3px_3px_6px_rgba(255,255,255,0.96),inset_-2px_-2px_6px_rgba(13,148,136,0.07)] hover:translate-x-1 hover:border-[#0F766E]/35 hover:bg-white hover:text-[#042f24] hover:shadow-[6px_10px_20px_rgba(6,78,59,0.12),inset_3px_3px_7px_rgba(255,255,255,0.98),inset_-2px_-2px_6px_rgba(13,148,136,0.09)] active:scale-[0.98]'
      : 'border-[#eab308]/55 bg-white/[0.06] text-emerald-50/90 hover:translate-x-1 hover:border-[#fde047] hover:bg-white/[0.15] hover:text-white hover:shadow-[0_4px_14px_rgba(4,47,36,0.35)]';

  const headerShellClass =
    theme === 'midnight-astral'
      ? 'border-b border-sky-400/35 bg-[#060d22]/85 backdrop-blur-xl shadow-[0_4px_24px_rgba(3,7,18,0.45)]'
      : theme === 'emerald-cyber'
      ? 'border-b border-emerald-400/35 bg-[#031914]/82 backdrop-blur-xl shadow-[0_4px_24px_rgba(2,18,14,0.42)]'
      : isLumina
      ? 'border-[1.5px] border-white/95 bg-gradient-to-r from-white/95 via-[#f7fcfa]/92 to-white/95 backdrop-blur-2xl shadow-[0_14px_34px_rgba(4,47,40,0.20),inset_4px_4px_10px_rgba(255,255,255,0.98),inset_-4px_-4px_10px_rgba(13,148,136,0.08)] lg:mx-4 lg:mt-3 lg:rounded-[24px]'
      : 'border-b-2 border-[#eab308]/80 bg-[#fdfaf3]/95 backdrop-blur-md';

  const renderNavContent = (isMobile = false) => (
    <div className="relative flex h-full flex-col overflow-hidden">
      {/* Subtle atmospheric sheen */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute -top-20 -left-16 h-56 w-56 rounded-full blur-3xl ${
          theme === 'midnight-astral'
            ? 'bg-sky-400/15'
            : theme === 'emerald-cyber'
            ? 'bg-emerald-400/20'
            : isLumina
            ? 'bg-[#0F766E]/10'
            : 'bg-emerald-300/15'
        }`}
      />
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute bottom-10 -right-16 h-48 w-48 rounded-full blur-3xl ${
          theme === 'midnight-astral'
            ? 'bg-indigo-500/20'
            : theme === 'emerald-cyber'
            ? 'bg-teal-300/15'
            : isLumina
            ? 'bg-[#D4AF37]/15'
            : 'bg-[#eab308]/10'
        }`}
      />

      {/* Brand header */}
      <div
        className={`relative flex items-center justify-between border-b ${navDividerBorder} ${
          isLumina ? 'bg-white/65' : 'bg-white/[0.04]'
        } px-4 py-4 backdrop-blur-md`}
      >
        {(!collapsed || isMobile) && (
          <div className="min-w-0">
            <p
              className={`truncate text-sm font-extrabold tracking-tight ${
                isLumina ? 'text-[#042F2E]' : 'text-white'
              }`}
            >
              eRapor v2
            </p>
            <p
              className={`truncate text-[11px] font-semibold ${
                theme === 'midnight-astral'
                  ? 'text-sky-300'
                  : theme === 'emerald-cyber'
                  ? 'text-emerald-300'
                  : isLumina
                  ? 'text-[#0F766E]'
                  : 'text-[#fde047]/95'
              }`}
            >
              {settings.SCHOOL_LEVEL} · Sekolah &amp; Pesantren
            </p>
          </div>
        )}
        {!isMobile ? (
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border backdrop-blur-sm transition-all duration-200 ease-out hover:scale-105 active:scale-95 ${
              theme === 'midnight-astral'
                ? 'border-sky-400/45 bg-white/[0.08] text-white hover:border-sky-300 hover:bg-white/[0.18]'
                : theme === 'emerald-cyber'
                ? 'border-emerald-400/45 bg-white/[0.08] text-white hover:border-emerald-300 hover:bg-white/[0.18]'
                : isLumina
                ? 'border-[#0F766E]/20 bg-white/80 text-[#064E3B] hover:border-[#0F766E]/45 hover:bg-white'
                : 'border-[#eab308]/70 bg-white/[0.08] text-white hover:border-[#fde047] hover:bg-white/[0.18]'
            }`}
            title={collapsed ? 'Perlebar sidebar' : 'Ciutkan sidebar'}
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className={`flex h-8 w-8 items-center justify-center rounded-lg border backdrop-blur-sm transition-all duration-200 ${
              isLumina
                ? 'border-[#0F766E]/20 bg-white/80 text-[#064E3B]'
                : 'border-white/25 bg-white/[0.08] text-white hover:bg-white/[0.18]'
            }`}
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      {/* Nav Groups */}
      <nav className="relative flex-1 space-y-4 overflow-y-auto px-3 py-4">
        {groups.map((group) => {
          const items = allowedItems.filter((i) => i.group === group);
          if (items.length === 0) return null;
          return (
            <div key={group}>
              {(!collapsed || isMobile) && (
                <p
                  className={`mb-1.5 px-2.5 text-[10px] font-bold tracking-wider uppercase ${
                    theme === 'midnight-astral'
                      ? 'text-sky-200/70'
                      : theme === 'emerald-cyber'
                      ? 'text-emerald-200/70'
                      : isLumina
                      ? 'text-[#064E3B]'
                      : 'text-emerald-100/70'
                  }`}
                >
                  {group}
                </p>
              )}
              <div className="space-y-1.5">
                {items.map((item) => {
                  const Icon = item.icon;
                  const active = activePage === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        onNavigate(item.id);
                        setMobileOpen(false);
                      }}
                      title={collapsed && !isMobile ? item.label : undefined}
                      className={`group flex w-full items-center gap-3 rounded-xl border px-3 py-2 text-left text-[13px] font-medium backdrop-blur-md transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                        active ? navButtonActive : navButtonIdle
                      } ${collapsed && !isMobile ? 'justify-center px-0' : ''}`}
                    >
                      <Icon
                        className={`h-4 w-4 shrink-0 transition-transform duration-200 ease-out ${
                          active
                            ? theme === 'midnight-astral'
                              ? 'scale-105 text-[#030712]'
                              : theme === 'emerald-cyber'
                              ? 'scale-105 text-[#022c22]'
                              : isLumina
                              ? 'scale-105 text-white'
                              : 'scale-105 text-[#042f24]'
                            : theme === 'midnight-astral'
                            ? 'text-sky-200/85 group-hover:scale-110 group-hover:text-sky-300'
                            : theme === 'emerald-cyber'
                            ? 'text-emerald-200/85 group-hover:scale-110 group-hover:text-emerald-300'
                            : isLumina
                            ? 'text-[#0F766E]/80 group-hover:scale-110 group-hover:text-[#064E3B]'
                            : 'text-emerald-100/85 group-hover:scale-110 group-hover:text-[#fde047]'
                        }`}
                      />
                      {(!collapsed || isMobile) && (
                        <span className="truncate whitespace-nowrap">{item.label}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      {/* Footer Logout */}
      <div
        className={`relative border-t ${navDividerBorder} ${
          isLumina ? 'bg-white/65' : 'bg-white/[0.03]'
        } p-3 backdrop-blur-md`}
      >
        <button
          type="button"
          onClick={onLogout}
          title={collapsed && !isMobile ? 'Keluar' : undefined}
          className={`group flex w-full items-center gap-3 rounded-xl border px-3 py-2 text-[13px] font-semibold backdrop-blur-md transition-all duration-200 ease-out hover:translate-x-1 ${
            theme === 'midnight-astral'
              ? 'border-sky-400/25 bg-white/[0.06] text-emerald-50/90 hover:border-red-300/80 hover:bg-red-500/25 hover:text-white'
              : theme === 'emerald-cyber'
              ? 'border-emerald-400/25 bg-white/[0.06] text-emerald-50/90 hover:border-red-300/80 hover:bg-red-500/25 hover:text-white'
              : isLumina
              ? 'rounded-[16px] border-red-300/70 bg-white/90 text-[#062923] hover:border-red-400 hover:bg-red-50 hover:text-red-700'
              : 'border-[#eab308]/55 bg-white/[0.06] text-emerald-50/90 hover:border-red-300/80 hover:bg-red-500/25 hover:text-white'
          } ${collapsed && !isMobile ? 'justify-center px-0' : ''}`}
        >
          <LogOut className="h-4 w-4 shrink-0 transition-transform duration-200 group-hover:scale-110" />
          {(!collapsed || isMobile) && <span>Keluar</span>}
        </button>
      </div>
    </div>
  );

  return (
    <div
      className={`relative flex min-h-screen ${
        isLumina ? 'bg-[#0D9488]' : 'bg-[#f6f2e8]'
      } text-slate-900 print:block print:min-h-0 print:bg-white`}
    >
      {/* Global Ambient Glow / Hijau Toska + 8% Islamic Pattern Backdrop */}
      {theme !== 'classic' && activePage !== 'dashboard' && (
        <div
          aria-hidden="true"
          className="no-print pointer-events-none fixed inset-0 z-0"
          style={{
            background:
              theme === 'midnight-astral'
                ? 'radial-gradient(ellipse 75% 45% at 85% 5%, rgba(56, 189, 248, 0.14), transparent 58%), radial-gradient(ellipse 60% 45% at 15% 92%, rgba(99, 102, 241, 0.14), transparent 55%)'
                : theme === 'emerald-cyber'
                ? 'radial-gradient(ellipse 75% 45% at 85% 5%, rgba(52, 211, 153, 0.14), transparent 58%), radial-gradient(ellipse 60% 45% at 15% 92%, rgba(45, 212, 191, 0.10), transparent 55%)'
                : 'radial-gradient(ellipse 72% 52% at 85% 8%, rgba(94, 234, 212, 0.34), transparent 62%), radial-gradient(ellipse 62% 50% at 14% 90%, rgba(212, 175, 55, 0.20), transparent 58%), linear-gradient(135deg, #0D9488 0%, #14B8A6 46%, #0F766E 100%)',
          }}
        />
      )}

      {isLumina && activePage !== 'dashboard' && (
        <svg
          aria-hidden="true"
          className="no-print pointer-events-none fixed inset-0 z-0 h-full w-full opacity-[0.08]"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <pattern id="lumina-global-lattice" width="84" height="84" patternUnits="userSpaceOnUse">
              <path
                d="M42 0 L52 32 L84 42 L52 52 L42 84 L32 52 L0 42 L32 32 Z"
                fill="none"
                stroke="#FFFFFF"
                strokeWidth="1.15"
              />
              <circle cx="42" cy="42" r="14" fill="none" stroke="#FDE68A" strokeWidth="0.95" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#lumina-global-lattice)" />
        </svg>
      )}

      {/* Desktop Sidebar */}
      <aside
        className={`no-print sticky top-0 z-20 hidden h-screen shrink-0 transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] lg:block ${sidebarShellClass} ${
          collapsed
            ? isLumina
              ? 'w-[76px]'
              : 'w-[72px]'
            : isLumina
            ? 'w-[280px]'
            : 'w-[260px]'
        }`}
      >
        {renderNavContent(false)}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="no-print fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-xs transition-opacity duration-200"
            onClick={() => setMobileOpen(false)}
          />
          <aside
            className={`relative z-10 h-full w-72 transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${sidebarShellClass}`}
          >
            {renderNavContent(true)}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="relative z-10 flex min-w-0 flex-1 flex-col print:block">
        {/* Sticky / Floating Header */}
        <header className={`no-print sticky top-0 z-30 transition-all duration-300 ${headerShellClass}`}>
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 md:px-6">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#e6dcc6] bg-white text-slate-700 lg:hidden"
                aria-label="Buka menu"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div className="min-w-0">
                <h1 className="truncate text-base font-bold text-slate-900 md:text-lg">
                  {currentTitle}
                </h1>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600">
                  <span className="font-arabic text-sm font-bold text-[#064e3b]" dir="rtl">
                    {settings.SCHOOL_NAME}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">
                    TA {settings.ACTIVE_YEAR} · Sem {settings.ACTIVE_SEMESTER}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
              {/* Theme Switcher, Motion & Scanline Speed Controls */}
              <div className="flex items-center gap-1.5">
                <ThemeSwitcher variant="compact" />
                <MotionSpeedButton />
                <ScanlineSpeedButton />
              </div>

              {/* Google Sheets Auto-Sync indicator (text-only per clean metadata style) */}
              <div className="hidden items-center gap-1.5 text-xs text-slate-600 xl:flex">
                <span>Sheets:</span>
                <span className="font-semibold text-slate-900">
                  {settings.GOOGLE_AUTO_SYNC && settings.APPS_SCRIPT_WEBHOOK_URL
                    ? 'Auto-Sync Aktif'
                    : settings.APPS_SCRIPT_WEBHOOK_URL
                    ? 'Manual'
                    : 'Lokal'}
                </span>
              </div>

              {/* Working Academic Year Switcher (Active / Archive) */}
              <select
                value={workingYear}
                onChange={(e) => onChangeWorkingYear(e.target.value)}
                aria-label="Pilih Tahun Ajaran Kerja"
                className="rounded-lg border border-[#d9ceb4] bg-white px-2.5 py-1.5 font-mono text-xs font-semibold text-slate-900 focus:border-[#064e3b] focus:outline-none"
              >
                {academicYears.map((yr) => (
                  <option key={yr.YEAR_ID} value={yr.YEAR_NAME}>
                    {yr.YEAR_NAME} {yr.IS_ACTIVE ? '(Aktif)' : '(Arsip)'}
                  </option>
                ))}
              </select>

              {/* Profile & Role */}
              <div className="flex items-center gap-2 border-l border-[#e6dcc6] pl-3 text-right">
                <div className="hidden sm:block">
                  <p className="max-w-[140px] truncate text-xs font-bold text-slate-900">
                    {user.NAME}
                  </p>
                  <p className="text-[11px] font-medium text-[#064e3b]">
                    {roleLabel[user.ROLE]}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </header>

        {workingYear !== settings.ACTIVE_YEAR && (
          <div className="no-print flex items-center gap-2 border-b border-amber-300 bg-amber-50 px-4 py-2 text-xs font-semibold text-amber-900 md:px-6">
            <Eye className="h-4 w-4 shrink-0 text-amber-700" />
            <span>
              Mode Arsip (Hanya Lihat) — Tahun Ajaran <span className="font-mono">{workingYear}</span> tidak aktif. Semua perubahan data dikunci; aktifkan kembali tahun ajaran jika ingin mengubah data.
            </span>
          </div>
        )}

        {/* Page Content with Cyber-Clip & Data-Stream Reveal (Cyber/Astral) or smooth fade */}
        <main className="flex-1 p-4 md:p-6 print:p-0">
          <TabContentReveal activeKey={activePage} isPageRoot>
            {children}
          </TabContentReveal>
        </main>
      </div>
    </div>
  );
};
