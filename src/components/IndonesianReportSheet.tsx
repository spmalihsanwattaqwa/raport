import React from 'react';
import type {
  ERaporDatabase,
  PromotionResult,
  ReportThirdSignatureMode,
  SchoolClass,
  Student,
} from '../types';
import { formatDateDDMMYYYY } from '../utils/date';
import {
  formatTahfidzJuzIndonesian,
  formatTahfidzTypeIndonesian,
  getGradePredicateIndonesian,
  getPromotionTextIndonesian,
  numberToIndonesianWords,
  translatePredicateToIndonesian,
} from '../utils/indonesian';
import {
  applyScoreRounding,
  convertGradeCategoriesForScale,
  convertScore,
  formatScoreNumber,
} from '../utils/score';
import { resolveStudentsForYear } from '../utils/students';
import { formatSubjectName } from '../utils/text';

interface IndonesianReportSheetProps {
  db: Omit<ERaporDatabase, 'initialized'>;
  student: Student;
  schoolClass: SchoolClass;
  semester: 1 | 2;
  academicYear: string;
  classSize: number;
  hideEmptySubjects?: boolean;
  thirdSignatureMode?: ReportThirdSignatureMode;
}

export const IndonesianReportSheet: React.FC<IndonesianReportSheetProps> = ({
  db,
  student,
  schoolClass,
  semester,
  academicYear,
  classSize,
  hideEmptySubjects = false,
  thirdSignatureMode,
}) => {
  const activeThirdSignatureMode: ReportThirdSignatureMode =
    thirdSignatureMode || db.SETTINGS.REPORT_SIGNATURE_OPTION || 'WALI_KELAS';
  const waliSiswaName =
    student.WALI_NAME?.trim() ||
    student.FATHER_NAME?.trim() ||
    student.MOTHER_NAME?.trim() ||
    student.PARENT_NAME?.trim() ||
    '-';
  const roundingMode = db.SETTINGS.SCORE_ROUNDING || 'DECIMAL';
  const convertedConfig = { ...db.SETTINGS, SCORE_ROUNDING: 'ROUND' as const };

  const scoreMap = new Map(
    db.SCORES.filter(
      (sc) =>
        sc.STUDENT_ID === student.STUDENT_ID &&
        sc.SEMESTER === semester &&
        sc.ACADEMIC_YEAR === academicYear
    ).map((sc) => [sc.SUBJECT_ID, sc])
  );

  const levelSubjects = [...db.SUBJECTS]
    .filter(
      (s) =>
        s.ACTIVE &&
        s.LEVEL.split(',')
          .map((x) => x.trim())
          .includes(schoolClass.LEVEL)
    )
    .sort((a, b) => a.DISPLAY_ORDER - b.DISPLAY_ORDER);

  const subjects = hideEmptySubjects
    ? levelSubjects.filter((s) => {
        const fin = scoreMap.get(s.SUBJECT_ID)?.FINAL_SCORE;
        return fin !== null && fin !== undefined;
      })
    : levelSubjects;

  const half = Math.ceil(subjects.length / 2);
  const leftSubjects = subjects.slice(0, half);
  const rightSubjects = subjects.slice(half);

  const activeClassStudentIds = new Set(
    resolveStudentsForYear(
      db.STUDENTS,
      db.ENROLLMENTS,
      academicYear,
      db.SETTINGS.ACTIVE_YEAR,
      semester,
      db.CLASSES
    )
      .filter((s) => s.inWorkingYear && s.STATUS === 'AKTIF' && s.CLASS_ID === schoolClass.CLASS_ID)
      .map((s) => s.STUDENT_ID)
  );

  const classSubjectStats = new Map<string, { sum: number; count: number }>();
  db.SCORES.forEach((sc) => {
    if (sc.SEMESTER !== semester || sc.ACADEMIC_YEAR !== academicYear) return;
    if (sc.FINAL_SCORE === null || sc.FINAL_SCORE === undefined) return;
    const belongsToClass =
      activeClassStudentIds.size > 0
        ? activeClassStudentIds.has(sc.STUDENT_ID)
        : sc.CLASS_ID === schoolClass.CLASS_ID;
    if (!belongsToClass) return;
    const convertedVal = convertScore(sc.FINAL_SCORE, convertedConfig);
    const prev = classSubjectStats.get(sc.SUBJECT_ID) || { sum: 0, count: 0 };
    classSubjectStats.set(sc.SUBJECT_ID, {
      sum: prev.sum + convertedVal,
      count: prev.count + 1,
    });
  });

  const classAverageBySubject = new Map<string, number>();
  classSubjectStats.forEach((stat, subjectId) => {
    if (stat.count > 0) {
      classAverageBySubject.set(
        subjectId,
        applyScoreRounding(stat.sum / stat.count, 'ROUND')
      );
    }
  });

  const recap = db.RECAP.find(
    (r) =>
      r.STUDENT_ID === student.STUDENT_ID &&
      r.CLASS_ID === schoolClass.CLASS_ID &&
      r.SEMESTER === semester &&
      r.ACADEMIC_YEAR === academicYear
  );

  const note = db.TEACHER_NOTES.find(
    (n) =>
      n.STUDENT_ID === student.STUDENT_ID &&
      n.SEMESTER === semester &&
      n.ACADEMIC_YEAR === academicYear
  );

  const extras = db.EXTRACURRICULAR.filter(
    (e) =>
      e.STUDENT_ID === student.STUDENT_ID &&
      e.SEMESTER === semester &&
      e.ACADEMIC_YEAR === academicYear &&
      e.ACTIVITY.trim() !== ''
  );

  const enrollment = db.ENROLLMENTS.find(
    (e) =>
      e.STUDENT_ID === student.STUDENT_ID &&
      e.CLASS_ID === schoolClass.CLASS_ID &&
      e.ACADEMIC_YEAR === academicYear
  );

  const convertedSubjectValues = subjects
    .map((sub) => {
      const fin = scoreMap.get(sub.SUBJECT_ID)?.FINAL_SCORE ?? null;
      return fin !== null ? convertScore(fin, convertedConfig) : null;
    })
    .filter((v): v is number => v !== null);

  const totalConverted = applyScoreRounding(
    convertedSubjectValues.reduce((acc, v) => acc + v, 0),
    'ROUND'
  );
  const averageConverted =
    convertedSubjectValues.length > 0
      ? applyScoreRounding(totalConverted / convertedSubjectValues.length, 'ROUND')
      : 0;
  const rank = recap?.RANK ?? 0;

  const targetMax = Number(db.SETTINGS.CONVERSION_TARGET_MAX ?? 95);
  const gradeCatsMax = Math.max(
    0,
    ...(db.SETTINGS.GRADE_CATEGORIES || []).map((c) => Number(c.max) || 0)
  );
  const effectiveGradeCategories =
    targetMax > 10 && gradeCatsMax <= 10
      ? convertGradeCategoriesForScale(db.SETTINGS.GRADE_CATEGORIES, 'PULUHAN')
      : targetMax <= 10 && gradeCatsMax > 10
        ? convertGradeCategoriesForScale(db.SETTINGS.GRADE_CATEGORIES, 'SATUAN')
        : db.SETTINGS.GRADE_CATEGORIES;

  const predicateIndo = getGradePredicateIndonesian(averageConverted, effectiveGradeCategories);

  const tahfidzScore = note?.TAHFIDZ_SCORE ?? null;
  const tahfidzWords =
    tahfidzScore !== null
      ? formatTahfidzJuzIndonesian(applyScoreRounding(tahfidzScore, roundingMode))
      : '-';

  const hasExtras = extras.length > 0;

  const promotionResult: PromotionResult =
    recap?.PROMOTION_STATUS || enrollment?.PROMOTION_RESULT || 'BELUM';
  const nextClass = enrollment?.NEXT_CLASS_ID
    ? db.CLASSES.find((c) => c.CLASS_ID === enrollment.NEXT_CLASS_ID)
    : undefined;
  const promotionText = getPromotionTextIndonesian(promotionResult, nextClass?.CLASS_NAME);

  const rowCount = Math.max(leftSubjects.length, rightSubjects.length);
  const isDense = rowCount > 10;

  return (
    <div
      dir="ltr"
      data-paper-sheet="true"
      className="print-page-break mx-auto box-border flex w-full max-w-[210mm] flex-col justify-between bg-white p-[7mm] font-sans text-black print:min-h-[276mm] print:w-full print:max-w-none print:p-0"
      style={{ fontSize: isDense ? '11.5px' : '12.5px', lineHeight: isDense ? 1.28 : 1.35 }}
    >
      <div className="space-y-2">
        {/* Title ONLY — No school letterhead (matches ArabicReportSheet layout) */}
        <div className="border-b-2 border-black pb-1.5 text-center">
          <h1 className="text-[19px] font-bold tracking-wide text-black uppercase">
            Laporan Hasil Belajar Siswa
          </h1>
        </div>

        {/* 2-Column Student Identity Header */}
        <div className="grid grid-cols-2 gap-x-5 border border-black px-3 py-2 text-[12px] text-black">
          {/* Left Column */}
          <div className="space-y-0.5">
            <div className="flex items-baseline gap-1.5">
              <span className="w-[106px] shrink-0">Nama Siswa</span>
              <span>:</span>
              <span className="font-bold uppercase text-black">{student.NAME}</span>
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="w-[106px] shrink-0">Nama Ayah</span>
              <span>:</span>
              <span className="font-bold uppercase text-black">{student.FATHER_NAME || '-'}</span>
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="w-[106px] shrink-0">Tahun Ajaran</span>
              <span>:</span>
              <span className="font-bold text-black">{academicYear}</span>
            </div>
          </div>

          {/* Right Column */}
          <div className="space-y-0.5">
            <div className="flex items-baseline gap-1.5">
              <span className="w-[118px] shrink-0">Kelas</span>
              <span>:</span>
              <span className="font-bold uppercase text-black">{schoolClass.CLASS_NAME}</span>
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="w-[118px] shrink-0">NIS / NISN</span>
              <span>:</span>
              <span className="font-bold uppercase text-black">
                {student.NIS || '-'} / {student.NISN || '-'}
              </span>
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="w-[118px] shrink-0">Semester</span>
              <span>:</span>
              <span className="font-bold text-black">
                {semester === 1 ? '1 (Ganjil)' : '2 (Genap)'}
              </span>
            </div>
          </div>
        </div>

        {/* Table 1: Tahfidz Al-Qur'an (1 Compact Row) */}
        <div>
          <div className="mb-1 text-[12.5px] font-bold text-black">Tahfidz Al-Qur&apos;an</div>
          <table className="w-full border-collapse border border-black text-[11.5px] text-black">
            <tbody>
              <tr>
                <td className="w-[12%] border border-black bg-neutral-100 px-2 py-1 font-bold">
                  Program
                </td>
                <td className="w-[16%] border border-black px-2 py-1 text-center font-bold">
                  {formatTahfidzTypeIndonesian(note?.TAHFIDZ_TYPE)}
                </td>
                <td className="w-[10%] border border-black bg-neutral-100 px-2 py-1 font-bold">
                  Nilai
                </td>
                <td className="w-[10%] border border-black px-2 py-1 text-center text-[12.5px] font-bold tabular-nums">
                  {tahfidzScore !== null
                    ? formatScoreNumber(tahfidzScore, roundingMode)
                    : '-'}
                </td>
                <td className="w-[13%] border border-black bg-neutral-100 px-2 py-1 font-bold">
                  Terbilang
                </td>
                <td className="w-[39%] border border-black px-2.5 py-1 font-semibold">
                  {tahfidzWords}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Table 2: A. Nilai Mata Pelajaran (2 Side-by-Side Tables) */}
        <div>
          <div className="mb-1 text-[12.5px] font-bold text-black">A. Nilai Mata Pelajaran</div>
          <div className="grid w-full grid-cols-2 gap-x-1.5">
            {[
              { list: leftSubjects, offset: 0, keyPrefix: 'l' },
              { list: rightSubjects, offset: half, keyPrefix: 'r' },
            ].map(({ list, offset, keyPrefix }) => (
              <table
                key={keyPrefix}
                className={`w-full table-auto border-collapse border border-black text-black ${
                  isDense ? 'text-[10.5px]' : 'text-[11px]'
                }`}
              >
                <thead>
                  <tr className="bg-neutral-100">
                    <th className="w-[1%] whitespace-nowrap border border-black px-1 py-1.5 text-center font-bold">
                      No
                    </th>
                    <th className="border border-black px-1.5 py-1.5 text-left font-bold">
                      Mata Pelajaran
                    </th>
                    <th className="w-[1%] whitespace-nowrap border border-black px-1 py-1.5 text-center leading-tight font-bold">
                      Rata²
                    </th>
                    <th className="w-[1%] whitespace-nowrap border border-black px-1.5 py-1.5 text-center font-bold">
                      Nilai
                    </th>
                    <th className="border border-black px-1.5 py-1.5 text-left font-bold">
                      Terbilang
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {Array.from({ length: rowCount }).map((_, idx) => {
                    const sub = list[idx];
                    const cellPad = isDense ? 'py-1.5' : 'py-2';
                    if (!sub) {
                      return (
                        <tr key={`empty-${keyPrefix}-${idx}`}>
                          <td className={`whitespace-nowrap border border-black px-1 ${cellPad} text-center`}>&nbsp;</td>
                          <td className={`border border-black px-1.5 ${cellPad}`}>&nbsp;</td>
                          <td className={`whitespace-nowrap border border-black px-1 ${cellPad}`}>&nbsp;</td>
                          <td className={`whitespace-nowrap border border-black px-1.5 ${cellPad}`}>&nbsp;</td>
                          <td className={`border border-black px-1.5 ${cellPad}`}>&nbsp;</td>
                        </tr>
                      );
                    }
                    const sc = scoreMap.get(sub.SUBJECT_ID);
                    const fin = sc?.FINAL_SCORE ?? null;
                    const convertedFin = fin !== null ? convertScore(fin, convertedConfig) : null;
                    const classAvg = classAverageBySubject.get(sub.SUBJECT_ID);
                    return (
                      <tr key={sub.SUBJECT_ID}>
                        <td className={`whitespace-nowrap border border-black px-1 ${cellPad} text-center tabular-nums`}>
                          {offset + idx + 1}
                        </td>
                        <td className={`border border-black px-1.5 ${cellPad} leading-tight font-semibold`}>
                          {formatSubjectName(sub.SUBJECT_NAME)}
                        </td>
                        <td className={`whitespace-nowrap border border-black px-1 ${cellPad} text-center font-bold tabular-nums`}>
                          {classAvg !== undefined
                            ? formatScoreNumber(classAvg, 'ROUND')
                            : '-'}
                        </td>
                        <td className={`whitespace-nowrap border border-black px-1.5 ${cellPad} text-center font-bold tabular-nums`}>
                          {convertedFin !== null
                            ? formatScoreNumber(convertedFin, 'ROUND')
                            : '-'}
                        </td>
                        <td
                          className={`border border-black px-1.5 ${cellPad} leading-tight ${
                            isDense ? 'text-[9.5px]' : 'text-[10px]'
                          }`}
                        >
                          {convertedFin !== null
                            ? numberToIndonesianWords(convertedFin)
                            : '-'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ))}
          </div>
        </div>

        {/* Table 3: B. Ringkasan Hasil Belajar (1 Compact Row) */}
        <div>
          <div className="mb-1 text-[12.5px] font-bold text-black">B. Ringkasan Hasil Belajar</div>
          <table className="w-full border-collapse border border-black text-[11.5px] text-black">
            <tbody>
              <tr>
                <td className="w-[10%] border border-black bg-neutral-100 px-2 py-1 font-bold">
                  Jumlah
                </td>
                <td className="w-[12%] border border-black px-2 py-1 text-center text-[12.5px] font-bold tabular-nums">
                  {formatScoreNumber(totalConverted, 'ROUND')}
                </td>
                <td className="w-[12%] border border-black bg-neutral-100 px-2 py-1 font-bold">
                  Rata-rata
                </td>
                <td className="w-[10%] border border-black px-2 py-1 text-center text-[12.5px] font-bold tabular-nums">
                  {formatScoreNumber(averageConverted, 'ROUND')}
                </td>
                <td className="w-[11%] border border-black bg-neutral-100 px-2 py-1 font-bold">
                  Peringkat
                </td>
                <td className="w-[15%] border border-black px-2 py-1 text-center font-bold tabular-nums">
                  {rank > 0 ? `${rank} dari ${classSize}` : '-'}
                </td>
                <td className="w-[12%] border border-black bg-neutral-100 px-2 py-1 font-bold">
                  Predikat
                </td>
                <td className="w-[18%] border border-black px-2 py-1 text-center font-bold">
                  {averageConverted > 0 ? predicateIndo : '-'}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Table 4 & 5 Side by Side: C. Ketidakhadiran & D. Kepribadian */}
        <div className="grid grid-cols-2 gap-x-2.5">
          {/* Left: C. Ketidakhadiran */}
          <div>
            <div className="mb-1 text-[12.5px] font-bold text-black">C. Ketidakhadiran</div>
            <table className="w-full border-collapse border border-black text-[11.5px] text-black">
              <tbody>
                <tr>
                  <td className="w-[55%] border border-black bg-neutral-100 px-2.5 py-1 font-bold">
                    Sakit
                  </td>
                  <td className="border border-black px-2.5 py-1 text-center font-bold tabular-nums">
                    {note?.SICK ?? 0} hari
                  </td>
                </tr>
                <tr>
                  <td className="border border-black bg-neutral-100 px-2.5 py-1 font-bold">
                    Izin
                  </td>
                  <td className="border border-black px-2.5 py-1 text-center font-bold tabular-nums">
                    {note?.PERMISSION ?? 0} hari
                  </td>
                </tr>
                <tr>
                  <td className="border border-black bg-neutral-100 px-2.5 py-1 font-bold">
                    Tanpa Keterangan
                  </td>
                  <td className="border border-black px-2.5 py-1 text-center font-bold tabular-nums">
                    {note?.ABSENT ?? 0} hari
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* Right: D. Kepribadian */}
          <div>
            <div className="mb-1 text-[12.5px] font-bold text-black">D. Kepribadian</div>
            <table className="w-full border-collapse border border-black text-[11.5px] text-black">
              <tbody>
                <tr>
                  <td className="w-[50%] border border-black bg-neutral-100 px-2.5 py-1 font-bold">
                    Perilaku (Suluk)
                  </td>
                  <td className="border border-black px-2.5 py-1 text-center font-bold">
                    {translatePredicateToIndonesian(
                      note?.SYAKHSIYAH_SULUK || 'جيد جداً',
                      db.SETTINGS.SYAKHSIYAH_CATEGORIES
                    )}
                  </td>
                </tr>
                <tr>
                  <td className="border border-black bg-neutral-100 px-2.5 py-1 font-bold">
                    Kebersihan
                  </td>
                  <td className="border border-black px-2.5 py-1 text-center font-bold">
                    {translatePredicateToIndonesian(
                      note?.SYAKHSIYAH_NADHAFAH || 'جيد جداً',
                      db.SETTINGS.SYAKHSIYAH_CATEGORIES
                    )}
                  </td>
                </tr>
                <tr>
                  <td className="border border-black bg-neutral-100 px-2.5 py-1 font-bold">
                    Kedisiplinan
                  </td>
                  <td className="border border-black px-2.5 py-1 text-center font-bold">
                    {translatePredicateToIndonesian(
                      note?.SYAKHSIYAH_MUWAZHABAH || 'جيد جداً',
                      db.SETTINGS.SYAKHSIYAH_CATEGORIES
                    )}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* Conditional Extracurricular: E. Kegiatan Ekstrakurikuler */}
        {hasExtras && (
          <div>
            <div className="mb-1 text-[12.5px] font-bold text-black">
              E. Kegiatan Ekstrakurikuler
            </div>
            <table className="w-full border-collapse border border-black text-[11.5px] text-black">
              <thead>
                <tr className="bg-neutral-100">
                  <th className="w-[32px] border border-black px-1.5 py-1 text-center font-bold">
                    No
                  </th>
                  <th className="w-[32%] border border-black px-2.5 py-1 text-left font-bold">
                    Kegiatan
                  </th>
                  <th className="w-[18%] border border-black px-2.5 py-1 text-center font-bold">
                    Predikat
                  </th>
                  <th className="border border-black px-2.5 py-1 text-left font-bold">
                    Keterangan
                  </th>
                </tr>
              </thead>
              <tbody>
                {extras.map((ex, idx) => (
                  <tr key={ex.EXTRA_ID}>
                    <td className="border border-black px-1.5 py-1 text-center tabular-nums">
                      {idx + 1}
                    </td>
                    <td className="border border-black px-2.5 py-1 font-semibold">
                      {ex.ACTIVITY}
                    </td>
                    <td className="border border-black px-2.5 py-1 text-center font-bold">
                      {translatePredicateToIndonesian(ex.PREDICATE, db.SETTINGS.EXTRA_CATEGORIES)}
                    </td>
                    <td className="border border-black px-2.5 py-1">{ex.DESCRIPTION || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Teacher Note & Promotion Decision (Side by side in Semester 2) */}
        {semester === 2 ? (
          <div className="grid grid-cols-2 gap-x-2.5">
            <div className="border border-black px-3 py-1.5 text-[11.5px]">
              <span className="font-bold">Catatan Wali Kelas: </span>
              <span dir="auto">
                {note?.NOTE ||
                  'Pertahankan prestasi, kerajinan, dan kesungguhan dalam menuntut ilmu.'}
              </span>
            </div>
            <div className="border-2 border-black px-3 py-1.5 text-[12px]">
              <span className="font-bold">Keputusan: </span>
              <span className="font-bold">{promotionText}</span>
            </div>
          </div>
        ) : (
          <div className="border border-black px-3 py-1.5 text-[11.5px]">
            <span className="font-bold">Catatan Wali Kelas: </span>
            <span dir="auto">
              {note?.NOTE ||
                'Pertahankan prestasi, kerajinan, dan kesungguhan dalam menuntut ilmu.'}
            </span>
          </div>
        )}
      </div>

      {/* Footer: City & Date + 3 Equal Signature Columns */}
      <div className="pt-2.5">
        <div className="mb-2 flex justify-end text-[12px] text-black">
          <div className="text-center font-bold">
            <span>{db.SETTINGS.CITY || 'Kota'}, </span>
            <span>{formatDateDDMMYYYY(db.SETTINGS.REPORT_DATE)}</span>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-4 text-center text-[12px] text-black">
          <div>
            <p className="relative z-10 text-[12.5px] font-bold">Pengasuh Pondok</p>
            <div
              className={`relative z-0 my-0.5 flex items-center justify-center overflow-hidden py-1 ${
                isDense ? 'h-[64px]' : 'h-[76px]'
              }`}
            >
              {db.SETTINGS.SHEIKH_SIGNATURE && (
                <img
                  src={db.SETTINGS.SHEIKH_SIGNATURE}
                  alt="Tanda tangan Pengasuh"
                  className="max-h-full max-w-[155px] object-contain mix-blend-multiply"
                />
              )}
            </div>
            <p className="relative z-10 text-[12px] font-bold underline">{db.SETTINGS.SHEIKH_NAME}</p>
          </div>

          <div>
            <p className="relative z-10 text-[12.5px] font-bold">Kepala Muadalah</p>
            <div className={`my-0.5 ${isDense ? 'h-[64px]' : 'h-[76px]'}`} />
            <p className="relative z-10 text-[12px] font-bold underline">{db.SETTINGS.PRINCIPAL_NAME}</p>
            {db.SETTINGS.PRINCIPAL_NIP && (
              <p className="relative z-10 text-[10.5px]">NIP. {db.SETTINGS.PRINCIPAL_NIP}</p>
            )}
          </div>

          {activeThirdSignatureMode === 'KOSONG' ? (
            <div />
          ) : (
            <div>
              <p className="relative z-10 text-[12.5px] font-bold">
                {activeThirdSignatureMode === 'WALI_SISWA' ? 'Wali Siswa' : 'Wali Kelas'}
              </p>
              <div className={`my-0.5 ${isDense ? 'h-[64px]' : 'h-[76px]'}`} />
              <p className="relative z-10 text-[12px] font-bold underline">
                {activeThirdSignatureMode === 'WALI_SISWA'
                  ? waliSiswaName
                  : schoolClass.HOMEROOM_TEACHER || '-'}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
