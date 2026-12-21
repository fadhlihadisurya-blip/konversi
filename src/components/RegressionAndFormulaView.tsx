import React, { useMemo } from 'react';
import { AlertCircle, CheckCircle2, RotateCcw } from 'lucide-react';
import {
  AssessmentConfig,
  ClassRoom,
  GradeLevel,
  RoundingMode,
  Student,
} from '../types/academic';
import {
  applyRounding,
  buildDefaultFormula,
  formatScore,
  getAssessmentColumns,
  getGradeFormula,
  getGradeRoundingDecimals,
  getGradeRoundingMode,
  GRADE_LEVELS,
  validateFormula,
} from '../utils/gradeMath';

interface RegressionAndFormulaViewProps {
  classes: ClassRoom[];
  students: Student[];
  config: AssessmentConfig;
  selectedGrade: GradeLevel;
  onSelectGrade: (grade: GradeLevel) => void;
  onUpdateConfig: (updater: (prev: AssessmentConfig) => AssessmentConfig) => void;
}

const ROUNDING_OPTIONS: Array<{
  mode: RoundingMode;
  label: string;
  description: string;
}> = [
  {
    mode: 'none',
    label: 'Tanpa Pembulatan',
    description: 'Menampilkan hasil formula apa adanya (hingga 2 desimal).',
  },
  {
    mode: 'ROUND',
    label: 'ROUND',
    description: 'Pembulatan ke angka terdekat (≥ 0.5 dibulatkan ke atas).',
  },
  {
    mode: 'ROUNDUP',
    label: 'ROUNDUP',
    description: 'Selalu dibulatkan ke atas selama ada sisa desimal.',
  },
  {
    mode: 'ROUNDDOWN',
    label: 'ROUNDDOWN',
    description: 'Selalu dibulatkan ke bawah dengan membuang sisa desimal.',
  },
];

export const RegressionAndFormulaView: React.FC<RegressionAndFormulaViewProps> = ({
  classes,
  students,
  config,
  selectedGrade,
  onSelectGrade,
  onUpdateConfig,
}) => {
  const cols = useMemo(
    () => getAssessmentColumns(config, selectedGrade),
    [config, selectedGrade]
  );
  const currentUhCount = config.uhCountByGrade?.[selectedGrade] ?? 3;
  const activeFormula = getGradeFormula(config, selectedGrade);
  const activeRoundingMode: RoundingMode = getGradeRoundingMode(
    config,
    selectedGrade
  );
  const activeRoundingDecimals = getGradeRoundingDecimals(
    config,
    selectedGrade
  );

  const updateGradeFormula = (nextFormula: string) => {
    onUpdateConfig((prev) => {
      const nextByGrade: Record<GradeLevel, string> = {
        10: getGradeFormula(prev, 10),
        11: getGradeFormula(prev, 11),
        12: getGradeFormula(prev, 12),
        [selectedGrade]: nextFormula,
      };
      return {
        ...prev,
        formula: nextByGrade[10],
        formulaByGrade: nextByGrade,
      };
    });
  };

  const updateGradeRoundingMode = (nextMode: RoundingMode) => {
    onUpdateConfig((prev) => {
      const nextByGrade: Record<GradeLevel, RoundingMode> = {
        10: getGradeRoundingMode(prev, 10),
        11: getGradeRoundingMode(prev, 11),
        12: getGradeRoundingMode(prev, 12),
        [selectedGrade]: nextMode,
      };
      return {
        ...prev,
        roundingMode: nextByGrade[10],
        roundingModeByGrade: nextByGrade,
      };
    });
  };

  const updateGradeRoundingDecimals = (nextDecimals: number) => {
    onUpdateConfig((prev) => {
      const nextByGrade: Record<GradeLevel, number> = {
        10: getGradeRoundingDecimals(prev, 10),
        11: getGradeRoundingDecimals(prev, 11),
        12: getGradeRoundingDecimals(prev, 12),
        [selectedGrade]: nextDecimals,
      };
      return {
        ...prev,
        roundingDecimals: nextByGrade[10],
        roundingDecimalsByGrade: nextByGrade,
      };
    });
  };

  const gradeClasses = useMemo(
    () => classes.filter((c) => c.grade === selectedGrade),
    [classes, selectedGrade]
  );

  const scopedStudents = useMemo(() => {
    const ids = new Set(gradeClasses.map((c) => c.id));
    return students.filter((s) => ids.has(s.classId));
  }, [gradeClasses, students]);

  const formulaValidation = useMemo(
    () => validateFormula(activeFormula, config, selectedGrade),
    [activeFormula, config, selectedGrade]
  );

  const insertTokenToFormula = (token: string) => {
    onUpdateConfig((prev) => {
      const current = getGradeFormula(prev, selectedGrade).trim();
      const separator =
        current === '' || /[+\-*/(,]$/.test(current) ? '' : ' + ';
      const nextByGrade: Record<GradeLevel, string> = {
        10: getGradeFormula(prev, 10),
        11: getGradeFormula(prev, 11),
        12: getGradeFormula(prev, 12),
        [selectedGrade]: `${current}${separator}${token}`,
      };
      return {
        ...prev,
        formula: nextByGrade[10],
        formulaByGrade: nextByGrade,
      };
    });
  };

  const wrapFormulaWithRounding = (fnName: 'ROUND' | 'ROUNDUP' | 'ROUNDDOWN') => {
    onUpdateConfig((prev) => {
      const inner = getGradeFormula(prev, selectedGrade)
        .trim()
        .replace(/^(ROUND|ROUNDUP|ROUNDDOWN)\((.*),\s*\d+\)$/i, '$2')
        .trim();
      const base = inner || buildDefaultFormula(prev, selectedGrade);
      const nextByGrade: Record<GradeLevel, string> = {
        10: getGradeFormula(prev, 10),
        11: getGradeFormula(prev, 11),
        12: getGradeFormula(prev, 12),
        [selectedGrade]: `${fnName}(${base}, ${activeRoundingDecimals})`,
      };
      return {
        ...prev,
        formula: nextByGrade[10],
        formulaByGrade: nextByGrade,
      };
    });
  };

  const formulaPresets = useMemo(() => {
    const list: { label: string; formula: string }[] = [];
    if (currentUhCount > 0 && config.hasPTS && config.hasPAS) {
      list.push({
        label: 'Standar (40% UH · 30% PTS · 30% PAS)',
        formula: '0.4 * RATA_UH + 0.3 * PTS + 0.3 * PAS',
      });
      list.push({
        label: 'Fokus Harian (50% UH · 25% PTS · 25% PAS)',
        formula: '0.5 * RATA_UH + 0.25 * PTS + 0.25 * PAS',
      });
      list.push({
        label: 'Fokus Ujian (30% UH · 30% PTS · 40% PAS)',
        formula: '0.3 * RATA_UH + 0.3 * PTS + 0.4 * PAS',
      });
    } else {
      list.push({
        label: 'Formula Otomatis Seimbang',
        formula: buildDefaultFormula(config, selectedGrade),
      });
    }
    return list;
  }, [config, currentUhCount, selectedGrade]);

  const roundingSamples = [84.14, 84.5, 84.86];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-slate-200/80 pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Formula Nilai Akhir
          </h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span>
              Tingkat Aktif:{' '}
              <strong className="font-semibold text-slate-700">
                Kelas {selectedGrade}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Mencakup kelas:{' '}
              {gradeClasses.length > 0
                ? gradeClasses.map((c) => c.name).join(', ')
                : 'Belum ada kelas'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{scopedStudents.length} Murid</span>
          </div>
        </div>

        {/* Grade Segmented Switcher */}
        <div
          className="flex items-center gap-1 rounded-lg border border-slate-200/80 bg-[#F1F4F8] p-1"
          role="tablist"
          aria-label="Pilih Tingkat Kelas"
        >
          {GRADE_LEVELS.map((g) => {
            const isActive = selectedGrade === g;
            return (
              <button
                key={g}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => onSelectGrade(g)}
                className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'bg-white text-brand-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Kelas {g}
              </button>
            );
          })}
        </div>
      </div>

      {/* Formula Nilai Akhir */}
      <section className="rounded-xl border border-slate-200/80 bg-white p-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Formula Nilai Akhir · Kelas {selectedGrade}
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Formula ini berlaku khusus untuk tingkat{' '}
              <strong className="text-slate-700">Kelas {selectedGrade}</strong>{' '}
              dan dihitung dari nilai hasil konversi ke kolom{' '}
              <strong className="text-slate-700">Nilai Akhir</strong>.
            </p>
          </div>
          <button
            type="button"
            onClick={() => updateGradeFormula(buildDefaultFormula(config, selectedGrade))}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Formula
          </button>
        </div>

        <div className="mt-4">
          <label
            htmlFor="formula-input"
            className="mb-1.5 block text-xs font-medium text-slate-700"
          >
            Ekspresi Matematika (mendukung +, -, *, /, (), %, serta ROUND, ROUNDUP, ROUNDDOWN)
          </label>
          <input
            id="formula-input"
            type="text"
            value={activeFormula}
            onChange={(e) => updateGradeFormula(e.target.value)}
            placeholder="Contoh: 0.4 * RATA_UH + 0.3 * PTS + 0.3 * PAS"
            className={`w-full rounded-lg border px-3.5 py-2.5 font-mono text-sm text-slate-900 outline-none transition-colors ${
              formulaValidation.valid
                ? 'border-slate-200 bg-[#F8FAFC] focus:border-brand-700 focus:bg-white focus:ring-2 focus:ring-brand-700/15'
                : 'border-red-300 bg-red-50 focus:border-red-600'
            }`}
          />

          <div className="mt-2 flex items-center gap-2 text-xs">
            {formulaValidation.valid ? (
              <span className="inline-flex items-center gap-1.5 text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                Formula valid dan aktif menghitung seluruh nilai Kelas {selectedGrade}.
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-red-700">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                {formulaValidation.error}
              </span>
            )}
          </div>
        </div>

        <div className="mt-5 border-t border-slate-100 pt-4">
          <p className="mb-2 text-xs font-medium text-slate-600">
            Klik variabel atau fungsi untuk menyisipkan ke formula:
          </p>
          <div className="flex flex-wrap gap-1.5">
            {currentUhCount > 0 && (
              <button
                type="button"
                onClick={() => insertTokenToFormula('RATA_UH')}
                className="rounded-md border border-brand-200 bg-brand-50 px-2.5 py-1 font-mono text-xs font-medium text-brand-800 transition-colors hover:bg-brand-100"
              >
                RATA_UH
              </button>
            )}
            {cols.map((col) => (
              <button
                key={col.key}
                type="button"
                onClick={() => insertTokenToFormula(col.key)}
                className="rounded-md border border-slate-200 bg-[#F8FAFC] px-2.5 py-1 font-mono text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-100"
              >
                {col.key}
              </button>
            ))}
            <button
              type="button"
              onClick={() => wrapFormulaWithRounding('ROUND')}
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1 font-mono text-xs font-medium text-slate-700 transition-colors hover:border-brand-600 hover:text-brand-700"
            >
              ROUND(...)
            </button>
            <button
              type="button"
              onClick={() => wrapFormulaWithRounding('ROUNDUP')}
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1 font-mono text-xs font-medium text-slate-700 transition-colors hover:border-brand-600 hover:text-brand-700"
            >
              ROUNDUP(...)
            </button>
            <button
              type="button"
              onClick={() => wrapFormulaWithRounding('ROUNDDOWN')}
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1 font-mono text-xs font-medium text-slate-700 transition-colors hover:border-brand-600 hover:text-brand-700"
            >
              ROUNDDOWN(...)
            </button>
          </div>
        </div>

        <div className="mt-4 border-t border-slate-100 pt-4">
          <p className="mb-2 text-xs font-medium text-slate-600">Preset Cepat:</p>
          <div className="flex flex-wrap gap-2">
            {formulaPresets.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => updateGradeFormula(preset.formula)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-brand-200 hover:bg-brand-50/50 hover:text-brand-800"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Menu Pembulatan Nilai Akhir */}
      <section className="rounded-xl border border-slate-200/80 bg-white p-6">
        <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Pembulatan Nilai Akhir · Kelas {selectedGrade}
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Pilih metode pembulatan otomatis khusus untuk{' '}
              <strong className="text-slate-700">Nilai Akhir Kelas {selectedGrade}</strong>{' '}
              pada Buku Nilai dan ekspor Excel.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-slate-600 whitespace-nowrap">
              Desimal:
            </span>
            <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200/80 bg-[#F1F4F8] p-1">
              {[
                { value: 0, label: '0 (Bulat)' },
                { value: 1, label: '1 Desimal' },
                { value: 2, label: '2 Desimal' },
              ].map((opt) => {
                const isSelected = activeRoundingDecimals === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={activeRoundingMode === 'none'}
                    onClick={() => updateGradeRoundingDecimals(opt.value)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 disabled:cursor-not-allowed disabled:opacity-45 ${
                      isSelected && activeRoundingMode !== 'none'
                        ? 'bg-white text-brand-700 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {ROUNDING_OPTIONS.map((opt) => {
            const isActive = activeRoundingMode === opt.mode;
            return (
              <button
                key={opt.mode}
                type="button"
                onClick={() => updateGradeRoundingMode(opt.mode)}
                aria-pressed={isActive}
                className={`flex flex-col items-start rounded-lg border p-4 text-left transition-colors ${
                  isActive
                    ? 'border-brand-600 bg-brand-50/70'
                    : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-[#F8FAFC]'
                }`}
              >
                <span
                  className={`font-mono text-sm font-semibold ${
                    isActive ? 'text-brand-800' : 'text-slate-900'
                  }`}
                >
                  {opt.label}
                </span>
                <span className="mt-1 text-xs leading-relaxed text-slate-500">
                  {opt.description}
                </span>
              </button>
            );
          })}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-4 rounded-lg border border-slate-200/80 bg-[#F8FAFC] px-4 py-3 text-xs text-slate-600">
          <span className="font-medium text-slate-700">Simulasi Hasil:</span>
          {roundingSamples.map((sample) => {
            const rounded = applyRounding(
              sample,
              activeRoundingMode,
              activeRoundingDecimals
            );
            const displayDecimals =
              activeRoundingMode === 'none' ? 2 : activeRoundingDecimals;
            return (
              <span key={sample} className="font-mono tabular-nums">
                {sample.toFixed(2)} →{' '}
                <strong className="text-brand-800">
                  {formatScore(rounded, displayDecimals)}
                </strong>
              </span>
            );
          })}
        </div>
      </section>
    </div>
  );
};
