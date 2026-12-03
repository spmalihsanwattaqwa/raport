import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  FileText,
  MapPin,
  School,
  Users,
} from 'lucide-react';
import { IndonesiaProvinceMap } from '../components/IndonesiaProvinceMap';
import { MosqueBackdrop } from '../components/MosqueBackdrop';
import { SortableTh } from '../components/SortableTh';
import { SpotlightCard } from '../components/SpotlightCard';
import { useTheme } from '../context/ThemeContext';
import type {
  AppPage,
  ERaporDatabase,
  PublicUser,
} from '../types';
import { compareAcademicYears } from '../utils/date';
import { SortState, sortClasses, sortRows, toggleSort } from '../utils/sort';
import {
  getEnrollmentInactiveTransition,
  resolveStudentEntryYear,
  resolveStudentsForYear,
} from '../utils/students';

type GeoSortKey = 'region' | 'male' | 'female' | 'total';

interface DashboardPageProps {
  db: Omit<ERaporDatabase, 'initialized'>;
  user: PublicUser;
  workingYear: string;
  onNavigate: (page: AppPage) => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  db,
  workingYear,
}) => {
  const { theme } = useTheme();
  const [selectedProvince, setSelectedProvince] = useState<string | null>(null);
  const [geoSort, setGeoSort] = useState<SortState<GeoSortKey>>({
    key: 'total',
    direction: 'desc',
  });

  const yearClasses = useMemo(
    () => sortClasses(db.CLASSES.filter((c) => c.ACADEMIC_YEAR === workingYear && c.ACTIVE)),
    [db.CLASSES, workingYear]
  );

  const workingSemester = workingYear === db.SETTINGS.ACTIVE_YEAR ? db.SETTINGS.ACTIVE_SEMESTER : 2;

  const activeStudents = useMemo(
    () =>
      resolveStudentsForYear(
        db.STUDENTS,
        db.ENROLLMENTS,
        workingYear,
        db.SETTINGS.ACTIVE_YEAR,
        workingSemester,
        db.CLASSES
      ).filter((s) => s.inWorkingYear && s.STATUS === 'AKTIF'),
    [db.STUDENTS, db.ENROLLMENTS, db.CLASSES, workingYear, db.SETTINGS.ACTIVE_YEAR, workingSemester]
  );

  const activeSubjectsCount = useMemo(
    () => db.SUBJECTS.filter((s) => s.ACTIVE).length,
    [db.SUBJECTS]
  );

  const reportProgress = useMemo(() => {
    const sem = db.SETTINGS.ACTIVE_SEMESTER;
    const readyCount = db.REPORT_FILES.filter(
      (r) => r.ACADEMIC_YEAR === workingYear && r.SEMESTER === sem && r.READY
    ).length;
    const total = activeStudents.length;
    const pct = total > 0 ? Math.round((readyCount / total) * 100) : 0;
    return { readyCount, total, pct };
  }, [db.REPORT_FILES, workingYear, db.SETTINGS.ACTIVE_SEMESTER, activeStudents.length]);

  const provinceStats = useMemo(() => {
    const map = new Map<string, { province: string; male: number; female: number; total: number }>();
    activeStudents.forEach((s) => {
      const prov = (s.PROVINCE || 'Belum Diisi').trim();
      const cur = map.get(prov) || { province: prov, male: 0, female: 0, total: 0 };
      if (s.GENDER === 'P') cur.female++;
      else cur.male++;
      cur.total++;
      map.set(prov, cur);
    });
    return sortRows(Array.from(map.values()), geoSort, {
      region: (r) => r.province,
      male: (r) => r.male,
      female: (r) => r.female,
      total: (r) => r.total,
    });
  }, [activeStudents, geoSort]);

  const regencyStats = useMemo(() => {
    if (!selectedProvince) return [];
    const map = new Map<string, { regency: string; male: number; female: number; total: number }>();
    activeStudents
      .filter((s) => (s.PROVINCE || 'Belum Diisi').trim() === selectedProvince)
      .forEach((s) => {
        const reg = (s.REGENCY || 'Belum Diisi').trim();
        const cur = map.get(reg) || { regency: reg, male: 0, female: 0, total: 0 };
        if (s.GENDER === 'P') cur.female++;
        else cur.male++;
        cur.total++;
        map.set(reg, cur);
      });
    return sortRows(Array.from(map.values()), geoSort, {
      region: (r) => r.regency,
      male: (r) => r.male,
      female: (r) => r.female,
      total: (r) => r.total,
    });
  }, [activeStudents, selectedProvince, geoSort]);


  const maleCount = useMemo(
    () => activeStudents.filter((s) => s.GENDER === 'L').length,
    [activeStudents]
  );
  const femaleCount = useMemo(
    () => activeStudents.filter((s) => s.GENDER === 'P').length,
    [activeStudents]
  );

  const classDistribution = useMemo(() => {
    const counts = new Map<string, { classId: string; name: string; level: string; male: number; female: number; total: number }>();
    yearClasses.forEach((c) => {
      counts.set(c.CLASS_ID, {
        classId: c.CLASS_ID,
        name: c.CLASS_NAME,
        level: c.LEVEL,
        male: 0,
        female: 0,
        total: 0,
      });
    });
    activeStudents.forEach((s) => {
      const entry = counts.get(s.CLASS_ID);
      if (entry) {
        if (s.GENDER === 'P') entry.female++;
        else entry.male++;
        entry.total++;
      }
    });
    const list = Array.from(counts.values());
    const maxTotal = Math.max(1, ...list.map((c) => c.total));
    return { list, maxTotal };
  }, [yearClasses, activeStudents]);

  const [hoveredClassId, setHoveredClassId] = useState<string | null>(null);
  const [hoveredGender, setHoveredGender] = useState<'L' | 'P' | null>(null);
  const [hoveredYearBar, setHoveredYearBar] = useState<string | null>(null);
  const [hoveredIntakeYear, setHoveredIntakeYear] = useState<string | null>(null);

  const allAcademicYears = useMemo(() => {
    const yearSet = new Set<string>();
    db.ACADEMIC_YEARS.forEach((y) => {
      if (y.YEAR_NAME) yearSet.add(y.YEAR_NAME.trim());
    });
    if (db.SETTINGS.ACTIVE_YEAR) yearSet.add(db.SETTINGS.ACTIVE_YEAR.trim());
    db.CLASSES.forEach((c) => {
      if (c.ACADEMIC_YEAR) yearSet.add(c.ACADEMIC_YEAR.trim());
    });
    db.ENROLLMENTS.forEach((e) => {
      if (e.ACADEMIC_YEAR) yearSet.add(e.ACADEMIC_YEAR.trim());
    });
    db.STUDENTS.forEach((s) => {
      if (s.ENTRY_YEAR) yearSet.add(s.ENTRY_YEAR.trim());
    });
    return Array.from(yearSet)
      .filter(Boolean)
      .sort((a, b) => compareAcademicYears(a, b));
  }, [db.ACADEMIC_YEARS, db.SETTINGS.ACTIVE_YEAR, db.CLASSES, db.ENROLLMENTS, db.STUDENTS]);

  const firstInactiveYearByStudent = useMemo(() => {
    const byStudent = new Map<string, typeof db.ENROLLMENTS>();
    db.ENROLLMENTS.forEach((e) => {
      const list = byStudent.get(e.STUDENT_ID) || [];
      list.push(e);
      byStudent.set(e.STUDENT_ID, list);
    });
    const firstYearMap = new Map<string, string>();
    byStudent.forEach((list, studentId) => {
      const sorted = [...list].sort((a, b) =>
        compareAcademicYears(a.ACADEMIC_YEAR, b.ACADEMIC_YEAR)
      );
      for (const e of sorted) {
        if (getEnrollmentInactiveTransition(e)) {
          firstYearMap.set(studentId, e.ACADEMIC_YEAR);
          break;
        }
      }
    });
    return firstYearMap;
  }, [db.ENROLLMENTS]);

  const yearlyTotalStats = useMemo(() => {
    const rows = allAcademicYears.map((yearName) => {
      const sem: 1 | 2 =
        yearName === db.SETTINGS.ACTIVE_YEAR ? db.SETTINGS.ACTIVE_SEMESTER : 2;
      const resolved = resolveStudentsForYear(
        db.STUDENTS,
        db.ENROLLMENTS,
        yearName,
        db.SETTINGS.ACTIVE_YEAR,
        sem,
        db.CLASSES
      );
      let total = 0;
      let male = 0;
      let female = 0;
      let active = 0;

      resolved.forEach((s) => {
        if (!s.inWorkingYear) return;
        const leftYear = firstInactiveYearByStudent.get(s.STUDENT_ID);
        if (leftYear && compareAcademicYears(yearName, leftYear) > 0) {
          return;
        }
        total++;
        if (s.GENDER === 'P') female++;
        else male++;
        if (s.STATUS === 'AKTIF') active++;
      });

      return { year: yearName, total, male, female, active };
    });
    const maxTotal = Math.max(1, ...rows.map((r) => r.total));
    return { rows, maxTotal };
  }, [
    allAcademicYears,
    db.STUDENTS,
    db.ENROLLMENTS,
    db.SETTINGS.ACTIVE_YEAR,
    db.SETTINGS.ACTIVE_SEMESTER,
    db.CLASSES,
    firstInactiveYearByStudent,
  ]);

  const incomingPerYearStats = useMemo(() => {
    const counts = new Map<string, { total: number; male: number; female: number }>();
    allAcademicYears.forEach((y) => counts.set(y, { total: 0, male: 0, female: 0 }));

    // Each unique student is counted once in their initial entry academic year,
    // so class promotions or class transfers in subsequent years are never counted.
    db.STUDENTS.forEach((s) => {
      const entryYear = resolveStudentEntryYear(
        s,
        db.ENROLLMENTS,
        db.SETTINGS.ACTIVE_YEAR
      );
      if (!entryYear) return;
      const bucket = counts.get(entryYear) || { total: 0, male: 0, female: 0 };
      bucket.total++;
      if (s.GENDER === 'P') bucket.female++;
      else bucket.male++;
      counts.set(entryYear, bucket);
    });

    const rows = allAcademicYears.map((y) => {
      const bucket = counts.get(y) || { total: 0, male: 0, female: 0 };
      return { year: y, ...bucket };
    });

    const rawMax = Math.max(0, ...rows.map((r) => r.total));
    const axisMax = rawMax === 0 ? 4 : rawMax % 2 === 0 ? rawMax : rawMax + 1;
    const totalIntakeAllYears = rows.reduce((acc, r) => acc + r.total, 0);
    return { rows, axisMax, rawMax, totalIntakeAllYears };
  }, [allAcademicYears, db.STUDENTS, db.ENROLLMENTS, db.SETTINGS.ACTIVE_YEAR]);

  const pictographData = useMemo(() => {
    const total = activeStudents.length;
    if (total === 0) {
      return {
        mode: 'empty' as const,
        total: 0,
        maleCount: 0,
        femaleCount: 0,
        malePct: 0,
        femalePct: 0,
        unitWeight: 1,
        icons: [] as Array<{ id: number; gender: 'L' | 'P' }>,
      };
    }

    const malePct = Math.round((maleCount / total) * 100);
    const femalePct = 100 - malePct;

    let maleIcons = maleCount;
    let femaleIcons = femaleCount;
    let unitWeight = 1;

    if (total > 50) {
      const slots = 50;
      unitWeight = total / slots;
      maleIcons = Math.round((maleCount / total) * slots);
      if (maleCount > 0 && maleIcons === 0) maleIcons = 1;
      if (femaleCount > 0 && maleIcons >= slots) maleIcons = slots - 1;
      femaleIcons = slots - maleIcons;
    }

    const icons: Array<{ id: number; gender: 'L' | 'P' }> = [];
    for (let i = 0; i < maleIcons; i++) {
      icons.push({ id: i, gender: 'L' });
    }
    for (let i = 0; i < femaleIcons; i++) {
      icons.push({ id: maleIcons + i, gender: 'P' });
    }

    return {
      mode: total <= 50 ? ('exact' as const) : ('scaled' as const),
      total,
      maleCount,
      femaleCount,
      malePct,
      femalePct,
      unitWeight,
      icons,
    };
  }, [activeStudents.length, maleCount, femaleCount]);

  const isLumina = theme === 'emerald-lumina';
  const isDark = theme === 'emerald-cyber' || theme === 'midnight-astral';

  const maleColor =
    theme === 'midnight-astral'
      ? '#38bdf8'
      : theme === 'emerald-cyber'
      ? '#34d399'
      : isLumina
      ? '#0F766E'
      : '#064e3b';

  const femaleColor =
    theme === 'midnight-astral'
      ? '#c084fc'
      : theme === 'emerald-cyber'
      ? '#fbbf24'
      : '#b45309';

  const kpiIconBoxClass =
    theme === 'midnight-astral'
      ? 'border-sky-400/30 bg-sky-400/10 text-sky-300'
      : theme === 'emerald-cyber'
      ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300'
      : isLumina
      ? 'rounded-2xl border-white/95 bg-gradient-to-br from-[#e7f8f4] to-[#cceee7] text-[#0F766E] shadow-[6px_8px_16px_rgba(15,118,110,0.12),inset_3px_3px_6px_rgba(255,255,255,0.96),inset_-3px_-3px_6px_rgba(15,118,110,0.14)]'
      : 'border-[#e6dcc6] bg-[#064e3b]/8 text-[#064e3b]';

  const ringStrokeColor =
    theme === 'midnight-astral'
      ? '#38bdf8'
      : theme === 'emerald-cyber'
      ? '#34d399'
      : isLumina
      ? '#0F766E'
      : '#c89b2b';

  const horizontalBarGradient =
    theme === 'midnight-astral'
      ? 'linear-gradient(90deg, #0284c7 0%, #38bdf8 55%, #818cf8 100%)'
      : theme === 'emerald-cyber'
      ? 'linear-gradient(90deg, #059669 0%, #10b981 55%, #5eead4 100%)'
      : isLumina
      ? 'linear-gradient(90deg, #064e3b 0%, #0F766E 55%, #14b8a6 100%)'
      : 'linear-gradient(90deg, #064e3b 0%, #0f766e 60%, #c89b2b 100%)';

  const lineAccentColor =
    theme === 'midnight-astral'
      ? '#38bdf8'
      : theme === 'emerald-cyber'
      ? '#2dd4bf'
      : isLumina
      ? '#0F766E'
      : '#064e3b';

  const ringRadius = 19;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringDashOffset = ringCircumference * (1 - reportProgress.pct / 100);

  return (
    <div className="relative min-h-[calc(100vh-5rem)]">
      <MosqueBackdrop />

      <div className="relative z-10 space-y-6">
        {/* 4 KPI Stat Cards with Cursor Spotlight */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <SpotlightCard className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-600">Total Siswa Aktif</span>
              <span className={`flex h-9 w-9 items-center justify-center rounded-xl border transition-transform duration-300 group-hover:scale-110 ${kpiIconBoxClass}`}>
                <Users className="h-4.5 w-4.5" />
              </span>
            </div>
            <p className="mt-3 font-mono text-3xl font-bold text-slate-900 tabular-nums">
              {activeStudents.length}
            </p>
            <p className="mt-1 text-xs text-slate-600">
              L: <span className="font-mono font-semibold">{maleCount}</span> · P:{' '}
              <span className="font-mono font-semibold">{femaleCount}</span>
            </p>
            <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-200/70 dark:bg-white/10">
              <div
                className="h-full rounded-full transition-all duration-500"
                style={{
                  width: `${activeStudents.length > 0 ? Math.round((maleCount / activeStudents.length) * 100) : 0}%`,
                  background: isLumina
                    ? 'linear-gradient(90deg, #0F766E, #14B8A6)'
                    : theme === 'midnight-astral'
                    ? 'linear-gradient(90deg, #38bdf8, #818cf8)'
                    : theme === 'emerald-cyber'
                    ? 'linear-gradient(90deg, #10b981, #5eead4)'
                    : '#064e3b',
                }}
              />
            </div>
          </SpotlightCard>

          <SpotlightCard className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-600">Jumlah Kelas</span>
              <span className={`flex h-9 w-9 items-center justify-center rounded-xl border transition-transform duration-300 group-hover:scale-110 ${kpiIconBoxClass}`}>
                <School className="h-4.5 w-4.5" />
              </span>
            </div>
            <p className="mt-3 font-mono text-3xl font-bold text-slate-900 tabular-nums">
              {yearClasses.length}
            </p>
            <p className="mt-1 text-xs text-slate-600">Tahun Ajaran {workingYear}</p>
            <p className="mt-2.5 font-mono text-[11px] font-medium text-[#064e3b]">
              Rata-rata{' '}
              {yearClasses.length > 0 ? Math.round(activeStudents.length / yearClasses.length) : 0}{' '}
              siswa/kelas
            </p>
          </SpotlightCard>

          <SpotlightCard className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-600">Mata Pelajaran</span>
              <span className={`flex h-9 w-9 items-center justify-center rounded-xl border transition-transform duration-300 group-hover:scale-110 ${kpiIconBoxClass}`}>
                <BookOpen className="h-4.5 w-4.5" />
              </span>
            </div>
            <p className="mt-3 font-mono text-3xl font-bold text-slate-900 tabular-nums">
              {activeSubjectsCount}
            </p>
            <p className="mt-1 text-xs text-slate-600">Aktif Multi-Jenjang</p>
            <p className="mt-2.5 font-mono text-[11px] font-medium text-[#064e3b]">
              Jenjang Utama: {db.SETTINGS.SCHOOL_LEVEL}
            </p>
          </SpotlightCard>

          <SpotlightCard className="p-5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <span className="text-xs font-semibold text-slate-600">
                  Progres Rapor Sem {db.SETTINGS.ACTIVE_SEMESTER}
                </span>
                <p className="mt-2 font-mono text-3xl font-bold text-slate-900 tabular-nums">
                  {reportProgress.pct}%
                </p>
              </div>
              <div className="relative flex h-12 w-12 shrink-0 items-center justify-center">
                <svg className="h-12 w-12 -rotate-90" viewBox="0 0 48 48">
                  <circle
                    cx="24"
                    cy="24"
                    r={ringRadius}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="4.5"
                    className="text-slate-200/80 dark:text-white/10"
                  />
                  <circle
                    cx="24"
                    cy="24"
                    r={ringRadius}
                    fill="none"
                    stroke={ringStrokeColor}
                    strokeWidth="4.5"
                    strokeLinecap="round"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={ringDashOffset}
                    className="transition-all duration-700 ease-out"
                  />
                </svg>
                <FileText className="absolute h-4 w-4 text-[#064e3b]" />
              </div>
            </div>
            <p className="mt-2 text-xs text-slate-600">
              <span className="font-mono font-semibold">{reportProgress.readyCount}</span> dari{' '}
              <span className="font-mono font-semibold">{reportProgress.total}</span> rapor siap cetak
            </p>
          </SpotlightCard>
        </div>

        {/* Middle Grid: Indonesia Province Map (Left) & Province/Regency Stats Table (Right) */}
        <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
          {/* Grafik Peta Sebaran Siswa per Provinsi (Kiri) */}
          <SpotlightCard spotlightSize={480} className="p-5 lg:col-span-7">
            <IndonesiaProvinceMap
              provinceStats={provinceStats}
              selectedProvince={selectedProvince}
              onSelectProvince={setSelectedProvince}
            />
          </SpotlightCard>

          {/* Statistik Siswa per Provinsi & Kabupaten (Kanan) */}
          <SpotlightCard spotlightSize={420} className="p-5 lg:col-span-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <MapPin className="h-4 w-4 text-[#064e3b]" />
                <h3 className="text-sm font-bold text-slate-900">
                  {selectedProvince
                    ? `Rincian Kab/Kota — ${selectedProvince}`
                    : 'Statistik Siswa per Provinsi'}
                </h3>
              </div>
              {selectedProvince ? (
                <button
                  type="button"
                  onClick={() => setSelectedProvince(null)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#d9ceb4] bg-white px-3 py-1.5 text-xs font-semibold text-[#064e3b] transition-colors hover:bg-[#f6f2e8]"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Semua Provinsi</span>
                </button>
              ) : (
                <span className="text-xs text-slate-600">
                  Klik baris untuk rincian kab/kota
                </span>
              )}
            </div>

            <div className="max-h-[420px] overflow-auto rounded-xl border border-[#e6dcc6] bg-white/80">
              <table className="w-full text-left text-sm">
                <thead className="sticky top-0 z-20 bg-[#064e3b] text-white">
                  <tr className="border-b border-[#042f24] bg-[#064e3b] text-xs font-semibold text-white">
                    <SortableTh
                      label={selectedProvince ? 'Kabupaten / Kota' : 'Provinsi'}
                      sortKey="region"
                      sort={geoSort}
                      onSort={(k, d) => setGeoSort((p) => toggleSort(p, k, d))}
                      className="px-3 py-2.5"
                    />
                    <SortableTh
                      label="L"
                      sortKey="male"
                      sort={geoSort}
                      onSort={(k, d) => setGeoSort((p) => toggleSort(p, k, d))}
                      defaultDir="desc"
                      align="right"
                      className="px-2.5 py-2.5 text-right"
                    />
                    <SortableTh
                      label="P"
                      sortKey="female"
                      sort={geoSort}
                      onSort={(k, d) => setGeoSort((p) => toggleSort(p, k, d))}
                      defaultDir="desc"
                      align="right"
                      className="px-2.5 py-2.5 text-right"
                    />
                    <SortableTh
                      label="Total"
                      sortKey="total"
                      sort={geoSort}
                      onSort={(k, d) => setGeoSort((p) => toggleSort(p, k, d))}
                      defaultDir="desc"
                      align="right"
                      className="px-3 py-2.5 text-right"
                    />
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e6dcc6]/70">
                  {!selectedProvince ? (
                    provinceStats.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-6 text-center text-xs text-slate-500">
                          Belum ada data siswa aktif pada tahun ajaran ini.
                        </td>
                      </tr>
                    ) : (
                      provinceStats.map((row) => (
                        <tr
                          key={row.province}
                          onClick={() => setSelectedProvince(row.province)}
                          className="cursor-pointer transition-colors hover:bg-[#064e3b]/5"
                        >
                          <td className="px-3 py-2.5 font-semibold text-[#064e3b] underline-offset-2 hover:underline">
                            {row.province}
                          </td>
                          <td className="px-2.5 py-2.5 text-right font-mono text-slate-900 tabular-nums">
                            {row.male}
                          </td>
                          <td className="px-2.5 py-2.5 text-right font-mono text-slate-900 tabular-nums">
                            {row.female}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono font-bold text-slate-900 tabular-nums">
                            {row.total}
                          </td>
                        </tr>
                      ))
                    )
                  ) : (
                    regencyStats.map((row) => (
                      <tr key={row.regency} className="hover:bg-white/50">
                        <td className="px-3 py-2.5 font-medium text-slate-900">{row.regency}</td>
                        <td className="px-2.5 py-2.5 text-right font-mono text-slate-900 tabular-nums">
                          {row.male}
                        </td>
                        <td className="px-2.5 py-2.5 text-right font-mono text-slate-900 tabular-nums">
                          {row.female}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-bold text-slate-900 tabular-nums">
                          {row.total}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </SpotlightCard>
        </div>

        {/* Lower Grid: Real-Data Visual Analytics Row (Bar Chart per Kelas & Donut Proporsi Siswa) */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <SpotlightCard spotlightSize={460} className="p-5 lg:col-span-7">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Distribusi Siswa Aktif per Kelas
                </h3>
                <p className="text-xs text-slate-600">
                  Tahun Ajaran <span className="font-mono">{workingYear}</span> ·{' '}
                  <span className="font-mono tabular-nums">{classDistribution.list.length}</span> kelas
                </p>
              </div>
              {hoveredClassId ? (
                (() => {
                  const info = classDistribution.list.find((c) => c.classId === hoveredClassId);
                  if (!info) return null;
                  return (
                    <div className="rounded-xl border border-[#e6dcc6] bg-white/85 px-3 py-1 font-mono text-[11px] font-semibold text-slate-800 shadow-2xs">
                      {info.name}: {info.total} siswa (L: {info.male}, P: {info.female})
                    </div>
                  );
                })()
              ) : (
                <div className="flex items-center gap-1.5 text-[11px] text-slate-600">
                  <span
                    className="inline-block h-3 w-3 rounded-sm"
                    style={{
                      background: 'linear-gradient(180deg, #dc2626 0%, #f97316 52%, #facc15 100%)',
                    }}
                  />
                  <span>Jumlah Siswa Aktif</span>
                </div>
              )}
            </div>

            {classDistribution.list.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#d9ceb4] p-6 text-center text-xs text-slate-600">
                Belum ada kelas aktif pada tahun ajaran {workingYear}.
              </div>
            ) : (
              <div className="relative pt-2">
                <div className="flex gap-2.5">
                  {/* Y-axis scale ticks */}
                  <div className="flex h-[206px] shrink-0 flex-col justify-between pb-6 text-right font-mono text-[10px] font-semibold text-slate-500 tabular-nums">
                    <span>{classDistribution.maxTotal}</span>
                    <span>{Math.round(classDistribution.maxTotal / 2)}</span>
                    <span>0</span>
                  </div>

                  {/* Vertical Columns Plot Area */}
                  <div className="relative flex-1 overflow-x-auto pb-1">
                    {/* Horizontal dashed grid lines */}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 top-2 bottom-[38px] flex flex-col justify-between"
                    >
                      <div className="w-full border-t border-dashed border-slate-300/60 dark:border-white/10" />
                      <div className="w-full border-t border-dashed border-slate-300/60 dark:border-white/10" />
                      <div className="w-full border-t border-slate-300/85 dark:border-white/20" />
                    </div>

                    <div className="relative z-10 flex min-w-full items-end justify-between gap-2 sm:gap-3">
                      {classDistribution.list.map((cls) => {
                        const pct = Math.round((cls.total / classDistribution.maxTotal) * 100);
                        const barHeightPct = cls.total > 0 ? Math.max(8, pct) : 2;
                        const isHovered = hoveredClassId === cls.classId;
                        return (
                          <div
                            key={cls.classId}
                            onMouseEnter={() => setHoveredClassId(cls.classId)}
                            onMouseLeave={() => setHoveredClassId(null)}
                            className="group/bar flex min-w-[44px] flex-1 cursor-pointer flex-col items-center"
                          >
                            {/* Plot track (180px) */}
                            <div className="flex h-[180px] w-full flex-col items-center justify-end">
                              <span
                                className={`mb-1 font-mono text-[11px] font-bold tabular-nums transition-transform duration-200 ${
                                  isHovered
                                    ? 'scale-110 text-red-600 dark:text-amber-300'
                                    : 'text-slate-900'
                                }`}
                              >
                                {cls.total}
                              </span>
                              <div className="flex h-[154px] w-full max-w-[46px] items-end justify-center rounded-t-xl bg-slate-200/45 p-0.5 dark:bg-white/[0.04]">
                                <div
                                  className="w-full rounded-t-lg shadow-[inset_0_1px_1px_rgba(255,255,255,0.45),0_4px_12px_rgba(220,38,38,0.18)] transition-all duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover/bar:scale-x-105 group-hover/bar:brightness-110"
                                  style={{
                                    height: `${barHeightPct}%`,
                                    background:
                                      cls.total > 0
                                        ? 'linear-gradient(180deg, #dc2626 0%, #f97316 52%, #facc15 100%)'
                                        : 'rgba(148, 163, 184, 0.35)',
                                  }}
                                />
                              </div>
                            </div>

                            {/* X-axis class name & level */}
                            <div className="mt-1.5 w-full text-center">
                              <p
                                className="truncate text-[11px] font-bold text-slate-800"
                                title={`${cls.name} (${cls.level})`}
                              >
                                {cls.name}
                              </p>
                              <p className="truncate font-mono text-[10px] text-slate-500">
                                {cls.level}
                              </p>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </SpotlightCard>

          <SpotlightCard spotlightSize={420} className="flex flex-col justify-between p-5 lg:col-span-5">
            <div>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Komposisi Siswa (Pictograph)
                  </h3>
                  <p className="text-xs text-slate-600">
                    Tahun Ajaran <span className="font-mono">{workingYear}</span> ·{' '}
                    <span className="font-mono tabular-nums">{pictographData.total}</span> siswa aktif
                  </p>
                </div>
                {hoveredGender && pictographData.total > 0 && (
                  <div className="font-mono text-[11px] font-semibold text-slate-800 tabular-nums">
                    {hoveredGender === 'L'
                      ? `Putra: ${pictographData.maleCount} (${pictographData.malePct}%)`
                      : `Putri: ${pictographData.femaleCount} (${pictographData.femalePct}%)`}
                  </div>
                )}
              </div>

              {/* Legend & Numeric Breakdown */}
              <div className="mt-4 grid grid-cols-2 gap-4 border-b border-[#e6dcc6]/80 pb-3.5">
                <button
                  type="button"
                  onMouseEnter={() => setHoveredGender('L')}
                  onMouseLeave={() => setHoveredGender(null)}
                  onFocus={() => setHoveredGender('L')}
                  onBlur={() => setHoveredGender(null)}
                  className="no-hud flex items-center gap-2.5 text-left transition-opacity"
                  style={{ opacity: hoveredGender === 'P' ? 0.5 : 1 }}
                >
                  <svg
                    viewBox="0 0 24 28"
                    className="h-7 w-6 shrink-0"
                    style={{ color: maleColor }}
                    aria-hidden="true"
                  >
                    <path
                      d="M7.5 4.5C7.5 3.1 9.4 2.2 12 2.2s4.5.9 4.5 2.3V6h-9V4.5z"
                      fill="currentColor"
                      opacity="0.82"
                    />
                    <circle cx="12" cy="9.2" r="3.4" fill="currentColor" />
                    <path
                      d="M5.5 24.5c0-4.2 2.9-7 6.5-7s6.5 2.8 6.5 7v1.3H5.5v-1.3z"
                      fill="currentColor"
                    />
                  </svg>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-700">Putra (L)</p>
                    <p className="font-mono text-base font-bold text-slate-900 tabular-nums">
                      {pictographData.maleCount}{' '}
                      <span className="text-xs font-medium text-slate-600">
                        ({pictographData.malePct}%)
                      </span>
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onMouseEnter={() => setHoveredGender('P')}
                  onMouseLeave={() => setHoveredGender(null)}
                  onFocus={() => setHoveredGender('P')}
                  onBlur={() => setHoveredGender(null)}
                  className="no-hud flex items-center gap-2.5 text-left transition-opacity"
                  style={{ opacity: hoveredGender === 'L' ? 0.5 : 1 }}
                >
                  <svg
                    viewBox="0 0 24 28"
                    className="h-7 w-6 shrink-0"
                    style={{ color: femaleColor }}
                    aria-hidden="true"
                  >
                    <path
                      d="M12 2.5c-3.4 0-5.8 2.6-5.8 6.4 0 2 .6 3.5 1.3 4.6h9c.7-1.1 1.3-2.6 1.3-4.6 0-3.8-2.4-6.4-5.8-6.4z"
                      fill="currentColor"
                      opacity="0.88"
                    />
                    <circle cx="12" cy="8.8" r="2.7" fill={isDark ? '#06241c' : '#ffffff'} opacity="0.92" />
                    <path
                      d="M5 24.5c0-4.3 3.1-7.2 7-7.2s7 2.9 7 7.2v1.3H5v-1.3z"
                      fill="currentColor"
                    />
                  </svg>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-700">Putri (P)</p>
                    <p className="font-mono text-base font-bold text-slate-900 tabular-nums">
                      {pictographData.femaleCount}{' '}
                      <span className="text-xs font-medium text-slate-600">
                        ({pictographData.femalePct}%)
                      </span>
                    </p>
                  </div>
                </button>
              </div>

              {/* Pictograph Icon Matrix */}
              {pictographData.mode === 'empty' ? (
                <div className="mt-4 rounded-xl border border-dashed border-[#d9ceb4] p-6 text-center text-xs text-slate-600">
                  Belum ada data siswa aktif pada tahun ajaran {workingYear}.
                </div>
              ) : (
                <div
                  className="mt-4 grid grid-cols-10 gap-x-1.5 gap-y-2.5"
                  role="img"
                  aria-label={`Pictograph komposisi siswa: ${pictographData.maleCount} putra dan ${pictographData.femaleCount} putri`}
                >
                  {pictographData.icons.map((item) => {
                    const isMale = item.gender === 'L';
                    const dimmed = hoveredGender !== null && hoveredGender !== item.gender;
                    return (
                      <div
                        key={item.id}
                        onMouseEnter={() => setHoveredGender(item.gender)}
                        onMouseLeave={() => setHoveredGender(null)}
                        title={
                          isMale
                            ? `Putra: ${pictographData.maleCount} siswa (${pictographData.malePct}%)`
                            : `Putri: ${pictographData.femaleCount} siswa (${pictographData.femalePct}%)`
                        }
                        className="flex cursor-pointer items-center justify-center transition-all duration-150"
                        style={{
                          color: isMale ? maleColor : femaleColor,
                          opacity: dimmed ? 0.25 : 1,
                          transform:
                            hoveredGender === item.gender ? 'scale(1.12)' : 'scale(1)',
                        }}
                      >
                        {isMale ? (
                          <svg viewBox="0 0 24 28" className="h-6 w-5" aria-hidden="true">
                            <path
                              d="M7.5 4.5C7.5 3.1 9.4 2.2 12 2.2s4.5.9 4.5 2.3V6h-9V4.5z"
                              fill="currentColor"
                              opacity="0.82"
                            />
                            <circle cx="12" cy="9.2" r="3.4" fill="currentColor" />
                            <path
                              d="M5.5 24.5c0-4.2 2.9-7 6.5-7s6.5 2.8 6.5 7v1.3H5.5v-1.3z"
                              fill="currentColor"
                            />
                          </svg>
                        ) : (
                          <svg viewBox="0 0 24 28" className="h-6 w-5" aria-hidden="true">
                            <path
                              d="M12 2.5c-3.4 0-5.8 2.6-5.8 6.4 0 2 .6 3.5 1.3 4.6h9c.7-1.1 1.3-2.6 1.3-4.6 0-3.8-2.4-6.4-5.8-6.4z"
                              fill="currentColor"
                              opacity="0.88"
                            />
                            <circle
                              cx="12"
                              cy="8.8"
                              r="2.7"
                              fill={isDark ? '#06241c' : '#ffffff'}
                              opacity="0.92"
                            />
                            <path
                              d="M5 24.5c0-4.3 3.1-7.2 7-7.2s7 2.9 7 7.2v1.3H5v-1.3z"
                              fill="currentColor"
                            />
                          </svg>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {pictographData.mode !== 'empty' && (
              <p className="mt-4 border-t border-[#e6dcc6]/70 pt-3 font-mono text-[11px] text-slate-600 tabular-nums">
                {pictographData.mode === 'exact'
                  ? `Skala 1 ikon = 1 siswa · Total ${pictographData.total} siswa aktif`
                  : `Skala 1 ikon ≈ ${pictographData.unitWeight.toFixed(1)} siswa (50 unit = ${pictographData.total} siswa)`}
              </p>
            )}
          </SpotlightCard>
        </div>

        {/* Bottom Analytics Row: Total Siswa per Tahun Ajaran (Horizontal Bar) & Siswa Masuk per Tahun Ajaran (Line Chart) */}
        <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
          {/* Horizontal Bar Chart: Jumlah Total Siswa di Tahun Ajaran */}
          <SpotlightCard spotlightSize={440} className="flex flex-col justify-between p-5 lg:col-span-6">
            <div>
              <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Total Siswa per Tahun Ajaran
                  </h3>
                  <p className="text-xs text-slate-600">
                    Jumlah seluruh siswa terdaftar di tiap tahun ajaran
                  </p>
                </div>
                {hoveredYearBar ? (
                  (() => {
                    const info = yearlyTotalStats.rows.find((r) => r.year === hoveredYearBar);
                    if (!info) return null;
                    return (
                      <div className="font-mono text-[11px] font-semibold text-slate-800 tabular-nums">
                        {info.year}: {info.total} siswa (L: {info.male}, P: {info.female})
                      </div>
                    );
                  })()
                ) : (
                  <span className="font-mono text-[11px] text-slate-600 tabular-nums">
                    {yearlyTotalStats.rows.length} tahun ajaran
                  </span>
                )}
              </div>

              {yearlyTotalStats.rows.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#d9ceb4] p-6 text-center text-xs text-slate-600">
                  Belum ada data tahun ajaran terdaftar.
                </div>
              ) : (
                <div className="space-y-3">
                  {yearlyTotalStats.rows.map((row) => {
                    const widthPct =
                      row.total > 0
                        ? Math.max(6, Math.round((row.total / yearlyTotalStats.maxTotal) * 100))
                        : 0;
                    const isWorking = row.year === workingYear;
                    const isHovered = hoveredYearBar === row.year;
                    return (
                      <div
                        key={row.year}
                        onMouseEnter={() => setHoveredYearBar(row.year)}
                        onMouseLeave={() => setHoveredYearBar(null)}
                        className="group/hbar flex cursor-pointer items-center gap-3"
                      >
                        <div className="w-24 shrink-0">
                          <span
                            className={`font-mono text-xs tabular-nums ${
                              isWorking
                                ? 'font-bold text-[#064e3b]'
                                : 'font-semibold text-slate-700'
                            }`}
                          >
                            {row.year}
                          </span>
                          {isWorking && (
                            <span className="block text-[10px] font-medium text-slate-500">
                              Dipilih
                            </span>
                          )}
                        </div>

                        <div className="relative h-7 flex-1 overflow-hidden rounded-lg bg-slate-200/55 dark:bg-white/[0.06]">
                          {row.total > 0 && (
                            <div
                              className="h-full rounded-lg transition-all duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover/hbar:brightness-110"
                              style={{
                                width: `${widthPct}%`,
                                background: horizontalBarGradient,
                                opacity: hoveredYearBar && !isHovered ? 0.65 : 1,
                              }}
                            />
                          )}
                        </div>

                        <div className="w-16 shrink-0 text-right font-mono text-xs font-bold text-slate-900 tabular-nums">
                          {row.total}
                          <span className="ml-1 text-[10px] font-normal text-slate-500">
                            siswa
                          </span>
                        </div>
                      </div>
                    );
                  })}

                  {/* Horizontal scale ticks aligned with bar track */}
                  <div className="flex items-center gap-3 pt-1">
                    <div className="w-24 shrink-0" />
                    <div className="flex flex-1 justify-between border-t border-slate-300/70 pt-1.5 font-mono text-[10px] text-slate-500 tabular-nums dark:border-white/15">
                      <span>0</span>
                      <span>{Math.round(yearlyTotalStats.maxTotal / 2)}</span>
                      <span>{yearlyTotalStats.maxTotal}</span>
                    </div>
                    <div className="w-16 shrink-0" />
                  </div>
                </div>
              )}
            </div>

            {yearlyTotalStats.rows.length > 0 && (
              <p className="mt-4 border-t border-[#e6dcc6]/70 pt-3 font-mono text-[11px] text-slate-600 tabular-nums">
                Puncak populasi:{' '}
                {(() => {
                  const peak = [...yearlyTotalStats.rows].sort((a, b) => b.total - a.total)[0];
                  return peak ? `${peak.year} (${peak.total} siswa)` : '-';
                })()}
              </p>
            )}
          </SpotlightCard>

          {/* Line Chart: Jumlah Siswa Masuk di Tiap Tahun Ajaran */}
          <SpotlightCard spotlightSize={440} className="flex flex-col justify-between p-5 lg:col-span-6">
            <div>
              <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Siswa Masuk per Tahun Ajaran
                  </h3>
                  <p className="text-xs text-slate-600">
                    Siswa baru masuk (kenaikan &amp; pindah kelas tidak dihitung)
                  </p>
                </div>
                {hoveredIntakeYear ? (
                  (() => {
                    const info = incomingPerYearStats.rows.find((r) => r.year === hoveredIntakeYear);
                    if (!info) return null;
                    return (
                      <div className="font-mono text-[11px] font-semibold text-slate-800 tabular-nums">
                        {info.year}: +{info.total} masuk (L: {info.male}, P: {info.female})
                      </div>
                    );
                  })()
                ) : (
                  <span className="font-mono text-[11px] text-slate-600 tabular-nums">
                    Total {incomingPerYearStats.totalIntakeAllYears} siswa tercatat
                  </span>
                )}
              </div>

              {incomingPerYearStats.rows.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#d9ceb4] p-6 text-center text-xs text-slate-600">
                  Belum ada data siswa masuk per tahun ajaran.
                </div>
              ) : (
                (() => {
                  const rows = incomingPerYearStats.rows;
                  const svgW = 540;
                  const svgH = 210;
                  const padL = 42;
                  const padR = 34;
                  const padT = 24;
                  const padB = 34;
                  const plotW = svgW - padL - padR;
                  const plotH = svgH - padT - padB;
                  const axisMax = incomingPerYearStats.axisMax;
                  const midTick = Math.round(axisMax / 2);

                  const points = rows.map((r, i) => {
                    const x =
                      rows.length === 1
                        ? padL + plotW / 2
                        : padL + (i / (rows.length - 1)) * plotW;
                    const y = padT + plotH - (r.total / axisMax) * plotH;
                    return { ...r, x, y };
                  });

                  const linePath = points
                    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
                    .join(' ');

                  const areaPath =
                    points.length > 0
                      ? `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${points[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
                      : '';

                  const hoveredPt = hoveredIntakeYear
                    ? points.find((p) => p.year === hoveredIntakeYear)
                    : null;

                  return (
                    <div className="w-full overflow-x-auto">
                      <svg
                        viewBox={`0 0 ${svgW} ${svgH}`}
                        className="h-auto w-full min-w-[320px] select-none"
                        role="img"
                        aria-label="Grafik garis jumlah siswa masuk tiap tahun ajaran"
                      >
                        <defs>
                          <linearGradient id="intakeAreaGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor={lineAccentColor} stopOpacity="0.28" />
                            <stop offset="100%" stopColor={lineAccentColor} stopOpacity="0.02" />
                          </linearGradient>
                        </defs>

                        {/* Horizontal Y-Axis Gridlines & Ticks */}
                        {[
                          { val: axisMax, y: padT, dashed: true },
                          { val: midTick, y: padT + plotH / 2, dashed: true },
                          { val: 0, y: padT + plotH, dashed: false },
                        ].map((tick) => (
                          <g key={tick.val}>
                            <line
                              x1={padL}
                              y1={tick.y}
                              x2={svgW - padR}
                              y2={tick.y}
                              stroke="currentColor"
                              strokeWidth="1"
                              strokeDasharray={tick.dashed ? '4 4' : undefined}
                              className={
                                tick.dashed
                                  ? 'text-slate-300/75 dark:text-white/15'
                                  : 'text-slate-300 dark:text-white/25'
                              }
                            />
                            <text
                              x={padL - 8}
                              y={tick.y + 3.5}
                              textAnchor="end"
                              fill="currentColor"
                              className="font-mono text-[10px] font-semibold text-slate-500"
                            >
                              {tick.val}
                            </text>
                          </g>
                        ))}

                        {/* Area Fill */}
                        {points.length > 1 && (
                          <path d={areaPath} fill="url(#intakeAreaGrad)" />
                        )}

                        {/* Connecting Line */}
                        {points.length > 1 && (
                          <path
                            d={linePath}
                            fill="none"
                            stroke={lineAccentColor}
                            strokeWidth="2.75"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        )}

                        {/* Active Hover Vertical Guide */}
                        {hoveredPt && (
                          <line
                            x1={hoveredPt.x}
                            y1={padT}
                            x2={hoveredPt.x}
                            y2={padT + plotH}
                            stroke={lineAccentColor}
                            strokeWidth="1"
                            strokeDasharray="3 3"
                            opacity="0.6"
                          />
                        )}

                        {/* Nodes, Value Labels, X-Axis Labels, and Hover Zones */}
                        {points.map((pt, i) => {
                          const isHovered = hoveredIntakeYear === pt.year;
                          const isWorking = pt.year === workingYear;
                          const hitLeft =
                            i === 0 ? padL - 14 : (points[i - 1].x + pt.x) / 2;
                          const hitRight =
                            i === points.length - 1
                              ? svgW - padR + 14
                              : (pt.x + points[i + 1].x) / 2;
                          const hitWidth = Math.max(8, hitRight - hitLeft);

                          return (
                            <g
                              key={pt.year}
                              className="cursor-pointer"
                              onMouseEnter={() => setHoveredIntakeYear(pt.year)}
                              onMouseLeave={() => setHoveredIntakeYear(null)}
                            >
                              {/* Invisible hit column for easy hover */}
                              <rect
                                x={hitLeft}
                                y={padT - 12}
                                width={hitWidth}
                                height={plotH + 40}
                                fill="transparent"
                              />

                              {/* Outer Halo when hovered */}
                              {isHovered && (
                                <circle
                                  cx={pt.x}
                                  cy={pt.y}
                                  r="9"
                                  fill={lineAccentColor}
                                  opacity="0.22"
                                />
                              )}

                              {/* Data Point Circle */}
                              <circle
                                cx={pt.x}
                                cy={pt.y}
                                r={isHovered ? 5.5 : 4.2}
                                fill={isDark ? '#06241c' : '#ffffff'}
                                stroke={lineAccentColor}
                                strokeWidth="2.5"
                              />

                              {/* Value Label Above Point */}
                              <text
                                x={pt.x}
                                y={Math.max(12, pt.y - 10)}
                                textAnchor="middle"
                                fill="currentColor"
                                className={`font-mono text-[11px] font-bold ${
                                  isHovered ? 'text-[#064e3b]' : 'text-slate-800'
                                }`}
                              >
                                {pt.total}
                              </text>

                              {/* X-Axis Academic Year Label */}
                              <text
                                x={pt.x}
                                y={padT + plotH + 18}
                                textAnchor="middle"
                                fill="currentColor"
                                className={`font-mono text-[10px] ${
                                  isWorking
                                    ? 'font-bold text-[#064e3b]'
                                    : 'font-medium text-slate-600'
                                }`}
                              >
                                {pt.year}
                              </text>
                            </g>
                          );
                        })}
                      </svg>
                    </div>
                  );
                })()
              )}
            </div>

            {incomingPerYearStats.rows.length > 0 && (
              <p className="mt-4 border-t border-[#e6dcc6]/70 pt-3 font-mono text-[11px] text-slate-600 tabular-nums">
                Masuk tahun {workingYear}:{' '}
                {incomingPerYearStats.rows.find((r) => r.year === workingYear)?.total ?? 0}{' '}
                siswa baru
              </p>
            )}
          </SpotlightCard>
        </div>
      </div>
    </div>
  );
};
