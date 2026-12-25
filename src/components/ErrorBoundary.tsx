import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  isQuotaError: boolean;
  isOfflineError: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = {
      hasError: false,
      message: '',
      isQuotaError: false,
      isOfflineError: false,
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let readableMessage = error.message || 'Terjadi kesalahan pada aplikasi.';
    try {
      const parsed = JSON.parse(error.message) as {
        error?: string;
        path?: string;
        operationType?: string;
        authInfo?: { userId?: string | null };
      };
      if (parsed?.error) {
        const meta: string[] = [];
        if (parsed.operationType) meta.push(`op: ${parsed.operationType}`);
        if (parsed.path) meta.push(`path: ${parsed.path}`);
        if (parsed.authInfo?.userId) meta.push(`uid: ${parsed.authInfo.userId}`);
        readableMessage =
          meta.length > 0 ? `${parsed.error} (${meta.join(', ')})` : parsed.error;
      }
    } catch {
      // Non-JSON error message
    }

    const lower = readableMessage.toLowerCase();
    const isQuotaError = lower.includes('quota exceeded');
    const isOfflineError =
      lower.includes('client is offline') ||
      lower.includes('could not reach cloud firestore backend') ||
      lower.includes('network-request-failed');

    return {
      hasError: true,
      message: readableMessage,
      isQuotaError,
      isOfflineError,
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('ErrorBoundary caught:', error, info);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F4F6F9] px-4">
        <div className="w-full max-w-lg rounded-2xl border border-slate-200/90 bg-white p-6 shadow-sm">
          <div className="flex items-start gap-3">
            <div className="rounded-lg bg-red-50 p-2 text-red-600">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div className="flex-1">
              <h1 className="text-base font-semibold tracking-tight text-slate-900">
                {this.state.isQuotaError
                  ? 'Kuota Harian Firestore Tercapai'
                  : this.state.isOfflineError
                  ? 'Koneksi ke Database Terputus'
                  : 'Terjadi Gangguan Sinkronisasi Data'}
              </h1>
              <p className="mt-1.5 text-sm text-slate-600">
                {this.state.isQuotaError
                  ? 'Batas penggunaan gratis harian Firestore telah tercapai dan akan direset pada hari berikutnya.'
                  : this.state.isOfflineError
                  ? 'Tidak dapat menjangkau server Firestore. Periksa koneksi internet Anda lalu muat ulang halaman.'
                  : 'Permintaan ke database tidak dapat diproses. Silakan muat ulang halaman atau periksa akses akun Anda.'}
              </p>
              <div className="mt-3 rounded-lg border border-slate-200/80 bg-[#F8FAFC] p-3 font-mono text-xs text-slate-700 break-words">
                {this.state.message}
              </div>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="mt-4 inline-flex items-center gap-2 rounded-lg bg-brand-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-brand-800"
              >
                <RotateCcw className="h-4 w-4" />
                Muat Ulang Halaman
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }
}
