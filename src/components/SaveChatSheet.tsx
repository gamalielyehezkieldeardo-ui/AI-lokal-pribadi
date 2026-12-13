import { CheckCircle2, FileDown, FileJson, FileText, FolderSync, Unlink, X } from 'lucide-react';
import React from 'react';
import { supportsFileSystemAccess } from '../utils/chatFile';

interface SaveChatSheetProps {
  open: boolean;
  onClose: () => void;
  activeFilename: string;
  onFilenameChange: (name: string) => void;
  hasAutoSaveHandle: boolean;
  lastSavedAt: string | null;
  onBindAutoSave: () => void;
  onDisconnectAutoSave: () => void;
  onDownloadJson: () => void;
  onDownloadAichat: () => void;
  onDownloadTxt: () => void;
  messageCount: number;
}

export const SaveChatSheet: React.FC<SaveChatSheetProps> = ({
  open,
  onClose,
  activeFilename,
  onFilenameChange,
  hasAutoSaveHandle,
  lastSavedAt,
  onBindAutoSave,
  onDisconnectAutoSave,
  onDownloadJson,
  onDownloadAichat,
  onDownloadTxt,
  messageCount,
}) => {
  if (!open) return null;

  const fsSupported = supportsFileSystemAccess();

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="save-sheet-title"
    >
      <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-5 shadow-xl dark:border-slate-800 dark:bg-[#161B22] sm:rounded-2xl sm:p-6">
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-slate-300 dark:bg-slate-700 sm:hidden" />

        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#2B4ACB]/10 text-[#2B4ACB] dark:bg-[#5C7CFA]/15 dark:text-[#5C7CFA]">
              <FileDown className="h-5 w-5" />
            </div>
            <div>
              <h2 id="save-sheet-title" className="text-base font-semibold text-slate-900 dark:text-white">
                Simpan Chat ke File Perangkat
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {messageCount} pesan siap disimpan ke penyimpanan lokal
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog simpan file"
            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4">
          <label
            htmlFor="chat-filename-input"
            className="block text-xs font-medium text-slate-600 dark:text-slate-300"
          >
            Nama File Percakapan
          </label>
          <input
            id="chat-filename-input"
            type="text"
            value={activeFilename}
            onChange={(e) => onFilenameChange(e.target.value)}
            placeholder="chat-pribadi.json"
            className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 font-mono text-sm text-slate-900 focus:border-[#2B4ACB] focus:outline-none dark:border-slate-700 dark:bg-[#0D1117] dark:text-white dark:focus:border-[#5C7CFA]"
          />
        </div>

        {/* Mode A: Real-Time Auto-Save */}
        <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-[#0D1117]/60">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Mode Auto-Save Real-Time
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                {fsSupported
                  ? 'Pilih lokasi file di File Manager sekali saja. Setiap pesan baru dan balasan AI otomatis tertulis langsung ke file fisik (.json).'
                  : 'Browser ini (Firefox / Safari) tidak mendukung penulisan langsung File System Access API. Gunakan tombol unduh universal di bawah.'}
              </p>
            </div>
          </div>

          {hasAutoSaveHandle ? (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <span>
                  Auto-Save aktif ke <strong className="font-mono">{activeFilename}</strong>
                  {lastSavedAt ? ` · ${lastSavedAt}` : ''}
                </span>
              </div>
              <button
                type="button"
                onClick={onDisconnectAutoSave}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 font-medium text-emerald-800 hover:bg-emerald-100 dark:text-emerald-200 dark:hover:bg-emerald-900/50"
              >
                <Unlink className="h-3.5 w-3.5" />
                <span>Putuskan</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={!fsSupported}
              onClick={onBindAutoSave}
              className="mt-3 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#2B4ACB] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#233DA8] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <FolderSync className="h-4 w-4" />
              <span>Hubungkan File Auto-Save (.json)</span>
            </button>
          )}
        </div>

        {/* Mode B: Universal Manual Download */}
        <div className="mt-4 space-y-2">
          <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
            Unduh Manual Universal (Firefox, Safari, Chrome, iOS & Android)
          </p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <button
              type="button"
              onClick={onDownloadJson}
              className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
            >
              <FileJson className="h-4 w-4 text-[#2B4ACB] dark:text-[#5C7CFA]" />
              <span>Simpan .JSON</span>
            </button>
            <button
              type="button"
              onClick={onDownloadAichat}
              className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
            >
              <FileJson className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              <span>Simpan .AICHAT</span>
            </button>
            <button
              type="button"
              onClick={onDownloadTxt}
              className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
            >
              <FileText className="h-4 w-4 text-slate-500 dark:text-slate-400" />
              <span>Simpan .TXT</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
