import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, ClipboardPaste, X } from 'lucide-react';
import { ClassRoom, Student } from '../types/academic';
import { findDuplicateStudent, normalizeText } from '../utils/gradeMath';

interface BulkPasteStudentsModalProps {
  isOpen: boolean;
  onClose: () => void;
  targetClass: ClassRoom | null;
  existingStudents: Student[];
  onBulkAdd: (
    classId: string,
    newStudents: Array<{ nis: string; name: string }>
  ) => void;
}

interface ParsedPasteRow {
  lineNumber: number;
  no: string;
  nis: string;
  name: string;
  status: 'valid' | 'duplicate_existing' | 'duplicate_paste' | 'invalid';
  statusText: string;
}

function splitRowCells(line: string): string[] {
  if (line.includes('\t')) {
    return line.split('\t').map((c) => c.trim());
  }
  if (line.includes(';')) {
    return line.split(';').map((c) => c.trim());
  }
  if (line.includes(',')) {
    return line.split(',').map((c) => c.trim());
  }
  return [line.trim()];
}

export const BulkPasteStudentsModal: React.FC<BulkPasteStudentsModalProps> = ({
  isOpen,
  onClose,
  targetClass,
  existingStudents,
  onBulkAdd,
}) => {
  const [rawText, setRawText] = useState('');

  useEffect(() => {
    if (isOpen) {
      setRawText('');
    }
  }, [isOpen, targetClass?.id]);

  const parsedRows = useMemo<ParsedPasteRow[]>(() => {
    if (!targetClass || !rawText.trim()) return [];

    const lines = rawText
      .split(/\r?\n/)
      .map((l) => l.trimEnd())
      .filter((l) => l.trim() !== '');

    if (lines.length === 0) return [];

    let startIdx = 0;
    let nisIdx = 1;
    let nameIdx = 2;
    let noIdx = 0;

    // Check if first row is a header row (e.g. No | NIS | Nama)
    const firstCells = splitRowCells(lines[0]).map((c) => c.toLowerCase());
    const hasNisHeader = firstCells.some((c) => c === 'nis' || c === 'nisn');
    const hasNamaHeader = firstCells.some(
      (c) => c === 'nama' || c === 'nama murid' || c === 'nama lengkap'
    );

    if (hasNisHeader && hasNamaHeader) {
      startIdx = 1;
      const foundNo = firstCells.findIndex((c) => c === 'no' || c === 'no.');
      const foundNis = firstCells.findIndex((c) => c === 'nis' || c === 'nisn');
      const foundNama = firstCells.findIndex(
        (c) => c === 'nama' || c === 'nama murid' || c === 'nama lengkap'
      );
      noIdx = foundNo;
      nisIdx = foundNis;
      nameIdx = foundNama;
    }

    const seenNisInPaste = new Set<string>();
    const seenNameInPaste = new Set<string>();
    const results: ParsedPasteRow[] = [];

    for (let i = startIdx; i < lines.length; i++) {
      const cells = splitRowCells(lines[i]);
      let no = '';
      let nis = '';
      let name = '';

      if (hasNisHeader && hasNamaHeader) {
        no = noIdx >= 0 ? (cells[noIdx] ?? '') : String(results.length + 1);
        nis = cells[nisIdx] ?? '';
        name = cells[nameIdx] ?? '';
      } else if (cells.length >= 3) {
        no = cells[0] ?? '';
        nis = cells[1] ?? '';
        name = cells.slice(2).join(' ').trim();
      } else if (cells.length === 2) {
        no = String(results.length + 1);
        nis = cells[0] ?? '';
        name = cells[1] ?? '';
      } else {
        no = String(results.length + 1);
      }

      if (!nis.trim() || !name.trim()) {
        results.push({
          lineNumber: i + 1,
          no: no || '-',
          nis: nis.trim(),
          name: name.trim(),
          status: 'invalid',
          statusText: 'Kolom NIS dan Nama wajib terisi.',
        });
        continue;
      }

      const normNis = normalizeText(nis);
      const normName = normalizeText(name);

      if (seenNisInPaste.has(normNis) || seenNameInPaste.has(normName)) {
        results.push({
          lineNumber: i + 1,
          no: no || String(results.length + 1),
          nis: nis.trim(),
          name: name.trim(),
          status: 'duplicate_paste',
          statusText: 'Data kembar di daftar tempel.',
        });
        continue;
      }

      seenNisInPaste.add(normNis);
      seenNameInPaste.add(normName);

      const dupCheck = findDuplicateStudent(
        existingStudents,
        nis,
        name,
        targetClass.id
      );

      if (dupCheck.isDuplicate) {
        results.push({
          lineNumber: i + 1,
          no: no || String(results.length + 1),
          nis: nis.trim(),
          name: name.trim(),
          status: 'duplicate_existing',
          statusText: dupCheck.reason ?? 'Sudah terdaftar (kembar).',
        });
        continue;
      }

      results.push({
        lineNumber: i + 1,
        no: no || String(results.length + 1),
        nis: nis.trim(),
        name: name.trim(),
        status: 'valid',
        statusText: 'Siap ditambahkan.',
      });
    }

    return results;
  }, [rawText, targetClass, existingStudents]);

  const validRows = useMemo(
    () => parsedRows.filter((r) => r.status === 'valid'),
    [parsedRows]
  );

  const skippedCount = parsedRows.length - validRows.length;

  if (!isOpen || !targetClass) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (validRows.length === 0) return;
    onBulkAdd(
      targetClass.id,
      validRows.map((r) => ({ nis: r.nis, name: r.name }))
    );
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bulk-paste-modal-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-2xl border border-slate-200/90 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200/80 px-6 py-4">
          <div>
            <h2
              id="bulk-paste-modal-title"
              className="text-lg font-semibold tracking-tight text-slate-900"
            >
              Tambah Murid ke {targetClass.name}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Salin (Ctrl+C) kolom <strong className="text-slate-700">No</strong>,{' '}
              <strong className="text-slate-700">NIS</strong>, dan{' '}
              <strong className="text-slate-700">Nama</strong> dari Excel lalu tempel di bawah ini.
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

        <form onSubmit={handleSubmit} className="flex flex-1 flex-col gap-4 overflow-y-auto p-6">
          <div>
            <label
              htmlFor="excel-paste-area"
              className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-slate-700"
            >
              <ClipboardPaste className="h-3.5 w-3.5 text-brand-700" />
              Tempel Data Kolom dari Excel (No · NIS · Nama)
            </label>
            <textarea
              id="excel-paste-area"
              rows={6}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder={`No\tNIS\tNama\n1\t20261009\tAhmad Fauzi\n2\t20261010\tBunga Citra Lestari`}
              className="w-full rounded-lg border border-slate-200 bg-[#F8FAFC] p-3 font-mono text-xs text-slate-900 outline-none transition-colors focus:border-brand-700 focus:bg-white focus:ring-2 focus:ring-brand-700/15"
            />
          </div>

          {parsedRows.length > 0 && (
            <div className="overflow-hidden rounded-xl border border-slate-200/90">
              <div className="flex items-center justify-between border-b border-slate-200/80 bg-[#F7F9FB] px-4 py-2.5 text-xs">
                <span className="font-semibold text-slate-700">
                  Pratinjau Data ({parsedRows.length} baris)
                </span>
                <div className="flex items-center gap-3 tabular-nums">
                  <span className="font-medium text-emerald-700">
                    {validRows.length} Siap Ditambahkan
                  </span>
                  {skippedCount > 0 && (
                    <span className="font-medium text-amber-700">
                      {skippedCount} Kembar / Tidak Valid Dilewati
                    </span>
                  )}
                </div>
              </div>

              <div className="max-h-56 overflow-y-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-white font-semibold text-slate-600">
                      <th className="w-14 px-3 py-2 text-center">No</th>
                      <th className="px-3 py-2">NIS</th>
                      <th className="px-3 py-2">Nama</th>
                      <th className="px-3 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {parsedRows.map((row) => (
                      <tr key={row.lineNumber} className="hover:bg-[#F7FAFD]">
                        <td className="px-3 py-2 text-center font-mono tabular-nums text-slate-500">
                          {row.no}
                        </td>
                        <td className="px-3 py-2 font-mono tabular-nums text-slate-800">
                          {row.nis || '—'}
                        </td>
                        <td className="px-3 py-2 font-medium text-slate-900">
                          {row.name || '—'}
                        </td>
                        <td className="px-3 py-2">
                          {row.status === 'valid' ? (
                            <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                              {row.statusText}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 font-medium text-red-600">
                              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                              {row.statusText}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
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
              disabled={validRows.length === 0}
              className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-brand-800 disabled:cursor-not-allowed disabled:bg-slate-300 whitespace-nowrap shrink-0"
            >
              Tambahkan {validRows.length} Murid ke {targetClass.name}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
