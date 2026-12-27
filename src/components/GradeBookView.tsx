import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRightLeft,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  IdCard,
  Lightbulb,
  Lock,
  LockOpen,
  Plus,
  Redo2,
  RefreshCw,
  School,
  Search,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { ScoreCellInput } from './ScoreCellInput';
import { PasteColumnScoresModal } from './PasteColumnScoresModal';
import {
  AssessmentConfig,
  ClassGender,
  ClassRoom,
  ComputedStudentRow,
  GradeLevel,
  RegressionBounds,
  RegressionGenderScope,
  Student,
} from '../types/academic';
import {
  computeColumnStats,
  computeOptimalRegressionBounds,
  computeStudentRows,
  formatScore,
  getAssessmentColumns,
  getClassGender,
  getEffectiveStudentRegressionBounds,
  getGradeFormula,
  getGradeRegressionBounds,
  getGradeRegressionScope,
  getGradeRoundingDecimals,
  getGradeRoundingMode,
  GRADE_LEVELS,
} from '../utils/gradeMath';
import { isGradeLocked } from '../services/firestoreSync';
import { exportGradesToExcel } from '../utils/excelIO';

interface GradeBookViewProps {
  classes: ClassRoom[];
  students: Student[];
  computedRows: ComputedStudentRow[];
  config: AssessmentConfig;
  selectedGrade: GradeLevel;
  selectedClassIds: string[] | null; // null = semua kelas di tingkat aktif
  onSelectGrade: (grade: GradeLevel) => void;
  onChangeSelectedClassIds: (nextIds: string[] | null) => void;
  onUpdateConfig: (updater: (prev: AssessmentConfig) => AssessmentConfig) => void;
  onUpdateScore: (studentId: string, colKey: string, value: number | null) => void;
  onBulkUpdateScores: (
    colKey: string,
    updates: Array<{ studentId: string; value: number | null }>
  ) => void;
  onDeleteUhColumn: (grade: GradeLevel, colKey: string) => void;
  onAddStudentClick: () => void;
  canUndo: boolean;
  canRedo: boolean;
  undoCount: number;
  redoCount: number;
  onUndo: () => void;
  onRedo: () => void;
  scoresLocked?: boolean;
  lockPasswordConfigured?: boolean;
  onLockScores?: () => Promise<void>;
  onUnlockScores?: (password: string) => Promise<{ ok: boolean; error?: string }>;
  onOpenSettingsClick?: () => void;
  activeSubject?: string;
  previousPeriodLabel?: string | null;
  canReloadPreviousScores?: boolean;
  onReloadPreviousScores?: (
    studentIds: string[]
  ) => { updatedCount: number; matchedCount: number };
}

export const GradeBookView: React.FC<GradeBookViewProps> = ({
  classes,
  students,
  computedRows,
  config,
  selectedGrade,
  selectedClassIds,
  onSelectGrade,
  onChangeSelectedClassIds,
  onUpdateConfig,
  onUpdateScore,
  onBulkUpdateScores,
  onDeleteUhColumn,
  onAddStudentClick,
  canUndo,
  canRedo,
  undoCount,
  redoCount,
  onUndo,
  onRedo,
  scoresLocked = false,
  lockPasswordConfigured = false,
  onLockScores,
  onUnlockScores,
  onOpenSettingsClick,
  activeSubject = '',
  previousPeriodLabel = null,
  canReloadPreviousScores = false,
  onReloadPreviousScores,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterNeedsFix, setFilterNeedsFix] = useState(false);
  const [copiedFinalScores, setCopiedFinalScores] = useState(false);
  const [reloadPrevFeedback, setReloadPrevFeedback] = useState<{
    status: 'done' | 'empty';
    message: string;
  } | null>(null);
  const [showConvertedSub, setShowConvertedSub] = useState(true);
  const [showNisColumn, setShowNisColumn] = useState(true);
  const [showClassColumn, setShowClassColumn] = useState(true);
  const [pasteTargetCol, setPasteTargetCol] = useState<{
    key: string;
    label: string;
  } | null>(null);
  const [pendingDeleteUh, setPendingDeleteUh] = useState<{
    grade: GradeLevel;
    key: string;
    label: string;
  } | null>(null);
  const [showUnlockModal, setShowUnlockModal] = useState(false);
  const [unlockPassword, setUnlockPassword] = useState('');
  const [showUnlockPwText, setShowUnlockPwText] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [isTogglingLock, setIsTogglingLock] = useState(false);
  const [showNeedLockPwModal, setShowNeedLockPwModal] = useState(false);

  const activeScope = getGradeRegressionScope(config, selectedGrade);
  const [showRecommendModal, setShowRecommendModal] = useState(false);
  const [recommendScope, setRecommendScope] =
    useState<RegressionGenderScope>(activeScope);
  const [targetAvgInput, setTargetAvgInput] = useState('');
  const [targetMinInput, setTargetMinInput] = useState('');
  const [targetMaxInput, setTargetMaxInput] = useState('');
  const [exactMatchTarget, setExactMatchTarget] = useState(false);
  const [debouncedTargets, setDebouncedTargets] = useState<{
    targetAvg: number | null;
    targetMin: number | null;
    targetMax: number | null;
    exactMatch: boolean;
  }>({ targetAvg: null, targetMin: null, targetMax: null, exactMatch: false });

  const parseTargetScore = (raw: string): number | null => {
    const trimmed = raw.trim().replace(',', '.');
    if (!trimmed) return null;
    const n = Number(trimmed);
    if (!Number.isFinite(n)) return null;
    return Math.min(100, Math.max(0, n));
  };

  const parsedTargetAvg = parseTargetScore(targetAvgInput);
  const parsedTargetMin = parseTargetScore(targetMinInput);
  const parsedTargetMax = parseTargetScore(targetMaxInput);
  const hasAnyTargetInput =
    targetAvgInput.trim() !== '' ||
    targetMinInput.trim() !== '' ||
    targetMaxInput.trim() !== '';
  const isTargetPending =
    parsedTargetAvg !== debouncedTargets.targetAvg ||
    parsedTargetMin !== debouncedTargets.targetMin ||
    parsedTargetMax !== debouncedTargets.targetMax ||
    exactMatchTarget !== debouncedTargets.exactMatch;

  useEffect(() => {
    setTargetAvgInput('');
    setTargetMinInput('');
    setTargetMaxInput('');
    setExactMatchTarget(false);
    setFilterNeedsFix(false);
    setShowUnlockModal(false);
    setUnlockPassword('');
    setUnlockError(null);
    setDebouncedTargets({
      targetAvg: null,
      targetMin: null,
      targetMax: null,
      exactMatch: false,
    });
  }, [selectedGrade]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedTargets({
        targetAvg: parsedTargetAvg,
        targetMin: parsedTargetMin,
        targetMax: parsedTargetMax,
        exactMatch: exactMatchTarget,
      });
    }, 200);
    return () => window.clearTimeout(timer);
  }, [parsedTargetAvg, parsedTargetMin, parsedTargetMax, exactMatchTarget]);

  const targetValidationWarning = useMemo(() => {
    if (
      parsedTargetMin !== null &&
      parsedTargetMax !== null &&
      parsedTargetMin > parsedTargetMax
    ) {
      return 'Target Terendah tidak boleh lebih besar dari target Tertinggi.';
    }
    if (
      parsedTargetAvg !== null &&
      parsedTargetMin !== null &&
      parsedTargetAvg < parsedTargetMin
    ) {
      return 'Target Rata-rata sebaiknya tidak lebih kecil dari target Terendah.';
    }
    if (
      parsedTargetAvg !== null &&
      parsedTargetMax !== null &&
      parsedTargetAvg > parsedTargetMax
    ) {
      return 'Target Rata-rata sebaiknya tidak lebih besar dari target Tertinggi.';
    }
    return null;
  }, [parsedTargetAvg, parsedTargetMin, parsedTargetMax]);

  useEffect(() => {
    if (!copiedFinalScores) return;
    const timer = window.setTimeout(() => setCopiedFinalScores(false), 1800);
    return () => window.clearTimeout(timer);
  }, [copiedFinalScores]);

  useEffect(() => {
    if (!reloadPrevFeedback) return;
    const timer = window.setTimeout(() => setReloadPrevFeedback(null), 2600);
    return () => window.clearTimeout(timer);
  }, [reloadPrevFeedback]);

  useEffect(() => {
    if (
      !pendingDeleteUh &&
      !showRecommendModal &&
      !showUnlockModal &&
      !showNeedLockPwModal
    ) {
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (pendingDeleteUh) setPendingDeleteUh(null);
        if (showRecommendModal) setShowRecommendModal(false);
        if (showUnlockModal && !isTogglingLock) setShowUnlockModal(false);
        if (showNeedLockPwModal) setShowNeedLockPwModal(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    pendingDeleteUh,
    showRecommendModal,
    showUnlockModal,
    showNeedLockPwModal,
    isTogglingLock,
  ]);

  const handleLockButtonClick = async () => {
    if (isTogglingLock) return;
    if (scoresLocked) {
      setUnlockPassword('');
      setUnlockError(null);
      setShowUnlockPwText(false);
      setShowUnlockModal(true);
      return;
    }
    if (!lockPasswordConfigured) {
      setShowNeedLockPwModal(true);
      return;
    }
    if (!onLockScores) return;
    setIsTogglingLock(true);
    try {
      await onLockScores();
    } finally {
      setIsTogglingLock(false);
    }
  };

  const handleSubmitUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onUnlockScores) return;
    if (!unlockPassword) {
      setUnlockError('Masukkan password kunci terlebih dahulu.');
      return;
    }
    setUnlockError(null);
    setIsTogglingLock(true);
    try {
      const res = await onUnlockScores(unlockPassword);
      if (res.ok) {
        setUnlockPassword('');
        setShowUnlockModal(false);
      } else {
        setUnlockError(res.error || 'Password kunci salah.');
      }
    } finally {
      setIsTogglingLock(false);
    }
  };

  // Double-click inline editing state for UH column titles
  const [editingUhKey, setEditingUhKey] = useState<string | null>(null);
  const [editingUhValue, setEditingUhValue] = useState('');

  // Double-click inline editing state for Batas Atas / Batas Bawah
  const [editingBound, setEditingBound] = useState<{
    colKey: string;
    field: 'upperBound' | 'lowerBound';
  } | null>(null);
  const [editingBoundValue, setEditingBoundValue] = useState('');

  const classMap = useMemo(
    () => new Map(classes.map((c) => [c.id, c])),
    [classes]
  );

  const cols = useMemo(
    () => getAssessmentColumns(config, selectedGrade),
    [config, selectedGrade]
  );

  const activeGradeFormula = getGradeFormula(config, selectedGrade);
  const activeRoundingMode = getGradeRoundingMode(config, selectedGrade);
  const activeRoundingDecimals = getGradeRoundingDecimals(config, selectedGrade);
  const finalScoreDecimals =
    activeRoundingMode !== 'none' ? activeRoundingDecimals : 1;

  const gradeClasses = useMemo(
    () => classes.filter((c) => c.grade === selectedGrade),
    [classes, selectedGrade]
  );

  const gradeStudents = useMemo(() => {
    const ids = new Set(gradeClasses.map((c) => c.id));
    return students.filter((s) => ids.has(s.classId));
  }, [gradeClasses, students]);

  const activeClassIds = useMemo(() => {
    if (selectedClassIds === null) {
      return gradeClasses.map((c) => c.id);
    }
    const valid = new Set(gradeClasses.map((c) => c.id));
    return selectedClassIds.filter((id) => valid.has(id));
  }, [gradeClasses, selectedClassIds]);

  const isAllClassesSelected =
    gradeClasses.length > 0 &&
    (selectedClassIds === null ||
      activeClassIds.length === gradeClasses.length);

  const selectedClasses = useMemo(() => {
    const activeSet = new Set(activeClassIds);
    return gradeClasses.filter((c) => activeSet.has(c.id));
  }, [gradeClasses, activeClassIds]);

  const handleToggleAllClasses = () => {
    if (isAllClassesSelected) {
      onChangeSelectedClassIds([]);
    } else {
      onChangeSelectedClassIds(null);
    }
  };

  const handleToggleSingleClass = (classId: string) => {
    const nextSet = new Set(activeClassIds);
    if (nextSet.has(classId)) {
      nextSet.delete(classId);
    } else {
      nextSet.add(classId);
    }
    if (nextSet.size === gradeClasses.length && gradeClasses.length > 0) {
      onChangeSelectedClassIds(null);
    } else {
      onChangeSelectedClassIds(Array.from(nextSet));
    }
  };

  const needsFixCount = useMemo(
    () =>
      computedRows.filter((r) => r.selisih !== null && r.selisih < -2).length,
    [computedRows]
  );

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return computedRows.filter((r) => {
      if (filterNeedsFix && !(r.selisih !== null && r.selisih < -2)) {
        return false;
      }
      if (!q) return true;
      return (
        r.student.name.toLowerCase().includes(q) ||
        r.student.nis.toLowerCase().includes(q) ||
        r.className.toLowerCase().includes(q)
      );
    });
  }, [computedRows, searchQuery, filterNeedsFix]);

  const handleCopyFinalScores = async () => {
    const text = filteredRows
      .map((row) =>
        row.nilaiAkhir === null
          ? ''
          : formatScore(row.nilaiAkhir, finalScoreDecimals)
      )
      .join('\n');

    let ok = false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        ok = true;
      }
    } catch {
      ok = false;
    }

    if (!ok) {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      try {
        ok = document.execCommand('copy');
      } catch {
        ok = false;
      }
      document.body.removeChild(textarea);
    }

    if (ok) {
      setCopiedFinalScores(true);
    }
  };

  const handleReloadPreviousScoresClick = () => {
    if (!onReloadPreviousScores || scoresLocked || !canReloadPreviousScores) {
      return;
    }
    const targetIds = filteredRows.map((row) => row.student.id);
    if (targetIds.length === 0) return;
    const { updatedCount, matchedCount } = onReloadPreviousScores(targetIds);
    const subjectLabel = activeSubject ? ` (${activeSubject})` : '';
    const periodText = previousPeriodLabel ? `TA ${previousPeriodLabel}` : 'semester sebelumnya';
    if (matchedCount === 0) {
      setReloadPrevFeedback({
        status: 'empty',
        message: `Belum ada Nilai Akhir pada ${periodText}${subjectLabel} untuk murid yang ditampilkan.`,
      });
    } else if (updatedCount === 0) {
      setReloadPrevFeedback({
        status: 'done',
        message: `Nilai Sebelumnya (${matchedCount} murid) sudah sesuai dengan ${periodText}${subjectLabel}.`,
      });
    } else {
      setReloadPrevFeedback({
        status: 'done',
        message: `${updatedCount} Nilai Sebelumnya berhasil diambil dari ${periodText}${subjectLabel}.`,
      });
    }
  };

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

  const genderRawSummary = useMemo(() => {
    const classGenderMap = new Map<string, ClassGender | null>();
    for (const cls of gradeClasses) {
      classGenderMap.set(cls.id, getClassGender(cls));
    }

    const putraVals: number[] = [];
    const putriVals: number[] = [];

    for (const s of gradeStudents) {
      const g = classGenderMap.get(s.classId) ?? null;
      if (!g) continue;
      for (const col of cols) {
        const val = s.scores[col.key];
        if (typeof val === 'number' && Number.isFinite(val)) {
          if (g === 'Putra') {
            putraVals.push(val);
          } else {
            putriVals.push(val);
          }
        }
      }
    }

    const summarize = (vals: number[]) => {
      if (vals.length === 0) {
        return {
          avg: null as number | null,
          min: null as number | null,
          max: null as number | null,
        };
      }
      const sum = vals.reduce((acc, v) => acc + v, 0);
      return {
        avg: sum / vals.length,
        min: Math.min(...vals),
        max: Math.max(...vals),
      };
    };

    return {
      putra: summarize(putraVals),
      putri: summarize(putriVals),
    };
  }, [gradeClasses, gradeStudents, cols]);

  const gradeComputedRows = useMemo(
    () => computeStudentRows(gradeStudents, classes, students, config),
    [gradeStudents, classes, students, config]
  );

  const genderRaportSummary = useMemo(() => {
    const classGenderMap = new Map<string, ClassGender | null>();
    for (const cls of gradeClasses) {
      classGenderMap.set(cls.id, getClassGender(cls));
    }

    const putraVals: number[] = [];
    const putriVals: number[] = [];

    for (const row of gradeComputedRows) {
      const g = classGenderMap.get(row.student.classId) ?? null;
      if (!g) continue;
      if (row.nilaiAkhir !== null && Number.isFinite(row.nilaiAkhir)) {
        if (g === 'Putra') {
          putraVals.push(row.nilaiAkhir);
        } else {
          putriVals.push(row.nilaiAkhir);
        }
      }
    }

    const summarize = (vals: number[]) => {
      if (vals.length === 0) {
        return {
          avg: null as number | null,
          min: null as number | null,
          max: null as number | null,
        };
      }
      const sum = vals.reduce((acc, v) => acc + v, 0);
      return {
        avg: sum / vals.length,
        min: Math.min(...vals),
        max: Math.max(...vals),
      };
    };

    return {
      putra: summarize(putraVals),
      putri: summarize(putriVals),
    };
  }, [gradeClasses, gradeComputedRows]);

  const raportDecimals = finalScoreDecimals;

  const handleQuickExport = () => {
    const label = isAllClassesSelected
      ? `Kelas_${selectedGrade}_Semua`
      : selectedClasses.length === 1
      ? selectedClasses[0].name
      : selectedClasses.length > 1
      ? `Kelas_${selectedGrade}_${selectedClasses.map((c) => c.name).join('_')}`
      : `Kelas_${selectedGrade}`;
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

  const handleChangeRegressionScope = (nextScope: RegressionGenderScope) => {
    setEditingBound(null);
    onUpdateConfig((prev) => {
      const unifiedGradeMap = { ...(prev.regressionByGrade?.[selectedGrade] ?? {}) };
      const putraGradeMap = {
        ...(prev.regressionByGradePutra?.[selectedGrade] ?? unifiedGradeMap),
      };
      const putriGradeMap = {
        ...(prev.regressionByGradePutri?.[selectedGrade] ?? unifiedGradeMap),
      };
      const baseScopeMap = prev.regressionScopeByGrade ?? {
        10: 'all' as const,
        11: 'all' as const,
        12: 'all' as const,
      };

      if (nextScope === 'all') {
        return {
          ...prev,
          regressionScopeByGrade: {
            ...baseScopeMap,
            [selectedGrade]: 'all',
          },
          regressionByGrade: {
            ...prev.regressionByGrade,
            [selectedGrade]: { ...unifiedGradeMap },
          },
          regressionByGradePutra: {
            ...(prev.regressionByGradePutra ?? prev.regressionByGrade),
            [selectedGrade]: { ...unifiedGradeMap },
          },
          regressionByGradePutri: {
            ...(prev.regressionByGradePutri ?? prev.regressionByGrade),
            [selectedGrade]: { ...unifiedGradeMap },
          },
        };
      }

      return {
        ...prev,
        regressionScopeByGrade: {
          ...baseScopeMap,
          [selectedGrade]: nextScope,
        },
        regressionByGradePutra: {
          ...(prev.regressionByGradePutra ?? prev.regressionByGrade),
          [selectedGrade]: putraGradeMap,
        },
        regressionByGradePutri: {
          ...(prev.regressionByGradePutri ?? prev.regressionByGrade),
          [selectedGrade]: putriGradeMap,
        },
      };
    });
  };

  const commitBound = (colKey: string, field: 'upperBound' | 'lowerBound') => {
    const parsed = Number(editingBoundValue.replace(',', '.'));
    if (Number.isFinite(parsed)) {
      const clamped = Math.max(0, Math.min(100, Math.round(parsed * 10) / 10));
      onUpdateConfig((prev) => {
        const scope = getGradeRegressionScope(prev, selectedGrade);
        const currentBounds = getGradeRegressionBounds(
          prev,
          selectedGrade,
          colKey,
          scope
        );
        const updatedBounds: RegressionBounds = {
          ...currentBounds,
          enabled: true,
          [field]: clamped,
        };

        if (scope === 'Putra') {
          const currentPutra = {
            ...(prev.regressionByGradePutra?.[selectedGrade] ??
              prev.regressionByGrade?.[selectedGrade] ??
              {}),
          };
          return {
            ...prev,
            regressionByGradePutra: {
              ...(prev.regressionByGradePutra ?? prev.regressionByGrade),
              [selectedGrade]: {
                ...currentPutra,
                [colKey]: updatedBounds,
              },
            },
          };
        }

        if (scope === 'Putri') {
          const currentPutri = {
            ...(prev.regressionByGradePutri?.[selectedGrade] ??
              prev.regressionByGrade?.[selectedGrade] ??
              {}),
          };
          return {
            ...prev,
            regressionByGradePutri: {
              ...(prev.regressionByGradePutri ?? prev.regressionByGrade),
              [selectedGrade]: {
                ...currentPutri,
                [colKey]: updatedBounds,
              },
            },
          };
        }

        const syncedGradeMap: Record<string, RegressionBounds> = {
          ...(prev.regressionByGrade?.[selectedGrade] ?? {}),
          [colKey]: updatedBounds,
        };
        return {
          ...prev,
          regressionByGrade: {
            ...prev.regressionByGrade,
            [selectedGrade]: syncedGradeMap,
          },
          regressionByGradePutra: {
            ...(prev.regressionByGradePutra ?? prev.regressionByGrade),
            [selectedGrade]: { ...syncedGradeMap },
          },
          regressionByGradePutri: {
            ...(prev.regressionByGradePutri ?? prev.regressionByGrade),
            [selectedGrade]: { ...syncedGradeMap },
          },
        };
      });
    }
    setEditingBound(null);
  };

  const optimizationResult = useMemo(() => {
    if (!showRecommendModal) return null;
    return computeOptimalRegressionBounds(
      selectedGrade,
      recommendScope,
      classes,
      students,
      config,
      debouncedTargets
    );
  }, [
    showRecommendModal,
    selectedGrade,
    recommendScope,
    classes,
    students,
    config,
    debouncedTargets,
  ]);

  const handleApplyRecommendation = () => {
    if (!optimizationResult) return;
    onUpdateConfig((prev) => {
      const targetScope = optimizationResult.scope;
      const baseScopeMap = prev.regressionScopeByGrade ?? {
        10: 'all' as const,
        11: 'all' as const,
        12: 'all' as const,
      };
      const baseGradeMap = {
        ...(targetScope === 'Putra'
          ? prev.regressionByGradePutra?.[selectedGrade] ??
            prev.regressionByGrade?.[selectedGrade]
          : targetScope === 'Putri'
          ? prev.regressionByGradePutri?.[selectedGrade] ??
            prev.regressionByGrade?.[selectedGrade]
          : prev.regressionByGrade?.[selectedGrade]),
      };

      for (const colRec of optimizationResult.columns) {
        if (!colRec.enabled) continue;
        baseGradeMap[colRec.colKey] = {
          enabled: true,
          lowerBound: colRec.recommendedLower,
          upperBound: colRec.recommendedUpper,
        };
      }

      if (targetScope === 'Putra') {
        return {
          ...prev,
          regressionScopeByGrade: {
            ...baseScopeMap,
            [selectedGrade]: 'Putra',
          },
          regressionByGradePutra: {
            ...(prev.regressionByGradePutra ?? prev.regressionByGrade),
            [selectedGrade]: baseGradeMap,
          },
        };
      }

      if (targetScope === 'Putri') {
        return {
          ...prev,
          regressionScopeByGrade: {
            ...baseScopeMap,
            [selectedGrade]: 'Putri',
          },
          regressionByGradePutri: {
            ...(prev.regressionByGradePutri ?? prev.regressionByGrade),
            [selectedGrade]: baseGradeMap,
          },
        };
      }

      return {
        ...prev,
        regressionScopeByGrade: {
          ...baseScopeMap,
          [selectedGrade]: 'all',
        },
        regressionByGrade: {
          ...prev.regressionByGrade,
          [selectedGrade]: { ...baseGradeMap },
        },
        regressionByGradePutra: {
          ...(prev.regressionByGradePutra ?? prev.regressionByGrade),
          [selectedGrade]: { ...baseGradeMap },
        },
        regressionByGradePutri: {
          ...(prev.regressionByGradePutri ?? prev.regressionByGrade),
          [selectedGrade]: { ...baseGradeMap },
        },
      };
    });
    setShowRecommendModal(false);
  };

  // Calculate dynamic colSpan for the leading label in the Batas Atas / Batas Bawah header rows
  const leadingColCount = 1 + (showNisColumn ? 1 : 0) + (showClassColumn ? 1 : 0) + 1;

  return (
    <div className="space-y-5">
      {/* Page Title & Contextual Metadata */}
      <div className="border-b border-slate-200/80 pb-5">
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {activeSubject.trim() ? `BUKU NILAI ${activeSubject.trim()}` : 'BUKU NILAI'}
          </h1>
          <div className="flex items-center gap-1" role="group" aria-label="Riwayat dan kunci nilai">
            <button
              type="button"
              onClick={onUndo}
              disabled={!canUndo || scoresLocked}
              title={
                scoresLocked
                  ? `Perubahan nilai Kelas ${selectedGrade} sedang dikunci`
                  : canUndo
                  ? `Undo (${undoCount}/5) · Ctrl+Z`
                  : 'Tidak ada perubahan untuk dibatalkan'
              }
              aria-label="Undo perubahan terakhir"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:border-brand-200 hover:bg-brand-50 hover:text-brand-700 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-slate-200 disabled:hover:bg-white disabled:hover:text-slate-600 shrink-0"
            >
              <Undo2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onRedo}
              disabled={!canRedo || scoresLocked}
              title={
                scoresLocked
                  ? `Perubahan nilai Kelas ${selectedGrade} sedang dikunci`
                  : canRedo
                  ? `Redo (${redoCount}/5) · Ctrl+Y`
                  : 'Tidak ada perubahan untuk diulang'
              }
              aria-label="Redo perubahan terakhir"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:border-brand-200 hover:bg-brand-50 hover:text-brand-700 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-slate-200 disabled:hover:bg-white disabled:hover:text-slate-600 shrink-0"
            >
              <Redo2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleLockButtonClick}
              disabled={isTogglingLock}
              aria-pressed={scoresLocked}
              title={
                scoresLocked
                  ? `Perubahan nilai Kelas ${selectedGrade} terkunci · Klik untuk membuka`
                  : `Kunci perubahan nilai Kelas ${selectedGrade}`
              }
              aria-label={
                scoresLocked
                  ? `Buka kunci perubahan nilai Kelas ${selectedGrade}`
                  : `Kunci perubahan nilai Kelas ${selectedGrade}`
              }
              className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors disabled:cursor-not-allowed disabled:opacity-50 shrink-0 ${
                scoresLocked
                  ? 'border-amber-300 bg-amber-50 text-amber-700 hover:bg-amber-100'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-brand-200 hover:bg-brand-50 hover:text-brand-700'
              }`}
            >
              {scoresLocked ? (
                <Lock className="h-4 w-4" />
              ) : (
                <LockOpen className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>
        <p className="mt-1 text-sm font-semibold tracking-tight text-brand-700">
          TA {config.academicYear || '2026/2027'}{' '}
          {config.semester === 'Genap' ? 'Genap' : 'Ganjil'}
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <span>
            Grade:{' '}
            <strong className="font-semibold text-slate-700">
              Kelas {selectedGrade}
            </strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {isAllClassesSelected
              ? `Semua Kelas ${selectedGrade} (${gradeClasses.length} rombel)`
              : selectedClasses.length === 1
              ? selectedClasses[0].name
              : selectedClasses.length > 1
              ? `${selectedClasses.map((c) => c.name).join(', ')} (${selectedClasses.length} rombel)`
              : 'Belum ada rombel dipilih'}
          </span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">
            {filteredRows.length}/{gradeStudents.length} Murid ditampilkan
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono text-slate-600">
            Formula: {activeGradeFormula}
          </span>
          {activeRoundingMode !== 'none' && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-brand-700">
                Pembulatan: {activeRoundingMode} ({activeRoundingDecimals} desimal)
              </span>
            </>
          )}
        </div>

        <div className="mx-auto mt-5 max-w-3xl border-t border-slate-200/70 pt-4 text-center">
          <p
            dir="rtl"
            lang="ar"
            className="font-arabic text-[27px] font-medium leading-loose text-slate-800"
          >
            وَأَقِيمُوا۟ ٱلْوَزْنَ بِٱلْقِسْطِ وَلَا تُخْسِرُوا۟ ٱلْمِيزَانَ
          </p>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
            Tafsir, Qatada : Jangan melampaui batas, berlakulah adil lah wahai
            anak Adam, sebagaimana kamu ingin diperlakukan dengan adil.
            Sesungguhnya keadilan memperbaiki manusia.
          </p>
        </div>
      </div>

      {/* Unified Filter & Action Toolbar */}
      <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-3">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            {/* Grade Switcher (Kelas 10, Kelas 11, Kelas 12) */}
            <div
              className="flex items-center gap-1 rounded-lg border border-slate-200/80 bg-[#F1F4F8] p-1"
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
                const gradeIsLocked = isGradeLocked(config, g);
                return (
                  <button
                    key={g}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => onSelectGrade(g)}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      isActive
                        ? 'bg-white text-brand-700 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <span>
                      Kelas {g} ({countInGrade})
                    </span>
                    {gradeIsLocked && (
                      <Lock
                        className="h-3 w-3 text-amber-600 shrink-0"
                        aria-label={`Nilai Kelas ${g} terkunci`}
                      />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Search Input */}
            <div className="relative min-w-[210px] flex-1 sm:flex-initial">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama atau NIS..."
                className="w-full rounded-lg border border-slate-200 bg-[#F8FAFC] py-1.5 pl-8.5 pr-3 text-sm text-slate-900 outline-none transition-colors focus:border-brand-700 focus:bg-white focus:ring-2 focus:ring-brand-700/15"
              />
            </div>
          </div>

          {/* Grouped Compact Icon Controls */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setRecommendScope(activeScope);
                setShowRecommendModal(true);
              }}
              title="Rekomendasi Batas Atas & Bawah Terbaik"
              aria-label="Rekomendasi Batas Atas & Bawah Terbaik"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-amber-200 bg-amber-50/75 text-amber-600 transition-colors hover:border-amber-300 hover:bg-amber-100/80 hover:text-amber-700 shrink-0"
            >
              <Lightbulb className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => setShowNisColumn((v) => !v)}
              title={showNisColumn ? 'Sembunyikan Kolom NIS' : 'Tampilkan Kolom NIS'}
              aria-label={showNisColumn ? 'Sembunyikan Kolom NIS' : 'Tampilkan Kolom NIS'}
              aria-pressed={showNisColumn}
              className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors shrink-0 ${
                showNisColumn
                  ? 'border-brand-200 bg-brand-50 text-brand-700 hover:bg-brand-100'
                  : 'border-slate-200 bg-white text-slate-400 hover:bg-slate-50 hover:text-slate-600'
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
              className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors shrink-0 ${
                showClassColumn
                  ? 'border-brand-200 bg-brand-50 text-brand-700 hover:bg-brand-100'
                  : 'border-slate-200 bg-white text-slate-400 hover:bg-slate-50 hover:text-slate-600'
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
              className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors shrink-0 ${
                showConvertedSub
                  ? 'border-brand-200 bg-brand-50 text-brand-700 hover:bg-brand-100'
                  : 'border-slate-200 bg-white text-slate-400 hover:bg-slate-50 hover:text-slate-600'
              }`}
            >
              <ArrowRightLeft className="h-4 w-4" />
            </button>

            <span className="mx-1 h-4 w-px bg-slate-200" aria-hidden="true" />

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
              className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors shrink-0 ${
                config.hasPTS
                  ? 'border-brand-200 bg-brand-50 text-brand-700 hover:bg-brand-100'
                  : 'border-slate-200 bg-white text-slate-400 hover:bg-slate-50 hover:text-slate-600'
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
              className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors shrink-0 ${
                config.hasPAS
                  ? 'border-brand-200 bg-brand-50 text-brand-700 hover:bg-brand-100'
                  : 'border-slate-200 bg-white text-slate-400 hover:bg-slate-50 hover:text-slate-600'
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

            <span className="mx-1 h-4 w-px bg-slate-200" aria-hidden="true" />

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
              disabled={
                scoresLocked || (config.uhCountByGrade?.[selectedGrade] ?? 3) >= 12
              }
              title={
                scoresLocked
                  ? `Perubahan nilai Kelas ${selectedGrade} sedang dikunci`
                  : `Tambah kolom nilai UH (Kelas ${selectedGrade})`
              }
              aria-label="Tambah kolom nilai UH"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:border-brand-200 hover:bg-brand-50 hover:text-brand-700 disabled:cursor-not-allowed disabled:opacity-40 shrink-0"
            >
              <Plus className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={handleQuickExport}
              disabled={filteredRows.length === 0}
              title="Ekspor Excel"
              aria-label="Ekspor Excel"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-45 shrink-0"
            >
              <Download className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Rombel Checklist */}
        {gradeClasses.length > 0 && (
          <div
            className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2.5"
            role="group"
            aria-label="Filter Rombel"
          >
            <span className="mr-1 text-xs font-medium text-slate-500">
              Rombel:
            </span>
            <label
              className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors select-none ${
                isAllClassesSelected
                  ? 'border-brand-200 bg-brand-50 text-brand-800'
                  : 'border-slate-200 bg-[#F8FAFC] text-slate-600 hover:border-slate-300 hover:text-slate-900'
              }`}
            >
              <input
                type="checkbox"
                checked={isAllClassesSelected}
                onChange={handleToggleAllClasses}
                className="h-3.5 w-3.5 rounded border-slate-300 accent-[#244673]"
              />
              <span>
                Semua Kelas {selectedGrade} ({gradeStudents.length})
              </span>
            </label>

            {gradeClasses.map((cls) => {
              const count = students.filter((s) => s.classId === cls.id).length;
              const checked = activeClassIds.includes(cls.id);
              return (
                <label
                  key={cls.id}
                  className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors select-none ${
                    checked
                      ? 'border-brand-200 bg-brand-50/70 text-brand-800'
                      : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => handleToggleSingleClass(cls.id)}
                    className="h-3.5 w-3.5 rounded border-slate-300 accent-[#244673]"
                  />
                  <span>
                    {cls.name} ({count})
                  </span>
                </label>
              );
            })}
          </div>
        )}
      </div>

      {/* Main Spreadsheet Data Grid */}
      <div
        className={`overflow-hidden rounded-xl border border-slate-200/90 bg-white ${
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
        ) : selectedClasses.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
            <p className="text-sm font-semibold text-slate-800">
              Belum ada rombel dipilih
            </p>
            <p className="mt-1 max-w-md text-xs text-slate-500">
              Centang minimal satu rombel pada checklist di atas untuk menampilkan daftar nilai murid.
            </p>
            <button
              type="button"
              onClick={() => onChangeSelectedClassIds(null)}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-brand-800"
            >
              Tampilkan Semua Kelas {selectedGrade}
            </button>
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
            <p className="text-sm font-semibold text-slate-800">
              {gradeStudents.length === 0
                ? `Belum ada data murid di Kelas ${selectedGrade}`
                : filterNeedsFix
                ? 'Tidak ada nilai yang perlu perbaikan'
                : 'Tidak ada murid yang cocok dengan filter'}
            </p>
            <p className="mt-1 max-w-md text-xs text-slate-500">
              {filterNeedsFix
                ? 'Semua nilai yang sudah lengkap memiliki selisih aman (>= -2).'
                : 'Tambahkan murid baru secara manual atau tempel daftar murid sekaligus melalui menu Manajemen Kelas.'}
            </p>
            {filterNeedsFix ? (
              <button
                type="button"
                onClick={() => setFilterNeedsFix(false)}
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-brand-800"
              >
                Tampilkan Semua Murid
              </button>
            ) : (
              <button
                type="button"
                onClick={onAddStudentClick}
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-brand-800"
              >
                <Plus className="h-3.5 w-3.5" />
                Tambah Murid
              </button>
            )}
          </div>
        ) : (
          <>
            {reloadPrevFeedback && (
              <div
                role="status"
                aria-live="polite"
                className={`flex items-center justify-between gap-2 border-b px-4 py-2 text-xs font-medium ${
                  reloadPrevFeedback.status === 'done'
                    ? 'border-emerald-200/80 bg-emerald-50/90 text-emerald-800'
                    : 'border-amber-200/80 bg-amber-50/90 text-amber-800'
                }`}
              >
                <span>{reloadPrevFeedback.message}</span>
                <button
                  type="button"
                  onClick={() => setReloadPrevFeedback(null)}
                  aria-label="Tutup pemberitahuan"
                  className="rounded p-0.5 opacity-70 transition-opacity hover:opacity-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
            <div className="overflow-x-auto">
            <table className="w-auto border-collapse text-left text-sm">
              <thead>
                {/* Row 1, 2 & 3: Asli (Putra/Putri Average/MIN/MAX) + Radio Semua/Putra/Putri + Batas Atas & Batas Bawah + RAPORT */}
                <tr className="border-b border-slate-200/80 bg-[#F7F9FB] text-[11px] text-slate-600">
                  <th
                    colSpan={leadingColCount}
                    rowSpan={3}
                    className="border-b border-slate-200/80 bg-[#F7F9FB] p-0 align-stretch font-normal"
                  >
                    <table className="h-full w-full border-collapse text-[11px]">
                      <tbody>
                        <tr className="border-b border-slate-200/80">
                          <th
                            rowSpan={4}
                            className="w-14 border-r border-slate-200/80 px-2 py-1.5 text-center align-middle font-semibold text-slate-700"
                          >
                            Asli
                          </th>
                          <th className="border-r border-slate-200/80 px-2.5 py-1 text-left font-medium text-slate-500" />
                          <th className="border-r border-slate-200/80 px-2.5 py-1 text-center font-semibold tracking-wide text-slate-700">
                            PUTRA
                          </th>
                          <th className="px-2.5 py-1 text-center font-semibold tracking-wide text-slate-700">
                            PUTRI
                          </th>
                        </tr>
                        <tr className="border-b border-slate-200/80">
                          <th className="border-r border-slate-200/80 px-2.5 py-1 text-left font-medium text-slate-600">
                            Average
                          </th>
                          <td className="border-r border-slate-200/80 px-2.5 py-1 text-right font-mono font-semibold tabular-nums text-brand-800">
                            {genderRawSummary.putra.avg !== null
                              ? genderRawSummary.putra.avg.toFixed(1)
                              : '—'}
                          </td>
                          <td className="px-2.5 py-1 text-right font-mono font-semibold tabular-nums text-brand-800">
                            {genderRawSummary.putri.avg !== null
                              ? genderRawSummary.putri.avg.toFixed(1)
                              : '—'}
                          </td>
                        </tr>
                        <tr className="border-b border-slate-200/80">
                          <th className="border-r border-slate-200/80 px-2.5 py-1 text-left font-medium text-slate-600">
                            MIN
                          </th>
                          <td className="border-r border-slate-200/80 px-2.5 py-1 text-right font-mono font-semibold tabular-nums text-slate-700">
                            {formatScore(genderRawSummary.putra.min, 1)}
                          </td>
                          <td className="px-2.5 py-1 text-right font-mono font-semibold tabular-nums text-slate-700">
                            {formatScore(genderRawSummary.putri.min, 1)}
                          </td>
                        </tr>
                        <tr>
                          <th className="border-r border-slate-200/80 px-2.5 py-1 text-left font-medium text-slate-600">
                            MAX
                          </th>
                          <td className="border-r border-slate-200/80 px-2.5 py-1 text-right font-mono font-semibold tabular-nums text-slate-700">
                            {formatScore(genderRawSummary.putra.max, 1)}
                          </td>
                          <td className="px-2.5 py-1 text-right font-mono font-semibold tabular-nums text-slate-700">
                            {formatScore(genderRawSummary.putri.max, 1)}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </th>
                  <th
                    colSpan={Math.max(1, cols.length)}
                    className="border-b border-l border-slate-200/80 bg-[#F7F9FB] px-2.5 py-1.5 text-center font-normal"
                  >
                    <div
                      className="flex flex-wrap items-center justify-center gap-3 text-[11px] font-medium text-slate-700"
                      role="radiogroup"
                      aria-label={`Pilih target batas atas dan bawah Kelas ${selectedGrade}`}
                    >
                      {(
                        [
                          { value: 'all', label: 'Semua' },
                          { value: 'Putra', label: 'Putra' },
                          { value: 'Putri', label: 'Putri' },
                        ] as const
                      ).map((opt) => {
                        const checked = activeScope === opt.value;
                        return (
                          <label
                            key={opt.value}
                            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-0.5 transition-colors select-none ${
                              checked
                                ? 'bg-brand-50 font-semibold text-brand-800'
                                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                            }`}
                          >
                            <input
                              type="radio"
                              name={`regression-scope-${selectedGrade}`}
                              value={opt.value}
                              checked={checked}
                              onChange={() => handleChangeRegressionScope(opt.value)}
                              className="h-3 w-3 accent-[#244673]"
                            />
                            <span>{opt.label}</span>
                          </label>
                        );
                      })}
                    </div>
                  </th>
                  <th
                    colSpan={4}
                    rowSpan={3}
                    className="border-b border-l border-slate-200/80 bg-[#F7F9FB] p-0 align-stretch font-normal"
                  >
                    <table className="h-full w-full border-collapse text-[11px]">
                      <tbody>
                        <tr className="border-b border-slate-200/80">
                          <th
                            rowSpan={4}
                            className="w-20 border-r border-slate-200/80 bg-brand-50/45 px-2.5 py-1.5 text-center align-middle font-semibold tracking-wide text-brand-900"
                          >
                            RAPORT
                          </th>
                          <th className="border-r border-slate-200/80 px-2.5 py-1 text-left font-medium text-slate-500" />
                          <th className="border-r border-slate-200/80 px-2.5 py-1 text-center font-semibold tracking-wide text-slate-700">
                            PUTRA
                          </th>
                          <th className="px-2.5 py-1 text-center font-semibold tracking-wide text-slate-700">
                            PUTRI
                          </th>
                        </tr>
                        <tr className="border-b border-slate-200/80">
                          <th className="border-r border-slate-200/80 px-2.5 py-1 text-left font-medium text-slate-600">
                            Average
                          </th>
                          <td className="border-r border-slate-200/80 px-2.5 py-1 text-right font-mono font-semibold tabular-nums text-brand-800">
                            {genderRaportSummary.putra.avg !== null
                              ? genderRaportSummary.putra.avg.toFixed(1)
                              : '—'}
                          </td>
                          <td className="px-2.5 py-1 text-right font-mono font-semibold tabular-nums text-brand-800">
                            {genderRaportSummary.putri.avg !== null
                              ? genderRaportSummary.putri.avg.toFixed(1)
                              : '—'}
                          </td>
                        </tr>
                        <tr className="border-b border-slate-200/80">
                          <th className="border-r border-slate-200/80 px-2.5 py-1 text-left font-medium text-slate-600">
                            MIN
                          </th>
                          <td className="border-r border-slate-200/80 px-2.5 py-1 text-right font-mono font-semibold tabular-nums text-slate-700">
                            {formatScore(genderRaportSummary.putra.min, raportDecimals)}
                          </td>
                          <td className="px-2.5 py-1 text-right font-mono font-semibold tabular-nums text-slate-700">
                            {formatScore(genderRaportSummary.putri.min, raportDecimals)}
                          </td>
                        </tr>
                        <tr>
                          <th className="border-r border-slate-200/80 px-2.5 py-1 text-left font-medium text-slate-600">
                            MAX
                          </th>
                          <td className="border-r border-slate-200/80 px-2.5 py-1 text-right font-mono font-semibold tabular-nums text-slate-700">
                            {formatScore(genderRaportSummary.putra.max, raportDecimals)}
                          </td>
                          <td className="px-2.5 py-1 text-right font-mono font-semibold tabular-nums text-slate-700">
                            {formatScore(genderRaportSummary.putri.max, raportDecimals)}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </th>
                </tr>

                {/* Row 2: Batas Atas */}
                <tr className="border-b border-slate-200/80 bg-[#F7F9FB] text-[11px] text-slate-600">
                  {cols.map((col) => {
                    const bounds = getGradeRegressionBounds(
                      config,
                      selectedGrade,
                      col.key,
                      activeScope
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
                        title={`Klik 2x untuk mengubah Batas Atas (${activeScope === 'all' ? 'Semua' : activeScope})`}
                        className="cursor-pointer border-l border-slate-200/70 px-2.5 py-1.5 text-right align-middle font-mono font-semibold tabular-nums text-brand-700 transition-colors hover:bg-brand-50"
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
                            className="no-spinner w-full rounded border border-brand-700 bg-white px-1.5 py-0.5 text-right font-mono text-xs text-slate-900 outline-none"
                          />
                        ) : (
                          <span className={bounds.enabled ? '' : 'text-slate-400 line-through'}>
                            {bounds.upperBound}
                          </span>
                        )}
                      </th>
                    );
                  })}
                </tr>

                {/* Row 3: Batas Bawah (per Grade & Scope, directly above each assessment column) */}
                <tr className="border-b border-slate-200/80 bg-[#F7F9FB] text-[11px] text-slate-600">
                  {cols.map((col) => {
                    const bounds = getGradeRegressionBounds(
                      config,
                      selectedGrade,
                      col.key,
                      activeScope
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
                        title={`Klik 2x untuk mengubah Batas Bawah (${activeScope === 'all' ? 'Semua' : activeScope})`}
                        className="cursor-pointer border-l border-slate-200/70 px-2.5 py-1.5 text-right align-middle font-mono font-semibold tabular-nums text-slate-700 transition-colors hover:bg-brand-50"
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
                            className="no-spinner w-full rounded border border-brand-700 bg-white px-1.5 py-0.5 text-right font-mono text-xs text-slate-900 outline-none"
                          />
                        ) : (
                          <span className={bounds.enabled ? '' : 'text-slate-400 line-through'}>
                            {bounds.lowerBound}
                          </span>
                        )}
                      </th>
                    );
                  })}
                </tr>

                {/* Row 3: Primary Column Titles (Kelas sits between NIS and Nama Murid) */}
                <tr className="border-b border-slate-200 bg-[#F1F4F8] text-xs font-semibold text-slate-700">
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
                        className={`border-l border-slate-200/70 px-2.5 py-3 text-right whitespace-nowrap ${
                          isUh ? 'cursor-pointer hover:bg-brand-50/80' : ''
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
                            className="w-full rounded border border-brand-700 bg-white px-1.5 py-0.5 text-right text-xs font-semibold text-slate-900 outline-none"
                          />
                        ) : (
                          <div className="inline-flex items-center justify-end gap-1">
                            {isUh && (
                              <button
                                type="button"
                                disabled={scoresLocked}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setPendingDeleteUh({
                                    grade: selectedGrade,
                                    key: col.key,
                                    label: col.shortLabel,
                                  });
                                }}
                                onDoubleClick={(e) => e.stopPropagation()}
                                title={
                                  scoresLocked
                                    ? `Perubahan nilai Kelas ${selectedGrade} sedang dikunci`
                                    : `Hapus kolom ${col.shortLabel} beserta nilainya`
                                }
                                aria-label={`Hapus kolom ${col.shortLabel}`}
                                className="rounded p-1 text-slate-400 transition-colors hover:bg-red-100 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:text-slate-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                            <span className="whitespace-nowrap">
                              {col.shortLabel}
                            </span>
                            <button
                              type="button"
                              disabled={scoresLocked}
                              onClick={(e) => {
                                e.stopPropagation();
                                setPasteTargetCol({
                                  key: col.key,
                                  label: col.shortLabel,
                                });
                              }}
                              onDoubleClick={(e) => e.stopPropagation()}
                              title={
                                scoresLocked
                                  ? `Perubahan nilai Kelas ${selectedGrade} sedang dikunci`
                                  : `Salin nilai ${col.shortLabel} dari Excel`
                              }
                              aria-label={`Salin nilai ${col.shortLabel} dari Excel`}
                              className="rounded p-1 text-slate-400 transition-colors hover:bg-brand-100 hover:text-brand-700 disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:text-slate-400"
                            >
                              <FileSpreadsheet className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </th>
                    );
                  })}

                  <th className="border-l border-slate-200 bg-brand-50 px-3 py-3 text-right text-brand-900 whitespace-nowrap">
                    <div className="inline-flex items-center justify-end gap-1">
                      <span>Nilai Akhir</span>
                      <button
                        type="button"
                        onClick={handleCopyFinalScores}
                        title={
                          copiedFinalScores
                            ? 'Nilai Akhir tersalin'
                            : 'Salin semua Nilai Akhir'
                        }
                        aria-label={
                          copiedFinalScores
                            ? 'Nilai Akhir tersalin'
                            : 'Salin semua Nilai Akhir'
                        }
                        className={`rounded p-1 transition-colors ${
                          copiedFinalScores
                            ? 'bg-emerald-100 text-emerald-700'
                            : 'text-brand-700/70 hover:bg-brand-100 hover:text-brand-800'
                        }`}
                      >
                        {copiedFinalScores ? (
                          <Check className="h-3.5 w-3.5" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  </th>
                  <th className="bg-[#F1F4F8] px-2.5 py-3 text-right text-slate-700 whitespace-nowrap">
                    <div className="inline-flex items-center justify-end gap-1">
                      {onReloadPreviousScores && (
                        <button
                          type="button"
                          disabled={
                            scoresLocked ||
                            !canReloadPreviousScores ||
                            filteredRows.length === 0
                          }
                          onClick={handleReloadPreviousScoresClick}
                          title={
                            scoresLocked
                              ? `Perubahan nilai Kelas ${selectedGrade} sedang dikunci`
                              : !previousPeriodLabel
                              ? 'Tidak ada semester sebelumnya'
                              : !canReloadPreviousScores
                              ? `Belum ada data ${activeSubject || 'mapel'} pada TA ${previousPeriodLabel}`
                              : reloadPrevFeedback?.message ??
                                `Ambil Nilai Akhir dari TA ${previousPeriodLabel}${activeSubject ? ` (${activeSubject})` : ''}`
                          }
                          aria-label="Ambil Nilai Sebelumnya dari Nilai Akhir semester sebelumnya"
                          className={`rounded p-1 transition-colors disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:text-slate-400 ${
                            reloadPrevFeedback?.status === 'done'
                              ? 'bg-emerald-100 text-emerald-700'
                              : reloadPrevFeedback?.status === 'empty'
                              ? 'bg-amber-100 text-amber-700'
                              : 'text-slate-500 hover:bg-brand-100 hover:text-brand-700'
                          }`}
                        >
                          {reloadPrevFeedback?.status === 'done' ? (
                            <Check className="h-3.5 w-3.5" />
                          ) : (
                            <RefreshCw className="h-3.5 w-3.5" />
                          )}
                        </button>
                      )}
                      <span>Nilai Sebelumnya</span>
                      <button
                        type="button"
                        disabled={scoresLocked}
                        onClick={() =>
                          setPasteTargetCol({
                            key: 'NILAI_SEBELUMNYA',
                            label: 'Nilai Sebelumnya',
                          })
                        }
                        title={
                          scoresLocked
                            ? `Perubahan nilai Kelas ${selectedGrade} sedang dikunci`
                            : 'Salin Nilai Sebelumnya dari Excel'
                        }
                        aria-label="Salin Nilai Sebelumnya dari Excel"
                        className="rounded p-1 text-slate-400 transition-colors hover:bg-brand-100 hover:text-brand-700 disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:text-slate-400"
                      >
                        <FileSpreadsheet className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </th>
                  <th className="px-3 py-3 text-right whitespace-nowrap">Selisih</th>
                  <th className="px-3 py-3 whitespace-nowrap">
                    <div className="inline-flex items-center gap-1.5">
                      <span>Nilai Turun</span>
                      <button
                        type="button"
                        onClick={() => setFilterNeedsFix((prev) => !prev)}
                        aria-pressed={filterNeedsFix}
                        aria-label={
                          filterNeedsFix
                            ? 'Tampilkan semua nilai'
                            : 'Filter nilai yang perlu perbaikan'
                        }
                        title={
                          filterNeedsFix
                            ? `Menampilkan ${needsFixCount} murid perlu perbaikan · Klik untuk tampilkan semua`
                            : needsFixCount > 0
                            ? `Filter nilai perlu perbaikan (${needsFixCount} murid)`
                            : 'Filter nilai perlu perbaikan (0 murid)'
                        }
                        className={`inline-flex h-5 w-5 items-center justify-center rounded-md border transition-colors ${
                          filterNeedsFix
                            ? 'border-red-600 bg-red-600 text-white shadow-xs hover:bg-red-700'
                            : needsFixCount > 0
                            ? 'border-red-200 bg-red-50 text-red-600 hover:border-red-300 hover:bg-red-100'
                            : 'border-slate-200 bg-white text-slate-400 hover:border-slate-300 hover:text-slate-600'
                        }`}
                      >
                        <AlertCircle className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </th>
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
                      className="transition-colors hover:bg-[#F7FAFD]"
                    >
                      <td className="px-3 py-2.5 text-center font-mono text-xs tabular-nums text-slate-400 whitespace-nowrap">
                        {idx + 1}
                      </td>
                      {showNisColumn && (
                        <td className="px-3 py-2.5 font-mono text-xs tabular-nums text-slate-500 whitespace-nowrap">
                          {row.student.nis}
                        </td>
                      )}
                      {showClassColumn && (
                        <td className="px-3 py-2.5 text-xs font-medium text-slate-600 whitespace-nowrap">
                          {row.className}
                        </td>
                      )}
                      <td className="px-3 py-2.5 font-medium text-slate-900 whitespace-nowrap">
                        {row.student.name}
                      </td>

                      {cols.map((col) => {
                        const rawVal = row.rawScores[col.key];
                        const convVal = row.convertedScores[col.key];
                        const bounds = getEffectiveStudentRegressionBounds(
                          config,
                          row.grade,
                          col.key,
                          classMap.get(row.student.classId)
                        );

                        return (
                          <td
                            key={col.key}
                            className="border-l border-slate-100 px-2 py-2 text-right align-top whitespace-nowrap"
                          >
                            <ScoreCellInput
                              value={rawVal}
                              disabled={scoresLocked}
                              onChange={(val) =>
                                onUpdateScore(row.student.id, col.key, val)
                              }
                              ariaLabel={`Nilai ${col.shortLabel} untuk ${row.student.name}`}
                              className="w-full rounded-md border border-transparent bg-[#F8FAFC] px-2 py-1 text-right font-mono text-sm tabular-nums text-slate-900 outline-none transition-colors hover:border-slate-300 focus:border-brand-700 focus:bg-white focus:ring-2 focus:ring-brand-700/10 disabled:cursor-not-allowed disabled:bg-slate-100/70 disabled:text-slate-500 disabled:hover:border-transparent"
                            />
                            {showConvertedSub &&
                              bounds.enabled &&
                              convVal !== null && (
                                <div className="mt-0.5 pr-1 font-mono text-[11px] tabular-nums text-brand-700">
                                  → {formatScore(convVal, 1)}
                                </div>
                              )}
                          </td>
                        );
                      })}

                      {/* Nilai Akhir */}
                      <td className="border-l border-slate-200/80 bg-brand-50/45 px-3 py-2.5 text-right align-middle whitespace-nowrap">
                        <span
                          className={`font-mono text-sm font-semibold tabular-nums ${
                            isMissing
                              ? 'text-slate-400'
                              : isPassed
                              ? 'text-brand-800'
                              : 'text-red-700'
                          }`}
                        >
                          {formatScore(row.nilaiAkhir, finalScoreDecimals)}
                        </span>
                      </td>

                      {/* Nilai Sebelumnya (editable like UH) */}
                      <td className="bg-[#F8FAFC]/80 px-2 py-2 text-right align-middle whitespace-nowrap">
                        <ScoreCellInput
                          value={row.student.scores['NILAI_SEBELUMNYA'] ?? null}
                          disabled={scoresLocked}
                          onChange={(val) =>
                            onUpdateScore(row.student.id, 'NILAI_SEBELUMNYA', val)
                          }
                          ariaLabel={`Nilai Sebelumnya untuk ${row.student.name}`}
                          className="w-full rounded-md border border-transparent bg-white/90 px-2 py-1 text-right font-mono text-sm tabular-nums text-slate-700 outline-none transition-colors hover:border-slate-300 focus:border-brand-700 focus:bg-white focus:ring-2 focus:ring-brand-700/10 disabled:cursor-not-allowed disabled:bg-slate-100/70 disabled:text-slate-500 disabled:hover:border-transparent"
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
                <tr className="border-t border-slate-200 bg-[#F7F9FB] text-xs font-medium text-slate-600">
                  <td colSpan={leadingColCount} className="px-3 py-3 text-left">
                    Rata-rata Tampilan (Asli) &amp; Rentang Min–Maks
                  </td>
                  {cols.map((col) => {
                    const st = columnSummaries.rawStatsMap[col.key];
                    return (
                      <td
                        key={`raw-summary-${col.key}`}
                        className="border-l border-slate-200/70 px-2.5 py-3 text-right font-mono tabular-nums"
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
                    className="border-l border-slate-200/80 bg-brand-50/55 px-3 py-3 text-right align-middle font-mono tabular-nums"
                  >
                    {summaryStats.avgFinal !== null ? (
                      <div>
                        <div className="font-semibold text-brand-800">
                          {summaryStats.avgFinal.toFixed(1)}
                        </div>
                        <div className="text-[10px] text-brand-600">
                          {formatScore(summaryStats.minFinal, finalScoreDecimals)}–
                          {formatScore(summaryStats.maxFinal, finalScoreDecimals)}
                        </div>
                      </div>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  <td
                    rowSpan={2}
                    className="bg-[#F1F4F8] px-3 py-3 text-right align-middle font-mono tabular-nums"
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

                <tr className="border-t border-slate-200/70 bg-brand-50/35 text-xs font-medium text-brand-900">
                  <td colSpan={leadingColCount} className="px-3 py-3 text-left">
                    Rata-rata Tampilan (Konversi) &amp; Rentang Min–Maks
                  </td>
                  {cols.map((col) => {
                    const st = columnSummaries.convertedStatsMap[col.key];
                    return (
                      <td
                        key={`conv-summary-${col.key}`}
                        className="border-l border-slate-200/70 px-2.5 py-3 text-right font-mono tabular-nums"
                      >
                        {st && st.count > 0 ? (
                          <div>
                            <div className="font-semibold text-brand-800">
                              {st.mean.toFixed(1)}
                            </div>
                            <div className="text-[10px] text-brand-600">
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
          </>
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

      {pendingDeleteUh && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-uh-confirm-title"
          onClick={() => setPendingDeleteUh(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200/90 bg-white shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-200/80 px-6 py-4">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-red-50 text-red-600">
                  <AlertTriangle className="h-4 w-4" />
                </div>
                <div>
                  <h2
                    id="delete-uh-confirm-title"
                    className="text-base font-semibold tracking-tight text-slate-900"
                  >
                    Konfirmasi Hapus Kolom {pendingDeleteUh.label}
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Kelas {pendingDeleteUh.grade}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPendingDeleteUh(null)}
                className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
                aria-label="Tutup dialog"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="px-6 py-5">
              <p className="text-sm font-semibold text-slate-900">
                Yakin nih mau hapus nilai ini ???
              </p>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
                Kolom <strong className="text-slate-700">{pendingDeleteUh.label}</strong> beserta seluruh nilai murid pada kolom tersebut di Kelas {pendingDeleteUh.grade} akan dihapus permanen.
              </p>
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-slate-200/80 px-6 py-4">
              <button
                type="button"
                onClick={() => setPendingDeleteUh(null)}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteUhColumn(pendingDeleteUh.grade, pendingDeleteUh.key);
                  setPendingDeleteUh(null);
                }}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-red-700 whitespace-nowrap shrink-0"
              >
                Ya, Hapus
              </button>
            </div>
          </div>
        </div>
      )}

      {showRecommendModal && optimizationResult && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="recommend-bounds-title"
          onClick={() => setShowRecommendModal(false)}
        >
          <div
            className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-200/80 px-6 py-4">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
                  <Lightbulb className="h-4 w-4" />
                </div>
                <div>
                  <h2
                    id="recommend-bounds-title"
                    className="text-base font-semibold tracking-tight text-slate-900"
                  >
                    Rekomendasi Batas Atas &amp; Bawah Terbaik · Kelas {selectedGrade}
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Mencari batas tiap kolom agar selisih raport paling mendekati 0 dengan batas turun maksimal -2.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowRecommendModal(false)}
                className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
                aria-label="Tutup rekomendasi"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 overflow-y-auto px-6 py-5">
              {/* Target scope switcher & final score targets */}
              <div className="rounded-xl border border-slate-200/80 bg-[#F7F9FB] px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs font-medium text-slate-600">
                    Target Optimasi:
                  </span>
                  <div
                    className="flex flex-wrap items-center gap-2 sm:gap-3"
                    role="radiogroup"
                    aria-label="Target scope rekomendasi"
                  >
                    {(
                      [
                        { value: 'all', label: 'Semua (Putra & Putri disamakan)' },
                        { value: 'Putra', label: 'Putra saja' },
                        { value: 'Putri', label: 'Putri saja' },
                      ] as const
                    ).map((opt) => (
                      <label
                        key={opt.value}
                        className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium transition-colors select-none ${
                          recommendScope === opt.value
                            ? 'bg-white text-brand-800 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <input
                          type="radio"
                          name="recommend-scope-modal"
                          value={opt.value}
                          checked={recommendScope === opt.value}
                          onChange={() => setRecommendScope(opt.value)}
                          className="h-3.5 w-3.5 accent-[#244673]"
                        />
                        <span>{opt.label}</span>
                      </label>
                    ))}
                  </div>
                </div>

                <div className="mt-3 border-t border-slate-200/80 pt-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-medium text-slate-600">
                        Target Nilai Akhir (opsional)
                      </span>
                      {isTargetPending && (
                        <span className="text-[10px] text-slate-400">
                          Menghitung...
                        </span>
                      )}
                    </div>
                    {(hasAnyTargetInput || exactMatchTarget) && (
                      <button
                        type="button"
                        onClick={() => {
                          setTargetAvgInput('');
                          setTargetMinInput('');
                          setTargetMaxInput('');
                          setExactMatchTarget(false);
                        }}
                        className="text-[11px] font-medium text-brand-700 transition-colors hover:text-brand-800 hover:underline whitespace-nowrap shrink-0"
                      >
                        Reset Target
                      </button>
                    )}
                  </div>

                  <div className="mt-2 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    <label className="block">
                      <span className="mb-1 block text-[11px] font-medium text-slate-500">
                        Rata-rata
                      </span>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={targetAvgInput}
                        onChange={(e) => setTargetAvgInput(e.target.value)}
                        placeholder={
                          optimizationResult.currentSummary.avgFinal !== null
                            ? `Saat ini: ${optimizationResult.currentSummary.avgFinal.toFixed(1)}`
                            : '0–100'
                        }
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs tabular-nums text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-brand-600 focus:ring-2 focus:ring-brand-600/15 focus:outline-none"
                      />
                    </label>

                    <label className="block">
                      <span className="mb-1 block text-[11px] font-medium text-slate-500">
                        Terendah
                      </span>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={targetMinInput}
                        onChange={(e) => setTargetMinInput(e.target.value)}
                        placeholder={
                          optimizationResult.currentSummary.minFinal !== null
                            ? `Saat ini: ${optimizationResult.currentSummary.minFinal.toFixed(1)}`
                            : '0–100'
                        }
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs tabular-nums text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-brand-600 focus:ring-2 focus:ring-brand-600/15 focus:outline-none"
                      />
                    </label>

                    <label className="block">
                      <span className="mb-1 block text-[11px] font-medium text-slate-500">
                        Tertinggi
                      </span>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={targetMaxInput}
                        onChange={(e) => setTargetMaxInput(e.target.value)}
                        placeholder={
                          optimizationResult.currentSummary.maxFinal !== null
                            ? `Saat ini: ${optimizationResult.currentSummary.maxFinal.toFixed(1)}`
                            : '0–100'
                        }
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs tabular-nums text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-brand-600 focus:ring-2 focus:ring-brand-600/15 focus:outline-none"
                      />
                    </label>
                  </div>

                  <label className="mt-2.5 flex cursor-pointer items-start gap-2 select-none">
                    <input
                      type="checkbox"
                      checked={exactMatchTarget}
                      onChange={(e) => setExactMatchTarget(e.target.checked)}
                      className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 accent-[#244673]"
                    />
                    <span className="text-[11px] leading-snug text-slate-600">
                      <span className="font-semibold text-slate-800">Harus sesuai</span>{' '}
                      <span className="text-slate-500">
                        — tentukan batas bawah &amp; atas tiap kolom agar nilai akhir sama persis dengan target yang diisi.
                      </span>
                    </span>
                  </label>

                  {exactMatchTarget && !hasAnyTargetInput && (
                    <p className="mt-1.5 text-[11px] text-slate-500">
                      Isi minimal satu kolom target (Rata-rata, Terendah, atau Tertinggi) untuk mengaktifkan pencocokan persis.
                    </p>
                  )}

                  {targetValidationWarning && (
                    <p className="mt-2 text-[11px] font-medium text-amber-700">
                      {targetValidationWarning}
                    </p>
                  )}
                </div>
              </div>

              {/* Before / After Projection Summary */}
              {!optimizationResult.usedFallback && (
                <div className="space-y-3">
                  {optimizationResult.recommendedSummary.finalEvaluatedCount > 0 && (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-3">
                        <div className="text-[11px] font-medium text-slate-500">
                          Nilai Akhir · Rata-rata
                        </div>
                        <div className="mt-1 flex items-baseline gap-2 font-mono tabular-nums">
                          <span className="text-xs text-slate-400 line-through">
                            {optimizationResult.currentSummary.avgFinal?.toFixed(2) ?? '—'}
                          </span>
                          <span className="text-base font-bold text-brand-700">
                            {optimizationResult.recommendedSummary.avgFinal?.toFixed(2) ?? '—'}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[10px] text-slate-400">
                          {debouncedTargets.targetAvg !== null
                            ? `Target: ${debouncedTargets.targetAvg}`
                            : `Dari ${optimizationResult.recommendedSummary.finalEvaluatedCount} murid`}
                        </div>
                      </div>

                      <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-3">
                        <div className="text-[11px] font-medium text-slate-500">
                          Nilai Akhir · Terendah
                        </div>
                        <div className="mt-1 flex items-baseline gap-2 font-mono tabular-nums">
                          <span className="text-xs text-slate-400 line-through">
                            {optimizationResult.currentSummary.minFinal?.toFixed(
                              optimizationResult.exactMatchRequested ? 2 : 1
                            ) ?? '—'}
                          </span>
                          <span className="text-base font-bold text-brand-700">
                            {optimizationResult.recommendedSummary.minFinal?.toFixed(
                              optimizationResult.exactMatchRequested ? 2 : 1
                            ) ?? '—'}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[10px] text-slate-400">
                          {debouncedTargets.targetMin !== null
                            ? `Target: ${debouncedTargets.targetMin}`
                            : 'Batas bawah hasil konversi'}
                        </div>
                      </div>

                      <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-3">
                        <div className="text-[11px] font-medium text-slate-500">
                          Nilai Akhir · Tertinggi
                        </div>
                        <div className="mt-1 flex items-baseline gap-2 font-mono tabular-nums">
                          <span className="text-xs text-slate-400 line-through">
                            {optimizationResult.currentSummary.maxFinal?.toFixed(
                              optimizationResult.exactMatchRequested ? 2 : 1
                            ) ?? '—'}
                          </span>
                          <span className="text-base font-bold text-brand-700">
                            {optimizationResult.recommendedSummary.maxFinal?.toFixed(
                              optimizationResult.exactMatchRequested ? 2 : 1
                            ) ?? '—'}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[10px] text-slate-400">
                          {debouncedTargets.targetMax !== null
                            ? `Target: ${debouncedTargets.targetMax}`
                            : 'Batas atas hasil konversi'}
                        </div>
                      </div>
                    </div>
                  )}

                  {optimizationResult.recommendedSummary.evaluatedCount > 0 && (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-3">
                        <div className="text-[11px] font-medium text-slate-500">
                          Rata-rata |Selisih| ke 0
                        </div>
                        <div className="mt-1 flex items-baseline gap-2 font-mono tabular-nums">
                          <span className="text-xs text-slate-400 line-through">
                            {optimizationResult.currentSummary.meanAbsSelisih?.toFixed(2) ?? '—'}
                          </span>
                          <span className="text-base font-bold text-brand-700">
                            {optimizationResult.recommendedSummary.meanAbsSelisih?.toFixed(2) ?? '—'}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[10px] text-slate-400">
                          Rata-rata selisih:{' '}
                          {optimizationResult.recommendedSummary.avgSelisih !== null
                            ? `${optimizationResult.recommendedSummary.avgSelisih > 0 ? '+' : ''}${optimizationResult.recommendedSummary.avgSelisih.toFixed(2)}`
                            : '—'}
                        </div>
                      </div>

                      <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-3">
                        <div className="text-[11px] font-medium text-slate-500">
                          Selisih Terendah
                        </div>
                        <div className="mt-1 flex items-baseline gap-2 font-mono tabular-nums">
                          <span className="text-xs text-slate-400 line-through">
                            {optimizationResult.currentSummary.minSelisih !== null
                              ? optimizationResult.currentSummary.minSelisih.toFixed(1)
                              : '—'}
                          </span>
                          <span
                            className={`text-base font-bold ${
                              (optimizationResult.recommendedSummary.minSelisih ?? 0) >= -2
                                ? 'text-emerald-700'
                                : 'text-red-600'
                            }`}
                          >
                            {optimizationResult.recommendedSummary.minSelisih !== null
                              ? `${optimizationResult.recommendedSummary.minSelisih > 0 ? '+' : ''}${optimizationResult.recommendedSummary.minSelisih.toFixed(1)}`
                              : '—'}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[10px] text-slate-400">
                          Batas aman minimal: -2.0
                        </div>
                      </div>

                      <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-3">
                        <div className="text-[11px] font-medium text-slate-500">
                          Murid Turun &lt; -2
                        </div>
                        <div className="mt-1 flex items-baseline gap-2 font-mono tabular-nums">
                          <span className="text-xs text-slate-400 line-through">
                            {optimizationResult.currentSummary.violationCount}
                          </span>
                          <span
                            className={`text-base font-bold ${
                              optimizationResult.recommendedSummary.violationCount === 0
                                ? 'text-emerald-700'
                                : 'text-red-600'
                            }`}
                          >
                            {optimizationResult.recommendedSummary.violationCount} murid
                          </span>
                        </div>
                        <div className="mt-0.5 text-[10px] text-slate-400">
                          Dari {optimizationResult.recommendedSummary.evaluatedCount} murid terevaluasi
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              <p
                className={`rounded-lg border px-3.5 py-2.5 text-xs leading-relaxed ${
                  optimizationResult.exactMatchRequested
                    ? optimizationResult.exactMatchAchieved
                      ? 'border-emerald-200 bg-emerald-50/70 text-emerald-800'
                      : 'border-amber-200 bg-amber-50/70 text-amber-800'
                    : 'border-slate-200/80 bg-[#F8FAFC] text-slate-600'
                }`}
              >
                {optimizationResult.note}
              </p>

              {/* Per-column recommended bounds table */}
              <div className="overflow-hidden rounded-xl border border-slate-200/90">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-[#F1F4F8] text-[11px] font-semibold text-slate-700">
                      <th className="px-3.5 py-2.5">Kolom</th>
                      <th className="px-3.5 py-2.5 text-right">Asli (Min–Maks)</th>
                      <th className="px-3.5 py-2.5 text-right">Batas Saat Ini</th>
                      <th className="bg-brand-50/70 px-3.5 py-2.5 text-right text-brand-900">
                        Rekomendasi Bawah
                      </th>
                      <th className="bg-brand-50/70 px-3.5 py-2.5 text-right text-brand-900">
                        Rekomendasi Atas
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {optimizationResult.columns.map((colRec) => (
                      <tr key={colRec.colKey} className="hover:bg-[#F7FAFD]">
                        <td className="px-3.5 py-2.5 font-medium text-slate-900">
                          <div>{colRec.shortLabel}</div>
                          {!colRec.enabled && (
                            <span className="text-[10px] text-slate-400">
                              Regresi nonaktif
                            </span>
                          )}
                          {colRec.enabled && !colRec.usedInFormula && !optimizationResult.usedFallback && (
                            <span className="text-[10px] text-slate-400">
                              Tidak dipakai formula
                            </span>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-slate-500">
                          {colRec.stats.count > 0
                            ? `${formatScore(colRec.stats.min, 1)}–${formatScore(colRec.stats.max, 1)}`
                            : '—'}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-slate-500">
                          {colRec.currentLower} – {colRec.currentUpper}
                        </td>
                        <td className="bg-brand-50/35 px-3.5 py-2.5 text-right font-mono font-semibold tabular-nums text-slate-800">
                          {colRec.recommendedLower}
                        </td>
                        <td className="bg-brand-50/35 px-3.5 py-2.5 text-right font-mono font-semibold tabular-nums text-brand-700">
                          {colRec.recommendedUpper}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-slate-200/80 px-6 py-4">
              <button
                type="button"
                onClick={() => setShowRecommendModal(false)}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleApplyRecommendation}
                className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-brand-800 whitespace-nowrap shrink-0"
              >
                Terapkan Rekomendasi
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Buka Kunci Perubahan Nilai */}
      {showUnlockModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]"
          onClick={() => {
            if (!isTogglingLock) setShowUnlockModal(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="unlock-scores-title"
            className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Lock className="h-4 w-4 text-amber-600" />
                <h3
                  id="unlock-scores-title"
                  className="text-base font-semibold text-slate-900"
                >
                  Buka Kunci Nilai · Kelas {selectedGrade}
                </h3>
              </div>
              <button
                type="button"
                disabled={isTogglingLock}
                onClick={() => setShowUnlockModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Tutup dialog"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-500">
              Masukkan password kunci untuk membuka kembali perubahan nilai{' '}
              <span className="font-medium text-slate-700">
                Kelas {selectedGrade}
              </span>
              . Aktivitas ini akan tercatat di menu History.
            </p>
            <form onSubmit={handleSubmitUnlock} className="mt-4 space-y-3">
              <div className="relative">
                <input
                  type={showUnlockPwText ? 'text' : 'password'}
                  autoFocus
                  autoComplete="off"
                  value={unlockPassword}
                  onChange={(e) => {
                    setUnlockPassword(e.target.value);
                    setUnlockError(null);
                  }}
                  placeholder="Password kunci nilai"
                  aria-label="Password kunci nilai"
                  className="w-full rounded-lg border border-slate-200 bg-[#F8FAFC] py-2 pr-10 pl-3 text-sm text-slate-900 outline-none transition-colors focus:border-brand-700 focus:bg-white focus:ring-2 focus:ring-brand-700/15"
                />
                <button
                  type="button"
                  onClick={() => setShowUnlockPwText((v) => !v)}
                  className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-700"
                  aria-label={
                    showUnlockPwText
                      ? 'Sembunyikan password'
                      : 'Lihat password'
                  }
                >
                  {showUnlockPwText ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
              {unlockError && (
                <div className="flex items-center gap-1.5 text-xs text-red-600">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  <span>{unlockError}</span>
                </div>
              )}
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={isTogglingLock}
                  onClick={() => setShowUnlockModal(false)}
                  className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isTogglingLock}
                  className="rounded-lg bg-brand-700 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-brand-800 disabled:opacity-50"
                >
                  {isTogglingLock ? 'Memeriksa...' : 'Buka Kunci'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Password Kunci Belum Diatur */}
      {showNeedLockPwModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]"
          onClick={() => setShowNeedLockPwModal(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="need-lock-pw-title"
            className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3
              id="need-lock-pw-title"
              className="text-base font-semibold text-slate-900"
            >
              Password Kunci Belum Diatur
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-slate-600">
              Untuk mengunci perubahan nilai, atur terlebih dahulu{' '}
              <span className="font-medium text-slate-900">
                Password Kunci Nilai
              </span>{' '}
              melalui menu <span className="font-medium">Setting Akun</span>{' '}
              menggunakan akun utama (email/password).
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowNeedLockPwModal(false)}
                className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
              >
                Tutup
              </button>
              {onOpenSettingsClick && (
                <button
                  type="button"
                  onClick={() => {
                    setShowNeedLockPwModal(false);
                    onOpenSettingsClick();
                  }}
                  className="rounded-lg bg-brand-700 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-brand-800"
                >
                  Buka Setting
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
