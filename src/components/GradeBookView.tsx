import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  IdCard,
  Plus,
  School,
  Search,
  Trash2,
} from 'lucide-react';
import { ScoreCellInput } from './ScoreCellInput';
import { PasteColumnScoresModal } from './PasteColumnScoresModal';
import {
  AssessmentConfig,
  ClassRoom,
  ComputedStudentRow,
  GradeLevel,
  Student,
} from '../types/academic';
import {
  computeColumnStats,
  formatScore,
  getAssessmentColumns,
  getGradeRegressionBounds,
  GRADE_LEVELS,
} from '../utils/gradeMath';
import { exportGradesToExcel } from '../utils/excelIO';

interface GradeBookViewProps {
  classes: ClassRoom[];
  students: Student[];
  computedRows: ComputedStudentRow[];
  config: AssessmentConfig;
  selectedGrade: GradeLevel;
  selectedClassId: string; // 'ALL_IN_GRADE' or specific classId
  onSelectGrade: (grade: GradeLevel) => void;
  onSelectClass: (classId: string) => void;
  onUpdateConfig: (updater: (prev: AssessmentConfig) => AssessmentConfig) => void;
  onUpdateScore: (studentId: string, colKey: string, value: number | null) => void;
  onBulkUpdateScores: (
    colKey: string,
    updates: Array<{ studentId: string; value: number | null }>
  ) => void;
  onDeleteUhColumn: (grade: GradeLevel, colKey: string) => void;
  onAddStudentClick: () => void;
}

export const GradeBookView: React.FC<GradeBookViewProps> = ({
  classes,
  students,
  computedRows,
  config,
  selectedGrade,
  selectedClassId,
  onSelectGrade,
  onSelectClass,
  onUpdateConfig,
  onUpdateScore,
  onBulkUpdateScores,
  onDeleteUhColumn,
  onAddStudentClick,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [showConvertedSub, setShowConvertedSub] = useState(true);
  const [showNisColumn, setShowNisColumn] = useState(true);
  const [showClassColumn, setShowClassColumn] = useState(true);
  const [pasteTargetCol, setPasteTargetCol] = useState<{
    key: string;
    label: string;
  } | null>(null);

  // Double-click inline editing state for UH column titles
  const [editingUhKey, setEditingUhKey] = useState<string | null>(null);
  const [editingUhValue, setEditingUhValue] = useState('');

  // Double-click inline editing state for Batas Atas / Batas Bawah
  const [editingBound, setEditingBound] = useState<{
    colKey: string;
    field: 'upperBound' | 'lowerBound';
  } | null>(null);
  const [editingBoundValue, setEditingBoundValue] = useState('');

  const cols = useMemo(
    () => getAssessmentColumns(config, selectedGrade),
    [config, selectedGrade]
  );

  const gradeClasses = useMemo(
    () => classes.filter((c) => c.grade === selectedGrade),
    [classes, selectedGrade]
  );

  const gradeStudents = useMemo(() => {
    const ids = new Set(gradeClasses.map((c) => c.id));
    return students.filter((s) => ids.has(s.classId));
  }, [gradeClasses, students]);

  const activeClass = useMemo(
    () => gradeClasses.find((c) => c.id === selectedClassId),
    [gradeClasses, selectedClassId]
  );

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return computedRows;
    return computedRows.filter(
      (r) =>
        r.student.name.toLowerCase().includes(q) ||
        r.student.nis.toLowerCase().includes(q) ||
        r.className.toLowerCase().includes(q)
    );
  }, [computedRows, searchQuery]);

  const summaryStats = useMemo(() => {
    const finalValues = filteredRows
      .map((r) => r.nilaiAkhir)
      .filter((v): v is number => v !== null);
    const prevValues = filteredRows
      .map((r) => r.nilaiSebelumnya)
      .filter((v): v is number => v !== null);

    const avgFinal =
      finalValues.length > 0
        ? finalValues.reduce((a, b) => a + b, 0) / finalValues.length
        : null;
    const avgPrev =
      prevValues.length > 0
        ? prevValues.reduce((a, b) => a + b, 0) / prevValues.length
        : null;

    const passedCount = finalValues.filter((v) => v >= config.kkm).length;

    return {
      totalStudents: filteredRows.length,
      avgFinal,
      minFinal: finalValues.length > 0 ? Math.min(...finalValues) : null,
      maxFinal: finalValues.length > 0 ? Math.max(...finalValues) : null,
      avgPrev,
      minPrev: prevValues.length > 0 ? Math.min(...prevValues) : null,
      maxPrev: prevValues.length > 0 ? Math.max(...prevValues) : null,
      passedCount,
      evaluatedCount: finalValues.length,
    };
  }, [filteredRows, config.kkm]);

  // Footer statistics show raw and converted stats across the currently displayed rows
  const columnSummaries = useMemo(() => {
    const scopedStudents = filteredRows.map((r) => r.student);
    const rawStatsMap: Record<
      string,
      { mean: number; min: number; max: number; count: number }
    > = {};
    const convertedStatsMap: Record<
      string,
      { mean: number; min: number; max: number; count: number }
    > = {};

    for (const col of cols) {
      rawStatsMap[col.key] = computeColumnStats(scopedStudents, col.key);

      const convVals = filteredRows
        .map((r) => r.convertedScores[col.key])
        .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));

      if (convVals.length === 0) {
        convertedStatsMap[col.key] = { count: 0, min: 0, max: 0, mean: 0 };
      } else {
        convertedStatsMap[col.key] = {
          count: convVals.length,
          min: Math.min(...convVals),
          max: Math.max(...convVals),
          mean: convVals.reduce((acc, v) => acc + v, 0) / convVals.length,
        };
      }
    }
    return { rawStatsMap, convertedStatsMap };
  }, [filteredRows, cols]);

  const handleQuickExport = () => {
    const label = activeClass
      ? activeClass.name
      : `Kelas_${selectedGrade}_Semua`;
    exportGradesToExcel(filteredRows, config, classes, students, label, true);
  };

  const startEditUhTitle = (colKey: string, currentTitle: string) => {
    setEditingUhKey(colKey);
    setEditingUhValue(currentTitle);
  };

  const commitUhTitle = (colKey: string) => {
    const trimmed = editingUhValue.trim();
    const defaultNum = colKey.replace('UH', '');
    onUpdateConfig((prev) => ({
      ...prev,
      uhTitlesByGrade: {
        ...prev.uhTitlesByGrade,
        [selectedGrade]: {
          ...(prev.uhTitlesByGrade?.[selectedGrade] ?? {}),
          [colKey]: trimmed || `UH ${defaultNum}`,
        },
      },
    }));
    setEditingUhKey(null);
  };

  const startEditBound = (
    colKey: string,
    field: 'upperBound' | 'lowerBound',
    currentVal: number
  ) => {
    setEditingBound({ colKey, field });
    setEditingBoundValue(String(currentVal));
  };

  const commitBound = (colKey: string, field: 'upperBound' | 'lowerBound') => {
    const parsed = Number(editingBoundValue.replace(',', '.'));
    if (Number.isFinite(parsed)) {
      const clamped = Math.max(0, Math.min(100, Math.round(parsed * 10) / 10));
      onUpdateConfig((prev) => {
        const currentGradeMap = prev.regressionByGrade?.[selectedGrade] ?? {};
        const currentBounds = getGradeRegressionBounds(prev, selectedGrade, colKey);
        return {
          ...prev,
          regressionByGrade: {
            ...prev.regressionByGrade,
            [selectedGrade]: {
              ...currentGradeMap,
              [colKey]: {
                ...currentBounds,
                enabled: true,
                [field]: clamped,
              },
            },
          },
        };
      });
    }
    setEditingBound(null);
  };

  // Calculate dynamic colSpan for the leading label in the Batas Atas / Batas Bawah header rows
  const leadingColCount = 1 + (showNisColumn ? 1 : 0) + (showClassColumn ? 1 : 0) + 1;

  return (
    <div className="space-y-6">
      {/* Page Title & Contextual Metadata */}
      <div className="border-b border-slate-200 pb-5">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Buku Nilai &amp; Konversi Akademik
        </h1>
        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <span>
            Konversi Tingkat: <strong className="text-slate-700">Kelas {selectedGrade}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {activeClass
              ? `${activeClass.name} (${activeClass.subject})`
              : `Semua Kelas ${selectedGrade} (${gradeClasses.length} rombel)`}
          </span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">
            {filteredRows.length} Murid ditampilkan ({gradeStudents.length} total di Grade {selectedGrade})
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono text-slate-600">Formula: {config.formula}</span>
          {config.roundingMode && config.roundingMode !== 'none' && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-blue-700">
                Pembulatan: {config.roundingMode} ({config.roundingDecimals ?? 0} desimal)
              </span>
            </>
          )}
        </div>
      </div>

      {/* Grade Segmented Tabs + Class Filter + Column Visibility Toggles */}
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          {/* Grade Switcher (Kelas 10, Kelas 11, Kelas 12) */}
          <div
            className="flex items-center gap-1 rounded-md border border-slate-200 bg-slate-100 p-1"
            role="tablist"
            aria-label="Pilih Tingkat Kelas"
          >
            {GRADE_LEVELS.map((g) => {
              const countInGrade = classes
                .filter((c) => c.grade === g)
                .reduce(
                  (sum, c) =>
                    sum + students.filter((s) => s.classId === c.id).length,
                  0
                );
              const isActive = selectedGrade === g;
              return (
                <button
                  key={g}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => onSelectGrade(g)}
                  className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'bg-white text-blue-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Kelas {g} ({countInGrade})
                </button>
              );
            })}
          </div>

          {/* Class Filter within active Grade */}
          <div className="flex items-center gap-2">
            <label
              htmlFor="gradebook-class-filter"
              className="text-xs font-medium text-slate-600 whitespace-nowrap"
            >
              Rombel:
            </label>
            <select
              id="gradebook-class-filter"
              value={selectedClassId}
              onChange={(e) => onSelectClass(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 outline-none transition-colors focus:border-blue-600"
            >
              <option value="ALL_IN_GRADE">
                Semua Kelas {selectedGrade} ({gradeStudents.length})
              </option>
              {gradeClasses.map((cls) => {
                const count = students.filter((s) => s.classId === cls.id).length;
                return (
                  <option key={cls.id} value={cls.id}>
                    {cls.name} ({count})
                  </option>
                );
              })}
            </select>
          </div>

          {/* Search Input */}
          <div className="relative min-w-[200px] flex-1 sm:flex-initial">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama atau NIS..."
              className="w-full rounded-md border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 outline-none transition-colors focus:border-blue-600"
            />
          </div>
        </div>

        {/* Column Visibility, Exam Toggles, UH & Export Icon Controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowNisColumn((v) => !v)}
            title={showNisColumn ? 'Sembunyikan Kolom NIS' : 'Tampilkan Kolom NIS'}
            aria-label={showNisColumn ? 'Sembunyikan Kolom NIS' : 'Tampilkan Kolom NIS'}
            aria-pressed={showNisColumn}
            className={`inline-flex h-9 w-9 items-center justify-center rounded-md border transition-colors shrink-0 ${
              showNisColumn
                ? 'border-blue-600 bg-blue-50 text-blue-700 hover:bg-blue-100'
                : 'border-slate-300 bg-white text-slate-400 hover:bg-slate-50 hover:text-slate-600'
            }`}
          >
            <IdCard className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => setShowClassColumn((v) => !v)}
            title={showClassColumn ? 'Sembunyikan Kolom Kelas' : 'Tampilkan Kolom Kelas'}
            aria-label={showClassColumn ? 'Sembunyikan Kolom Kelas' : 'Tampilkan Kolom Kelas'}
            aria-pressed={showClassColumn}
            className={`inline-flex h-9 w-9 items-center justify-center rounded-md border transition-colors shrink-0 ${
              showClassColumn
                ? 'border-blue-600 bg-blue-50 text-blue-700 hover:bg-blue-100'
                : 'border-slate-300 bg-white text-slate-400 hover:bg-slate-50 hover:text-slate-600'
            }`}
          >
            <School className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => setShowConvertedSub((v) => !v)}
            title={
              showConvertedSub
                ? 'Sembunyikan Konversi Sel'
                : 'Tampilkan Konversi Sel'
            }
            aria-label={
              showConvertedSub
                ? 'Sembunyikan Konversi Sel'
                : 'Tampilkan Konversi Sel'
            }
            aria-pressed={showConvertedSub}
            className={`inline-flex h-9 w-9 items-center justify-center rounded-md border transition-colors shrink-0 ${
              showConvertedSub
                ? 'border-blue-600 bg-blue-50 text-blue-700 hover:bg-blue-100'
                : 'border-slate-300 bg-white text-slate-400 hover:bg-slate-50 hover:text-slate-600'
            }`}
          >
            <ArrowRightLeft className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() =>
              onUpdateConfig((prev) => ({ ...prev, hasPTS: !prev.hasPTS }))
            }
            title={
              config.hasPTS
                ? 'PTS: Aktif (klik untuk nonaktifkan)'
                : 'PTS: Nonaktif (klik untuk aktifkan)'
            }
            aria-label={config.hasPTS ? 'Nonaktifkan PTS' : 'Aktifkan PTS'}
            aria-pressed={config.hasPTS}
            className={`inline-flex h-9 w-9 items-center justify-center rounded-md border transition-colors shrink-0 ${
              config.hasPTS
                ? 'border-blue-600 bg-blue-50 text-blue-700 hover:bg-blue-100'
                : 'border-slate-300 bg-white text-slate-400 hover:bg-slate-50 hover:text-slate-600'
            }`}
          >
            <svg
              viewBox="0 0 24 24"
              className="h-5 w-5"
              fill="none"
              aria-hidden="true"
            >
              <rect
                x="2.5"
                y="4.5"
                width="19"
                height="15"
                rx="2.5"
                stroke="currentColor"
                strokeWidth="1.75"
              />
              <text
                x="12"
                y="14.2"
                textAnchor="middle"
                fill="currentColor"
                fontSize="7"
                fontWeight="700"
                fontFamily="system-ui, sans-serif"
              >
                PTS
              </text>
            </svg>
          </button>

          <button
            type="button"
            onClick={() =>
              onUpdateConfig((prev) => ({ ...prev, hasPAS: !prev.hasPAS }))
            }
            title={
              config.hasPAS
                ? 'PAS: Aktif (klik untuk nonaktifkan)'
                : 'PAS: Nonaktif (klik untuk aktifkan)'
            }
            aria-label={config.hasPAS ? 'Nonaktifkan PAS' : 'Aktifkan PAS'}
            aria-pressed={config.hasPAS}
            className={`inline-flex h-9 w-9 items-center justify-center rounded-md border transition-colors shrink-0 ${
              config.hasPAS
                ? 'border-blue-600 bg-blue-50 text-blue-700 hover:bg-blue-100'
                : 'border-slate-300 bg-white text-slate-400 hover:bg-slate-50 hover:text-slate-600'
            }`}
          >
            <svg
              viewBox="0 0 24 24"
              className="h-5 w-5"
              fill="none"
              aria-hidden="true"
            >
              <rect
                x="2.5"
                y="4.5"
                width="19"
                height="15"
                rx="2.5"
                stroke="currentColor"
                strokeWidth="1.75"
              />
              <text
                x="12"
                y="14.2"
                textAnchor="middle"
                fill="currentColor"
                fontSize="7"
                fontWeight="700"
                fontFamily="system-ui, sans-serif"
              >
                PAS
              </text>
            </svg>
          </button>

          <button
            type="button"
            onClick={() =>
              onUpdateConfig((prev) => ({
                ...prev,
                uhCountByGrade: {
                  ...prev.uhCountByGrade,
                  [selectedGrade]: Math.min(
                    12,
                    (prev.uhCountByGrade?.[selectedGrade] ?? 3) + 1
                  ),
                },
              }))
            }
            disabled={(config.uhCountByGrade?.[selectedGrade] ?? 3) >= 12}
            title={`Tambah kolom nilai UH (Kelas ${selectedGrade})`}
            aria-label="Tambah kolom nilai UH"
            className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-slate-300 bg-white text-slate-700 transition-colors hover:bg-blue-50 hover:text-blue-700 disabled:cursor-not-allowed disabled:opacity-40 shrink-0"
          >
            <Plus className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={handleQuickExport}
            disabled={filteredRows.length === 0}
            title="Ekspor Excel"
            aria-label="Ekspor Excel"
            className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-slate-300 bg-white text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 shrink-0"
          >
            <Download className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Main Spreadsheet Data Grid */}
      <div
        className={`overflow-hidden rounded-lg border border-slate-200 bg-white ${
          gradeClasses.length > 0 && filteredRows.length > 0
            ? 'w-fit max-w-full'
            : 'w-full'
        }`}
      >
        {gradeClasses.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
            <p className="text-sm font-semibold text-slate-800">
              Belum ada kelas untuk Tingkat Kelas {selectedGrade}
            </p>
            <p className="mt-1 max-w-md text-xs text-slate-500">
              Tambahkan kelas tingkat {selectedGrade} pada menu Manajemen Kelas untuk mulai mengelola nilai.
            </p>
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
            <p className="text-sm font-semibold text-slate-800">
              {gradeStudents.length === 0
                ? `Belum ada data murid di Kelas ${selectedGrade}`
                : 'Tidak ada murid yang cocok dengan filter'}
            </p>
            <p className="mt-1 max-w-md text-xs text-slate-500">
              Tambahkan murid baru secara manual atau impor daftar murid dari file Excel melalui menu Ekspor &amp; Impor.
            </p>
            <button
              type="button"
              onClick={onAddStudentClick}
              className="mt-4 inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-800"
            >
              <Plus className="h-3.5 w-3.5" />
              Tambah Murid
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-auto border-collapse text-left text-sm">
              <thead>
                {/* Row 1: Batas Atas (per Grade, directly above each assessment column) */}
                <tr className="border-b border-slate-200 bg-slate-50/90 text-[11px] text-slate-600">
                  <th
                    colSpan={leadingColCount}
                    className="px-3 py-1.5 text-right font-medium text-slate-500"
                  >
                    Batas Atas · Kelas {selectedGrade} (klik 2x nilai untuk ubah)
                  </th>
                  {cols.map((col) => {
                    const bounds = getGradeRegressionBounds(
                      config,
                      selectedGrade,
                      col.key
                    );
                    const isEditing =
                      editingBound?.colKey === col.key &&
                      editingBound?.field === 'upperBound';

                    return (
                      <th
                        key={`upper-${col.key}`}
                        onDoubleClick={() =>
                          startEditBound(col.key, 'upperBound', bounds.upperBound)
                        }
                        title="Klik 2x untuk mengubah Batas Atas"
                        className="cursor-pointer border-l border-slate-200/80 px-2.5 py-1.5 text-right font-mono font-semibold tabular-nums text-blue-800 transition-colors hover:bg-blue-50"
                      >
                        {isEditing ? (
                          <input
                            type="number"
                            min={0}
                            max={100}
                            step="0.5"
                            autoFocus
                            value={editingBoundValue}
                            onChange={(e) => setEditingBoundValue(e.target.value)}
                            onBlur={() => commitBound(col.key, 'upperBound')}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                commitBound(col.key, 'upperBound');
                              } else if (e.key === 'Escape') {
                                setEditingBound(null);
                              }
                            }}
                            className="no-spinner w-full rounded border border-blue-600 bg-white px-1.5 py-0.5 text-right font-mono text-xs text-slate-900 outline-none"
                          />
                        ) : (
                          <span className={bounds.enabled ? '' : 'text-slate-400 line-through'}>
                            {bounds.upperBound}
                          </span>
                        )}
                      </th>
                    );
                  })}
                  <th
                    colSpan={4}
                    className="border-l border-slate-200 bg-slate-50/90 px-3 py-1.5 text-left font-normal text-slate-400"
                  >
                    Rentang regresi berlaku untuk seluruh Kelas {selectedGrade}
                  </th>
                </tr>

                {/* Row 2: Batas Bawah (per Grade, directly above each assessment column) */}
                <tr className="border-b border-slate-200 bg-slate-50/90 text-[11px] text-slate-600">
                  <th
                    colSpan={leadingColCount}
                    className="px-3 py-1.5 text-right font-medium text-slate-500"
                  >
                    Batas Bawah · Kelas {selectedGrade} (klik 2x nilai untuk ubah)
                  </th>
                  {cols.map((col) => {
                    const bounds = getGradeRegressionBounds(
                      config,
                      selectedGrade,
                      col.key
                    );
                    const isEditing =
                      editingBound?.colKey === col.key &&
                      editingBound?.field === 'lowerBound';

                    return (
                      <th
                        key={`lower-${col.key}`}
                        onDoubleClick={() =>
                          startEditBound(col.key, 'lowerBound', bounds.lowerBound)
                        }
                        title="Klik 2x untuk mengubah Batas Bawah"
                        className="cursor-pointer border-l border-slate-200/80 px-2.5 py-1.5 text-right font-mono font-semibold tabular-nums text-slate-700 transition-colors hover:bg-blue-50"
                      >
                        {isEditing ? (
                          <input
                            type="number"
                            min={0}
                            max={100}
                            step="0.5"
                            autoFocus
                            value={editingBoundValue}
                            onChange={(e) => setEditingBoundValue(e.target.value)}
                            onBlur={() => commitBound(col.key, 'lowerBound')}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                commitBound(col.key, 'lowerBound');
                              } else if (e.key === 'Escape') {
                                setEditingBound(null);
                              }
                            }}
                            className="no-spinner w-full rounded border border-blue-600 bg-white px-1.5 py-0.5 text-right font-mono text-xs text-slate-900 outline-none"
                          />
                        ) : (
                          <span className={bounds.enabled ? '' : 'text-slate-400 line-through'}>
                            {bounds.lowerBound}
                          </span>
                        )}
                      </th>
                    );
                  })}
                  <th
                    colSpan={4}
                    className="border-l border-slate-200 bg-slate-50/90 px-3 py-1.5 text-left font-normal text-slate-400"
                  >
                    Klik 2x judul UH untuk ubah nama kolom
                  </th>
                </tr>

                {/* Row 3: Primary Column Titles (Kelas sits between NIS and Nama Murid) */}
                <tr className="border-b border-slate-200 bg-slate-100/70 text-xs font-semibold text-slate-700">
                  <th className="px-3 py-3 text-center whitespace-nowrap">No</th>
                  {showNisColumn && <th className="px-3 py-3 whitespace-nowrap">NIS</th>}
                  {showClassColumn && <th className="px-3 py-3 whitespace-nowrap">Kelas</th>}
                  <th className="px-3 py-3 whitespace-nowrap">Nama Murid</th>

                  {cols.map((col) => {
                    const isUh = col.type === 'UH';
                    const isEditingTitle = isUh && editingUhKey === col.key;

                    return (
                      <th
                        key={col.key}
                        onDoubleClick={() => {
                          if (isUh) {
                            startEditUhTitle(col.key, col.shortLabel);
                          }
                        }}
                        title={
                          isUh
                            ? 'Klik 2x untuk mengubah judul kolom UH'
                            : col.label
                        }
                        className={`border-l border-slate-200/80 px-2.5 py-3 text-right whitespace-nowrap ${
                          isUh ? 'cursor-pointer hover:bg-blue-50/70' : ''
                        }`}
                      >
                        {isEditingTitle ? (
                          <input
                            type="text"
                            size={8}
                            autoFocus
                            value={editingUhValue}
                            onChange={(e) => setEditingUhValue(e.target.value)}
                            onBlur={() => commitUhTitle(col.key)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                commitUhTitle(col.key);
                              } else if (e.key === 'Escape') {
                                setEditingUhKey(null);
                              }
                            }}
                            className="w-full rounded border border-blue-600 bg-white px-1.5 py-0.5 text-right text-xs font-semibold text-slate-900 outline-none"
                          />
                        ) : (
                          <div className="inline-flex items-center justify-end gap-1">
                            {isUh && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onDeleteUhColumn(selectedGrade, col.key);
                                }}
                                onDoubleClick={(e) => e.stopPropagation()}
                                title={`Hapus kolom ${col.shortLabel} beserta nilainya`}
                                aria-label={`Hapus kolom ${col.shortLabel}`}
                                className="rounded p-1 text-slate-400 transition-colors hover:bg-red-100 hover:text-red-600"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                            <span className="whitespace-nowrap">
                              {col.shortLabel}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setPasteTargetCol({
                                  key: col.key,
                                  label: col.shortLabel,
                                });
                              }}
                              onDoubleClick={(e) => e.stopPropagation()}
                              title={`Salin nilai ${col.shortLabel} dari Excel`}
                              aria-label={`Salin nilai ${col.shortLabel} dari Excel`}
                              className="rounded p-1 text-slate-400 transition-colors hover:bg-blue-100 hover:text-blue-700"
                            >
                              <FileSpreadsheet className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </th>
                    );
                  })}

                  <th className="border-l border-slate-200 bg-blue-50/70 px-3 py-3 text-right text-blue-900 whitespace-nowrap">
                    Nilai Akhir
                  </th>
                  <th className="bg-slate-100 px-2.5 py-3 text-right text-slate-700 whitespace-nowrap">
                    <div className="inline-flex items-center justify-end gap-1">
                      <span>Nilai Sebelumnya</span>
                      <button
                        type="button"
                        onClick={() =>
                          setPasteTargetCol({
                            key: 'NILAI_SEBELUMNYA',
                            label: 'Nilai Sebelumnya',
                          })
                        }
                        title="Salin Nilai Sebelumnya dari Excel"
                        aria-label="Salin Nilai Sebelumnya dari Excel"
                        className="rounded p-1 text-slate-400 transition-colors hover:bg-blue-100 hover:text-blue-700"
                      >
                        <FileSpreadsheet className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </th>
                  <th className="px-3 py-3 text-right whitespace-nowrap">Selisih</th>
                  <th className="px-3 py-3 whitespace-nowrap">Nilai Turun</th>
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-100">
                {filteredRows.map((row, idx) => {
                  const isPassed =
                    row.nilaiAkhir !== null && row.nilaiAkhir >= config.kkm;
                  const isMissing = row.nilaiAkhir === null;

                  return (
                    <tr
                      key={row.student.id}
                      className="transition-colors hover:bg-slate-50/80"
                    >
                      <td className="px-3 py-2.5 text-center font-mono text-xs tabular-nums text-slate-400 whitespace-nowrap">
                        {idx + 1}
                      </td>
                      {showNisColumn && (
                        <td className="px-3 py-2.5 font-mono text-xs tabular-nums text-slate-600 whitespace-nowrap">
                          {row.student.nis}
                        </td>
                      )}
                      {showClassColumn && (
                        <td className="px-3 py-2.5 text-xs font-medium text-slate-700 whitespace-nowrap">
                          {row.className}
                        </td>
                      )}
                      <td className="px-3 py-2.5 font-medium text-slate-900 whitespace-nowrap">
                        {row.student.name}
                      </td>

                      {cols.map((col) => {
                        const rawVal = row.rawScores[col.key];
                        const convVal = row.convertedScores[col.key];
                        const bounds = getGradeRegressionBounds(
                          config,
                          row.grade,
                          col.key
                        );

                        return (
                          <td
                            key={col.key}
                            className="border-l border-slate-100 px-2 py-2 text-right align-top whitespace-nowrap"
                          >
                            <ScoreCellInput
                              value={rawVal}
                              onChange={(val) =>
                                onUpdateScore(row.student.id, col.key, val)
                              }
                              ariaLabel={`Nilai ${col.shortLabel} untuk ${row.student.name}`}
                              className="w-full rounded border border-transparent bg-slate-50 px-2 py-1 text-right font-mono text-sm tabular-nums text-slate-900 outline-none transition-colors hover:border-slate-300 focus:border-blue-600 focus:bg-white"
                            />
                            {showConvertedSub &&
                              bounds.enabled &&
                              convVal !== null && (
                                <div className="mt-0.5 pr-1 font-mono text-[11px] tabular-nums text-blue-700">
                                  → {formatScore(convVal, 1)}
                                </div>
                              )}
                          </td>
                        );
                      })}

                      {/* Nilai Akhir */}
                      <td className="border-l border-slate-200 bg-blue-50/30 px-3 py-2.5 text-right align-middle whitespace-nowrap">
                        <span
                          className={`font-mono text-sm font-semibold tabular-nums ${
                            isMissing
                              ? 'text-slate-400'
                              : isPassed
                              ? 'text-blue-800'
                              : 'text-red-700'
                          }`}
                        >
                          {formatScore(
                            row.nilaiAkhir,
                            config.roundingMode && config.roundingMode !== 'none'
                              ? config.roundingDecimals ?? 0
                              : 1
                          )}
                        </span>
                      </td>

                      {/* Nilai Sebelumnya (editable like UH) */}
                      <td className="bg-slate-50/50 px-2 py-2 text-right align-middle whitespace-nowrap">
                        <ScoreCellInput
                          value={row.student.scores['NILAI_SEBELUMNYA'] ?? null}
                          onChange={(val) =>
                            onUpdateScore(row.student.id, 'NILAI_SEBELUMNYA', val)
                          }
                          ariaLabel={`Nilai Sebelumnya untuk ${row.student.name}`}
                          className="w-full rounded border border-transparent bg-white/80 px-2 py-1 text-right font-mono text-sm tabular-nums text-slate-700 outline-none transition-colors hover:border-slate-300 focus:border-blue-600 focus:bg-white"
                        />
                      </td>

                      {/* Selisih */}
                      <td className="px-3 py-2.5 text-right align-middle font-mono text-xs tabular-nums whitespace-nowrap">
                        {row.selisih === null ? (
                          <span className="text-slate-400">—</span>
                        ) : (
                          <span
                            className={
                              row.selisih > 0
                                ? 'text-emerald-700'
                                : row.selisih < 0
                                ? 'text-red-600'
                                : 'text-slate-500'
                            }
                          >
                            {row.selisih > 0
                              ? `+${formatScore(row.selisih, 1)}`
                              : formatScore(row.selisih, 1)}
                          </span>
                        )}
                      </td>

                      {/* Nilai Turun */}
                      <td className="px-3 py-2.5 align-middle whitespace-nowrap">
                        {row.selisih === null ? (
                          <span className="text-xs text-slate-400">Belum Lengkap</span>
                        ) : row.selisih >= -2 ? (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                            Aman
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-600">
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                            Perbaiki
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>

              {/* Statistical Summary Footer */}
              <tfoot>
                <tr className="border-t border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                  <td colSpan={leadingColCount} className="px-3 py-3 text-left">
                    Rata-rata Tampilan (Asli) &amp; Rentang Min–Maks
                  </td>
                  {cols.map((col) => {
                    const st = columnSummaries.rawStatsMap[col.key];
                    return (
                      <td
                        key={`raw-summary-${col.key}`}
                        className="border-l border-slate-200/80 px-2.5 py-3 text-right font-mono tabular-nums"
                      >
                        {st && st.count > 0 ? (
                          <div>
                            <div className="font-semibold text-slate-800">
                              {st.mean.toFixed(1)}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              {formatScore(st.min, 1)}–{formatScore(st.max, 1)}
                            </div>
                          </div>
                        ) : (
                          '—'
                        )}
                      </td>
                    );
                  })}
                  <td
                    rowSpan={2}
                    className="border-l border-slate-200 bg-blue-50/40 px-3 py-3 text-right align-middle font-mono tabular-nums"
                  >
                    {summaryStats.avgFinal !== null ? (
                      <div>
                        <div className="font-semibold text-blue-800">
                          {summaryStats.avgFinal.toFixed(1)}
                        </div>
                        <div className="text-[10px] text-blue-600/80">
                          {formatScore(
                            summaryStats.minFinal,
                            config.roundingMode && config.roundingMode !== 'none'
                              ? config.roundingDecimals ?? 0
                              : 1
                          )}–
                          {formatScore(
                            summaryStats.maxFinal,
                            config.roundingMode && config.roundingMode !== 'none'
                              ? config.roundingDecimals ?? 0
                              : 1
                          )}
                        </div>
                      </div>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  <td
                    rowSpan={2}
                    className="bg-slate-100/70 px-3 py-3 text-right align-middle font-mono tabular-nums"
                  >
                    {summaryStats.avgPrev !== null ? (
                      <div>
                        <div className="font-semibold text-slate-700">
                          {summaryStats.avgPrev.toFixed(1)}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {formatScore(summaryStats.minPrev, 1)}–
                          {formatScore(summaryStats.maxPrev, 1)}
                        </div>
                      </div>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  <td
                    colSpan={2}
                    rowSpan={2}
                    className="px-3 py-3 text-right align-middle text-xs text-slate-500 whitespace-nowrap"
                  >
                    {summaryStats.avgFinal !== null &&
                    summaryStats.avgPrev !== null
                      ? `Rata-rata selisih: ${
                          summaryStats.avgFinal - summaryStats.avgPrev >= 0
                            ? '+'
                            : ''
                        }${(summaryStats.avgFinal - summaryStats.avgPrev).toFixed(
                          1
                        )}`
                      : ''}
                  </td>
                </tr>

                <tr className="border-t border-slate-200/80 bg-blue-50/25 text-xs font-medium text-blue-900">
                  <td colSpan={leadingColCount} className="px-3 py-3 text-left">
                    Rata-rata Tampilan (Konversi) &amp; Rentang Min–Maks
                  </td>
                  {cols.map((col) => {
                    const st = columnSummaries.convertedStatsMap[col.key];
                    return (
                      <td
                        key={`conv-summary-${col.key}`}
                        className="border-l border-slate-200/80 px-2.5 py-3 text-right font-mono tabular-nums"
                      >
                        {st && st.count > 0 ? (
                          <div>
                            <div className="font-semibold text-blue-800">
                              {st.mean.toFixed(1)}
                            </div>
                            <div className="text-[10px] text-blue-600/80">
                              {formatScore(st.min, 1)}–{formatScore(st.max, 1)}
                            </div>
                          </div>
                        ) : (
                          '—'
                        )}
                      </td>
                    );
                  })}
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>

      <PasteColumnScoresModal
        isOpen={pasteTargetCol !== null}
        onClose={() => setPasteTargetCol(null)}
        columnKey={pasteTargetCol?.key ?? ''}
        columnLabel={pasteTargetCol?.label ?? ''}
        targetRows={filteredRows}
        onApplyScores={onBulkUpdateScores}
      />
    </div>
  );
};
