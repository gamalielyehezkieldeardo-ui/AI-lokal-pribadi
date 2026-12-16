import { AlertTriangle, FileText, History, MessageSquare, Trash2, X } from 'lucide-react';
import React, { useState } from 'react';
import type { ChatSessionRecord } from '../types/chat';

interface HistorySheetProps {
  open: boolean;
  onClose: () => void;
  sessions: ChatSessionRecord[];
  activeSessionId: string;
  onSelectSession: (session: ChatSessionRecord) => void;
  onConfirmDeleteSession: (session: ChatSessionRecord) => Promise<void>;
}

export const HistorySheet: React.FC<HistorySheetProps> = ({
  open,
  onClose,
  sessions,
  activeSessionId,
  onSelectSession,
  onConfirmDeleteSession,
}) => {
  const [pendingDelete, setPendingDelete] = useState<ChatSessionRecord | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  if (!open) return null;

  const handleConfirmDelete = async () => {
    if (!pendingDelete || isDeleting) return;
    setIsDeleting(true);
    try {
      await onConfirmDeleteSession(pendingDelete);
      setPendingDelete(null);
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="history-sheet-title"
    >
      <div className="flex max-h-[88dvh] w-full max-w-xl flex-col rounded-t-3xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-[#161B22] sm:rounded-2xl">
        <div className="shrink-0 p-5 pb-3 sm:p-6 sm:pb-4">
          <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-slate-300 dark:bg-slate-700 sm:hidden" />
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#2B4ACB]/10 text-[#2B4ACB] dark:bg-[#5C7CFA]/15 dark:text-[#5C7CFA]">
                <History className="h-5 w-5" />
              </div>
              <div>
                <h2 id="history-sheet-title" className="text-base font-semibold text-slate-900 dark:text-white">
                  Saved Chat History
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {sessions.length} conversation {sessions.length === 1 ? 'session' : 'sessions'} stored locally on this device
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close chat history"
              className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-5 pb-5 sm:px-6 sm:pb-6">
          {sessions.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 px-4 py-10 text-center dark:border-slate-800">
              <MessageSquare className="mx-auto h-7 w-7 text-slate-400 dark:text-slate-500" />
              <p className="mt-3 text-sm font-medium text-slate-800 dark:text-slate-200">
                No chat history yet
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Any conversation you start or open from a file will appear here.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200/80 border-t border-slate-200/80 dark:divide-slate-800 dark:border-slate-800">
              {sessions.map((session) => {
                const isActive = session.id === activeSessionId;
                const lastMsg = session.messages[session.messages.length - 1];
                const updatedLabel = new Date(session.updatedAt).toLocaleString('en-US', {
                  dateStyle: 'short',
                  timeStyle: 'short',
                });

                return (
                  <div
                    key={session.id}
                    className={`flex items-start justify-between gap-3 py-3.5 ${
                      isActive ? 'bg-[#2B4ACB]/[0.03] -mx-2 px-2 rounded-xl dark:bg-[#5C7CFA]/[0.06]' : ''
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onSelectSession(session);
                        onClose();
                      }}
                      className="min-w-0 flex-1 overflow-hidden text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2B4ACB]"
                    >
                      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="max-w-full truncate font-mono text-sm font-semibold text-slate-900 dark:text-white">
                          {session.filename}
                        </span>
                        {isActive && (
                          <span className="shrink-0 text-xs font-semibold text-[#2B4ACB] dark:text-[#5C7CFA]">
                            · Currently Open
                          </span>
                        )}
                      </div>

                      <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                        {lastMsg ? lastMsg.content : 'Empty conversation'}
                      </p>

                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        <span>{session.messages.length} {session.messages.length === 1 ? 'message' : 'messages'}</span>
                        <span aria-hidden="true">·</span>
                        <span>{updatedLabel}</span>
                        {session.downloadedFiles.length > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1 font-mono text-slate-700 dark:text-slate-300">
                              <FileText className="h-3 w-3" />
                              {session.downloadedFiles.length} saved {session.downloadedFiles.length === 1 ? 'file' : 'files'}
                            </span>
                          </>
                        )}
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setPendingDelete(session)}
                      aria-label={`Delete history ${session.filename}`}
                      className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300 dark:hover:bg-rose-900/50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Delete</span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Confirmation Dialog: Confirm Permanent Deletion */}
      {pendingDelete && (
        <div
          className="fixed inset-0 z-60 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-xs"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="confirm-delete-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-rose-200 bg-white p-5 shadow-2xl dark:border-rose-900/60 dark:bg-[#161B22] sm:p-6">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-400">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 id="confirm-delete-title" className="text-base font-bold text-slate-900 dark:text-white">
                  Confirm Permanent Deletion
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  Chat history <strong className="font-mono text-slate-900 dark:text-white">{pendingDelete.filename}</strong> ({pendingDelete.messages.length} {pendingDelete.messages.length === 1 ? 'message' : 'messages'}) will be permanently deleted and cannot be recovered.
                </p>
              </div>
            </div>

            {pendingDelete.downloadedFiles.length > 0 && (
              <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-[#0D1117]">
                <p className="font-semibold text-slate-800 dark:text-slate-200">
                  Linked files from this chat that will also be deleted:
                </p>
                <ul className="mt-2 space-y-1.5 text-slate-600 dark:text-slate-400">
                  {pendingDelete.downloadedFiles.map((f) => (
                    <li key={f.id} className="flex items-center justify-between gap-2">
                      <span className="truncate font-mono text-slate-800 dark:text-slate-200">
                        {f.filename}
                      </span>
                      <span className="shrink-0 text-[11px] text-rose-700 dark:text-rose-400">
                        {f.hasPhysicalHandle ? 'Delete physical file' : 'Remove from app'}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setPendingDelete(null)}
                className="min-h-[44px] rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => void handleConfirmDelete()}
                className="min-h-[44px] rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-rose-700 disabled:opacity-50"
              >
                {isDeleting ? 'Deleting...' : 'Confirm Permanent Deletion'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
