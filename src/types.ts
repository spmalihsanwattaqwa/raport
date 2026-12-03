export type UserRole = 'ADMIN' | 'WALI_KELAS' | 'GURU' | 'KEPALA_SEKOLAH';
export type SchoolLevel = 'WUSTHA' | 'ULYA' | "'ALY";
export type Gender = 'L' | 'P';
export type StudentStatus = 'AKTIF' | 'NONAKTIF';
export type WaliMode = 'AYAH' | 'IBU' | 'ORANG_TUA_LAIN' | 'ORANG_TUA' | 'MANUAL';
export type RankBasis = 'TOTAL' | 'AVERAGE';
export type ScoreRoundingMode = 'ROUND' | 'DECIMAL';
export type ScoreScaleMode = 'SATUAN' | 'PULUHAN';
export type PromotionResult = 'BELUM' | 'NAIK' | 'TINGGAL' | 'LULUS' | 'PINDAH';
export type GraduationPath = '' | 'KE_ULYA' | 'KHIDMAH' | 'PINDAH';
export type TahfidzType = 'ينبعاء' | 'بالنظر' | 'بالغيب';
export type ReportThirdSignatureMode = 'WALI_KELAS' | 'WALI_SISWA' | 'KOSONG';

export interface GradeCategory {
  min: number;
  max: number;
  labelArab: string;
  labelIndo: string;
}

export interface PredicateOption {
  labelArab: string;
  labelIndo: string;
}

export interface AssessmentCategory {
  id: string;
  name: string;
  weight: number;
  locked?: boolean;
}

export type IjazahFontFamily =
  | 'times'
  | 'georgia'
  | 'garamond'
  | 'playfair'
  | 'sans'
  | 'arial'
  | 'mono'
  | 'arabic';

export interface IjazahFieldConfig {
  id: string;
  label: string;
  text?: string;
  xMm: number;
  yMm: number;
  widthMm: number;
  align: 'left' | 'center' | 'right';
  fontSizePt: number;
  fontFamily: IjazahFontFamily;
  fontWeight: 'normal' | 'semibold' | 'bold';
  italic?: boolean;
  color?: string;
  visible?: boolean;
}

export interface IjazahTemplateConfig {
  showBorder: boolean;
  showWatermark: boolean;
  showEmblem: boolean;
  showPhotoBox: boolean;
  showStudentPhoto: boolean;
  showUnderlines: boolean;
  blankoOnly: boolean;
  emblemYMm: number;
  emblemSizeMm: number;
  photoBoxXMm: number;
  photoBoxYMm: number;
  fields: Record<string, IjazahFieldConfig>;
}

export interface SchoolSettings {
  SCHOOL_NAME: string;
  SCHOOL_LEVEL: SchoolLevel;
  STATISTIC_NUMBER?: string;
  NPSN: string;
  IJAZAH_CONFIG?: IjazahTemplateConfig;
  SCHOOL_ADDRESS: string;
  CITY: string;
  SHEIKH_NAME: string;
  SHEIKH_SIGNATURE: string; // base64 PNG/JPG
  PRINCIPAL_NAME: string;
  PRINCIPAL_NIP: string;
  ACTIVE_YEAR: string;
  ACTIVE_SEMESTER: 1 | 2;
  REPORT_DATE: string; // YYYY-MM-DD
  REPORT_SIGNATURE_OPTION?: ReportThirdSignatureMode;
  LOGO_FILE_ID: string; // base64 or URL
  PTS_WEIGHT: number; // default 30
  PAS_WEIGHT: number; // default 70
  ASSESSMENT_CATEGORIES?: AssessmentCategory[];
  RANK_BASIS: RankBasis; // 'TOTAL' | 'AVERAGE'
  SCORE_ROUNDING: ScoreRoundingMode; // 'ROUND' | 'DECIMAL'
  SCORE_SCALE?: ScoreScaleMode; // 'SATUAN' (1-10) | 'PULUHAN' (10-100)
  CONVERSION_ORIG_MIN: number;
  CONVERSION_ORIG_MAX: number;
  CONVERSION_TARGET_MIN: number;
  CONVERSION_TARGET_MAX: number;
  GRADE_CATEGORIES: GradeCategory[];
  SYAKHSIYAH_CATEGORIES: PredicateOption[];
  EXTRA_CATEGORIES: PredicateOption[];
  APPS_SCRIPT_WEBHOOK_URL: string;
  APPS_SCRIPT_SYNC_KEY: string;
  GOOGLE_SHEET_NAME: string;
  GOOGLE_SHEET_URL: string;
  GOOGLE_AUTO_SYNC: boolean;
  GOOGLE_LAST_SYNC: string;
  SYNC_PENDING?: boolean;
  LOCAL_MODIFIED_AT?: string;
}

export interface AcademicYear {
  YEAR_ID: string;
  YEAR_NAME: string;
  ACTIVE_SEMESTER: 1 | 2;
  IS_ACTIVE: boolean;
}

export interface User {
  USER_ID: string;
  NAME: string;
  EMAIL: string;
  USERNAME: string;
  PASSWORD_HASH: string;
  SALT: string;
  ROLE: UserRole;
  SCHOOL_LEVEL: string;
  ACTIVE: boolean;
}

export type PublicUser = Omit<User, 'PASSWORD_HASH' | 'SALT'>;

export interface SchoolClass {
  CLASS_ID: string;
  LEVEL: SchoolLevel;
  GRADE: string;
  CLASS_NAME: string;
  HOMEROOM_TEACHER: string;
  ACADEMIC_YEAR: string;
  ACTIVE: boolean;
}

export interface PesantrenHistoryItem {
  name: string;
  address: string;
  entryYear: string;
  exitYear: string;
}

export interface StudentAchievementItem {
  title: string;
  category: string;
  level: string;
  year: string;
  notes: string;
}

export interface StudentMedicalItem {
  description: string;
}

export interface KkFamilyMember {
  no: number;
  nama_lengkap: string;
  nik: string;
  jenis_kelamin: string;
  tempat_lahir: string;
  tanggal_lahir: string;
  agama: string;
  pendidikan: string;
  jenis_pekerjaan: string;
  status_perkawinan: string;
  status_hubungan_keluarga: string;
  kewarganegaraan: string;
  nama_ayah: string;
  nama_ibu: string;
}

export interface KkExtractedData {
  no_kk: string;
  nama_kepala_keluarga: string;
  alamat: string;
  rt_rw: string;
  desa_kelurahan: string;
  kecamatan: string;
  kabupaten_kota: string;
  provinsi: string;
  kode_pos: string;
  anggota_keluarga: KkFamilyMember[];
}

export interface Student {
  STUDENT_ID: string;
  NIS: string;
  NISN: string;
  NIK: string;
  KK_NUMBER: string;
  NAME: string;
  FATHER_NAME: string;
  MOTHER_NAME: string;
  FATHER_DECEASED?: boolean;
  MOTHER_DECEASED?: boolean;
  GENDER: Gender;
  BIRTH_PLACE: string;
  BIRTH_DATE: string; // YYYY-MM-DD
  CHILD_ORDER?: string;
  SIBLING_COUNT?: string;
  RELIGION: string;
  CLASS_ID: string;
  ADDRESS: string;
  RT_RW: string;
  VILLAGE: string;
  DISTRICT: string;
  REGENCY: string;
  PROVINCE: string;
  KEDATANGAN: string;
  PARENT_NAME: string;
  WALI_MODE: WaliMode;
  WALI_NAME: string;
  WALI_RELATION: string;
  WALI_ADDRESS: string;
  WALI_SOURCE_KEY?: string;
  PHOTO: string; // base64
  PHONE: string;
  STATUS: StudentStatus;
  STATUS_DATE: string; // YYYY-MM-DD
  ENTRY_YEAR?: string; // Tahun ajaran awal saat siswa diinput/diimpor
  // Data Keluarga
  FATHER_NIK?: string;
  MOTHER_NIK?: string;
  FATHER_EDU_LEVEL?: string;
  FATHER_EDU_SCHOOL?: string;
  MOTHER_EDU_LEVEL?: string;
  MOTHER_EDU_SCHOOL?: string;
  FATHER_JOB?: string;
  MOTHER_JOB?: string;
  FATHER_INCOME?: string;
  MOTHER_INCOME?: string;
  FATHER_ISLAMIC_ORG?: string;
  MOTHER_ISLAMIC_ORG?: string;
  FATHER_NONFORMAL_EDU?: string;
  MOTHER_NONFORMAL_EDU?: string;
  KK_MEMBERS?: KkFamilyMember[];
  // Data Tambahan Siswa
  PESANTREN_HISTORY?: PesantrenHistoryItem[];
  ACHIEVEMENTS?: StudentAchievementItem[];
  MEDICAL_HISTORY?: StudentMedicalItem[];
}

export interface Enrollment {
  STUDENT_ID: string;
  CLASS_ID: string;
  ACADEMIC_YEAR: string;
  STATUS: StudentStatus;
  STATUS_SEMESTER?: 0 | 1 | 2;
  STATUS_DATE?: string;
  PROMOTION_RESULT: PromotionResult;
  GRADUATION_PATH?: GraduationPath;
  NEXT_CLASS_ID: string;
  NEXT_ACADEMIC_YEAR: string;
  DIPLOMA_NUMBER?: string;
}

export interface Subject {
  SUBJECT_ID: string;
  LEVEL: string; // Comma-separated e.g. "WUSTHA, ULYA"
  CODE: string;
  SUBJECT_NAME: string;
  SUBJECT_NAME_ARAB: string;
  GROUP_NAME: string;
  DISPLAY_ORDER: number;
  ACTIVE: boolean;
}

export interface Score {
  SCORE_ID: string;
  STUDENT_ID: string;
  SUBJECT_ID: string;
  CLASS_ID: string;
  SEMESTER: 1 | 2;
  ACADEMIC_YEAR: string;
  PTS: number | null;
  PAS: number | null;
  COMPONENT_SCORES?: Record<string, number | null>;
  FINAL_SCORE: number | null;
  FINAL_SCORE_ARAB: string;
}

export interface Recap {
  RECAP_ID: string;
  STUDENT_ID: string;
  CLASS_ID: string;
  SEMESTER: 1 | 2;
  ACADEMIC_YEAR: string;
  TOTAL_SCORE: number;
  AVERAGE_SCORE: number;
  AVERAGE_ARAB: string;
  RANK: number;
  PREDICATE: string;
  PROMOTION_STATUS: PromotionResult;
}

export interface Extracurricular {
  EXTRA_ID: string;
  STUDENT_ID: string;
  SEMESTER: 1 | 2;
  ACADEMIC_YEAR: string;
  ACTIVITY: string;
  PREDICATE: string;
  DESCRIPTION: string;
}

export interface TeacherNote {
  NOTE_ID: string;
  STUDENT_ID: string;
  CLASS_ID: string;
  SEMESTER: 1 | 2;
  ACADEMIC_YEAR: string;
  SYAKHSIYAH_SULUK: string;
  SYAKHSIYAH_NADHAFAH: string;
  SYAKHSIYAH_MUWAZHABAH: string;
  SICK: number;
  PERMISSION: number;
  ABSENT: number;
  NOTE: string;
  TAHFIDZ_TYPE: TahfidzType | string;
  TAHFIDZ_SCORE: number | null;
}

export interface ReportFile {
  REPORT_ID: string;
  STUDENT_ID: string;
  CLASS_ID: string;
  SEMESTER: 1 | 2;
  ACADEMIC_YEAR: string;
  READY: boolean;
  GENERATED_AT: string;
}

export interface AuditLog {
  LOG_ID: string;
  TIMESTAMP: string;
  USER_ID: string;
  USERNAME: string;
  ROLE: UserRole | string;
  ACTION: string;
  DETAIL: string;
}

export interface ERaporDatabase {
  initialized: boolean;
  SETTINGS: SchoolSettings;
  ACADEMIC_YEARS: AcademicYear[];
  USERS: User[];
  CLASSES: SchoolClass[];
  STUDENTS: Student[];
  ENROLLMENTS: Enrollment[];
  SUBJECTS: Subject[];
  SCORES: Score[];
  RECAP: Recap[];
  EXTRACURRICULAR: Extracurricular[];
  TEACHER_NOTES: TeacherNote[];
  REPORT_FILES: ReportFile[];
  AUDIT_LOGS: AuditLog[];
}

export type AppPage =
  | 'dashboard'
  | 'students'
  | 'classes'
  | 'subjects'
  | 'academic-years'
  | 'grading'
  | 'extracurricular'
  | 'report-sem1'
  | 'report-sem2'
  | 'recap'
  | 'settings'
  | 'users';
