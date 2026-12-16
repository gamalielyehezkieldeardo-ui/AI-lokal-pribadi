import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  FileUp,
  FolderOpen,
  HardDrive,
  History,
  Loader2,
  MessageSquarePlus,
  Moon,
  Save,
  SendHorizontal,
  ShieldAlert,
  ShieldCheck,
  Square,
  Sun,
  WifiOff,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { HistorySheet } from './components/HistorySheet';
import { MessageContent } from './components/MessageContent';
import { PWAInstallButton } from './components/PWAInstallModal';
import { SaveChatSheet } from './components/SaveChatSheet';
import { useOnlineStatus, useServiceWorkerOfflineReady } from './hooks/usePWAInstall';
import {
  checkWebGPUSupport,
  getDeviceMemoryInfo,
  isGemmaCachedOffline,
  isGemmaModelLoaded,
  loadGemmaModel,
  streamGemmaReply,
  WEBGPU_UNSUPPORTED_BANNER_TEXT,
  WEBGPU_UNSUPPORTED_CHAT_REPLY,
} from './services/localAiEngine';
import {
  AI_ENGINES,
  type AiEngineId,
  type ChatMessage,
  type ChatSessionRecord,
  type DownloadedFileRecord,
  type GemmaRuntimeState,
  type WebGPUCapabilityInfo,
} from './types/chat';
import {
  downloadTextFile,
  parseImportedChatFile,
  pickOpenChatFileHandle,
  pickSaveFileHandle,
  sanitizeBaseFilename,
  serializeChatJson,
  serializeChatTxt,
  supportsFileSystemAccess,
  supportsOpenFilePicker,
  writeContentToFileHandle,
  type FileSystemFileHandleLike,
} from './utils/chatFile';
import {
  deleteChatSessionAndFiles,
  getAutoSaveHandleForSession,
  listChatSessions,
  removeAutoSaveHandleForSession,
  saveChatSession,
  saveFileHandleForSession,
  saveOpfsFileCopy,
} from './utils/historyStore';

const DRAFT_STORAGE_KEY = 'ai_lokal_active_draft_v2';
const THEME_STORAGE_KEY = 'ai_lokal_theme_v1';

const STARTER_PROMPTS = [
  'Jelaskan secara singkat cara menjaga kesehatan mata saat bekerja di depan layar.',
  'Buatkan 5 ide menu sarapan sehat yang praktis dan murah.',
  'Bantu buatkan draf pesan sopan untuk menjadwalkan ulang rapat besok pagi.',
];

interface NoticeBanner {
  id: number;
  tone: 'info' | 'success' | 'error';
  text: string;
}

function createSessionId(): string {
  return `sesi-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export default function App() {
  const isOnline = useOnlineStatus();
  const swReady = useServiceWorkerOfflineReady();
  const memoryInfo = getDeviceMemoryInfo();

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

  const [activeSessionId, setActiveSessionId] = useState<string>(() => {
    try {
      const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
      if (!raw) return createSessionId();
      const parsed = JSON.parse(raw) as { sessionId?: string };
      return parsed.sessionId || createSessionId();
    } catch {
      return createSessionId();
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

  const [downloadedFiles, setDownloadedFiles] = useState<DownloadedFileRecord[]>(() => {
    try {
      const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as { downloadedFiles?: DownloadedFileRecord[] };
      return Array.isArray(parsed.downloadedFiles) ? parsed.downloadedFiles : [];
    } catch {
      return [];
    }
  });

  const [createdAt, setCreatedAt] = useState<string>(() => new Date().toISOString());
  const activeEngine: AiEngineId = 'gemma-3-270m-webgpu';

  const [webGpuInfo, setWebGpuInfo] = useState<WebGPUCapabilityInfo>({
    checked: false,
    supported: true,
    fp16Supported: false,
  });
  const [showWebGpuModal, setShowWebGpuModal] = useState(false);

  const [gemmaState, setGemmaState] = useState<GemmaRuntimeState>({
    status: isGemmaModelLoaded() ? 'ready' : 'checking',
    progress: isGemmaModelLoaded() ? 100 : 0,
    loadedBytes: 0,
    totalBytes: 0,
    statusText: isGemmaModelLoaded()
      ? 'Gemma Siap Offline (WebGPU)'
      : 'Memeriksa dukungan WebGPU & cache model...',
    cachedOffline: isGemmaModelLoaded(),
  });

  const [sessions, setSessions] = useState<ChatSessionRecord[]>([]);
  const [inputText, setInputText] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [streamingMessageId, setStreamingMessageId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  const [autoSaveHandle, setAutoSaveHandle] = useState<FileSystemFileHandleLike | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);

  const [historySheetOpen, setHistorySheetOpen] = useState(false);
  const [saveSheetOpen, setSaveSheetOpen] = useState(false);
  const [notice, setNotice] = useState<NoticeBanner | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const showNotice = useCallback((tone: NoticeBanner['tone'], text: string) => {
    const id = Date.now();
    setNotice({ id, tone, text });
    setTimeout(() => {
      setNotice((prev) => (prev?.id === id ? null : prev));
    }, 5500);
  }, []);

  const refreshSessions = useCallback(async () => {
    const list = await listChatSessions();
    setSessions(list);
  }, []);

  // Cek WebGPU otomatis saat aplikasi dibuka; jika tidak mendukung tampilkan peringatan tanpa fallback WASM
  useEffect(() => {
    let cancelled = false;
    const initWebGpuAndCacheCheck = async () => {
      const capability = await checkWebGPUSupport();
      if (cancelled) return;
      setWebGpuInfo(capability);

      if (!capability.supported) {
        setGemmaState({
          status: 'unsupported',
          progress: 0,
          loadedBytes: 0,
          totalBytes: 0,
          statusText: 'WebGPU tidak didukung',
          cachedOffline: false,
          errorMessage: WEBGPU_UNSUPPORTED_BANNER_TEXT,
        });
        setShowWebGpuModal(true);
        return;
      }

      if (isGemmaModelLoaded()) {
        setGemmaState({
          status: 'ready',
          progress: 100,
          loadedBytes: 280 * 1024 * 1024,
          totalBytes: 280 * 1024 * 1024,
          statusText: 'Gemma Siap Offline (WebGPU)',
          cachedOffline: true,
        });
        return;
      }

      const cached = await isGemmaCachedOffline();
      if (cancelled) return;

      if (cached) {
        try {
          await loadGemmaModel((next) => {
            if (!cancelled) setGemmaState(next);
          });
        } catch {
          // Status galat sudah diatur oleh callback loadGemmaModel
        }
      } else {
        setGemmaState({
          status: 'idle',
          progress: 0,
          loadedBytes: 0,
          totalBytes: 0,
          statusText: 'Menunggu konfirmasi unduhan (~280 MB)',
          cachedOffline: false,
        });
      }
    };

    void initWebGpuAndCacheCheck();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleActivateGemma = async () => {
    if (!webGpuInfo.supported) {
      setShowWebGpuModal(true);
      return;
    }

    if (
      gemmaState.status === 'downloading' ||
      gemmaState.status === 'loading' ||
      gemmaState.status === 'ready'
    ) {
      return;
    }

    try {
      await loadGemmaModel((next) => setGemmaState(next));
      showNotice(
        'success',
        'Gemma 3 270M (WebGPU) aktif dan tersimpan di cache browser. Kunjungan berikutnya otomatis siap offline.'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mengaktifkan Gemma 3 270M (WebGPU).';
      showNotice('error', msg);
    }
  };

  // Load saved chat history & restore any bound auto-save handle on mount
  useEffect(() => {
    void refreshSessions();
    void getAutoSaveHandleForSession(activeSessionId).then((handle) => {
      if (handle) setAutoSaveHandle(handle);
    });
  }, [activeSessionId, refreshSessions]);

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
        JSON.stringify({
          sessionId: activeSessionId,
          filename: activeFilename,
          messages,
          downloadedFiles,
        })
      );
    } catch {
      // Ignore storage error
    }
  }, [activeSessionId, activeFilename, messages, downloadedFiles]);

  // Keep IndexedDB history synced whenever messages or downloadedFiles update (wait until streaming ends to avoid excessive writes)
  const upsertSessionToHistory = useCallback(
    async (
      sessionId: string,
      filename: string,
      msgs: ChatMessage[],
      engine: AiEngineId,
      created: string,
      files: DownloadedFileRecord[]
    ) => {
      if (msgs.length === 0 && files.length === 0) return;
      const record: ChatSessionRecord = {
        id: sessionId,
        title: sanitizeBaseFilename(filename),
        filename,
        createdAt: created,
        updatedAt: new Date().toISOString(),
        engine,
        messages: msgs,
        downloadedFiles: files,
      };
      await saveChatSession(record);
      await refreshSessions();
    },
    [refreshSessions]
  );

  useEffect(() => {
    if (isGenerating) return;
    if (messages.length > 0 || downloadedFiles.length > 0) {
      void upsertSessionToHistory(
        activeSessionId,
        activeFilename,
        messages,
        activeEngine,
        createdAt,
        downloadedFiles
      );
    }
  }, [
    isGenerating,
    activeSessionId,
    activeFilename,
    messages,
    activeEngine,
    createdAt,
    downloadedFiles,
    upsertSessionToHistory,
  ]);

  // Auto-scroll to newest message or streaming chunk
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isGenerating]);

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
            new Date().toLocaleTimeString('id-ID', {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            })
          );
        }
      } catch {
        showNotice(
          'error',
          'Gagal menulis otomatis ke file. Gunakan tombol Simpan untuk mengunduh cadangan.'
        );
      }
    },
    [showNotice]
  );

  // Load imported chat file content into a session + AI context
  const loadFileIntoSession = useCallback(
    async (file: File, handle?: FileSystemFileHandleLike) => {
      try {
        const text = await file.text();
        const parsed = parseImportedChatFile(file.name, text);
        const nextSessionId = createSessionId();
        const nextCreatedAt = parsed.createdAt || new Date().toISOString();
        const nextEngine: AiEngineId = 'gemma-3-270m-webgpu';

        const fileEntry: DownloadedFileRecord[] = handle
          ? [
              {
                id: `file-${Date.now()}`,
                filename: file.name,
                format: file.name.endsWith('.aichat')
                  ? 'aichat'
                  : file.name.endsWith('.txt')
                  ? 'txt'
                  : 'json',
                savedAt: new Date().toISOString(),
                hasPhysicalHandle: true,
              },
            ]
          : [];

        setActiveSessionId(nextSessionId);
        setMessages(parsed.messages);
        setActiveFilename(file.name);
        setCreatedAt(nextCreatedAt);
        setDownloadedFiles(fileEntry);

        if (handle) {
          setAutoSaveHandle(handle);
          await saveFileHandleForSession(nextSessionId, 'autosave', file.name, handle);
          setLastSavedAt(
            new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
          );
        } else {
          setAutoSaveHandle(null);
          setLastSavedAt(null);
        }

        await upsertSessionToHistory(
          nextSessionId,
          file.name,
          parsed.messages,
          nextEngine,
          nextCreatedAt,
          fileEntry
        );

        showNotice(
          'success',
          `Memulihkan ${parsed.messages.length} pesan dari "${file.name}". Konteks siap dilanjutkan secara offline.`
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Format file tidak dikenali.';
        showNotice('error', msg);
      }
    },
    [showNotice, upsertSessionToHistory]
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

  const handleOpenFileClick = async () => {
    if (supportsOpenFilePicker()) {
      try {
        const handle = await pickOpenChatFileHandle();
        if (!handle) return;
        const file = await handle.getFile();
        await loadFileIntoSession(file, handle);
        return;
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
      }
    }
    fileInputRef.current?.click();
  };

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

  const resetActiveWorkspace = useCallback(() => {
    abortControllerRef.current?.abort();
    const freshId = createSessionId();
    setActiveSessionId(freshId);
    setMessages([]);
    setAutoSaveHandle(null);
    setLastSavedAt(null);
    setDownloadedFiles([]);
    setActiveFilename('obrolan-baru.json');
    setCreatedAt(new Date().toISOString());
    try {
      localStorage.removeItem(DRAFT_STORAGE_KEY);
    } catch {
      // Ignore
    }
  }, []);

  const handleNewChat = () => {
    resetActiveWorkspace();
    showNotice('info', 'Sesi obrolan baru dimulai.');
  };

  const registerSavedFile = useCallback(
    async (
      filename: string,
      format: 'json' | 'aichat' | 'txt',
      hasPhysicalHandle: boolean,
      handle?: FileSystemFileHandleLike,
      kind: 'autosave' | 'downloaded' = 'downloaded'
    ) => {
      if (handle) {
        await saveFileHandleForSession(activeSessionId, kind, filename, handle);
      }
      setDownloadedFiles((prev) => {
        const filtered = prev.filter((item) => item.filename !== filename);
        return [
          ...filtered,
          {
            id: `file-${Date.now()}`,
            filename,
            format,
            savedAt: new Date().toISOString(),
            hasPhysicalHandle,
          },
        ];
      });
    },
    [activeSessionId]
  );

  const handleBindAutoSave = async () => {
    try {
      const handle = await pickSaveFileHandle(activeFilename, 'json');
      setAutoSaveHandle(handle);
      setActiveFilename(handle.name);
      await syncAutoSaveFile(handle, messages, handle.name, activeEngine, createdAt);
      await registerSavedFile(handle.name, 'json', true, handle, 'autosave');
      setSaveSheetOpen(false);
      showNotice('success', `Auto-Save real-time terhubung ke "${handle.name}".`);
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      showNotice(
        'error',
        'Mode Auto-Save langsung dibatasi oleh context browser ini. Gunakan tombol Simpan .JSON/.AICHAT/.TXT.'
      );
    }
  };

  const handleSaveFormat = async (format: 'json' | 'aichat' | 'txt') => {
    const base = sanitizeBaseFilename(activeFilename);
    const defaultFilename = `${base}.${format}`;
    const content =
      format === 'txt'
        ? serializeChatTxt(defaultFilename, messages)
        : serializeChatJson(defaultFilename, messages, activeEngine, createdAt);
    const mimeType = format === 'txt' ? 'text/plain' : 'application/json';

    if (supportsFileSystemAccess()) {
      try {
        const handle = await pickSaveFileHandle(defaultFilename, format);
        const ok = await writeContentToFileHandle(handle, content);
        if (ok) {
          if (format !== 'txt') {
            setActiveFilename(handle.name);
          }
          setLastSavedAt(
            new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
          );
          await saveOpfsFileCopy(activeSessionId, handle.name, content);
          await registerSavedFile(handle.name, format, true, handle, 'downloaded');
          setSaveSheetOpen(false);
          showNotice(
            'success',
            `File "${handle.name}" tersimpan langsung ke perangkat dan tertaut dengan riwayat ini.`
          );
          return;
        }
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
      }
    }

    downloadTextFile(defaultFilename, content, mimeType);
    if (format !== 'txt') {
      setActiveFilename(defaultFilename);
    }
    setLastSavedAt(
      new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
    );
    await saveOpfsFileCopy(activeSessionId, defaultFilename, content);
    await registerSavedFile(defaultFilename, format, false);
    setSaveSheetOpen(false);
    showNotice('success', `File "${defaultFilename}" berhasil diunduh.`);
  };

  const handleSelectHistorySession = async (session: ChatSessionRecord) => {
    setActiveSessionId(session.id);
    setMessages(session.messages);
    setActiveFilename(session.filename);
    setCreatedAt(session.createdAt);
    setDownloadedFiles(session.downloadedFiles || []);

    const restoredHandle = await getAutoSaveHandleForSession(session.id);
    setAutoSaveHandle(restoredHandle);
    setLastSavedAt(
      new Date(session.updatedAt).toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
      })
    );
    showNotice('info', `Membuka riwayat "${session.filename}" (${session.messages.length} pesan).`);
  };

  const handleConfirmDeleteSession = async (session: ChatSessionRecord) => {
    const result = await deleteChatSessionAndFiles(session);
    await refreshSessions();

    if (session.id === activeSessionId) {
      resetActiveWorkspace();
    }

    if (result.deletedPhysicalFiles.length > 0) {
      showNotice(
        'success',
        `Riwayat "${session.filename}" dan file fisik (${result.deletedPhysicalFiles.join(', ')}) berhasil dihapus selamanya.`
      );
    } else if (result.browserDownloadNotes.length > 0) {
      showNotice(
        'info',
        `Riwayat "${session.filename}" dan salinan file di aplikasi (${result.browserDownloadNotes.join(', ')}) telah dihapus selamanya. Jika masih ada salinan di folder Downloads browser, hapus manual dari File Manager.`
      );
    } else {
      showNotice('success', `Riwayat "${session.filename}" berhasil dihapus selamanya.`);
    }
  };

  const handleStopGenerating = () => {
    abortControllerRef.current?.abort();
  };

  const handleSendMessage = async (overrideText?: string) => {
    const content = (overrideText ?? inputText).trim();
    if (!content || isGenerating) return;

    const activeMeta = AI_ENGINES[activeEngine];

    if (!webGpuInfo.supported || gemmaState.status === 'unsupported') {
      const priorMessages = [...messages];
      const userMsg: ChatMessage = {
        id: `user-${Date.now()}`,
        role: 'user',
        content,
        timestamp: new Date().toISOString(),
      };
      const unsupportedReply: ChatMessage = {
        id: `ai-${Date.now() + 1}`,
        role: 'assistant',
        content: WEBGPU_UNSUPPORTED_CHAT_REPLY,
        timestamp: new Date().toISOString(),
        engineLabel: activeMeta.name,
      };
      const nextMessages = [...priorMessages, userMsg, unsupportedReply];
      setMessages(nextMessages);
      if (!overrideText) {
        setInputText('');
      }
      await syncAutoSaveFile(
        autoSaveHandle,
        nextMessages,
        activeFilename,
        activeEngine,
        createdAt
      );
      return;
    }

    if (gemmaState.status !== 'ready') {
      showNotice(
        'info',
        'Silakan klik tombol "Unduh & Aktifkan Gemma (~280 MB)" terlebih dahulu sebelum mulai chat.'
      );
      return;
    }

    const priorMessages = [...messages];
    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      content,
      timestamp: new Date().toISOString(),
    };

    const assistantId = `ai-${Date.now() + 1}`;
    const placeholderAssistant: ChatMessage = {
      id: assistantId,
      role: 'assistant',
      content: '',
      timestamp: new Date().toISOString(),
      engineLabel: activeMeta.name,
    };

    setMessages([...priorMessages, userMsg, placeholderAssistant]);
    if (!overrideText) {
      setInputText('');
    }
    setIsGenerating(true);
    setStreamingMessageId(assistantId);

    let currentFilename = activeFilename;
    if (priorMessages.length === 0 && activeFilename === 'obrolan-baru.json' && !autoSaveHandle) {
      const slug = sanitizeBaseFilename(content.split(/\s+/).slice(0, 4).join('-'));
      currentFilename = `${slug}.json`;
      setActiveFilename(currentFilename);
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;

    let latestStreamedText = '';
    const startedAt = performance.now();

    try {
      const reply = await streamGemmaReply({
        prompt: content,
        history: priorMessages,
        abortSignal: controller.signal,
        onToken: (partialText) => {
          latestStreamedText = partialText;
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantId ? { ...m, content: partialText } : m))
          );
        },
      });

      const completedMessages: ChatMessage[] = [
        ...priorMessages,
        userMsg,
        {
          id: assistantId,
          role: 'assistant',
          content: reply.text,
          timestamp: new Date().toISOString(),
          engineLabel: reply.engineLabel,
          durationMs: reply.durationMs,
        },
      ];
      setMessages(completedMessages);
      await syncAutoSaveFile(
        autoSaveHandle,
        completedMessages,
        currentFilename,
        activeEngine,
        createdAt
      );
    } catch (err) {
      const isAborted =
        (err instanceof Error && err.name === 'AbortError') || controller.signal.aborted;
      const elapsed = Math.round(performance.now() - startedAt);

      if (isAborted && latestStreamedText.trim().length > 0) {
        const stoppedMessages: ChatMessage[] = [
          ...priorMessages,
          userMsg,
          {
            id: assistantId,
            role: 'assistant',
            content: `${latestStreamedText.trim()}\n\n_(Dihentikan oleh pengguna)_`,
            timestamp: new Date().toISOString(),
            engineLabel: activeMeta.name,
            durationMs: elapsed,
          },
        ];
        setMessages(stoppedMessages);
        await syncAutoSaveFile(
          autoSaveHandle,
          stoppedMessages,
          currentFilename,
          activeEngine,
          createdAt
        );
      } else {
        const errText = isAborted
          ? 'Pembuatan jawaban dibatalkan.'
          : err instanceof Error
          ? err.message
          : 'Terjadi kendala saat memproses jawaban Gemma WebGPU.';
        const fallbackMessages: ChatMessage[] = [
          ...priorMessages,
          userMsg,
          {
            id: assistantId,
            role: 'assistant',
            content: `Tidak dapat memproses pesan saat ini: ${errText}`,
            timestamp: new Date().toISOString(),
            engineLabel: activeMeta.name,
          },
        ];
        setMessages(fallbackMessages);
        await syncAutoSaveFile(
          autoSaveHandle,
          fallbackMessages,
          currentFilename,
          activeEngine,
          createdAt
        );
      }
    } finally {
      abortControllerRef.current = null;
      setIsGenerating(false);
      setStreamingMessageId(null);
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
  const isWebGpuSupported = webGpuInfo.supported;
  const isModelReady = isWebGpuSupported && gemmaState.status === 'ready';
  const isModelBusy =
    gemmaState.status === 'downloading' ||
    gemmaState.status === 'loading' ||
    gemmaState.status === 'checking';

  const statusLabel =
    gemmaState.status === 'unsupported'
      ? 'WebGPU Tidak Didukung'
      : gemmaState.status === 'ready'
      ? 'Gemma Siap Offline'
      : gemmaState.status === 'downloading'
      ? `Mengunduh (${gemmaState.progress}%)`
      : gemmaState.status === 'loading'
      ? 'Memuat Model...'
      : gemmaState.status === 'checking'
      ? 'Memeriksa WebGPU...'
      : gemmaState.status === 'error'
      ? 'Gagal Memuat'
      : swReady
      ? 'Siap Diunduh'
      : 'Belum Aktif';

  const renderActivationPanel = (compact = false) => {
    if (isModelReady) return null;

    if (!isWebGpuSupported || gemmaState.status === 'unsupported') {
      return (
        <div
          className={`${
            compact ? 'mb-4' : 'mt-6'
          } rounded-2xl border border-amber-300 bg-amber-50 p-4 sm:p-5 dark:border-amber-800/80 dark:bg-amber-950/35`}
          role="alert"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-start gap-3">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-amber-950 dark:text-amber-100">
                  WebGPU Tidak Tersedia di Browser / Perangkat Ini
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-amber-900 dark:text-amber-200">
                  {WEBGPU_UNSUPPORTED_BANNER_TEXT}
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled
              className="inline-flex min-h-[44px] shrink-0 cursor-not-allowed items-center justify-center gap-2 rounded-xl bg-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-600 opacity-75 dark:bg-slate-800 dark:text-slate-400 whitespace-nowrap"
            >
              <Download className="h-4 w-4 shrink-0" />
              <span>Unduh &amp; Aktifkan Gemma (~280 MB)</span>
            </button>
          </div>
        </div>
      );
    }

    return (
      <div
        className={`${
          compact ? 'mb-4' : 'mt-6'
        } rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-[#161B22]`}
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              {activeEngineMeta.name}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              Model AI berjalan secara eksklusif menggunakan akselerasi WebGPU pada GPU perangkat
              Anda dan disimpan otomatis ke cache browser agar kunjungan berikutnya langsung siap
              offline tanpa unduh ulang.
            </p>
          </div>

          {(gemmaState.status === 'idle' || gemmaState.status === 'error') && (
            <button
              type="button"
              disabled={!isWebGpuSupported}
              onClick={() => void handleActivateGemma()}
              className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl bg-[#2B4ACB] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#233DA8] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-[#3B5BDB] dark:hover:bg-[#2B4ACB] whitespace-nowrap"
            >
              <Download className="h-4 w-4 shrink-0" />
              <span>Unduh &amp; Aktifkan Gemma (~280 MB)</span>
            </button>
          )}
        </div>

        {/* Low RAM Warning (< 4 GB) */}
        {memoryInfo.isLowMemory && (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs leading-relaxed text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>
              Catatan perangkat: RAM terdeteksi di bawah 4 GB
              {memoryInfo.deviceMemoryGb ? ` (${memoryInfo.deviceMemoryGb} GB)` : ''}. Proses
              pemuatan dan pembuatan jawaban model mungkin terasa agak lambat.
            </span>
          </div>
        )}

        {/* Progress Bar */}
        {isModelBusy && (
          <div className="mt-4">
            <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 tabular-nums">
              <span className="inline-flex items-center gap-2 truncate">
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#2B4ACB] dark:text-[#5C7CFA]" />
                <span className="truncate">{gemmaState.statusText}</span>
              </span>
              <span className="shrink-0 font-mono">{gemmaState.progress}%</span>
            </div>
            <div
              className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"
              role="progressbar"
              aria-valuenow={gemmaState.progress}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div
                className="h-full rounded-full bg-[#2B4ACB] transition-all duration-300 dark:bg-[#5C7CFA]"
                style={{ width: `${Math.max(4, gemmaState.progress)}%` }}
              />
            </div>
          </div>
        )}

        {/* Error feedback */}
        {gemmaState.status === 'error' && gemmaState.errorMessage && (
          <p className="mt-3 text-xs leading-relaxed text-rose-700 dark:text-rose-300">
            {gemmaState.errorMessage}
          </p>
        )}
      </div>
    );
  };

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
        <div className="mx-auto flex h-14 max-w-[1140px] items-center justify-between gap-4 px-3 sm:px-5">
          {/* Zone 1: Brand Title */}
          <div className="flex min-w-0 items-center gap-2 text-left whitespace-nowrap shrink-0">
            <img
              src="/icon.svg"
              alt="Ikon AI Lokal"
              className="h-7 w-7 shrink-0 rounded-lg"
            />
            <span className="truncate text-base font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
              AI Lokal
            </span>
          </div>

          {/* Zone 2: Actions */}
          <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
            <button
              type="button"
              onClick={() => setHistorySheetOpen(true)}
              title="Riwayat Pesan & Hapus"
              className="inline-flex min-h-[40px] min-w-[38px] items-center justify-center gap-1.5 rounded-xl px-1.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white sm:px-2 whitespace-nowrap shrink-0"
            >
              <History className="h-4 w-4" />
              <span className="hidden xl:inline">
                Riwayat{sessions.length > 0 ? ` (${sessions.length})` : ''}
              </span>
            </button>

            <button
              type="button"
              onClick={() => void handleOpenFileClick()}
              title="Buka & Lanjutkan File Chat (.json, .aichat, .txt)"
              className="inline-flex min-h-[40px] min-w-[38px] items-center justify-center gap-1.5 rounded-xl px-1.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white sm:px-2 whitespace-nowrap shrink-0"
            >
              <FolderOpen className="h-4 w-4" />
              <span className="hidden xl:inline">Buka File</span>
            </button>

            <button
              type="button"
              onClick={() => setSaveSheetOpen(true)}
              title="Simpan Chat ke File Perangkat"
              className="inline-flex min-h-[40px] min-w-[38px] items-center justify-center gap-1.5 rounded-xl px-1.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white sm:px-2 whitespace-nowrap shrink-0"
            >
              <Save className="h-4 w-4" />
              <span className="hidden xl:inline">Simpan</span>
            </button>

            <button
              type="button"
              onClick={handleNewChat}
              title="Mulai Chat Baru"
              className="inline-flex min-h-[40px] min-w-[38px] items-center justify-center gap-1.5 rounded-xl px-1.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white sm:px-2 whitespace-nowrap shrink-0"
            >
              <MessageSquarePlus className="h-4 w-4" />
              <span className="hidden xl:inline">Baru</span>
            </button>

            <button
              type="button"
              onClick={() => setIsDark((prev) => !prev)}
              aria-label={isDark ? 'Aktifkan tema terang' : 'Aktifkan tema gelap'}
              title={isDark ? 'Tema Terang' : 'Tema Gelap'}
              className="inline-flex min-h-[40px] min-w-[38px] items-center justify-center rounded-xl text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white shrink-0"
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
          {/* Clean Unboxed Metadata Strip */}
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
              <span
                className={`inline-flex items-center gap-1 font-medium tabular-nums ${
                  isModelReady
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : gemmaState.status === 'unsupported'
                    ? 'text-amber-700 dark:text-amber-400'
                    : gemmaState.status === 'error'
                    ? 'text-rose-700 dark:text-rose-400'
                    : 'text-[#2B4ACB] dark:text-[#5C7CFA]'
                }`}
              >
                {gemmaState.status === 'unsupported' ? (
                  <ShieldAlert className="h-3.5 w-3.5" />
                ) : (
                  <ShieldCheck className="h-3.5 w-3.5" />
                )}
                <span>{statusLabel}</span>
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
              <span className="font-medium text-slate-700 dark:text-slate-300">
                {activeEngineMeta.name}
              </span>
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

          {/* Low RAM notice even if model is already ready */}
          {isModelReady && memoryInfo.isLowMemory && messages.length === 0 && (
            <div className="mb-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs leading-relaxed text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <span>
                Perangkat terdeteksi memiliki RAM di bawah 4 GB
                {memoryInfo.deviceMemoryGb ? ` (${memoryInfo.deviceMemoryGb} GB)` : ''}; respons
                model mungkin sedikit lebih lambat.
              </span>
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
                  Ditenagai <strong>Gemma 3 270M (WebGPU)</strong> yang berjalan langsung di GPU
                  HP maupun Laptop tanpa mengirim obrolan ke server mana pun. Simpan percakapan ke
                  file <span className="font-mono text-xs">.json</span> /{' '}
                  <span className="font-mono text-xs">.aichat</span> untuk dibuka dan dilanjutkan
                  kapan saja.
                </p>

                {renderActivationPanel(false)}

                <div className="mt-6 flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    onClick={() => void handleOpenFileClick()}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-[#161B22] dark:text-slate-100 dark:hover:bg-slate-800"
                  >
                    <FileUp className="h-4 w-4 text-[#2B4ACB] dark:text-[#5C7CFA]" />
                    <span>Buka &amp; Lanjutkan File Chat</span>
                  </button>
                  {sessions.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setHistorySheetOpen(true)}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-[#161B22] dark:text-slate-100 dark:hover:bg-slate-800"
                    >
                      <History className="h-4 w-4 text-slate-500 dark:text-slate-400" />
                      <span>Riwayat Pesan ({sessions.length})</span>
                    </button>
                  )}
                </div>

                <div className="mt-8 border-t border-slate-200/80 pt-5 dark:border-slate-800">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    {!isWebGpuSupported
                      ? 'Perangkat ini belum mendukung WebGPU (klik contoh untuk melihat panduan perangkat)'
                      : isModelReady
                      ? 'Coba mulai percakapan dengan Gemma 3 270M'
                      : 'Contoh percakapan (aktif setelah Gemma selesai diunduh)'}
                  </p>
                  <div className="mt-2.5 grid gap-2">
                    {STARTER_PROMPTS.map((prompt, idx) => (
                      <button
                        key={idx}
                        type="button"
                        disabled={(isWebGpuSupported && !isModelReady) || isGenerating}
                        onClick={() => void handleSendMessage(prompt)}
                        className="min-h-[44px] rounded-xl border border-slate-200/90 bg-white px-4 py-3 text-left text-sm text-slate-700 transition-colors hover:border-[#2B4ACB]/40 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-55 dark:border-slate-800 dark:bg-[#161B22] dark:text-slate-300 dark:hover:border-[#5C7CFA]/40 dark:hover:bg-slate-800/80"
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
              {!isModelReady && renderActivationPanel(true)}

              {messages.map((msg) => {
                const isUser = msg.role === 'user';
                const isThisStreaming = streamingMessageId === msg.id && isGenerating;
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
                      ) : msg.content ? (
                        <MessageContent content={msg.content} />
                      ) : (
                        <span className="inline-flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          <span>Gemma sedang menyusun jawaban...</span>
                        </span>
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
                      {!isUser && !isThisStreaming && msg.content && (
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
                                <span className="text-emerald-700 dark:text-emerald-400">
                                  Tersalin
                                </span>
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
              disabled={isWebGpuSupported && !isModelReady}
              placeholder={
                !isWebGpuSupported
                  ? 'WebGPU belum didukung di browser/perangkat ini (tombol kirim dinonaktifkan)...'
                  : isModelReady
                  ? 'Ketik pesan untuk Gemma 3 270M... (Enter kirim · Shift+Enter baris baru)'
                  : 'Aktifkan Gemma 3 270M (~280 MB) terlebih dahulu di atas...'
              }
              aria-label="Pesan untuk AI Lokal"
              className="max-h-40 min-h-[44px] flex-1 resize-none rounded-2xl border border-slate-300 bg-white px-4 py-2.5 text-[15px] leading-snug text-slate-900 caret-[#2B4ACB] placeholder:text-slate-400 focus:border-[#2B4ACB] focus:bg-white focus:text-slate-900 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500 dark:border-slate-700 dark:bg-[#0D1117] dark:text-[#F0F6FC] dark:caret-[#5C7CFA] dark:placeholder:text-slate-500 dark:focus:border-[#5C7CFA] dark:focus:bg-[#0D1117] dark:focus:text-[#F0F6FC] dark:disabled:bg-slate-900 dark:disabled:text-slate-500"
            />
            {isGenerating ? (
              <button
                type="button"
                onClick={handleStopGenerating}
                aria-label="Hentikan jawaban"
                className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-2 rounded-2xl bg-rose-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-rose-700"
              >
                <Square className="h-4 w-4 fill-current" />
                <span className="hidden sm:inline">Stop</span>
              </button>
            ) : (
              <button
                type="submit"
                disabled={!isWebGpuSupported || !isModelReady || !inputText.trim()}
                aria-label="Kirim pesan"
                className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-2 rounded-2xl bg-[#2B4ACB] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#233DA8] disabled:cursor-not-allowed disabled:opacity-45 dark:bg-[#3B5BDB] dark:hover:bg-[#2B4ACB]"
              >
                <SendHorizontal className="h-4 w-4" />
                <span className="hidden sm:inline">Kirim</span>
              </button>
            )}
          </form>
        </div>
      </footer>

      {/* Modal Peringatan WebGPU Tidak Didukung */}
      {showWebGpuModal && !isWebGpuSupported && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="webgpu-unsupported-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-amber-200 bg-white p-5 shadow-2xl dark:border-amber-800/70 dark:bg-[#161B22]">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400">
                  <ShieldAlert className="h-5 w-5" />
                </div>
                <h2
                  id="webgpu-unsupported-title"
                  className="text-base font-bold text-slate-900 dark:text-white"
                >
                  WebGPU Belum Didukung
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowWebGpuModal(false)}
                aria-label="Tutup peringatan"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="mt-3 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
              {WEBGPU_UNSUPPORTED_BANNER_TEXT}
            </p>

            <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs leading-relaxed whitespace-pre-line text-slate-700 dark:border-slate-800 dark:bg-[#0D1117] dark:text-slate-300">
              {WEBGPU_UNSUPPORTED_CHAT_REPLY}
            </div>

            <div className="mt-4 flex justify-end">
              <button
                type="button"
                onClick={() => setShowWebGpuModal(false)}
                className="inline-flex min-h-[40px] items-center justify-center rounded-xl bg-[#2B4ACB] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#233DA8] dark:bg-[#3B5BDB] dark:hover:bg-[#2B4ACB]"
              >
                Mengerti
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modals / Bottom Sheets */}
      <HistorySheet
        open={historySheetOpen}
        onClose={() => setHistorySheetOpen(false)}
        sessions={sessions}
        activeSessionId={activeSessionId}
        onSelectSession={(session) => void handleSelectHistorySession(session)}
        onConfirmDeleteSession={handleConfirmDeleteSession}
      />

      <SaveChatSheet
        open={saveSheetOpen}
        onClose={() => setSaveSheetOpen(false)}
        activeFilename={activeFilename}
        onFilenameChange={setActiveFilename}
        hasAutoSaveHandle={!!autoSaveHandle}
        lastSavedAt={lastSavedAt}
        onBindAutoSave={() => void handleBindAutoSave()}
        onDisconnectAutoSave={() => {
          setAutoSaveHandle(null);
          void removeAutoSaveHandleForSession(activeSessionId);
          showNotice('info', 'Mode Auto-Save file diputuskan.');
        }}
        onSaveFormat={(format) => void handleSaveFormat(format)}
        messageCount={messages.length}
      />
    </div>
  );
}
