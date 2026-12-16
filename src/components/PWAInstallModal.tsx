import { Download, Smartphone, X } from 'lucide-react';
import React, { useState } from 'react';
import type { usePWAInstall } from '../hooks/usePWAInstall';

type PWAInstallState = ReturnType<typeof usePWAInstall>;

interface PWAInstallGuideDialogProps {
  open: boolean;
  onClose: () => void;
  isIOSSafari: boolean;
  isFirefoxAndroid: boolean;
}

const PWAInstallGuideDialog: React.FC<PWAInstallGuideDialogProps> = ({
  open,
  onClose,
  isIOSSafari,
  isFirefoxAndroid,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pwa-guide-title"
    >
      <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-5 pb-safe shadow-xl dark:border-slate-800 dark:bg-[#161B22] sm:rounded-2xl sm:p-6">
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-slate-300 dark:bg-slate-700 sm:hidden" />
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#2B4ACB]/10 text-[#2B4ACB] dark:bg-[#5C7CFA]/15 dark:text-[#5C7CFA]">
              <Smartphone className="h-5 w-5" />
            </div>
            <div>
              <h2 id="pwa-guide-title" className="text-base font-semibold text-slate-900 dark:text-white">
                Install Local AI on Your Device
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Runs standalone like a native app &amp; ready for full offline use
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close installation guide"
            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 space-y-3 text-sm text-slate-700 dark:text-slate-300">
          {isIOSSafari ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-900/60">
              <p className="font-semibold text-slate-900 dark:text-white">Safari Guide (iPhone / iPad)</p>
              <ol className="mt-2 list-decimal space-y-1.5 pl-4 text-xs leading-relaxed">
                <li>Tap the <strong>Share</strong> button in the Safari toolbar.</li>
                <li>Scroll down and choose <strong>Add to Home Screen</strong>.</li>
                <li>Tap <strong>Add</strong> to install the app.</li>
              </ol>
            </div>
          ) : isFirefoxAndroid ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-900/60">
              <p className="font-semibold text-slate-900 dark:text-white">Mozilla Firefox Android Guide</p>
              <ol className="mt-2 list-decimal space-y-1.5 pl-4 text-xs leading-relaxed">
                <li>Tap the <strong>three-dot menu (⋮)</strong> icon in the Firefox toolbar.</li>
                <li>Select <strong>Install</strong> or <strong>Add to Home Screen</strong>.</li>
              </ol>
            </div>
          ) : null}
        </div>

        <button
          type="button"
          onClick={onClose}
          className="mt-5 w-full min-h-[44px] rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
        >
          Got It
        </button>
      </div>
    </div>
  );
};

interface PWAInstallButtonProps {
  pwa: PWAInstallState;
  variant?: 'header' | 'mobile-bar';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  pwa,
  variant = 'header',
}) => {
  const {
    canShowInstall,
    isInstallable,
    isIOSSafari,
    isFirefoxAndroid,
    install,
  } = pwa;
  const [showGuide, setShowGuide] = useState(false);

  if (!canShowInstall) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  if (variant === 'mobile-bar') {
    return (
      <>
        <div className="mb-3 flex items-center justify-between gap-3 rounded-2xl border border-[#2B4ACB]/20 bg-[#2B4ACB]/[0.05] px-3.5 py-2.5 dark:border-[#5C7CFA]/25 dark:bg-[#5C7CFA]/10 sm:hidden">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#2B4ACB]/12 text-[#2B4ACB] dark:bg-[#5C7CFA]/20 dark:text-[#5C7CFA]">
              <Smartphone className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-slate-900 dark:text-white">
                Install Local AI App
              </p>
              <p className="truncate text-[11px] text-slate-600 dark:text-slate-400">
                Use offline from your home screen
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleClick()}
            className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-[#2B4ACB] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#233DA8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2B4ACB] dark:bg-[#3B5BDB] dark:hover:bg-[#2B4ACB]"
          >
            <Download className="h-3.5 w-3.5 shrink-0" />
            <span>Install</span>
          </button>
        </div>

        <PWAInstallGuideDialog
          open={showGuide}
          onClose={() => setShowGuide(false)}
          isIOSSafari={isIOSSafari}
          isFirefoxAndroid={isFirefoxAndroid}
        />
      </>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        title="Install PWA App to Phone or Laptop"
        className="hidden sm:inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl bg-[#2B4ACB] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#233DA8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2B4ACB] dark:bg-[#3B5BDB] dark:hover:bg-[#2B4ACB]"
      >
        <Download className="h-3.5 w-3.5 shrink-0" />
        <span>Install App</span>
      </button>

      <PWAInstallGuideDialog
        open={showGuide}
        onClose={() => setShowGuide(false)}
        isIOSSafari={isIOSSafari}
        isFirefoxAndroid={isFirefoxAndroid}
      />
    </>
  );
};
