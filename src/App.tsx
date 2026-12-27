import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  User,
} from 'firebase/auth';
import { Eye, EyeOff, LogIn, LogOut, School } from 'lucide-react';
import {
  auth,
  resolveLoginIdentifierToEmail,
  SUPERADMIN_EMAIL,
} from './firebase';
import {
  batchCreateStudentDocs,
  batchUpdateStudentsScoresDocs,
  buildDefaultPeriodConfig,
  createClassDoc,
  createStudentDoc,
  deleteClassAndStudents,
  deleteStudentDoc,
  ensureUserWorkspaceInitialized,
  isGradeLocked,
  logWorkspaceChange,
  makePeriodScopedId,
  sanitizeScores,
  saveConfigDoc,
  seedGenapPeriodFromGanjilDoc,
  setGradeScoresLockedDoc,
  subscribeGradeLockConfig,
  subscribeMemberAccess,
  subscribePeriodConfig,
  subscribeSchoolBranding,
  subscribeUserProfile,
  subscribeWorkspace,
  updateClassDoc,
  updateClassSubjectsDoc,
  updateStudentProfileDoc,
  updateStudentScoresDoc,
} from './services/firestoreSync';
import {
  AcademicPeriodEntry,
  AcademicSemester,
  ActiveTab,
  AssessmentConfig,
  buildPeriodKey,
  ChangeLogAction,
  ClassGender,
  classMatchesSubject,
  ClassRoom,
  DEFAULT_PERIOD_KEY,
  DEFAULT_SUBJECT,
  GradeLevel,
  GradeLockConfig,
  getPreviousAcademicPeriod,
  HistoryActor,
  normalizeActiveSubject,
  RegressionBounds,
  RoundingMode,
  SchoolBranding,
  Student,
  UserAccountProfile,
} from './types/academic';
import { verifyLockPassword } from './utils/lockCrypto';
import { INITIAL_CONFIG } from './data/seedData';
import {
  buildDefaultFormula,
  computeStudentRows,
  findDuplicateStudent,
  getAssessmentColumns,
  getDefaultBoundsForColumn,
  getGradeFormula,
  getGradeRoundingDecimals,
  getGradeRoundingMode,
  GRADE_LEVELS,
} from './utils/gradeMath';
import { GradeBookView } from './components/GradeBookView';
import { RegressionAndFormulaView } from './components/RegressionAndFormulaView';
import { ClassManagementView } from './components/ClassManagementView';
import { BelumInputView } from './components/BelumInputView';
import { HistoryView } from './components/HistoryView';
import { SettingsView } from './components/SettingsView';
import { UserManagementView } from './components/UserManagementView';
import { StudentModal } from './components/StudentModal';
import { BulkPasteStudentsModal } from './components/BulkPasteStudentsModal';

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserAccountProfile | null>(null);
  const [accountDisabled, setAccountDisabled] = useState(false);

  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);

  const [workspaceReady, setWorkspaceReady] = useState(false);
  const [asyncError, setAsyncError] = useState<Error | null>(null);

  const [activeTab, setActiveTab] = useState<ActiveTab>('gradebook');

  const [allClasses, setAllClasses] = useState<ClassRoom[]>([]);
  const [allStudents, setAllStudents] = useState<Student[]>([]);
  const [classesLoadedFromCloud, setClassesLoadedFromCloud] = useState(false);
  const [studentsLoadedFromCloud, setStudentsLoadedFromCloud] = useState(false);
  const [masterConfig, setMasterConfig] =
    useState<AssessmentConfig>(INITIAL_CONFIG);
  const [periodConfig, setPeriodConfig] = useState<AssessmentConfig | null>(
    null
  );
  const [prevPeriodConfig, setPrevPeriodConfig] =
    useState<AssessmentConfig | null>(null);
  const [lockConfig, setLockConfig] = useState<GradeLockConfig>({
    configured: false,
  });
  const [schoolBranding, setSchoolBranding] = useState<SchoolBranding>({
    schoolName: '',
    schoolMotto: '',
    schoolLogo: '',
  });
  const seededGenapKeysRef = useRef<Set<string>>(new Set());

  const activePeriodKey = useMemo(
    () => buildPeriodKey(masterConfig.academicYear, masterConfig.semester),
    [masterConfig.academicYear, masterConfig.semester]
  );

  const previousPeriod = useMemo(
    () =>
      getPreviousAcademicPeriod(
        masterConfig.academicYear,
        masterConfig.semester
      ),
    [masterConfig.academicYear, masterConfig.semester]
  );

  const previousPeriodKey = useMemo(
    () =>
      previousPeriod
        ? buildPeriodKey(previousPeriod.academicYear, previousPeriod.semester)
        : null,
    [previousPeriod]
  );

  const activeSubject = useMemo(
    () => normalizeActiveSubject(userProfile?.subjectRole),
    [userProfile?.subjectRole]
  );

  const config: AssessmentConfig = useMemo(() => {
    if (activePeriodKey === DEFAULT_PERIOD_KEY) {
      return masterConfig;
    }
    const base = periodConfig ?? buildDefaultPeriodConfig(masterConfig);
    return {
      ...base,
      academicYear: masterConfig.academicYear,
      semester: masterConfig.semester,
      academicPeriodLocked: masterConfig.academicPeriodLocked,
      academicPeriods: masterConfig.academicPeriods,
      subjectLocked: masterConfig.subjectLocked,
    };
  }, [activePeriodKey, masterConfig, periodConfig]);

  const classes = useMemo(
    () =>
      allClasses.filter(
        (c) =>
          (c.periodKey || DEFAULT_PERIOD_KEY) === activePeriodKey &&
          classMatchesSubject(c.subject, activeSubject, c.subjects)
      ),
    [allClasses, activePeriodKey, activeSubject]
  );

  const activeClassIdSet = useMemo(
    () => new Set(classes.map((c) => c.id)),
    [classes]
  );

  const prevPeriodData = useMemo(() => {
    if (!previousPeriodKey) {
      return null;
    }
    const sourceConfig =
      previousPeriodKey === DEFAULT_PERIOD_KEY
        ? masterConfig
        : prevPeriodConfig ?? buildDefaultPeriodConfig(masterConfig);
    const sourceClasses = allClasses.filter(
      (c) =>
        (c.periodKey || DEFAULT_PERIOD_KEY) === previousPeriodKey &&
        classMatchesSubject(c.subject, activeSubject, c.subjects)
    );
    const sourceClassMap = new Map(sourceClasses.map((c) => [c.id, c]));
    const sourceStudents = allStudents.filter(
      (s) =>
        (s.periodKey || DEFAULT_PERIOD_KEY) === previousPeriodKey &&
        sourceClassMap.has(s.classId)
    );
    const computedRows =
      sourceClasses.length > 0 && sourceStudents.length > 0
        ? computeStudentRows(
            sourceStudents,
            sourceClasses,
            sourceStudents,
            sourceConfig
          )
        : [];
    const finalBySourceId = new Map<string, number>();
    const finalByMappedId = new Map<string, number>();
    const finalByNisName = new Map<string, number>();

    for (const row of computedRows) {
      if (
        typeof row.nilaiAkhir === 'number' &&
        Number.isFinite(row.nilaiAkhir)
      ) {
        const cleanVal = Math.max(
          0,
          Math.min(100, Math.round(row.nilaiAkhir * 100) / 100)
        );
        finalBySourceId.set(row.student.id, cleanVal);
        finalByMappedId.set(
          makePeriodScopedId(row.student.id, activePeriodKey),
          cleanVal
        );
        const nisKey = `${row.grade}::${row.student.nis.trim().toLowerCase()}::${row.student.name.trim().toLowerCase()}`;
        finalByNisName.set(nisKey, cleanVal);
      }
    }

    return {
      sourceClasses,
      sourceStudents,
      finalBySourceId,
      finalByMappedId,
      finalByNisName,
    };
  }, [
    allClasses,
    allStudents,
    masterConfig,
    prevPeriodConfig,
    previousPeriodKey,
    activePeriodKey,
    activeSubject,
  ]);

  const students = useMemo(
    () =>
      allStudents.filter(
        (s) =>
          (s.periodKey || DEFAULT_PERIOD_KEY) === activePeriodKey &&
          activeClassIdSet.has(s.classId)
      ),
    [allStudents, activePeriodKey, activeClassIdSet]
  );

  const [selectedGrade, setSelectedGrade] = useState<GradeLevel>(10);
  const [selectedClassIds, setSelectedClassIds] = useState<string[] | null>(
    null
  );

  const [studentModalOpen, setStudentModalOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [modalDefaultClassId, setModalDefaultClassId] =
    useState<string>('ALL_IN_GRADE');
  const [bulkPasteClass, setBulkPasteClass] = useState<ClassRoom | null>(null);

  const pendingStudentTimersRef = useRef<Map<string, number>>(new Map());
  const pendingStudentPayloadsRef = useRef<
    Map<string, Record<string, number | null>>
  >(new Map());
  const pendingConfigTimerRef = useRef<number | null>(null);
  const pendingConfigPayloadRef = useRef<AssessmentConfig | null>(null);
  const pendingConfigPeriodKeyRef = useRef<string | null>(null);
  const lastCommittedConfigRef = useRef<AssessmentConfig | null>(null);
  const pendingScoreBeforeRef = useRef<
    Map<string, Record<string, number | null>>
  >(new Map());
  const workspaceUidRef = useRef<string | null>(null);

  const MAX_HISTORY_STEPS = 5;

  interface StudentScoreChange {
    studentId: string;
    beforeScores: Record<string, number | null>;
    afterScores: Record<string, number | null>;
  }

  interface HistoryEntry {
    beforeConfig?: AssessmentConfig;
    afterConfig?: AssessmentConfig;
    studentScoreChanges?: StudentScoreChange[];
  }

  const [undoStack, setUndoStack] = useState<HistoryEntry[]>([]);
  const [redoStack, setRedoStack] = useState<HistoryEntry[]>([]);
  const undoStackRef = useRef<HistoryEntry[]>([]);
  const redoStackRef = useRef<HistoryEntry[]>([]);
  const configRef = useRef<AssessmentConfig>(config);
  const studentsRef = useRef<Student[]>(students);
  const classesRef = useRef<ClassRoom[]>(classes);
  const activePeriodKeyRef = useRef<string>(activePeriodKey);
  const prevPeriodKeyRef = useRef<string>(activePeriodKey);
  const activeSubjectRef = useRef<string>(activeSubject);
  const userProfileRef = useRef<UserAccountProfile | null>(userProfile);
  const lastEditMetaRef = useRef<{
    type: 'score' | 'config';
    key: string;
    time: number;
  } | null>(null);

  useEffect(() => {
    configRef.current = config;
  }, [config]);

  useEffect(() => {
    studentsRef.current = students;
  }, [students]);

  useEffect(() => {
    classesRef.current = classes;
  }, [classes]);

  const setActiveConfigState = (nextCfg: AssessmentConfig) => {
    if (activePeriodKeyRef.current === DEFAULT_PERIOD_KEY) {
      setMasterConfig(nextCfg);
    } else {
      setPeriodConfig(nextCfg);
    }
  };

  useEffect(() => {
    activePeriodKeyRef.current = activePeriodKey;
    if (prevPeriodKeyRef.current !== activePeriodKey) {
      const leavingPeriodKey = prevPeriodKeyRef.current;
      if (pendingConfigTimerRef.current !== null) {
        window.clearTimeout(pendingConfigTimerRef.current);
        pendingConfigTimerRef.current = null;
      }
      if (pendingConfigPayloadRef.current !== null && currentUser) {
        const flushCfg = pendingConfigPayloadRef.current;
        pendingConfigPayloadRef.current = null;
        const targetUid = workspaceUidRef.current ?? currentUser.uid;
        void saveConfigDoc(
          targetUid,
          flushCfg,
          lastCommittedConfigRef.current,
          pendingConfigPeriodKeyRef.current ?? leavingPeriodKey
        ).catch(reportAsyncError);
      }
      pendingConfigPeriodKeyRef.current = null;
      prevPeriodKeyRef.current = activePeriodKey;
      setSelectedClassIds(null);
      setUndoStack([]);
      setRedoStack([]);
      undoStackRef.current = [];
      redoStackRef.current = [];
      lastEditMetaRef.current = null;
      if (activePeriodKey === DEFAULT_PERIOD_KEY) {
        setPeriodConfig(null);
        lastCommittedConfigRef.current = cloneConfigSnapshot(masterConfig);
      } else {
        setPeriodConfig(null);
        lastCommittedConfigRef.current = cloneConfigSnapshot(
          buildDefaultPeriodConfig(masterConfig)
        );
      }
    }
  }, [activePeriodKey]);

  useEffect(() => {
    if (
      !workspaceReady ||
      !currentUser ||
      activePeriodKey === DEFAULT_PERIOD_KEY
    ) {
      return;
    }
    const targetUid = workspaceUidRef.current ?? currentUser.uid;
    const unsub = subscribePeriodConfig(
      targetUid,
      activePeriodKey,
      (cloudPeriodCfg) => {
        if (
          pendingConfigTimerRef.current !== null &&
          pendingConfigPeriodKeyRef.current === activePeriodKey
        ) {
          return;
        }
        if (cloudPeriodCfg) {
          setPeriodConfig(cloudPeriodCfg);
          lastCommittedConfigRef.current = cloneConfigSnapshot(cloudPeriodCfg);
        } else {
          setPeriodConfig(null);
          lastCommittedConfigRef.current = cloneConfigSnapshot(
            buildDefaultPeriodConfig(masterConfig)
          );
        }
      }
    );
    return () => unsub();
  }, [workspaceReady, currentUser, activePeriodKey]);

  useEffect(() => {
    if (
      !workspaceReady ||
      !currentUser ||
      !previousPeriodKey ||
      previousPeriodKey === DEFAULT_PERIOD_KEY
    ) {
      setPrevPeriodConfig(null);
      return;
    }
    const targetUid = workspaceUidRef.current ?? currentUser.uid;
    const unsub = subscribePeriodConfig(
      targetUid,
      previousPeriodKey,
      (cloudPrevCfg) => {
        setPrevPeriodConfig(cloudPrevCfg);
      }
    );
    return () => unsub();
  }, [workspaceReady, currentUser, previousPeriodKey]);

  useEffect(() => {
    if (
      !workspaceReady ||
      !classesLoadedFromCloud ||
      !studentsLoadedFromCloud ||
      !currentUser ||
      !previousPeriodKey ||
      classes.length > 0 ||
      !prevPeriodData ||
      prevPeriodData.sourceClasses.length === 0
    ) {
      return;
    }

    const targetUid = workspaceUidRef.current ?? currentUser.uid;
    const syncToken = `${targetUid}::${activePeriodKey}::${activeSubject.toLowerCase()}`;
    if (seededGenapKeysRef.current.has(syncToken)) {
      return;
    }
    seededGenapKeysRef.current.add(syncToken);

    let cancelled = false;
    seedGenapPeriodFromGanjilDoc(
      targetUid,
      prevPeriodData.sourceClasses,
      prevPeriodData.sourceStudents,
      prevPeriodData.finalBySourceId,
      activePeriodKey
    )
      .then(({ classes: seededClasses, students: seededStudents }) => {
        if (cancelled) return;
        setAllClasses((prev) => {
          const existing = new Set(prev.map((c) => c.id));
          const toAdd = seededClasses.filter((c) => !existing.has(c.id));
          return toAdd.length > 0 ? [...prev, ...toAdd] : prev;
        });
        setAllStudents((prev) => {
          const existing = new Set(prev.map((s) => s.id));
          const toAdd = seededStudents.filter((s) => !existing.has(s.id));
          return toAdd.length > 0 ? [...prev, ...toAdd] : prev;
        });
      })
      .catch((error) => {
        seededGenapKeysRef.current.delete(syncToken);
        if (!cancelled) {
          reportAsyncError(error);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    workspaceReady,
    classesLoadedFromCloud,
    studentsLoadedFromCloud,
    currentUser,
    previousPeriodKey,
    classes.length,
    prevPeriodData,
    activePeriodKey,
    activeSubject,
  ]);

  const mergeActiveStudentsIntoAll = (nextActiveStudents: Student[]) => {
    const updatedMap = new Map(nextActiveStudents.map((s) => [s.id, s]));
    setAllStudents((prev) =>
      prev.map((s) => updatedMap.get(s.id) ?? s)
    );
  };

  useEffect(() => {
    userProfileRef.current = userProfile;
  }, [userProfile]);

  useEffect(() => {
    activeSubjectRef.current = activeSubject;
  }, [activeSubject]);

  const getHistoryActor = (): HistoryActor | null => {
    if (!currentUser) return null;
    const profile = userProfileRef.current;
    const targetWorkspace = workspaceUidRef.current ?? currentUser.uid;
    const name =
      profile?.displayName?.trim() ||
      profile?.username?.trim() ||
      currentUser.displayName?.trim() ||
      currentUser.email ||
      'Pengguna';
    return {
      uid: currentUser.uid,
      name,
      role: currentUser.uid === targetWorkspace ? 'owner' : 'member',
    };
  };

  const recordHistory = (
    action: ChangeLogAction,
    target: string,
    summary: string
  ) => {
    if (!currentUser) return;
    const targetUid = workspaceUidRef.current ?? currentUser.uid;
    const actor = getHistoryActor();
    if (!actor) return;
    void logWorkspaceChange(targetUid, actor, {
      action,
      target,
      summary,
      subject: activeSubjectRef.current,
    }).catch((err) => {
      console.warn('Gagal mencatat history perubahan:', err);
    });
  };

  const formatScoreLabel = (colKey: string): string => {
    if (colKey === 'NILAI_SEBELUMNYA') return 'Nilai Sebelumnya';
    return colKey;
  };

  const formatScoreVal = (val: number | null | undefined): string =>
    val === null || val === undefined || Number.isNaN(val) ? 'kosong' : String(val);

  const describeConfigDiff = (
    prev: AssessmentConfig,
    next: AssessmentConfig
  ): { target: string; summary: string } | null => {
    const notes: string[] = [];
    let target = 'Pengaturan Penilaian';

    if (prev.kkm !== next.kkm) {
      notes.push(`KKM: ${prev.kkm} → ${next.kkm}`);
    }
    if (prev.hasPTS !== next.hasPTS) {
      notes.push(`PTS ${next.hasPTS ? 'diaktifkan' : 'dinonaktifkan'}`);
    }
    if (prev.hasPAS !== next.hasPAS) {
      notes.push(`PAS ${next.hasPAS ? 'diaktifkan' : 'dinonaktifkan'}`);
    }

    for (const g of GRADE_LEVELS) {
      const pFormula = getGradeFormula(prev, g);
      const nFormula = getGradeFormula(next, g);
      if (pFormula !== nFormula) {
        target = `Formula · Kelas ${g}`;
        notes.push(`Formula nilai akhir Kelas ${g} diperbarui`);
      }
      const pMode = getGradeRoundingMode(prev, g);
      const nMode = getGradeRoundingMode(next, g);
      const pDec = getGradeRoundingDecimals(prev, g);
      const nDec = getGradeRoundingDecimals(next, g);
      if (pMode !== nMode || pDec !== nDec) {
        target = `Pembulatan · Kelas ${g}`;
        notes.push(
          nMode === 'none'
            ? `Pembulatan Kelas ${g} dinonaktifkan`
            : `Pembulatan Kelas ${g}: ${nMode} (${nDec} desimal)`
        );
      }
      const pCount = prev.uhCountByGrade?.[g] ?? 0;
      const nCount = next.uhCountByGrade?.[g] ?? 0;
      if (pCount !== nCount) {
        target = `Kelas ${g}`;
        notes.push(`Jumlah UH: ${pCount} → ${nCount}`);
      }
      const pTitles = prev.uhTitlesByGrade?.[g] ?? {};
      const nTitles = next.uhTitlesByGrade?.[g] ?? {};
      const titleKeys = new Set([...Object.keys(pTitles), ...Object.keys(nTitles)]);
      for (const k of titleKeys) {
        if ((pTitles[k] ?? '') !== (nTitles[k] ?? '')) {
          target = `Kelas ${g}`;
          notes.push(`Judul ${k}: "${pTitles[k] ?? k}" → "${nTitles[k] ?? k}"`);
          break;
        }
      }
      const pScope = prev.regressionScopeByGrade?.[g] ?? 'all';
      const nScope = next.regressionScopeByGrade?.[g] ?? 'all';
      if (pScope !== nScope) {
        const label =
          nScope === 'all' ? 'Semua' : nScope === 'Putra' ? 'Putra' : 'Putri';
        target = `Batas Regresi · Kelas ${g}`;
        notes.push(`Cakupan batas diubah ke ${label}`);
      }
      const regChanged =
        JSON.stringify(prev.regressionByGrade?.[g] ?? {}) !==
          JSON.stringify(next.regressionByGrade?.[g] ?? {}) ||
        JSON.stringify(prev.regressionByGradePutra?.[g] ?? {}) !==
          JSON.stringify(next.regressionByGradePutra?.[g] ?? {}) ||
        JSON.stringify(prev.regressionByGradePutri?.[g] ?? {}) !==
          JSON.stringify(next.regressionByGradePutri?.[g] ?? {});
      if (regChanged) {
        target = `Batas Regresi · Kelas ${g}`;
        notes.push(`Batas atas/bawah Kelas ${g} diperbarui`);
      }
    }

    if (notes.length === 0) return null;
    return { target, summary: notes.slice(0, 3).join('; ') };
  };

  const cloneConfigSnapshot = (cfg: AssessmentConfig): AssessmentConfig =>
    JSON.parse(JSON.stringify(cfg)) as AssessmentConfig;

  const cloneScoresSnapshot = (
    scores: Record<string, number | null>
  ): Record<string, number | null> => ({ ...scores });

  const scoresEqual = (
    a: Record<string, number | null>,
    b: Record<string, number | null>
  ): boolean => {
    const aKeys = Object.keys(a).sort();
    const bKeys = Object.keys(b).sort();
    if (aKeys.length !== bKeys.length) return false;
    for (let i = 0; i < aKeys.length; i++) {
      if (aKeys[i] !== bKeys[i]) return false;
      if ((a[aKeys[i]] ?? null) !== (b[bKeys[i]] ?? null)) return false;
    }
    return true;
  };

  const configsEqual = (a: AssessmentConfig, b: AssessmentConfig): boolean =>
    JSON.stringify(a) === JSON.stringify(b);

  const commitHistoryStacks = (
    nextUndo: HistoryEntry[],
    nextRedo: HistoryEntry[]
  ) => {
    const cappedUndo = nextUndo.slice(-MAX_HISTORY_STEPS);
    const cappedRedo = nextRedo.slice(-MAX_HISTORY_STEPS);
    undoStackRef.current = cappedUndo;
    redoStackRef.current = cappedRedo;
    setUndoStack(cappedUndo);
    setRedoStack(cappedRedo);
  };

  const resetHistory = () => {
    lastEditMetaRef.current = null;
    commitHistoryStacks([], []);
  };

  const pushHistoryEntry = (
    entry: HistoryEntry,
    coalesce?: { type: 'score' | 'config'; key: string; windowMs: number }
  ) => {
    const now = Date.now();
    const prevUndo = undoStackRef.current;

    if (
      coalesce &&
      lastEditMetaRef.current &&
      lastEditMetaRef.current.type === coalesce.type &&
      lastEditMetaRef.current.key === coalesce.key &&
      now - lastEditMetaRef.current.time < coalesce.windowMs &&
      prevUndo.length > 0
    ) {
      const top = prevUndo[prevUndo.length - 1];
      let merged: HistoryEntry | null = null;
      let revertedToNoop = false;

      if (
        coalesce.type === 'score' &&
        top.studentScoreChanges?.length === 1 &&
        entry.studentScoreChanges?.length === 1 &&
        top.studentScoreChanges[0].studentId ===
          entry.studentScoreChanges[0].studentId
      ) {
        const beforeScores = top.studentScoreChanges[0].beforeScores;
        const afterScores = entry.studentScoreChanges[0].afterScores;
        if (scoresEqual(beforeScores, afterScores)) {
          revertedToNoop = true;
        } else {
          merged = {
            studentScoreChanges: [
              {
                studentId: top.studentScoreChanges[0].studentId,
                beforeScores,
                afterScores,
              },
            ],
          };
        }
      } else if (
        coalesce.type === 'config' &&
        top.beforeConfig &&
        entry.afterConfig
      ) {
        if (configsEqual(top.beforeConfig, entry.afterConfig)) {
          revertedToNoop = true;
        } else {
          merged = {
            beforeConfig: top.beforeConfig,
            afterConfig: entry.afterConfig,
          };
        }
      }

      if (revertedToNoop) {
        lastEditMetaRef.current = null;
        commitHistoryStacks(prevUndo.slice(0, -1), []);
        return;
      }

      if (merged) {
        lastEditMetaRef.current = {
          type: coalesce.type,
          key: coalesce.key,
          time: now,
        };
        commitHistoryStacks([...prevUndo.slice(0, -1), merged], []);
        return;
      }
    }

    lastEditMetaRef.current = coalesce
      ? { type: coalesce.type, key: coalesce.key, time: now }
      : null;
    commitHistoryStacks([...prevUndo, entry], []);
  };

  const reportAsyncError = (err: unknown) => {
    setAsyncError(err instanceof Error ? err : new Error(String(err)));
  };

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setCurrentUser(user);
      setAuthReady(true);
      setAccountDisabled(false);
      if (!user) {
        workspaceUidRef.current = null;
        setWorkspaceReady(false);
        setUserProfile(null);
        setAllClasses([]);
        setAllStudents([]);
        setClassesLoadedFromCloud(false);
        setStudentsLoadedFromCloud(false);
        seededGenapKeysRef.current.clear();
        setMasterConfig(INITIAL_CONFIG);
        setPeriodConfig(null);
        setPrevPeriodConfig(null);
        setSchoolBranding({ schoolName: '', schoolMotto: '', schoolLogo: '' });
        configRef.current = INITIAL_CONFIG;
        lastCommittedConfigRef.current = null;
        pendingConfigPeriodKeyRef.current = null;
        pendingScoreBeforeRef.current.clear();
        studentsRef.current = [];
        classesRef.current = [];
        resetHistory();
        setActiveTab('gradebook');
      }
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!authReady || !currentUser) {
      return;
    }

    let isCancelled = false;
    let unsubscribeWorkspace: (() => void) | null = null;
    let unsubscribeProfile: (() => void) | null = null;
    let unsubscribeMember: (() => void) | null = null;
    let unsubscribeLock: (() => void) | null = null;
    let unsubscribeBranding: (() => void) | null = null;

    let retryTimer: number | null = null;
    const isTransientOfflineError = (err: unknown): boolean => {
      const msg = (
        err instanceof Error ? err.message : String(err)
      ).toLowerCase();
      return (
        msg.includes('client is offline') ||
        msg.includes('could not reach cloud firestore backend') ||
        msg.includes('unavailable')
      );
    };

    const init = async (attempt = 0) => {
      setWorkspaceReady(false);
      setAccountDisabled(false);
      try {
        const result = await ensureUserWorkspaceInitialized(currentUser);
        if (isCancelled) return;

        setUserProfile(result.profile);
        if (result.disabled) {
          workspaceUidRef.current = null;
          setAccountDisabled(true);
          return;
        }

        const resolvedWorkspaceUid =
          result.profile.workspaceOwnerId ?? currentUser.uid;
        workspaceUidRef.current = resolvedWorkspaceUid;

        unsubscribeProfile = subscribeUserProfile(
          currentUser.uid,
          (liveProfile) => {
            setUserProfile(liveProfile);
          },
          () => {
            setAccountDisabled(true);
          }
        );

        if (result.profile.workspaceOwnerId) {
          unsubscribeMember = subscribeMemberAccess(
            result.profile.workspaceOwnerId,
            currentUser.uid,
            () => {
              setAccountDisabled(true);
            },
            (nextSubject) => {
              setUserProfile((prev) =>
                prev ? { ...prev, subjectRole: nextSubject } : prev
              );
            },
            (nextMemberRole) => {
              setUserProfile((prev) =>
                prev ? { ...prev, memberRole: nextMemberRole } : prev
              );
            }
          );
        }

        unsubscribeWorkspace = subscribeWorkspace(resolvedWorkspaceUid, {
          onConfig: (cloudConfig) => {
            if (
              pendingConfigTimerRef.current !== null &&
              pendingConfigPeriodKeyRef.current === DEFAULT_PERIOD_KEY
            ) {
              return;
            }
            setMasterConfig(cloudConfig);
            if (activePeriodKeyRef.current === DEFAULT_PERIOD_KEY) {
              lastCommittedConfigRef.current = cloneConfigSnapshot(cloudConfig);
            }
          },
          onClasses: (cloudClasses) => {
            setAllClasses(cloudClasses);
            setClassesLoadedFromCloud(true);
          },
          onStudents: (cloudStudents) => {
            setAllStudents((prev) => {
              if (pendingStudentTimersRef.current.size === 0) {
                return cloudStudents;
              }
              const localMap = new Map(prev.map((s) => [s.id, s]));
              return cloudStudents.map((cs) =>
                pendingStudentTimersRef.current.has(cs.id) && localMap.has(cs.id)
                  ? { ...cs, scores: localMap.get(cs.id)!.scores }
                  : cs
              );
            });
            setStudentsLoadedFromCloud(true);
          },
        });
        unsubscribeLock = subscribeGradeLockConfig(
          resolvedWorkspaceUid,
          (nextLockCfg) => {
            setLockConfig(nextLockCfg);
          }
        );
        unsubscribeBranding = subscribeSchoolBranding(
          resolvedWorkspaceUid,
          (nextBranding) => {
            setSchoolBranding(nextBranding);
          }
        );

        setWorkspaceReady(true);
      } catch (error) {
        if (isCancelled) return;
        if (isTransientOfflineError(error) && attempt < 2) {
          const delayMs = attempt === 0 ? 1500 : 3000;
          retryTimer = window.setTimeout(() => {
            if (!isCancelled) {
              void init(attempt + 1);
            }
          }, delayMs);
          return;
        }
        reportAsyncError(error);
      }
    };

    void init();

    const flushPendingWrites = () => {
      const targetUid = workspaceUidRef.current ?? currentUser?.uid;
      if (!currentUser || !targetUid) return;
      if (pendingConfigTimerRef.current !== null) {
        window.clearTimeout(pendingConfigTimerRef.current);
        pendingConfigTimerRef.current = null;
      }
      if (pendingConfigPayloadRef.current !== null) {
        const cfg = pendingConfigPayloadRef.current;
        const pKey = pendingConfigPeriodKeyRef.current ?? activePeriodKeyRef.current;
        pendingConfigPayloadRef.current = null;
        pendingConfigPeriodKeyRef.current = null;
        void saveConfigDoc(
          targetUid,
          cfg,
          lastCommittedConfigRef.current,
          pKey
        ).catch(reportAsyncError);
      }
      if (pendingStudentTimersRef.current.size > 0) {
        for (const timer of pendingStudentTimersRef.current.values()) {
          window.clearTimeout(timer);
        }
        pendingStudentTimersRef.current.clear();
      }
      if (pendingStudentPayloadsRef.current.size > 0) {
        const entries = Array.from(pendingStudentPayloadsRef.current.entries()).map(
          ([studentId, scores]) => ({ studentId, scores })
        );
        pendingStudentPayloadsRef.current.clear();
        void batchUpdateStudentsScoresDocs(targetUid, entries).catch(
          reportAsyncError
        );
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushPendingWrites();
      }
    };

    window.addEventListener('pagehide', flushPendingWrites);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      isCancelled = true;
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer);
        retryTimer = null;
      }
      window.removeEventListener('pagehide', flushPendingWrites);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      flushPendingWrites();
      if (unsubscribeProfile) {
        unsubscribeProfile();
      }
      if (unsubscribeMember) {
        unsubscribeMember();
      }
      if (unsubscribeLock) {
        unsubscribeLock();
      }
      if (unsubscribeBranding) {
        unsubscribeBranding();
      }
      if (unsubscribeWorkspace) {
        unsubscribeWorkspace();
      }
    };
  }, [authReady, currentUser]);

  // Keep selectedClassIds valid within selectedGrade
  useEffect(() => {
    if (selectedClassIds === null) return;
    const validIds = new Set(
      classes.filter((c) => c.grade === selectedGrade).map((c) => c.id)
    );
    const filtered = selectedClassIds.filter((id) => validIds.has(id));
    if (filtered.length !== selectedClassIds.length) {
      setSelectedClassIds(filtered);
    }
  }, [classes, selectedGrade, selectedClassIds]);

  // Redirect Guru collaborators away from Manajemen Kelas
  useEffect(() => {
    const isGuruCollab =
      Boolean(userProfile?.workspaceOwnerId) &&
      userProfile?.memberRole !== 'supervisor';
    if (isGuruCollab && activeTab === 'classes') {
      setActiveTab('gradebook');
    }
  }, [userProfile?.workspaceOwnerId, userProfile?.memberRole, activeTab]);

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);

    const trimmedId = loginIdentifier.trim();
    if (!trimmedId) {
      setAuthError('Masukkan username atau email terlebih dahulu.');
      return;
    }
    if (!loginPassword) {
      setAuthError('Masukkan password terlebih dahulu.');
      return;
    }

    const { email, isEmailInput } = resolveLoginIdentifierToEmail(trimmedId);
    if (isEmailInput) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        setAuthError('Format email tidak valid.');
        return;
      }
    } else if (!/^[a-z0-9._-]+$/.test(trimmedId.toLowerCase())) {
      setAuthError(
        'Username hanya boleh berisi huruf, angka, titik (.), garis bawah (_), atau strip (-).'
      );
      return;
    }

    setIsSigningIn(true);
    try {
      await signInWithEmailAndPassword(auth, email, loginPassword);
      setLoginPassword('');
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      if (
        msg.includes('auth/invalid-credential') ||
        msg.includes('auth/user-not-found') ||
        msg.includes('auth/wrong-password')
      ) {
        setAuthError('Username/email atau password salah.');
      } else if (msg.includes('auth/operation-not-allowed')) {
        setAuthError(
          'Metode login Email/Password belum diaktifkan di Firebase Console.'
        );
      } else if (msg.includes('auth/too-many-requests')) {
        setAuthError(
          'Terlalu banyak percobaan login gagal. Coba beberapa saat lagi.'
        );
      } else if (msg.includes('auth/user-disabled')) {
        setAuthError('Akun ini telah dinonaktifkan.');
      } else {
        setAuthError(`Gagal masuk: ${msg}`);
      }
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    try {
      if (currentUser) {
        const targetUid = workspaceUidRef.current ?? currentUser.uid;
        if (pendingConfigTimerRef.current !== null) {
          window.clearTimeout(pendingConfigTimerRef.current);
          pendingConfigTimerRef.current = null;
        }
        if (pendingConfigPayloadRef.current !== null) {
          const cfg = pendingConfigPayloadRef.current;
          const pKey = pendingConfigPeriodKeyRef.current ?? activePeriodKeyRef.current;
          pendingConfigPayloadRef.current = null;
          pendingConfigPeriodKeyRef.current = null;
          await saveConfigDoc(
            targetUid,
            cfg,
            lastCommittedConfigRef.current,
            pKey
          );
        }
        for (const timer of pendingStudentTimersRef.current.values()) {
          window.clearTimeout(timer);
        }
        pendingStudentTimersRef.current.clear();
        if (pendingStudentPayloadsRef.current.size > 0) {
          const entries = Array.from(
            pendingStudentPayloadsRef.current.entries()
          ).map(([studentId, scores]) => ({ studentId, scores }));
          pendingStudentPayloadsRef.current.clear();
          await batchUpdateStudentsScoresDocs(targetUid, entries);
        }
      }
      await signOut(auth);
    } catch (error) {
      reportAsyncError(error);
    }
  };

  if (asyncError) {
    throw asyncError;
  }

  const handleSelectGrade = (grade: GradeLevel) => {
    setSelectedGrade(grade);
    setSelectedClassIds(null);
  };

  const computeNextConfig = (
    prev: AssessmentConfig,
    updater: (prev: AssessmentConfig) => AssessmentConfig
  ): AssessmentConfig => {
    const next = updater(prev);

    const nextRegressionByGrade: Record<
      GradeLevel,
      Record<string, RegressionBounds>
    > = {
      10: { ...(next.regressionByGrade?.[10] ?? {}) },
      11: { ...(next.regressionByGrade?.[11] ?? {}) },
      12: { ...(next.regressionByGrade?.[12] ?? {}) },
    };

    const nextRegressionByGradePutra: Record<
      GradeLevel,
      Record<string, RegressionBounds>
    > = {
      10: { ...(next.regressionByGradePutra?.[10] ?? nextRegressionByGrade[10]) },
      11: { ...(next.regressionByGradePutra?.[11] ?? nextRegressionByGrade[11]) },
      12: { ...(next.regressionByGradePutra?.[12] ?? nextRegressionByGrade[12]) },
    };

    const nextRegressionByGradePutri: Record<
      GradeLevel,
      Record<string, RegressionBounds>
    > = {
      10: { ...(next.regressionByGradePutri?.[10] ?? nextRegressionByGrade[10]) },
      11: { ...(next.regressionByGradePutri?.[11] ?? nextRegressionByGrade[11]) },
      12: { ...(next.regressionByGradePutri?.[12] ?? nextRegressionByGrade[12]) },
    };

    const nextRegressionScopeByGrade = {
      10: next.regressionScopeByGrade?.[10] ?? ('all' as const),
      11: next.regressionScopeByGrade?.[11] ?? ('all' as const),
      12: next.regressionScopeByGrade?.[12] ?? ('all' as const),
    };

    const nextUhTitlesByGrade: Record<GradeLevel, Record<string, string>> = {
      10: { ...(next.uhTitlesByGrade?.[10] ?? {}) },
      11: { ...(next.uhTitlesByGrade?.[11] ?? {}) },
      12: { ...(next.uhTitlesByGrade?.[12] ?? {}) },
    };

    for (const grade of GRADE_LEVELS) {
      const cols = getAssessmentColumns(next, grade);
      for (const col of cols) {
        if (!nextRegressionByGrade[grade][col.key]) {
          nextRegressionByGrade[grade][col.key] = getDefaultBoundsForColumn(
            col.key,
            next.kkm
          );
        }
        if (!nextRegressionByGradePutra[grade][col.key]) {
          nextRegressionByGradePutra[grade][col.key] = {
            ...nextRegressionByGrade[grade][col.key],
          };
        }
        if (!nextRegressionByGradePutri[grade][col.key]) {
          nextRegressionByGradePutri[grade][col.key] = {
            ...nextRegressionByGrade[grade][col.key],
          };
        }
      }
      const gradeUhCount = next.uhCountByGrade?.[grade] ?? 0;
      for (let i = 1; i <= gradeUhCount; i++) {
        const key = `UH${i}`;
        if (!nextUhTitlesByGrade[grade][key]) {
          nextUhTitlesByGrade[grade][key] = `UH ${i}`;
        }
      }
    }

    const toggledExam =
      next.hasPTS !== prev.hasPTS || next.hasPAS !== prev.hasPAS;

    const nextFormulaByGrade: Record<GradeLevel, string> = {
      10: getGradeFormula(next, 10),
      11: getGradeFormula(next, 11),
      12: getGradeFormula(next, 12),
    };
    const nextRoundingModeByGrade: Record<GradeLevel, RoundingMode> = {
      10: getGradeRoundingMode(next, 10),
      11: getGradeRoundingMode(next, 11),
      12: getGradeRoundingMode(next, 12),
    };
    const nextRoundingDecimalsByGrade: Record<GradeLevel, number> = {
      10: getGradeRoundingDecimals(next, 10),
      11: getGradeRoundingDecimals(next, 11),
      12: getGradeRoundingDecimals(next, 12),
    };

    for (const grade of GRADE_LEVELS) {
      const prevGradeFormula = getGradeFormula(prev, grade);
      const wasDefaultFormula =
        prevGradeFormula === buildDefaultFormula(prev, grade);
      if (toggledExam && wasDefaultFormula) {
        nextFormulaByGrade[grade] = buildDefaultFormula(next, grade);
      }
    }

    return {
      ...next,
      uhTitlesByGrade: nextUhTitlesByGrade,
      regressionByGrade: nextRegressionByGrade,
      regressionScopeByGrade: nextRegressionScopeByGrade,
      regressionByGradePutra: nextRegressionByGradePutra,
      regressionByGradePutri: nextRegressionByGradePutri,
      formula: nextFormulaByGrade[10],
      formulaByGrade: nextFormulaByGrade,
      roundingMode: nextRoundingModeByGrade[10],
      roundingModeByGrade: nextRoundingModeByGrade,
      roundingDecimals: nextRoundingDecimalsByGrade[10],
      roundingDecimalsByGrade: nextRoundingDecimalsByGrade,
    };
  };

  const applyConfigToStateAndCloud = (
    targetConfig: AssessmentConfig,
    immediate = false,
    skipHistoryLog = false
  ) => {
    configRef.current = targetConfig;
    setActiveConfigState(targetConfig);
    if (!currentUser) return;
    const targetUid = workspaceUidRef.current ?? currentUser.uid;
    const targetPeriodKey = activePeriodKeyRef.current;
    if (pendingConfigTimerRef.current !== null) {
      window.clearTimeout(pendingConfigTimerRef.current);
      pendingConfigTimerRef.current = null;
    }

    const commitSave = (cfg: AssessmentConfig, pKey: string) => {
      const prevCommitted = lastCommittedConfigRef.current;
      lastCommittedConfigRef.current = cloneConfigSnapshot(cfg);
      saveConfigDoc(targetUid, cfg, prevCommitted, pKey).catch(
        reportAsyncError
      );
      if (!skipHistoryLog && prevCommitted) {
        const diff = describeConfigDiff(prevCommitted, cfg);
        if (diff) {
          recordHistory('config_update', diff.target, diff.summary);
        }
      }
    };

    if (immediate) {
      pendingConfigPayloadRef.current = null;
      pendingConfigPeriodKeyRef.current = null;
      commitSave(targetConfig, targetPeriodKey);
      return;
    }
    pendingConfigPayloadRef.current = targetConfig;
    pendingConfigPeriodKeyRef.current = targetPeriodKey;
    pendingConfigTimerRef.current = window.setTimeout(() => {
      pendingConfigTimerRef.current = null;
      pendingConfigPayloadRef.current = null;
      const pKey = pendingConfigPeriodKeyRef.current ?? targetPeriodKey;
      pendingConfigPeriodKeyRef.current = null;
      commitSave(targetConfig, pKey);
    }, 450);
  };

  const handleUpdateConfig = (
    updater: (prev: AssessmentConfig) => AssessmentConfig
  ) => {
    const prev = configRef.current;
    const resolved = computeNextConfig(prev, updater);
    if (!configsEqual(prev, resolved)) {
      const changedKeys: string[] = [];
      const prevRec = prev as unknown as Record<string, unknown>;
      const nextRec = resolved as unknown as Record<string, unknown>;
      const allKeys = new Set([...Object.keys(prevRec), ...Object.keys(nextRec)]);
      for (const k of allKeys) {
        if (JSON.stringify(prevRec[k]) !== JSON.stringify(nextRec[k])) {
          changedKeys.push(k);
        }
      }
      const configKey = changedKeys.sort().join(',');
      const shouldCoalesce =
        configKey === 'formula' ||
        configKey === 'formulaByGrade' ||
        configKey === 'formula,formulaByGrade' ||
        configKey === 'kkm';
      pushHistoryEntry(
        {
          beforeConfig: cloneConfigSnapshot(prev),
          afterConfig: cloneConfigSnapshot(resolved),
        },
        shouldCoalesce
          ? { type: 'config', key: configKey, windowMs: 1200 }
          : undefined
      );
    }
    applyConfigToStateAndCloud(resolved, false);
  };

  const applyHistoryEntry = (entry: HistoryEntry, direction: 'undo' | 'redo') => {
    const targetConfig =
      direction === 'undo' ? entry.beforeConfig : entry.afterConfig;
    if (targetConfig) {
      applyConfigToStateAndCloud(cloneConfigSnapshot(targetConfig), true, true);
    }

    if (entry.studentScoreChanges && entry.studentScoreChanges.length > 0) {
      const changeMap = new Map<string, Record<string, number | null>>();
      for (const ch of entry.studentScoreChanges) {
        const scores =
          direction === 'undo' ? ch.beforeScores : ch.afterScores;
        changeMap.set(ch.studentId, sanitizeScores(cloneScoresSnapshot(scores)));
      }

      const firestoreUpdates: Array<{
        studentId: string;
        scores: Record<string, number | null>;
      }> = [];

      const nextStudents = studentsRef.current.map((s) => {
        if (!changeMap.has(s.id)) return s;
        const existingTimer = pendingStudentTimersRef.current.get(s.id);
        if (existingTimer !== undefined) {
          window.clearTimeout(existingTimer);
          pendingStudentTimersRef.current.delete(s.id);
        }
        pendingStudentPayloadsRef.current.delete(s.id);
        const restoredScores = changeMap.get(s.id)!;
        firestoreUpdates.push({ studentId: s.id, scores: restoredScores });
        return { ...s, scores: restoredScores };
      });

      studentsRef.current = nextStudents;
      mergeActiveStudentsIntoAll(nextStudents);

      if (currentUser && firestoreUpdates.length > 0) {
        const targetUid = workspaceUidRef.current ?? currentUser.uid;
        batchUpdateStudentsScoresDocs(targetUid, firestoreUpdates).catch(
          reportAsyncError
        );
      }
    }
  };

  const getGradeForClassId = (classId: string): GradeLevel | null => {
    const cls = classesRef.current.find((c) => c.id === classId);
    return cls ? cls.grade : null;
  };

  const isStudentGradeLocked = (studentId: string): boolean => {
    const std = studentsRef.current.find((s) => s.id === studentId);
    if (!std) return false;
    const grade = getGradeForClassId(std.classId);
    return grade !== null && isGradeLocked(configRef.current, grade);
  };

  const isHistoryEntryBlockedByLock = (entry: HistoryEntry): boolean => {
    if (entry.studentScoreChanges && entry.studentScoreChanges.length > 0) {
      return entry.studentScoreChanges.some((ch) =>
        isStudentGradeLocked(ch.studentId)
      );
    }
    return false;
  };

  const handleUndo = () => {
    const prevUndo = undoStackRef.current;
    if (prevUndo.length === 0) return;
    const entry = prevUndo[prevUndo.length - 1];
    if (isHistoryEntryBlockedByLock(entry)) return;
    lastEditMetaRef.current = null;
    commitHistoryStacks(prevUndo.slice(0, -1), [...redoStackRef.current, entry]);
    applyHistoryEntry(entry, 'undo');
    recordHistory(
      'undo',
      'Buku Nilai',
      entry.studentScoreChanges?.length
        ? `Mengembalikan nilai ${entry.studentScoreChanges.length} murid`
        : 'Mengembalikan perubahan pengaturan'
    );
  };

  const handleRedo = () => {
    const prevRedo = redoStackRef.current;
    if (prevRedo.length === 0) return;
    const entry = prevRedo[prevRedo.length - 1];
    if (isHistoryEntryBlockedByLock(entry)) return;
    lastEditMetaRef.current = null;
    commitHistoryStacks([...undoStackRef.current, entry], prevRedo.slice(0, -1));
    applyHistoryEntry(entry, 'redo');
    recordHistory(
      'redo',
      'Buku Nilai',
      entry.studentScoreChanges?.length
        ? `Menerapkan ulang nilai ${entry.studentScoreChanges.length} murid`
        : 'Menerapkan ulang perubahan pengaturan'
    );
  };

  useEffect(() => {
    if (!workspaceReady || !currentUser) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        if (undoStackRef.current.length > 0) {
          e.preventDefault();
          handleUndo();
        }
      } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
        if (redoStackRef.current.length > 0) {
          e.preventDefault();
          handleRedo();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  // Students displayed in GradeBookView (either all in selectedGrade, or checked classes in selectedGrade)
  const visibleStudents = useMemo(() => {
    const gradeClassIds = new Set(
      classes.filter((c) => c.grade === selectedGrade).map((c) => c.id)
    );
    if (selectedClassIds === null) {
      return students.filter((s) => gradeClassIds.has(s.classId));
    }
    const chosenIds = new Set(selectedClassIds);
    return students.filter(
      (s) => gradeClassIds.has(s.classId) && chosenIds.has(s.classId)
    );
  }, [classes, students, selectedGrade, selectedClassIds]);

  // Pass ALL students so computeStudentRows pools min/max across ALL classes of the same Grade!
  const computedVisibleRows = useMemo(
    () => computeStudentRows(visibleStudents, classes, students, config),
    [visibleStudents, classes, students, config]
  );

  const buildNextLockedMap = (
    grade: GradeLevel,
    locked: boolean
  ): Record<GradeLevel, boolean> => {
    const cfg = configRef.current;
    return {
      10: isGradeLocked(cfg, 10),
      11: isGradeLocked(cfg, 11),
      12: isGradeLocked(cfg, 12),
      [grade]: locked,
    };
  };

  const handleLockScores = async (grade: GradeLevel) => {
    if (!currentUser) return;
    const targetUid = workspaceUidRef.current ?? currentUser.uid;
    // Flush pending student score saves for this grade BEFORE locking so rules don't reject them
    const gradeClassIds = new Set(
      classesRef.current.filter((c) => c.grade === grade).map((c) => c.id)
    );
    const toFlush: Array<{
      studentId: string;
      scores: Record<string, number | null>;
    }> = [];
    for (const [studentId, scores] of Array.from(
      pendingStudentPayloadsRef.current.entries()
    )) {
      const studentObj = studentsRef.current.find((s) => s.id === studentId);
      if (studentObj && gradeClassIds.has(studentObj.classId)) {
        const timer = pendingStudentTimersRef.current.get(studentId);
        if (timer !== undefined) {
          window.clearTimeout(timer);
          pendingStudentTimersRef.current.delete(studentId);
        }
        pendingStudentPayloadsRef.current.delete(studentId);
        pendingScoreBeforeRef.current.delete(studentId);
        toFlush.push({ studentId, scores });
      }
    }
    if (toFlush.length > 0) {
      await batchUpdateStudentsScoresDocs(targetUid, toFlush);
    }

    const nextMap = buildNextLockedMap(grade, true);
    const targetPeriodKey = activePeriodKeyRef.current;
    await setGradeScoresLockedDoc(targetUid, nextMap, targetPeriodKey);
    const nextCfg: AssessmentConfig = {
      ...configRef.current,
      scoresLocked: false,
      scoresLockedByGrade: nextMap,
    };
    configRef.current = nextCfg;
    setActiveConfigState(nextCfg);
    recordHistory(
      'scores_lock',
      `Perubahan Nilai · Kelas ${grade}`,
      `Mengunci perubahan nilai Kelas ${grade} pada Buku Nilai`
    );
  };

  const handleUnlockScores = async (
    grade: GradeLevel,
    password: string
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!currentUser) return { ok: false, error: 'Sesi login tidak aktif.' };
    if (
      !lockConfig.configured ||
      !lockConfig.lockPasswordHash ||
      !lockConfig.lockPasswordSalt
    ) {
      return {
        ok: false,
        error: 'Password kunci belum diatur oleh pemilik akun utama.',
      };
    }
    const valid = await verifyLockPassword(
      password,
      lockConfig.lockPasswordHash,
      lockConfig.lockPasswordSalt
    );
    if (!valid) {
      return { ok: false, error: 'Password kunci salah.' };
    }
    const targetUid = workspaceUidRef.current ?? currentUser.uid;
    const nextMap = buildNextLockedMap(grade, false);
    const targetPeriodKey = activePeriodKeyRef.current;
    await setGradeScoresLockedDoc(targetUid, nextMap, targetPeriodKey);
    const nextCfg: AssessmentConfig = {
      ...configRef.current,
      scoresLocked: false,
      scoresLockedByGrade: nextMap,
    };
    configRef.current = nextCfg;
    setActiveConfigState(nextCfg);
    recordHistory(
      'scores_unlock',
      `Perubahan Nilai · Kelas ${grade}`,
      `Membuka kunci perubahan nilai Kelas ${grade} pada Buku Nilai`
    );
    return { ok: true };
  };

  const handleUpdateScore = (
    studentId: string,
    colKey: string,
    value: number | null
  ) => {
    const currentStudent = studentsRef.current.find((s) => s.id === studentId);
    if (!currentStudent) return;
    const studentGrade = getGradeForClassId(currentStudent.classId);
    if (studentGrade !== null && isGradeLocked(configRef.current, studentGrade)) {
      return;
    }

    const beforeScores = cloneScoresSnapshot(currentStudent.scores);
    const nextScores = sanitizeScores({
      ...currentStudent.scores,
      [colKey]: value,
    });
    if (scoresEqual(beforeScores, nextScores)) return;

    pushHistoryEntry(
      {
        studentScoreChanges: [{ studentId, beforeScores, afterScores: nextScores }],
      },
      { type: 'score', key: `${studentId}::${colKey}`, windowMs: 1200 }
    );

    const nextStudents = studentsRef.current.map((s) =>
      s.id === studentId ? { ...s, scores: nextScores } : s
    );
    studentsRef.current = nextStudents;
    mergeActiveStudentsIntoAll(nextStudents);

    if (currentUser) {
      const targetUid = workspaceUidRef.current ?? currentUser.uid;
      if (!pendingScoreBeforeRef.current.has(studentId)) {
        pendingScoreBeforeRef.current.set(studentId, beforeScores);
      }
      const existingTimer = pendingStudentTimersRef.current.get(studentId);
      if (existingTimer !== undefined) {
        window.clearTimeout(existingTimer);
      }
      pendingStudentPayloadsRef.current.set(studentId, nextScores);
      const timerId = window.setTimeout(() => {
        pendingStudentTimersRef.current.delete(studentId);
        pendingStudentPayloadsRef.current.delete(studentId);
        const initialBefore = pendingScoreBeforeRef.current.get(studentId);
        pendingScoreBeforeRef.current.delete(studentId);
        updateStudentScoresDoc(targetUid, studentId, nextScores).catch(
          reportAsyncError
        );
        if (initialBefore) {
          const studentObj = studentsRef.current.find((s) => s.id === studentId);
          const classObj = studentObj
            ? classesRef.current.find((c) => c.id === studentObj.classId)
            : undefined;
          const changedParts: string[] = [];
          const keys = new Set([
            ...Object.keys(initialBefore),
            ...Object.keys(nextScores),
          ]);
          for (const k of keys) {
            const ov = initialBefore[k] ?? null;
            const nv = nextScores[k] ?? null;
            if (ov !== nv) {
              changedParts.push(
                `${formatScoreLabel(k)}: ${formatScoreVal(ov)} → ${formatScoreVal(nv)}`
              );
            }
          }
          if (changedParts.length > 0) {
            const targetLabel = studentObj
              ? classObj
                ? `${studentObj.name} (${classObj.name})`
                : studentObj.name
              : studentId;
            recordHistory(
              'score_update',
              targetLabel,
              changedParts.slice(0, 4).join(', ')
            );
          }
        }
      }, 450);
      pendingStudentTimersRef.current.set(studentId, timerId);
    }
  };

  const handleBulkUpdateColumnScores = (
    colKey: string,
    updates: Array<{ studentId: string; value: number | null }>
  ) => {
    const updateMap = new Map(updates.map((u) => [u.studentId, u.value]));
    const firestoreUpdates: Array<{
      studentId: string;
      scores: Record<string, number | null>;
    }> = [];
    const scoreChanges: StudentScoreChange[] = [];

    const nextStudents = studentsRef.current.map((s) => {
      if (!updateMap.has(s.id)) return s;
      const studentGrade = getGradeForClassId(s.classId);
      if (studentGrade !== null && isGradeLocked(configRef.current, studentGrade)) {
        return s;
      }
      const beforeScores = cloneScoresSnapshot(s.scores);
      const nextScores = sanitizeScores({
        ...s.scores,
        [colKey]: updateMap.get(s.id) ?? null,
      });
      if (scoresEqual(beforeScores, nextScores)) return s;
      const existingTimer = pendingStudentTimersRef.current.get(s.id);
      if (existingTimer !== undefined) {
        window.clearTimeout(existingTimer);
        pendingStudentTimersRef.current.delete(s.id);
      }
      pendingStudentPayloadsRef.current.delete(s.id);
      scoreChanges.push({
        studentId: s.id,
        beforeScores,
        afterScores: nextScores,
      });
      firestoreUpdates.push({ studentId: s.id, scores: nextScores });
      return {
        ...s,
        scores: nextScores,
      };
    });

    if (scoreChanges.length === 0) return;

    pushHistoryEntry({ studentScoreChanges: scoreChanges });
    studentsRef.current = nextStudents;
    mergeActiveStudentsIntoAll(nextStudents);

    if (currentUser && firestoreUpdates.length > 0) {
      const targetUid = workspaceUidRef.current ?? currentUser.uid;
      batchUpdateStudentsScoresDocs(targetUid, firestoreUpdates).catch(
        reportAsyncError
      );
      recordHistory(
        'bulk_score',
        `Kolom ${formatScoreLabel(colKey)}`,
        `Memperbarui nilai ${scoreChanges.length} murid sekaligus`
      );
    }
  };

  const handleReloadPreviousScores = (
    studentIds: string[]
  ): { updatedCount: number; matchedCount: number } => {
    if (!prevPeriodData || studentIds.length === 0) {
      return { updatedCount: 0, matchedCount: 0 };
    }
    const targetIdSet = new Set(studentIds);
    const activeClassMap = new Map(classesRef.current.map((c) => [c.id, c]));
    const updates: Array<{ studentId: string; value: number | null }> = [];
    let matchedCount = 0;
    let updatedCount = 0;

    for (const s of studentsRef.current) {
      if (!targetIdSet.has(s.id)) continue;
      let derivedPrev = prevPeriodData.finalByMappedId.get(s.id);
      if (derivedPrev === undefined) {
        const cls = activeClassMap.get(s.classId);
        if (cls) {
          const nisKey = `${cls.grade}::${s.nis.trim().toLowerCase()}::${s.name.trim().toLowerCase()}`;
          derivedPrev = prevPeriodData.finalByNisName.get(nisKey);
        }
      }
      if (derivedPrev === undefined) continue;
      matchedCount += 1;
      const existingPrev = s.scores?.NILAI_SEBELUMNYA;
      const studentGrade = getGradeForClassId(s.classId);
      const locked =
        studentGrade !== null && isGradeLocked(configRef.current, studentGrade);
      if (!locked && existingPrev !== derivedPrev) {
        updatedCount += 1;
      }
      updates.push({ studentId: s.id, value: derivedPrev });
    }

    if (updates.length > 0 && updatedCount > 0) {
      handleBulkUpdateColumnScores('NILAI_SEBELUMNYA', updates);
    }

    return { updatedCount, matchedCount };
  };

  const handleDeleteUhColumn = (grade: GradeLevel, colKey: string) => {
    if (isGradeLocked(configRef.current, grade)) return;
    const deletedIdx = Number(colKey.replace('UH', ''));
    const prevConfig = configRef.current;
    const currentCount = prevConfig.uhCountByGrade?.[grade] ?? 0;
    if (
      !Number.isInteger(deletedIdx) ||
      deletedIdx < 1 ||
      deletedIdx > currentCount
    ) {
      return;
    }

    const gradeClassIds = new Set(
      classes.filter((c) => c.grade === grade).map((c) => c.id)
    );

    const firestoreStudentUpdates: Array<{
      studentId: string;
      scores: Record<string, number | null>;
    }> = [];
    const scoreChanges: StudentScoreChange[] = [];

    const nextStudents = studentsRef.current.map((s) => {
      if (!gradeClassIds.has(s.classId)) return s;
      const existingTimer = pendingStudentTimersRef.current.get(s.id);
      if (existingTimer !== undefined) {
        window.clearTimeout(existingTimer);
        pendingStudentTimersRef.current.delete(s.id);
      }
      pendingStudentPayloadsRef.current.delete(s.id);
      const beforeScores = cloneScoresSnapshot(s.scores);
      const nextScores = { ...s.scores };
      for (let i = deletedIdx; i < currentCount; i++) {
        const nextKey = `UH${i + 1}`;
        const curKey = `UH${i}`;
        if (nextScores[nextKey] !== undefined) {
          nextScores[curKey] = nextScores[nextKey];
        } else {
          delete nextScores[curKey];
        }
      }
      delete nextScores[`UH${currentCount}`];
      const cleanScores = sanitizeScores(nextScores);
      if (!scoresEqual(beforeScores, cleanScores)) {
        scoreChanges.push({
          studentId: s.id,
          beforeScores,
          afterScores: cleanScores,
        });
      }
      firestoreStudentUpdates.push({ studentId: s.id, scores: cleanScores });
      return { ...s, scores: cleanScores };
    });

    const nextConfig = computeNextConfig(prevConfig, (prev) => {
      const prevCount = prev.uhCountByGrade?.[grade] ?? 0;
      if (deletedIdx < 1 || deletedIdx > prevCount) return prev;

      const prevTitles = { ...(prev.uhTitlesByGrade?.[grade] ?? {}) };
      const nextTitles: Record<string, string> = {};
      for (let i = 1; i < deletedIdx; i++) {
        const k = `UH${i}`;
        nextTitles[k] = prevTitles[k] || `UH ${i}`;
      }
      for (let i = deletedIdx; i < prevCount; i++) {
        const oldTitle = prevTitles[`UH${i + 1}`];
        nextTitles[`UH${i}`] =
          oldTitle && oldTitle !== `UH ${i + 1}` ? oldTitle : `UH ${i}`;
      }

      const shiftRegMap = (
        mapByGrade: Record<GradeLevel, Record<string, RegressionBounds>> | undefined
      ): Record<string, RegressionBounds> => {
        const prevReg = { ...(mapByGrade?.[grade] ?? {}) };
        const nextReg: Record<string, RegressionBounds> = { ...prevReg };
        for (let i = deletedIdx; i < prevCount; i++) {
          const nextBounds = prevReg[`UH${i + 1}`];
          if (nextBounds) {
            nextReg[`UH${i}`] = nextBounds;
          } else {
            delete nextReg[`UH${i}`];
          }
        }
        delete nextReg[`UH${prevCount}`];
        return nextReg;
      };

      const nextReg = shiftRegMap(prev.regressionByGrade);
      const nextRegPutra = shiftRegMap(prev.regressionByGradePutra);
      const nextRegPutri = shiftRegMap(prev.regressionByGradePutri);

      return {
        ...prev,
        uhCountByGrade: {
          ...prev.uhCountByGrade,
          [grade]: Math.max(0, prevCount - 1),
        },
        uhTitlesByGrade: {
          ...prev.uhTitlesByGrade,
          [grade]: nextTitles,
        },
        regressionByGrade: {
          ...prev.regressionByGrade,
          [grade]: nextReg,
        },
        regressionByGradePutra: {
          ...(prev.regressionByGradePutra ?? prev.regressionByGrade),
          [grade]: nextRegPutra,
        },
        regressionByGradePutri: {
          ...(prev.regressionByGradePutri ?? prev.regressionByGrade),
          [grade]: nextRegPutri,
        },
      };
    });

    pushHistoryEntry({
      beforeConfig: cloneConfigSnapshot(prevConfig),
      afterConfig: cloneConfigSnapshot(nextConfig),
      ...(scoreChanges.length > 0 ? { studentScoreChanges: scoreChanges } : {}),
    });

    studentsRef.current = nextStudents;
    mergeActiveStudentsIntoAll(nextStudents);

    if (currentUser && firestoreStudentUpdates.length > 0) {
      const targetUid = workspaceUidRef.current ?? currentUser.uid;
      batchUpdateStudentsScoresDocs(
        targetUid,
        firestoreStudentUpdates
      ).catch(reportAsyncError);
    }

    applyConfigToStateAndCloud(nextConfig, true, true);
    recordHistory(
      'uh_delete',
      `Kelas ${grade}`,
      `Menghapus kolom ${colKey} beserta pergeseran nilai`
    );
  };

  const handleSaveStudent = (data: {
    id?: string;
    nis: string;
    name: string;
    classId: string;
    scores: Record<string, number | null>;
  }) => {
    const dupCheck = findDuplicateStudent(
      students,
      data.nis,
      data.name,
      data.classId,
      data.id
    );
    if (dupCheck.isDuplicate) return;

    const cleanScores = sanitizeScores(data.scores);

    if (data.id) {
      const prevStudent = studentsRef.current.find((s) => s.id === data.id);
      const prevGrade = prevStudent
        ? getGradeForClassId(prevStudent.classId)
        : null;
      const nextGrade = getGradeForClassId(data.classId);
      const lockBlocksScoreEdit =
        (prevGrade !== null && isGradeLocked(configRef.current, prevGrade)) ||
        (nextGrade !== null && isGradeLocked(configRef.current, nextGrade));
      const effectiveScores =
        lockBlocksScoreEdit && prevStudent
          ? cloneScoresSnapshot(prevStudent.scores)
          : cleanScores;
      if (prevStudent && !scoresEqual(prevStudent.scores, effectiveScores)) {
        pushHistoryEntry({
          studentScoreChanges: [
            {
              studentId: data.id,
              beforeScores: cloneScoresSnapshot(prevStudent.scores),
              afterScores: effectiveScores,
            },
          ],
        });
      }
      const updatedStudent: Student = {
        id: data.id,
        nis: data.nis,
        name: data.name,
        classId: data.classId,
        periodKey: prevStudent?.periodKey ?? activePeriodKeyRef.current,
        scores: effectiveScores,
      };
      const nextStudents = studentsRef.current.map((s) =>
        s.id === data.id ? updatedStudent : s
      );
      studentsRef.current = nextStudents;
      mergeActiveStudentsIntoAll(nextStudents);
      if (currentUser) {
        const targetUid = workspaceUidRef.current ?? currentUser.uid;
        updateStudentProfileDoc(targetUid, updatedStudent).catch(
          reportAsyncError
        );
        const classObj = classesRef.current.find((c) => c.id === data.classId);
        recordHistory(
          'student_update',
          data.name,
          classObj
            ? `Data/nilai diperbarui (${classObj.name})`
            : 'Data/nilai murid diperbarui'
        );
      }
      return;
    }

    const newStudent: Student = {
      id: `std-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      nis: data.nis,
      name: data.name,
      classId: data.classId,
      periodKey: activePeriodKeyRef.current,
      scores: cleanScores,
    };
    setAllStudents((prev) => [...prev, newStudent]);
    if (currentUser) {
      const targetUid = workspaceUidRef.current ?? currentUser.uid;
      createStudentDoc(targetUid, newStudent).catch(reportAsyncError);
      const classObj = classesRef.current.find((c) => c.id === data.classId);
      recordHistory(
        'student_create',
        newStudent.name,
        classObj
          ? `Ditambahkan ke kelas ${classObj.name} (NIS: ${newStudent.nis})`
          : `Murid baru ditambahkan (NIS: ${newStudent.nis})`
      );
    }
  };

  const handleDeleteStudent = (studentId: string) => {
    const existingTimer = pendingStudentTimersRef.current.get(studentId);
    if (existingTimer !== undefined) {
      window.clearTimeout(existingTimer);
      pendingStudentTimersRef.current.delete(studentId);
    }
    pendingStudentPayloadsRef.current.delete(studentId);
    pendingScoreBeforeRef.current.delete(studentId);
    const removedStudent = studentsRef.current.find((s) => s.id === studentId);
    setAllStudents((prev) => prev.filter((s) => s.id !== studentId));
    if (currentUser) {
      const targetUid = workspaceUidRef.current ?? currentUser.uid;
      deleteStudentDoc(targetUid, studentId).catch(reportAsyncError);
      const classObj = removedStudent
        ? classesRef.current.find((c) => c.id === removedStudent.classId)
        : undefined;
      recordHistory(
        'student_delete',
        removedStudent?.name ?? 'Murid',
        classObj
          ? `Dihapus dari kelas ${classObj.name}`
          : 'Data murid dihapus'
      );
    }
  };

  const handleCreateClass = (data: {
    name: string;
    baseName?: string;
    gender?: ClassGender;
    grade: GradeLevel;
    subject: string;
    kkm: number;
  }) => {
    const primarySubject = data.subject?.trim() || activeSubject;
    const newClass: ClassRoom = {
      id: `cls-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: data.name,
      ...(data.baseName ? { baseName: data.baseName } : {}),
      ...(data.gender ? { gender: data.gender } : {}),
      grade: data.grade,
      subject: primarySubject,
      subjects: [primarySubject],
      kkm: data.kkm,
      periodKey: activePeriodKeyRef.current,
      createdAt: new Date().toISOString(),
    };
    setAllClasses((prev) => [...prev, newClass]);
    setSelectedGrade(data.grade);
    setSelectedClassIds([newClass.id]);
    if (currentUser) {
      const targetUid = workspaceUidRef.current ?? currentUser.uid;
      createClassDoc(targetUid, newClass).catch(reportAsyncError);
      recordHistory(
        'class_create',
        newClass.name,
        `Kelas baru dibuat (${newClass.subject}, KKM ${newClass.kkm})`
      );
    }
  };

  const handleUpdateClass = (
    id: string,
    data: {
      name: string;
      baseName?: string;
      gender?: ClassGender;
      grade: GradeLevel;
      subject: string;
      kkm: number;
    }
  ) => {
    setAllClasses((prev) =>
      prev.map((c) => (c.id === id ? { ...c, ...data } : c))
    );
    if (currentUser) {
      const targetUid = workspaceUidRef.current ?? currentUser.uid;
      updateClassDoc(targetUid, id, data).catch(reportAsyncError);
    }
  };

  const handleUpdateClassSubjects = (id: string, subjects: string[]) => {
    const cleanSubjects = Array.from(
      new Set(subjects.map((s) => s.trim()).filter(Boolean))
    );
    if (cleanSubjects.length === 0) return;
    const targetClass = allClasses.find((c) => c.id === id);
    setAllClasses((prev) =>
      prev.map((c) =>
        c.id === id
          ? { ...c, subject: cleanSubjects[0], subjects: cleanSubjects }
          : c
      )
    );
    if (currentUser) {
      const targetUid = workspaceUidRef.current ?? currentUser.uid;
      updateClassSubjectsDoc(
        targetUid,
        id,
        cleanSubjects,
        targetClass?.subject
      ).catch(reportAsyncError);
    }
  };

  const handleDeleteClass = (id: string) => {
    if (classes.length <= 1) return;
    const removedClass = classesRef.current.find((c) => c.id === id);
    const studentIdsInClass = students
      .filter((s) => s.classId === id)
      .map((s) => s.id);
    for (const sid of studentIdsInClass) {
      const existingTimer = pendingStudentTimersRef.current.get(sid);
      if (existingTimer !== undefined) {
        window.clearTimeout(existingTimer);
        pendingStudentTimersRef.current.delete(sid);
      }
      pendingStudentPayloadsRef.current.delete(sid);
      pendingScoreBeforeRef.current.delete(sid);
    }
    setAllClasses((prev) => prev.filter((c) => c.id !== id));
    setAllStudents((prev) => prev.filter((s) => s.classId !== id));
    if (currentUser) {
      const targetUid = workspaceUidRef.current ?? currentUser.uid;
      deleteClassAndStudents(targetUid, id, studentIdsInClass).catch(
        reportAsyncError
      );
      recordHistory(
        'class_delete',
        removedClass?.name ?? 'Kelas',
        `Kelas dihapus beserta ${studentIdsInClass.length} murid`
      );
    }
  };

  const handleBulkAddStudents = (
    classId: string,
    items: Array<{ nis: string; name: string }>
  ) => {
    const addedStudents: Student[] = [];
    const working = [...students];
    for (const item of items) {
      const dup = findDuplicateStudent(working, item.nis, item.name, classId);
      if (!dup.isDuplicate) {
        const created: Student = {
          id: `std-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          nis: item.nis.trim(),
          name: item.name.trim(),
          classId,
          periodKey: activePeriodKeyRef.current,
          scores: {},
        };
        working.push(created);
        addedStudents.push(created);
      }
    }
    if (addedStudents.length === 0) return;
    setAllStudents((prev) => [...prev, ...addedStudents]);
    if (currentUser) {
      const targetUid = workspaceUidRef.current ?? currentUser.uid;
      batchCreateStudentDocs(targetUid, addedStudents).catch(
        reportAsyncError
      );
      const classObj = classesRef.current.find((c) => c.id === classId);
      recordHistory(
        'student_bulk_add',
        classObj?.name ?? 'Kelas',
        `Menambahkan ${addedStudents.length} murid secara massal`
      );
    }
  };

  const openAddStudentModal = (preferredClassId?: string) => {
    setEditingStudent(null);
    const gradeFallback =
      classes.find((c) => c.grade === selectedGrade)?.id ?? classes[0]?.id ?? '';
    const resolvedClass =
      preferredClassId && preferredClassId !== 'ALL_IN_GRADE'
        ? preferredClassId
        : selectedClassIds && selectedClassIds.length === 1
        ? selectedClassIds[0]
        : gradeFallback;
    setModalDefaultClassId(resolvedClass);
    setStudentModalOpen(true);
  };

  const openEditStudentModal = (student: Student) => {
    setEditingStudent(student);
    setModalDefaultClassId(student.classId);
    setStudentModalOpen(true);
  };

  if (!authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F4F6F9] text-sm text-slate-600">
        Memuat sesi akun...
      </div>
    );
  }

  if (!currentUser) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#F4F6F9] px-4 py-12">
        <div className="w-full max-w-md rounded-2xl border border-slate-200/90 bg-white p-8 shadow-sm">
          <div className="border-b border-slate-100 pb-5">
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
              Skala Akademik
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-500">
              Masuk menggunakan username atau email serta password Anda.
            </p>
          </div>

          <form onSubmit={handleSignIn} className="mt-6 space-y-4">
            <div>
              <label
                htmlFor="login-identifier"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Username / Email
              </label>
              <input
                id="login-identifier"
                type="text"
                value={loginIdentifier}
                onChange={(e) => {
                  setLoginIdentifier(e.target.value);
                  setAuthError(null);
                }}
                placeholder="username atau email@domain.com"
                autoComplete="username"
                className="w-full rounded-lg border border-slate-200 bg-[#F8FAFC] px-3.5 py-2.5 text-sm text-slate-900 outline-none transition-colors focus:border-brand-700 focus:bg-white focus:ring-2 focus:ring-brand-700/15"
              />
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Password
              </label>
              <div className="relative">
                <input
                  id="login-password"
                  type={showLoginPassword ? 'text' : 'password'}
                  value={loginPassword}
                  onChange={(e) => {
                    setLoginPassword(e.target.value);
                    setAuthError(null);
                  }}
                  placeholder="Masukkan password"
                  autoComplete="current-password"
                  className="w-full rounded-lg border border-slate-200 bg-[#F8FAFC] py-2.5 pr-10 pl-3.5 text-sm text-slate-900 outline-none transition-colors focus:border-brand-700 focus:bg-white focus:ring-2 focus:ring-brand-700/15"
                />
                <button
                  type="button"
                  onClick={() => setShowLoginPassword((prev) => !prev)}
                  className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 transition-colors hover:text-slate-700"
                  aria-label={
                    showLoginPassword ? 'Sembunyikan password' : 'Lihat password'
                  }
                >
                  {showLoginPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            {authError && (
              <div className="rounded-lg border border-red-200/80 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
                {authError}
              </div>
            )}

            <button
              type="submit"
              disabled={isSigningIn}
              className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg bg-brand-700 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-brand-800 disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              <LogIn className="h-4 w-4" />
              {isSigningIn ? 'Memeriksa...' : 'Masuk'}
            </button>

            <p className="pt-1 text-center text-[11px] text-slate-400">
              Superadmin masuk menggunakan email dan password pada kolom di atas.
            </p>
          </form>
        </div>
      </div>
    );
  }

  if (accountDisabled) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F4F6F9] px-4">
        <div className="w-full max-w-md rounded-2xl border border-slate-200/90 bg-white p-7 shadow-sm">
          <h1 className="text-base font-semibold text-slate-900">
            Akun Dinonaktifkan
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            {userProfile?.workspaceOwnerId
              ? 'Akses akun Anda ke mapel ini telah dinonaktifkan atau dicabut oleh pemilik akun utama.'
              : 'Akses akun Anda telah dinonaktifkan oleh Superadmin. Silakan hubungi Superadmin untuk mengaktifkan kembali akun Anda.'}
          </p>
          <button
            type="button"
            onClick={handleSignOut}
            className="mt-5 inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
          >
            <LogOut className="h-4 w-4" />
            Keluar
          </button>
        </div>
      </div>
    );
  }

  if (!workspaceReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F4F6F9] text-sm text-slate-600">
        Menyiapkan data nilai dari Firestore...
      </div>
    );
  }

  const isSuperAdmin =
    userProfile?.role === 'superadmin' ||
    currentUser.email?.toLowerCase() === SUPERADMIN_EMAIL;
  const isCollaborator = Boolean(userProfile?.workspaceOwnerId);
  const isSupervisorCollaborator =
    isCollaborator && userProfile?.memberRole === 'supervisor';
  const isGuruCollaborator = isCollaborator && !isSupervisorCollaborator;

  const navItems: { id: ActiveTab; label: string }[] = [
    { id: 'gradebook', label: 'Buku Nilai' },
    { id: 'regression', label: 'Formula' },
    ...(!isGuruCollaborator
      ? [{ id: 'classes' as ActiveTab, label: 'Manajemen Kelas' }]
      : []),
    { id: 'missing', label: 'Belum Input' },
    { id: 'history', label: 'History' },
    { id: 'settings', label: 'Setting' },
    ...(isSuperAdmin
      ? [{ id: 'users' as ActiveTab, label: 'Manajemen Akun' }]
      : []),
  ];

  const userDisplayLabel =
    userProfile?.displayName ||
    userProfile?.username ||
    currentUser.email ||
    'Pengguna';

  const hasCustomSubject =
    Boolean(userProfile?.subjectRole) &&
    userProfile?.subjectRole !== 'Superadmin';

  const roleDisplayLabel = isSuperAdmin
    ? hasCustomSubject
      ? `Superadmin · ${userProfile?.subjectRole}`
      : 'Superadmin'
    : isSupervisorCollaborator
    ? `Supervisor ${userProfile?.subjectRole ?? DEFAULT_SUBJECT}`
    : `Guru ${userProfile?.subjectRole ?? DEFAULT_SUBJECT}`;

  const teacherDefaultSubject = activeSubject;

  return (
    <div className="flex min-h-screen flex-col bg-[#F4F6F9] text-slate-900">
      {/* Top Bar Contract: 3 clean zones separated by gap-8 */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-8 px-6 py-3">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('gradebook');
            }}
            className="flex items-center gap-2.5 shrink-0 transition-opacity hover:opacity-85"
          >
            {schoolBranding.schoolLogo ||
            schoolBranding.schoolName ||
            schoolBranding.schoolMotto ? (
              <>
                {schoolBranding.schoolLogo ? (
                  <img
                    src={schoolBranding.schoolLogo}
                    alt={schoolBranding.schoolName || 'Logo sekolah'}
                    className="h-9 w-9 shrink-0 rounded-lg object-contain"
                  />
                ) : (
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
                    <School className="h-4 w-4" />
                  </span>
                )}
                <div className="min-w-0 leading-tight">
                  <div className="max-w-[200px] truncate font-display text-[15px] font-bold tracking-tight text-slate-900 sm:max-w-[240px]">
                    {schoolBranding.schoolName || 'Skala Akademik'}
                  </div>
                  {schoolBranding.schoolMotto && (
                    <div className="max-w-[200px] truncate text-[11px] font-normal text-slate-500 sm:max-w-[240px]">
                      {schoolBranding.schoolMotto}
                    </div>
                  )}
                </div>
              </>
            ) : (
              <span className="font-display text-[17px] font-bold tracking-tight text-slate-900 whitespace-nowrap">
                Skala Akademik
              </span>
            )}
          </a>

          <nav
            className="hidden items-center gap-6 lg:gap-7 md:flex"
            aria-label="Navigasi utama"
          >
            {navItems.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`relative py-2 text-[13px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'text-brand-700'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 -bottom-[13px] h-[2px] rounded-full bg-brand-700"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <span
              className="hidden max-w-[230px] truncate text-xs text-slate-500 sm:inline"
              title={`${userDisplayLabel} · ${roleDisplayLabel}`}
            >
              <span className="font-medium text-slate-700">
                {userDisplayLabel}
              </span>{' '}
              <span aria-hidden="true">·</span> {roleDisplayLabel}
            </span>
            <button
              type="button"
              onClick={handleSignOut}
              title="Keluar akun"
              aria-label="Keluar akun"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <LogOut className="h-3.5 w-3.5 text-slate-500" />
              <span className="hidden sm:inline">Keluar</span>
            </button>
          </div>
        </div>

        <div className="flex items-center gap-5 overflow-x-auto border-t border-slate-100 px-6 py-2 md:hidden">
          {navItems.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`border-b-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  isActive
                    ? 'border-brand-700 text-brand-700'
                    : 'border-transparent text-slate-500 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1440px] flex-1 px-6 py-7">
        {activeTab === 'gradebook' && (
          <GradeBookView
            classes={classes}
            students={students}
            computedRows={computedVisibleRows}
            config={config}
            selectedGrade={selectedGrade}
            selectedClassIds={selectedClassIds}
            onSelectGrade={handleSelectGrade}
            onChangeSelectedClassIds={setSelectedClassIds}
            onUpdateConfig={handleUpdateConfig}
            onUpdateScore={handleUpdateScore}
            onBulkUpdateScores={handleBulkUpdateColumnScores}
            onDeleteUhColumn={handleDeleteUhColumn}
            onAddStudentClick={() => openAddStudentModal()}
            canUndo={undoStack.length > 0}
            canRedo={redoStack.length > 0}
            undoCount={undoStack.length}
            redoCount={redoStack.length}
            onUndo={handleUndo}
            onRedo={handleRedo}
            scoresLocked={isGradeLocked(config, selectedGrade)}
            lockPasswordConfigured={lockConfig.configured}
            onLockScores={() => handleLockScores(selectedGrade)}
            onUnlockScores={(pw) => handleUnlockScores(selectedGrade, pw)}
            onOpenSettingsClick={() => setActiveTab('settings')}
            activeSubject={activeSubject}
            previousPeriodLabel={
              previousPeriod
                ? `${previousPeriod.academicYear} ${previousPeriod.semester}`
                : null
            }
            canReloadPreviousScores={Boolean(
              prevPeriodData && prevPeriodData.sourceClasses.length > 0
            )}
            onReloadPreviousScores={handleReloadPreviousScores}
          />
        )}

        {activeTab === 'regression' && (
          <RegressionAndFormulaView
            classes={classes}
            students={students}
            config={config}
            selectedGrade={selectedGrade}
            onSelectGrade={handleSelectGrade}
            onUpdateConfig={handleUpdateConfig}
          />
        )}

        {activeTab === 'classes' && !isGuruCollaborator && (
          <ClassManagementView
            classes={classes}
            students={students}
            onCreateClass={handleCreateClass}
            onUpdateClass={handleUpdateClass}
            onUpdateClassSubjects={handleUpdateClassSubjects}
            onDeleteClass={handleDeleteClass}
            onBulkAddStudentsClick={(cls) => setBulkPasteClass(cls)}
            onEditStudentClick={openEditStudentModal}
            onDeleteStudent={handleDeleteStudent}
            defaultSubject={teacherDefaultSubject}
          />
        )}

        {activeTab === 'missing' && (
          <BelumInputView
            classes={classes}
            students={students}
            config={config}
            onUpdateScore={handleUpdateScore}
            onOpenClassInGradebook={(cls) => {
              setSelectedGrade(cls.grade);
              setSelectedClassIds([cls.id]);
              setActiveTab('gradebook');
            }}
            onOpenClassManagement={
              isGuruCollaborator ? undefined : () => setActiveTab('classes')
            }
          />
        )}

        {activeTab === 'history' && (
          <HistoryView
            workspaceUid={workspaceUidRef.current ?? currentUser.uid}
            currentUid={currentUser.uid}
            activeSubject={activeSubject}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsView
            currentUser={currentUser}
            userProfile={userProfile}
            classes={classes}
            onProfileUpdated={(patch) => {
              if (
                patch.subjectRole &&
                patch.subjectRole !== userProfile?.subjectRole
              ) {
                setSelectedClassIds(null);
              }
              setUserProfile((prev) => (prev ? { ...prev, ...patch } : prev));
            }}
            lockPasswordConfigured={lockConfig.configured}
            workspaceUid={workspaceUidRef.current ?? currentUser.uid}
            subjectLocked={Boolean(masterConfig.subjectLocked)}
            onSubjectLockUpdated={(locked: boolean) => {
              setMasterConfig((prev) => ({
                ...prev,
                subjectLocked: locked,
              }));
              if (
                activePeriodKeyRef.current === DEFAULT_PERIOD_KEY &&
                lastCommittedConfigRef.current
              ) {
                lastCommittedConfigRef.current = {
                  ...lastCommittedConfigRef.current,
                  subjectLocked: locked,
                };
              }
            }}
            academicYear={config.academicYear}
            semester={config.semester}
            academicPeriodLocked={config.academicPeriodLocked}
            academicPeriods={config.academicPeriods}
            onAcademicPeriodUpdated={(period: {
              academicYear: string;
              semester: AcademicSemester;
              academicPeriodLocked: boolean;
              academicPeriods?: AcademicPeriodEntry[];
            }) => {
              setMasterConfig((prev) => ({
                ...prev,
                academicYear: period.academicYear,
                semester: period.semester,
                academicPeriodLocked: period.academicPeriodLocked,
                ...(period.academicPeriods
                  ? { academicPeriods: period.academicPeriods }
                  : {}),
              }));
              if (
                activePeriodKeyRef.current === DEFAULT_PERIOD_KEY &&
                lastCommittedConfigRef.current
              ) {
                lastCommittedConfigRef.current = {
                  ...lastCommittedConfigRef.current,
                  academicYear: period.academicYear,
                  semester: period.semester,
                  academicPeriodLocked: period.academicPeriodLocked,
                  ...(period.academicPeriods
                    ? { academicPeriods: period.academicPeriods }
                    : {}),
                };
              }
            }}
            schoolBranding={schoolBranding}
            onSchoolBrandingUpdated={setSchoolBranding}
          />
        )}

        {activeTab === 'users' && isSuperAdmin && (
          <UserManagementView currentUid={currentUser.uid} />
        )}
      </main>

      <footer className="mt-10 border-t border-slate-200/80 bg-white">
        <div className="mx-auto flex max-w-[1440px] items-center justify-center px-6 py-4 text-center text-xs text-slate-400">
          <span>copyright © FHS Manajemen Nilai V.5.17 2026</span>
        </div>
      </footer>

      <StudentModal
        isOpen={studentModalOpen}
        onClose={() => setStudentModalOpen(false)}
        onSave={handleSaveStudent}
        classes={classes}
        existingStudents={students}
        config={config}
        editingStudent={editingStudent}
        defaultClassId={modalDefaultClassId}
      />

      <BulkPasteStudentsModal
        isOpen={bulkPasteClass !== null}
        onClose={() => setBulkPasteClass(null)}
        targetClass={bulkPasteClass}
        existingStudents={students}
        onBulkAdd={handleBulkAddStudents}
      />
    </div>
  );
}
