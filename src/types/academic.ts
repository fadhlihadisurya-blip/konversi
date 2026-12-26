export type GradeLevel = 10 | 11 | 12;

export type ClassGender = 'Putra' | 'Putri';

export interface ClassRoom {
  id: string;
  name: string;
  baseName?: string;
  gender?: ClassGender;
  grade: GradeLevel;
  subject: string;
  subjects?: string[];
  kkm: number;
  periodKey?: string;
  createdAt: string;
}

export interface Student {
  id: string;
  nis: string;
  name: string;
  classId: string;
  periodKey?: string;
  scores: Record<string, number | null>;
}

export interface RegressionBounds {
  enabled: boolean;
  lowerBound: number;
  upperBound: number;
}

export type RegressionGenderScope = 'all' | 'Putra' | 'Putri';

export type RoundingMode = 'none' | 'ROUND' | 'ROUNDUP' | 'ROUNDDOWN';

export type AcademicSemester = 'Ganjil' | 'Genap';

export interface AcademicPeriodEntry {
  academicYear: string;
  semester: AcademicSemester;
}

export const DEFAULT_ACADEMIC_YEAR = '2026/2027';
export const DEFAULT_ACADEMIC_SEMESTER: AcademicSemester = 'Ganjil';
export const DEFAULT_PERIOD_KEY = '2026_2027_Ganjil';

export const ACADEMIC_YEAR_OPTIONS = [
  '2026/2027',
  '2027/2028',
  '2028/2029',
  '2029/2030',
  '2030/2031',
] as const;

export function parseAcademicYearStart(academicYear?: string): number {
  if (typeof academicYear !== 'string') return 2026;
  const match = /^(\d{4})\/(\d{4})$/.exec(academicYear.trim());
  return match ? Number(match[1]) : 2026;
}

export function compareAcademicPeriods(
  a: AcademicPeriodEntry,
  b: AcademicPeriodEntry
): number {
  const yearDiff =
    parseAcademicYearStart(a.academicYear) -
    parseAcademicYearStart(b.academicYear);
  if (yearDiff !== 0) return yearDiff;
  return a.semester === b.semester ? 0 : a.semester === 'Ganjil' ? -1 : 1;
}

export function getPreviousAcademicPeriod(
  academicYear?: string,
  semester?: AcademicSemester
): AcademicPeriodEntry | null {
  const cleanYear =
    typeof academicYear === 'string' && /^\d{4}\/\d{4}$/.test(academicYear.trim())
      ? academicYear.trim()
      : DEFAULT_ACADEMIC_YEAR;
  const cleanSem: AcademicSemester =
    semester === 'Genap' ? 'Genap' : DEFAULT_ACADEMIC_SEMESTER;

  if (cleanSem === 'Genap') {
    return { academicYear: cleanYear, semester: 'Ganjil' };
  }

  const startYear = parseAcademicYearStart(cleanYear);
  const baseStartYear = parseAcademicYearStart(DEFAULT_ACADEMIC_YEAR);
  if (startYear <= baseStartYear) {
    return null;
  }
  return {
    academicYear: `${startYear - 1}/${startYear}`,
    semester: 'Genap',
  };
}

export function getNextAcademicPeriod(
  academicYear?: string,
  semester?: AcademicSemester
): AcademicPeriodEntry {
  const cleanYear =
    typeof academicYear === 'string' && /^\d{4}\/\d{4}$/.test(academicYear.trim())
      ? academicYear.trim()
      : DEFAULT_ACADEMIC_YEAR;
  const cleanSem: AcademicSemester =
    semester === 'Genap' ? 'Genap' : DEFAULT_ACADEMIC_SEMESTER;

  if (cleanSem === 'Ganjil') {
    return { academicYear: cleanYear, semester: 'Genap' };
  }

  const startYear = parseAcademicYearStart(cleanYear);
  return {
    academicYear: `${startYear + 1}/${startYear + 2}`,
    semester: 'Ganjil',
  };
}

export function buildPeriodKey(
  academicYear?: string,
  semester?: AcademicSemester
): string {
  const cleanYear =
    typeof academicYear === 'string' && /^\d{4}\/\d{4}$/.test(academicYear.trim())
      ? academicYear.trim()
      : DEFAULT_ACADEMIC_YEAR;
  const cleanSem: AcademicSemester =
    semester === 'Genap' ? 'Genap' : DEFAULT_ACADEMIC_SEMESTER;
  return `${cleanYear.replace('/', '_')}_${cleanSem}`;
}

export interface AssessmentConfig {
  uhCountByGrade: Record<GradeLevel, number>;
  hasPTS: boolean;
  hasPAS: boolean;
  formula: string;
  formulaByGrade?: Record<GradeLevel, string>;
  kkm: number;
  uhTitlesByGrade: Record<GradeLevel, Record<string, string>>;
  regressionByGrade: Record<GradeLevel, Record<string, RegressionBounds>>;
  regressionScopeByGrade?: Record<GradeLevel, RegressionGenderScope>;
  regressionByGradePutra?: Record<GradeLevel, Record<string, RegressionBounds>>;
  regressionByGradePutri?: Record<GradeLevel, Record<string, RegressionBounds>>;
  roundingMode?: RoundingMode;
  roundingModeByGrade?: Record<GradeLevel, RoundingMode>;
  roundingDecimals?: number;
  roundingDecimalsByGrade?: Record<GradeLevel, number>;
  scoresLocked?: boolean;
  scoresLockedByGrade?: Record<GradeLevel, boolean>;
  academicYear?: string;
  semester?: AcademicSemester;
  academicPeriodLocked?: boolean;
  academicPeriods?: AcademicPeriodEntry[];
  subjectLocked?: boolean;
}

export interface GradeLockConfig {
  configured: boolean;
  lockPasswordHash?: string;
  lockPasswordSalt?: string;
}

export interface SchoolBranding {
  schoolName: string;
  schoolMotto: string;
  schoolLogo: string;
}

export interface AssessmentColumn {
  key: string;
  label: string;
  shortLabel: string;
  type: 'UH' | 'PTS' | 'PAS';
}

export interface ColumnStats {
  count: number;
  min: number;
  max: number;
  mean: number;
  stdDev: number;
}

export interface ColumnRecommendation {
  colKey: string;
  label: string;
  stats: ColumnStats;
  recommendedLower: number;
  recommendedUpper: number;
  reason: string;
}

export interface OptimalBoundsColumnResult {
  colKey: string;
  shortLabel: string;
  label: string;
  stats: ColumnStats;
  enabled: boolean;
  currentLower: number;
  currentUpper: number;
  recommendedLower: number;
  recommendedUpper: number;
  usedInFormula: boolean;
}

export interface OptimalBoundsTargets {
  targetAvg?: number | null;
  targetMin?: number | null;
  targetMax?: number | null;
  exactMatch?: boolean;
}

export interface OptimalBoundsSummaryStats {
  evaluatedCount: number;
  avgSelisih: number | null;
  meanAbsSelisih: number | null;
  minSelisih: number | null;
  maxSelisih: number | null;
  violationCount: number;
  finalEvaluatedCount: number;
  avgFinal: number | null;
  minFinal: number | null;
  maxFinal: number | null;
}

export interface OptimalRegressionResult {
  grade: GradeLevel;
  scope: RegressionGenderScope;
  columns: OptimalBoundsColumnResult[];
  currentSummary: OptimalBoundsSummaryStats;
  recommendedSummary: OptimalBoundsSummaryStats;
  usedFallback: boolean;
  hasTargets: boolean;
  exactMatchRequested: boolean;
  exactMatchAchieved: boolean;
  note: string;
}

export interface ComputedStudentRow {
  student: Student;
  className: string;
  grade: GradeLevel;
  rawScores: Record<string, number | null>;
  convertedScores: Record<string, number | null>;
  nilaiAkhir: number | null;
  nilaiSebelumnya: number | null;
  selisih: number | null;
}

export type DuplicateStrategy = 'skip' | 'update';

export interface ParsedExcelPreviewRow {
  rowNumber: number;
  nis: string;
  name: string;
  className: string;
  grade: GradeLevel;
  scores: Record<string, number | null>;
  status: 'new' | 'duplicate_existing' | 'duplicate_in_file' | 'filtered_out' | 'invalid';
  statusDetail: string;
}

export interface ImportReport {
  totalRows: number;
  added: number;
  updated: number;
  skippedDuplicates: number;
  filteredOut: number;
  invalidRows: number;
  createdClasses: string[];
}

export type ActiveTab =
  | 'gradebook'
  | 'regression'
  | 'classes'
  | 'missing'
  | 'history'
  | 'settings'
  | 'users';

export type UserRole = 'superadmin' | 'guru';

export type TeacherSubjectRole =
  | 'PAI'
  | 'Pendidikan Pancasila'
  | 'Biologi'
  | 'Bahasa Indonesia'
  | 'Matematika'
  | 'Geografi'
  | 'Fisika'
  | 'Ekonomi'
  | 'Sosiologi'
  | 'Sejarah Indonesia'
  | 'Kimia'
  | 'Bahasa Inggris'
  | 'PenJasKes'
  | 'Matematika Lanjutan'
  | 'Informatika'
  | 'Seni Budaya'
  | 'Bahasa Arab';
export type UserSubjectRole = TeacherSubjectRole | 'Superadmin' | (string & {});

export const TEACHER_SUBJECT_ROLES: TeacherSubjectRole[] = [
  'PAI',
  'Pendidikan Pancasila',
  'Biologi',
  'Bahasa Indonesia',
  'Matematika',
  'Geografi',
  'Fisika',
  'Ekonomi',
  'Sosiologi',
  'Sejarah Indonesia',
  'Kimia',
  'Bahasa Inggris',
  'PenJasKes',
  'Matematika Lanjutan',
  'Informatika',
  'Seni Budaya',
  'Bahasa Arab',
];

export const DEFAULT_SUBJECT: TeacherSubjectRole = 'Fisika';

export function normalizeActiveSubject(raw?: string | null): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed || trimmed.toLowerCase() === 'superadmin') {
    return DEFAULT_SUBJECT;
  }
  return trimmed;
}

export function getClassSubjects(
  cls: Pick<ClassRoom, 'subject' | 'subjects'>
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  if (Array.isArray(cls.subjects)) {
    for (const raw of cls.subjects) {
      if (typeof raw !== 'string') continue;
      const trimmed = raw.trim();
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        out.push(trimmed);
      }
    }
  }
  if (out.length > 0) {
    return out;
  }
  const fallback = (cls.subject ?? '').trim();
  if (!fallback || fallback.toLowerCase() === 'mata pelajaran umum') {
    return [DEFAULT_SUBJECT];
  }
  return [fallback];
}

export function classMatchesSubject(
  classSubject: string | undefined | null,
  activeSubject: string,
  classSubjects?: string[] | null
): boolean {
  const target = normalizeActiveSubject(activeSubject).toLowerCase();
  if (Array.isArray(classSubjects) && classSubjects.length > 0) {
    return classSubjects.some(
      (s) => typeof s === 'string' && s.trim().toLowerCase() === target
    );
  }
  const current = (classSubject ?? '').trim().toLowerCase();
  if (!current || current === 'mata pelajaran umum') {
    return target === DEFAULT_SUBJECT.toLowerCase();
  }
  return current === target;
}

export type WorkspaceMemberRole = 'guru' | 'supervisor';

export interface UserAccountProfile {
  uid: string;
  username: string;
  email: string;
  displayName: string;
  role: UserRole;
  subjectRole: UserSubjectRole;
  memberRole?: WorkspaceMemberRole;
  provisionedBy: 'superadmin' | 'self' | 'owner';
  workspaceOwnerId?: string;
  active: boolean;
  createdAt?: string;
}

export interface WorkspaceMember {
  uid: string;
  ownerId: string;
  username: string;
  displayName: string;
  role: 'member';
  memberRole?: WorkspaceMemberRole;
  subjectRole: string;
  active: boolean;
  createdAt?: string;
}

export type ChangeLogAction =
  | 'score_update'
  | 'bulk_score'
  | 'config_update'
  | 'uh_delete'
  | 'student_create'
  | 'student_update'
  | 'student_delete'
  | 'student_bulk_add'
  | 'class_create'
  | 'class_update'
  | 'class_delete'
  | 'undo'
  | 'redo'
  | 'member_add'
  | 'member_toggle'
  | 'member_remove'
  | 'subject_update'
  | 'scores_lock'
  | 'scores_unlock'
  | 'lock_password_update';

export interface HistoryActor {
  uid: string;
  name: string;
  role: 'owner' | 'member';
}

export interface ChangeLogEntry {
  id: string;
  ownerId: string;
  actorUid: string;
  actorName: string;
  actorRole: 'owner' | 'member';
  action: ChangeLogAction;
  target: string;
  summary: string;
  subject?: string;
  createdAt: string;
}

