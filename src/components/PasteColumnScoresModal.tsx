import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardPaste,
  FileSpreadsheet,
  Upload,
  X,
} from 'lucide-react';
import { ComputedStudentRow } from '../types/academic';
import { formatScore, normalizeText } from '../utils/gradeMath';

interface PasteColumnScoresModalProps {
  isOpen: boolean;
  onClose: () => void;
  columnKey: string;
  columnLabel: string;
  targetRows: ComputedStudentRow[];
  onApplyScores: (
    colKey: string,
    updates: Array<{ studentId: string; value: number | null }>
  ) => void;
}

interface PreviewScoreItem {
  studentId: string;
  nis: string;
  name: string;
  oldValue: number | null;
  newValue: number | null;
  rawCell: string;
  status: 'update' | 'clear' | 'unchanged' | 'invalid';
  note: string;
}

function splitPastedLine(line: string): string[] {
  if (line.includes('\t')) {
    return line.split('\t').map((c) => c.trim());
  }
  if (line.includes(';')) {
    return line.split(';').map((c) => c.trim());
  }
  // Single column (do not split on comma so Indonesian decimal like "85,5" stays intact)
  return [line.trim()];
}

function parseScoreToken(raw: string): {
  kind: 'empty' | 'clear' | 'number' | 'invalid';
  value: number | null;
} {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return { kind: 'empty', value: null };
  }
  if (trimmed === '-' || trimmed === '—') {
    return { kind: 'clear', value: null };
  }
  const normalized = trimmed.replace(',', '.');
  const num = Number(normalized);
  if (!Number.isFinite(num)) {
    return { kind: 'invalid', value: null };
  }
  const clamped = Math.max(0, Math.min(100, Math.round(num * 100) / 100));
  return { kind: 'number', value: clamped };
}

export const PasteColumnScoresModal: React.FC<PasteColumnScoresModalProps> = ({
  isOpen,
  onClose,
  columnKey,
  columnLabel,
  targetRows,
  onApplyScores,
}) => {
  const [rawText, setRawText] = useState('');
  const [clearOnEmpty, setClearOnEmpty] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [loadedFileName, setLoadedFileName] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setRawText('');
      setClearOnEmpty(false);
      setFileError(null);
      setLoadedFileName(null);
    }
  }, [isOpen, columnKey]);

  const handleExcelFileUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileError(null);

    try {
      const buffer = await file.arrayBuffer();
      const wb = XLSX.read(buffer, { type: 'array' });
      const firstSheet = wb.SheetNames[0];
      if (!firstSheet) {
        setFileError('File Excel tidak memiliki sheet.');
        return;
      }
      const ws = wb.Sheets[firstSheet];
      const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, {
        header: 1,
        defval: '',
      });

      if (matrix.length === 0) {
        setFileError('Sheet pertama pada file Excel kosong.');
        return;
      }

      // Inspect headers on row 0 to pick the best columns automatically
      const headerRow = (matrix[0] ?? []).map((c) => String(c ?? '').trim());
      const normHeaders = headerRow.map((h) => h.toLowerCase());
      const nisIdx = normHeaders.findIndex((h) => h === 'nis' || h === 'nisn');
      const nameIdx = normHeaders.findIndex(
        (h) => h === 'nama' || h === 'nama murid' || h === 'nama siswa'
      );

      const targetLower = columnLabel.toLowerCase();
      const keyLower = columnKey.toLowerCase();
      let scoreIdx = normHeaders.findIndex(
        (h) =>
          h === targetLower ||
          h === keyLower ||
          h === `${targetLower} (asli)` ||
          (columnKey === 'NILAI_SEBELUMNYA' &&
            (h === 'nilai sebelumnya' || h === 'nilai lalu'))
      );

      if (scoreIdx === -1) {
        // Fallback: pick first column after NIS/Nama or first numeric column
        for (let c = 0; c < Math.max(headerRow.length, 1); c++) {
          if (c === nisIdx || c === nameIdx) continue;
          const hasNum = matrix.slice(1, 8).some((r) => {
            const parsed = parseScoreToken(String(r[c] ?? ''));
            return parsed.kind === 'number';
          });
          if (hasNum) {
            scoreIdx = c;
            break;
          }
        }
      }

      if (scoreIdx === -1) {
        scoreIdx = 0;
      }

      const lines: string[] = [];
      for (const row of matrix) {
        const scoreCell = String(row[scoreIdx] ?? '').trim();
        if (nisIdx !== -1) {
          const nisCell = String(row[nisIdx] ?? '').trim();
          lines.push(`${nisCell}\t${scoreCell}`);
        } else if (nameIdx !== -1) {
          const nameCell = String(row[nameIdx] ?? '').trim();
          lines.push(`${nameCell}\t${scoreCell}`);
        } else {
          lines.push(scoreCell);
        }
      }

      setRawText(lines.join('\n'));
      setLoadedFileName(file.name);
    } catch {
      setFileError('Gagal membaca file Excel. Pastikan format .xlsx, .xls, atau .csv valid.');
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const preview = useMemo<{
    items: PreviewScoreItem[];
    matchMode: 'nis' | 'nama' | 'urutan';
    unmatchedCount: number;
  }>(() => {
    if (!rawText) {
      return { items: [], matchMode: 'urutan', unmatchedCount: 0 };
    }

    const rawLines = rawText.split(/\r?\n/);
    // Trim only trailing blank lines so intermediate blank cells align with row order
    while (
      rawLines.length > 0 &&
      rawLines[rawLines.length - 1].trim() === ''
    ) {
      rawLines.pop();
    }

    if (rawLines.length === 0) {
      return { items: [], matchMode: 'urutan', unmatchedCount: 0 };
    }

    const parsedMatrix = rawLines.map(splitPastedLine);
    const firstRow = parsedMatrix[0] ?? [];

    // Detect if line 0 is a text header row (no valid numeric score in any cell)
    const firstRowHasNumber = firstRow.some(
      (cell) => parseScoreToken(cell).kind === 'number'
    );
    const firstRowLooksHeader =
      !firstRowHasNumber &&
      firstRow.some((cell) => {
        const t = cell.toLowerCase();
        return (
          t === 'no' ||
          t === 'nis' ||
          t === 'nisn' ||
          t === 'nama' ||
          t === 'nama murid' ||
          t === 'nilai' ||
          t === 'nilai sebelumnya' ||
          t.startsWith('uh') ||
          t === 'pts' ||
          t === 'pas' ||
          t === columnLabel.toLowerCase() ||
          /[a-zA-Z]/.test(cell)
        );
      });

    const dataRows = firstRowLooksHeader ? parsedMatrix.slice(1) : parsedMatrix;
    if (dataRows.length === 0) {
      return { items: [], matchMode: 'urutan', unmatchedCount: 0 };
    }

    const nisMap = new Map(
      targetRows.map((r) => [normalizeText(r.student.nis), r])
    );
    const nameMap = new Map(
      targetRows.map((r) => [normalizeText(r.student.name), r])
    );

    // Determine if multi-column paste matches NIS or Name
    const maxCols = Math.max(...dataRows.map((r) => r.length));
    let idColIdx = -1;
    let matchMode: 'nis' | 'nama' | 'urutan' = 'urutan';
    let scoreColIdx = maxCols - 1;

    if (maxCols >= 2) {
      for (let c = 0; c < maxCols; c++) {
        const nisHits = dataRows.filter((r) =>
          nisMap.has(normalizeText(r[c] ?? ''))
        ).length;
        if (nisHits > 0) {
          idColIdx = c;
          matchMode = 'nis';
          break;
        }
      }

      if (matchMode === 'urutan') {
        for (let c = 0; c < maxCols; c++) {
          const nameHits = dataRows.filter((r) =>
            nameMap.has(normalizeText(r[c] ?? ''))
          ).length;
          if (nameHits > 0) {
            idColIdx = c;
            matchMode = 'nama';
            break;
          }
        }
      }

      // If header specifies target score column, honor it; otherwise pick last non-id column
      if (firstRowLooksHeader) {
        const headerScoreIdx = firstRow.findIndex((h) => {
          const l = h.toLowerCase();
          return (
            l === columnLabel.toLowerCase() ||
            l === columnKey.toLowerCase() ||
            l === 'nilai' ||
            l === 'nilai sebelumnya'
          );
        });
        if (headerScoreIdx !== -1 && headerScoreIdx !== idColIdx) {
          scoreColIdx = headerScoreIdx;
        } else if (scoreColIdx === idColIdx) {
          scoreColIdx = maxCols - 2 >= 0 ? maxCols - 2 : 0;
        }
      } else if (scoreColIdx === idColIdx) {
        scoreColIdx = maxCols - 2 >= 0 ? maxCols - 2 : 0;
      }
    } else {
      scoreColIdx = 0;
    }

    const getOldVal = (row: ComputedStudentRow): number | null => {
      if (columnKey === 'NILAI_SEBELUMNYA') {
        return row.nilaiSebelumnya;
      }
      return row.rawScores[columnKey] ?? null;
    };

    const items: PreviewScoreItem[] = [];
    let unmatchedCount = 0;

    if (matchMode === 'nis' || matchMode === 'nama') {
      const matchedMap = new Map<string, string>();
      for (const cells of dataRows) {
        const keyStr = normalizeText(cells[idColIdx] ?? '');
        const matchedRow =
          matchMode === 'nis' ? nisMap.get(keyStr) : nameMap.get(keyStr);
        if (matchedRow) {
          matchedMap.set(matchedRow.student.id, cells[scoreColIdx] ?? '');
        } else if (keyStr !== '') {
          unmatchedCount++;
        }
      }

      for (const row of targetRows) {
        const oldValue = getOldVal(row);
        if (!matchedMap.has(row.student.id)) {
          items.push({
            studentId: row.student.id,
            nis: row.student.nis,
            name: row.student.name,
            oldValue,
            newValue: oldValue,
            rawCell: '',
            status: 'unchanged',
            note: 'Tidak ada di salinan',
          });
          continue;
        }
        const rawCell = matchedMap.get(row.student.id) ?? '';
        const parsed = parseScoreToken(rawCell);

        if (parsed.kind === 'number') {
          items.push({
            studentId: row.student.id,
            nis: row.student.nis,
            name: row.student.name,
            oldValue,
            newValue: parsed.value,
            rawCell,
            status: 'update',
            note: `Diisi ${parsed.value}`,
          });
        } else if (
          parsed.kind === 'clear' ||
          (parsed.kind === 'empty' && clearOnEmpty)
        ) {
          items.push({
            studentId: row.student.id,
            nis: row.student.nis,
            name: row.student.name,
            oldValue,
            newValue: null,
            rawCell,
            status: 'clear',
            note: 'Dikosongkan',
          });
        } else if (parsed.kind === 'empty') {
          items.push({
            studentId: row.student.id,
            nis: row.student.nis,
            name: row.student.name,
            oldValue,
            newValue: oldValue,
            rawCell,
            status: 'unchanged',
            note: 'Sel kosong (dilewati)',
          });
        } else {
          items.push({
            studentId: row.student.id,
            nis: row.student.nis,
            name: row.student.name,
            oldValue,
            newValue: oldValue,
            rawCell,
            status: 'invalid',
            note: `Bukan angka valid: "${rawCell}"`,
          });
        }
      }
    } else {
      // Sequential matching row-by-row with targetRows
      if (dataRows.length > targetRows.length) {
        unmatchedCount = dataRows.length - targetRows.length;
      }
      targetRows.forEach((row, idx) => {
        const oldValue = getOldVal(row);
        if (idx >= dataRows.length) {
          items.push({
            studentId: row.student.id,
            nis: row.student.nis,
            name: row.student.name,
            oldValue,
            newValue: oldValue,
            rawCell: '',
            status: 'unchanged',
            note: 'Tidak ada baris di salinan',
          });
          return;
        }

        const rawCell = dataRows[idx]?.[scoreColIdx] ?? '';
        const parsed = parseScoreToken(rawCell);

        if (parsed.kind === 'number') {
          items.push({
            studentId: row.student.id,
            nis: row.student.nis,
            name: row.student.name,
            oldValue,
            newValue: parsed.value,
            rawCell,
            status: 'update',
            note: `Diisi ${parsed.value}`,
          });
        } else if (
          parsed.kind === 'clear' ||
          (parsed.kind === 'empty' && clearOnEmpty)
        ) {
          items.push({
            studentId: row.student.id,
            nis: row.student.nis,
            name: row.student.name,
            oldValue,
            newValue: null,
            rawCell,
            status: 'clear',
            note: 'Dikosongkan',
          });
        } else if (parsed.kind === 'empty') {
          items.push({
            studentId: row.student.id,
            nis: row.student.nis,
            name: row.student.name,
            oldValue,
            newValue: oldValue,
            rawCell,
            status: 'unchanged',
            note: 'Sel kosong (dilewati)',
          });
        } else {
          items.push({
            studentId: row.student.id,
            nis: row.student.nis,
            name: row.student.name,
            oldValue,
            newValue: oldValue,
            rawCell,
            status: 'invalid',
            note: `Bukan angka valid: "${rawCell}"`,
          });
        }
      });
    }

    return { items, matchMode, unmatchedCount };
  }, [rawText, targetRows, columnKey, columnLabel, clearOnEmpty]);

  const actionableUpdates = useMemo(
    () =>
      preview.items.filter(
        (item) => item.status === 'update' || item.status === 'clear'
      ),
    [preview.items]
  );

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (actionableUpdates.length === 0) return;
    onApplyScores(
      columnKey,
      actionableUpdates.map((item) => ({
        studentId: item.studentId,
        value: item.newValue,
      }))
    );
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="paste-column-scores-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-2xl border border-slate-200/90 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200/80 px-6 py-4">
          <div>
            <h2
              id="paste-column-scores-title"
              className="flex items-center gap-2 text-lg font-semibold tracking-tight text-slate-900"
            >
              <FileSpreadsheet className="h-5 w-5 text-brand-700" />
              Salin Nilai {columnLabel} dari Excel
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Salin (Ctrl+C) kolom nilai dari Excel lalu tempel di bawah (mengikuti urutan {targetRows.length} murid pada tabel), atau unggah file Excel.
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

        <form
          onSubmit={handleSubmit}
          className="flex flex-1 flex-col gap-4 overflow-y-auto p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="column-score-paste-area"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700"
            >
              <ClipboardPaste className="h-3.5 w-3.5 text-brand-700" />
              Tempel Kolom Nilai (0–100) atau Pasangan NIS/Nama &amp; Nilai
            </label>

            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleExcelFileUpload}
                className="hidden"
                id="column-excel-file-input"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
              >
                <Upload className="h-3.5 w-3.5" />
                Ambil dari File Excel
              </button>
            </div>
          </div>

          {loadedFileName && (
            <div className="rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 text-xs text-brand-800">
              Data berhasil dimuat dari file: <strong>{loadedFileName}</strong>
            </div>
          )}

          {fileError && (
            <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{fileError}</span>
            </div>
          )}

          <textarea
            id="column-score-paste-area"
            rows={5}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder={`Contoh salinan 1 kolom nilai:\n78\n86.5\n90\n\nAtau dengan NIS/Nama:\n20261001\t78\n20261002\t86.5`}
            className="w-full rounded-lg border border-slate-200 bg-[#F8FAFC] p-3 font-mono text-xs text-slate-900 outline-none transition-colors focus:border-brand-700 focus:bg-white focus:ring-2 focus:ring-brand-700/15"
          />

          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-600">
            <input
              type="checkbox"
              checked={clearOnEmpty}
              onChange={(e) => setClearOnEmpty(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300 accent-[#244673]"
            />
            Kosongkan nilai murid jika sel pada salinan Excel dibiarkan kosong
          </label>

          {preview.items.length > 0 && (
            <div className="overflow-hidden rounded-xl border border-slate-200/90">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 bg-[#F7F9FB] px-4 py-2.5 text-xs">
                <span className="font-semibold text-slate-700">
                  Pratinjau ({preview.matchMode === 'nis' ? 'Cocokkan NIS' : preview.matchMode === 'nama' ? 'Cocokkan Nama' : 'Sesuai Urutan Tabel'})
                </span>
                <div className="flex items-center gap-3 tabular-nums">
                  <span className="font-medium text-emerald-700">
                    {actionableUpdates.length} Murid akan diperbarui
                  </span>
                  {preview.unmatchedCount > 0 && (
                    <span className="font-medium text-amber-700">
                      {preview.unmatchedCount} baris di luar daftar tabel
                    </span>
                  )}
                </div>
              </div>

              <div className="max-h-56 overflow-y-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-white font-semibold text-slate-600">
                      <th className="w-10 px-3 py-2 text-center">No</th>
                      <th className="px-3 py-2">NIS</th>
                      <th className="px-3 py-2">Nama Murid</th>
                      <th className="px-3 py-2 text-right">Lama</th>
                      <th className="px-3 py-2 text-right">Baru</th>
                      <th className="px-3 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {preview.items.map((item, idx) => (
                      <tr key={item.studentId} className="hover:bg-[#F7FAFD]">
                        <td className="px-3 py-1.5 text-center font-mono tabular-nums text-slate-400">
                          {idx + 1}
                        </td>
                        <td className="px-3 py-1.5 font-mono tabular-nums text-slate-600">
                          {item.nis}
                        </td>
                        <td className="px-3 py-1.5 font-medium text-slate-900">
                          {item.name}
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono tabular-nums text-slate-500">
                          {formatScore(item.oldValue, 1)}
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono font-semibold tabular-nums text-brand-700">
                          {item.status === 'clear'
                            ? 'Kosong'
                            : formatScore(item.newValue, 1)}
                        </td>
                        <td className="px-3 py-1.5">
                          {item.status === 'update' || item.status === 'clear' ? (
                            <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                              {item.note}
                            </span>
                          ) : item.status === 'invalid' ? (
                            <span className="inline-flex items-center gap-1 font-medium text-red-600">
                              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                              {item.note}
                            </span>
                          ) : (
                            <span className="text-slate-400">{item.note}</span>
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
              disabled={actionableUpdates.length === 0}
              className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-brand-800 disabled:cursor-not-allowed disabled:bg-slate-300 whitespace-nowrap shrink-0"
            >
              Terapkan {actionableUpdates.length} Nilai ke {columnLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
