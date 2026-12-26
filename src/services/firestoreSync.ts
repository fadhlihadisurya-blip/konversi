import {
  EmailAuthProvider,
  reauthenticateWithCredential,
  updatePassword,
  updateProfile,
  User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  DocumentSnapshot,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  QueryDocumentSnapshot,
  runTransaction,
  serverTimestamp,
  setDoc,
  startAfter,
  Timestamp,
  Unsubscribe,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  createSecondaryAuthAccount,
  db,
  extractUsernameFromEmail,
  handleFirestoreError,
  OperationType,
  SUPERADMIN_EMAIL,
  USERNAME_AUTH_DOMAIN,
} from '../firebase';
import {
  INITIAL_CLASSES,
  INITIAL_CONFIG,
  INITIAL_STUDENTS,
} from '../data/seedData';
import {
  AcademicPeriodEntry,
  AcademicSemester,
  AssessmentConfig,
  ChangeLogAction,
  ChangeLogEntry,
  ClassGender,
  ClassRoom,
  compareAcademicPeriods,
  DEFAULT_ACADEMIC_SEMESTER,
  DEFAULT_ACADEMIC_YEAR,
  DEFAULT_PERIOD_KEY,
  DEFAULT_SUBJECT,
  GradeLevel,
  GradeLockConfig,
  HistoryActor,
  RegressionBounds,
  RegressionGenderScope,
  RoundingMode,
  SchoolBranding,
  Student,
  TeacherSubjectRole,
  UserAccountProfile,
  UserRole,
  UserSubjectRole,
  WorkspaceMember,
  WorkspaceMemberRole,
} from '../types/academic';
import { hashLockPassword } from '../utils/lockCrypto';
import {
  findDuplicateStudent,
  getDefaultBoundsForColumn,
  GRADE_LEVELS,
  inferGradeFromClassName,
} from '../utils/gradeMath';

const ALLOWED_SCORE_KEYS = new Set([
  'UH1',
  'UH2',
  'UH3',
  'UH4',
  'UH5',
  'UH6',
  'UH7',
  'UH8',
  'UH9',
  'UH10',
  'UH11',
  'UH12',
  'PTS',
  'PAS',
  'NILAI_SEBELUMNYA',
]);

const LEGACY_STORAGE_KEYS = [
  'skala_akademik_classes_v2',
  'skala_akademik_classes_v1',
  'skala_akademik_students_v2',
  'skala_akademik_students_v1',
  'skala_akademik_config_v2',
  'skala_akademik_config_v1',
];

function hasLegacyLocalStorageData(): boolean {
  try {
    return LEGACY_STORAGE_KEYS.some((key) => localStorage.getItem(key) !== null);
  } catch {
    return false;
  }
}

function clearLegacyLocalStorageKeys(): void {
  try {
    for (const key of LEGACY_STORAGE_KEYS) {
      localStorage.removeItem(key);
    }
  } catch {
    // Ignore localStorage cleanup failures
  }
}

function parseLegacyLocalStorageData(): {
  classes: ClassRoom[] | null;
  students: Student[] | null;
  config: AssessmentConfig | null;
} {
  let classes: ClassRoom[] | null = null;
  let students: Student[] | null = null;
  let config: AssessmentConfig | null = null;

  try {
    const rawClasses =
      localStorage.getItem('skala_akademik_classes_v2') ??
      localStorage.getItem('skala_akademik_classes_v1');
    if (rawClasses) {
      const parsed = JSON.parse(rawClasses) as Array<Partial<ClassRoom>>;
      if (Array.isArray(parsed) && parsed.length > 0) {
        classes = parsed.map((c) => ({
          id: c.id ?? `cls-${Math.random().toString(36).slice(2, 7)}`,
          name: c.name ?? 'Kelas 10',
          ...(typeof c.baseName === 'string' && c.baseName.trim()
            ? { baseName: c.baseName.trim() }
            : {}),
          ...(c.gender === 'Putra' || c.gender === 'Putri'
            ? { gender: c.gender }
            : {}),
          grade:
            c.grade === 10 || c.grade === 11 || c.grade === 12
              ? c.grade
              : inferGradeFromClassName(c.name ?? ''),
          subject: c.subject ?? 'Mata Pelajaran Umum',
          kkm: typeof c.kkm === 'number' ? c.kkm : 75,
          createdAt: c.createdAt ?? new Date().toISOString(),
        }));
      }
    }

    const rawStudents =
      localStorage.getItem('skala_akademik_students_v2') ??
      localStorage.getItem('skala_akademik_students_v1');
    if (rawStudents) {
      const parsed = JSON.parse(rawStudents) as Student[];
      if (Array.isArray(parsed)) {
        const clean: Student[] = [];
        for (const s of parsed) {
          const dup = findDuplicateStudent(clean, s.nis, s.name, s.classId);
          if (!dup.isDuplicate) {
            clean.push(s);
          }
        }
        students = clean;
      }
    }

    const rawConfig =
      localStorage.getItem('skala_akademik_config_v2') ??
      localStorage.getItem('skala_akademik_config_v1');
    if (rawConfig) {
      const parsed = JSON.parse(rawConfig) as Partial<AssessmentConfig> & {
        uhCount?: number;
        uhTitles?: Record<string, string>;
        regressionByCol?: Record<string, RegressionBounds>;
      };
      const kkm =
        typeof parsed.kkm === 'number' ? parsed.kkm : INITIAL_CONFIG.kkm;
      const legacyCols = parsed.regressionByCol ?? {};
      const legacyUhCount =
        typeof parsed.uhCount === 'number' ? parsed.uhCount : 3;
      const legacyUhTitles = parsed.uhTitles ?? {};

      const legacyFormula = parsed.formula || INITIAL_CONFIG.formula;
      const legacyRoundingMode: RoundingMode =
        parsed.roundingMode === 'ROUND' ||
        parsed.roundingMode === 'ROUNDUP' ||
        parsed.roundingMode === 'ROUNDDOWN'
          ? parsed.roundingMode
          : 'none';
      const legacyRoundingDecimals =
        typeof parsed.roundingDecimals === 'number'
          ? Math.max(0, Math.min(2, Math.floor(parsed.roundingDecimals)))
          : 0;

      config = {
        uhCountByGrade: {
          10: parsed.uhCountByGrade?.[10] ?? legacyUhCount,
          11: parsed.uhCountByGrade?.[11] ?? legacyUhCount,
          12: parsed.uhCountByGrade?.[12] ?? legacyUhCount,
        },
        hasPTS:
          typeof parsed.hasPTS === 'boolean'
            ? parsed.hasPTS
            : INITIAL_CONFIG.hasPTS,
        hasPAS:
          typeof parsed.hasPAS === 'boolean'
            ? parsed.hasPAS
            : INITIAL_CONFIG.hasPAS,
        formula: legacyFormula,
        formulaByGrade: {
          10: parsed.formulaByGrade?.[10] || legacyFormula,
          11: parsed.formulaByGrade?.[11] || legacyFormula,
          12: parsed.formulaByGrade?.[12] || legacyFormula,
        },
        kkm,
        uhTitlesByGrade: {
          10: parsed.uhTitlesByGrade?.[10] ?? {
            ...INITIAL_CONFIG.uhTitlesByGrade[10],
            ...legacyUhTitles,
          },
          11: parsed.uhTitlesByGrade?.[11] ?? {
            ...INITIAL_CONFIG.uhTitlesByGrade[11],
            ...legacyUhTitles,
          },
          12: parsed.uhTitlesByGrade?.[12] ?? {
            ...INITIAL_CONFIG.uhTitlesByGrade[12],
            ...legacyUhTitles,
          },
        },
        regressionByGrade: {
          10: parsed.regressionByGrade?.[10] ?? {
            ...INITIAL_CONFIG.regressionByGrade[10],
            ...legacyCols,
          },
          11: parsed.regressionByGrade?.[11] ?? {
            ...INITIAL_CONFIG.regressionByGrade[11],
            ...legacyCols,
          },
          12: parsed.regressionByGrade?.[12] ?? {
            ...INITIAL_CONFIG.regressionByGrade[12],
            ...legacyCols,
          },
        },
        roundingMode: legacyRoundingMode,
        roundingModeByGrade: {
          10: parsed.roundingModeByGrade?.[10] ?? legacyRoundingMode,
          11: parsed.roundingModeByGrade?.[11] ?? legacyRoundingMode,
          12: parsed.roundingModeByGrade?.[12] ?? legacyRoundingMode,
        },
        roundingDecimals: legacyRoundingDecimals,
        roundingDecimalsByGrade: {
          10: parsed.roundingDecimalsByGrade?.[10] ?? legacyRoundingDecimals,
          11: parsed.roundingDecimalsByGrade?.[11] ?? legacyRoundingDecimals,
          12: parsed.roundingDecimalsByGrade?.[12] ?? legacyRoundingDecimals,
        },
      };
    }
  } catch {
    // Ignore localStorage parse failures
  }

  return { classes, students, config };
}

function consumeLegacyLocalSeed(subjectRole: UserSubjectRole): {
  classes: ClassRoom[];
  students: Student[];
  config: AssessmentConfig;
} {
  const { classes, students, config } = parseLegacyLocalStorageData();

  const defaultTeacherSubject =
    subjectRole !== 'Superadmin' ? subjectRole : DEFAULT_SUBJECT;

  const seededClasses =
    classes ??
    INITIAL_CLASSES.map((c) => ({
      ...c,
      subject: defaultTeacherSubject,
    }));

  return {
    classes: seededClasses,
    students: students ?? INITIAL_STUDENTS,
    config: config ?? INITIAL_CONFIG,
  };
}

export function sanitizeDocId(rawId: string, prefix: string): string {
  const cleaned = rawId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  if (cleaned.length > 0) return cleaned;
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export function sanitizeUsername(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '')
    .slice(0, 64);
}

export function normalizeTeacherSubjectRole(val: unknown): string {
  if (typeof val === 'string') {
    const trimmed = val.trim().slice(0, 100);
    if (trimmed && trimmed !== 'Superadmin') {
      return trimmed;
    }
  }
  return DEFAULT_SUBJECT;
}

export function normalizeUserSubjectRole(
  val: unknown,
  role: UserRole
): UserSubjectRole {
  if (typeof val === 'string') {
    const trimmed = val.trim().slice(0, 100);
    if (trimmed) {
      if (role === 'guru' && trimmed === 'Superadmin') {
        return DEFAULT_SUBJECT;
      }
      return trimmed;
    }
  }
  return role === 'superadmin' ? 'Superadmin' : DEFAULT_SUBJECT;
}

export function sanitizeScores(
  scores: Record<string, number | null> | undefined
): Record<string, number | null> {
  const clean: Record<string, number | null> = {};
  if (!scores) return clean;
  for (const [key, val] of Object.entries(scores)) {
    if (!ALLOWED_SCORE_KEYS.has(key)) continue;
    if (val === null || val === undefined) {
      clean[key] = null;
    } else if (typeof val === 'number' && Number.isFinite(val)) {
      clean[key] = Math.max(0, Math.min(100, Math.round(val * 100) / 100));
    }
  }
  return clean;
}

function clampString(val: string, fallback: string, maxLen: number): string {
  const trimmed = (val ?? '').trim();
  if (!trimmed) return fallback.slice(0, maxLen);
  return trimmed.slice(0, maxLen);
}

function clampGrade(grade: number): GradeLevel {
  return grade === 11 || grade === 12 ? grade : 10;
}

function clampKkm(kkm: number): number {
  if (!Number.isFinite(kkm)) return 75;
  return Math.max(0, Math.min(100, kkm));
}

function sanitizeRegressionByGrade(
  source: Partial<Record<GradeLevel, Record<string, RegressionBounds>>> | undefined,
  fallback: Partial<Record<GradeLevel, Record<string, RegressionBounds>>> | undefined,
  kkm: number
): Record<'10' | '11' | '12', Record<string, RegressionBounds>> {
  const result: Record<'10' | '11' | '12', Record<string, RegressionBounds>> = {
    '10': {},
    '11': {},
    '12': {},
  };

  for (const g of GRADE_LEVELS) {
    const gKey = String(g) as '10' | '11' | '12';
    const reg = source?.[g] ?? fallback?.[g] ?? {};
    for (const [colKey, bounds] of Object.entries(reg)) {
      if (!ALLOWED_SCORE_KEYS.has(colKey) || colKey === 'NILAI_SEBELUMNYA') continue;
      if (Object.keys(result[gKey]).length >= 20) break;
      const def = getDefaultBoundsForColumn(colKey, kkm);
      result[gKey][colKey] = {
        enabled: typeof bounds?.enabled === 'boolean' ? bounds.enabled : def.enabled,
        lowerBound:
          typeof bounds?.lowerBound === 'number' && Number.isFinite(bounds.lowerBound)
            ? Math.max(0, Math.min(100, bounds.lowerBound))
            : def.lowerBound,
        upperBound:
          typeof bounds?.upperBound === 'number' && Number.isFinite(bounds.upperBound)
            ? Math.max(0, Math.min(100, bounds.upperBound))
            : def.upperBound,
      };
    }
  }

  return result;
}

function sanitizeScopeValue(val: unknown): RegressionGenderScope {
  return val === 'Putra' || val === 'Putri' ? val : 'all';
}

function sanitizeUhCount(val: unknown): number {
  return typeof val === 'number' && Number.isFinite(val)
    ? Math.max(0, Math.min(12, Math.floor(val)))
    : 3;
}

function clampFormulaString(val: unknown, fallback: string, maxChars = 300): string {
  const raw = typeof val === 'string' ? val.trim() : '';
  const source = raw || fallback.trim() || '0.4 * RATA_UH + 0.3 * PTS + 0.3 * PAS';
  return source.slice(0, maxChars);
}

function sanitizeAcademicYear(val: unknown): string {
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (/^\d{4}\/\d{4}$/.test(trimmed)) {
      return trimmed;
    }
  }
  return DEFAULT_ACADEMIC_YEAR;
}

function sanitizeSemester(val: unknown): AcademicSemester {
  return val === 'Genap' ? 'Genap' : DEFAULT_ACADEMIC_SEMESTER;
}

function sanitizePeriodKey(val: unknown): string {
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (/^[a-zA-Z0-9_\-]{1,64}$/.test(trimmed)) {
      return trimmed;
    }
  }
  return DEFAULT_PERIOD_KEY;
}

function sanitizeAcademicPeriods(
  val: unknown,
  activeYear?: string,
  activeSemester?: AcademicSemester
): AcademicPeriodEntry[] {
  const seen = new Set<string>();
  const out: AcademicPeriodEntry[] = [];

  const pushEntry = (year: unknown, sem: unknown) => {
    const cleanYear = sanitizeAcademicYear(year);
    const cleanSem = sanitizeSemester(sem);
    const key = `${cleanYear}::${cleanSem}`;
    if (!seen.has(key) && out.length < 30) {
      seen.add(key);
      out.push({ academicYear: cleanYear, semester: cleanSem });
    }
  };

  pushEntry(DEFAULT_ACADEMIC_YEAR, DEFAULT_ACADEMIC_SEMESTER);

  if (Array.isArray(val)) {
    for (const item of val) {
      if (item && typeof item === 'object') {
        const rec = item as Record<string, unknown>;
        if (typeof rec.academicYear === 'string' && /^\d{4}\/\d{4}$/.test(rec.academicYear.trim())) {
          pushEntry(rec.academicYear, rec.semester);
        }
      }
    }
  }

  if (activeYear && /^\d{4}\/\d{4}$/.test(activeYear.trim())) {
    pushEntry(activeYear, activeSemester);
  }

  out.sort(compareAcademicPeriods);

  return out;
}

function sanitizeConfigPayload(config: AssessmentConfig, ownerId: string) {
  const kkm = clampKkm(config.kkm);
  const uhCountByGrade: Record<'10' | '11' | '12', number> = {
    '10': sanitizeUhCount(config.uhCountByGrade?.[10]),
    '11': sanitizeUhCount(config.uhCountByGrade?.[11]),
    '12': sanitizeUhCount(config.uhCountByGrade?.[12]),
  };

  const uhTitlesByGrade: Record<'10' | '11' | '12', Record<string, string>> = {
    '10': {},
    '11': {},
    '12': {},
  };

  for (const g of GRADE_LEVELS) {
    const gKey = String(g) as '10' | '11' | '12';
    const titles = config.uhTitlesByGrade?.[g] ?? {};
    for (let i = 1; i <= 12; i++) {
      const k = `UH${i}`;
      if (titles[k] !== undefined) {
        uhTitlesByGrade[gKey][k] = clampString(titles[k], `UH ${i}`, 40);
      }
    }
  }

  const regressionByGrade = sanitizeRegressionByGrade(
    config.regressionByGrade,
    INITIAL_CONFIG.regressionByGrade,
    kkm
  );
  const regressionByGradePutra = sanitizeRegressionByGrade(
    config.regressionByGradePutra,
    config.regressionByGrade,
    kkm
  );
  const regressionByGradePutri = sanitizeRegressionByGrade(
    config.regressionByGradePutri,
    config.regressionByGrade,
    kkm
  );
  const regressionScopeByGrade: Record<'10' | '11' | '12', RegressionGenderScope> = {
    '10': sanitizeScopeValue(config.regressionScopeByGrade?.[10]),
    '11': sanitizeScopeValue(config.regressionScopeByGrade?.[11]),
    '12': sanitizeScopeValue(config.regressionScopeByGrade?.[12]),
  };

  const sanitizeRoundingMode = (val: unknown): RoundingMode =>
    val === 'ROUND' || val === 'ROUNDUP' || val === 'ROUNDDOWN' ? val : 'none';

  const sanitizeRoundingDecimals = (val: unknown): number =>
    typeof val === 'number' && Number.isFinite(val)
      ? Math.max(0, Math.min(2, Math.floor(val)))
      : 0;

  const fallbackFormula = clampFormulaString(
    config.formula,
    INITIAL_CONFIG.formula,
    300
  );
  const formulaByGrade: Record<'10' | '11' | '12', string> = {
    '10': clampFormulaString(config.formulaByGrade?.[10], fallbackFormula, 300),
    '11': clampFormulaString(config.formulaByGrade?.[11], fallbackFormula, 300),
    '12': clampFormulaString(config.formulaByGrade?.[12], fallbackFormula, 300),
  };

  const validRounding = sanitizeRoundingMode(config.roundingMode);
  const roundingModeByGrade: Record<'10' | '11' | '12', RoundingMode> = {
    '10': sanitizeRoundingMode(config.roundingModeByGrade?.[10] ?? validRounding),
    '11': sanitizeRoundingMode(config.roundingModeByGrade?.[11] ?? validRounding),
    '12': sanitizeRoundingMode(config.roundingModeByGrade?.[12] ?? validRounding),
  };

  const validDecimals = sanitizeRoundingDecimals(config.roundingDecimals);
  const roundingDecimalsByGrade: Record<'10' | '11' | '12', number> = {
    '10': sanitizeRoundingDecimals(
      config.roundingDecimalsByGrade?.[10] ?? validDecimals
    ),
    '11': sanitizeRoundingDecimals(
      config.roundingDecimalsByGrade?.[11] ?? validDecimals
    ),
    '12': sanitizeRoundingDecimals(
      config.roundingDecimalsByGrade?.[12] ?? validDecimals
    ),
  };

  return {
    ownerId,
    uhCountByGrade,
    hasPTS: Boolean(config.hasPTS),
    hasPAS: Boolean(config.hasPAS),
    formula: formulaByGrade['10'],
    formulaByGrade,
    kkm,
    uhTitlesByGrade,
    regressionByGrade,
    regressionScopeByGrade,
    regressionByGradePutra,
    regressionByGradePutri,
    roundingMode: roundingModeByGrade['10'],
    roundingModeByGrade,
    roundingDecimals: roundingDecimalsByGrade['10'],
    roundingDecimalsByGrade,
    academicYear: sanitizeAcademicYear(config.academicYear),
    semester: sanitizeSemester(config.semester),
    academicPeriodLocked: Boolean(config.academicPeriodLocked),
    academicPeriods: sanitizeAcademicPeriods(
      config.academicPeriods,
      config.academicYear,
      config.semester
    ),
    subjectLocked: Boolean(config.subjectLocked),
  };
}

function mapDocToConfig(data: Record<string, unknown>): AssessmentConfig {
  const rawUhCount = (data.uhCountByGrade ?? {}) as Record<string, number>;
  const rawTitles = (data.uhTitlesByGrade ?? {}) as Record<
    string,
    Record<string, string>
  >;
  const rawReg = (data.regressionByGrade ?? {}) as Record<
    string,
    Record<string, RegressionBounds>
  >;
  const rawScope = (data.regressionScopeByGrade ?? {}) as Record<
    string,
    unknown
  >;
  const rawRegPutra = (data.regressionByGradePutra ?? {}) as Record<
    string,
    Record<string, RegressionBounds>
  >;
  const rawRegPutri = (data.regressionByGradePutri ?? {}) as Record<
    string,
    Record<string, RegressionBounds>
  >;
  const roundingMode = data.roundingMode;

  const baseReg: Record<GradeLevel, Record<string, RegressionBounds>> = {
    10: rawReg['10'] ?? INITIAL_CONFIG.regressionByGrade[10],
    11: rawReg['11'] ?? INITIAL_CONFIG.regressionByGrade[11],
    12: rawReg['12'] ?? INITIAL_CONFIG.regressionByGrade[12],
  };

  const rawLockedByGrade = (data.scoresLockedByGrade ?? null) as Record<
    string,
    unknown
  > | null;
  const legacyLocked = data.scoresLocked === true;
  const scoresLockedByGrade: Record<GradeLevel, boolean> = rawLockedByGrade
    ? {
        10: rawLockedByGrade['10'] === true,
        11: rawLockedByGrade['11'] === true,
        12: rawLockedByGrade['12'] === true,
      }
    : {
        10: legacyLocked,
        11: legacyLocked,
        12: legacyLocked,
      };

  const legacyFormula =
    typeof data.formula === 'string' && data.formula
      ? data.formula
      : INITIAL_CONFIG.formula;
  const rawFormulaByGrade = (data.formulaByGrade ?? null) as Record<
    string,
    unknown
  > | null;
  const formulaByGrade: Record<GradeLevel, string> = {
    10:
      typeof rawFormulaByGrade?.['10'] === 'string' && rawFormulaByGrade['10']
        ? rawFormulaByGrade['10']
        : legacyFormula,
    11:
      typeof rawFormulaByGrade?.['11'] === 'string' && rawFormulaByGrade['11']
        ? rawFormulaByGrade['11']
        : legacyFormula,
    12:
      typeof rawFormulaByGrade?.['12'] === 'string' && rawFormulaByGrade['12']
        ? rawFormulaByGrade['12']
        : legacyFormula,
  };

  const toRoundingMode = (val: unknown): RoundingMode =>
    val === 'ROUND' || val === 'ROUNDUP' || val === 'ROUNDDOWN' ? val : 'none';
  const legacyRoundingMode = toRoundingMode(roundingMode);
  const rawRoundingModeByGrade = (data.roundingModeByGrade ?? null) as Record<
    string,
    unknown
  > | null;
  const roundingModeByGrade: Record<GradeLevel, RoundingMode> = {
    10: rawRoundingModeByGrade
      ? toRoundingMode(rawRoundingModeByGrade['10'])
      : legacyRoundingMode,
    11: rawRoundingModeByGrade
      ? toRoundingMode(rawRoundingModeByGrade['11'])
      : legacyRoundingMode,
    12: rawRoundingModeByGrade
      ? toRoundingMode(rawRoundingModeByGrade['12'])
      : legacyRoundingMode,
  };

  const toRoundingDecimals = (val: unknown): number =>
    typeof val === 'number' && Number.isFinite(val)
      ? Math.max(0, Math.min(2, Math.floor(val)))
      : 0;
  const legacyRoundingDecimals = toRoundingDecimals(data.roundingDecimals);
  const rawRoundingDecimalsByGrade = (data.roundingDecimalsByGrade ??
    null) as Record<string, unknown> | null;
  const roundingDecimalsByGrade: Record<GradeLevel, number> = {
    10: rawRoundingDecimalsByGrade
      ? toRoundingDecimals(rawRoundingDecimalsByGrade['10'])
      : legacyRoundingDecimals,
    11: rawRoundingDecimalsByGrade
      ? toRoundingDecimals(rawRoundingDecimalsByGrade['11'])
      : legacyRoundingDecimals,
    12: rawRoundingDecimalsByGrade
      ? toRoundingDecimals(rawRoundingDecimalsByGrade['12'])
      : legacyRoundingDecimals,
  };

  return {
    uhCountByGrade: {
      10: typeof rawUhCount['10'] === 'number' ? rawUhCount['10'] : 3,
      11: typeof rawUhCount['11'] === 'number' ? rawUhCount['11'] : 3,
      12: typeof rawUhCount['12'] === 'number' ? rawUhCount['12'] : 3,
    },
    hasPTS: typeof data.hasPTS === 'boolean' ? data.hasPTS : true,
    hasPAS: typeof data.hasPAS === 'boolean' ? data.hasPAS : true,
    formula: legacyFormula,
    formulaByGrade,
    kkm: typeof data.kkm === 'number' ? data.kkm : INITIAL_CONFIG.kkm,
    uhTitlesByGrade: {
      10: rawTitles['10'] ?? INITIAL_CONFIG.uhTitlesByGrade[10],
      11: rawTitles['11'] ?? INITIAL_CONFIG.uhTitlesByGrade[11],
      12: rawTitles['12'] ?? INITIAL_CONFIG.uhTitlesByGrade[12],
    },
    regressionByGrade: baseReg,
    regressionScopeByGrade: {
      10: sanitizeScopeValue(rawScope['10']),
      11: sanitizeScopeValue(rawScope['11']),
      12: sanitizeScopeValue(rawScope['12']),
    },
    regressionByGradePutra: {
      10: rawRegPutra['10'] ?? baseReg[10],
      11: rawRegPutra['11'] ?? baseReg[11],
      12: rawRegPutra['12'] ?? baseReg[12],
    },
    regressionByGradePutri: {
      10: rawRegPutri['10'] ?? baseReg[10],
      11: rawRegPutri['11'] ?? baseReg[11],
      12: rawRegPutri['12'] ?? baseReg[12],
    },
    roundingMode: legacyRoundingMode,
    roundingModeByGrade,
    roundingDecimals: legacyRoundingDecimals,
    roundingDecimalsByGrade,
    scoresLocked: legacyLocked,
    scoresLockedByGrade,
    academicYear: sanitizeAcademicYear(data.academicYear),
    semester: sanitizeSemester(data.semester),
    academicPeriodLocked: data.academicPeriodLocked === true,
    academicPeriods: sanitizeAcademicPeriods(
      data.academicPeriods,
      sanitizeAcademicYear(data.academicYear),
      sanitizeSemester(data.semester)
    ),
    subjectLocked: data.subjectLocked === true,
  };
}

export function isGradeLocked(
  config: AssessmentConfig,
  grade: GradeLevel
): boolean {
  if (config.scoresLockedByGrade) {
    return Boolean(config.scoresLockedByGrade[grade]);
  }
  return Boolean(config.scoresLocked);
}

function timestampToIso(ts: unknown): string {
  if (ts instanceof Timestamp) {
    return ts.toDate().toISOString();
  }
  if (typeof ts === 'string') return ts;
  return new Date().toISOString();
}

export async function ensureUserWorkspaceInitialized(
  user: User
): Promise<{ profile: UserAccountProfile; disabled: boolean }> {
  const uid = user.uid;
  const userPath = `users/${uid}`;
  const userRef = doc(db, 'users', uid);
  const settingsPath = `users/${uid}/settings/assessment`;
  const settingsRef = doc(db, 'users', uid, 'settings', 'assessment');

  const safeEmail = clampString(
    (user.email || `${uid}@user.local`).toLowerCase(),
    'guru@sekolah.id',
    200
  );
  const isBootstrappedAdmin = safeEmail === SUPERADMIN_EMAIL;
  const derivedUsername = extractUsernameFromEmail(safeEmail);
  const defaultDisplayName = clampString(
    user.displayName || (derivedUsername || safeEmail.split('@')[0] || 'Guru'),
    'Guru',
    120
  );

  let userData: Record<string, unknown> | null = null;
  try {
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      userData = snap.data();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }

  const normalizeProvisionedBy = (
    val: unknown
  ): 'superadmin' | 'self' | 'owner' => {
    if (val === 'superadmin') return 'superadmin';
    if (val === 'owner') return 'owner';
    return 'self';
  };

  if (userData && userData.active === false) {
    const disabledRole: UserRole =
      userData.role === 'superadmin' ? 'superadmin' : 'guru';
    const disabledOwnerId =
      typeof userData.workspaceOwnerId === 'string' &&
      userData.workspaceOwnerId.trim()
        ? userData.workspaceOwnerId.trim()
        : undefined;
    return {
      profile: {
        uid,
        username: String(userData.username ?? derivedUsername),
        email: String(userData.email ?? safeEmail),
        displayName: String(userData.displayName ?? defaultDisplayName),
        role: disabledRole,
        subjectRole: normalizeUserSubjectRole(userData.subjectRole, disabledRole),
        provisionedBy: normalizeProvisionedBy(userData.provisionedBy),
        ...(disabledOwnerId ? { workspaceOwnerId: disabledOwnerId } : {}),
        active: false,
      },
      disabled: true,
    };
  }

  // Co-teacher account sharing a workspace owner's subject data
  if (
    userData &&
    typeof userData.workspaceOwnerId === 'string' &&
    userData.workspaceOwnerId.trim()
  ) {
    const ownerUid = userData.workspaceOwnerId.trim();
    const memberPath = `users/${ownerUid}/members/${uid}`;
    let memberActive = false;
    let memberSubject = normalizeUserSubjectRole(userData.subjectRole, 'guru');
    let memberRole: WorkspaceMemberRole = normalizeMemberRole(userData.memberRole);
    try {
      const memberSnap = await getDoc(doc(db, 'users', ownerUid, 'members', uid));
      if (memberSnap.exists()) {
        const mData = memberSnap.data();
        memberActive = mData.active === true;
        if (typeof mData.subjectRole === 'string' && mData.subjectRole.trim()) {
          memberSubject = normalizeUserSubjectRole(mData.subjectRole, 'guru');
        }
        if (typeof mData.memberRole === 'string') {
          memberRole = normalizeMemberRole(mData.memberRole);
        }
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, memberPath);
    }

    const resolvedDisplayName = clampString(
      String(userData.displayName || defaultDisplayName),
      defaultDisplayName,
      120
    );
    const resolvedUsername = sanitizeUsername(
      String(userData.username ?? derivedUsername)
    );

    const collabProfile: UserAccountProfile = {
      uid,
      username: resolvedUsername,
      email: safeEmail,
      displayName: resolvedDisplayName,
      role: 'guru',
      subjectRole: memberSubject,
      memberRole,
      provisionedBy: normalizeProvisionedBy(userData.provisionedBy),
      workspaceOwnerId: ownerUid,
      active: memberActive,
    };

    return {
      profile: collabProfile,
      disabled: !memberActive,
    };
  }

  let settingsExists = false;
  if (userData) {
    try {
      const snap = await getDoc(settingsRef);
      settingsExists = snap.exists();
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, settingsPath);
    }
  }

  let resolvedProfile: UserAccountProfile;

  if (userData) {
    const isLegacySchema =
      typeof userData.role !== 'string' ||
      typeof userData.provisionedBy !== 'string' ||
      typeof userData.active !== 'boolean' ||
      typeof userData.subjectRole !== 'string';

    const resolvedRole: UserRole = isBootstrappedAdmin
      ? 'superadmin'
      : userData.role === 'superadmin'
      ? 'superadmin'
      : 'guru';

    const resolvedSubjectRole = normalizeUserSubjectRole(
      userData.subjectRole,
      resolvedRole
    );

    const resolvedProvisionedBy: 'superadmin' | 'self' | 'owner' =
      normalizeProvisionedBy(userData.provisionedBy);

    const resolvedDisplayName = clampString(
      String(userData.displayName || defaultDisplayName),
      defaultDisplayName,
      120
    );

    const resolvedUsername = sanitizeUsername(
      String(userData.username ?? derivedUsername)
    );

    try {
      if (isLegacySchema) {
        await updateDoc(userRef, {
          username: resolvedUsername,
          email: safeEmail,
          displayName: resolvedDisplayName,
          role: resolvedRole,
          subjectRole: resolvedSubjectRole,
          provisionedBy: resolvedProvisionedBy,
          active: true,
          updatedAt: serverTimestamp(),
        });
      } else if (
        isBootstrappedAdmin &&
        (userData.role !== 'superadmin' || userData.subjectRole !== 'Superadmin')
      ) {
        await updateDoc(userRef, {
          email: safeEmail,
          displayName: resolvedDisplayName,
          role: 'superadmin',
          subjectRole: 'Superadmin',
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(userRef, {
          email: safeEmail,
          displayName: resolvedDisplayName,
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, userPath);
    }

    resolvedProfile = {
      uid,
      username: resolvedUsername,
      email: safeEmail,
      displayName: resolvedDisplayName,
      role: resolvedRole,
      subjectRole: resolvedSubjectRole,
      provisionedBy: resolvedProvisionedBy,
      active: true,
    };
  } else {
    const initialRole: UserRole = isBootstrappedAdmin ? 'superadmin' : 'guru';
    resolvedProfile = {
      uid,
      username: derivedUsername,
      email: safeEmail,
      displayName: defaultDisplayName,
      role: initialRole,
      subjectRole: initialRole === 'superadmin' ? 'Superadmin' : DEFAULT_SUBJECT,
      provisionedBy: 'self',
      active: true,
    };
  }

  // Ensure bootstrapped superadmin has an admins/{uid} entry
  if (isBootstrappedAdmin) {
    const adminRef = doc(db, 'admins', uid);
    try {
      const adminSnap = await getDoc(adminRef);
      if (!adminSnap.exists()) {
        await setDoc(adminRef, {
          uid,
          email: safeEmail,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `admins/${uid}`);
    }
  }

  if (userData && settingsExists) {
    await migrateRemainingLegacyLocalStorageIfPresent(
      uid,
      resolvedProfile.subjectRole
    );
    return { profile: resolvedProfile, disabled: false };
  }

  // First-time Firestore initialization (migrates any legacy browser data once and removes localStorage)
  const seed = consumeLegacyLocalSeed(resolvedProfile.subjectRole);

  const classIdMap = new Map<string, string>();
  const sanitizedClasses = seed.classes.map((cls) => {
    const id = sanitizeDocId(cls.id, 'cls');
    classIdMap.set(cls.id, id);
    return {
      id,
      ownerId: uid,
      name: clampString(cls.name, 'Kelas 10', 80),
      grade: clampGrade(cls.grade),
      subject: clampString(cls.subject, DEFAULT_SUBJECT, 100),
      kkm: clampKkm(cls.kkm),
    };
  });

  const validClassIds = new Set(sanitizedClasses.map((c) => c.id));
  const sanitizedStudents = seed.students
    .map((std) => {
      const mappedClassId =
        classIdMap.get(std.classId) ?? sanitizeDocId(std.classId, 'cls');
      return {
        id: sanitizeDocId(std.id, 'std'),
        ownerId: uid,
        nis: clampString(std.nis, '0000', 40),
        name: clampString(std.name, 'Murid', 120),
        classId: mappedClassId,
        scores: sanitizeScores(std.scores),
      };
    })
    .filter((s) => validClassIds.has(s.classId));

  try {
    const batch = writeBatch(db);
    if (!userData) {
      batch.set(userRef, {
        uid: resolvedProfile.uid,
        username: resolvedProfile.username,
        email: resolvedProfile.email,
        displayName: resolvedProfile.displayName,
        role: resolvedProfile.role,
        subjectRole: resolvedProfile.subjectRole,
        provisionedBy: resolvedProfile.provisionedBy,
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    if (!settingsExists) {
      batch.set(settingsRef, {
        ...sanitizeConfigPayload(seed.config, uid),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    for (const cls of sanitizedClasses) {
      batch.set(doc(db, 'users', uid, 'classes', cls.id), {
        ...cls,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
  }

  const CHUNK_SIZE = 400;
  for (let i = 0; i < sanitizedStudents.length; i += CHUNK_SIZE) {
    const chunk = sanitizedStudents.slice(i, i + CHUNK_SIZE);
    try {
      const batch = writeBatch(db);
      for (const std of chunk) {
        batch.set(doc(db, 'users', uid, 'students', std.id), {
          ...std,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `users/${uid}/students`);
    }
  }

  clearLegacyLocalStorageKeys();

  return { profile: resolvedProfile, disabled: false };
}

async function migrateRemainingLegacyLocalStorageIfPresent(
  uid: string,
  subjectRole: UserSubjectRole
): Promise<void> {
  if (!hasLegacyLocalStorageData()) {
    return;
  }

  const legacy = parseLegacyLocalStorageData();
  const legacyClasses = legacy.classes ?? [];
  const legacyStudents = legacy.students ?? [];

  if (legacyClasses.length === 0 && legacyStudents.length === 0) {
    clearLegacyLocalStorageKeys();
    return;
  }

  const existingClassIds = new Set<string>();
  const existingClassKeyToId = new Map<string, string>();
  const workingStudents: Student[] = [];
  const existingStudentIds = new Set<string>();

  try {
    const classSnap = await getDocs(
      query(collection(db, 'users', uid, 'classes'), where('ownerId', '==', uid))
    );
    for (const d of classSnap.docs) {
      const data = d.data();
      const id = String(data.id ?? d.id);
      const name = String(data.name ?? '').trim().toLowerCase();
      const grade = clampGrade(Number(data.grade ?? 10));
      existingClassIds.add(id);
      if (name) {
        existingClassKeyToId.set(`${name}::${grade}`, id);
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `users/${uid}/classes`);
  }

  try {
    const studentSnap = await getDocs(
      query(collection(db, 'users', uid, 'students'), where('ownerId', '==', uid))
    );
    for (const d of studentSnap.docs) {
      const data = d.data();
      const id = String(data.id ?? d.id);
      existingStudentIds.add(id);
      workingStudents.push({
        id,
        nis: String(data.nis ?? ''),
        name: String(data.name ?? ''),
        classId: String(data.classId ?? ''),
        scores: sanitizeScores(
          (data.scores ?? {}) as Record<string, number | null>
        ),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `users/${uid}/students`);
  }

  const fallbackSubject =
    subjectRole !== 'Superadmin' ? subjectRole : 'Matematika';
  const classIdMap = new Map<string, string>();
  const classesToCreate: Array<{
    id: string;
    ownerId: string;
    name: string;
    grade: GradeLevel;
    subject: string;
    kkm: number;
  }> = [];

  for (const cls of legacyClasses) {
    const cleanName = clampString(cls.name, 'Kelas 10', 80);
    const cleanGrade = clampGrade(cls.grade);
    const key = `${cleanName.toLowerCase()}::${cleanGrade}`;
    const candidateId = sanitizeDocId(cls.id, 'cls');

    if (existingClassIds.has(candidateId)) {
      classIdMap.set(cls.id, candidateId);
      continue;
    }
    const existingByName = existingClassKeyToId.get(key);
    if (existingByName) {
      classIdMap.set(cls.id, existingByName);
      continue;
    }

    let finalId = candidateId;
    while (existingClassIds.has(finalId)) {
      finalId = sanitizeDocId(
        `${candidateId}-${Math.random().toString(36).slice(2, 6)}`,
        'cls'
      );
    }
    existingClassIds.add(finalId);
    existingClassKeyToId.set(key, finalId);
    classIdMap.set(cls.id, finalId);

    classesToCreate.push({
      id: finalId,
      ownerId: uid,
      name: cleanName,
      grade: cleanGrade,
      subject: clampString(cls.subject || fallbackSubject, fallbackSubject, 100),
      kkm: clampKkm(cls.kkm),
    });
  }

  const studentsToCreate: Array<{
    id: string;
    ownerId: string;
    nis: string;
    name: string;
    classId: string;
    scores: Record<string, number | null>;
  }> = [];

  for (const std of legacyStudents) {
    const mappedClassId =
      classIdMap.get(std.classId) ?? sanitizeDocId(std.classId, 'cls');
    if (!existingClassIds.has(mappedClassId)) continue;

    const cleanNis = clampString(std.nis, '0000', 40);
    const cleanName = clampString(std.name, 'Murid', 120);
    const dup = findDuplicateStudent(
      workingStudents,
      cleanNis,
      cleanName,
      mappedClassId
    );
    if (dup.isDuplicate) continue;

    let finalId = sanitizeDocId(std.id, 'std');
    while (existingStudentIds.has(finalId)) {
      finalId = sanitizeDocId(
        `${finalId}-${Math.random().toString(36).slice(2, 6)}`,
        'std'
      );
    }
    existingStudentIds.add(finalId);

    const cleanScores = sanitizeScores(std.scores);
    workingStudents.push({
      id: finalId,
      nis: cleanNis,
      name: cleanName,
      classId: mappedClassId,
      scores: cleanScores,
    });
    studentsToCreate.push({
      id: finalId,
      ownerId: uid,
      nis: cleanNis,
      name: cleanName,
      classId: mappedClassId,
      scores: cleanScores,
    });
  }

  const CHUNK_SIZE = 400;
  for (let i = 0; i < classesToCreate.length; i += CHUNK_SIZE) {
    const chunk = classesToCreate.slice(i, i + CHUNK_SIZE);
    try {
      const batch = writeBatch(db);
      for (const cls of chunk) {
        batch.set(doc(db, 'users', uid, 'classes', cls.id), {
          ...cls,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `users/${uid}/classes`);
    }
  }

  for (let i = 0; i < studentsToCreate.length; i += CHUNK_SIZE) {
    const chunk = studentsToCreate.slice(i, i + CHUNK_SIZE);
    try {
      const batch = writeBatch(db);
      for (const std of chunk) {
        batch.set(doc(db, 'users', uid, 'students', std.id), {
          ...std,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `users/${uid}/students`);
    }
  }

  clearLegacyLocalStorageKeys();
}

export function subscribeAllUsers(
  onUsers: (users: UserAccountProfile[]) => void
): () => void {
  const usersQuery = query(
    collection(db, 'users'),
    where('role', 'in', ['superadmin', 'guru'])
  );
  return onSnapshot(
    usersQuery,
    (snapshot) => {
      const list: UserAccountProfile[] = snapshot.docs.map((d) => {
        const data = d.data();
        const role: UserRole =
          data.role === 'superadmin' ? 'superadmin' : 'guru';
        const workspaceOwnerId =
          typeof data.workspaceOwnerId === 'string' &&
          data.workspaceOwnerId.trim()
            ? data.workspaceOwnerId.trim()
            : undefined;
        return {
          uid: String(data.uid ?? d.id),
          username: String(data.username ?? ''),
          email: String(data.email ?? ''),
          displayName: String(data.displayName ?? ''),
          role,
          subjectRole: normalizeUserSubjectRole(data.subjectRole, role),
          provisionedBy:
            data.provisionedBy === 'superadmin'
              ? 'superadmin'
              : data.provisionedBy === 'owner'
              ? 'owner'
              : 'self',
          ...(workspaceOwnerId ? { workspaceOwnerId } : {}),
          active: data.active !== false,
          createdAt: timestampToIso(data.createdAt),
        };
      });
      list.sort((a, b) => {
        if (a.role !== b.role) return a.role === 'superadmin' ? -1 : 1;
        return a.displayName.localeCompare(b.displayName, 'id');
      });
      onUsers(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'users');
    }
  );
}

export async function provisionTeacherAccount(input: {
  mode: 'username' | 'email';
  username: string;
  email: string;
  displayName: string;
  subjectRole: TeacherSubjectRole;
  password: string;
}): Promise<UserAccountProfile> {
  const cleanUsername = sanitizeUsername(input.username);
  const cleanEmail =
    input.mode === 'username'
      ? `${cleanUsername}@${USERNAME_AUTH_DOMAIN}`
      : clampString(input.email.toLowerCase(), '', 200);
  const cleanDisplayName = clampString(
    input.displayName,
    cleanUsername || cleanEmail.split('@')[0] || 'Guru',
    120
  );
  const cleanSubjectRole = normalizeTeacherSubjectRole(input.subjectRole);

  const newUid = await createSecondaryAuthAccount(cleanEmail, input.password);
  const userPath = `users/${newUid}`;

  try {
    await setDoc(doc(db, 'users', newUid), {
      uid: newUid,
      username: input.mode === 'username' ? cleanUsername : '',
      email: cleanEmail,
      displayName: cleanDisplayName,
      role: 'guru',
      subjectRole: cleanSubjectRole,
      provisionedBy: 'superadmin',
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, userPath);
  }

  return {
    uid: newUid,
    username: input.mode === 'username' ? cleanUsername : '',
    email: cleanEmail,
    displayName: cleanDisplayName,
    role: 'guru',
    subjectRole: cleanSubjectRole,
    provisionedBy: 'superadmin',
    active: true,
  };
}

export async function updateUserSubjectRole(
  targetUid: string,
  subjectRole: TeacherSubjectRole
): Promise<void> {
  const path = `users/${targetUid}`;
  try {
    await updateDoc(doc(db, 'users', targetUid), {
      subjectRole: normalizeTeacherSubjectRole(subjectRole),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleUserActiveStatus(
  targetUid: string,
  active: boolean
): Promise<void> {
  const path = `users/${targetUid}`;
  try {
    await updateDoc(doc(db, 'users', targetUid), {
      active,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteUserProfileDoc(targetUid: string): Promise<void> {
  const path = `users/${targetUid}`;
  try {
    await deleteDoc(doc(db, 'users', targetUid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeUserProfile(
  uid: string,
  onProfile: (profile: UserAccountProfile) => void,
  onDisabled: () => void
): Unsubscribe {
  const path = `users/${uid}`;
  return onSnapshot(
    doc(db, 'users', uid),
    (snapshot) => {
      if (!snapshot.exists()) return;
      const data = snapshot.data();
      const role: UserRole =
        data.role === 'superadmin' ? 'superadmin' : 'guru';
      const workspaceOwnerId =
        typeof data.workspaceOwnerId === 'string' &&
        data.workspaceOwnerId.trim()
          ? data.workspaceOwnerId.trim()
          : undefined;
      const profile: UserAccountProfile = {
        uid: String(data.uid ?? uid),
        username: String(data.username ?? ''),
        email: String(data.email ?? ''),
        displayName: String(data.displayName ?? ''),
        role,
        subjectRole: normalizeUserSubjectRole(data.subjectRole, role),
        ...(workspaceOwnerId
          ? { memberRole: normalizeMemberRole(data.memberRole) }
          : {}),
        provisionedBy:
          data.provisionedBy === 'superadmin'
            ? 'superadmin'
            : data.provisionedBy === 'owner'
            ? 'owner'
            : 'self',
        ...(workspaceOwnerId ? { workspaceOwnerId } : {}),
        active: data.active !== false,
        createdAt: timestampToIso(data.createdAt),
      };
      if (!profile.active) {
        onDisabled();
        return;
      }
      onProfile(profile);
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

function normalizeMemberRole(value: unknown): WorkspaceMemberRole {
  return value === 'supervisor' ? 'supervisor' : 'guru';
}

export function subscribeMemberAccess(
  ownerUid: string,
  memberUid: string,
  onRevoked: () => void,
  onSubjectUpdated?: (subjectRole: string) => void,
  onRoleUpdated?: (memberRole: WorkspaceMemberRole) => void
): Unsubscribe {
  const path = `users/${ownerUid}/members/${memberUid}`;
  return onSnapshot(
    doc(db, 'users', ownerUid, 'members', memberUid),
    (snapshot) => {
      if (!snapshot.exists() || snapshot.data().active !== true) {
        onRevoked();
        return;
      }
      const nextSubj = snapshot.data().subjectRole;
      if (onSubjectUpdated && typeof nextSubj === 'string' && nextSubj.trim()) {
        onSubjectUpdated(nextSubj.trim());
      }
      if (onRoleUpdated) {
        onRoleUpdated(normalizeMemberRole(snapshot.data().memberRole));
      }
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

export function subscribeWorkspaceMembers(
  ownerUid: string,
  onMembers: (members: WorkspaceMember[]) => void
): Unsubscribe {
  const path = `users/${ownerUid}/members`;
  const membersQuery = query(
    collection(db, 'users', ownerUid, 'members'),
    where('ownerId', '==', ownerUid),
    limit(50)
  );
  return onSnapshot(
    membersQuery,
    (snapshot) => {
      const list: WorkspaceMember[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          uid: String(data.uid ?? d.id),
          ownerId: String(data.ownerId ?? ownerUid),
          username: String(data.username ?? ''),
          displayName: String(data.displayName ?? ''),
          role: 'member',
          memberRole: normalizeMemberRole(data.memberRole),
          subjectRole: String(data.subjectRole ?? DEFAULT_SUBJECT),
          active: data.active !== false,
          createdAt: timestampToIso(data.createdAt),
        };
      });
      list.sort((a, b) => a.displayName.localeCompare(b.displayName, 'id'));
      onMembers(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function provisionWorkspaceMember(input: {
  ownerUid: string;
  subjectRole: string;
  memberRole: WorkspaceMemberRole;
  displayName: string;
  username: string;
  password: string;
}): Promise<WorkspaceMember> {
  const cleanUsername = sanitizeUsername(input.username);
  if (cleanUsername.length < 3 || cleanUsername.length > 64) {
    throw new Error(
      'Username harus 3–64 karakter (huruf kecil, angka, titik, garis bawah, atau tanda hubung).'
    );
  }
  const cleanDisplayName = clampString(input.displayName, cleanUsername, 120);
  const cleanEmail = `${cleanUsername}@${USERNAME_AUTH_DOMAIN}`;
  const cleanSubjectRole = normalizeTeacherSubjectRole(input.subjectRole);
  const cleanMemberRole = normalizeMemberRole(input.memberRole);

  const newUid = await createSecondaryAuthAccount(cleanEmail, input.password);
  const batchPath = `users/${newUid}`;

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'users', newUid), {
      uid: newUid,
      username: cleanUsername,
      email: cleanEmail,
      displayName: cleanDisplayName,
      role: 'guru',
      memberRole: cleanMemberRole,
      subjectRole: cleanSubjectRole,
      provisionedBy: 'owner',
      workspaceOwnerId: input.ownerUid,
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'users', input.ownerUid, 'members', newUid), {
      uid: newUid,
      ownerId: input.ownerUid,
      username: cleanUsername,
      displayName: cleanDisplayName,
      role: 'member',
      memberRole: cleanMemberRole,
      subjectRole: cleanSubjectRole,
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, batchPath);
  }

  return {
    uid: newUid,
    ownerId: input.ownerUid,
    username: cleanUsername,
    displayName: cleanDisplayName,
    role: 'member',
    memberRole: cleanMemberRole,
    subjectRole: cleanSubjectRole,
    active: true,
  };
}

export async function updateWorkspaceMember(
  ownerUid: string,
  memberUid: string,
  patch: {
    displayName: string;
    subjectRole: string;
    memberRole: WorkspaceMemberRole;
    active: boolean;
  }
): Promise<void> {
  const path = `users/${ownerUid}/members/${memberUid}`;
  const cleanName = clampString(patch.displayName, 'Guru', 120);
  const cleanSubjectRole = normalizeTeacherSubjectRole(patch.subjectRole);
  const cleanMemberRole = normalizeMemberRole(patch.memberRole);
  const cleanActive = Boolean(patch.active);
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', ownerUid, 'members', memberUid), {
      displayName: cleanName,
      subjectRole: cleanSubjectRole,
      memberRole: cleanMemberRole,
      active: cleanActive,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'users', memberUid), {
      displayName: cleanName,
      subjectRole: cleanSubjectRole,
      memberRole: cleanMemberRole,
      active: cleanActive,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleWorkspaceMemberActive(
  ownerUid: string,
  memberUid: string,
  active: boolean
): Promise<void> {
  const path = `users/${ownerUid}/members/${memberUid}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', ownerUid, 'members', memberUid), {
      active,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'users', memberUid), {
      active,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeWorkspaceMember(
  ownerUid: string,
  memberUid: string
): Promise<void> {
  const path = `users/${ownerUid}/members/${memberUid}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'users', ownerUid, 'members', memberUid));
    batch.update(doc(db, 'users', memberUid), {
      active: false,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function updateOwnProfileName(
  user: User,
  nextName: string
): Promise<string> {
  const cleanName = clampString(nextName, 'Guru', 120);
  const path = `users/${user.uid}`;
  try {
    await updateDoc(doc(db, 'users', user.uid), {
      displayName: cleanName,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  try {
    await updateProfile(user, { displayName: cleanName });
  } catch {
    // Firestore is authoritative for displayName
  }
  return cleanName;
}

export async function updateOwnSubjectOnly(
  uid: string,
  role: UserRole,
  nextSubject: string,
  workspaceOwnerId?: string
): Promise<string> {
  const cleanSubject = clampString(nextSubject, DEFAULT_SUBJECT, 100);
  const resolvedSubject =
    role === 'guru' && cleanSubject.toLowerCase() === 'superadmin'
      ? DEFAULT_SUBJECT
      : cleanSubject;
  const path = `users/${uid}`;
  try {
    if (workspaceOwnerId && workspaceOwnerId !== uid) {
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', uid), {
        subjectRole: resolvedSubject,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'users', workspaceOwnerId, 'members', uid), {
        subjectRole: resolvedSubject,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    } else {
      await updateDoc(doc(db, 'users', uid), {
        subjectRole: resolvedSubject,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
  return resolvedSubject;
}

export async function updateOwnSubjectAndClasses(
  uid: string,
  role: UserRole,
  nextSubject: string,
  classIds: string[]
): Promise<string> {
  const cleanSubject = clampString(nextSubject, DEFAULT_SUBJECT, 100);
  const resolvedSubject =
    role === 'guru' && cleanSubject === 'Superadmin'
      ? DEFAULT_SUBJECT
      : cleanSubject;
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      subjectRole: resolvedSubject,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  if (classIds.length > 0) {
    const CHUNK_SIZE = 400;
    for (let i = 0; i < classIds.length; i += CHUNK_SIZE) {
      const chunk = classIds.slice(i, i + CHUNK_SIZE);
      try {
        const batch = writeBatch(db);
        for (const classId of chunk) {
          batch.update(doc(db, 'users', uid, 'classes', classId), {
            subject: resolvedSubject,
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `users/${uid}/classes`);
      }
    }
  }

  // Keep shared co-teacher member docs synchronized with the owner's subject
  if (resolvedSubject !== 'Superadmin') {
    try {
      const membersSnap = await getDocs(
        query(
          collection(db, 'users', uid, 'members'),
          where('ownerId', '==', uid),
          limit(50)
        )
      );
      if (!membersSnap.empty) {
        const batch = writeBatch(db);
        for (const d of membersSnap.docs) {
          batch.update(doc(db, 'users', uid, 'members', d.id), {
            subjectRole: resolvedSubject,
            updatedAt: serverTimestamp(),
          });
          batch.update(doc(db, 'users', d.id), {
            subjectRole: resolvedSubject,
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }
    } catch (error) {
      // Ignore permission/no-member edge cases for collaborator accounts
      console.warn('Could not sync subject to workspace members:', error);
    }
  }

  return resolvedSubject;
}

export async function changeOwnPassword(
  user: User,
  currentPassword: string,
  newPassword: string
): Promise<void> {
  if (!user.email) {
    throw new Error('Akun ini tidak memiliki alamat email yang valid.');
  }
  const credential = EmailAuthProvider.credential(user.email, currentPassword);
  await reauthenticateWithCredential(user, credential);
  await updatePassword(user, newPassword);
}

export function subscribeWorkspace(
  uid: string,
  callbacks: {
    onConfig: (config: AssessmentConfig) => void;
    onClasses: (classes: ClassRoom[]) => void;
    onStudents: (students: Student[]) => void;
  }
): () => void {
  const settingsPath = `users/${uid}/settings/assessment`;
  const classesPath = `users/${uid}/classes`;
  const studentsPath = `users/${uid}/students`;

  const unsubSettings: Unsubscribe = onSnapshot(
    doc(db, 'users', uid, 'settings', 'assessment'),
    (snapshot) => {
      if (snapshot.exists()) {
        callbacks.onConfig(mapDocToConfig(snapshot.data()));
      }
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, settingsPath);
    }
  );

  const classesQuery = query(
    collection(db, 'users', uid, 'classes'),
    where('ownerId', '==', uid)
  );
  const unsubClasses: Unsubscribe = onSnapshot(
    classesQuery,
    (snapshot) => {
      const list: ClassRoom[] = snapshot.docs.map((d) => {
        const data = d.data();
        const gender: ClassGender | undefined =
          data.gender === 'Putra' || data.gender === 'Putri'
            ? data.gender
            : undefined;
        const baseName =
          typeof data.baseName === 'string' && data.baseName.trim()
            ? data.baseName.trim()
            : undefined;
        const rawSubjects = Array.isArray(data.subjects)
          ? (data.subjects as unknown[])
              .filter((item): item is string => typeof item === 'string')
              .map((item) => item.trim())
              .filter((item) => item.length > 0)
          : [];
        return {
          id: String(data.id ?? d.id),
          name: String(data.name ?? 'Kelas'),
          ...(baseName ? { baseName } : {}),
          ...(gender ? { gender } : {}),
          grade: clampGrade(Number(data.grade ?? 10)),
          subject: String(data.subject ?? DEFAULT_SUBJECT),
          ...(rawSubjects.length > 0 ? { subjects: rawSubjects } : {}),
          kkm: typeof data.kkm === 'number' ? data.kkm : 75,
          periodKey: sanitizePeriodKey(data.periodKey),
          createdAt: timestampToIso(data.createdAt),
        };
      });
      list.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      callbacks.onClasses(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, classesPath);
    }
  );

  const studentsQuery = query(
    collection(db, 'users', uid, 'students'),
    where('ownerId', '==', uid)
  );
  const unsubStudents: Unsubscribe = onSnapshot(
    studentsQuery,
    (snapshot) => {
      const list: Student[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: String(data.id ?? d.id),
          nis: String(data.nis ?? ''),
          name: String(data.name ?? ''),
          classId: String(data.classId ?? ''),
          periodKey: sanitizePeriodKey(data.periodKey),
          scores: sanitizeScores(
            (data.scores ?? {}) as Record<string, number | null>
          ),
        };
      });
      list.sort((a, b) => a.name.localeCompare(b.name, 'id'));
      callbacks.onStudents(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, studentsPath);
    }
  );

  return () => {
    unsubSettings();
    unsubClasses();
    unsubStudents();
  };
}

export function getAssessmentDocId(periodKey?: string): string {
  if (!periodKey || periodKey === DEFAULT_PERIOD_KEY) {
    return 'assessment';
  }
  return `assessment_${sanitizePeriodKey(periodKey)}`;
}

export function buildDefaultPeriodConfig(
  baseConfig?: Partial<
    Pick<
      AssessmentConfig,
      | 'academicYear'
      | 'semester'
      | 'academicPeriodLocked'
      | 'academicPeriods'
      | 'kkm'
    >
  >
): AssessmentConfig {
  const cloneRegMap = (
    src: Record<GradeLevel, Record<string, RegressionBounds>>
  ): Record<GradeLevel, Record<string, RegressionBounds>> => ({
    10: Object.fromEntries(
      Object.entries(src[10] ?? {}).map(([k, v]) => [k, { ...v }])
    ),
    11: Object.fromEntries(
      Object.entries(src[11] ?? {}).map(([k, v]) => [k, { ...v }])
    ),
    12: Object.fromEntries(
      Object.entries(src[12] ?? {}).map(([k, v]) => [k, { ...v }])
    ),
  });

  return {
    uhCountByGrade: { 10: 3, 11: 3, 12: 3 },
    hasPTS: true,
    hasPAS: true,
    formula: 'RATA_UH',
    formulaByGrade: {
      10: 'RATA_UH',
      11: 'RATA_UH',
      12: 'RATA_UH',
    },
    kkm:
      typeof baseConfig?.kkm === 'number' && Number.isFinite(baseConfig.kkm)
        ? clampKkm(baseConfig.kkm)
        : INITIAL_CONFIG.kkm,
    uhTitlesByGrade: {
      10: { UH1: 'UH 1', UH2: 'UH 2', UH3: 'UH 3' },
      11: { UH1: 'UH 1', UH2: 'UH 2', UH3: 'UH 3' },
      12: { UH1: 'UH 1', UH2: 'UH 2', UH3: 'UH 3' },
    },
    regressionByGrade: cloneRegMap(INITIAL_CONFIG.regressionByGrade),
    regressionScopeByGrade: { 10: 'all', 11: 'all', 12: 'all' },
    regressionByGradePutra: cloneRegMap(INITIAL_CONFIG.regressionByGrade),
    regressionByGradePutri: cloneRegMap(INITIAL_CONFIG.regressionByGrade),
    roundingMode: 'none',
    roundingModeByGrade: { 10: 'none', 11: 'none', 12: 'none' },
    roundingDecimals: 0,
    roundingDecimalsByGrade: { 10: 0, 11: 0, 12: 0 },
    scoresLocked: false,
    scoresLockedByGrade: { 10: false, 11: false, 12: false },
    academicYear: baseConfig?.academicYear ?? DEFAULT_ACADEMIC_YEAR,
    semester: baseConfig?.semester ?? DEFAULT_ACADEMIC_SEMESTER,
    academicPeriodLocked: Boolean(baseConfig?.academicPeriodLocked),
    academicPeriods: baseConfig?.academicPeriods,
    subjectLocked: false,
  };
}

export function subscribePeriodConfig(
  uid: string,
  periodKey: string,
  onPeriodConfig: (config: AssessmentConfig | null) => void
): Unsubscribe {
  const settingId = getAssessmentDocId(periodKey);
  const path = `users/${uid}/settings/${settingId}`;
  return onSnapshot(
    doc(db, 'users', uid, 'settings', settingId),
    (snapshot) => {
      if (!snapshot.exists()) {
        onPeriodConfig(null);
        return;
      }
      onPeriodConfig(mapDocToConfig(snapshot.data()));
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

export async function saveConfigDoc(
  uid: string,
  config: AssessmentConfig,
  prevConfig?: AssessmentConfig | null,
  periodKey?: string
): Promise<void> {
  const settingId = getAssessmentDocId(periodKey);
  const isPeriodDoc = settingId !== 'assessment';
  const path = `users/${uid}/settings/${settingId}`;
  try {
    const payload = sanitizeConfigPayload(config, uid);
    const fullFields: Record<string, unknown> = {
      uhCountByGrade: payload.uhCountByGrade,
      hasPTS: payload.hasPTS,
      hasPAS: payload.hasPAS,
      formula: payload.formula,
      formulaByGrade: payload.formulaByGrade,
      kkm: payload.kkm,
      uhTitlesByGrade: payload.uhTitlesByGrade,
      regressionByGrade: payload.regressionByGrade,
      regressionScopeByGrade: payload.regressionScopeByGrade,
      regressionByGradePutra: payload.regressionByGradePutra,
      regressionByGradePutri: payload.regressionByGradePutri,
      roundingMode: payload.roundingMode,
      roundingModeByGrade: payload.roundingModeByGrade,
      roundingDecimals: payload.roundingDecimals,
      roundingDecimalsByGrade: payload.roundingDecimalsByGrade,
    };

    const patch: Record<string, unknown> = {};
    if (prevConfig) {
      const prevPayload = sanitizeConfigPayload(prevConfig, uid) as Record<
        string,
        unknown
      >;
      for (const [key, val] of Object.entries(fullFields)) {
        if (JSON.stringify(prevPayload[key]) !== JSON.stringify(val)) {
          patch[key] = val;
        }
      }
      if (Object.keys(patch).length === 0) {
        return;
      }
    } else {
      Object.assign(patch, fullFields);
    }

    patch.updatedAt = serverTimestamp();
    const docRef = doc(db, 'users', uid, 'settings', settingId);
    let activeOp: OperationType = OperationType.UPDATE;
    let activeMethod = isPeriodDoc ? 'getDoc' : 'updateDoc';
    let activeKeys = Object.keys(patch);
    let lastCreateData: Record<string, unknown> | null = null;
    try {
      if (isPeriodDoc) {
        activeOp = OperationType.GET;
        activeMethod = 'getDoc';
        const existingSnap = await getDoc(docRef);
        if (!existingSnap.exists()) {
          const createData: Record<string, unknown> = {
            ...payload,
            kkm: Number.isFinite(payload.kkm) ? payload.kkm : 75,
            uhCountByGrade: {
              '10': Math.trunc(payload.uhCountByGrade['10']) || 0,
              '11': Math.trunc(payload.uhCountByGrade['11']) || 0,
              '12': Math.trunc(payload.uhCountByGrade['12']) || 0,
            },
            roundingDecimals: Math.trunc(payload.roundingDecimals) || 0,
            roundingDecimalsByGrade: {
              '10': Math.trunc(payload.roundingDecimalsByGrade['10']) || 0,
              '11': Math.trunc(payload.roundingDecimalsByGrade['11']) || 0,
              '12': Math.trunc(payload.roundingDecimalsByGrade['12']) || 0,
            },
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          lastCreateData = createData;
          activeOp = OperationType.CREATE;
          activeMethod = 'setDoc';
          activeKeys = Object.keys(createData);
          try {
            await setDoc(docRef, createData);
            return;
          } catch (createErr) {
            const code =
              createErr && typeof createErr === 'object' && 'code' in createErr
                ? String((createErr as { code?: unknown }).code ?? '')
                : '';
            if (code === 'permission-denied') {
              try {
                const retrySnap = await getDoc(docRef);
                if (retrySnap.exists()) {
                  activeOp = OperationType.UPDATE;
                  activeMethod = 'updateDocAfterRace';
                  activeKeys = Object.keys(patch);
                  await updateDoc(docRef, patch);
                  return;
                }
              } catch {
                // Fall through to report original createErr
              }
            }
            throw createErr;
          }
        }
        activeOp = OperationType.UPDATE;
        activeMethod = 'updateDoc';
        activeKeys = Object.keys(patch);
        await updateDoc(docRef, patch);
        return;
      }
      await updateDoc(docRef, patch);
    } catch (opError) {
      const baseMsg = opError instanceof Error ? opError.message : String(opError);
      const errCode =
        opError && typeof opError === 'object' && 'code' in opError
          ? String((opError as { code?: unknown }).code ?? '')
          : '';
      const has101112 = (obj: unknown): boolean => {
        if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
        const ks = Object.keys(obj as Record<string, unknown>);
        return ks.length === 3 && ks.includes('10') && ks.includes('11') && ks.includes('12');
      };
      const cd = lastCreateData as Record<string, unknown> | null;
      const diag = cd
        ? ` diag={method:${activeMethod},code:${errCode},sid:${settingId},ownerMatch:${cd.ownerId === uid},kkm:${String(cd.kkm)}(${typeof cd.kkm}),uhInt:${Number.isInteger((cd.uhCountByGrade as Record<string, unknown>)['10'])}/${Number.isInteger((cd.uhCountByGrade as Record<string, unknown>)['11'])}/${Number.isInteger((cd.uhCountByGrade as Record<string, unknown>)['12'])},decInt:${Number.isInteger(cd.roundingDecimals)}|${Number.isInteger((cd.roundingDecimalsByGrade as Record<string, unknown>)['10'])}/${Number.isInteger((cd.roundingDecimalsByGrade as Record<string, unknown>)['11'])}/${Number.isInteger((cd.roundingDecimalsByGrade as Record<string, unknown>)['12'])},gk:${has101112(cd.uhCountByGrade)}/${has101112(cd.formulaByGrade)}/${has101112(cd.uhTitlesByGrade)}/${has101112(cd.regressionByGrade)}/${has101112(cd.regressionScopeByGrade)}/${has101112(cd.regressionByGradePutra)}/${has101112(cd.regressionByGradePutri)}/${has101112(cd.roundingModeByGrade)}/${has101112(cd.roundingDecimalsByGrade)},apArr:${Array.isArray(cd.academicPeriods)},apLen:${Array.isArray(cd.academicPeriods) ? cd.academicPeriods.length : -1},tsEq:${cd.createdAt !== undefined && cd.updatedAt !== undefined},yr:${String(cd.academicYear)},sem:${String(cd.semester)}}`
        : ` diag={method:${activeMethod},code:${errCode},sid:${settingId}}`;
      handleFirestoreError(
        new Error(`${baseMsg} [keys: ${activeKeys.join(',')}]${diag}`),
        activeOp,
        path
      );
    }
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('{"error":')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

function sanitizeClassSubjects(
  subjects: string[] | undefined,
  fallbackSubject?: string
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  if (Array.isArray(subjects)) {
    for (const raw of subjects) {
      if (typeof raw !== 'string') continue;
      const trimmed = raw.trim().slice(0, 100);
      if (!trimmed || trimmed.toLowerCase() === 'superadmin') continue;
      const key = trimmed.toLowerCase();
      if (!seen.has(key) && out.length < 20) {
        seen.add(key);
        out.push(trimmed);
      }
    }
  }
  if (out.length === 0) {
    out.push(clampString(fallbackSubject ?? DEFAULT_SUBJECT, DEFAULT_SUBJECT, 100));
  }
  return out;
}

export async function createClassDoc(
  uid: string,
  cls: ClassRoom
): Promise<void> {
  const safeId = sanitizeDocId(cls.id, 'cls');
  const path = `users/${uid}/classes/${safeId}`;
  try {
    const cleanBaseName = cls.baseName?.trim()
      ? clampString(cls.baseName, 'Kelas', 60)
      : undefined;
    const cleanGender: ClassGender | undefined =
      cls.gender === 'Putra' || cls.gender === 'Putri' ? cls.gender : undefined;
    const cleanSubject = clampString(cls.subject, DEFAULT_SUBJECT, 100);
    const cleanSubjects = sanitizeClassSubjects(cls.subjects, cleanSubject);
    await setDoc(doc(db, 'users', uid, 'classes', safeId), {
      id: safeId,
      ownerId: uid,
      name: clampString(cls.name, 'Kelas Baru', 80),
      ...(cleanBaseName ? { baseName: cleanBaseName } : {}),
      ...(cleanGender ? { gender: cleanGender } : {}),
      grade: clampGrade(cls.grade),
      subject: cleanSubject,
      subjects: cleanSubjects,
      kkm: clampKkm(cls.kkm),
      periodKey: sanitizePeriodKey(cls.periodKey),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateClassDoc(
  uid: string,
  classId: string,
  data: {
    name: string;
    baseName?: string;
    gender?: ClassGender;
    grade: GradeLevel;
    subject: string;
    subjects?: string[];
    kkm: number;
  }
): Promise<void> {
  const path = `users/${uid}/classes/${classId}`;
  try {
    const cleanBaseName = data.baseName?.trim()
      ? clampString(data.baseName, 'Kelas', 60)
      : undefined;
    const cleanGender: ClassGender | undefined =
      data.gender === 'Putra' || data.gender === 'Putri' ? data.gender : undefined;
    const cleanSubject = clampString(data.subject, DEFAULT_SUBJECT, 100);
    const payload: Record<string, unknown> = {
      name: clampString(data.name, 'Kelas', 80),
      ...(cleanBaseName ? { baseName: cleanBaseName } : {}),
      ...(cleanGender ? { gender: cleanGender } : {}),
      grade: clampGrade(data.grade),
      subject: cleanSubject,
      kkm: clampKkm(data.kkm),
      updatedAt: serverTimestamp(),
    };
    if (Array.isArray(data.subjects) && data.subjects.length > 0) {
      payload.subjects = sanitizeClassSubjects(data.subjects, cleanSubject);
    }
    await updateDoc(doc(db, 'users', uid, 'classes', classId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateClassSubjectsDoc(
  uid: string,
  classId: string,
  subjects: string[],
  primarySubject?: string
): Promise<string[]> {
  const path = `users/${uid}/classes/${classId}`;
  const cleanSubjects = sanitizeClassSubjects(subjects, primarySubject);
  try {
    await updateDoc(doc(db, 'users', uid, 'classes', classId), {
      subjects: cleanSubjects,
      subject: cleanSubjects[0],
      updatedAt: serverTimestamp(),
    });
    return cleanSubjects;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteClassAndStudents(
  uid: string,
  classId: string,
  studentIdsInClass: string[]
): Promise<void> {
  const path = `users/${uid}/classes/${classId}`;
  try {
    const CHUNK_SIZE = 400;
    for (let i = 0; i < studentIdsInClass.length; i += CHUNK_SIZE) {
      const batch = writeBatch(db);
      for (const sid of studentIdsInClass.slice(i, i + CHUNK_SIZE)) {
        batch.delete(doc(db, 'users', uid, 'students', sid));
      }
      await batch.commit();
    }
    await deleteDoc(doc(db, 'users', uid, 'classes', classId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createStudentDoc(
  uid: string,
  student: Student
): Promise<void> {
  const safeId = sanitizeDocId(student.id, 'std');
  const path = `users/${uid}/students/${safeId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'students', safeId), {
      id: safeId,
      ownerId: uid,
      nis: clampString(student.nis, '0000', 40),
      name: clampString(student.name, 'Murid', 120),
      classId: sanitizeDocId(student.classId, 'cls'),
      periodKey: sanitizePeriodKey(student.periodKey),
      scores: sanitizeScores(student.scores),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateStudentProfileDoc(
  uid: string,
  student: Student
): Promise<void> {
  const path = `users/${uid}/students/${student.id}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'students', student.id), {
      nis: clampString(student.nis, '0000', 40),
      name: clampString(student.name, 'Murid', 120),
      classId: sanitizeDocId(student.classId, 'cls'),
      scores: sanitizeScores(student.scores),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateStudentScoresDoc(
  uid: string,
  studentId: string,
  scores: Record<string, number | null>
): Promise<void> {
  const path = `users/${uid}/students/${studentId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'students', studentId), {
      scores: sanitizeScores(scores),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function batchUpdateStudentsScoresDocs(
  uid: string,
  updates: Array<{ studentId: string; scores: Record<string, number | null> }>
): Promise<void> {
  if (updates.length === 0) return;
  const CHUNK_SIZE = 400;
  for (let i = 0; i < updates.length; i += CHUNK_SIZE) {
    const chunk = updates.slice(i, i + CHUNK_SIZE);
    try {
      const batch = writeBatch(db);
      for (const item of chunk) {
        batch.update(doc(db, 'users', uid, 'students', item.studentId), {
          scores: sanitizeScores(item.scores),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${uid}/students`);
    }
  }
}

export async function batchCreateStudentDocs(
  uid: string,
  students: Student[]
): Promise<void> {
  if (students.length === 0) return;
  const CHUNK_SIZE = 400;
  for (let i = 0; i < students.length; i += CHUNK_SIZE) {
    const chunk = students.slice(i, i + CHUNK_SIZE);
    try {
      const batch = writeBatch(db);
      for (const s of chunk) {
        const safeId = sanitizeDocId(s.id, 'std');
        batch.set(doc(db, 'users', uid, 'students', safeId), {
          id: safeId,
          ownerId: uid,
          nis: clampString(s.nis, '0000', 40),
          name: clampString(s.name, 'Murid', 120),
          classId: sanitizeDocId(s.classId, 'cls'),
          periodKey: sanitizePeriodKey(s.periodKey),
          scores: sanitizeScores(s.scores),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `users/${uid}/students`);
    }
  }
}

export async function deleteStudentDoc(
  uid: string,
  studentId: string
): Promise<void> {
  const path = `users/${uid}/students/${studentId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'students', studentId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function applyExcelImportToFirestore(
  uid: string,
  prevClasses: ClassRoom[],
  prevStudents: Student[],
  nextClasses: ClassRoom[],
  nextStudents: Student[]
): Promise<void> {
  const prevClassIds = new Set(prevClasses.map((c) => c.id));
  const newClasses = nextClasses.filter((c) => !prevClassIds.has(c.id));

  const prevStudentMap = new Map(prevStudents.map((s) => [s.id, s]));
  const newStudents: Student[] = [];
  const updatedStudents: Student[] = [];

  for (const s of nextStudents) {
    const existing = prevStudentMap.get(s.id);
    if (!existing) {
      newStudents.push(s);
    } else if (JSON.stringify(existing.scores) !== JSON.stringify(s.scores)) {
      updatedStudents.push(s);
    }
  }

  if (newClasses.length > 0) {
    const CHUNK_SIZE = 400;
    for (let i = 0; i < newClasses.length; i += CHUNK_SIZE) {
      const chunk = newClasses.slice(i, i + CHUNK_SIZE);
      try {
        const batch = writeBatch(db);
        for (const cls of chunk) {
          const safeId = sanitizeDocId(cls.id, 'cls');
          batch.set(doc(db, 'users', uid, 'classes', safeId), {
            id: safeId,
            ownerId: uid,
            name: clampString(cls.name, 'Kelas Baru', 80),
            grade: clampGrade(cls.grade),
            subject: clampString(cls.subject, 'Mata Pelajaran Umum', 100),
            kkm: clampKkm(cls.kkm),
            periodKey: sanitizePeriodKey(cls.periodKey),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `users/${uid}/classes`);
      }
    }
  }

  await batchCreateStudentDocs(uid, newStudents);
  await batchUpdateStudentsScoresDocs(
    uid,
    updatedStudents.map((s) => ({ studentId: s.id, scores: s.scores }))
  );
}

export function makePeriodScopedId(
  sourceId: string,
  targetPeriodKey: string
): string {
  const cleanKey = sanitizePeriodKey(targetPeriodKey);
  const rawSrc = sanitizeDocId(sourceId, 'item');
  const cleanSrc = rawSrc.replace(/^\d{4}_\d{4}_(?:Ganjil|Genap)-/, '') || rawSrc;
  const prefix = `${cleanKey}-`;
  const combined = `${prefix}${cleanSrc}`;
  if (combined.length <= 128) return combined;
  const tail = cleanSrc.slice(-(128 - prefix.length));
  return `${prefix}${tail}`;
}

export async function seedGenapPeriodFromGanjilDoc(
  uid: string,
  sourceClasses: ClassRoom[],
  sourceStudents: Student[],
  sourceFinalByStudentId: Map<string, number>,
  targetPeriodKey: string
): Promise<{ classes: ClassRoom[]; students: Student[] }> {
  const cleanTargetKey = sanitizePeriodKey(targetPeriodKey);
  if (sourceClasses.length === 0) {
    return { classes: [], students: [] };
  }

  const classIdMap = new Map<string, string>();
  const nowIso = new Date().toISOString();
  const nextClasses: ClassRoom[] = sourceClasses.map((cls) => {
    const newId = makePeriodScopedId(cls.id, cleanTargetKey);
    classIdMap.set(cls.id, newId);
    return {
      id: newId,
      name: cls.name,
      ...(cls.baseName ? { baseName: cls.baseName } : {}),
      ...(cls.gender ? { gender: cls.gender } : {}),
      grade: cls.grade,
      subject: cls.subject,
      ...(Array.isArray(cls.subjects) && cls.subjects.length > 0
        ? { subjects: sanitizeClassSubjects(cls.subjects, cls.subject) }
        : {}),
      kkm: cls.kkm,
      periodKey: cleanTargetKey,
      createdAt: nowIso,
    };
  });

  const CHUNK_SIZE = 400;
  for (let i = 0; i < nextClasses.length; i += CHUNK_SIZE) {
    const chunk = nextClasses.slice(i, i + CHUNK_SIZE);
    try {
      const batch = writeBatch(db);
      for (const cls of chunk) {
        const cleanBaseName = cls.baseName?.trim()
          ? clampString(cls.baseName, 'Kelas', 60)
          : undefined;
        const cleanGender: ClassGender | undefined =
          cls.gender === 'Putra' || cls.gender === 'Putri'
            ? cls.gender
            : undefined;
        batch.set(doc(db, 'users', uid, 'classes', cls.id), {
          id: cls.id,
          ownerId: uid,
          name: clampString(cls.name, 'Kelas', 80),
          ...(cleanBaseName ? { baseName: cleanBaseName } : {}),
          ...(cleanGender ? { gender: cleanGender } : {}),
          grade: clampGrade(cls.grade),
          subject: clampString(cls.subject, DEFAULT_SUBJECT, 100),
          ...(Array.isArray(cls.subjects) && cls.subjects.length > 0
            ? { subjects: sanitizeClassSubjects(cls.subjects, cls.subject) }
            : {}),
          kkm: clampKkm(cls.kkm),
          periodKey: cleanTargetKey,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `users/${uid}/classes`);
    }
  }

  const nextStudents: Student[] = [];
  for (const s of sourceStudents) {
    const mappedClassId = classIdMap.get(s.classId);
    if (!mappedClassId) continue;
    const prevFinal = sourceFinalByStudentId.get(s.id);
    const hasPrevFinal =
      typeof prevFinal === 'number' && Number.isFinite(prevFinal);
    const initialScores: Record<string, number | null> = hasPrevFinal
      ? { NILAI_SEBELUMNYA: Math.max(0, Math.min(100, Math.round(prevFinal * 100) / 100)) }
      : {};
    nextStudents.push({
      id: makePeriodScopedId(s.id, cleanTargetKey),
      nis: s.nis,
      name: s.name,
      classId: mappedClassId,
      periodKey: cleanTargetKey,
      scores: sanitizeScores(initialScores),
    });
  }

  await batchCreateStudentDocs(uid, nextStudents);

  return { classes: nextClasses, students: nextStudents };
}

const ALLOWED_CHANGE_LOG_ACTIONS = new Set<ChangeLogAction>([
  'score_update',
  'bulk_score',
  'config_update',
  'uh_delete',
  'student_create',
  'student_update',
  'student_delete',
  'student_bulk_add',
  'class_create',
  'class_update',
  'class_delete',
  'undo',
  'redo',
  'member_add',
  'member_toggle',
  'member_remove',
  'subject_update',
  'scores_lock',
  'scores_unlock',
  'lock_password_update',
]);

export const HISTORY_PAGE_SIZE = 50;

function mapDocToHistoryEntry(
  docSnap: QueryDocumentSnapshot,
  workspaceUid: string
): ChangeLogEntry {
  const data = docSnap.data();
  const rawAction = String(data.action ?? 'config_update') as ChangeLogAction;
  return {
    id: String(data.id ?? docSnap.id),
    ownerId: String(data.ownerId ?? workspaceUid),
    actorUid: String(data.actorUid ?? ''),
    actorName: String(data.actorName ?? 'Pengguna'),
    actorRole: data.actorRole === 'member' ? 'member' : 'owner',
    action: ALLOWED_CHANGE_LOG_ACTIONS.has(rawAction)
      ? rawAction
      : 'config_update',
    target: String(data.target ?? 'Data Nilai'),
    summary: String(data.summary ?? ''),
    ...(typeof data.subject === 'string' && data.subject.trim()
      ? { subject: data.subject.trim() }
      : {}),
    createdAt: timestampToIso(data.createdAt),
  };
}

export async function logWorkspaceChange(
  workspaceUid: string,
  actor: HistoryActor,
  entry: {
    action: ChangeLogAction;
    target: string;
    summary: string;
    subject?: string;
  }
): Promise<void> {
  const revTs = String(Math.max(0, 9999999999999 - Date.now())).padStart(
    13,
    '0'
  );
  const rand = Math.random().toString(36).slice(2, 8);
  const logId = sanitizeDocId(`log-${revTs}-${rand}`, 'log');
  const path = `users/${workspaceUid}/history/${logId}`;
  const cleanAction: ChangeLogAction = ALLOWED_CHANGE_LOG_ACTIONS.has(
    entry.action
  )
    ? entry.action
    : 'config_update';
  const cleanRole: 'owner' | 'member' =
    actor.uid === workspaceUid ? 'owner' : 'member';
  const cleanSubject =
    typeof entry.subject === 'string' && entry.subject.trim()
      ? entry.subject.trim().slice(0, 100)
      : '';

  try {
    await setDoc(doc(db, 'users', workspaceUid, 'history', logId), {
      id: logId,
      ownerId: workspaceUid,
      actorUid: sanitizeDocId(actor.uid, 'usr'),
      actorName: clampString(actor.name, 'Pengguna', 120),
      actorRole: cleanRole,
      action: cleanAction,
      target: clampString(entry.target, 'Data Nilai', 160),
      summary: clampString(entry.summary, 'Perubahan disimpan', 320),
      ...(cleanSubject ? { subject: cleanSubject } : {}),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export interface HistoryPageResult {
  logs: ChangeLogEntry[];
  lastDoc: QueryDocumentSnapshot | null;
  hasMore: boolean;
}

export function subscribeWorkspaceHistory(
  workspaceUid: string,
  onUpdate: (result: HistoryPageResult) => void,
  pageSize: number = HISTORY_PAGE_SIZE
): Unsubscribe {
  const path = `users/${workspaceUid}/history`;
  const historyQuery = query(
    collection(db, 'users', workspaceUid, 'history'),
    where('ownerId', '==', workspaceUid),
    limit(pageSize)
  );
  return onSnapshot(
    historyQuery,
    (snapshot) => {
      const list = snapshot.docs.map((d) =>
        mapDocToHistoryEntry(d, workspaceUid)
      );
      list.sort((a, b) => {
        const idDiff = a.id.localeCompare(b.id);
        if (idDiff !== 0) return idDiff;
        return b.createdAt.localeCompare(a.createdAt);
      });
      const lastDoc =
        snapshot.docs.length > 0
          ? snapshot.docs[snapshot.docs.length - 1]
          : null;
      onUpdate({
        logs: list,
        lastDoc,
        hasMore: snapshot.docs.length >= pageSize,
      });
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function fetchOlderWorkspaceHistory(
  workspaceUid: string,
  afterDoc: DocumentSnapshot,
  pageSize: number = HISTORY_PAGE_SIZE
): Promise<HistoryPageResult> {
  const path = `users/${workspaceUid}/history`;
  try {
    const historyQuery = query(
      collection(db, 'users', workspaceUid, 'history'),
      where('ownerId', '==', workspaceUid),
      startAfter(afterDoc),
      limit(pageSize)
    );
    const snapshot = await getDocs(historyQuery);
    const list = snapshot.docs.map((d) =>
      mapDocToHistoryEntry(d, workspaceUid)
    );
    list.sort((a, b) => {
      const idDiff = a.id.localeCompare(b.id);
      if (idDiff !== 0) return idDiff;
      return b.createdAt.localeCompare(a.createdAt);
    });
    const lastDoc =
      snapshot.docs.length > 0
        ? snapshot.docs[snapshot.docs.length - 1]
        : null;
    return {
      logs: list,
      lastDoc,
      hasMore: snapshot.docs.length >= pageSize,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchWorkspaceHistoryCount(
  workspaceUid: string
): Promise<number> {
  const path = `users/${workspaceUid}/history`;
  try {
    const countQuery = query(
      collection(db, 'users', workspaceUid, 'history'),
      where('ownerId', '==', workspaceUid)
    );
    const snap = await getCountFromServer(countQuery);
    return snap.data().count;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function setGradeScoresLockedDoc(
  workspaceUid: string,
  nextMap: Record<GradeLevel, boolean>,
  periodKey?: string
): Promise<void> {
  const settingId = getAssessmentDocId(periodKey);
  const isPeriodDoc = settingId !== 'assessment';
  const path = `users/${workspaceUid}/settings/${settingId}`;
  const docRef = doc(db, 'users', workspaceUid, 'settings', settingId);
  const lockedPayload = {
    '10': Boolean(nextMap[10]),
    '11': Boolean(nextMap[11]),
    '12': Boolean(nextMap[12]),
  };
  let activeOp: OperationType = OperationType.UPDATE;
  try {
    if (isPeriodDoc) {
      await runTransaction(db, async (tx) => {
        activeOp = OperationType.GET;
        const existingSnap = await tx.get(docRef);
        if (!existingSnap.exists()) {
          const base = sanitizeConfigPayload(
            buildDefaultPeriodConfig(),
            workspaceUid
          );
          activeOp = OperationType.CREATE;
          tx.set(docRef, {
            ...base,
            scoresLocked: false,
            scoresLockedByGrade: lockedPayload,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          return;
        }
        activeOp = OperationType.UPDATE;
        tx.update(docRef, {
          scoresLockedByGrade: lockedPayload,
          scoresLocked: false,
          updatedAt: serverTimestamp(),
        });
      });
      return;
    }
    await updateDoc(docRef, {
      scoresLockedByGrade: lockedPayload,
      scoresLocked: false,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, activeOp, path);
  }
}

export async function saveSubjectLockDoc(
  workspaceUid: string,
  subjectLocked: boolean
): Promise<boolean> {
  const path = `users/${workspaceUid}/settings/assessment`;
  const cleanLocked = Boolean(subjectLocked);
  try {
    await updateDoc(doc(db, 'users', workspaceUid, 'settings', 'assessment'), {
      subjectLocked: cleanLocked,
      updatedAt: serverTimestamp(),
    });
    return cleanLocked;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveAcademicPeriodDoc(
  workspaceUid: string,
  period: {
    academicYear: string;
    semester: AcademicSemester;
    academicPeriodLocked: boolean;
    academicPeriods?: AcademicPeriodEntry[];
  }
): Promise<{
  academicYear: string;
  semester: AcademicSemester;
  academicPeriodLocked: boolean;
  academicPeriods: AcademicPeriodEntry[];
}> {
  const path = `users/${workspaceUid}/settings/assessment`;
  const cleanYear = sanitizeAcademicYear(period.academicYear);
  const cleanSemester = sanitizeSemester(period.semester);
  const cleanLocked = Boolean(period.academicPeriodLocked);
  const cleanPeriods = sanitizeAcademicPeriods(
    period.academicPeriods,
    cleanYear,
    cleanSemester
  );
  try {
    await updateDoc(doc(db, 'users', workspaceUid, 'settings', 'assessment'), {
      academicYear: cleanYear,
      semester: cleanSemester,
      academicPeriodLocked: cleanLocked,
      academicPeriods: cleanPeriods,
      updatedAt: serverTimestamp(),
    });
    return {
      academicYear: cleanYear,
      semester: cleanSemester,
      academicPeriodLocked: cleanLocked,
      academicPeriods: cleanPeriods,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeGradeLockConfig(
  workspaceUid: string,
  onLockConfig: (lockCfg: GradeLockConfig) => void
): Unsubscribe {
  const path = `users/${workspaceUid}/settings/lock`;
  return onSnapshot(
    doc(db, 'users', workspaceUid, 'settings', 'lock'),
    (snapshot) => {
      if (!snapshot.exists()) {
        onLockConfig({ configured: false });
        return;
      }
      const data = snapshot.data();
      const hash =
        typeof data.lockPasswordHash === 'string' ? data.lockPasswordHash : '';
      const salt =
        typeof data.lockPasswordSalt === 'string' ? data.lockPasswordSalt : '';
      const valid = /^[a-f0-9]{64}$/i.test(hash) && /^[a-f0-9]{32}$/i.test(salt);
      onLockConfig(
        valid
          ? {
              configured: true,
              lockPasswordHash: hash,
              lockPasswordSalt: salt,
            }
          : { configured: false }
      );
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

export async function saveGradeLockPassword(
  ownerUid: string,
  plainPassword: string
): Promise<void> {
  const path = `users/${ownerUid}/settings/lock`;
  const { hash, salt } = await hashLockPassword(plainPassword);
  const lockRef = doc(db, 'users', ownerUid, 'settings', 'lock');
  try {
    const existingSnap = await getDoc(lockRef);
    if (existingSnap.exists()) {
      await updateDoc(lockRef, {
        lockPasswordHash: hash,
        lockPasswordSalt: salt,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(lockRef, {
        ownerId: ownerUid,
        lockPasswordHash: hash,
        lockPasswordSalt: salt,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      path
    );
  }
}

export function sanitizeSchoolLogo(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 200000) return '';
  if (
    /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed) ||
    /^https:\/\/[^\s]+$/.test(trimmed)
  ) {
    return trimmed;
  }
  return '';
}

export function subscribeSchoolBranding(
  workspaceUid: string,
  onBranding: (branding: SchoolBranding) => void
): Unsubscribe {
  const path = `users/${workspaceUid}/settings/branding`;
  return onSnapshot(
    doc(db, 'users', workspaceUid, 'settings', 'branding'),
    (snapshot) => {
      if (!snapshot.exists()) {
        onBranding({ schoolName: '', schoolMotto: '', schoolLogo: '' });
        return;
      }
      const data = snapshot.data();
      onBranding({
        schoolName:
          typeof data.schoolName === 'string'
            ? data.schoolName.trim().slice(0, 100)
            : '',
        schoolMotto:
          typeof data.schoolMotto === 'string'
            ? data.schoolMotto.trim().slice(0, 160)
            : '',
        schoolLogo: sanitizeSchoolLogo(data.schoolLogo),
      });
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

export async function saveSchoolBrandingDoc(
  ownerUid: string,
  input: SchoolBranding
): Promise<SchoolBranding> {
  const path = `users/${ownerUid}/settings/branding`;
  const brandingRef = doc(db, 'users', ownerUid, 'settings', 'branding');
  const cleanName = input.schoolName.trim().slice(0, 100);
  const cleanMotto = input.schoolMotto.trim().slice(0, 160);
  const rawLogo = input.schoolLogo.trim();
  const cleanLogo = rawLogo ? sanitizeSchoolLogo(rawLogo) : '';

  if (rawLogo && !cleanLogo) {
    throw new Error(
      'Format logo tidak valid. Gunakan file PNG, JPG, atau WebP (maks. 200 KB setelah dikompres) atau URL https://.'
    );
  }

  let activeOp: OperationType = OperationType.GET;
  try {
    await runTransaction(db, async (tx) => {
      activeOp = OperationType.GET;
      const existingSnap = await tx.get(brandingRef);
      if (existingSnap.exists()) {
        activeOp = OperationType.UPDATE;
        tx.update(brandingRef, {
          schoolName: cleanName,
          schoolMotto: cleanMotto,
          schoolLogo: cleanLogo,
          updatedAt: serverTimestamp(),
        });
      } else {
        activeOp = OperationType.CREATE;
        tx.set(brandingRef, {
          ownerId: ownerUid,
          schoolName: cleanName,
          schoolMotto: cleanMotto,
          schoolLogo: cleanLogo,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch (error) {
    handleFirestoreError(error, activeOp, path);
  }

  return {
    schoolName: cleanName,
    schoolMotto: cleanMotto,
    schoolLogo: cleanLogo,
  };
}

