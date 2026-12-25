import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  ClipboardList,
  Lock,
  Search,
} from 'lucide-react';
import {
  AssessmentConfig,
  ClassRoom,
  GradeLevel,
  Student,
} from '../types/academic';
import { isGradeLocked } from '../services/firestoreSync';
import { getAssessmentColumns, GRADE_LEVELS } from '../utils/gradeMath';

interface BelumInputViewProps {
  classes: ClassRoom[];
  students: Student[];
  config: AssessmentConfig;
  onUpdateScore: (
    studentId: string,
    colKey: string,
    value: number | null
  ) => void;
  onOpenClassInGradebook: (cls: ClassRoom) => void;
  onOpenClassManagement?: () => void;
}

interface MissingField {
  key: string;
  label: string;
}

interface MissingStudentEntry {
  student: Student;
  missingFields: MissingField[];
}

interface ClassMissingGroup {
  cls: ClassRoom;
  totalStudents: number;
  entries: MissingStudentEntry[];
  totalEmptyCells: number;
}

interface QuickMissingScoreInputProps {
  label: string;
  ariaLabel: string;
  onCommit: (value: number) => void;
  disabled?: boolean;
}

const QuickMissingScoreInput: React.FC<QuickMissingScoreInputProps> = ({
  label,
  ariaLabel,
  onCommit,
  disabled = false,
}) => {
  const [draft, setDraft] = useState('');

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    let raw = e.target.value.replace(/,/g, '.').replace(/[^0-9.]/g, '');
    const firstDot = raw.indexOf('.');
    if (firstDot !== -1) {
      raw =
        raw.slice(0, firstDot + 1) +
        raw.slice(firstDot + 1).replace(/\./g, '');
    }
    setDraft(raw);
  };

  const commitIfValid = () => {
    const trimmed = draft.trim();
    if (!trimmed || trimmed === '.') {
      setDraft('');
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) {
      setDraft('');
      return;
    }
    const clamped = Math.max(0, Math.min(100, Math.round(parsed * 100) / 100));
    setDraft('');
    onCommit(clamped);
  };

  return (
    <label className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-[#F8FAFC] px-2 py-1 text-xs focus-within:border-brand-700 focus-within:bg-white focus-within:ring-2 focus-within:ring-brand-700/15">
      <span className="font-medium text-slate-600 whitespace-nowrap">
        {label}
      </span>
      <input
        type="text"
        inputMode="decimal"
        value={draft}
        onChange={handleChange}
        onBlur={commitIfValid}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.currentTarget.blur();
          } else if (e.key === 'Escape') {
            setDraft('');
            e.currentTarget.blur();
          }
        }}
        placeholder={disabled ? 'Terkunci' : '0–100'}
        aria-label={ariaLabel}
        disabled={disabled}
        className="w-14 bg-transparent text-right font-mono text-xs tabular-nums text-slate-900 outline-none placeholder:text-slate-300 disabled:cursor-not-allowed disabled:text-slate-400"
      />
    </label>
  );
};

export const BelumInputView: React.FC<BelumInputViewProps> = ({
  classes,
  students,
  config,
  onUpdateScore,
  onOpenClassInGradebook,
  onOpenClassManagement,
}) => {
  const [gradeFilter, setGradeFilter] = useState<'all' | GradeLevel>('all');
  const [classFilter, setClassFilter] = useState<string>('ALL');
  const [componentFilter, setComponentFilter] = useState<string>('ALL');
  const [includePrevScore, setIncludePrevScore] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState('');

  // Collect all selectable component keys across visible grades for component filter dropdown
  const availableFilterComponents = useMemo(() => {
    const gradesToCheck: GradeLevel[] =
      gradeFilter === 'all' ? GRADE_LEVELS : [gradeFilter];
    const seen = new Map<string, string>();
    for (const g of gradesToCheck) {
      for (const col of getAssessmentColumns(config, g)) {
        if (!seen.has(col.key)) {
          seen.set(col.key, col.shortLabel);
        }
      }
    }
    if (includePrevScore) {
      seen.set('NILAI_SEBELUMNYA', 'Nilai Sebelumnya');
    }
    return Array.from(seen.entries()).map(([key, label]) => ({ key, label }));
  }, [config, gradeFilter, includePrevScore]);

  const filteredClassesList = useMemo(() => {
    return classes
      .filter((c) => gradeFilter === 'all' || c.grade === gradeFilter)
      .slice()
      .sort((a, b) => {
        if (a.grade !== b.grade) return a.grade - b.grade;
        return a.name.localeCompare(b.name, 'id');
      });
  }, [classes, gradeFilter]);

  // Compute missing fields per student grouped by class
  const { groupsWithMissing, stats } = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const groups: ClassMissingGroup[] = [];
    let totalCheckedStudents = 0;
    let totalMissingStudents = 0;
    let totalEmptyCells = 0;

    for (const cls of filteredClassesList) {
      if (classFilter !== 'ALL' && cls.id !== classFilter) continue;

      const classStudents = students
        .filter((s) => s.classId === cls.id)
        .slice()
        .sort((a, b) => a.name.localeCompare(b.name, 'id'));

      totalCheckedStudents += classStudents.length;

      const gradeCols = getAssessmentColumns(config, cls.grade);
      const colsToCheck: MissingField[] = [
        ...gradeCols.map((c) => ({ key: c.key, label: c.shortLabel })),
        ...(includePrevScore
          ? [{ key: 'NILAI_SEBELUMNYA', label: 'Nilai Sebelumnya' }]
          : []),
      ];

      const entries: MissingStudentEntry[] = [];
      let classEmptyCells = 0;

      for (const student of classStudents) {
        if (
          query &&
          !student.name.toLowerCase().includes(query) &&
          !student.nis.toLowerCase().includes(query)
        ) {
          continue;
        }

        const missingFields: MissingField[] = [];
        for (const col of colsToCheck) {
          const val = student.scores[col.key];
          if (val === null || val === undefined || !Number.isFinite(val)) {
            missingFields.push(col);
          }
        }

        if (missingFields.length === 0) continue;

        if (
          componentFilter !== 'ALL' &&
          !missingFields.some((f) => f.key === componentFilter)
        ) {
          continue;
        }

        entries.push({ student, missingFields });
        classEmptyCells += missingFields.length;
      }

      if (entries.length > 0) {
        groups.push({
          cls,
          totalStudents: classStudents.length,
          entries,
          totalEmptyCells: classEmptyCells,
        });
        totalMissingStudents += entries.length;
        totalEmptyCells += classEmptyCells;
      }
    }

    return {
      groupsWithMissing: groups,
      stats: {
        checkedClasses:
          classFilter === 'ALL'
            ? filteredClassesList.length
            : filteredClassesList.some((c) => c.id === classFilter)
            ? 1
            : 0,
        classesWithMissing: groups.length,
        totalCheckedStudents,
        totalMissingStudents,
        totalEmptyCells,
      },
    };
  }, [
    filteredClassesList,
    classFilter,
    students,
    config,
    includePrevScore,
    searchQuery,
    componentFilter,
  ]);

  const handleGradeChange = (nextGrade: 'all' | GradeLevel) => {
    setGradeFilter(nextGrade);
    setClassFilter('ALL');
  };

  return (
    <div className="space-y-5">
      {/* Header & Contextual Summary Metadata */}
      <div className="border-b border-slate-200/80 pb-5">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Belum Input
        </h1>
        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <span className="tabular-nums">
            <strong className="font-semibold text-slate-700">
              {stats.classesWithMissing}
            </strong>{' '}
            dari {stats.checkedClasses} kelas memiliki nilai kosong
          </span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">
            <strong className="font-semibold text-amber-700">
              {stats.totalMissingStudents}
            </strong>{' '}
            murid belum lengkap (dari {stats.totalCheckedStudents} murid)
          </span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">
            <strong className="font-semibold text-slate-700">
              {stats.totalEmptyCells}
            </strong>{' '}
            bagian nilai masih kosong
          </span>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            {/* Grade Level Segmented Filter */}
            <div
              className="flex items-center gap-1 rounded-lg border border-slate-200/80 bg-[#F1F4F8] p-1"
              role="tablist"
              aria-label="Filter Tingkat Kelas"
            >
              <button
                type="button"
                role="tab"
                aria-selected={gradeFilter === 'all'}
                onClick={() => handleGradeChange('all')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  gradeFilter === 'all'
                    ? 'bg-white text-brand-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Semua Tingkat
              </button>
              {GRADE_LEVELS.map((g) => {
                const isActive = gradeFilter === g;
                return (
                  <button
                    key={g}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => handleGradeChange(g)}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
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

            {/* Class Filter */}
            <select
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              aria-label="Filter Kelas"
              className="rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-1.5 text-xs font-medium text-slate-700 outline-none transition-colors focus:border-brand-700 focus:bg-white focus:ring-2 focus:ring-brand-700/15"
            >
              <option value="ALL">Semua Kelas ({filteredClassesList.length})</option>
              {filteredClassesList.map((cls) => (
                <option key={cls.id} value={cls.id}>
                  {cls.name}
                </option>
              ))}
            </select>

            {/* Missing Component Filter */}
            <select
              value={componentFilter}
              onChange={(e) => setComponentFilter(e.target.value)}
              aria-label="Filter Bagian Nilai Kosong"
              className="rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-1.5 text-xs font-medium text-slate-700 outline-none transition-colors focus:border-brand-700 focus:bg-white focus:ring-2 focus:ring-brand-700/15"
            >
              <option value="ALL">Semua Bagian Nilai</option>
              {availableFilterComponents.map((comp) => (
                <option key={comp.key} value={comp.key}>
                  Kosong di {comp.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Toggle Nilai Sebelumnya */}
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-1.5 text-xs font-medium text-slate-700 select-none hover:border-slate-300">
              <input
                type="checkbox"
                checked={includePrevScore}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setIncludePrevScore(checked);
                  if (!checked && componentFilter === 'NILAI_SEBELUMNYA') {
                    setComponentFilter('ALL');
                  }
                }}
                className="h-3.5 w-3.5 rounded border-slate-300 accent-[#244673]"
              />
              <span>Cek Nilai Sebelumnya</span>
            </label>

            {/* Search Input */}
            <div className="relative min-w-[210px] flex-1 sm:flex-initial">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama atau NIS..."
                className="w-full rounded-lg border border-slate-200 bg-[#F8FAFC] py-1.5 pl-8.5 pr-3 text-xs text-slate-900 outline-none transition-colors focus:border-brand-700 focus:bg-white focus:ring-2 focus:ring-brand-700/15"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Main Content */}
      {classes.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200/80 bg-white px-6 py-14 text-center">
          <ClipboardList className="h-8 w-8 text-slate-300" />
          <p className="mt-3 text-sm font-semibold text-slate-800">
            Belum ada data kelas
          </p>
          <p className="mt-1 max-w-md text-xs text-slate-500">
            Tambahkan kelas dan daftar murid terlebih dahulu melalui menu Manajemen Kelas untuk memantau nilai yang belum diinput.
          </p>
          {onOpenClassManagement && (
            <button
              type="button"
              onClick={onOpenClassManagement}
              className="mt-4 rounded-lg bg-brand-700 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-brand-800 whitespace-nowrap shrink-0"
            >
              Buka Manajemen Kelas
            </button>
          )}
        </div>
      ) : groupsWithMissing.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200/80 bg-white px-6 py-14 text-center">
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
            <CheckCircle2 className="h-5 w-5" />
          </div>
          <p className="mt-3 text-sm font-semibold text-slate-800">
            {searchQuery.trim() || componentFilter !== 'ALL'
              ? 'Tidak ada murid dengan nilai kosong yang cocok dengan filter'
              : 'Semua nilai murid sudah terisi lengkap'}
          </p>
          <p className="mt-1 max-w-md text-xs text-slate-500">
            {searchQuery.trim() || componentFilter !== 'ALL'
              ? 'Ubah kata kunci pencarian atau pilih filter bagian nilai lainnya untuk memeriksa ulang.'
              : `Seluruh ${stats.totalCheckedStudents} murid pada ${stats.checkedClasses} kelas yang diperiksa tidak memiliki nilai yang masih kosong.`}
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {groupsWithMissing.map((group) => (
            <section
              key={group.cls.id}
              className="overflow-hidden rounded-xl border border-slate-200/90 bg-white"
            >
              {/* Class Header */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 bg-[#F7F9FB] px-5 py-3.5">
                <div>
                  <h2 className="text-base font-semibold tracking-tight text-slate-900">
                    {group.cls.name}
                  </h2>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span>Kelas {group.cls.grade}</span>
                    <span aria-hidden="true">·</span>
                    <span>{group.cls.subject}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-medium text-amber-700 tabular-nums">
                      {group.entries.length} dari {group.totalStudents} murid belum lengkap
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      {group.totalEmptyCells} nilai kosong
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onOpenClassInGradebook(group.cls)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-brand-700 transition-colors hover:border-brand-200 hover:bg-brand-50 whitespace-nowrap shrink-0"
                >
                  <span>Buka di Buku Nilai</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Missing Students Table */}
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-[#F1F4F8] text-xs font-semibold text-slate-700">
                      <th className="w-12 px-4 py-2.5 text-center whitespace-nowrap">
                        No
                      </th>
                      <th className="w-32 px-4 py-2.5 whitespace-nowrap">
                        NIS
                      </th>
                      <th className="min-w-[200px] px-4 py-2.5 whitespace-nowrap">
                        Nama Murid
                      </th>
                      <th className="min-w-[220px] px-4 py-2.5 whitespace-nowrap">
                        Kosong pada Bagian
                      </th>
                      <th className="min-w-[260px] px-4 py-2.5 whitespace-nowrap">
                        Input Cepat (Simpan Otomatis)
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {group.entries.map((entry, idx) => (
                      <tr
                        key={entry.student.id}
                        className="transition-colors hover:bg-[#F7FAFD]"
                      >
                        <td className="px-4 py-3 text-center font-mono text-xs tabular-nums text-slate-400">
                          {idx + 1}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-500 whitespace-nowrap">
                          {entry.student.nis}
                        </td>
                        <td className="px-4 py-3 font-medium text-slate-900">
                          {entry.student.name}
                        </td>
                        <td className="px-4 py-3 text-xs">
                          <div className="flex items-start gap-1.5 text-amber-800">
                            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                            <span className="font-medium leading-relaxed">
                              {entry.missingFields.map((f) => f.label).join(', ')}
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {isGradeLocked(config, group.cls.grade) ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700">
                                <Lock className="h-3 w-3" />
                                Nilai Kelas {group.cls.grade} terkunci
                              </span>
                            ) : (
                              entry.missingFields.map((field) => (
                                <QuickMissingScoreInput
                                  key={`${entry.student.id}-${field.key}`}
                                  label={field.label}
                                  ariaLabel={`Isi nilai ${field.label} untuk ${entry.student.name}`}
                                  onCommit={(val) =>
                                    onUpdateScore(entry.student.id, field.key, val)
                                  }
                                />
                              ))
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
};
