import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'Terjadi kendala pada sistem.',
    };
  }

  render() {
    if (this.state.hasError) {
      let friendlyDetail = 'Silakan muat ulang halaman atau periksa hak akses akun Anda.';
      try {
        const parsed = JSON.parse(this.state.message);
        if (parsed?.operationType && parsed?.path) {
          friendlyDetail = `Operasi ${parsed.operationType} pada ${parsed.path} tidak dapat diproses (${parsed.error}).`;
        }
      } catch {
        friendlyDetail = this.state.message;
      }

      return (
        <div className="min-h-[100dvh] pv-canvas flex items-center justify-center p-4 sm:p-6 safe-top safe-bottom safe-x">
          <div className="max-w-md w-full pv-surface border rounded-2xl p-6">
            <h1 className="font-display text-lg font-bold pv-heading">
              Terjadi Gangguan Sistem
            </h1>
            <p className="mt-2 text-sm pv-text-secondary leading-relaxed break-words">
              {friendlyDetail}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 w-full min-h-[44px] py-2.5 px-4 rounded-xl pv-btn-primary text-sm font-medium cursor-pointer"
            >
              Muat Ulang Aplikasi
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
