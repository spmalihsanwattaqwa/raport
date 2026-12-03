import React from 'react';
import type {
  ERaporDatabase,
  PromotionResult,
  ReportThirdSignatureMode,
  SchoolClass,
  Student,
} from '../types';
import {
  formatTahfidzJuzArabic,
  getGradeCategory,
  getPromotionTextArabic,
  numberToArabicWords,
  toArabicDigits,
} from '../utils/arabic';
import { formatDateDDMMYYYY } from '../utils/date';
import { applyScoreRounding, formatScoreNumber } from '../utils/score';
import { resolveStudentsForYear } from '../utils/students';

interface ArabicReportSheetProps {
  db: Omit<ERaporDatabase, 'initialized'>;
  student: Student;
  schoolClass: SchoolClass;
  semester: 1 | 2;
  academicYear: string;
  classSize: number;
  hideEmptySubjects?: boolean;
  thirdSignatureMode?: ReportThirdSignatureMode;
}

function formatTahfidzTypeArabic(raw: string | undefined): string {
  const v = String(raw || '').trim();
  if (!v || v === 'Binnadzor') return 'بالنظر';
  if (v === 'Yanbua') return 'ينبعاء';
  if (v === 'Bil Ghoib') return 'بالغيب';
  return v;
}

export const ArabicReportSheet: React.FC<ArabicReportSheetProps> = ({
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
  const isFemale = student.GENDER === 'P';
  const roundingMode = db.SETTINGS.SCORE_ROUNDING || 'DECIMAL';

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
  const rightSubjects = subjects.slice(0, half);
  const leftSubjects = subjects.slice(half);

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
    const prev = classSubjectStats.get(sc.SUBJECT_ID) || { sum: 0, count: 0 };
    classSubjectStats.set(sc.SUBJECT_ID, {
      sum: prev.sum + sc.FINAL_SCORE,
      count: prev.count + 1,
    });
  });

  const classAverageBySubject = new Map<string, number>();
  classSubjectStats.forEach((stat, subjectId) => {
    if (stat.count > 0) {
      classAverageBySubject.set(
        subjectId,
        applyScoreRounding(stat.sum / stat.count, roundingMode)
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

  const scoredValues = subjects
    .map((sub) => scoreMap.get(sub.SUBJECT_ID)?.FINAL_SCORE ?? null)
    .filter((v): v is number => v !== null);
  const computedTotal = applyScoreRounding(
    scoredValues.reduce((acc, v) => acc + v, 0),
    roundingMode
  );
  const computedAvg =
    scoredValues.length > 0
      ? applyScoreRounding(computedTotal / scoredValues.length, roundingMode)
      : 0;

  const totalScore = recap?.TOTAL_SCORE ?? computedTotal;
  const averageScore = recap?.AVERAGE_SCORE ?? computedAvg;
  const rank = recap?.RANK ?? 0;
  const predicateCat = getGradeCategory(averageScore, db.SETTINGS.GRADE_CATEGORIES, student.GENDER);
  const predicateArab = recap?.PREDICATE || predicateCat?.labelArab || '-';

  const tahfidzScore = note?.TAHFIDZ_SCORE ?? null;
  const tahfidzWords =
    tahfidzScore !== null
      ? formatTahfidzJuzArabic(applyScoreRounding(tahfidzScore, roundingMode))
      : '-';

  const hasExtras = extras.length > 0;

  const promotionResult: PromotionResult =
    recap?.PROMOTION_STATUS || enrollment?.PROMOTION_RESULT || 'BELUM';
  const nextClass = enrollment?.NEXT_CLASS_ID
    ? db.CLASSES.find((c) => c.CLASS_ID === enrollment.NEXT_CLASS_ID)
    : undefined;
  const promotionText = getPromotionTextArabic(
    promotionResult,
    student.GENDER,
    nextClass?.CLASS_NAME
  );

  const rowCount = Math.max(rightSubjects.length, leftSubjects.length);
  const isDense = rowCount > 10;

  return (
    <div
      dir="rtl"
      data-paper-sheet="true"
      className="print-page-break font-arabic mx-auto box-border flex w-full max-w-[210mm] flex-col justify-between bg-white p-[7mm] text-black print:min-h-[276mm] print:w-full print:max-w-none print:p-0"
      style={{ fontSize: isDense ? '14px' : '15px', lineHeight: isDense ? 1.3 : 1.38 }}
    >
      <div className="space-y-2">
        {/* Title ONLY — No school letterhead */}
        <div className="border-b-2 border-black pb-1.5 text-center">
          <h1 className="text-[24px] font-bold tracking-normal text-black">
            {isFemale ? 'كشف درجات الطالبة' : 'كشف درجات الطالب'}
          </h1>
        </div>

        {/* 2-Column Student Identity Header */}
        <div className="grid grid-cols-2 gap-x-5 border border-black px-3 py-2 text-[14.5px] text-black">
          {/* Right Column (First in RTL) */}
          <div className="space-y-0.5">
            <div className="flex items-baseline gap-1.5">
              <span className="w-[100px] shrink-0">
                {isFemale ? 'اسم الطالبة' : 'اسم الطالب'} :
              </span>
              <span dir="ltr" className="font-sans text-[13px] font-bold uppercase text-black">
                {student.NAME}
              </span>
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="w-[100px] shrink-0">اسم الأب :</span>
              <span dir="ltr" className="font-sans text-[13px] font-bold uppercase text-black">
                {student.FATHER_NAME || '-'}
              </span>
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="w-[100px] shrink-0">العام الدراسي :</span>
              <span className="font-bold text-black">{toArabicDigits(academicYear)}</span>
            </div>
          </div>

          {/* Left Column (Second in RTL) */}
          <div className="space-y-0.5">
            <div className="flex items-baseline gap-1.5">
              <span className="w-[132px] shrink-0">الفصل :</span>
              <span dir="ltr" className="font-sans text-[13px] font-bold uppercase text-black">
                {schoolClass.CLASS_NAME}
              </span>
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="w-[132px] shrink-0">
                رقم القيد <span dir="ltr" className="font-sans text-[11.5px]">NIS/NISN</span> :
              </span>
              <span dir="ltr" className="font-sans text-[13px] font-bold uppercase text-black">
                {student.NIS || '-'} / {student.NISN || '-'}
              </span>
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="w-[132px] shrink-0">الفصل الدراسي :</span>
              <span className="font-bold text-black">
                {semester === 1 ? 'الأول' : 'الثاني'}
              </span>
            </div>
          </div>
        </div>

        {/* Table 1: تحفيظ القرآن (1 Baris Ringkas) */}
        <div>
          <div className="mb-1 text-[15px] font-bold text-black">تحفيظ القرآن</div>
          <table className="w-full border-collapse border border-black text-[14.5px] text-black">
            <tbody>
              <tr>
                <td className="w-[14%] border border-black bg-neutral-100 px-2 py-1 font-bold">
                  البرنامج
                </td>
                <td className="w-[15%] border border-black px-2 py-1 text-center font-bold">
                  {formatTahfidzTypeArabic(note?.TAHFIDZ_TYPE)}
                </td>
                <td className="w-[11%] border border-black bg-neutral-100 px-2 py-1 font-bold">
                  الدرجة
                </td>
                <td className="w-[10%] border border-black px-2 py-1 text-center text-[15px] font-bold">
                  {tahfidzScore !== null
                    ? toArabicDigits(formatScoreNumber(tahfidzScore, roundingMode))
                    : '-'}
                </td>
                <td className="w-[12%] border border-black bg-neutral-100 px-2 py-1 font-bold">
                  بالحروف
                </td>
                <td className="w-[38%] border border-black px-2.5 py-1 font-semibold">
                  {tahfidzWords}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Table 2: أ. درجات المواد الدراسية (No, Nama Mapel, Rata-rata Kelas, Nilai Mapel, Terbilang) */}
        <div>
          <div className="mb-1 text-[15.5px] font-bold text-black">أ. درجات المواد الدراسية</div>
          <div className="grid w-full grid-cols-2 gap-x-1.5">
            {[
              { list: rightSubjects, offset: 0, keyPrefix: 'r' },
              { list: leftSubjects, offset: half, keyPrefix: 'l' },
            ].map(({ list, offset, keyPrefix }) => (
              <table
                key={keyPrefix}
                className={`w-full table-auto border-collapse border border-black text-black ${
                  isDense ? 'text-[13.5px]' : 'text-[14.5px]'
                }`}
              >
                <thead>
                  <tr className="bg-neutral-100">
                    <th className="w-[1%] whitespace-nowrap border border-black px-1 py-1.5 text-center font-bold">
                      م
                    </th>
                    <th className="border border-black px-1.5 py-1.5 text-right font-bold">
                      المادة
                    </th>
                    <th className="w-[1%] whitespace-nowrap border border-black px-1.5 py-1.5 text-center font-bold">
                      معدل الفصل
                    </th>
                    <th className="w-[1%] whitespace-nowrap border border-black px-1.5 py-1.5 text-center font-bold">
                      الدرجة
                    </th>
                    <th className="border border-black px-1.5 py-1.5 text-right font-bold">
                      بالحروف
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
                          <td className={`whitespace-nowrap border border-black px-1.5 ${cellPad}`}>&nbsp;</td>
                          <td className={`whitespace-nowrap border border-black px-1.5 ${cellPad}`}>&nbsp;</td>
                          <td className={`border border-black px-1.5 ${cellPad}`}>&nbsp;</td>
                        </tr>
                      );
                    }
                    const sc = scoreMap.get(sub.SUBJECT_ID);
                    const fin = sc?.FINAL_SCORE ?? null;
                    const classAvg = classAverageBySubject.get(sub.SUBJECT_ID);
                    return (
                      <tr key={sub.SUBJECT_ID}>
                        <td className={`whitespace-nowrap border border-black px-1 ${cellPad} text-center`}>
                          {toArabicDigits(offset + idx + 1)}
                        </td>
                        <td className={`border border-black px-1.5 ${cellPad} font-semibold`}>
                          {sub.SUBJECT_NAME_ARAB}
                        </td>
                        <td className={`whitespace-nowrap border border-black px-1.5 ${cellPad} text-center font-bold`}>
                          {classAvg !== undefined
                            ? toArabicDigits(formatScoreNumber(classAvg, roundingMode))
                            : '-'}
                        </td>
                        <td className={`whitespace-nowrap border border-black px-1.5 ${cellPad} text-center font-bold`}>
                          {fin !== null
                            ? toArabicDigits(formatScoreNumber(fin, roundingMode))
                            : '-'}
                        </td>
                        <td
                          className={`border border-black px-1.5 ${cellPad} ${
                            isDense ? 'text-[12px]' : 'text-[13px]'
                          }`}
                        >
                          {fin !== null
                            ? numberToArabicWords(applyScoreRounding(fin, roundingMode))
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

        {/* Table 3: ب. خلاصة النتائج (1 Baris Ringkas) */}
        <div>
          <div className="mb-1 text-[15px] font-bold text-black">ب. خلاصة النتائج</div>
          <table className="w-full border-collapse border border-black text-[14px] text-black">
            <tbody>
              <tr>
                <td className="w-[11%] border border-black bg-neutral-100 px-2 py-1 font-bold">
                  المجموع
                </td>
                <td className="w-[10%] border border-black px-2 py-1 text-center text-[15px] font-bold">
                  {toArabicDigits(formatScoreNumber(totalScore, roundingMode))}
                </td>
                <td className="w-[10%] border border-black bg-neutral-100 px-2 py-1 font-bold">
                  المعدل
                </td>
                <td className="w-[10%] border border-black px-2 py-1 text-center text-[15px] font-bold">
                  {toArabicDigits(formatScoreNumber(averageScore, roundingMode))}
                </td>
                <td className="w-[11%] border border-black bg-neutral-100 px-2 py-1 font-bold">
                  الترتيب
                </td>
                <td className="w-[16%] border border-black px-2 py-1 text-center font-bold">
                  {rank > 0
                    ? `${toArabicDigits(rank)} من ${toArabicDigits(classSize)}`
                    : '-'}
                </td>
                <td className="w-[15%] border border-black bg-neutral-100 px-2 py-1 font-bold">
                  التقدير العام
                </td>
                <td className="w-[17%] border border-black px-2 py-1 text-center font-bold">
                  {averageScore > 0 ? predicateArab : '-'}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Table 4 & 5 Side by Side: ج. كشف الغياب & د. الشخصية */}
        <div className="grid grid-cols-2 gap-x-2.5">
          {/* Right in RTL: ج. كشف الغياب */}
          <div>
            <div className="mb-1 text-[15px] font-bold text-black">ج. كشف الغياب</div>
            <table className="w-full border-collapse border border-black text-[14px] text-black">
              <tbody>
                <tr>
                  <td className="w-[50%] border border-black bg-neutral-100 px-2.5 py-1 font-bold">
                    مرض
                  </td>
                  <td className="border border-black px-2.5 py-1 text-center font-bold">
                    {toArabicDigits(note?.SICK ?? 0)} أيام
                  </td>
                </tr>
                <tr>
                  <td className="border border-black bg-neutral-100 px-2.5 py-1 font-bold">
                    إذن
                  </td>
                  <td className="border border-black px-2.5 py-1 text-center font-bold">
                    {toArabicDigits(note?.PERMISSION ?? 0)} أيام
                  </td>
                </tr>
                <tr>
                  <td className="border border-black bg-neutral-100 px-2.5 py-1 font-bold">
                    {isFemale ? 'غائبة بدون عذر' : 'غائب بدون عذر'}
                  </td>
                  <td className="border border-black px-2.5 py-1 text-center font-bold">
                    {toArabicDigits(note?.ABSENT ?? 0)} أيام
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* Left in RTL: د. الشخصية */}
          <div>
            <div className="mb-1 text-[15px] font-bold text-black">د. الشخصية</div>
            <table className="w-full border-collapse border border-black text-[14px] text-black">
              <tbody>
                <tr>
                  <td className="w-[50%] border border-black bg-neutral-100 px-2.5 py-1 font-bold">
                    السلوك
                  </td>
                  <td className="border border-black px-2.5 py-1 text-center font-bold">
                    {note?.SYAKHSIYAH_SULUK || 'جيد جداً'}
                  </td>
                </tr>
                <tr>
                  <td className="border border-black bg-neutral-100 px-2.5 py-1 font-bold">
                    النظافة
                  </td>
                  <td className="border border-black px-2.5 py-1 text-center font-bold">
                    {note?.SYAKHSIYAH_NADHAFAH || 'جيد جداً'}
                  </td>
                </tr>
                <tr>
                  <td className="border border-black bg-neutral-100 px-2.5 py-1 font-bold">
                    المواظبة
                  </td>
                  <td className="border border-black px-2.5 py-1 text-center font-bold">
                    {note?.SYAKHSIYAH_MUWAZHABAH || 'جيد جداً'}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* Conditional Extracurricular: هـ. الأنشطة الإضافية (ONLY when student has >= 1 extracurricular) */}
        {hasExtras && (
          <div>
            <div className="mb-1 text-[15px] font-bold text-black">هـ. الأنشطة الإضافية</div>
            <table className="w-full border-collapse border border-black text-[13.5px] text-black">
              <thead>
                <tr className="bg-neutral-100">
                  <th className="w-[32px] border border-black px-1.5 py-1 text-center font-bold">
                    م
                  </th>
                  <th className="w-[32%] border border-black px-2.5 py-1 text-right font-bold">
                    النشاط
                  </th>
                  <th className="w-[18%] border border-black px-2.5 py-1 text-center font-bold">
                    التقدير
                  </th>
                  <th className="border border-black px-2.5 py-1 text-right font-bold">
                    البيان
                  </th>
                </tr>
              </thead>
              <tbody>
                {extras.map((ex, idx) => (
                  <tr key={ex.EXTRA_ID}>
                    <td className="border border-black px-1.5 py-1 text-center">
                      {toArabicDigits(idx + 1)}
                    </td>
                    <td className="border border-black px-2.5 py-1 font-semibold">
                      {ex.ACTIVITY}
                    </td>
                    <td className="border border-black px-2.5 py-1 text-center font-bold">
                      {ex.PREDICATE}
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
            <div className="border border-black px-3 py-1.5 text-[13.5px]">
              <span className="font-bold">ملاحظات المعلم: </span>
              <span dir="auto">{note?.NOTE || 'حافظ على اجتهادك ومواظبتك في طلب العلم.'}</span>
            </div>
            <div className="border-2 border-black px-3 py-1.5 text-[14px]">
              <span className="font-bold">قرار النقل: </span>
              <span className="font-bold">{promotionText}</span>
            </div>
          </div>
        ) : (
          <div className="border border-black px-3 py-1.5 text-[13.5px]">
            <span className="font-bold">ملاحظات المعلم: </span>
            <span dir="auto">{note?.NOTE || 'حافظ على اجتهادك ومواظبتك في طلب العلم.'}</span>
          </div>
        )}
      </div>

      {/* Footer: Date + 3 Equal Signature Columns with generous space */}
      <div className="pt-2.5">
        {/* Report City & Date Line: Tanggal di sebelah kanan nama kota ([Tanggal dd/mm/yyyy huruf Latin], [Kota]) */}
        <div className="mb-2 flex justify-end text-[14px] text-black">
          <div className="text-center font-bold">
            <span dir="ltr" className="font-sans text-[13px]">
              {formatDateDDMMYYYY(db.SETTINGS.REPORT_DATE)}
            </span>
            <span>، </span>
            <span dir="ltr" className="font-sans text-[13px]">
              {db.SETTINGS.CITY || 'Kota'}
            </span>
          </div>
        </div>

        {/* 3 Equal Signature Columns: Pengasuh Pondok, Kepala Sekolah, Pilihan Tanda Tangan Ke-3 */}
        <div className="grid grid-cols-3 gap-4 text-center text-[14px] text-black">
          <div>
            <p className="relative z-10 text-[14.5px] font-bold">شيخ المعهد</p>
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
            <p dir="ltr" className="relative z-10 font-sans text-[12.5px] font-bold underline">
              {db.SETTINGS.SHEIKH_NAME}
            </p>
          </div>

          <div>
            <p className="relative z-10 text-[14.5px] font-bold">مدير المعادلة</p>
            <div className={`my-0.5 ${isDense ? 'h-[64px]' : 'h-[76px]'}`} />
            <p dir="ltr" className="relative z-10 font-sans text-[12.5px] font-bold underline">
              {db.SETTINGS.PRINCIPAL_NAME}
            </p>
            {db.SETTINGS.PRINCIPAL_NIP && (
              <p dir="ltr" className="relative z-10 font-sans text-[11px]">
                NIP. {db.SETTINGS.PRINCIPAL_NIP}
              </p>
            )}
          </div>

          {activeThirdSignatureMode === 'KOSONG' ? (
            <div />
          ) : (
            <div>
              <p className="relative z-10 text-[14.5px] font-bold">
                {activeThirdSignatureMode === 'WALI_SISWA'
                  ? isFemale
                    ? 'ولي الطالبة'
                    : 'ولي الطالب'
                  : 'معلم الفصل'}
              </p>
              <div className={`my-0.5 ${isDense ? 'h-[64px]' : 'h-[76px]'}`} />
              <p dir="ltr" className="relative z-10 font-sans text-[12.5px] font-bold underline">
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
