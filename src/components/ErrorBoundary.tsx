import React from 'react';
import { AlertTriangle, LogOut, RefreshCw } from 'lucide-react';
import { FIREBASE_DATABASE_ID, FIREBASE_PROJECT_ID, signOutGoogle } from '../firebase';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  isQuotaError: boolean;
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
    };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const raw = error instanceof Error ? error.message : String(error);
    let displayMsg = raw;
    try {
      const parsed = JSON.parse(raw) as { error?: string; operationType?: string; path?: string };
      if (parsed && parsed.error) {
        displayMsg = `${parsed.error}${parsed.path ? ` (${parsed.operationType || 'op'}: ${parsed.path})` : ''}`;
      }
    } catch {
      // plain string error
    }
    const isQuotaError = displayMsg.toLowerCase().includes('quota exceeded');
    return {
      hasError: true,
      message: displayMsg,
      isQuotaError,
    };
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const upgradeUrl = `https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/firestore/databases/${FIREBASE_DATABASE_ID}/data?openUpgradeDialog=true`;

    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f6f2e8] p-4">
        <div className="w-full max-w-lg rounded-2xl border border-red-200 bg-[#fdfaf3] p-6 shadow-xl">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-100 text-red-700">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-base font-bold text-slate-900">Terjadi Kendala Koneksi Database</h2>
              <p className="mt-1 break-words text-xs leading-relaxed text-slate-600">
                {this.state.message || 'Gagal memproses operasi database Firestore.'}
              </p>
              {this.state.isQuotaError && (
                <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  <p>
                    Kuota harian gratis Firestore tercapai dan akan direset keesokan harinya. Detail kuota tersedia di kolom Spark (Enterprise edition) pada{' '}
                    <a
                      href="https://firebase.google.com/pricing#cloud-firestore"
                      target="_blank"
                      rel="noreferrer"
                      className="font-semibold underline"
                    >
                      Firebase Pricing
                    </a>{' '}
                    atau buka{' '}
                    <a
                      href={upgradeUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="font-semibold underline"
                    >
                      Konsol Firestore
                    </a>
                    .
                  </p>
                </div>
              )}
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#064e3b] px-4 py-2 text-xs font-semibold text-white hover:bg-[#042f24]"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Muat Ulang</span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await signOutGoogle();
                    } finally {
                      window.location.reload();
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#d9ceb4] bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Keluar Akun</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }
}
