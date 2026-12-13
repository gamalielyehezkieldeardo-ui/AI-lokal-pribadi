import {
  Check,
  Copy,
  Cpu,
  FileUp,
  FolderOpen,
  HardDrive,
  MessageSquarePlus,
  Moon,
  Save,
  SendHorizontal,
  ShieldCheck,
  Sun,
  WifiOff,
} from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { MessageContent } from './components/MessageContent';
import { ModelSheet } from './components/ModelSheet';
import { PWAInstallButton } from './components/PWAInstallModal';
import { SaveChatSheet } from './components/SaveChatSheet';
import { useOnlineStatus, useServiceWorkerOfflineReady } from './hooks/usePWAInstall';
import {
  generateLocalAiReply,
  isModelCachedOffline,
  loadNeuralModel,
} from './services/localAiEngine';
import { AI_ENGINES, type AiEngineId, type ChatMessage, type ModelLoadState } from './types/chat';
import {
  downloadTextFile,
  parseImportedChatFile,
  pickSaveFileHandle,
  sanitizeBaseFilename,
  serializeChatJson,
  serializeChatTxt,
  writeContentToFileHandle,
  type FileSystemFileHandleLike,
} from './utils/chatFile';

const DRAFT_STORAGE_KEY = 'ai_lokal_active_draft_v1';
const THEME_STORAGE_KEY = 'ai_lokal_theme_v1';

const STARTER_PROMPTS = [
  'Buatkan checklist rencana belajar minggu ini',
  'Hitung (185000 * 3) - 15%',
  'Ringkas: AI lokal berjalan langsung di perangkat menggunakan WebAssembly dan cache browser sehingga data tetap pribadi dan bisa menjawab tanpa internet.',
];

interface NoticeBanner {
  id: number;
  tone: 'info' | 'success' | 'error';
  text: string;
}

export default function App() {
  const isOnline = useOnlineStatus();
  const swReady = useServiceWorkerOfflineReady();

  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'dark') return true;
      if (saved === 'light') return false;
      return window.matchMedia('(prefers-color-scheme: dark)').matches;
    } catch {
      return false;
    }
  });

  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    try {
      const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as { messages?: ChatMessage[] };
      return Array.isArray(parsed.messages) ? parsed.messages : [];
    } catch {
      return [];
    }
  });

  const [activeFilename, setActiveFilename] = useState<string>(() => {
    try {
      const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
      if (!raw) return 'obrolan-baru.json';
      const parsed = JSON.parse(raw) as { filename?: string };
      return parsed.filename || 'obrolan-baru.json';
    } catch {
      return 'obrolan-baru.json';
    }
  });

  const [createdAt, setCreatedAt] = useState<string>(() => new Date().toISOString());
  const [activeEngine, setActiveEngine] = useState<AiEngineId>('instant-nlp');
  const [modelState, setModelState] = useState<ModelLoadState>({
    status: 'idle',
    progress: 0,
    progressText: '',
    cachedOffline: true,
  });

  const [inputText, setInputText] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  const [autoSaveHandle, setAutoSaveHandle] = useState<FileSystemFileHandleLike | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);

  const [modelSheetOpen, setModelSheetOpen] = useState(false);
  const [saveSheetOpen, setSaveSheetOpen] = useState(false);
  const [notice, setNotice] = useState<NoticeBanner | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const showNotice = useCallback((tone: NoticeBanner['tone'], text: string) => {
    const id = Date.now();
    setNotice({ id, tone, text });
    setTimeout(() => {
      setNotice((prev) => (prev?.id === id ? null : prev));
    }, 5000);
  }, []);

  // Sync dark theme class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, isDark ? 'dark' : 'light');
    } catch {
      // Ignore storage error
    }
  }, [isDark]);

  // Persist local recovery draft
  useEffect(() => {
    try {
      localStorage.setItem(
        DRAFT_STORAGE_KEY,
        JSON.stringify({ filename: activeFilename, messages })
      );
    } catch {
      // Ignore storage error
    }
  }, [activeFilename, messages]);

  // Auto-scroll to newest message
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, isGenerating]);

  // Auto-resize textarea
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [inputText]);

  // Write to bound physical file whenever messages change (Real-Time Auto-Save)
  const syncAutoSaveFile = useCallback(
    async (
      handle: FileSystemFileHandleLike | null,
      msgs: ChatMessage[],
      filename: string,
      engine: AiEngineId,
      created: string
    ) => {
      if (!handle) return;
      try {
        const json = serializeChatJson(filename, msgs, engine, created);
        const ok = await writeContentToFileHandle(handle, json);
        if (ok) {
          setLastSavedAt(
            new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
          );
        }
      } catch {
        showNotice('error', 'Gagal menulis otomatis ke file. Gunakan tombol Simpan untuk mengunduh cadangan.');
      }
    },
    [showNotice]
  );

  // Load imported chat file content into state + AI context
  const loadFileIntoSession = useCallback(
    async (file: File, handle?: FileSystemFileHandleLike) => {
      try {
        const text = await file.text();
        const parsed = parseImportedChatFile(file.name, text);
        setMessages(parsed.messages);
        setActiveFilename(file.name);
        if (parsed.createdAt) {
          setCreatedAt(parsed.createdAt);
        }
        if (parsed.engine && AI_ENGINES[parsed.engine]) {
          setActiveEngine(parsed.engine);
        }
        if (handle) {
          setAutoSaveHandle(handle);
          setLastSavedAt(
            new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
          );
        } else {
          setAutoSaveHandle(null);
          setLastSavedAt(null);
        }
        showNotice(
          'success',
          `Memulihkan ${parsed.messages.length} pesan dari "${file.name}". Konteks siap dilanjutkan secara offline.`
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Format file tidak dikenali.';
        showNotice('error', msg);
      }
    },
    [showNotice]
  );

  // PWA File Handlers API (window.launchQueue)
  useEffect(() => {
    if (!('launchQueue' in window) || !window.launchQueue) return;
    window.launchQueue.setConsumer(async (launchParams) => {
      if (!launchParams.files || launchParams.files.length === 0) return;
      const handle = launchParams.files[0];
      try {
        const file = await handle.getFile();
        await loadFileIntoSession(file, handle);
      } catch {
        showNotice('error', 'Tidak dapat membuka file dari peluncur PWA.');
      }
    });
  }, [loadFileIntoSession, showNotice]);

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await loadFileIntoSession(file);
  };

  const handleDropFile = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingFile(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    await loadFileIntoSession(file);
  };

  const handleNewChat = () => {
    setMessages([]);
    setAutoSaveHandle(null);
    setLastSavedAt(null);
    setActiveFilename('obrolan-baru.json');
    setCreatedAt(new Date().toISOString());
    showNotice('info', 'Sesi obrolan baru dimulai.');
  };

  const handleBindAutoSave = async () => {
    try {
      const handle = await pickSaveFileHandle(activeFilename);
      setAutoSaveHandle(handle);
      setActiveFilename(handle.name);
      await syncAutoSaveFile(handle, messages, handle.name, activeEngine, createdAt);
      setSaveSheetOpen(false);
      showNotice('success', `Auto-Save real-time terhubung ke "${handle.name}".`);
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      showNotice('error', 'Tidak dapat menghubungkan file Auto-Save.');
    }
  };

  const handleDownloadJson = () => {
    const base = sanitizeBaseFilename(activeFilename);
    const filename = `${base}.json`;
    const json = serializeChatJson(filename, messages, activeEngine, createdAt);
    downloadTextFile(filename, json, 'application/json');
    setActiveFilename(filename);
    setLastSavedAt(new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }));
    setSaveSheetOpen(false);
    showNotice('success', `File "${filename}" berhasil diunduh.`);
  };

  const handleDownloadAichat = () => {
    const base = sanitizeBaseFilename(activeFilename);
    const filename = `${base}.aichat`;
    const json = serializeChatJson(filename, messages, activeEngine, createdAt);
    downloadTextFile(filename, json, 'application/json');
    setActiveFilename(filename);
    setLastSavedAt(new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }));
    setSaveSheetOpen(false);
    showNotice('success', `File "${filename}" berhasil diunduh.`);
  };

  const handleDownloadTxt = () => {
    const base = sanitizeBaseFilename(activeFilename);
    const filename = `${base}.txt`;
    const txt = serializeChatTxt(activeFilename, messages);
    downloadTextFile(filename, txt, 'text/plain');
    setSaveSheetOpen(false);
    showNotice('success', `Transkrip "${filename}" berhasil diunduh.`);
  };

  const handlePreloadModel = async (engineId: AiEngineId) => {
    if (engineId === 'instant-nlp') return;
    try {
      await loadNeuralModel(engineId, setModelState);
      showNotice('success', `${AI_ENGINES[engineId].shortName} siap digunakan 100% offline.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal memuat model.';
      setModelState({
        status: 'error',
        progress: 0,
        progressText: '',
        cachedOffline: isModelCachedOffline(engineId),
        errorMessage: msg,
      });
    }
  };

  const handleSendMessage = async (overrideText?: string) => {
    const content = (overrideText ?? inputText).trim();
    if (!content || isGenerating) return;

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      content,
      timestamp: new Date().toISOString(),
    };

    const nextMessages = [...messages, userMsg];
    setMessages(nextMessages);
    if (!overrideText) {
      setInputText('');
    }
    setIsGenerating(true);

    // Auto-derive descriptive filename on first message if still default
    let currentFilename = activeFilename;
    if (messages.length === 0 && activeFilename === 'obrolan-baru.json' && !autoSaveHandle) {
      const slug = sanitizeBaseFilename(content.split(/\s+/).slice(0, 4).join('-'));
      currentFilename = `${slug}.json`;
      setActiveFilename(currentFilename);
    }

    await syncAutoSaveFile(autoSaveHandle, nextMessages, currentFilename, activeEngine, createdAt);

    try {
      const reply = await generateLocalAiReply({
        engineId: activeEngine,
        prompt: content,
        history: messages,
        onModelProgress: setModelState,
      });

      const assistantMsg: ChatMessage = {
        id: `ai-${Date.now()}`,
        role: 'assistant',
        content: reply.text,
        timestamp: new Date().toISOString(),
        engineLabel: reply.engineLabel,
        durationMs: reply.durationMs,
      };

      const completedMessages = [...nextMessages, assistantMsg];
      setMessages(completedMessages);
      await syncAutoSaveFile(
        autoSaveHandle,
        completedMessages,
        currentFilename,
        activeEngine,
        createdAt
      );
    } catch (err) {
      const errText = err instanceof Error ? err.message : 'Terjadi kendala saat memproses jawaban lokal.';
      const fallbackMsg: ChatMessage = {
        id: `ai-err-${Date.now()}`,
        role: 'assistant',
        content: `Tidak dapat memproses dengan model neural saat ini: ${errText}\n\nAnda bisa langsung beralih ke **Mode Ringan Instan** di menu Model AI agar tetap bisa menjawab offline tanpa unduhan.`,
        timestamp: new Date().toISOString(),
        engineLabel: 'Info Sistem',
      };
      const completedMessages = [...nextMessages, fallbackMsg];
      setMessages(completedMessages);
      await syncAutoSaveFile(
        autoSaveHandle,
        completedMessages,
        currentFilename,
        activeEngine,
        createdAt
      );
    } finally {
      setIsGenerating(false);
    }
  };

  const handleCopyMessage = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1600);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleComposerKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSendMessage();
    }
  };

  const activeEngineMeta = AI_ENGINES[activeEngine];
  const engineReadyOffline = isModelCachedOffline(activeEngine);
  const offlineReady = swReady || engineReadyOffline;

  return (
    <div
      className="flex h-[100dvh] flex-col overflow-hidden bg-[#F8F9FA] text-slate-900 dark:bg-[#0D1117] dark:text-[#E6EDF3]"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingFile(true);
      }}
      onDragLeave={() => setIsDraggingFile(false)}
      onDrop={handleDropFile}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,.aichat,.txt"
        onChange={handleFileInputChange}
        className="hidden"
        aria-label="Buka file chat dari perangkat"
      />

      {/* Top Bar: Compact 56px single-row header */}
      <header className="shrink-0 border-b border-slate-200/80 bg-white/90 backdrop-blur-md dark:border-slate-800 dark:bg-[#161B22]/90">
        <div className="mx-auto flex h-14 max-w-[860px] items-center justify-between gap-3 px-3 sm:px-5">
          {/* Zone 1: Brand Title */}
          <div className="flex min-w-0 items-center gap-2.5">
            <img
              src="/icon.svg"
              alt="Ikon AI Lokal"
              className="h-7 w-7 shrink-0 rounded-lg"
            />
            <span className="truncate text-base font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
              AI Lokal
            </span>
          </div>

          {/* Zone 3: File, Model, Theme & PWA Actions */}
          <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="Buka & Lanjutkan File Chat (.json, .aichat, .txt)"
              className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white whitespace-nowrap shrink-0"
            >
              <FolderOpen className="h-4 w-4" />
              <span className="hidden md:inline">Buka File</span>
            </button>

            <button
              type="button"
              onClick={() => setSaveSheetOpen(true)}
              title="Simpan Chat ke File Perangkat"
              className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white whitespace-nowrap shrink-0"
            >
              <Save className="h-4 w-4" />
              <span className="hidden md:inline">Simpan</span>
            </button>

            <button
              type="button"
              onClick={handleNewChat}
              title="Mulai Chat Baru"
              className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white whitespace-nowrap shrink-0"
            >
              <MessageSquarePlus className="h-4 w-4" />
              <span className="hidden md:inline">Chat Baru</span>
            </button>

            <button
              type="button"
              onClick={() => setModelSheetOpen(true)}
              title="Pengaturan Model AI Lokal"
              className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white whitespace-nowrap shrink-0"
            >
              <Cpu className="h-4 w-4" />
              <span className="hidden sm:inline">Model</span>
            </button>

            <button
              type="button"
              onClick={() => setIsDark((prev) => !prev)}
              aria-label={isDark ? 'Aktifkan tema terang' : 'Aktifkan tema gelap'}
              title={isDark ? 'Tema Terang' : 'Tema Gelap'}
              className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white shrink-0"
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            <PWAInstallButton />
          </div>
        </div>
      </header>

      {/* Main Scrollable Chat Workspace */}
      <main className="relative flex-1 overflow-y-auto">
        <div className="mx-auto flex min-h-full max-w-[860px] flex-col px-3 py-4 sm:px-5">
          {/* Clean Unboxed Metadata Strip (Active File + Offline Readiness + Engine) */}
          <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-b border-slate-200/70 pb-3 text-xs text-slate-600 dark:border-slate-800/80 dark:text-slate-400">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 truncate font-mono text-slate-800 dark:text-slate-200">
                <HardDrive className="h-3.5 w-3.5 shrink-0 text-[#2B4ACB] dark:text-[#5C7CFA]" />
                <span className="truncate">File Aktif: {activeFilename}</span>
              </span>
              {autoSaveHandle && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-medium text-emerald-700 dark:text-emerald-400">
                    Auto-Save Aktif{lastSavedAt ? ` (${lastSavedAt})` : ''}
                  </span>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400">
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>{offlineReady ? 'Siap Offline' : 'Menyiapkan Cache'}</span>
              </span>
              {!isOnline && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 font-medium text-amber-700 dark:text-amber-400">
                    <WifiOff className="h-3.5 w-3.5" />
                    <span>Mode Pesawat</span>
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => setModelSheetOpen(true)}
                className="font-medium text-slate-700 underline decoration-slate-300 underline-offset-2 hover:text-[#2B4ACB] dark:text-slate-300 dark:decoration-slate-700 dark:hover:text-[#5C7CFA]"
              >
                {activeEngineMeta.shortName}
              </button>
            </div>
          </div>

          {/* Inline Notification */}
          {notice && (
            <div
              className={`mb-4 rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed ${
                notice.tone === 'error'
                  ? 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200'
                  : notice.tone === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200'
                  : 'border-slate-200 bg-white text-slate-700 dark:border-slate-800 dark:bg-[#161B22] dark:text-slate-300'
              }`}
            >
              {notice.text}
            </div>
          )}

          {/* Model loading bar if loading directly during chat */}
          {modelState.status === 'loading' && (
            <div className="mb-4 rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-[#161B22]">
              <div className="flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
                <span className="truncate pr-2">{modelState.progressText}</span>
                <span className="font-mono tabular-nums">{modelState.progress}%</span>
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                <div
                  className="h-full rounded-full bg-[#2B4ACB] transition-all duration-200 dark:bg-[#5C7CFA]"
                  style={{ width: `${modelState.progress}%` }}
                />
              </div>
            </div>
          )}

          {/* Empty State or Chat Messages */}
          {messages.length === 0 ? (
            <div className="flex flex-1 flex-col justify-center py-6">
              <div className="mx-auto w-full max-w-xl">
                <h1 className="text-balance text-2xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-3xl">
                  AI Lokal Pribadi di Perangkat Anda
                </h1>
                <p className="mt-2.5 text-[15px] leading-relaxed text-slate-600 dark:text-slate-400">
                  Seluruh percakapan diproses langsung di HP atau Laptop tanpa mengirim data ke server luar. Simpan obrolan ke file <span className="font-mono text-xs">.json</span> / <span className="font-mono text-xs">.aichat</span> dan buka kembali kapan saja untuk melanjutkan chat secara offline.
                </p>

                <div className="mt-6 flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-[#161B22] dark:text-slate-100 dark:hover:bg-slate-800"
                  >
                    <FileUp className="h-4 w-4 text-[#2B4ACB] dark:text-[#5C7CFA]" />
                    <span>Buka & Lanjutkan File Chat</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setModelSheetOpen(true)}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-[#161B22] dark:text-slate-100 dark:hover:bg-slate-800"
                  >
                    <Cpu className="h-4 w-4 text-slate-500 dark:text-slate-400" />
                    <span>Pilih Mesin AI ({activeEngineMeta.shortName})</span>
                  </button>
                </div>

                <div className="mt-8 border-t border-slate-200/80 pt-5 dark:border-slate-800">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Coba mulai percakapan cepat
                  </p>
                  <div className="mt-2.5 grid gap-2">
                    {STARTER_PROMPTS.map((prompt, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => void handleSendMessage(prompt)}
                        className="min-h-[44px] rounded-xl border border-slate-200/90 bg-white px-4 py-3 text-left text-sm text-slate-700 transition-colors hover:border-[#2B4ACB]/40 hover:bg-slate-50 dark:border-slate-800 dark:bg-[#161B22] dark:text-slate-300 dark:hover:border-[#5C7CFA]/40 dark:hover:bg-slate-800/80"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4 pb-4">
              {messages.map((msg) => {
                const isUser = msg.role === 'user';
                const timeStr = new Date(msg.timestamp).toLocaleTimeString('id-ID', {
                  hour: '2-digit',
                  minute: '2-digit',
                });

                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[92%] sm:max-w-[82%] rounded-2xl px-4 py-3 ${
                        isUser
                          ? 'rounded-br-xs bg-[#2B4ACB] text-white dark:bg-[#3B5BDB]'
                          : 'rounded-bl-xs border border-slate-200 bg-white text-slate-900 dark:border-slate-800 dark:bg-[#161B22] dark:text-[#E6EDF3]'
                      }`}
                    >
                      {isUser ? (
                        <p className="whitespace-pre-wrap text-[15px] leading-relaxed break-words">
                          {msg.content}
                        </p>
                      ) : (
                        <MessageContent content={msg.content} />
                      )}
                    </div>

                    <div
                      className={`mt-1.5 flex items-center gap-2 px-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums ${
                        isUser ? 'justify-end' : 'justify-start'
                      }`}
                    >
                      <span>{timeStr}</span>
                      {!isUser && msg.engineLabel && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{msg.engineLabel}</span>
                        </>
                      )}
                      {!isUser && typeof msg.durationMs === 'number' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">
                            {msg.durationMs < 1000
                              ? `${msg.durationMs} ms`
                              : `${(msg.durationMs / 1000).toFixed(1)} dtk`}
                          </span>
                        </>
                      )}
                      {!isUser && (
                        <>
                          <span aria-hidden="true">·</span>
                          <button
                            type="button"
                            onClick={() => void handleCopyMessage(msg.id, msg.content)}
                            className="inline-flex min-h-[28px] items-center gap-1 rounded-md px-1.5 py-0.5 font-medium text-slate-600 transition-colors hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                          >
                            {copiedId === msg.id ? (
                              <>
                                <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                                <span className="text-emerald-700 dark:text-emerald-400">Tersalin</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" />
                                <span>Salin</span>
                              </>
                            )}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}

              {isGenerating && (
                <div className="flex items-start">
                  <div className="rounded-2xl rounded-bl-xs border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600 dark:border-slate-800 dark:bg-[#161B22] dark:text-slate-300">
                    Sedang memproses secara lokal...
                  </div>
                </div>
              )}

              <div ref={chatEndRef} />
            </div>
          )}
        </div>

        {/* Drag & Drop File Overlay */}
        {isDraggingFile && (
          <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#2B4ACB]/15 backdrop-blur-xs">
            <div className="rounded-2xl border-2 border-dashed border-[#2B4ACB] bg-white px-6 py-5 text-center shadow-lg dark:border-[#5C7CFA] dark:bg-[#161B22]">
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                Lepaskan file chat (.json, .aichat, .txt) di sini
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Riwayat dan konteks akan langsung dimuat untuk dilanjutkan
              </p>
            </div>
          </div>
        )}
      </main>

      {/* Bottom Thumb-Zone Composer */}
      <footer className="shrink-0 border-t border-slate-200/80 bg-white/95 pt-2.5 pb-safe dark:border-slate-800 dark:bg-[#161B22]/95">
        <div className="mx-auto max-w-[860px] px-3 sm:px-5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSendMessage();
            }}
            className="flex items-end gap-2"
          >
            <textarea
              ref={textareaRef}
              rows={1}
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              onKeyDown={handleComposerKeyDown}
              placeholder="Ketik pesan offline... (Enter kirim · Shift+Enter baris baru)"
              aria-label="Pesan untuk AI Lokal"
              className="max-h-40 min-h-[44px] flex-1 resize-none rounded-2xl border border-slate-300 bg-white px-4 py-2.5 text-[15px] leading-snug text-slate-900 caret-[#2B4ACB] placeholder:text-slate-400 focus:border-[#2B4ACB] focus:bg-white focus:text-slate-900 focus:outline-none dark:border-slate-700 dark:bg-[#0D1117] dark:text-[#F0F6FC] dark:caret-[#5C7CFA] dark:placeholder:text-slate-500 dark:focus:border-[#5C7CFA] dark:focus:bg-[#0D1117] dark:focus:text-[#F0F6FC]"
            />
            <button
              type="submit"
              disabled={!inputText.trim() || isGenerating}
              aria-label="Kirim pesan"
              className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-2 rounded-2xl bg-[#2B4ACB] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#233DA8] disabled:cursor-not-allowed disabled:opacity-45 dark:bg-[#3B5BDB] dark:hover:bg-[#2B4ACB]"
            >
              <SendHorizontal className="h-4 w-4" />
              <span className="hidden sm:inline">Kirim</span>
            </button>
          </form>
        </div>
      </footer>

      {/* Modals / Bottom Sheets */}
      <ModelSheet
        open={modelSheetOpen}
        onClose={() => setModelSheetOpen(false)}
        activeEngine={activeEngine}
        onSelectEngine={(id) => {
          setActiveEngine(id);
          setModelState((prev) => ({
            ...prev,
            errorMessage: undefined,
            cachedOffline: isModelCachedOffline(id),
          }));
        }}
        modelState={modelState}
        onPreloadModel={handlePreloadModel}
        isOnline={isOnline}
      />

      <SaveChatSheet
        open={saveSheetOpen}
        onClose={() => setSaveSheetOpen(false)}
        activeFilename={activeFilename}
        onFilenameChange={setActiveFilename}
        hasAutoSaveHandle={!!autoSaveHandle}
        lastSavedAt={lastSavedAt}
        onBindAutoSave={handleBindAutoSave}
        onDisconnectAutoSave={() => {
          setAutoSaveHandle(null);
          showNotice('info', 'Mode Auto-Save file diputuskan.');
        }}
        onDownloadJson={handleDownloadJson}
        onDownloadAichat={handleDownloadAichat}
        onDownloadTxt={handleDownloadTxt}
        messageCount={messages.length}
      />
    </div>
  );
}
