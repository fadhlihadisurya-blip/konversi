import * as XLSX from 'xlsx';
import {
  AssessmentColumn,
  AssessmentConfig,
  ClassRoom,
  ComputedStudentRow,
  DuplicateStrategy,
  GradeLevel,
  ImportReport,
  ParsedExcelPreviewRow,
  Student,
} from '../types/academic';
import {
  computeColumnStats,
  computeRecommendation,
  findDuplicateStudent,
  getAssessmentColumns,
  getGradeFormula,
  getGradeRegressionBounds,
  getGradeRoundingDecimals,
  getGradeRoundingMode,
  GRADE_LEVELS,
  inferGradeFromClassName,
  normalizeText,
} from './gradeMath';

function getUnifiedExportColumns(
  config: AssessmentConfig,
  grades: GradeLevel[]
): AssessmentColumn[] {
  const uniqueGrades = Array.from(new Set(grades));
  if (uniqueGrades.length === 1) {
    return getAssessmentColumns(config, uniqueGrades[0]);
  }
  const maxUh = Math.max(
    0,
    ...uniqueGrades.map((g) => config.uhCountByGrade?.[g] ?? 0)
  );
  const cols: AssessmentColumn[] = [];
  for (let i = 1; i <= maxUh; i++) {
    cols.push({
      key: `UH${i}`,
      label: `Ulangan Harian ${i}`,
      shortLabel: `UH ${i}`,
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

export function exportGradesToExcel(
  rows: ComputedStudentRow[],
  config: AssessmentConfig,
  allClasses: ClassRoom[],
  allStudents: Student[],
  filterLabel: string,
  includeRegressionSheet: boolean
): void {
  const rowGrades =
    rows.length > 0 ? rows.map((r) => r.grade) : ([10] as GradeLevel[]);
  const cols = getUnifiedExportColumns(config, rowGrades);

  const mainData = rows.map((row, index) => {
    const record: Record<string, string | number> = {
      No: index + 1,
      NIS: row.student.nis,
      Kelas: row.className,
      'Nama Murid': row.student.name,
      Tingkat: `Kelas ${row.grade}`,
    };

    for (const col of cols) {
      const raw = row.rawScores[col.key];
      const conv = row.convertedScores[col.key];
      record[`${col.shortLabel} (Asli)`] =
        raw !== null && raw !== undefined ? raw : '';
      record[`${col.shortLabel} (Konversi)`] =
        conv !== null && conv !== undefined ? conv : '';
    }

    record['Nilai Akhir'] = row.nilaiAkhir !== null ? row.nilaiAkhir : '';
    record['Nilai Sebelumnya'] =
      row.nilaiSebelumnya !== null ? row.nilaiSebelumnya : '';
    record['Selisih'] = row.selisih !== null ? row.selisih : '';
    record['Nilai Turun'] =
      row.selisih === null
        ? 'Belum Lengkap'
        : row.selisih >= -2
        ? 'Aman'
        : 'Perbaiki';

    return record;
  });

  const wb = XLSX.utils.book_new();
  const wsMain = XLSX.utils.json_to_sheet(mainData);

  wsMain['!cols'] = [
    { wch: 5 },
    { wch: 14 },
    { wch: 14 },
    { wch: 26 },
    { wch: 10 },
    ...cols.flatMap(() => [{ wch: 14 }, { wch: 16 }]),
    { wch: 13 },
    { wch: 16 },
    { wch: 11 },
    { wch: 14 },
  ];

  XLSX.utils.book_append_sheet(wb, wsMain, 'Daftar Nilai');

  if (includeRegressionSheet) {
    const classMap = new Map(allClasses.map((c) => [c.id, c]));
    const regData: Record<string, string | number>[] = [];

    for (const grade of GRADE_LEVELS) {
      const gradeCols = getAssessmentColumns(config, grade);
      const gradeStudents = allStudents.filter(
        (s) => (classMap.get(s.classId)?.grade ?? 10) === grade
      );
      for (const col of gradeCols) {
        const stats = computeColumnStats(gradeStudents, col.key);
        const bounds = getGradeRegressionBounds(config, grade, col.key);
        const rec = computeRecommendation(col.key, col.label, stats, config.kkm);

        regData.push({
          Tingkat: `Kelas ${grade}`,
          Komponen: col.shortLabel,
          Keterangan: col.label,
          'Regresi Aktif': bounds.enabled ? 'Ya' : 'Tidak',
          'Min Asli': stats.count > 0 ? stats.min : '-',
          'Maks Asli': stats.count > 0 ? stats.max : '-',
          'Rata-rata Asli': stats.count > 0 ? Number(stats.mean.toFixed(2)) : '-',
          'Batas Bawah Aktif': bounds.lowerBound,
          'Batas Atas Aktif': bounds.upperBound,
          'Rekomendasi Bawah': rec.recommendedLower,
          'Rekomendasi Atas': rec.recommendedUpper,
          'Catatan Rekomendasi': rec.reason,
        });
      }
    }

    for (const grade of GRADE_LEVELS) {
      const gFormula = getGradeFormula(config, grade);
      const gMode = getGradeRoundingMode(config, grade);
      const gDec = getGradeRoundingDecimals(config, grade);
      const roundingNote =
        gMode === 'none'
          ? ''
          : ` | Pembulatan: ${gMode} (${gDec} desimal)`;
      regData.push({
        Tingkat: `Kelas ${grade}`,
        Komponen: 'FORMULA',
        Keterangan: `Formula Nilai Akhir Kelas ${grade}`,
        'Regresi Aktif': 'Aktif',
        'Min Asli': '-',
        'Maks Asli': '-',
        'Rata-rata Asli': '-',
        'Batas Bawah Aktif': config.kkm,
        'Batas Atas Aktif': 100,
        'Rekomendasi Bawah': config.kkm,
        'Rekomendasi Atas': 100,
        'Catatan Rekomendasi': `${gFormula}${roundingNote}`,
      });
    }

    const wsReg = XLSX.utils.json_to_sheet(regData);
    wsReg['!cols'] = [
      { wch: 11 },
      { wch: 15 },
      { wch: 28 },
      { wch: 14 },
      { wch: 10 },
      { wch: 10 },
      { wch: 15 },
      { wch: 18 },
      { wch: 16 },
      { wch: 18 },
      { wch: 18 },
      { wch: 52 },
    ];
    XLSX.utils.book_append_sheet(wb, wsReg, 'Konfigurasi Regresi');
  }

  const safeLabel = filterLabel.replace(/[^a-zA-Z0-9_-]+/g, '_');
  const dateStr = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `Nilai_${safeLabel}_${dateStr}.xlsx`);
}

export function downloadExcelTemplate(
  config: AssessmentConfig,
  targetLabel: string,
  existingStudents: Student[],
  classes: ClassRoom[],
  targetGrades: GradeLevel[]
): void {
  const cols = getUnifiedExportColumns(config, targetGrades);
  const classMap = new Map(classes.map((c) => [c.id, c]));

  const rows =
    existingStudents.length > 0
      ? existingStudents.map((s) => {
          const cls = classMap.get(s.classId);
          const obj: Record<string, string | number> = {
            NIS: s.nis,
            Kelas: cls?.name ?? targetLabel,
            'Nama Murid': s.name,
          };
          for (const col of cols) {
            obj[col.shortLabel] = s.scores[col.key] ?? '';
          }
          obj['Nilai Sebelumnya'] = s.scores['NILAI_SEBELUMNYA'] ?? '';
          return obj;
        })
      : [
          (() => {
            const sample: Record<string, string | number> = {
              NIS: '2026001',
              Kelas: targetLabel === 'Semua Kelas' ? 'X IPA 1' : targetLabel,
              'Nama Murid': 'Contoh Nama Murid',
            };
            for (const col of cols) {
              sample[col.shortLabel] = 78;
            }
            sample['Nilai Sebelumnya'] = 80;
            return sample;
          })(),
        ];

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = [
    { wch: 14 },
    { wch: 16 },
    { wch: 28 },
    ...cols.map(() => ({ wch: 14 })),
    { wch: 18 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Template Impor Nilai');

  const safeName = targetLabel.replace(/[^a-zA-Z0-9_-]+/g, '_');
  XLSX.writeFile(wb, `Template_Nilai_${safeName}.xlsx`);
}

function normalizeHeaderKey(header: string): string {
  return header.trim().toLowerCase().replace(/\s+/g, ' ');
}

function matchScoreColumnKey(
  header: string,
  config: AssessmentConfig,
  grade: GradeLevel
): string | null {
  const h = normalizeHeaderKey(header);
  if (h.includes('(konversi)')) return null;

  const cleaned = h.replace(/\(asli\)/g, '').trim();
  const uhCount = config.uhCountByGrade?.[grade] ?? 0;
  const gradeTitles = config.uhTitlesByGrade?.[grade] ?? {};

  for (let i = 1; i <= 12; i++) {
    const key = `UH${i}`;
    const customTitle = gradeTitles[key]?.trim().toLowerCase();
    if (
      cleaned === `uh ${i}` ||
      cleaned === `uh${i}` ||
      cleaned === `ulangan harian ${i}` ||
      (customTitle && cleaned === customTitle)
    ) {
      return i <= uhCount ? key : null;
    }
  }

  if (
    cleaned === 'pts' ||
    cleaned === 'penilaian tengah semester' ||
    cleaned === 'uts'
  ) {
    return config.hasPTS ? 'PTS' : null;
  }

  if (
    cleaned === 'pas' ||
    cleaned === 'penilaian akhir semester' ||
    cleaned === 'uas'
  ) {
    return config.hasPAS ? 'PAS' : null;
  }

  if (
    cleaned === 'nilai sebelumnya' ||
    cleaned === 'nilai_sebelumnya' ||
    cleaned === 'nilai lalu'
  ) {
    return 'NILAI_SEBELUMNYA';
  }

  return null;
}

function parseNumericScore(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const num =
    typeof val === 'number'
      ? val
      : Number(String(val).replace(',', '.').trim());
  if (!Number.isFinite(num)) return null;
  return Math.max(0, Math.min(100, Math.round(num * 100) / 100));
}

function parseGradeValue(val: unknown, className: string): GradeLevel {
  const str = String(val ?? '').trim();
  if (str.includes('12') || /\bXII\b/i.test(str)) return 12;
  if (str.includes('11') || /\bXI\b/i.test(str)) return 11;
  if (str.includes('10') || /\bX\b/i.test(str)) return 10;
  return inferGradeFromClassName(className);
}

export async function previewExcelImport(
  file: File,
  classFilter: string,
  classes: ClassRoom[],
  existingStudents: Student[],
  config: AssessmentConfig
): Promise<ParsedExcelPreviewRow[]> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array' });
  const firstSheetName = wb.SheetNames[0];
  if (!firstSheetName) return [];

  const ws = wb.Sheets[firstSheetName];
  const rawJson = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, {
    defval: '',
  });

  const gradeFilterNum: GradeLevel | null =
    classFilter === 'GRADE_10'
      ? 10
      : classFilter === 'GRADE_11'
      ? 11
      : classFilter === 'GRADE_12'
      ? 12
      : null;

  const filterClassObj =
    classFilter !== 'ALL' && !gradeFilterNum
      ? classes.find((c) => c.id === classFilter)
      : undefined;

  const classNameMap = new Map(classes.map((c) => [normalizeText(c.name), c]));

  const seenNisInFile = new Set<string>();
  const seenNameClassInFile = new Set<string>();

  const previewRows: ParsedExcelPreviewRow[] = [];

  rawJson.forEach((rawRow, idx) => {
    const rowNumber = idx + 2;
    let nis = '';
    let name = '';
    let rowClassName = '';
    let rawGrade = '';
    const rawEntries = Object.entries(rawRow);

    for (const [key, value] of rawEntries) {
      const h = normalizeHeaderKey(key);
      if (h === 'nis' || h === 'nisn' || h === 'id murid') {
        nis = String(value ?? '').trim();
      } else if (h === 'nama' || h === 'nama murid' || h === 'nama siswa') {
        name = String(value ?? '').trim();
      } else if (h === 'kelas' || h === 'class' || h === 'rombel') {
        rowClassName = String(value ?? '').trim();
      } else if (h === 'tingkat' || h === 'grade') {
        rawGrade = String(value ?? '').trim();
      }
    }

    const tentativeClassName =
      rowClassName ||
      filterClassObj?.name ||
      (gradeFilterNum
        ? classes.find((c) => c.grade === gradeFilterNum)?.name ??
          `Kelas ${gradeFilterNum}`
        : classes[0]?.name ?? 'X IPA 1');

    const matchedClass = classNameMap.get(normalizeText(tentativeClassName));
    const effectiveGrade: GradeLevel =
      filterClassObj?.grade ??
      matchedClass?.grade ??
      parseGradeValue(rawGrade, tentativeClassName);

    const scores: Record<string, number | null> = {};
    for (const [key, value] of rawEntries) {
      const colKey = matchScoreColumnKey(key, config, effectiveGrade);
      if (colKey) {
        scores[colKey] = parseNumericScore(value);
      }
    }

    if (!name || !nis) {
      previewRows.push({
        rowNumber,
        nis,
        name,
        className: rowClassName || filterClassObj?.name || '-',
        grade: effectiveGrade,
        scores,
        status: 'invalid',
        statusDetail: 'NIS dan Nama Murid wajib diisi.',
      });
      return;
    }

    let effectiveClassName = rowClassName;
    if (filterClassObj) {
      if (
        rowClassName &&
        normalizeText(rowClassName) !== normalizeText(filterClassObj.name)
      ) {
        previewRows.push({
          rowNumber,
          nis,
          name,
          className: rowClassName,
          grade: parseGradeValue(rawGrade, rowClassName),
          scores,
          status: 'filtered_out',
          statusDetail: `Dilewati oleh filter kelas (hanya mengimpor ${filterClassObj.name}).`,
        });
        return;
      }
      effectiveClassName = filterClassObj.name;
    } else if (!effectiveClassName) {
      effectiveClassName = tentativeClassName;
    }

    if (gradeFilterNum && effectiveGrade !== gradeFilterNum) {
      previewRows.push({
        rowNumber,
        nis,
        name,
        className: effectiveClassName,
        grade: effectiveGrade,
        scores,
        status: 'filtered_out',
        statusDetail: `Dilewati oleh filter tingkat (hanya mengimpor Kelas ${gradeFilterNum}).`,
      });
      return;
    }

    const normNis = normalizeText(nis);
    const normNameClass = `${normalizeText(name)}__${normalizeText(effectiveClassName)}`;

    if (seenNisInFile.has(normNis) || seenNameClassInFile.has(normNameClass)) {
      previewRows.push({
        rowNumber,
        nis,
        name,
        className: effectiveClassName,
        grade: effectiveGrade,
        scores,
        status: 'duplicate_in_file',
        statusDetail: 'Data kembar di dalam file Excel.',
      });
      return;
    }

    seenNisInFile.add(normNis);
    seenNameClassInFile.add(normNameClass);

    const matchedEffectiveClass = classNameMap.get(
      normalizeText(effectiveClassName)
    );
    const dupCheck = findDuplicateStudent(
      existingStudents,
      nis,
      name,
      matchedEffectiveClass?.id ?? '__new__'
    );

    if (dupCheck.isDuplicate) {
      previewRows.push({
        rowNumber,
        nis,
        name,
        className: effectiveClassName,
        grade: effectiveGrade,
        scores,
        status: 'duplicate_existing',
        statusDetail: dupCheck.reason ?? 'Murid sudah terdaftar.',
      });
      return;
    }

    previewRows.push({
      rowNumber,
      nis,
      name,
      className: effectiveClassName,
      grade: effectiveGrade,
      scores,
      status: 'new',
      statusDetail: 'Siap ditambahkan.',
    });
  });

  return previewRows;
}

export function applyExcelImport(
  previewRows: ParsedExcelPreviewRow[],
  existingClasses: ClassRoom[],
  existingStudents: Student[],
  defaultKkm: number,
  duplicateStrategy: DuplicateStrategy,
  defaultSubject = 'Mata Pelajaran Umum'
): {
  nextClasses: ClassRoom[];
  nextStudents: Student[];
  report: ImportReport;
} {
  const nextClasses = [...existingClasses];
  const nextStudents = [...existingStudents];
  const createdClasses: string[] = [];

  const getOrCreateClass = (
    className: string,
    grade: GradeLevel
  ): ClassRoom => {
    const existing = nextClasses.find(
      (c) => normalizeText(c.name) === normalizeText(className)
    );
    if (existing) return existing;

    const created: ClassRoom = {
      id: `cls-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: className.trim(),
      grade,
      subject: defaultSubject.trim() || 'Mata Pelajaran Umum',
      kkm: defaultKkm,
      createdAt: new Date().toISOString(),
    };
    nextClasses.push(created);
    createdClasses.push(created.name);
    return created;
  };

  let added = 0;
  let updated = 0;
  let skippedDuplicates = 0;
  let filteredOut = 0;
  let invalidRows = 0;

  for (const row of previewRows) {
    if (row.status === 'invalid') {
      invalidRows++;
      continue;
    }
    if (row.status === 'filtered_out') {
      filteredOut++;
      continue;
    }
    if (row.status === 'duplicate_in_file') {
      skippedDuplicates++;
      continue;
    }

    const cls = getOrCreateClass(row.className, row.grade);
    const dupCheck = findDuplicateStudent(
      nextStudents,
      row.nis,
      row.name,
      cls.id
    );

    if (dupCheck.isDuplicate && dupCheck.matchedStudent) {
      if (duplicateStrategy === 'update') {
        const idx = nextStudents.findIndex(
          (s) => s.id === dupCheck.matchedStudent!.id
        );
        if (idx !== -1) {
          nextStudents[idx] = {
            ...nextStudents[idx],
            scores: {
              ...nextStudents[idx].scores,
              ...row.scores,
            },
          };
          updated++;
        }
      } else {
        skippedDuplicates++;
      }
      continue;
    }

    nextStudents.push({
      id: `std-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      nis: row.nis.trim(),
      name: row.name.trim(),
      classId: cls.id,
      scores: row.scores,
    });
    added++;
  }

  return {
    nextClasses,
    nextStudents,
    report: {
      totalRows: previewRows.length,
      added,
      updated,
      skippedDuplicates,
      filteredOut,
      invalidRows,
      createdClasses,
    },
  };
}
