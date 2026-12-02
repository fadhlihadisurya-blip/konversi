import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Upload,
} from 'lucide-react';
import {
  AssessmentConfig,
  ClassRoom,
  DuplicateStrategy,
  GradeLevel,
  ImportReport,
  ParsedExcelPreviewRow,
  Student,
} from '../types/academic';
import {
  applyExcelImport,
  downloadExcelTemplate,
  exportGradesToExcel,
  previewExcelImport,
} from '../utils/excelIO';
import {
  computeStudentRows,
  getAssessmentColumns,
  GRADE_LEVELS,
} from '../utils/gradeMath';

interface ExcelTransferViewProps {
  classes: ClassRoom[];
  students: Student[];
  config: AssessmentConfig;
  defaultSubject?: string;
  onImportComplete: (nextClasses: ClassRoom[], nextStudents: Student[]) => void;
}

export const ExcelTransferView: React.FC<ExcelTransferViewProps> = ({
  classes,
  students,
  config,
  defaultSubject = 'Mata Pelajaran Umum',
  onImportComplete,
}) => {
  const [exportClassFilter, setExportClassFilter] = useState<string>('ALL');
  const [includeRegressionSheet, setIncludeRegressionSheet] = useState(true);

  const [importClassFilter, setImportClassFilter] = useState<string>('ALL');
  const [duplicateStrategy, setDuplicateStrategy] = useState<DuplicateStrategy>('skip');
  const [selectedFileName, setSelectedFileName] = useState<string>('');
  const [previewRows, setPreviewRows] = useState<ParsedExcelPreviewRow[]>([]);
  const [parseError, setParseError] = useState<string | null>(null);
  const [importReport, setImportReport] = useState<ImportReport | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const resolveTargetGrades = (scopeFilter: string): GradeLevel[] => {
    if (scopeFilter === 'GRADE_10') return [10];
    if (scopeFilter === 'GRADE_11') return [11];
    if (scopeFilter === 'GRADE_12') return [12];
    if (scopeFilter !== 'ALL') {
      const cls = classes.find((c) => c.id === scopeFilter);
      if (cls) return [cls.grade];
    }
    return GRADE_LEVELS;
  };

  const exportTargetGrades = useMemo(
    () => resolveTargetGrades(exportClassFilter),
    [classes, exportClassFilter]
  );

  const importTargetGrades = useMemo(
    () => resolveTargetGrades(importClassFilter),
    [classes, importClassFilter]
  );

  const cols = useMemo(() => {
    if (exportTargetGrades.length === 1) {
      return getAssessmentColumns(config, exportTargetGrades[0]);
    }
    const maxUh = Math.max(
      0,
      ...exportTargetGrades.map((g) => config.uhCountByGrade?.[g] ?? 0)
    );
    const list = [];
    for (let i = 1; i <= maxUh; i++) {
      list.push({
        key: `UH${i}`,
        label: `Ulangan Harian ${i}`,
        shortLabel: `UH ${i}`,
        type: 'UH' as const,
      });
    }
    if (config.hasPTS) {
      list.push({
        key: 'PTS',
        label: 'Penilaian Tengah Semester',
        shortLabel: 'PTS',
        type: 'PTS' as const,
      });
    }
    if (config.hasPAS) {
      list.push({
        key: 'PAS',
        label: 'Penilaian Akhir Semester',
        shortLabel: 'PAS',
        type: 'PAS' as const,
      });
    }
    return list;
  }, [config, exportTargetGrades]);

  const importCols = useMemo(() => {
    if (importTargetGrades.length === 1) {
      return getAssessmentColumns(config, importTargetGrades[0]);
    }
    const maxUh = Math.max(
      0,
      ...importTargetGrades.map((g) => config.uhCountByGrade?.[g] ?? 0)
    );
    const list = [];
    for (let i = 1; i <= maxUh; i++) {
      list.push({
        key: `UH${i}`,
        label: `Ulangan Harian ${i}`,
        shortLabel: `UH ${i}`,
        type: 'UH' as const,
      });
    }
    if (config.hasPTS) {
      list.push({
        key: 'PTS',
        label: 'Penilaian Tengah Semester',
        shortLabel: 'PTS',
        type: 'PTS' as const,
      });
    }
    if (config.hasPAS) {
      list.push({
        key: 'PAS',
        label: 'Penilaian Akhir Semester',
        shortLabel: 'PAS',
        type: 'PAS' as const,
      });
    }
    return list;
  }, [config, importTargetGrades]);

  const filterStudentsByScope = (scopeFilter: string): Student[] => {
    if (scopeFilter === 'ALL') return students;
    if (scopeFilter.startsWith('GRADE_')) {
      const grade = Number(scopeFilter.replace('GRADE_', '')) as GradeLevel;
      const gradeIds = new Set(classes.filter((c) => c.grade === grade).map((c) => c.id));
      return students.filter((s) => gradeIds.has(s.classId));
    }
    return students.filter((s) => s.classId === scopeFilter);
  };

  // Linear regression conversion ALWAYS pools across all students of the same Grade!
  const exportRows = useMemo(() => {
    const filtered = filterStudentsByScope(exportClassFilter);
    return computeStudentRows(filtered, classes, students, config);
  }, [students, classes, config, exportClassFilter]);

  const resolveFilterLabel = (scopeFilter: string): string => {
    if (scopeFilter === 'ALL') return 'Semua Kelas';
    if (scopeFilter === 'GRADE_10') return 'Semua Kelas 10';
    if (scopeFilter === 'GRADE_11') return 'Semua Kelas 11';
    if (scopeFilter === 'GRADE_12') return 'Semua Kelas 12';
    return classes.find((c) => c.id === scopeFilter)?.name ?? 'Kelas';
  };

  const exportClassName = useMemo(
    () => resolveFilterLabel(exportClassFilter),
    [classes, exportClassFilter]
  );

  const importClassName = useMemo(
    () => resolveFilterLabel(importClassFilter),
    [classes, importClassFilter]
  );

  const handleExport = () => {
    exportGradesToExcel(
      exportRows,
      config,
      classes,
      students,
      exportClassName,
      includeRegressionSheet
    );
  };

  const handleDownloadTemplate = () => {
    const templateStudents = filterStudentsByScope(exportClassFilter);
    downloadExcelTemplate(
      config,
      exportClassName,
      templateStudents,
      classes,
      exportTargetGrades
    );
  };

  const processFile = async (file: File, classFilter: string) => {
    setParseError(null);
    setImportReport(null);
    setSelectedFileName(file.name);
    try {
      const parsed = await previewExcelImport(
        file,
        classFilter,
        classes,
        students,
        config
      );
      if (parsed.length === 0) {
        setParseError('File Excel tidak memiliki baris data pada sheet pertama.');
        setPreviewRows([]);
        return;
      }
      setPreviewRows(parsed);
    } catch (err) {
      setParseError(
        err instanceof Error
          ? `Gagal membaca file Excel: ${err.message}`
          : 'File Excel tidak dapat dibaca.'
      );
      setPreviewRows([]);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    processFile(file, importClassFilter);
  };

  const handleImportFilterChange = (nextFilter: string) => {
    setImportClassFilter(nextFilter);
    const file = fileInputRef.current?.files?.[0];
    if (file) {
      processFile(file, nextFilter);
    }
  };

  const handleConfirmImport = () => {
    if (previewRows.length === 0) return;
    const result = applyExcelImport(
      previewRows,
      classes,
      students,
      config.kkm,
      duplicateStrategy,
      defaultSubject
    );
    onImportComplete(result.nextClasses, result.nextStudents);
    setImportReport(result.report);
    setPreviewRows([]);
    setSelectedFileName('');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const previewSummary = useMemo(() => {
    const counts = {
      newCount: 0,
      dupExisting: 0,
      dupInFile: 0,
      filteredOut: 0,
      invalid: 0,
    };
    for (const r of previewRows) {
      if (r.status === 'new') counts.newCount++;
      else if (r.status === 'duplicate_existing') counts.dupExisting++;
      else if (r.status === 'duplicate_in_file') counts.dupInFile++;
      else if (r.status === 'filtered_out') counts.filteredOut++;
      else counts.invalid++;
    }
    return counts;
  }, [previewRows]);

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200/80 pb-5">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Ekspor &amp; Impor Excel
        </h1>
        <p className="mt-1.5 text-xs text-slate-500">
          Ekspor buku nilai dengan konversi regresi per tingkat (Kelas 10, 11, 12), atau impor nilai dari Excel dengan filter kelas dan pencegahan data murid kembar.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Export Panel */}
        <section className="rounded-xl border border-slate-200/80 bg-white p-6 lg:col-span-5">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="h-5 w-5 text-brand-700" />
            <h2 className="text-base font-semibold text-slate-900">
              Ekspor Nilai ke Excel (.xlsx)
            </h2>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Pilih tingkat atau rombel yang akan diekspor. Nilai konversi dihitung dari seluruh kelas pada tingkat yang sama.
          </p>

          <div className="mt-5 space-y-4">
            <div>
              <label
                htmlFor="export-class-filter"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Filter Tingkat / Kelas Ekspor
              </label>
              <select
                id="export-class-filter"
                value={exportClassFilter}
                onChange={(e) => setExportClassFilter(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-sm text-slate-900 outline-none transition-colors focus:border-brand-700 focus:bg-white focus:ring-2 focus:ring-brand-700/15"
              >
                <option value="ALL">Semua Kelas ({students.length} Murid)</option>
                <optgroup label="Filter per Tingkat (Grade)">
                  {GRADE_LEVELS.map((g) => {
                    const count = filterStudentsByScope(`GRADE_${g}`).length;
                    return (
                      <option key={`exp-g-${g}`} value={`GRADE_${g}`}>
                        Semua Kelas {g} ({count} Murid)
                      </option>
                    );
                  })}
                </optgroup>
                <optgroup label="Filter per Rombel">
                  {classes.map((cls) => (
                    <option key={cls.id} value={cls.id}>
                      {cls.name} · Kls {cls.grade} ({students.filter((s) => s.classId === cls.id).length} Murid)
                    </option>
                  ))}
                </optgroup>
              </select>
            </div>

            <label className="flex items-start gap-2.5 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={includeRegressionSheet}
                onChange={(e) => setIncludeRegressionSheet(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-[#244673]"
              />
              <span>
                Sertakan sheet kedua berisi konfigurasi batas regresi linier per tingkat (Kelas 10, 11, 12), rekomendasi, dan formula nilai akhir.
              </span>
            </label>

            <div className="rounded-lg border border-slate-200/80 bg-[#F8FAFC] p-3.5 text-xs text-slate-600">
              <div className="flex justify-between">
                <span>Target Ekspor:</span>
                <span className="font-medium text-slate-900">{exportClassName}</span>
              </div>
              <div className="mt-1.5 flex justify-between">
                <span>Jumlah Baris Murid:</span>
                <span className="font-mono font-semibold tabular-nums text-slate-900">
                  {exportRows.length}
                </span>
              </div>
              <div className="mt-1.5 flex justify-between">
                <span>Komponen Aktif:</span>
                <span className="font-mono text-slate-900">
                  {cols.map((c) => c.shortLabel).join(', ')}
                </span>
              </div>
            </div>

            <div className="flex flex-col gap-2.5 pt-2 sm:flex-row">
              <button
                type="button"
                onClick={handleExport}
                disabled={exportRows.length === 0}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-brand-700 px-4 py-2.5 text-xs font-medium text-white transition-colors hover:bg-brand-800 disabled:bg-slate-300 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                Ekspor Excel (.xlsx)
              </button>
              <button
                type="button"
                onClick={handleDownloadTemplate}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
              >
                Unduh Template
              </button>
            </div>
          </div>
        </section>

        {/* Import Panel */}
        <section className="rounded-xl border border-slate-200/80 bg-white p-6 lg:col-span-7">
          <div className="flex items-center gap-2.5">
            <Upload className="h-5 w-5 text-brand-700" />
            <h2 className="text-base font-semibold text-slate-900">
              Impor Data Murid &amp; Nilai dari Excel
            </h2>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Kolom yang didukung: <span className="font-mono">NIS</span>,{' '}
            <span className="font-mono">Kelas</span>,{' '}
            <span className="font-mono">Nama Murid</span>,{' '}
            <span className="font-mono">{importCols.map((c) => c.shortLabel).join(', ')}</span>.
          </p>

          <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="import-class-filter"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Filter Tingkat / Kelas Impor
              </label>
              <select
                id="import-class-filter"
                value={importClassFilter}
                onChange={(e) => handleImportFilterChange(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-sm text-slate-900 outline-none transition-colors focus:border-brand-700 focus:bg-white focus:ring-2 focus:ring-brand-700/15"
              >
                <option value="ALL">Semua Kelas (sesuai kolom Kelas Excel)</option>
                <optgroup label="Filter per Tingkat (Grade)">
                  {GRADE_LEVELS.map((g) => (
                    <option key={`imp-g-${g}`} value={`GRADE_${g}`}>
                      Khusus Tingkat: Kelas {g}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Filter per Rombel">
                  {classes.map((cls) => (
                    <option key={cls.id} value={cls.id}>
                      Khusus Kelas: {cls.name} (Kls {cls.grade})
                    </option>
                  ))}
                </optgroup>
              </select>
            </div>

            <div>
              <label
                htmlFor="duplicate-strategy"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Penanganan Data Murid Kembar
              </label>
              <select
                id="duplicate-strategy"
                value={duplicateStrategy}
                onChange={(e) =>
                  setDuplicateStrategy(e.target.value as DuplicateStrategy)
                }
                className="w-full rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-sm text-slate-900 outline-none transition-colors focus:border-brand-700 focus:bg-white focus:ring-2 focus:ring-brand-700/15"
              >
                <option value="skip">Lewati murid kembar (cegah duplikasi)</option>
                <option value="update">Perbarui nilai murid yang sudah ada</option>
              </select>
            </div>
          </div>

          <div className="mt-4">
            <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-[#F8FAFC] px-6 py-7 text-center transition-colors hover:border-brand-600 hover:bg-brand-50/40">
              <Upload className="h-6 w-6 text-slate-400" />
              <span className="mt-2 text-sm font-medium text-slate-800">
                {selectedFileName || 'Pilih file .xlsx, .xls, atau .csv'}
              </span>
              <span className="mt-0.5 text-xs text-slate-500">
                Filter aktif: {importClassName} · Duplikasi NIS &amp; Nama otomatis diperiksa
              </span>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleFileChange}
                className="sr-only"
              />
            </label>
          </div>

          {parseError && (
            <div className="mt-4 flex items-center gap-2 rounded-lg border border-red-200/80 bg-red-50 px-4 py-3 text-xs text-red-700">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{parseError}</span>
            </div>
          )}

          {importReport && (
            <div className="mt-4 rounded-lg border border-emerald-200/80 bg-emerald-50 px-4 py-3 text-xs text-emerald-800">
              <div className="flex items-center gap-2 font-semibold">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                Impor Selesai
              </div>
              <p className="mt-1 tabular-nums">
                {importReport.added} murid ditambahkan · {importReport.updated} murid diperbarui ·{' '}
                {importReport.skippedDuplicates} data kembar dilewati ·{' '}
                {importReport.filteredOut} baris dilewati filter kelas
                {importReport.createdClasses.length > 0
                  ? ` · Kelas baru dibuat: ${importReport.createdClasses.join(', ')}`
                  : ''}
              </p>
            </div>
          )}
        </section>
      </div>

      {/* Live Excel Preview Table */}
      {previewRows.length > 0 && (
        <section className="overflow-hidden rounded-xl border border-slate-200/80 bg-white">
          <div className="flex flex-col gap-3 border-b border-slate-200/80 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Pratinjau Impor: {selectedFileName}
              </h3>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-600 tabular-nums">
                <span>Total {previewRows.length} baris</span>
                <span aria-hidden="true">·</span>
                <span className="font-medium text-emerald-700">
                  {previewSummary.newCount} Baru
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-medium text-amber-700">
                  {previewSummary.dupExisting + previewSummary.dupInFile} Kembar
                </span>
                <span aria-hidden="true">·</span>
                <span className="text-slate-500">
                  {previewSummary.filteredOut} Terfilter
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setPreviewRows([]);
                  setSelectedFileName('');
                  if (fileInputRef.current) fileInputRef.current.value = '';
                }}
                className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmImport}
                disabled={
                  previewSummary.newCount === 0 &&
                  !(duplicateStrategy === 'update' && previewSummary.dupExisting > 0)
                }
                className="rounded-lg bg-brand-700 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-brand-800 disabled:bg-slate-300 whitespace-nowrap"
              >
                Konfirmasi Impor
              </button>
            </div>
          </div>

          <div className="max-h-96 overflow-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200/80 bg-[#F7F9FB] font-semibold text-slate-600">
                  <th className="px-4 py-2.5">Baris</th>
                  <th className="px-4 py-2.5">NIS</th>
                  <th className="px-4 py-2.5">Kelas</th>
                  <th className="px-4 py-2.5">Nama Murid</th>
                  {importCols.map((c) => (
                    <th key={c.key} className="px-3 py-2.5 text-right">
                      {c.shortLabel}
                    </th>
                  ))}
                  <th className="px-4 py-2.5">Status Validasi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {previewRows.map((row) => (
                  <tr key={row.rowNumber} className="hover:bg-[#F7FAFD]">
                    <td className="px-4 py-2.5 font-mono tabular-nums text-slate-400">
                      {row.rowNumber}
                    </td>
                    <td className="px-4 py-2.5 font-mono tabular-nums text-slate-700">
                      {row.nis || '—'}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">
                      {row.className} (Kls {row.grade})
                    </td>
                    <td className="px-4 py-2.5 font-medium text-slate-900">
                      {row.name || '—'}
                    </td>
                    {importCols.map((c) => (
                      <td
                        key={c.key}
                        className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700"
                      >
                        {row.scores[c.key] !== null && row.scores[c.key] !== undefined
                          ? row.scores[c.key]
                          : '—'}
                      </td>
                    ))}
                    <td className="px-4 py-2.5">
                      {row.status === 'new' && (
                        <span className="font-medium text-emerald-700">
                          ✓ {row.statusDetail}
                        </span>
                      )}
                      {row.status === 'duplicate_existing' && (
                        <span className="font-medium text-amber-700">
                          ! {duplicateStrategy === 'update' ? 'Akan diperbarui: ' : 'Dilewati (kembar): '}
                          {row.statusDetail}
                        </span>
                      )}
                      {row.status === 'duplicate_in_file' && (
                        <span className="font-medium text-red-700">
                          × {row.statusDetail}
                        </span>
                      )}
                      {row.status === 'filtered_out' && (
                        <span className="text-slate-500">− {row.statusDetail}</span>
                      )}
                      {row.status === 'invalid' && (
                        <span className="font-medium text-red-700">
                          × {row.statusDetail}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};
