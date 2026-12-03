import {
  AssessmentColumn,
  AssessmentConfig,
  ClassGender,
  ClassRoom,
  ColumnRecommendation,
  ColumnStats,
  ComputedStudentRow,
  GradeLevel,
  RegressionBounds,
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

export function getGradeRegressionBounds(
  config: AssessmentConfig,
  grade: GradeLevel,
  colKey: string
): RegressionBounds {
  return (
    config.regressionByGrade?.[grade]?.[colKey] ??
    getDefaultBoundsForColumn(colKey, config.kkm)
  );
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
      const bounds = getGradeRegressionBounds(config, grade, col.key);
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
    const rawFinal = evaluateFormula(config.formula, convVars).value;
    const roundingMode = config.roundingMode ?? 'none';
    const roundingDecimals = config.roundingDecimals ?? 0;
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
