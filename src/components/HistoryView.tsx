import React, { useEffect, useMemo, useState } from 'react';
import { QueryDocumentSnapshot } from 'firebase/firestore';
import { Clock, History } from 'lucide-react';
import {
  fetchOlderWorkspaceHistory,
  HISTORY_PAGE_SIZE,
  subscribeWorkspaceHistory,
} from '../services/firestoreSync';
import { ChangeLogAction, ChangeLogEntry } from '../types/academic';

interface HistoryViewProps {
  workspaceUid: string;
  currentUid: string;
  activeSubject: string;
}

const SCORE_SCOPED_ACTIONS = new Set<ChangeLogAction>([
  'score_update',
  'bulk_score',
  'config_update',
  'uh_delete',
  'scores_lock',
  'scores_unlock',
  'undo',
  'redo',
]);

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
  activeSubject,
}) => {
  const [liveLogs, setLiveLogs] = useState<ChangeLogEntry[]>([]);
  const [olderLogs, setOlderLogs] = useState<ChangeLogEntry[]>([]);
  const [lastDoc, setLastDoc] = useState<QueryDocumentSnapshot | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLiveLogs([]);
    setOlderLogs([]);
    setLastDoc(null);
    setHasMore(false);
    setLoadMoreError(null);

    let hasInitializedCursor = false;

    const unsub = subscribeWorkspaceHistory(
      workspaceUid,
      (res) => {
        if (!active) return;
        setLiveLogs(res.logs);
        if (!hasInitializedCursor) {
          hasInitializedCursor = true;
          setLastDoc(res.lastDoc);
          setHasMore(res.hasMore);
        }
        setLoading(false);
      },
      HISTORY_PAGE_SIZE
    );

    return () => {
      active = false;
      unsub();
    };
  }, [workspaceUid]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const normalizedSubject = activeSubject.trim().toLowerCase();

  const mergedLogs = useMemo(() => {
    const byId = new Map<string, ChangeLogEntry>();
    for (const entry of liveLogs) {
      byId.set(entry.id, entry);
    }
    for (const entry of olderLogs) {
      if (!byId.has(entry.id)) {
        byId.set(entry.id, entry);
      }
    }
    const list = Array.from(byId.values()).filter((entry) => {
      // Never display class edit history
      if (entry.action === 'class_update') {
        return false;
      }
      const entrySubject = entry.subject?.trim().toLowerCase() ?? '';
      // Score/gradebook history must match the account's active subject
      if (SCORE_SCOPED_ACTIONS.has(entry.action)) {
        return Boolean(entrySubject) && entrySubject === normalizedSubject;
      }
      // For other entries that carry a subject tag, scope them to the active subject too
      if (entrySubject) {
        return entrySubject === normalizedSubject;
      }
      return true;
    });
    list.sort((a, b) => {
      const idDiff = a.id.localeCompare(b.id);
      if (idDiff !== 0) return idDiff;
      return b.createdAt.localeCompare(a.createdAt);
    });
    return list;
  }, [liveLogs, olderLogs, normalizedSubject]);

  const handleLoadMore = async () => {
    if (!lastDoc || loadingMore) return;
    setLoadingMore(true);
    setLoadMoreError(null);
    try {
      const page = await fetchOlderWorkspaceHistory(
        workspaceUid,
        lastDoc,
        HISTORY_PAGE_SIZE
      );
      setOlderLogs((prev) => {
        const seen = new Set(prev.map((item) => item.id));
        const additions = page.logs.filter((item) => !seen.has(item.id));
        return [...prev, ...additions];
      });
      setLastDoc(page.lastDoc);
      setHasMore(page.hasMore);
    } catch {
      setLoadMoreError('Gagal memuat riwayat berikutnya. Silakan coba lagi.');
    } finally {
      setLoadingMore(false);
    }
  };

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
              Menampilkan riwayat perubahan untuk mata pelajaran{' '}
              <span className="font-medium text-slate-700">{activeSubject}</span>{' '}
              beserta pengubah dan waktunya.
            </p>
          </div>
        </div>
        <span className="text-xs font-medium text-slate-500 whitespace-nowrap shrink-0 tabular-nums">
          {mergedLogs.length}
          {hasMore ? '+' : ''} perubahan tercatat
        </span>
      </div>

      {loading ? (
        <div className="flex h-48 items-center justify-center rounded-xl border border-slate-200/80 bg-white text-xs text-slate-500">
          Memuat riwayat perubahan...
        </div>
      ) : mergedLogs.length === 0 ? (
        <div className="space-y-3">
          <div className="flex h-52 flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-white px-6 text-center">
            <Clock className="h-6 w-6 text-slate-300" />
            <p className="mt-2 text-sm font-medium text-slate-700">
              Belum ada riwayat perubahan untuk {activeSubject}
            </p>
            <p className="mt-1 max-w-sm text-xs text-slate-500">
              Perubahan nilai, formula, murid, atau aktivitas kunci nilai pada
              mata pelajaran {activeSubject} akan otomatis tercatat di sini.
            </p>
          </div>
          {(hasMore || loadMoreError) && (
            <div className="flex flex-col items-center gap-2 pt-1">
              {loadMoreError && (
                <p className="text-xs text-red-600">{loadMoreError}</p>
              )}
              {hasMore && (
                <button
                  type="button"
                  onClick={handleLoadMore}
                  disabled={loadingMore}
                  className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition-colors hover:border-brand-200 hover:bg-brand-50 hover:text-brand-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {loadingMore ? 'Memuat...' : 'Muat lebih banyak'}
                </button>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3">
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
                  {mergedLogs.map((entry, idx) => {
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

          {(hasMore || loadMoreError) && (
            <div className="flex flex-col items-center gap-2 pt-1">
              {loadMoreError && (
                <p className="text-xs text-red-600">{loadMoreError}</p>
              )}
              {hasMore && (
                <button
                  type="button"
                  onClick={handleLoadMore}
                  disabled={loadingMore}
                  className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition-colors hover:border-brand-200 hover:bg-brand-50 hover:text-brand-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {loadingMore ? 'Memuat...' : 'Muat lebih banyak'}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
