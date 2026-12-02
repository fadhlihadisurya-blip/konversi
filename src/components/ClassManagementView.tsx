import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { ClassRoom, GradeLevel, Student } from '../types/academic';
import { GRADE_LEVELS, normalizeText } from '../utils/gradeMath';

interface ClassManagementViewProps {
  classes: ClassRoom[];
  students: Student[];
  onCreateClass: (data: {
    name: string;
    grade: GradeLevel;
    subject: string;
    kkm: number;
  }) => void;
  onUpdateClass: (
    id: string,
    data: { name: string; grade: GradeLevel; subject: string; kkm: number }
  ) => void;
  onDeleteClass: (id: string) => void;
  onBulkAddStudentsClick: (classRoom: ClassRoom) => void;
  onEditStudentClick: (student: Student) => void;
  onDeleteStudent: (studentId: string) => void;
  defaultSubject?: string;
}

export const ClassManagementView: React.FC<ClassManagementViewProps> = ({
  classes,
  students,
  onCreateClass,
  onUpdateClass,
  onDeleteClass,
  onBulkAddStudentsClick,
  onEditStudentClick,
  onDeleteStudent,
  defaultSubject = '',
}) => {
  const [activeClassId, setActiveClassId] = useState<string>(classes[0]?.id ?? '');
  const [newClassName, setNewClassName] = useState('');
  const [newGrade, setNewGrade] = useState<GradeLevel>(10);
  const [newKkm, setNewKkm] = useState('75');
  const [classError, setClassError] = useState<string | null>(null);

  const [editingClassId, setEditingClassId] = useState<string | null>(null);
  const [editClassName, setEditClassName] = useState('');
  const [editGrade, setEditGrade] = useState<GradeLevel>(10);
  const [editSubject, setEditSubject] = useState('');
  const [editKkm, setEditKkm] = useState('75');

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

  const handleCreateClass = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = newClassName.trim();
    if (!trimmedName) {
      setClassError('Nama kelas wajib diisi.');
      return;
    }
    const exists = classes.some(
      (c) => normalizeText(c.name) === normalizeText(trimmedName)
    );
    if (exists) {
      setClassError(`Kelas "${trimmedName}" sudah ada.`);
      return;
    }
    const kkmVal = Math.max(0, Math.min(100, Number(newKkm) || 75));
    onCreateClass({
      name: trimmedName,
      grade: newGrade,
      subject: defaultSubject.trim() || 'Mata Pelajaran Umum',
      kkm: kkmVal,
    });
    setNewClassName('');
    setNewKkm('75');
    setClassError(null);
  };

  const startEditClass = (cls: ClassRoom) => {
    setEditingClassId(cls.id);
    setEditClassName(cls.name);
    setEditGrade(cls.grade);
    setEditSubject(cls.subject);
    setEditKkm(String(cls.kkm));
  };

  const saveEditClass = (id: string) => {
    const trimmed = editClassName.trim();
    if (!trimmed) return;
    const duplicate = classes.some(
      (c) => c.id !== id && normalizeText(c.name) === normalizeText(trimmed)
    );
    if (duplicate) return;

    onUpdateClass(id, {
      name: trimmed,
      grade: editGrade,
      subject: editSubject.trim() || 'Mata Pelajaran Umum',
      kkm: Math.max(0, Math.min(100, Number(editKkm) || 75)),
    });
    setEditingClassId(null);
  };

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
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  Nama Kelas
                </label>
                <input
                  type="text"
                  value={newClassName}
                  onChange={(e) => {
                    setNewClassName(e.target.value);
                    setClassError(null);
                  }}
                  placeholder="Contoh: XI IPA 2"
                  className="w-full rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-sm text-slate-900 outline-none transition-colors focus:border-brand-700 focus:bg-white focus:ring-2 focus:ring-brand-700/15"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    Tingkat
                  </label>
                  <select
                    value={newGrade}
                    onChange={(e) => setNewGrade(Number(e.target.value) as GradeLevel)}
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
                        <div className="space-y-2">
                          <div className="grid grid-cols-3 gap-2">
                            <input
                              type="text"
                              value={editClassName}
                              onChange={(e) => setEditClassName(e.target.value)}
                              className="col-span-2 rounded-md border border-slate-200 px-2.5 py-1.5 text-sm font-medium text-slate-900 outline-none focus:border-brand-700"
                            />
                            <select
                              value={editGrade}
                              onChange={(e) =>
                                setEditGrade(Number(e.target.value) as GradeLevel)
                              }
                              className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-800 outline-none focus:border-brand-700"
                            >
                              {GRADE_LEVELS.map((g) => (
                                <option key={g} value={g}>
                                  Kls {g}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="grid grid-cols-3 gap-2">
                            <input
                              type="text"
                              value={editSubject}
                              onChange={(e) => setEditSubject(e.target.value)}
                              className="col-span-2 rounded-md border border-slate-200 px-2.5 py-1 text-xs text-slate-700 outline-none focus:border-brand-700"
                            />
                            <input
                              type="number"
                              min={0}
                              max={100}
                              value={editKkm}
                              onChange={(e) => setEditKkm(e.target.value)}
                              className="no-spinner rounded-md border border-slate-200 px-2 py-1 text-right font-mono text-xs tabular-nums focus:border-brand-700 outline-none"
                            />
                          </div>
                          <div className="flex justify-end gap-1.5 pt-1">
                            <button
                              type="button"
                              onClick={() => setEditingClassId(null)}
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
                              <span>{cls.subject}</span>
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
                              onClick={() => onDeleteClass(cls.id)}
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
                  ? `${selectedClass.subject} · ${classStudents.length} murid terdaftar`
                  : 'Pilih kelas di sebelah kiri untuk melihat anggota kelas.'}
              </p>
            </div>

            {selectedClass && (
              <button
                type="button"
                onClick={() => onBulkAddStudentsClick(selectedClass)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-brand-800 whitespace-nowrap shrink-0"
              >
                <UserPlus className="h-3.5 w-3.5" />
                Tambah Murid ke {selectedClass.name}
              </button>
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
    </div>
  );
};
