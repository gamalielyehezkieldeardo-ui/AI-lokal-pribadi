import { Check, Cpu, HardDriveDownload, WifiOff, X } from 'lucide-react';
import React from 'react';
import { getRuntimeEnvironmentInfo, isModelCachedOffline } from '../services/localAiEngine';
import { AI_ENGINES, type AiEngineId, type ModelLoadState } from '../types/chat';

interface ModelSheetProps {
  open: boolean;
  onClose: () => void;
  activeEngine: AiEngineId;
  onSelectEngine: (id: AiEngineId) => void;
  modelState: ModelLoadState;
  onPreloadModel: (id: AiEngineId) => void;
  isOnline: boolean;
}

export const ModelSheet: React.FC<ModelSheetProps> = ({
  open,
  onClose,
  activeEngine,
  onSelectEngine,
  modelState,
  onPreloadModel,
  isOnline,
}) => {
  if (!open) return null;

  const runtimeInfo = getRuntimeEnvironmentInfo();
  const engineList = Object.values(AI_ENGINES);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="model-sheet-title"
    >
      <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-5 shadow-xl dark:border-slate-800 dark:bg-[#161B22] sm:rounded-2xl sm:p-6">
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-slate-300 dark:bg-slate-700 sm:hidden" />

        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#2B4ACB]/10 text-[#2B4ACB] dark:bg-[#5C7CFA]/15 dark:text-[#5C7CFA]">
              <Cpu className="h-5 w-5" />
            </div>
            <div>
              <h2 id="model-sheet-title" className="text-base font-semibold text-slate-900 dark:text-white">
                Mesin AI Lokal Perangkat
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {runtimeInfo.wasmModeLabel} · Tanpa WebGPU
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pengaturan model"
            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 space-y-3">
          {engineList.map((engine) => {
            const selected = activeEngine === engine.id;
            const cached = isModelCachedOffline(engine.id);
            const isNeural = engine.id !== 'instant-nlp';
            const isLoadingThis = selected && modelState.status === 'loading';

            return (
              <div
                key={engine.id}
                className={`rounded-2xl border p-4 transition-colors ${
                  selected
                    ? 'border-[#2B4ACB] bg-[#2B4ACB]/[0.04] dark:border-[#5C7CFA] dark:bg-[#5C7CFA]/[0.08]'
                    : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0D1117]/50'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => onSelectEngine(engine.id)}
                    className="flex-1 text-left"
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900 dark:text-white">
                        {engine.name}
                      </span>
                      {selected && (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#2B4ACB] dark:text-[#5C7CFA]">
                          <Check className="h-3.5 w-3.5" />
                          Aktif
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-mono">{engine.sizeLabel}</span>
                      <span aria-hidden="true">·</span>
                      <span className={cached ? 'font-medium text-emerald-700 dark:text-emerald-400' : ''}>
                        {cached ? 'Tersedia Offline' : isOnline ? 'Perlu unduh 1x' : 'Belum diunduh'}
                      </span>
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                      {engine.description}
                    </p>
                  </button>
                </div>

                {isNeural && (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={isLoadingThis || (!isOnline && !cached)}
                      onClick={() => {
                        onSelectEngine(engine.id);
                        onPreloadModel(engine.id);
                      }}
                      className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                    >
                      {!isOnline && !cached ? (
                        <>
                          <WifiOff className="h-3.5 w-3.5" />
                          <span>Butuh Internet 1x untuk Unduh</span>
                        </>
                      ) : (
                        <>
                          <HardDriveDownload className="h-3.5 w-3.5" />
                          <span>
                            {isLoadingThis
                              ? `Memuat... ${modelState.progress}%`
                              : cached
                              ? 'Muat ke Memori (Cache Offline)'
                              : 'Unduh & Simpan ke Cache Offline'}
                          </span>
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {modelState.status === 'loading' && (
          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
              <span className="truncate pr-2">{modelState.progressText}</span>
              <span className="font-mono tabular-nums">{modelState.progress}%</span>
            </div>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
              <div
                className="h-full rounded-full bg-[#2B4ACB] transition-all duration-200 dark:bg-[#5C7CFA]"
                style={{ width: `${modelState.progress}%` }}
              />
            </div>
          </div>
        )}

        {modelState.status === 'error' && modelState.errorMessage && (
          <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
            {modelState.errorMessage}
          </div>
        )}

        <div className="mt-5 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] w-full rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white sm:w-auto"
          >
            Selesai
          </button>
        </div>
      </div>
    </div>
  );
};
