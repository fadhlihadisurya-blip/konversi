import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BookOpen,
  Check,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import {
  ClassGender,
  ClassRoom,
  getClassSubjects,
  GradeLevel,
  Student,
  TEACHER_SUBJECT_ROLES,
} from '../types/academic';
import {
  formatClassFullName,
  GRADE_LEVELS,
  normalizeClassBaseName,
  normalizeText,
  parseClassParts,
} from '../utils/gradeMath';

interface ClassManagementViewProps {
  classes: ClassRoom[];
  students: Student[];
  onCreateClass: (data: {
    name: string;
    baseName?: string;
    gender?: ClassGender;
    grade: GradeLevel;
    subject: string;
    kkm: number;
  }) => void;
  onUpdateClass: (
    id: string,
    data: {
      name: string;
      baseName?: string;
      gender?: ClassGender;
      grade: GradeLevel;
      subject: string;
      kkm: number;
    }
  ) => void;
  onUpdateClassSubjects: (id: string, subjects: string[]) => void;
  onDeleteClass: (id: string) => void;
  onBulkAddStudentsClick: (classRoom: ClassRoom) => void;
  onEditStudentClick: (student: Student) => void;
  onDeleteStudent: (studentId: string) => void;
  defaultSubject?: string;
}

const GENDER_OPTIONS: ClassGender[] = ['Putra', 'Putri'];

export const ClassManagementView: React.FC<ClassManagementViewProps> = ({
  classes,
  students,
  onCreateClass,
  onUpdateClass,
  onUpdateClassSubjects,
  onDeleteClass,
  onBulkAddStudentsClick,
  onEditStudentClick,
  onDeleteStudent,
  defaultSubject = '',
}) => {
  const [activeClassId, setActiveClassId] = useState<string>(classes[0]?.id ?? '');
  const [newClassName, setNewClassName] = useState('');
  const [newGrade, setNewGrade] = useState<GradeLevel>(10);
  const [newGender, setNewGender] = useState<ClassGender>('Putra');
  const [newKkm, setNewKkm] = useState('75');
  const [classError, setClassError] = useState<string | null>(null);

  const [editingClassId, setEditingClassId] = useState<string | null>(null);
  const [editClassName, setEditClassName] = useState('');
  const [editGrade, setEditGrade] = useState<GradeLevel>(10);
  const [editGender, setEditGender] = useState<ClassGender>('Putra');
  const [editSubject, setEditSubject] = useState('');
  const [editKkm, setEditKkm] = useState('75');
  const [editError, setEditError] = useState<string | null>(null);
  const [pendingDeleteClass, setPendingDeleteClass] = useState<{
    id: string;
    name: string;
    grade: GradeLevel;
    studentCount: number;
  } | null>(null);
  const [subjectsModalClass, setSubjectsModalClass] = useState<ClassRoom | null>(
    null
  );
  const [checkedSubjects, setCheckedSubjects] = useState<string[]>([]);
  const [customSubjectInput, setCustomSubjectInput] = useState('');
  const [subjectsModalError, setSubjectsModalError] = useState<string | null>(
    null
  );

  useEffect(() => {
    if (!pendingDeleteClass && !subjectsModalClass) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPendingDeleteClass(null);
        setSubjectsModalClass(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pendingDeleteClass, subjectsModalClass]);

  const selectedClass = useMemo(
    () => classes.find((c) => c.id === activeClassId) ?? classes[0] ?? null,
    [classes, activeClassId]
  );

  const classStudents = useMemo(() => {
    if (!selectedClass) return [];
    return students.filter((s) => s.classId === selectedClass.id);
  }, [students, selectedClass]);

  const duplicateAudit = useMemo(() => {
    const seenNis = new Map<string, Student>();
    const seenNameClass = new Map<string, Student>();
    let conflicts = 0;

    for (const s of students) {
      const nNis = normalizeText(s.nis);
      const nKey = `${normalizeText(s.name)}__${s.classId}`;
      if (seenNis.has(nNis) || seenNameClass.has(nKey)) {
        conflicts++;
      }
      seenNis.set(nNis, s);
      seenNameClass.set(nKey, s);
    }
    return conflicts;
  }, [students]);

  const createPreviewName = useMemo(
    () => formatClassFullName(newGrade, newClassName, newGender),
    [newGrade, newClassName, newGender]
  );

  const editPreviewName = useMemo(
    () => formatClassFullName(editGrade, editClassName, editGender),
    [editGrade, editClassName, editGender]
  );

  const handleCreateClass = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanBase = normalizeClassBaseName(newGrade, newClassName);
    const fullName = formatClassFullName(newGrade, newClassName, newGender);
    if (!cleanBase || !fullName) {
      setClassError('Nama kelas wajib diisi.');
      return;
    }
    const exists = classes.some(
      (c) => normalizeText(c.name) === normalizeText(fullName)
    );
    if (exists) {
      setClassError(`Kelas "${fullName}" sudah ada.`);
      return;
    }
    const kkmVal = Math.max(0, Math.min(100, Number(newKkm) || 75));
    onCreateClass({
      name: fullName,
      baseName: cleanBase,
      gender: newGender,
      grade: newGrade,
      subject: defaultSubject.trim() || 'Mata Pelajaran Umum',
      kkm: kkmVal,
    });
    setNewClassName('');
    setNewKkm('75');
    setClassError(null);
  };

  const startEditClass = (cls: ClassRoom) => {
    const parts = parseClassParts(cls);
    setEditingClassId(cls.id);
    setEditClassName(parts.baseName);
    setEditGrade(parts.grade);
    setEditGender(parts.gender);
    setEditSubject(cls.subject);
    setEditKkm(String(cls.kkm));
    setEditError(null);
  };

  const saveEditClass = (id: string) => {
    const cleanBase = normalizeClassBaseName(editGrade, editClassName);
    const fullName = formatClassFullName(editGrade, editClassName, editGender);
    if (!cleanBase || !fullName) {
      setEditError('Nama kelas wajib diisi.');
      return;
    }
    const duplicate = classes.some(
      (c) => c.id !== id && normalizeText(c.name) === normalizeText(fullName)
    );
    if (duplicate) {
      setEditError(`Kelas "${fullName}" sudah ada.`);
      return;
    }

    onUpdateClass(id, {
      name: fullName,
      baseName: cleanBase,
      gender: editGender,
      grade: editGrade,
      subject: editSubject.trim() || 'Mata Pelajaran Umum',
      kkm: Math.max(0, Math.min(100, Number(editKkm) || 75)),
    });
    setEditingClassId(null);
    setEditError(null);
  };

  const openSubjectsModal = (cls: ClassRoom) => {
    setCheckedSubjects(getClassSubjects(cls));
    setCustomSubjectInput('');
    setSubjectsModalError(null);
    setSubjectsModalClass(cls);
  };

  const toggleCheckedSubject = (subjectName: string) => {
    const key = subjectName.trim().toLowerCase();
    setSubjectsModalError(null);
    setCheckedSubjects((prev) => {
      const exists = prev.some((s) => s.trim().toLowerCase() === key);
      if (exists) {
        return prev.filter((s) => s.trim().toLowerCase() !== key);
      }
      return [...prev, subjectName.trim()];
    });
  };

  const handleAddCustomSubjectOption = () => {
    const trimmed = customSubjectInput.trim();
    if (!trimmed) return;
    if (trimmed.toLowerCase() === 'superadmin') {
      setSubjectsModalError('Nama mata pelajaran tidak valid.');
      return;
    }
    if (trimmed.length > 100) {
      setSubjectsModalError('Nama mata pelajaran maksimal 100 karakter.');
      return;
    }
    const key = trimmed.toLowerCase();
    setSubjectsModalError(null);
    setCheckedSubjects((prev) =>
      prev.some((s) => s.trim().toLowerCase() === key) ? prev : [...prev, trimmed]
    );
    setCustomSubjectInput('');
  };

  const handleSaveClassSubjects = () => {
    if (!subjectsModalClass) return;
    if (checkedSubjects.length === 0) {
      setSubjectsModalError('Pilih minimal 1 mata pelajaran untuk kelas ini.');
      return;
    }
    onUpdateClassSubjects(subjectsModalClass.id, checkedSubjects);
    setSubjectsModalClass(null);
  };

  const modalSubjectOptions = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    const push = (val: string) => {
      const trimmed = val.trim();
      if (!trimmed) return;
      const key = trimmed.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        out.push(trimmed);
      }
    };
    for (const s of TEACHER_SUBJECT_ROLES) push(s);
    if (subjectsModalClass) {
      for (const s of getClassSubjects(subjectsModalClass)) push(s);
    }
    for (const s of checkedSubjects) push(s);
    return out;
  }, [subjectsModalClass, checkedSubjects]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 border-b border-slate-200/80 pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Manajemen Kelas &amp; Daftar Murid
          </h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="tabular-nums">{classes.length} Kelas Aktif</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{students.length} Total Murid</span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
              <ShieldCheck className="h-3.5 w-3.5" />
              {duplicateAudit === 0
                ? 'Validasi Bebas Duplikasi Aktif (0 Data Kembar)'
                : `${duplicateAudit} Konflik Terdeteksi`}
            </span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Column: Class Directory + Create Form */}
        <div className="space-y-5 lg:col-span-4">
          <div className="rounded-xl border border-slate-200/80 bg-white p-5">
            <h2 className="text-sm font-semibold text-slate-900">Buat Kelas Baru</h2>
            <form onSubmit={handleCreateClass} className="mt-3.5 space-y-3.5">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    Tingkat
                  </label>
                  <select
                    value={newGrade}
                    onChange={(e) => {
                      setNewGrade(Number(e.target.value) as GradeLevel);
                      setClassError(null);
                    }}
                    className="w-full rounded-lg border border-slate-200 bg-[#F8FAFC] px-2.5 py-2 text-sm text-slate-900 outline-none transition-colors focus:border-brand-700 focus:bg-white focus:ring-2 focus:ring-brand-700/15"
                  >
                    {GRADE_LEVELS.map((g) => (
                      <option key={g} value={g}>
                        Kelas {g}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    Jenis Kelamin
                  </label>
                  <div
                    className="grid grid-cols-2 gap-1 rounded-lg border border-slate-200 bg-[#F1F4F8] p-1"
                    role="group"
                    aria-label="Pilih Jenis Kelamin Kelas"
                  >
                    {GENDER_OPTIONS.map((gender) => {
                      const active = newGender === gender;
                      return (
                        <button
                          key={gender}
                          type="button"
                          onClick={() => {
                            setNewGender(gender);
                            setClassError(null);
                          }}
                          className={`rounded-md py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                            active
                              ? 'bg-white text-brand-700 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {gender}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div className="col-span-2">
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    Nama
                  </label>
                  <input
                    type="text"
                    value={newClassName}
                    onChange={(e) => {
                      setNewClassName(e.target.value);
                      setClassError(null);
                    }}
                    placeholder="Contoh: MIPA 1"
                    className="w-full rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-sm text-slate-900 outline-none transition-colors focus:border-brand-700 focus:bg-white focus:ring-2 focus:ring-brand-700/15"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    KKM
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={newKkm}
                    onChange={(e) => setNewKkm(e.target.value)}
                    className="no-spinner w-full rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-right font-mono text-sm tabular-nums text-slate-900 outline-none transition-colors focus:border-brand-700 focus:bg-white focus:ring-2 focus:ring-brand-700/15"
                  />
                </div>
              </div>

              <div className="rounded-lg border border-slate-200/80 bg-[#F8FAFC] px-3 py-2 text-xs text-slate-500">
                Nama kelas:{' '}
                <strong className="font-semibold text-brand-800">
                  {createPreviewName || `${newGrade} MIPA 1 ${newGender}`}
                </strong>
              </div>

              {classError && (
                <div className="flex items-center gap-1.5 text-xs text-red-600">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  <span>{classError}</span>
                </div>
              )}

              <button
                type="submit"
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-brand-700 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-brand-800"
              >
                <Plus className="h-3.5 w-3.5" />
                Tambah Kelas
              </button>
            </form>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white">
            <div className="border-b border-slate-200/80 bg-[#F7F9FB] px-5 py-3">
              <h2 className="text-xs font-semibold text-slate-700">Daftar Kelas</h2>
            </div>

            {classes.length === 0 ? (
              <div className="p-5 text-center text-xs text-slate-500">
                Belum ada kelas terdaftar.
              </div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {classes.map((cls) => {
                  const count = students.filter((s) => s.classId === cls.id).length;
                  const isSelected = selectedClass?.id === cls.id;
                  const isEditing = editingClassId === cls.id;

                  return (
                    <li
                      key={cls.id}
                      className={`px-5 py-3.5 transition-colors ${
                        isSelected ? 'bg-brand-50/70' : 'hover:bg-[#F8FAFC]'
                      }`}
                    >
                      {isEditing ? (
                        <div className="space-y-2.5">
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className="mb-1 block text-[11px] font-medium text-slate-500">
                                Tingkat
                              </label>
                              <select
                                value={editGrade}
                                onChange={(e) => {
                                  setEditGrade(Number(e.target.value) as GradeLevel);
                                  setEditError(null);
                                }}
                                className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-800 outline-none focus:border-brand-700"
                              >
                                {GRADE_LEVELS.map((g) => (
                                  <option key={g} value={g}>
                                    Kelas {g}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div>
                              <label className="mb-1 block text-[11px] font-medium text-slate-500">
                                Jenis Kelamin
                              </label>
                              <div
                                className="grid grid-cols-2 gap-1 rounded-md border border-slate-200 bg-[#F1F4F8] p-0.5"
                                role="group"
                                aria-label="Pilih Jenis Kelamin"
                              >
                                {GENDER_OPTIONS.map((gender) => {
                                  const active = editGender === gender;
                                  return (
                                    <button
                                      key={gender}
                                      type="button"
                                      onClick={() => {
                                        setEditGender(gender);
                                        setEditError(null);
                                      }}
                                      className={`rounded py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                                        active
                                          ? 'bg-white text-brand-700 shadow-xs'
                                          : 'text-slate-600 hover:text-slate-900'
                                      }`}
                                    >
                                      {gender}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          </div>

                          <div>
                            <label className="mb-1 block text-[11px] font-medium text-slate-500">
                              Nama
                            </label>
                            <input
                              type="text"
                              value={editClassName}
                              onChange={(e) => {
                                setEditClassName(e.target.value);
                                setEditError(null);
                              }}
                              placeholder="Contoh: MIPA 1"
                              className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-sm font-medium text-slate-900 outline-none focus:border-brand-700"
                            />
                          </div>

                          <div className="grid grid-cols-3 gap-2">
                            <input
                              type="text"
                              value={editSubject}
                              onChange={(e) => setEditSubject(e.target.value)}
                              aria-label="Mata pelajaran"
                              className="col-span-2 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-700 outline-none focus:border-brand-700"
                            />
                            <input
                              type="number"
                              min={0}
                              max={100}
                              value={editKkm}
                              onChange={(e) => setEditKkm(e.target.value)}
                              aria-label="KKM"
                              className="no-spinner rounded-md border border-slate-200 bg-white px-2 py-1 text-right font-mono text-xs tabular-nums focus:border-brand-700 outline-none"
                            />
                          </div>

                          <div className="rounded-md border border-slate-200/80 bg-[#F8FAFC] px-2.5 py-1.5 text-[11px] text-slate-500">
                            Nama kelas:{' '}
                            <strong className="font-semibold text-brand-800">
                              {editPreviewName || `${editGrade} [Nama] ${editGender}`}
                            </strong>
                          </div>

                          {editError && (
                            <div className="flex items-center gap-1.5 text-xs text-red-600">
                              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                              <span>{editError}</span>
                            </div>
                          )}

                          <div className="flex justify-end gap-1.5 pt-1">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingClassId(null);
                                setEditError(null);
                              }}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-50"
                            >
                              <X className="h-3 w-3" /> Batal
                            </button>
                            <button
                              type="button"
                              onClick={() => saveEditClass(cls.id)}
                              className="inline-flex items-center gap-1 rounded-md bg-brand-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-brand-800"
                            >
                              <Check className="h-3 w-3" /> Simpan
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => setActiveClassId(cls.id)}
                            className="flex-1 text-left"
                          >
                            <div
                              className={`text-sm font-semibold ${
                                isSelected ? 'text-brand-800' : 'text-slate-900'
                              }`}
                            >
                              {cls.name}
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                              <span>Kelas {cls.grade}</span>
                              <span aria-hidden="true">·</span>
                              <span>{getClassSubjects(cls).join(', ')}</span>
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums">{count} Murid</span>
                            </div>
                          </button>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => startEditClass(cls)}
                              className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-slate-200/60 hover:text-slate-700"
                              title="Edit kelas"
                              aria-label={`Edit ${cls.name}`}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setPendingDeleteClass({
                                  id: cls.id,
                                  name: cls.name,
                                  grade: cls.grade,
                                  studentCount: count,
                                })
                              }
                              disabled={classes.length <= 1}
                              className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 disabled:opacity-30"
                              title={
                                classes.length <= 1
                                  ? 'Minimal harus ada 1 kelas'
                                  : 'Hapus kelas beserta muridnya'
                              }
                              aria-label={`Hapus ${cls.name}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        {/* Right Column: Student Roster for Selected Class */}
        <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white lg:col-span-8">
          <div className="flex flex-col gap-3 border-b border-slate-200/80 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                {selectedClass
                  ? `Daftar Murid — ${selectedClass.name} (Kelas ${selectedClass.grade})`
                  : 'Daftar Murid'}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                {selectedClass
                  ? `${getClassSubjects(selectedClass).join(', ')} · ${classStudents.length} murid terdaftar`
                  : 'Pilih kelas di sebelah kiri untuk melihat anggota kelas.'}
              </p>
            </div>

            {selectedClass && (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => openSubjectsModal(selectedClass)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:border-brand-200 hover:bg-brand-50 hover:text-brand-700 whitespace-nowrap shrink-0"
                >
                  <BookOpen className="h-3.5 w-3.5" />
                  Mapel
                </button>
                <button
                  type="button"
                  onClick={() => onBulkAddStudentsClick(selectedClass)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-brand-800 whitespace-nowrap shrink-0"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  Tambah Murid ke {selectedClass.name}
                </button>
              </div>
            )}
          </div>

          {classStudents.length === 0 ? (
            <div className="px-6 py-14 text-center">
              <p className="text-sm font-medium text-slate-700">
                Belum ada murid di kelas ini
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Klik tombol Tambah Murid di atas untuk menempel data No, NIS, Nama dari Excel.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200/80 bg-[#F7F9FB] text-xs font-semibold text-slate-600">
                    <th className="w-12 px-4 py-3 text-center">No</th>
                    <th className="px-4 py-3">NIS</th>
                    <th className="px-4 py-3">Nama Lengkap</th>
                    <th className="w-24 px-4 py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {classStudents.map((student, idx) => (
                    <tr key={student.id} className="transition-colors hover:bg-[#F7FAFD]">
                      <td className="px-4 py-3 text-center font-mono text-xs tabular-nums text-slate-400">
                        {idx + 1}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-600">
                        {student.nis}
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-900">
                        {student.name}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onEditStudentClick(student)}
                            className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
                            title="Edit murid"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteStudent(student.id)}
                            className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600"
                            title="Hapus murid"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {pendingDeleteClass && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-class-confirm-title"
          onClick={() => setPendingDeleteClass(null)}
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
                    id="delete-class-confirm-title"
                    className="text-base font-semibold tracking-tight text-slate-900"
                  >
                    Konfirmasi Hapus Kelas
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {pendingDeleteClass.name} · Kelas {pendingDeleteClass.grade}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPendingDeleteClass(null)}
                className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
                aria-label="Tutup dialog"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="px-6 py-5">
              <p className="text-sm font-semibold text-slate-900">
                Yakin ingin menghapus kelas &ldquo;{pendingDeleteClass.name}&rdquo; beserta muridnya?
              </p>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
                {pendingDeleteClass.studentCount > 0 ? (
                  <>
                    Sebanyak <strong className="text-slate-700">{pendingDeleteClass.studentCount} murid</strong> dan seluruh nilai di kelas ini akan ikut terhapus permanen.
                  </>
                ) : (
                  'Kelas ini akan dihapus permanen.'
                )}
              </p>
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-slate-200/80 px-6 py-4">
              <button
                type="button"
                onClick={() => setPendingDeleteClass(null)}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  if (editingClassId === pendingDeleteClass.id) {
                    setEditingClassId(null);
                    setEditError(null);
                  }
                  onDeleteClass(pendingDeleteClass.id);
                  setPendingDeleteClass(null);
                }}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-red-700 whitespace-nowrap shrink-0"
              >
                Ya, Hapus Kelas
              </button>
            </div>
          </div>
        </div>
      )}
      {subjectsModalClass && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="class-subjects-modal-title"
          onClick={() => setSubjectsModalClass(null)}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-slate-200/90 bg-white shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-200/80 px-6 py-4">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
                  <BookOpen className="h-4 w-4" />
                </div>
                <div>
                  <h2
                    id="class-subjects-modal-title"
                    className="text-base font-semibold tracking-tight text-slate-900"
                  >
                    Mata Pelajaran Kelas
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {subjectsModalClass.name} · Kelas {subjectsModalClass.grade}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSubjectsModalClass(null)}
                className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
                aria-label="Tutup dialog"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 px-6 py-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-slate-500">
                  Centang mata pelajaran yang dipelajari di kelas ini ({checkedSubjects.length} dipilih).
                </p>
                {(() => {
                  const allSelected =
                    modalSubjectOptions.length > 0 &&
                    modalSubjectOptions.every((subj) =>
                      checkedSubjects.some(
                        (s) => s.trim().toLowerCase() === subj.toLowerCase()
                      )
                    );
                  return (
                    <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-[#F8FAFC] px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 whitespace-nowrap shrink-0">
                      <input
                        type="checkbox"
                        checked={allSelected}
                        onChange={() => {
                          setSubjectsModalError(null);
                          if (allSelected) {
                            setCheckedSubjects([]);
                          } else {
                            setCheckedSubjects([...modalSubjectOptions]);
                          }
                        }}
                        className="h-3.5 w-3.5 shrink-0 rounded border-slate-300 text-brand-700 focus:ring-brand-700"
                      />
                      <span>Centang semua</span>
                    </label>
                  );
                })()}
              </div>

              <div className="grid max-h-72 grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
                {modalSubjectOptions.map((subjectName) => {
                  const isChecked = checkedSubjects.some(
                    (s) => s.trim().toLowerCase() === subjectName.toLowerCase()
                  );
                  return (
                    <label
                      key={subjectName}
                      className={`flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-xs transition-colors ${
                        isChecked
                          ? 'border-brand-300 bg-brand-50/70 text-brand-900'
                          : 'border-slate-200 bg-[#F8FAFC] text-slate-700 hover:bg-slate-100/70'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleCheckedSubject(subjectName)}
                        className="h-4 w-4 shrink-0 rounded border-slate-300 text-brand-700 focus:ring-brand-700"
                      />
                      <span className="font-medium leading-snug">{subjectName}</span>
                    </label>
                  );
                })}
              </div>

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="text"
                  maxLength={100}
                  value={customSubjectInput}
                  onChange={(e) => {
                    setCustomSubjectInput(e.target.value);
                    setSubjectsModalError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddCustomSubjectOption();
                    }
                  }}
                  placeholder="Tambah mapel lain..."
                  aria-label="Tambah mata pelajaran lain"
                  className="flex-1 rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs text-slate-900 outline-none transition-colors focus:border-brand-700 focus:bg-white focus:ring-2 focus:ring-brand-700/15"
                />
                <button
                  type="button"
                  onClick={handleAddCustomSubjectOption}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:border-brand-200 hover:bg-brand-50 hover:text-brand-700 whitespace-nowrap shrink-0"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Tambah
                </button>
              </div>

              {subjectsModalError && (
                <div className="flex items-center gap-1.5 text-xs text-red-600">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  <span>{subjectsModalError}</span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-slate-200/80 px-6 py-4">
              <button
                type="button"
                onClick={() => setSubjectsModalClass(null)}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleSaveClassSubjects}
                className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-brand-800 whitespace-nowrap shrink-0"
              >
                Simpan Mapel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
