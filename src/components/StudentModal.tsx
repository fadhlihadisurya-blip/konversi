import React, { useEffect, useState } from 'react';
import { AlertCircle, X } from 'lucide-react';
import {
  AssessmentConfig,
  ClassRoom,
  getClassSubjects,
  Student,
} from '../types/academic';
import { findDuplicateStudent } from '../utils/gradeMath';

interface StudentModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (studentData: {
    id?: string;
    nis: string;
    name: string;
    classId: string;
    scores: Record<string, number | null>;
  }) => void;
  classes: ClassRoom[];
  existingStudents: Student[];
  config: AssessmentConfig;
  editingStudent: Student | null;
  defaultClassId: string;
}

export const StudentModal: React.FC<StudentModalProps> = ({
  isOpen,
  onClose,
  onSave,
  classes,
  existingStudents,
  editingStudent,
  defaultClassId,
}) => {
  const [nis, setNis] = useState('');
  const [name, setName] = useState('');
  const [classId, setClassId] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    if (editingStudent) {
      setNis(editingStudent.nis);
      setName(editingStudent.name);
      setClassId(editingStudent.classId);
    } else {
      setNis('');
      setName('');
      const fallbackClassId =
        defaultClassId !== 'ALL' &&
        defaultClassId !== 'ALL_IN_GRADE' &&
        classes.some((c) => c.id === defaultClassId)
          ? defaultClassId
          : classes[0]?.id ?? '';
      setClassId(fallbackClassId);
    }
    setFormError(null);
  }, [isOpen, editingStudent, defaultClassId, classes]);

  if (!isOpen) return null;

  const duplicateCheck =
    nis.trim() || name.trim()
      ? findDuplicateStudent(
          existingStudents,
          nis,
          name,
          classId,
          editingStudent?.id
        )
      : { isDuplicate: false, reason: null };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!nis.trim()) {
      setFormError('NIS murid wajib diisi.');
      return;
    }
    if (!name.trim()) {
      setFormError('Nama lengkap murid wajib diisi.');
      return;
    }
    if (!classId) {
      setFormError('Silakan pilih kelas terlebih dahulu.');
      return;
    }
    if (duplicateCheck.isDuplicate) {
      setFormError(duplicateCheck.reason ?? 'Data murid terdeteksi kembar.');
      return;
    }

    onSave({
      id: editingStudent?.id,
      nis: nis.trim(),
      name: name.trim(),
      classId,
      scores: editingStudent ? { ...editingStudent.scores } : {},
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="student-modal-title"
    >
      <div className="w-full max-w-xl rounded-2xl border border-slate-200/90 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200/80 px-6 py-4">
          <div>
            <h2 id="student-modal-title" className="text-lg font-semibold tracking-tight text-slate-900">
              {editingStudent ? 'Edit Data Murid' : 'Tambah Murid Baru'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Sistem otomatis mencegah NIS atau nama kembar dalam satu kelas.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
            aria-label="Tutup dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5 p-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">
                NIS / Nomor Induk
              </label>
              <input
                type="text"
                value={nis}
                onChange={(e) => {
                  setNis(e.target.value);
                  setFormError(null);
                }}
                placeholder="Contoh: 20261009"
                className="w-full rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2 font-mono text-sm text-slate-900 outline-none transition-colors focus:border-brand-700 focus:bg-white focus:ring-2 focus:ring-brand-700/15"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">
                Kelas
              </label>
              <select
                value={classId}
                onChange={(e) => {
                  setClassId(e.target.value);
                  setFormError(null);
                }}
                className="w-full rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-sm text-slate-900 outline-none transition-colors focus:border-brand-700 focus:bg-white focus:ring-2 focus:ring-brand-700/15"
              >
                {classes.length === 0 ? (
                  <option value="">Belum ada kelas</option>
                ) : (
                  classes.map((cls) => (
                    <option key={cls.id} value={cls.id}>
                      {cls.name} (Kelas {cls.grade}) — {getClassSubjects(cls).join(', ')}
                    </option>
                  ))
                )}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-700">
              Nama Lengkap Murid
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setFormError(null);
              }}
              placeholder="Contoh: Raka Mahendra"
              className="w-full rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-sm text-slate-900 outline-none transition-colors focus:border-brand-700 focus:bg-white focus:ring-2 focus:ring-brand-700/15"
            />
          </div>

          {(duplicateCheck.isDuplicate || formError) && (
            <div className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{formError || duplicateCheck.reason}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-3 border-t border-slate-200/80 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={duplicateCheck.isDuplicate || classes.length === 0}
              className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-brand-800 disabled:cursor-not-allowed disabled:bg-slate-300 whitespace-nowrap shrink-0"
            >
              {editingStudent ? 'Simpan Perubahan' : 'Simpan Murid'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
