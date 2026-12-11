import React, { Component, ReactNode } from 'react';

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
  errorInfo: React.ErrorInfo | null;
}

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null, errorInfo: null };
  }

  // Berapa kali auto-heal quota sudah dicoba; mencegah loop remount -> error -> remount.
  private quotaHeals = 0;

  static isQuotaError(error: Error): boolean {
    const msg = String(error?.message || error || '');
    return (
      error?.name === 'QuotaExceededError' ||
      error?.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
      msg.includes('quota') ||
      msg.includes('Quota') ||
      msg.includes('exceeded the quota')
    );
  }

  static getDerivedStateFromError(error: Error): State {
    if (ErrorBoundary.isQuotaError(error)) {
      console.warn('[ErrorBoundary] Auto-healing from QuotaExceededError');
      try {
        if (typeof window !== 'undefined' && window.localStorage) {
          const prunables = ['audit_logs', 'hospital_wa_logs', 'patient_notifications', 'hospital_pasien', 'db_pasien'];
          prunables.forEach(k => {
            
          });
        }
      } catch (e) {}
      // Auto-recover (sekali) dilakukan di componentDidCatch agar tidak loop.
    }

    return { hasError: true, error, errorInfo: null };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('ErrorBoundary caught an error:', error, errorInfo);
    if (ErrorBoundary.isQuotaError(error)) {
      // Auto-heal hanya sekali; jika error quota terulang, tampilkan fallback alih-alih loop.
      this.quotaHeals += 1;
      if (this.quotaHeals <= 1) {
        // Auto-recover so the screen doesn't crash on mobile devices
        this.setState({ hasError: false, error: null, errorInfo: null });
        return;
      }
    }
    this.setState({
      error,
      errorInfo,
    });
  }

  handleReset = () => {
    this.quotaHeals = 0;
    this.setState({ hasError: false, error: null, errorInfo: null });
  };

  handleGoHome = () => {
    window.location.href = '/';
  };

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }

      return (
        <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-900 p-4">
          <div className="max-w-lg w-full bg-white dark:bg-slate-800 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-700 p-8 text-center">
            <div className="w-20 h-20 bg-red-100 dark:bg-red-900/30 rounded-full flex items-center justify-center mx-auto mb-6">
              <svg className="w-10 h-10 text-red-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L4.082 16.5c-.77.833.192 2.5 1.732 2.5z" />
              </svg>
            </div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-white mb-3">
              Terjadi Kesalahan
            </h1>
            <p className="text-slate-600 dark:text-slate-400 mb-6">
              Modul ini mengalami error. Anda bisa mencoba memuat ulang atau kembali ke dashboard.
            </p>

            {this.state.error && (
              <div className="mb-6 p-4 bg-slate-100 dark:bg-slate-900/50 rounded-lg text-left overflow-auto max-h-40">
                <code className="text-xs text-red-600 dark:text-red-400 whitespace-pre-wrap">
                  {this.state.error.toString()}
                </code>
              </div>
            )}

            <div className="flex gap-3 justify-center">
              <button
                onClick={this.handleReset}
                className="px-6 py-2.5 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700 transition-colors"
              >
                🔄 Coba Lagi
              </button>
              <button
                onClick={this.handleGoHome}
                className="px-6 py-2.5 bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg font-medium hover:bg-slate-300 dark:hover:bg-slate-600 transition-colors"
              >
                🏠 Ke Dashboard
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
