import React, { useEffect, useState } from 'react';
import { AlertCircle, Lock, X } from 'lucide-react';
import { AssessmentConfig, ClassRoom, Student } from '../types/academic';
import { isGradeLocked } from '../services/firestoreSync';
import { findDuplicateStudent, getAssessmentColumns } from '../utils/gradeMath';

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
  config,
  editingStudent,
  defaultClassId,
}) => {
  const [nis, setNis] = useState('');
  const [name, setName] = useState('');
  const [classId, setClassId] = useState('');
  const [scores, setScores] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const activeClassGrade =
    classes.find((c) => c.id === classId)?.grade ??
    classes.find((c) => c.id === defaultClassId)?.grade ??
    10;
  const originalStudentGrade = editingStudent
    ? classes.find((c) => c.id === editingStudent.classId)?.grade
    : undefined;
  const isScoresLocked =
    isGradeLocked(config, activeClassGrade) ||
    (originalStudentGrade !== undefined &&
      isGradeLocked(config, originalStudentGrade));
  const cols = getAssessmentColumns(config, activeClassGrade);

  useEffect(() => {
    if (!isOpen) return;
    if (editingStudent) {
      setNis(editingStudent.nis);
      setName(editingStudent.name);
      setClassId(editingStudent.classId);
      const editGrade =
        classes.find((c) => c.id === editingStudent.classId)?.grade ?? 10;
      const editCols = getAssessmentColumns(config, editGrade);
      const initialScores: Record<string, string> = {};
      for (const col of editCols) {
        const val = editingStudent.scores[col.key];
        initialScores[col.key] = val !== null && val !== undefined ? String(val) : '';
      }
      const prevVal = editingStudent.scores['NILAI_SEBELUMNYA'];
      initialScores['NILAI_SEBELUMNYA'] =
        prevVal !== null && prevVal !== undefined ? String(prevVal) : '';
      setScores(initialScores);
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
      setScores({});
    }
    setFormError(null);
  }, [isOpen, editingStudent, defaultClassId, classes, config]);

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

    const parsedScores: Record<string, number | null> = editingStudent
      ? { ...editingStudent.scores }
      : {};

    for (const col of cols) {
      const rawStr = (scores[col.key] ?? '').trim();
      if (rawStr === '') {
        parsedScores[col.key] = null;
      } else {
        const num = Number(rawStr.replace(',', '.'));
        if (!Number.isFinite(num) || num < 0 || num > 100) {
          setFormError(`Nilai ${col.shortLabel} harus berada di antara 0 sampai 100.`);
          return;
        }
        parsedScores[col.key] = Math.round(num * 100) / 100;
      }
    }

    const prevRawStr = (scores['NILAI_SEBELUMNYA'] ?? '').trim();
    if (prevRawStr === '') {
      parsedScores['NILAI_SEBELUMNYA'] = null;
    } else {
      const num = Number(prevRawStr.replace(',', '.'));
      if (!Number.isFinite(num) || num < 0 || num > 100) {
        setFormError('Nilai Sebelumnya harus berada di antara 0 sampai 100.');
        return;
      }
      parsedScores['NILAI_SEBELUMNYA'] = Math.round(num * 100) / 100;
    }

    onSave({
      id: editingStudent?.id,
      nis: nis.trim(),
      name: name.trim(),
      classId,
      scores: parsedScores,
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
                      {cls.name} (Kelas {cls.grade}) — {cls.subject}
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

          {cols.length > 0 && (
            <div className="border-t border-slate-200 pt-4">
              <div className="mb-3 flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700">
                  Nilai Asli Komponen Penilaian (0–100)
                </span>
                <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                  {isScoresLocked ? (
                    <>
                      <Lock className="h-3 w-3 text-amber-600" />
                      <span className="text-amber-700">
                        Nilai Kelas{' '}
                        {originalStudentGrade !== undefined &&
                        isGradeLocked(config, originalStudentGrade)
                          ? originalStudentGrade
                          : activeClassGrade}{' '}
                        sedang dikunci
                      </span>
                    </>
                  ) : (
                    'Opsional, bisa diisi langsung di tabel'
                  )}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {cols.map((col) => (
                  <div key={col.key}>
                    <label className="mb-1 block text-xs font-medium text-slate-600">
                      {col.shortLabel}
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      disabled={isScoresLocked}
                      value={scores[col.key] ?? ''}
                      onChange={(e) => {
                        const clean = e.target.value
                          .replace(/,/g, '.')
                          .replace(/[^0-9.]/g, '');
                        setScores((prev) => ({ ...prev, [col.key]: clean }));
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                          e.preventDefault();
                        }
                      }}
                      placeholder="0–100"
                      className="w-full rounded-lg border border-slate-200 bg-[#F8FAFC] px-2.5 py-1.5 font-mono text-sm tabular-nums text-slate-900 outline-none transition-colors focus:border-brand-700 focus:bg-white focus:ring-2 focus:ring-brand-700/15 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400"
                    />
                  </div>
                ))}
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    Nilai Sebelumnya
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    disabled={isScoresLocked}
                    value={scores['NILAI_SEBELUMNYA'] ?? ''}
                    onChange={(e) => {
                      const clean = e.target.value
                        .replace(/,/g, '.')
                        .replace(/[^0-9.]/g, '');
                      setScores((prev) => ({
                        ...prev,
                        NILAI_SEBELUMNYA: clean,
                      }));
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                        e.preventDefault();
                      }
                    }}
                    placeholder="0–100"
                    className="w-full rounded-lg border border-slate-200 bg-[#F8FAFC] px-2.5 py-1.5 font-mono text-sm tabular-nums text-slate-900 outline-none transition-colors focus:border-brand-700 focus:bg-white focus:ring-2 focus:ring-brand-700/15 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400"
                  />
                </div>
              </div>
            </div>
          )}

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
