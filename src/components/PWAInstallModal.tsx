import { Download, Smartphone, X } from 'lucide-react';
import React, { useState } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const {
    canShowInstall,
    isInstallable,
    isIOSSafari,
    isFirefoxAndroid,
    install,
  } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  // Hide if already installed as PWA or browser does not support PWA install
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

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        title="Install PWA App to Phone or Laptop"
        className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl bg-[#2B4ACB] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#233DA8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2B4ACB]"
      >
        <Download className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">Install App</span>
        <span className="sm:hidden">Install</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-0 backdrop-blur-xs sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-guide-title"
        >
          <div className="w-full max-w-md rounded-t-3xl border border-slate-200 bg-white p-5 shadow-xl dark:border-slate-800 dark:bg-[#161B22] sm:rounded-2xl sm:p-6">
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
                onClick={() => setShowGuide(false)}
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
              onClick={() => setShowGuide(false)}
              className="mt-5 w-full min-h-[44px] rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
            >
              Got It
            </button>
          </div>
        </div>
      )}
    </>
  );
};
