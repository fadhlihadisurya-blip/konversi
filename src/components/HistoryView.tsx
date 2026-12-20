import React, { useEffect, useState } from 'react';
import { Clock, History } from 'lucide-react';
import {
  MAX_VISIBLE_HISTORY_LOGS,
  subscribeWorkspaceHistory,
} from '../services/firestoreSync';
import { ChangeLogAction, ChangeLogEntry } from '../types/academic';

interface HistoryViewProps {
  workspaceUid: string;
  currentUid: string;
}

const ACTION_LABELS: Record<ChangeLogAction, string> = {
  score_update: 'Nilai',
  bulk_score: 'Nilai Massal',
  config_update: 'Pengaturan',
  uh_delete: 'Hapus Kolom UH',
  student_create: 'Tambah Murid',
  student_update: 'Edit Murid',
  student_delete: 'Hapus Murid',
  student_bulk_add: 'Tambah Massal',
  class_create: 'Buat Kelas',
  class_update: 'Edit Kelas',
  class_delete: 'Hapus Kelas',
  undo: 'Undo',
  redo: 'Redo',
  member_add: 'Tambah Pengelola',
  member_toggle: 'Status Pengelola',
  member_remove: 'Cabut Pengelola',
  subject_update: 'Mata Pelajaran',
  scores_lock: 'Kunci Nilai',
  scores_unlock: 'Buka Kunci',
  lock_password_update: 'Password Kunci',
};

function formatDateTime(iso: string): string {
  if (!iso) return 'Baru saja';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Baru saja';
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function formatRelativeTime(iso: string, nowMs: number): string {
  if (!iso) return 'Baru saja';
  const date = new Date(iso);
  const ts = date.getTime();
  if (Number.isNaN(ts)) return 'Baru saja';
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 45) return 'Baru saja';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} menit lalu`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} jam lalu`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay === 1) return 'Kemarin';
  if (diffDay < 7) return `${diffDay} hari lalu`;
  return formatDateTime(iso);
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  workspaceUid,
  currentUid,
}) => {
  const [logs, setLogs] = useState<ChangeLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    setLoading(true);
    const unsub = subscribeWorkspaceHistory(workspaceUid, (list) => {
      setLogs(list);
      setLoading(false);
    });
    return () => unsub();
  }, [workspaceUid]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className="space-y-4">
      <div className="flex flex-col justify-between gap-2 border-b border-slate-200/80 pb-3 sm:flex-row sm:items-end">
        <div className="flex items-center gap-2.5">
          <History className="h-5 w-5 text-brand-700" />
          <div>
            <h1 className="font-display text-xl font-bold tracking-tight text-slate-900">
              History Perubahan
            </h1>
            <p className="text-xs text-slate-500">
              Menampilkan {MAX_VISIBLE_HISTORY_LOGS} perubahan terakhir beserta
              pengubah dan waktunya.
            </p>
          </div>
        </div>
        <span className="text-xs font-medium text-slate-500 whitespace-nowrap shrink-0 tabular-nums">
          {logs.length} / {MAX_VISIBLE_HISTORY_LOGS} tercatat
        </span>
      </div>

      {loading ? (
        <div className="flex h-48 items-center justify-center rounded-xl border border-slate-200/80 bg-white text-xs text-slate-500">
          Memuat riwayat perubahan...
        </div>
      ) : logs.length === 0 ? (
        <div className="flex h-52 flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-white px-6 text-center">
          <Clock className="h-6 w-6 text-slate-300" />
          <p className="mt-2 text-sm font-medium text-slate-700">
            Belum ada riwayat perubahan
          </p>
          <p className="mt-1 max-w-sm text-xs text-slate-500">
            Setiap perubahan nilai, formula, kelas, murid, atau pengelola mapel
            akan otomatis tercatat di sini.
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200/80 bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="w-10 px-4 py-2.5 text-center whitespace-nowrap">
                    #
                  </th>
                  <th className="px-4 py-2.5 whitespace-nowrap">Waktu</th>
                  <th className="px-4 py-2.5 whitespace-nowrap">
                    Diubah Oleh
                  </th>
                  <th className="px-4 py-2.5 whitespace-nowrap">Kategori</th>
                  <th className="px-4 py-2.5">Detail Perubahan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((entry, idx) => {
                  const isMe = entry.actorUid === currentUid;
                  return (
                    <tr
                      key={entry.id}
                      className="transition-colors hover:bg-slate-50/70"
                    >
                      <td className="px-4 py-2.5 text-center font-mono text-[11px] text-slate-400 tabular-nums">
                        {idx + 1}
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <div className="font-medium text-slate-800">
                          {formatRelativeTime(entry.createdAt, nowMs)}
                        </div>
                        <div className="font-mono text-[11px] text-slate-400 tabular-nums">
                          {formatDateTime(entry.createdAt)}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <div className="flex items-center gap-1.5 font-medium text-slate-900">
                          <span>{entry.actorName}</span>
                          {isMe && (
                            <span className="text-[10px] font-normal text-brand-700">
                              (Anda)
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {entry.actorRole === 'owner'
                            ? 'Akun Utama'
                            : 'Guru Pendamping'}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <span className="inline-flex rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                          {ACTION_LABELS[entry.action] ?? 'Perubahan'}
                        </span>
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="font-medium text-slate-900">
                          {entry.target}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          {entry.summary}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
