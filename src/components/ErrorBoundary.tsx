import React from 'react';
import { getAppStrings } from '../i18n/translations';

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
    const strings = getAppStrings();
    let readable = error.message || strings.errorBoundary.fallbackError;
    try {
      const parsed = JSON.parse(error.message) as { error?: string; operationType?: string };
      if (parsed && parsed.error) {
        readable = strings.errorBoundary.syncIssue(
          parsed.operationType || 'storage',
          parsed.error
        );
      }
    } catch {
      // Plain error message
    }
    return { hasError: true, message: readable };
  }

  render() {
    if (this.state.hasError) {
      const strings = getAppStrings();
      return (
        <div className="flex min-h-[100dvh] items-center justify-center bg-[#F8F9FA] p-4 text-slate-900 dark:bg-[#0D1117] dark:text-slate-100">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-[#161B22]">
            <h1 className="text-lg font-bold text-slate-900 dark:text-white">
              {strings.errorBoundary.title}
            </h1>
            <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="mt-4 inline-flex min-h-[42px] items-center justify-center rounded-xl bg-[#2B4ACB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#233DA8]"
            >
              {strings.errorBoundary.reloadBtn}
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
