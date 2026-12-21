export type GradeLevel = 10 | 11 | 12;

export type ClassGender = 'Putra' | 'Putri';

export interface ClassRoom {
  id: string;
  name: string;
  baseName?: string;
  gender?: ClassGender;
  grade: GradeLevel;
  subject: string;
  kkm: number;
  createdAt: string;
}

export interface Student {
  id: string;
  nis: string;
  name: string;
  classId: string;
  scores: Record<string, number | null>;
}

export interface RegressionBounds {
  enabled: boolean;
  lowerBound: number;
  upperBound: number;
}

export type RegressionGenderScope = 'all' | 'Putra' | 'Putri';

export type RoundingMode = 'none' | 'ROUND' | 'ROUNDUP' | 'ROUNDDOWN';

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
}

export interface GradeLockConfig {
  configured: boolean;
  lockPasswordHash?: string;
  lockPasswordSalt?: string;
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

export type TeacherSubjectRole = 'Fisika' | 'Kimia' | 'Biologi' | 'Matematika';
export type UserSubjectRole = TeacherSubjectRole | 'Superadmin' | (string & {});

export const TEACHER_SUBJECT_ROLES: TeacherSubjectRole[] = [
  'Fisika',
  'Kimia',
  'Biologi',
  'Matematika',
];

export interface UserAccountProfile {
  uid: string;
  username: string;
  email: string;
  displayName: string;
  role: UserRole;
  subjectRole: UserSubjectRole;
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
  createdAt: string;
}

