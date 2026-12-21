import {
  AssessmentColumn,
  AssessmentConfig,
  ClassGender,
  ClassRoom,
  ColumnRecommendation,
  ColumnStats,
  ComputedStudentRow,
  GradeLevel,
  OptimalBoundsColumnResult,
  OptimalBoundsSummaryStats,
  OptimalBoundsTargets,
  OptimalRegressionResult,
  RegressionBounds,
  RegressionGenderScope,
  RoundingMode,
  Student,
} from '../types/academic';

export const GRADE_LEVELS: GradeLevel[] = [10, 11, 12];

export function inferGradeFromClassName(name: string): GradeLevel {
  const upper = name.trim().toUpperCase();
  if (/^(XII|12)\b/.test(upper) || /\b(XII|12)\b/.test(upper)) return 12;
  if (/^(XI|11)\b/.test(upper) || /\b(XI|11)\b/.test(upper)) return 11;
  return 10;
}

export function normalizeClassBaseName(
  grade: GradeLevel,
  rawName: string
): string {
  let clean = (rawName ?? '').trim().replace(/\s+/g, ' ');
  const gradePrefixRegex = new RegExp(`^${grade}\\s+`, 'i');
  clean = clean.replace(gradePrefixRegex, '').trim();
  clean = clean.replace(/\s+(putra|putri)$/i, '').trim();
  return clean;
}

export function formatClassFullName(
  grade: GradeLevel,
  rawName: string,
  gender: ClassGender
): string {
  const cleanBase = normalizeClassBaseName(grade, rawName);
  if (!cleanBase) return '';
  return `${grade} ${cleanBase} ${gender}`;
}

export function parseClassParts(cls: ClassRoom): {
  grade: GradeLevel;
  baseName: string;
  gender: ClassGender;
} {
  const inferredGender: ClassGender =
    cls.gender === 'Putri' || cls.gender === 'Putra'
      ? cls.gender
      : /\bputri$/i.test(cls.name.trim())
      ? 'Putri'
      : 'Putra';
  const baseName =
    cls.baseName?.trim() ||
    normalizeClassBaseName(cls.grade, cls.name) ||
    cls.name.trim();
  return {
    grade: cls.grade,
    baseName,
    gender: inferredGender,
  };
}

export function getClassGender(cls: ClassRoom): ClassGender | null {
  if (cls.gender === 'Putra' || cls.gender === 'Putri') {
    return cls.gender;
  }
  const trimmed = cls.name.trim();
  if (/\bputri\b/i.test(trimmed)) return 'Putri';
  if (/\bputra\b/i.test(trimmed)) return 'Putra';
  return null;
}

export function getAssessmentColumns(
  config: AssessmentConfig,
  grade: GradeLevel = 10
): AssessmentColumn[] {
  const cols: AssessmentColumn[] = [];
  const rawCount = config.uhCountByGrade?.[grade] ?? 3;
  const count = Math.max(0, Math.min(12, Math.floor(rawCount)));
  const gradeTitles = config.uhTitlesByGrade?.[grade] ?? {};

  for (let i = 1; i <= count; i++) {
    const key = `UH${i}`;
    const customTitle = gradeTitles[key]?.trim();
    cols.push({
      key,
      label: customTitle ? `${customTitle} (Ulangan Harian ${i})` : `Ulangan Harian ${i}`,
      shortLabel: customTitle || `UH ${i}`,
      type: 'UH',
    });
  }

  if (config.hasPTS) {
    cols.push({
      key: 'PTS',
      label: 'Penilaian Tengah Semester',
      shortLabel: 'PTS',
      type: 'PTS',
    });
  }

  if (config.hasPAS) {
    cols.push({
      key: 'PAS',
      label: 'Penilaian Akhir Semester',
      shortLabel: 'PAS',
      type: 'PAS',
    });
  }

  return cols;
}

export function getDefaultBoundsForColumn(colKey: string, kkm: number): RegressionBounds {
  const lower = Math.max(0, Math.min(95, kkm));
  return {
    enabled: true,
    lowerBound: colKey === 'PAS' ? Math.max(lower, 75) : lower,
    upperBound: 95,
  };
}

export function getGradeRegressionScope(
  config: AssessmentConfig,
  grade: GradeLevel
): RegressionGenderScope {
  const scope = config.regressionScopeByGrade?.[grade];
  return scope === 'Putra' || scope === 'Putri' ? scope : 'all';
}

export function getGradeRegressionBounds(
  config: AssessmentConfig,
  grade: GradeLevel,
  colKey: string,
  scopeOrGender?: RegressionGenderScope | ClassGender | null
): RegressionBounds {
  if (scopeOrGender === 'Putra') {
    return (
      config.regressionByGradePutra?.[grade]?.[colKey] ??
      config.regressionByGrade?.[grade]?.[colKey] ??
      getDefaultBoundsForColumn(colKey, config.kkm)
    );
  }
  if (scopeOrGender === 'Putri') {
    return (
      config.regressionByGradePutri?.[grade]?.[colKey] ??
      config.regressionByGrade?.[grade]?.[colKey] ??
      getDefaultBoundsForColumn(colKey, config.kkm)
    );
  }
  return (
    config.regressionByGrade?.[grade]?.[colKey] ??
    getDefaultBoundsForColumn(colKey, config.kkm)
  );
}

export function getEffectiveStudentRegressionBounds(
  config: AssessmentConfig,
  grade: GradeLevel,
  colKey: string,
  cls: ClassRoom | undefined
): RegressionBounds {
  const activeScope = getGradeRegressionScope(config, grade);
  if (activeScope === 'all') {
    return getGradeRegressionBounds(config, grade, colKey, 'all');
  }
  const classGender = cls ? getClassGender(cls) : null;
  return getGradeRegressionBounds(config, grade, colKey, classGender);
}

export function getGradeFormula(
  config: AssessmentConfig,
  grade: GradeLevel
): string {
  const perGrade = config.formulaByGrade?.[grade];
  if (typeof perGrade === 'string') {
    return perGrade;
  }
  return config.formula || '0.4 * RATA_UH + 0.3 * PTS + 0.3 * PAS';
}

export function getGradeRoundingMode(
  config: AssessmentConfig,
  grade: GradeLevel
): RoundingMode {
  const perGrade = config.roundingModeByGrade?.[grade];
  if (
    perGrade === 'none' ||
    perGrade === 'ROUND' ||
    perGrade === 'ROUNDUP' ||
    perGrade === 'ROUNDDOWN'
  ) {
    return perGrade;
  }
  const legacy = config.roundingMode;
  return legacy === 'ROUND' || legacy === 'ROUNDUP' || legacy === 'ROUNDDOWN'
    ? legacy
    : 'none';
}

export function getGradeRoundingDecimals(
  config: AssessmentConfig,
  grade: GradeLevel
): number {
  const perGrade = config.roundingDecimalsByGrade?.[grade];
  if (typeof perGrade === 'number' && Number.isFinite(perGrade)) {
    return Math.max(0, Math.min(2, Math.floor(perGrade)));
  }
  const legacy = config.roundingDecimals;
  if (typeof legacy === 'number' && Number.isFinite(legacy)) {
    return Math.max(0, Math.min(2, Math.floor(legacy)));
  }
  return 0;
}

export function computeColumnStats(students: Student[], colKey: string): ColumnStats {
  const values = students
    .map((s) => s.scores[colKey])
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));

  if (values.length === 0) {
    return { count: 0, min: 0, max: 0, mean: 0, stdDev: 0 };
  }

  const min = Math.min(...values);
  const max = Math.max(...values);
  const mean = values.reduce((acc, val) => acc + val, 0) / values.length;
  const variance =
    values.reduce((acc, val) => acc + Math.pow(val - mean, 2), 0) / values.length;

  return {
    count: values.length,
    min,
    max,
    mean,
    stdDev: Math.sqrt(variance),
  };
}

export function computeLinearCoefficients(
  rawMin: number,
  rawMax: number,
  lowerBound: number,
  upperBound: number
): { slope: number; intercept: number } {
  if (Math.abs(rawMax - rawMin) < 1e-9) {
    const mid = (lowerBound + upperBound) / 2;
    return { slope: 0, intercept: mid };
  }
  const slope = (upperBound - lowerBound) / (rawMax - rawMin);
  const intercept = lowerBound - slope * rawMin;
  return { slope, intercept };
}

export function convertScoreLinear(
  rawScore: number | null | undefined,
  stats: ColumnStats,
  bounds: RegressionBounds | undefined
): number | null {
  if (rawScore === null || rawScore === undefined || !Number.isFinite(rawScore)) {
    return null;
  }
  if (!bounds || !bounds.enabled || stats.count === 0) {
    return roundScore(rawScore);
  }

  if (Math.abs(stats.max - stats.min) < 1e-9) {
    const mid = (bounds.lowerBound + bounds.upperBound) / 2;
    return roundScore(clampScore(mid));
  }

  const { slope, intercept } = computeLinearCoefficients(
    stats.min,
    stats.max,
    bounds.lowerBound,
    bounds.upperBound
  );
  const converted = slope * rawScore + intercept;
  return roundScore(clampScore(converted));
}

export function clampScore(val: number): number {
  return Math.max(0, Math.min(100, val));
}

export function roundScore(val: number): number {
  return Math.round(val * 100) / 100;
}

export function applyRounding(
  val: number,
  mode: RoundingMode = 'none',
  decimals = 0
): number {
  if (!Number.isFinite(val)) return val;
  if (mode === 'none') return roundScore(val);

  const d = Math.max(0, Math.min(4, Math.floor(decimals)));
  const factor = Math.pow(10, d);
  // Suppress tiny IEEE-754 floating point drift (e.g. 84.00000000000001)
  const scaled = Math.round(val * factor * 1e6) / 1e6;
  const sign = scaled < 0 ? -1 : 1;
  const absScaled = Math.abs(scaled);

  if (mode === 'ROUND') {
    return (sign * Math.round(absScaled)) / factor;
  }
  if (mode === 'ROUNDUP') {
    return (sign * Math.ceil(absScaled)) / factor;
  }
  // ROUNDDOWN truncates toward zero (matching Excel ROUNDDOWN)
  return Math.trunc(scaled) / factor;
}

export function formatScore(val: number | null | undefined, decimals = 1): string {
  if (val === null || val === undefined || !Number.isFinite(val)) {
    return '—';
  }
  if (decimals <= 0) {
    return val.toFixed(0);
  }
  return val.toFixed(decimals).replace(/(\.[0-9]*[1-9])0+$|\.0+$/, '$1');
}

export function computeRecommendation(
  colKey: string,
  label: string,
  stats: ColumnStats,
  kkm: number
): ColumnRecommendation {
  if (stats.count === 0) {
    const recLower = Math.max(60, Math.min(85, kkm));
    const recUpper = 95;
    return {
      colKey,
      label,
      stats,
      recommendedLower: recLower,
      recommendedUpper: recUpper,
      reason: `Belum ada nilai masuk; menggunakan standar KKM (${recLower}) hingga ${recUpper}.`,
    };
  }

  const rawMin = stats.min;
  const rawMax = stats.max;
  const mean = stats.mean;

  let recLower: number;
  let recUpper: number;
  let reason: string;

  if (rawMin >= kkm) {
    recLower = Math.min(92, Math.round(rawMin));
    recUpper = Math.min(100, Math.max(recLower + 5, Math.round(Math.max(rawMax, 95))));
    reason = `Seluruh nilai asli (${rawMin}–${rawMax}) sudah memenuhi KKM ${kkm}; mempertahankan rentang kompetitif.`;
  } else if (mean < kkm) {
    recLower = Math.max(60, Math.min(85, Math.round(kkm)));
    const difficultyLift = Math.min(12, Math.max(4, Math.round((kkm - mean) * 0.55)));
    recUpper = Math.min(98, Math.max(recLower + 10, Math.round(rawMax + difficultyLift)));
    reason = `Rata-rata asli (${mean.toFixed(1)}) di bawah KKM ${kkm}; batas bawah dinaikkan ke KKM (${recLower}) dan batas atas ke ${recUpper}.`;
  } else {
    const liftedFloor = Math.round(rawMin + (kkm - rawMin) * 0.65);
    recLower = Math.max(Math.max(60, kkm - 5), Math.min(kkm, liftedFloor));
    const topTarget =
      rawMax >= 95
        ? Math.min(99, Math.round(rawMax))
        : Math.min(97, Math.round(Math.max(rawMax + 3, recLower + 16)));
    recUpper = Math.max(recLower + 8, topTarget);
    reason = `Rata-rata (${mean.toFixed(1)}) melampaui KKM ${kkm} dengan nilai terendah ${rawMin}; batas bawah proporsional di ${recLower} dan atas ${recUpper}.`;
  }

  if (recUpper <= recLower) {
    recUpper = Math.min(100, recLower + 5);
  }

  return {
    colKey,
    label,
    stats,
    recommendedLower: recLower,
    recommendedUpper: recUpper,
    reason,
  };
}

// Safe recursive-descent math expression parser (supports +, -, *, /, (), %, academic variables, and ROUND/ROUNDUP/ROUNDDOWN)
const ROUNDING_FUNCTIONS = new Set<string>(['ROUND', 'ROUNDUP', 'ROUNDDOWN']);

type Token =
  | { type: 'number'; value: number }
  | { type: 'ident'; name: string }
  | { type: 'op'; op: string }
  | { type: 'paren'; value: '(' | ')' }
  | { type: 'comma' };

function tokenizeFormula(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const s = expr.trim();

  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let numStr = '';
      let dotCount = 0;
      while (i < s.length && /[0-9.]/.test(s[i])) {
        if (s[i] === '.') dotCount++;
        if (dotCount > 1) throw new Error(`Angka tidak valid di posisi ${i + 1}`);
        numStr += s[i++];
      }
      let val = Number(numStr);
      if (Number.isNaN(val)) throw new Error(`Angka tidak valid: ${numStr}`);
      if (i < s.length && s[i] === '%') {
        val = val / 100;
        i++;
      }
      tokens.push({ type: 'number', value: val });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let ident = '';
      while (i < s.length && /[a-zA-Z0-9_]/.test(s[i])) {
        ident += s[i++];
      }
      tokens.push({ type: 'ident', name: ident.toUpperCase() });
      continue;
    }
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/') {
      tokens.push({ type: 'op', op: ch });
      i++;
      continue;
    }
    if (ch === '(' || ch === ')') {
      tokens.push({ type: 'paren', value: ch });
      i++;
      continue;
    }
    if (ch === ',' || ch === ';') {
      tokens.push({ type: 'comma' });
      i++;
      continue;
    }
    throw new Error(`Karakter tidak dikenali: "${ch}"`);
  }
  return tokens;
}

export function validateFormula(
  formula: string,
  config: AssessmentConfig,
  grade: GradeLevel = 10
): { valid: boolean; error: string | null } {
  if (!formula.trim()) {
    return { valid: false, error: 'Formula nilai akhir tidak boleh kosong.' };
  }

  const cols = getAssessmentColumns(config, grade);
  const allowed = new Set<string>([
    ...cols.map((c) => c.key.toUpperCase()),
    'RATA_UH',
    'UH_AVG',
  ]);

  const sampleVars: Record<string, number | null> = {
    RATA_UH: 80,
    UH_AVG: 80,
  };
  for (const col of cols) {
    sampleVars[col.key.toUpperCase()] = 80;
  }

  try {
    const tokens = tokenizeFormula(formula);
    for (let idx = 0; idx < tokens.length; idx++) {
      const t = tokens[idx];
      if (t.type === 'ident') {
        if (ROUNDING_FUNCTIONS.has(t.name)) {
          const next = tokens[idx + 1];
          if (!next || next.type !== 'paren' || next.value !== '(') {
            return {
              valid: false,
              error: `Fungsi "${t.name}" harus diikuti tanda kurung, misal ${t.name}(...).`,
            };
          }
          continue;
        }
        if (!allowed.has(t.name)) {
          return {
            valid: false,
            error: `Variabel "${t.name}" tidak tersedia pada konfigurasi penilaian saat ini.`,
          };
        }
      }
    }
    const res = evaluateFormula(formula, sampleVars);
    if (res.error) {
      return { valid: false, error: res.error };
    }
    return { valid: true, error: null };
  } catch (err) {
    return {
      valid: false,
      error: err instanceof Error ? err.message : 'Sintaks formula tidak valid.',
    };
  }
}

export function evaluateFormula(
  formula: string,
  variables: Record<string, number | null>
): { value: number | null; error: string | null } {
  if (!formula.trim()) {
    return { value: null, error: 'Formula kosong' };
  }

  let tokens: Token[];
  try {
    tokens = tokenizeFormula(formula);
  } catch (err) {
    return {
      value: null,
      error: err instanceof Error ? err.message : 'Sintaks tidak valid',
    };
  }

  if (tokens.length === 0) {
    return { value: null, error: 'Formula kosong' };
  }

  let pos = 0;
  let missingValue = false;

  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  function parseExpression(): number {
    let left = parseTerm();
    while (peek()?.type === 'op' && (peek() as { type: 'op'; op: string }).op.match(/^[+-]$/)) {
      const op = (consume() as { type: 'op'; op: string }).op;
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  function parseTerm(): number {
    let left = parseFactor();
    while (peek()?.type === 'op' && (peek() as { type: 'op'; op: string }).op.match(/^[*/]$/)) {
      const op = (consume() as { type: 'op'; op: string }).op;
      const right = parseFactor();
      if (op === '/') {
        if (Math.abs(right) < 1e-12) {
          throw new Error('Pembagian dengan nol');
        }
        left = left / right;
      } else {
        left = left * right;
      }
    }
    return left;
  }

  function parseFactor(): number {
    const t = peek();
    if (!t) throw new Error('Ekspresi tidak lengkap');

    if (t.type === 'op' && (t.op === '+' || t.op === '-')) {
      consume();
      const val = parseFactor();
      return t.op === '-' ? -val : val;
    }

    if (t.type === 'number') {
      consume();
      return t.value;
    }

    if (t.type === 'ident') {
      consume();
      if (ROUNDING_FUNCTIONS.has(t.name)) {
        const open = peek();
        if (!open || open.type !== 'paren' || open.value !== '(') {
          throw new Error(`Fungsi ${t.name} memerlukan tanda kurung "("`);
        }
        consume();
        const targetVal = parseExpression();
        let digits = 0;
        if (peek()?.type === 'comma') {
          consume();
          digits = parseExpression();
        }
        const close = peek();
        if (!close || close.type !== 'paren' || close.value !== ')') {
          throw new Error(`Tanda kurung tutup ")" hilang pada fungsi ${t.name}`);
        }
        consume();
        return applyRounding(targetVal, t.name as RoundingMode, digits);
      }

      const v = variables[t.name];
      if (v === null || v === undefined || !Number.isFinite(v)) {
        missingValue = true;
        return 0;
      }
      return v;
    }

    if (t.type === 'paren' && t.value === '(') {
      consume();
      const val = parseExpression();
      const closing = peek();
      if (!closing || closing.type !== 'paren' || closing.value !== ')') {
        throw new Error('Tanda kurung tutup ")" hilang');
      }
      consume();
      return val;
    }

    throw new Error('Token tidak terduga dalam formula');
  }

  try {
    const result = parseExpression();
    if (pos < tokens.length) {
      throw new Error('Terdapat karakter berlebih pada formula');
    }
    if (missingValue) {
      return { value: null, error: null };
    }
    return { value: roundScore(clampScore(result)), error: null };
  } catch (err) {
    return {
      value: null,
      error: err instanceof Error ? err.message : 'Kesalahan evaluasi formula',
    };
  }
}

export function buildFormulaVariables(
  scores: Record<string, number | null>,
  config: AssessmentConfig,
  grade: GradeLevel = 10
): Record<string, number | null> {
  const vars: Record<string, number | null> = {};
  const uhValues: number[] = [];
  const uhCount = config.uhCountByGrade?.[grade] ?? 0;

  for (let i = 1; i <= uhCount; i++) {
    const key = `UH${i}`;
    const v = scores[key] ?? null;
    vars[key] = v;
    if (typeof v === 'number' && Number.isFinite(v)) {
      uhValues.push(v);
    }
  }

  const uhAvg =
    uhValues.length > 0
      ? roundScore(uhValues.reduce((a, b) => a + b, 0) / uhValues.length)
      : null;

  vars['RATA_UH'] = uhAvg;
  vars['UH_AVG'] = uhAvg;
  vars['PTS'] = config.hasPTS ? (scores['PTS'] ?? null) : null;
  vars['PAS'] = config.hasPAS ? (scores['PAS'] ?? null) : null;

  return vars;
}

export function buildDefaultFormula(
  config: AssessmentConfig,
  grade: GradeLevel = 10
): string {
  const hasUH = (config.uhCountByGrade?.[grade] ?? 0) > 0;
  const hasPTS = config.hasPTS;
  const hasPAS = config.hasPAS;

  if (hasUH && hasPTS && hasPAS) {
    return '0.4 * RATA_UH + 0.3 * PTS + 0.3 * PAS';
  }
  if (hasUH && hasPTS && !hasPAS) {
    return '0.6 * RATA_UH + 0.4 * PTS';
  }
  if (hasUH && !hasPTS && hasPAS) {
    return '0.5 * RATA_UH + 0.5 * PAS';
  }
  if (!hasUH && hasPTS && hasPAS) {
    return '0.45 * PTS + 0.55 * PAS';
  }
  if (hasUH) return 'RATA_UH';
  if (hasPTS) return 'PTS';
  if (hasPAS) return 'PAS';
  return '0';
}

/**
 * Computes converted scores and final grades per student.
 * Linear regression statistics (min, max), UH count, and bounds are pooled per Grade (10, 11, 12)
 * across ALL students in all classes belonging to that same Grade.
 */
export function computeStudentRows(
  studentsToRender: Student[],
  classes: ClassRoom[],
  allStudents: Student[],
  config: AssessmentConfig
): ComputedStudentRow[] {
  const classMap = new Map(classes.map((c) => [c.id, c]));

  const colsByGrade: Record<GradeLevel, AssessmentColumn[]> = {
    10: getAssessmentColumns(config, 10),
    11: getAssessmentColumns(config, 11),
    12: getAssessmentColumns(config, 12),
  };

  // Pool allStudents by Grade (10, 11, 12)
  const studentsByGrade: Record<GradeLevel, Student[]> = {
    10: [],
    11: [],
    12: [],
  };

  for (const s of allStudents) {
    const cls = classMap.get(s.classId);
    const grade: GradeLevel = cls?.grade ?? 10;
    studentsByGrade[grade].push(s);
  }

  // Compute ColumnStats per Grade & Column
  const statsByGradeAndCol: Record<GradeLevel, Record<string, ColumnStats>> = {
    10: {},
    11: {},
    12: {},
  };

  for (const grade of GRADE_LEVELS) {
    for (const col of colsByGrade[grade]) {
      statsByGradeAndCol[grade][col.key] = computeColumnStats(
        studentsByGrade[grade],
        col.key
      );
    }
  }

  return studentsToRender.map((student) => {
    const cls = classMap.get(student.classId);
    const grade: GradeLevel = cls?.grade ?? 10;
    const gradeCols = colsByGrade[grade];

    const rawScores: Record<string, number | null> = {};
    const convertedScores: Record<string, number | null> = {};

    for (const col of gradeCols) {
      const raw = student.scores[col.key] ?? null;
      rawScores[col.key] = raw;
      const bounds = getEffectiveStudentRegressionBounds(
        config,
        grade,
        col.key,
        cls
      );
      convertedScores[col.key] = convertScoreLinear(
        raw,
        statsByGradeAndCol[grade][col.key],
        bounds
      );
    }

    const convVars = buildFormulaVariables(convertedScores, config, grade);

    const rawPrev = student.scores['NILAI_SEBELUMNYA'];
    const nilaiSebelumnya =
      typeof rawPrev === 'number' && Number.isFinite(rawPrev)
        ? roundScore(clampScore(rawPrev))
        : null;
    const gradeFormula = getGradeFormula(config, grade);
    const rawFinal = evaluateFormula(gradeFormula, convVars).value;
    const roundingMode = getGradeRoundingMode(config, grade);
    const roundingDecimals = getGradeRoundingDecimals(config, grade);
    const nilaiAkhir =
      rawFinal !== null
        ? clampScore(applyRounding(rawFinal, roundingMode, roundingDecimals))
        : null;

    const selisih =
      nilaiAkhir !== null && nilaiSebelumnya !== null
        ? roundScore(nilaiAkhir - nilaiSebelumnya)
        : null;

    return {
      student,
      className: cls?.name ?? 'Tanpa Kelas',
      grade,
      rawScores,
      convertedScores,
      nilaiAkhir,
      nilaiSebelumnya,
      selisih,
    };
  });
}

export function normalizeText(val: string): string {
  return val.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function findDuplicateStudent(
  students: Student[],
  nis: string,
  name: string,
  classId: string,
  excludeStudentId?: string
): { isDuplicate: boolean; reason: string | null; matchedStudent?: Student } {
  const normNis = normalizeText(nis);
  const normName = normalizeText(name);

  for (const s of students) {
    if (excludeStudentId && s.id === excludeStudentId) continue;

    if (normNis && normalizeText(s.nis) === normNis) {
      return {
        isDuplicate: true,
        reason: `NIS "${nis.trim()}" sudah terdaftar atas nama ${s.name}.`,
        matchedStudent: s,
      };
    }

    if (normName && normalizeText(s.name) === normName && s.classId === classId) {
      return {
        isDuplicate: true,
        reason: `Murid bernama "${name.trim()}" sudah ada di kelas ini (NIS ${s.nis}).`,
        matchedStudent: s,
      };
    }
  }

  return { isDuplicate: false, reason: null };
}

type AstNode =
  | { kind: 'num'; value: number }
  | { kind: 'ident'; name: string }
  | { kind: 'unary'; sign: 1 | -1; child: AstNode }
  | { kind: 'bin'; op: '+' | '-' | '*' | '/'; left: AstNode; right: AstNode }
  | { kind: 'round'; fn: RoundingMode; target: AstNode; digits: AstNode | null };

function compileFormulaAst(
  formula: string
): { ast: AstNode | null; identifiers: Set<string> } {
  const identifiers = new Set<string>();
  let tokens: Token[];
  try {
    tokens = tokenizeFormula(formula);
  } catch {
    return { ast: null, identifiers };
  }
  if (tokens.length === 0) return { ast: null, identifiers };

  for (const t of tokens) {
    if (t.type === 'ident' && !ROUNDING_FUNCTIONS.has(t.name)) {
      identifiers.add(t.name);
    }
  }

  let pos = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  function parseExpr(): AstNode {
    let left = parseTerm();
    while (peek()?.type === 'op' && ((peek() as { type: 'op'; op: string }).op === '+' || (peek() as { type: 'op'; op: string }).op === '-')) {
      const op = (consume() as { type: 'op'; op: '+' | '-' }).op;
      const right = parseTerm();
      left = { kind: 'bin', op, left, right };
    }
    return left;
  }

  function parseTerm(): AstNode {
    let left = parseFactor();
    while (peek()?.type === 'op' && ((peek() as { type: 'op'; op: string }).op === '*' || (peek() as { type: 'op'; op: string }).op === '/')) {
      const op = (consume() as { type: 'op'; op: '*' | '/' }).op;
      const right = parseFactor();
      left = { kind: 'bin', op, left, right };
    }
    return left;
  }

  function parseFactor(): AstNode {
    const t = peek();
    if (!t) throw new Error('Incomplete');
    if (t.type === 'op' && (t.op === '+' || t.op === '-')) {
      consume();
      return { kind: 'unary', sign: t.op === '-' ? -1 : 1, child: parseFactor() };
    }
    if (t.type === 'number') {
      consume();
      return { kind: 'num', value: t.value };
    }
    if (t.type === 'ident') {
      consume();
      if (ROUNDING_FUNCTIONS.has(t.name)) {
        const open = peek();
        if (!open || open.type !== 'paren' || open.value !== '(') {
          throw new Error('Missing (');
        }
        consume();
        const target = parseExpr();
        let digits: AstNode | null = null;
        if (peek()?.type === 'comma') {
          consume();
          digits = parseExpr();
        }
        const close = peek();
        if (!close || close.type !== 'paren' || close.value !== ')') {
          throw new Error('Missing )');
        }
        consume();
        return { kind: 'round', fn: t.name as RoundingMode, target, digits };
      }
      return { kind: 'ident', name: t.name };
    }
    if (t.type === 'paren' && t.value === '(') {
      consume();
      const val = parseExpr();
      const close = peek();
      if (!close || close.type !== 'paren' || close.value !== ')') {
        throw new Error('Missing )');
      }
      consume();
      return val;
    }
    throw new Error('Unexpected token');
  }

  try {
    const ast = parseExpr();
    if (pos < tokens.length) return { ast: null, identifiers };
    return { ast, identifiers };
  } catch {
    return { ast: null, identifiers };
  }
}

function evalCompiledAst(
  node: AstNode,
  vars: Record<string, number | null>
): number | null {
  switch (node.kind) {
    case 'num':
      return node.value;
    case 'ident': {
      const v = vars[node.name];
      return v === null || v === undefined || !Number.isFinite(v) ? null : v;
    }
    case 'unary': {
      const v = evalCompiledAst(node.child, vars);
      return v === null ? null : node.sign * v;
    }
    case 'bin': {
      const l = evalCompiledAst(node.left, vars);
      if (l === null) return null;
      const r = evalCompiledAst(node.right, vars);
      if (r === null) return null;
      if (node.op === '+') return l + r;
      if (node.op === '-') return l - r;
      if (node.op === '*') return l * r;
      if (Math.abs(r) < 1e-12) return null;
      return l / r;
    }
    case 'round': {
      const target = evalCompiledAst(node.target, vars);
      if (target === null) return null;
      const digits = node.digits ? evalCompiledAst(node.digits, vars) : 0;
      if (digits === null) return null;
      return applyRounding(target, node.fn, digits);
    }
  }
}

/**
 * Finds per-column optimal upper/lower regression bounds for the specified grade & gender scope
 * such that evaluated students' selisih (nilaiAkhir - nilaiSebelumnya) is as close to 0 as possible
 * while avoiding negative drops worse than -2 (selisih >= -2).
 */
export function computeOptimalRegressionBounds(
  grade: GradeLevel,
  scope: RegressionGenderScope,
  classes: ClassRoom[],
  allStudents: Student[],
  config: AssessmentConfig,
  targets?: OptimalBoundsTargets
): OptimalRegressionResult {
  const targetAvg =
    typeof targets?.targetAvg === 'number' && Number.isFinite(targets.targetAvg)
      ? clampScore(targets.targetAvg)
      : null;
  const targetMin =
    typeof targets?.targetMin === 'number' && Number.isFinite(targets.targetMin)
      ? clampScore(targets.targetMin)
      : null;
  const targetMax =
    typeof targets?.targetMax === 'number' && Number.isFinite(targets.targetMax)
      ? clampScore(targets.targetMax)
      : null;
  const hasTargets =
    targetAvg !== null || targetMin !== null || targetMax !== null;
  const exactMatchRequested = Boolean(targets?.exactMatch) && hasTargets;

  const isSummaryExact = (
    meanFinal: number | null,
    minFinal: number,
    maxFinal: number
  ): boolean => {
    if (!hasTargets) return false;
    const avgOk =
      targetAvg === null ||
      (meanFinal !== null &&
        Math.abs(roundScore(meanFinal) - roundScore(targetAvg)) < 1e-6);
    const minOk =
      targetMin === null ||
      (Number.isFinite(minFinal) &&
        Math.abs(roundScore(minFinal) - roundScore(targetMin)) < 1e-6);
    const maxOk =
      targetMax === null ||
      (Number.isFinite(maxFinal) &&
        Math.abs(roundScore(maxFinal) - roundScore(targetMax)) < 1e-6);
    return avgOk && minOk && maxOk;
  };

  const cols = getAssessmentColumns(config, grade);
  const classMap = new Map(classes.map((c) => [c.id, c]));

  // Pooled stats per grade (exact match with computeStudentRows)
  const gradeStudents = allStudents.filter(
    (s) => (classMap.get(s.classId)?.grade ?? 10) === grade
  );
  const statsByCol: Record<string, ColumnStats> = {};
  for (const col of cols) {
    statsByCol[col.key] = computeColumnStats(gradeStudents, col.key);
  }

  // Scope-filtered students for evaluation
  const scopedStudents = gradeStudents.filter((s) => {
    if (scope === 'all') return true;
    const cls = classMap.get(s.classId);
    const gender = cls ? getClassGender(cls) : null;
    return gender === scope;
  });

  const { ast, identifiers } = compileFormulaAst(getGradeFormula(config, grade));
  const hasUhAvgIdent = identifiers.has('RATA_UH') || identifiers.has('UH_AVG');

  const currentBoundsArr = cols.map((col) =>
    getGradeRegressionBounds(config, grade, col.key, scope)
  );
  const usedInFormulaArr = cols.map(
    (col) =>
      identifiers.has(col.key.toUpperCase()) ||
      (col.type === 'UH' && hasUhAvgIdent)
  );

  const roundingMode = getGradeRoundingMode(config, grade);
  const roundingDecimals = getGradeRoundingDecimals(config, grade);

  interface PrecomputedStudent {
    nilaiSebelumnya: number | null;
    tByCol: (number | null)[];
    rawByCol: (number | null)[];
  }

  const evaluatedStudents: PrecomputedStudent[] = [];

  if (ast) {
    for (const s of scopedStudents) {
      const rawPrev = s.scores['NILAI_SEBELUMNYA'];
      const hasValidPrev = typeof rawPrev === 'number' && Number.isFinite(rawPrev);
      if (!hasTargets && !hasValidPrev) continue;
      const nilaiSebelumnya = hasValidPrev
        ? roundScore(clampScore(rawPrev))
        : null;

      const tByCol: (number | null)[] = new Array(cols.length);
      const rawByCol: (number | null)[] = new Array(cols.length);
      const testVars: Record<string, number | null> = {};
      const testUhVals: number[] = [];

      for (let c = 0; c < cols.length; c++) {
        const col = cols[c];
        const raw = s.scores[col.key] ?? null;
        rawByCol[c] = raw;
        const st = statsByCol[col.key];
        if (raw === null || raw === undefined || !Number.isFinite(raw)) {
          tByCol[c] = null;
          testVars[col.key] = null;
        } else {
          tByCol[c] =
            Math.abs(st.max - st.min) < 1e-9
              ? 0.5
              : (raw - st.min) / (st.max - st.min);
          testVars[col.key] = raw;
          if (col.type === 'UH') {
            testUhVals.push(raw);
          }
        }
      }

      const testUhAvg =
        testUhVals.length > 0
          ? roundScore(testUhVals.reduce((a, b) => a + b, 0) / testUhVals.length)
          : null;
      testVars['RATA_UH'] = testUhAvg;
      testVars['UH_AVG'] = testUhAvg;

      const testEval = evalCompiledAst(ast, testVars);
      if (testEval === null || !Number.isFinite(testEval)) continue;

      evaluatedStudents.push({
        nilaiSebelumnya,
        tByCol,
        rawByCol,
      });
    }
  }

  const evaluateBounds = (
    boundsList: Array<{ lower: number; upper: number }>
  ): {
    loss: number;
    isExact: boolean;
    summary: OptimalBoundsSummaryStats;
  } => {
    if (evaluatedStudents.length === 0 || !ast) {
      return {
        loss: 0,
        isExact: false,
        summary: {
          evaluatedCount: 0,
          avgSelisih: null,
          meanAbsSelisih: null,
          minSelisih: null,
          maxSelisih: null,
          violationCount: 0,
          finalEvaluatedCount: 0,
          avgFinal: null,
          minFinal: null,
          maxFinal: null,
        },
      };
    }

    let sumDiff = 0;
    let sumAbsDiff = 0;
    let sumSqDiff = 0;
    let minDiff = Infinity;
    let maxDiff = -Infinity;
    let prevCount = 0;
    let violationCount = 0;
    let violationSum = 0;

    let sumFinal = 0;
    let minFinal = Infinity;
    let maxFinal = -Infinity;
    let finalCount = 0;

    const vars: Record<string, number | null> = {};

    for (let i = 0; i < evaluatedStudents.length; i++) {
      const stu = evaluatedStudents[i];
      let uhSum = 0;
      let uhCnt = 0;

      for (let c = 0; c < cols.length; c++) {
        const raw = stu.rawByCol[c];
        const t = stu.tByCol[c];
        if (raw === null || t === null) {
          vars[cols[c].key] = null;
          continue;
        }
        const curMeta = currentBoundsArr[c];
        const st = statsByCol[cols[c].key];
        let conv: number;
        if (!curMeta.enabled || st.count === 0) {
          conv = roundScore(raw);
        } else {
          const { lower, upper } = boundsList[c];
          if (Math.abs(st.max - st.min) < 1e-9) {
            conv = roundScore(clampScore((lower + upper) / 2));
          } else {
            conv = roundScore(clampScore(lower + t * (upper - lower)));
          }
        }
        vars[cols[c].key] = conv;
        if (cols[c].type === 'UH') {
          uhSum += conv;
          uhCnt++;
        }
      }

      const uhAvg = uhCnt > 0 ? roundScore(uhSum / uhCnt) : null;
      vars['RATA_UH'] = uhAvg;
      vars['UH_AVG'] = uhAvg;

      const rawFinal = evalCompiledAst(ast, vars);
      if (rawFinal === null) continue;
      const clampedFinal = roundScore(clampScore(rawFinal));
      const nilaiAkhir = clampScore(
        applyRounding(clampedFinal, roundingMode, roundingDecimals)
      );

      finalCount++;
      sumFinal += nilaiAkhir;
      if (nilaiAkhir < minFinal) minFinal = nilaiAkhir;
      if (nilaiAkhir > maxFinal) maxFinal = nilaiAkhir;

      if (stu.nilaiSebelumnya !== null) {
        const diff = roundScore(nilaiAkhir - stu.nilaiSebelumnya);
        prevCount++;
        sumDiff += diff;
        sumAbsDiff += Math.abs(diff);
        sumSqDiff += diff * diff;
        if (diff < minDiff) minDiff = diff;
        if (diff > maxDiff) maxDiff = diff;
        if (diff < -2) {
          violationCount++;
          violationSum += -2 - diff;
        }
      }
    }

    const meanFinal = finalCount > 0 ? sumFinal / finalCount : null;
    const meanDiff = prevCount > 0 ? sumDiff / prevCount : null;
    const meanAbs = prevCount > 0 ? sumAbsDiff / prevCount : 0;
    const rmse = prevCount > 0 ? Math.sqrt(sumSqDiff / prevCount) : 0;

    let fracPenalty = 0;
    let deltaPenalty = 0;
    for (let c = 0; c < boundsList.length; c++) {
      if (boundsList[c].lower % 1 !== 0) fracPenalty += 1;
      if (boundsList[c].upper % 1 !== 0) fracPenalty += 1;
      deltaPenalty +=
        Math.abs(boundsList[c].lower - currentBoundsArr[c].lowerBound) +
        Math.abs(boundsList[c].upper - currentBoundsArr[c].upperBound);
    }

    const exactHit = isSummaryExact(meanFinal, minFinal, maxFinal);

    let baseLoss: number;
    if (hasTargets && exactMatchRequested) {
      let totalErr = 0;
      let sumSqErr = 0;
      let rawErr = 0;
      if (targetAvg !== null && meanFinal !== null) {
        const re = Math.abs(meanFinal - targetAvg);
        const e = Math.abs(roundScore(meanFinal) - roundScore(targetAvg));
        rawErr += re;
        totalErr += e;
        sumSqErr += e * e;
      }
      if (targetMin !== null && Number.isFinite(minFinal)) {
        const re = Math.abs(minFinal - targetMin);
        const e = Math.abs(roundScore(minFinal) - roundScore(targetMin));
        rawErr += re;
        totalErr += e;
        sumSqErr += e * e;
      }
      if (targetMax !== null && Number.isFinite(maxFinal)) {
        const re = Math.abs(maxFinal - targetMax);
        const e = Math.abs(roundScore(maxFinal) - roundScore(targetMax));
        rawErr += re;
        totalErr += e;
        sumSqErr += e * e;
      }
      const selisihTieBreaker =
        prevCount > 0 ? meanAbs * 0.05 + violationCount * 0.5 : 0;
      baseLoss = exactHit
        ? selisihTieBreaker
        : 1e6 + totalErr * 1e5 + sumSqErr * 1e4 + rawErr * 1e3 + selisihTieBreaker * 1e-4;
    } else if (hasTargets) {
      let targetLoss = 0;
      if (targetAvg !== null && meanFinal !== null) {
        const e = Math.abs(meanFinal - targetAvg);
        targetLoss += e * 3.0 + e * e * 0.5;
      }
      if (targetMin !== null && Number.isFinite(minFinal)) {
        const e = Math.abs(minFinal - targetMin);
        targetLoss += e * 2.5 + e * e * 0.5;
      }
      if (targetMax !== null && Number.isFinite(maxFinal)) {
        const e = Math.abs(maxFinal - targetMax);
        targetLoss += e * 2.5 + e * e * 0.5;
      }
      const selisihTieBreaker =
        prevCount > 0 ? meanAbs * 0.05 + violationCount * 0.5 : 0;
      baseLoss = targetLoss * 100 + selisihTieBreaker;
    } else {
      baseLoss =
        violationCount > 0
          ? 1e9 + violationCount * 1e6 + violationSum * 1e3 + meanAbs
          : meanAbs + 0.25 * Math.abs(meanDiff ?? 0) + 0.08 * rmse;
    }

    const fracWeight = exactMatchRequested ? 1e-5 : 1e-4;
    const loss = baseLoss + fracPenalty * fracWeight + deltaPenalty * 1e-6;

    return {
      loss,
      isExact: exactHit,
      summary: {
        evaluatedCount: prevCount,
        avgSelisih: meanDiff !== null ? roundScore(meanDiff) : null,
        meanAbsSelisih: prevCount > 0 ? roundScore(meanAbs) : null,
        minSelisih: Number.isFinite(minDiff) ? roundScore(minDiff) : null,
        maxSelisih: Number.isFinite(maxDiff) ? roundScore(maxDiff) : null,
        violationCount,
        finalEvaluatedCount: finalCount,
        avgFinal: meanFinal !== null ? roundScore(meanFinal) : null,
        minFinal: Number.isFinite(minFinal) ? roundScore(minFinal) : null,
        maxFinal: Number.isFinite(maxFinal) ? roundScore(maxFinal) : null,
      },
    };
  };

  const initialPairList = currentBoundsArr.map((b) => ({
    lower: b.lowerBound,
    upper: b.upperBound,
  }));
  const currentEval = evaluateBounds(initialPairList);

  // Fallback when there are no evaluated students
  if (evaluatedStudents.length === 0 || !ast) {
    const columns: OptimalBoundsColumnResult[] = cols.map((col, idx) => {
      const cur = currentBoundsArr[idx];
      const st = statsByCol[col.key];
      const rec = computeRecommendation(col.key, col.label, st, config.kkm);
      return {
        colKey: col.key,
        shortLabel: col.shortLabel,
        label: col.label,
        stats: st,
        enabled: cur.enabled,
        currentLower: cur.lowerBound,
        currentUpper: cur.upperBound,
        recommendedLower: cur.enabled ? rec.recommendedLower : cur.lowerBound,
        recommendedUpper: cur.enabled ? rec.recommendedUpper : cur.upperBound,
        usedInFormula: usedInFormulaArr[idx],
      };
    });

    const fallbackScopeLabel =
      scope === 'all' ? 'Semua Kelas' : `Kelas ${scope}`;
    return {
      grade,
      scope,
      columns,
      currentSummary: currentEval.summary,
      recommendedSummary: currentEval.summary,
      usedFallback: true,
      hasTargets,
      exactMatchRequested,
      exactMatchAchieved: false,
      note: hasTargets
        ? `Belum ada murid di ${fallbackScopeLabel} ${grade} dengan nilai komponen lengkap untuk menghitung target nilai akhir. Rekomendasi disusun berdasarkan standar KKM (${config.kkm}).`
        : `Belum ada murid di ${fallbackScopeLabel} ${grade} yang memiliki Nilai Sebelumnya dan nilai komponen lengkap. Rekomendasi disusun berdasarkan standar KKM (${config.kkm}).`,
    };
  }

  // Active optimizable column indices
  const optimizableIndices: number[] = [];
  for (let c = 0; c < cols.length; c++) {
    if (
      currentBoundsArr[c].enabled &&
      usedInFormulaArr[c] &&
      statsByCol[cols[c].key].count > 0
    ) {
      optimizableIndices.push(c);
    }
  }

  let bestBounds = initialPairList.map((p) => ({ ...p }));
  let bestLoss = currentEval.loss;
  let bestIsExact = currentEval.isExact;

  const roundBound1 = (v: number) =>
    Math.min(100, Math.max(0, Math.round(v * 10) / 10));
  const roundBound2 = (v: number) =>
    Math.min(100, Math.max(0, roundScore(v)));

  if (optimizableIndices.length > 0) {
    const prevScores = evaluatedStudents
      .map((s) => s.nilaiSebelumnya)
      .filter((v): v is number => v !== null);
    const anchors: number[] = [];
    if (prevScores.length > 0) anchors.push(Math.min(...prevScores));
    if (targetMin !== null) anchors.push(targetMin);
    if (targetAvg !== null) anchors.push(targetAvg - 12);
    if (anchors.length === 0) anchors.push(config.kkm);
    const minAnchor = Math.min(...anchors);
    const minSearchL = Math.max(
      0,
      Math.min(50, Math.floor((minAnchor - (hasTargets ? 10 : 6)) / 2) * 2)
    );

    // Phase 1: Coarse unified grid search across all optimizable columns
    const unifiedCandidate = bestBounds.map((p) => ({ ...p }));
    for (let l = minSearchL; l <= 98; l += 2) {
      for (let u = l; u <= 100; u += 2) {
        for (const c of optimizableIndices) {
          unifiedCandidate[c].lower = l;
          unifiedCandidate[c].upper = u;
        }
        const ev = evaluateBounds(unifiedCandidate);
        if (ev.loss < bestLoss) {
          bestLoss = ev.loss;
          bestIsExact = ev.isExact;
          bestBounds = unifiedCandidate.map((p) => ({ ...p }));
        }
      }
    }

    // Phase 1b: Iterative affine scaling & shift seeding for exact-match mode
    if (exactMatchRequested && !bestIsExact) {
      let seedBounds = bestBounds.map((p) => ({ ...p }));
      for (let iter = 0; iter < 16; iter++) {
        const curSeed = evaluateBounds(seedBounds);
        if (curSeed.isExact) {
          if (curSeed.loss < bestLoss) {
            bestLoss = curSeed.loss;
            bestIsExact = true;
            bestBounds = seedBounds.map((p) => ({ ...p }));
          }
          break;
        }
        const { avgFinal, minFinal, maxFinal } = curSeed.summary;
        const candidate = seedBounds.map((p) => ({ ...p }));
        if (
          targetMin !== null &&
          targetMax !== null &&
          minFinal !== null &&
          maxFinal !== null &&
          maxFinal - minFinal > 1e-6
        ) {
          const targetRange = Math.max(0, targetMax - targetMin);
          const scale = targetRange / (maxFinal - minFinal);
          const dampedScale = iter < 6 ? scale : 1 + (scale - 1) * 0.7;
          for (const c of optimizableIndices) {
            const nl = roundBound2(
              targetMin + (seedBounds[c].lower - minFinal) * dampedScale
            );
            const nu = roundBound2(
              targetMin + (seedBounds[c].upper - minFinal) * dampedScale
            );
            candidate[c].lower = Math.min(nl, nu);
            candidate[c].upper = Math.max(nl, nu);
          }
        } else {
          let delta = 0;
          if (targetAvg !== null && avgFinal !== null) {
            delta = targetAvg - avgFinal;
          } else if (targetMin !== null && minFinal !== null) {
            delta = targetMin - minFinal;
          } else if (targetMax !== null && maxFinal !== null) {
            delta = targetMax - maxFinal;
          }
          if (Math.abs(delta) < 1e-4) break;
          for (const c of optimizableIndices) {
            const nl = roundBound2(seedBounds[c].lower + delta);
            const nu = roundBound2(seedBounds[c].upper + delta);
            candidate[c].lower = Math.min(nl, nu);
            candidate[c].upper = Math.max(nl, nu);
          }
        }

        const candEval = evaluateBounds(candidate);
        if (candEval.loss < bestLoss) {
          bestLoss = candEval.loss;
          bestIsExact = candEval.isExact;
          bestBounds = candidate.map((p) => ({ ...p }));
        }
        if (candEval.loss >= curSeed.loss - 1e-6) break;
        seedBounds = candidate;
      }
    }

    // Phase 2: Coordinate descent (coarse -> fine integer -> 0.5 -> optional 0.1 / 0.01)
    const working = bestBounds.map((p) => ({ ...p }));
    const maxPasses = exactMatchRequested ? 6 : 4;
    for (let pass = 0; pass < maxPasses; pass++) {
      let improvedInPass = false;
      for (const c of optimizableIndices) {
        let colBestL = working[c].lower;
        let colBestU = working[c].upper;
        let colBestLoss = bestLoss;
        let colBestExact = bestIsExact;

        // Coarse pass (step 2)
        if (!(exactMatchRequested && colBestExact && pass > 0)) {
          for (let l = minSearchL; l <= 98; l += 2) {
            for (let u = l; u <= 100; u += 2) {
              working[c].lower = l;
              working[c].upper = u;
              const ev = evaluateBounds(working);
              if (ev.loss < colBestLoss) {
                colBestLoss = ev.loss;
                colBestExact = ev.isExact;
                colBestL = l;
                colBestU = u;
                improvedInPass = true;
              }
            }
          }
        }

        // Fine integer pass around coarse best
        const fineLStart = Math.max(0, Math.floor(colBestL) - 4);
        const fineLEnd = Math.min(100, Math.ceil(colBestL) + 4);
        const fineUStart = Math.max(0, Math.floor(colBestU) - 4);
        const fineUEnd = Math.min(100, Math.ceil(colBestU) + 4);

        for (let l = fineLStart; l <= fineLEnd; l += 1) {
          for (let u = Math.max(l, fineUStart); u <= fineUEnd; u += 1) {
            working[c].lower = l;
            working[c].upper = u;
            const ev = evaluateBounds(working);
            if (ev.loss < colBestLoss) {
              colBestLoss = ev.loss;
              colBestExact = ev.isExact;
              colBestL = l;
              colBestU = u;
              improvedInPass = true;
            }
          }
        }

        // Half-step refinement pass (0.5 increments)
        const halfLStart = Math.max(0, colBestL - 1);
        const halfLEnd = Math.min(100, colBestL + 1);
        const halfUStart = Math.max(0, colBestU - 1);
        const halfUEnd = Math.min(100, colBestU + 1);

        for (let l = halfLStart; l <= halfLEnd; l += 0.5) {
          for (let u = Math.max(l, halfUStart); u <= halfUEnd; u += 0.5) {
            const rl = roundBound1(l);
            const ru = roundBound1(u);
            working[c].lower = rl;
            working[c].upper = ru;
            const ev = evaluateBounds(working);
            if (ev.loss < colBestLoss) {
              colBestLoss = ev.loss;
              colBestExact = ev.isExact;
              colBestL = rl;
              colBestU = ru;
              improvedInPass = true;
            }
          }
        }

        // Tenth-step refinement pass (0.1 increments) for exact-match mode
        if (exactMatchRequested && !colBestExact) {
          const tenthLStart = Math.max(0, roundBound1(colBestL - 0.6));
          const tenthLEnd = Math.min(100, roundBound1(colBestL + 0.6));
          const tenthUStart = Math.max(0, roundBound1(colBestU - 0.6));
          const tenthUEnd = Math.min(100, roundBound1(colBestU + 0.6));

          for (let l = tenthLStart; l <= tenthLEnd + 1e-6; l += 0.1) {
            const rl = roundBound1(l);
            for (
              let u = Math.max(rl, tenthUStart);
              u <= tenthUEnd + 1e-6;
              u += 0.1
            ) {
              const ru = roundBound1(u);
              working[c].lower = rl;
              working[c].upper = ru;
              const ev = evaluateBounds(working);
              if (ev.loss < colBestLoss) {
                colBestLoss = ev.loss;
                colBestExact = ev.isExact;
                colBestL = rl;
                colBestU = ru;
                improvedInPass = true;
              }
            }
          }
        }

        // Hundredth-step refinement pass (0.01 increments) if still not exact
        if (exactMatchRequested && !colBestExact) {
          const hLStart = Math.max(0, roundBound2(colBestL - 0.08));
          const hLEnd = Math.min(100, roundBound2(colBestL + 0.08));
          const hUStart = Math.max(0, roundBound2(colBestU - 0.08));
          const hUEnd = Math.min(100, roundBound2(colBestU + 0.08));

          for (let l = hLStart; l <= hLEnd + 1e-6; l += 0.01) {
            const rl = roundBound2(l);
            for (
              let u = Math.max(rl, hUStart);
              u <= hUEnd + 1e-6;
              u += 0.01
            ) {
              const ru = roundBound2(u);
              working[c].lower = rl;
              working[c].upper = ru;
              const ev = evaluateBounds(working);
              if (ev.loss < colBestLoss) {
                colBestLoss = ev.loss;
                colBestExact = ev.isExact;
                colBestL = rl;
                colBestU = ru;
                improvedInPass = true;
              }
            }
          }
        }

        working[c].lower = roundBound2(colBestL);
        working[c].upper = roundBound2(colBestU);
        bestLoss = colBestLoss;
        bestIsExact = colBestExact;
      }

      if (!improvedInPass || (exactMatchRequested && bestIsExact)) break;
    }

    bestBounds = working.map((p) => ({
      lower: roundBound2(p.lower),
      upper: roundBound2(p.upper),
    }));
  }

  const finalEval = evaluateBounds(bestBounds);
  const columns: OptimalBoundsColumnResult[] = cols.map((col, idx) => ({
    colKey: col.key,
    shortLabel: col.shortLabel,
    label: col.label,
    stats: statsByCol[col.key],
    enabled: currentBoundsArr[idx].enabled,
    currentLower: currentBoundsArr[idx].lowerBound,
    currentUpper: currentBoundsArr[idx].upperBound,
    recommendedLower: bestBounds[idx].lower,
    recommendedUpper: bestBounds[idx].upper,
    usedInFormula: usedInFormulaArr[idx],
  }));

  const scopeLabel = scope === 'all' ? 'Semua Kelas' : `Kelas ${scope}`;
  let note: string;
  if (hasTargets) {
    const targetParts: string[] = [];
    if (targetAvg !== null) targetParts.push(`Rata-rata ${targetAvg}`);
    if (targetMin !== null) targetParts.push(`Terendah ${targetMin}`);
    if (targetMax !== null) targetParts.push(`Tertinggi ${targetMax}`);
    const resultParts: string[] = [];
    if (finalEval.summary.avgFinal !== null) {
      resultParts.push(`Rata-rata ${finalEval.summary.avgFinal.toFixed(2)}`);
    }
    if (finalEval.summary.minFinal !== null) {
      resultParts.push(`Terendah ${finalEval.summary.minFinal.toFixed(2)}`);
    }
    if (finalEval.summary.maxFinal !== null) {
      resultParts.push(`Tertinggi ${finalEval.summary.maxFinal.toFixed(2)}`);
    }
    const selisihNote =
      finalEval.summary.evaluatedCount > 0
        ? ` Selisih turun < -2: ${finalEval.summary.violationCount} dari ${finalEval.summary.evaluatedCount} murid.`
        : '';
    if (exactMatchRequested) {
      note = finalEval.isExact
        ? `Mode Harus sesuai berhasil: proyeksi ${resultParts.join(', ')} tepat sama dengan target ${targetParts.join(', ')} pada ${finalEval.summary.finalEvaluatedCount} murid (${scopeLabel} ${grade}).${selisihNote}`
        : `Mode Harus sesuai: target ${targetParts.join(', ')} tidak dapat dicapai persis karena keterbatasan sebaran nilai asli atau aturan pembulatan. Hasil terdekat pada ${finalEval.summary.finalEvaluatedCount} murid (${scopeLabel} ${grade}): ${resultParts.join(', ')}.${selisihNote}`;
    } else {
      note = `Optimasi ${finalEval.summary.finalEvaluatedCount} murid (${scopeLabel} ${grade}) untuk target ${targetParts.join(', ')} menghasilkan proyeksi ${resultParts.join(', ')}.${selisihNote}`;
    }
  } else {
    note =
      finalEval.summary.violationCount === 0
        ? `Optimasi ${evaluatedStudents.length} murid (${scopeLabel} ${grade}) menghasilkan seluruh selisih >= -2 (0 murid perlu perbaikan) dengan rata-rata selisih absolut ${finalEval.summary.meanAbsSelisih?.toFixed(2) ?? '0'}.`
        : `Optimasi ${evaluatedStudents.length} murid (${scopeLabel} ${grade}) meminimalkan penurunan di bawah -2 hingga tersisa ${finalEval.summary.violationCount} murid karena keterbatasan selisih antar rentang nilai asli.`;
  }

  return {
    grade,
    scope,
    columns,
    currentSummary: currentEval.summary,
    recommendedSummary: finalEval.summary,
    usedFallback: false,
    hasTargets,
    exactMatchRequested,
    exactMatchAchieved: finalEval.isExact,
    note,
  };
}
