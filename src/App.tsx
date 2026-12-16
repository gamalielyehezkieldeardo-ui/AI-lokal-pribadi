import {
  AlertTriangle,
  Check,
  Copy,
  Cpu,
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
  ShieldCheck,
  Square,
  Sun,
  WifiOff,
} from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { HistorySheet } from './components/HistorySheet';
import { MessageContent } from './components/MessageContent';
import { PWAInstallButton } from './components/PWAInstallModal';
import { SaveChatSheet } from './components/SaveChatSheet';
import { useOnlineStatus, usePWAInstall, useServiceWorkerOfflineReady } from './hooks/usePWAInstall';
import {
  getDeviceMemoryInfo,
  isModelCachedOffline,
  isModelLoaded,
  loadT5Model,
  streamT5Reply,
} from './services/localAiEngine';
import {
  AI_ENGINES,
  type AiEngineId,
  type ChatMessage,
  type ChatSessionRecord,
  type DownloadedFileRecord,
  type ModelRuntimeState,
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
const ENGINE_STORAGE_KEY = 'local_ai_selected_engine_v1';

const ENGINE_ORDER: AiEngineId[] = ['lamini-flan-t5', 'flan-t5-small'];

const STARTER_PROMPTS = [
  'Explain briefly how to protect your eyes when working in front of a screen.',
  'Suggest 5 healthy, quick, and budget-friendly breakfast ideas.',
  'Help draft a polite email to reschedule tomorrow morning’s meeting.',
];

interface NoticeBanner {
  id: number;
  tone: 'info' | 'success' | 'error';
  text: string;
}

function createSessionId(): string {
  return `session-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function getInitialEngine(): AiEngineId {
  try {
    const saved = localStorage.getItem(ENGINE_STORAGE_KEY);
    if (saved === 'flan-t5-small' || saved === 'lamini-flan-t5') {
      return saved;
    }
  } catch {
    // Ignore storage error
  }
  return 'lamini-flan-t5';
}

export default function App() {
  const isOnline = useOnlineStatus();
  const swReady = useServiceWorkerOfflineReady();
  const pwa = usePWAInstall();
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
      if (!raw) return 'new-chat.json';
      const parsed = JSON.parse(raw) as { filename?: string };
      if (!parsed.filename || parsed.filename === 'obrolan-baru.json') {
        return 'new-chat.json';
      }
      return parsed.filename;
    } catch {
      return 'new-chat.json';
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
  const [activeEngine, setActiveEngine] = useState<AiEngineId>(getInitialEngine);

  const [modelState, setModelState] = useState<ModelRuntimeState>(() => {
    const initialId = getInitialEngine();
    const loaded = isModelLoaded(initialId);
    const meta = AI_ENGINES[initialId];
    return {
      status: loaded ? 'ready' : 'checking',
      progress: loaded ? 100 : 0,
      loadedBytes: loaded ? meta.approxBytes : 0,
      totalBytes: loaded ? meta.approxBytes : 0,
      statusText: loaded
        ? `${meta.name} Ready Offline`
        : 'Checking browser model cache...',
      cachedOffline: loaded,
    };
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

  // Persist selected model ID
  useEffect(() => {
    try {
      localStorage.setItem(ENGINE_STORAGE_KEY, activeEngine);
    } catch {
      // Ignore storage error
    }
  }, [activeEngine]);

  // Check cache & auto-load selected T5 model if already cached offline
  useEffect(() => {
    let cancelled = false;
    const engineMeta = AI_ENGINES[activeEngine];

    const initEngineAndCacheCheck = async () => {
      if (isModelLoaded(activeEngine)) {
        setModelState({
          status: 'ready',
          progress: 100,
          loadedBytes: engineMeta.approxBytes,
          totalBytes: engineMeta.approxBytes,
          statusText: `${engineMeta.name} Ready Offline`,
          cachedOffline: true,
        });
        return;
      }

      setModelState({
        status: 'checking',
        progress: 0,
        loadedBytes: 0,
        totalBytes: 0,
        statusText: `Checking ${engineMeta.name} cache...`,
        cachedOffline: false,
      });

      const cached = await isModelCachedOffline(activeEngine);
      if (cancelled) return;

      if (cached) {
        try {
          await loadT5Model(activeEngine, (next) => {
            if (!cancelled) setModelState(next);
          });
        } catch {
          // Error state is already handled via loadT5Model callback
        }
      } else {
        setModelState({
          status: 'idle',
          progress: 0,
          loadedBytes: 0,
          totalBytes: 0,
          statusText: `Ready to download (${engineMeta.approxSizeLabel})`,
          cachedOffline: false,
        });
      }
    };

    void initEngineAndCacheCheck();
    return () => {
      cancelled = true;
    };
  }, [activeEngine]);

  const handleSelectEngine = (nextEngine: AiEngineId) => {
    if (nextEngine === activeEngine || isGenerating) return;
    if (modelState.status === 'downloading' || modelState.status === 'loading') {
      showNotice('info', 'Please wait until the current model finishes loading.');
      return;
    }
    setActiveEngine(nextEngine);
  };

  const handleActivateModel = async () => {
    if (
      modelState.status === 'downloading' ||
      modelState.status === 'loading' ||
      modelState.status === 'ready'
    ) {
      return;
    }

    try {
      const loadedId = await loadT5Model(activeEngine, (next) => setModelState(next));
      const meta = AI_ENGINES[loadedId];
      showNotice(
        'success',
        `${meta.name} is active and cached in your browser. Future visits will automatically load offline.`
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : `Failed to activate ${AI_ENGINES[activeEngine].name}.`;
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

  // Keep IndexedDB history synced whenever messages or downloadedFiles update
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
            new Date().toLocaleTimeString('en-US', {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            })
          );
        }
      } catch {
        showNotice(
          'error',
          'Auto-Save failed to write to the file. Use the Save button to download a backup.'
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
        const nextEngine: AiEngineId = parsed.engine || activeEngine;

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
            new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })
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
          `Restored ${parsed.messages.length} messages from "${file.name}". Ready to continue offline.`
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unrecognized file format.';
        showNotice('error', msg);
      }
    },
    [activeEngine, showNotice, upsertSessionToHistory]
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
        showNotice('error', 'Unable to open file from PWA launcher.');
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
    setActiveFilename('new-chat.json');
    setCreatedAt(new Date().toISOString());
    try {
      localStorage.removeItem(DRAFT_STORAGE_KEY);
    } catch {
      // Ignore
    }
  }, []);

  const handleNewChat = () => {
    resetActiveWorkspace();
    showNotice('info', 'Started a new conversation.');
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
      showNotice('success', `Real-time Auto-Save linked to "${handle.name}".`);
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      showNotice(
        'error',
        'Direct Auto-Save is restricted in this browser context. Use the Save .JSON/.AICHAT/.TXT buttons instead.'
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
            new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })
          );
          await saveOpfsFileCopy(activeSessionId, handle.name, content);
          await registerSavedFile(handle.name, format, true, handle, 'downloaded');
          setSaveSheetOpen(false);
          showNotice(
            'success',
            `Saved "${handle.name}" directly to your device and linked it to this history.`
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
      new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })
    );
    await saveOpfsFileCopy(activeSessionId, defaultFilename, content);
    await registerSavedFile(defaultFilename, format, false);
    setSaveSheetOpen(false);
    showNotice('success', `Downloaded "${defaultFilename}".`);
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
      new Date(session.updatedAt).toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
      })
    );
    showNotice(
      'info',
      `Opened history "${session.filename}" (${session.messages.length} ${session.messages.length === 1 ? 'message' : 'messages'}).`
    );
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
        `History "${session.filename}" and physical files (${result.deletedPhysicalFiles.join(', ')}) were permanently deleted.`
      );
    } else if (result.browserDownloadNotes.length > 0) {
      showNotice(
        'info',
        `History "${session.filename}" and in-app file copies (${result.browserDownloadNotes.join(', ')}) were permanently deleted. If copies remain in your browser Downloads folder, remove them manually in your File Manager.`
      );
    } else {
      showNotice('success', `History "${session.filename}" was permanently deleted.`);
    }
  };

  const handleStopGenerating = () => {
    abortControllerRef.current?.abort();
  };

  const handleSendMessage = async (overrideText?: string) => {
    const content = (overrideText ?? inputText).trim();
    if (!content || isGenerating) return;

    const activeMeta = AI_ENGINES[activeEngine];

    if (modelState.status !== 'ready') {
      showNotice(
        'info',
        `Please click "Download & Activate ${activeMeta.name} (${activeMeta.approxSizeLabel})" before starting a chat.`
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
    if (priorMessages.length === 0 && activeFilename === 'new-chat.json' && !autoSaveHandle) {
      const slug = sanitizeBaseFilename(content.split(/\s+/).slice(0, 4).join('-'));
      currentFilename = `${slug}.json`;
      setActiveFilename(currentFilename);
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;

    let latestStreamedText = '';
    const startedAt = performance.now();

    try {
      const reply = await streamT5Reply({
        engineId: activeEngine,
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
            content: `${latestStreamedText.trim()}\n\n_(Stopped by user)_`,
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
          ? 'Response generation was canceled.'
          : err instanceof Error
          ? err.message
          : `An error occurred while generating a response with ${activeMeta.name}.`;
        const fallbackMessages: ChatMessage[] = [
          ...priorMessages,
          userMsg,
          {
            id: assistantId,
            role: 'assistant',
            content: `Unable to process message right now: ${errText}`,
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
  const isModelReady = modelState.status === 'ready';
  const isModelBusy =
    modelState.status === 'downloading' ||
    modelState.status === 'loading' ||
    modelState.status === 'checking';

  const statusLabel =
    modelState.status === 'ready'
      ? `${activeEngineMeta.shortName} Ready Offline`
      : modelState.status === 'downloading'
      ? `Downloading (${modelState.progress}%)`
      : modelState.status === 'loading'
      ? 'Loading Model...'
      : modelState.status === 'checking'
      ? 'Checking Cache...'
      : modelState.status === 'error'
      ? 'Load Failed'
      : swReady
      ? 'Ready to Download'
      : 'Not Active';

  const renderModelSelector = () => (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      {ENGINE_ORDER.map((id) => {
        const meta = AI_ENGINES[id];
        const selected = id === activeEngine;
        const cachedOrLoaded = isModelLoaded(id);
        return (
          <button
            key={id}
            type="button"
            disabled={isModelBusy || isGenerating}
            onClick={() => handleSelectEngine(id)}
            className={`flex flex-col items-start rounded-xl border px-3.5 py-2.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
              selected
                ? 'border-[#2B4ACB] bg-[#2B4ACB]/[0.06] dark:border-[#5C7CFA] dark:bg-[#5C7CFA]/10'
                : 'border-slate-200 bg-slate-50/70 hover:border-slate-300 hover:bg-slate-100/80 dark:border-slate-800 dark:bg-[#0D1117]/60 dark:hover:border-slate-700'
            }`}
          >
            <div className="flex w-full items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-900 dark:text-white">
                {meta.name}
              </span>
              <span className="font-mono text-[11px] font-medium text-slate-600 dark:text-slate-400">
                {cachedOrLoaded ? 'Loaded' : meta.approxSizeLabel}
              </span>
            </div>
            <span className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              {id === 'lamini-flan-t5'
                ? '248M · Better reasoning & detail'
                : '80M · Faster & ultra lightweight'}
            </span>
          </button>
        );
      })}
    </div>
  );

  const renderActivationPanel = (compact = false) => {
    if (isModelReady) return null;

    return (
      <div
        className={`${
          compact ? 'mb-4' : 'mt-6'
        } rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-[#161B22]`}
      >
        <div className="mb-3.5">
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Choose Local Model
          </p>
          {renderModelSelector()}
        </div>

        <div className="flex flex-col gap-3 border-t border-slate-100 pt-3.5 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800/80">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              {activeEngineMeta.name}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              {activeEngineMeta.description}
            </p>
          </div>

          {(modelState.status === 'idle' || modelState.status === 'error') && (
            <button
              type="button"
              onClick={() => void handleActivateModel()}
              className="inline-flex min-h-[44px] w-full shrink-0 items-center justify-center gap-2 rounded-xl bg-[#2B4ACB] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#233DA8] dark:bg-[#3B5BDB] dark:hover:bg-[#2B4ACB] sm:w-auto sm:whitespace-nowrap"
            >
              <Download className="h-4 w-4 shrink-0" />
              <span>
                Download &amp; Activate ({activeEngineMeta.approxSizeLabel})
              </span>
            </button>
          )}
        </div>

        {/* Low RAM Warning (< 4 GB) */}
        {memoryInfo.isLowMemory && (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs leading-relaxed text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>
              Device note: Detected RAM is under 4 GB
              {memoryInfo.deviceMemoryGb ? ` (${memoryInfo.deviceMemoryGb} GB)` : ''}. Try{' '}
              <strong>Flan-T5 Small (~91 MB)</strong> for smoother performance.
            </span>
          </div>
        )}

        {/* Progress Bar */}
        {isModelBusy && (
          <div className="mt-4">
            <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 tabular-nums">
              <span className="inline-flex items-center gap-2 truncate">
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#2B4ACB] dark:text-[#5C7CFA]" />
                <span className="truncate">{modelState.statusText}</span>
              </span>
              <span className="shrink-0 font-mono">{modelState.progress}%</span>
            </div>
            <div
              className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"
              role="progressbar"
              aria-valuenow={modelState.progress}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div
                className="h-full rounded-full bg-[#2B4ACB] transition-all duration-300 dark:bg-[#5C7CFA]"
                style={{ width: `${Math.max(4, modelState.progress)}%` }}
              />
            </div>
          </div>
        )}

        {/* Error feedback */}
        {modelState.status === 'error' && modelState.errorMessage && (
          <p className="mt-3 text-xs leading-relaxed text-rose-700 dark:text-rose-300">
            {modelState.errorMessage}
          </p>
        )}
      </div>
    );
  };

  return (
    <div
      className="flex h-[100dvh] w-full max-w-full flex-col overflow-hidden bg-[#F8F9FA] text-slate-900 dark:bg-[#0D1117] dark:text-[#E6EDF3]"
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
        aria-label="Open chat file from device"
      />

      {/* Top Bar: Compact 56px single-row header */}
      <header className="shrink-0 border-b border-slate-200/80 bg-white/90 backdrop-blur-md dark:border-slate-800 dark:bg-[#161B22]/90">
        <div className="mx-auto flex h-14 max-w-[1140px] items-center justify-between gap-2 px-3 sm:gap-4 sm:px-6">
          {/* Zone 1: Brand Title */}
          <div className="flex min-w-0 items-center gap-2 text-left whitespace-nowrap shrink-0">
            <img
              src="/icon.svg"
              alt="Local AI icon"
              className="h-7 w-7 shrink-0 rounded-lg"
            />
            <span className="truncate text-sm font-bold tracking-tight text-slate-900 dark:text-white sm:text-base whitespace-nowrap">
              Local AI
            </span>
          </div>

          {/* Zone 2: Actions */}
          <div className="flex min-w-0 shrink-0 items-center gap-0.5 sm:gap-1">
            <button
              type="button"
              onClick={() => setHistorySheetOpen(true)}
              title="Saved Chat History & Delete"
              aria-label="Saved Chat History"
              className="inline-flex min-h-[40px] min-w-[36px] items-center justify-center gap-1.5 rounded-xl px-1.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white sm:min-w-[40px] sm:px-2 lg:px-2.5 whitespace-nowrap shrink-0"
            >
              <History className="h-4 w-4 shrink-0" />
              <span className="hidden lg:inline">
                History{sessions.length > 0 ? ` (${sessions.length})` : ''}
              </span>
            </button>

            <button
              type="button"
              onClick={() => void handleOpenFileClick()}
              title="Open & Continue Chat File (.json, .aichat, .txt)"
              aria-label="Open Chat File"
              className="inline-flex min-h-[40px] min-w-[36px] items-center justify-center gap-1.5 rounded-xl px-1.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white sm:min-w-[40px] sm:px-2 lg:px-2.5 whitespace-nowrap shrink-0"
            >
              <FolderOpen className="h-4 w-4 shrink-0" />
              <span className="hidden lg:inline">Open File</span>
            </button>

            <button
              type="button"
              onClick={() => setSaveSheetOpen(true)}
              title="Save Chat to Device File"
              aria-label="Save Chat"
              className="inline-flex min-h-[40px] min-w-[36px] items-center justify-center gap-1.5 rounded-xl px-1.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white sm:min-w-[40px] sm:px-2 lg:px-2.5 whitespace-nowrap shrink-0"
            >
              <Save className="h-4 w-4 shrink-0" />
              <span className="hidden lg:inline">Save</span>
            </button>

            <button
              type="button"
              onClick={handleNewChat}
              title="Start New Chat"
              aria-label="Start New Chat"
              className="inline-flex min-h-[40px] min-w-[36px] items-center justify-center gap-1.5 rounded-xl px-1.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white sm:min-w-[40px] sm:px-2 lg:px-2.5 whitespace-nowrap shrink-0"
            >
              <MessageSquarePlus className="h-4 w-4 shrink-0" />
              <span className="hidden lg:inline">New</span>
            </button>

            <button
              type="button"
              onClick={() => setIsDark((prev) => !prev)}
              aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
              title={isDark ? 'Light Theme' : 'Dark Theme'}
              className="inline-flex min-h-[40px] min-w-[36px] items-center justify-center rounded-xl text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white sm:min-w-[40px] shrink-0"
            >
              {isDark ? <Sun className="h-4 w-4 shrink-0" /> : <Moon className="h-4 w-4 shrink-0" />}
            </button>

            <PWAInstallButton pwa={pwa} variant="header" />
          </div>
        </div>
      </header>

      {/* Main Scrollable Chat Workspace */}
      <main className="relative flex-1 overflow-x-hidden overflow-y-auto">
        <div className="mx-auto flex min-h-full w-full max-w-[920px] flex-col px-3.5 py-4 sm:px-6">
          {/* Mobile Install Banner (Zero horizontal scroll, thumb-friendly) */}
          <PWAInstallButton pwa={pwa} variant="mobile-bar" />

          {/* Clean Unboxed Metadata Strip */}
          <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-b border-slate-200/70 pb-3 text-xs text-slate-600 dark:border-slate-800/80 dark:text-slate-400">
            <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
              <span className="inline-flex min-w-0 max-w-[230px] sm:max-w-[340px] items-center gap-1.5 font-mono text-slate-800 dark:text-slate-200">
                <HardDrive className="h-3.5 w-3.5 shrink-0 text-[#2B4ACB] dark:text-[#5C7CFA]" />
                <span className="truncate">Active File: {activeFilename}</span>
              </span>
              {autoSaveHandle && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-medium text-emerald-700 dark:text-emerald-400">
                    Auto-Save Active{lastSavedAt ? ` (${lastSavedAt})` : ''}
                  </span>
                </>
              )}
            </div>

            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              <span
                className={`inline-flex items-center gap-1 font-medium tabular-nums ${
                  isModelReady
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : modelState.status === 'error'
                    ? 'text-rose-700 dark:text-rose-400'
                    : 'text-[#2B4ACB] dark:text-[#5C7CFA]'
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                <span>{statusLabel}</span>
              </span>
              {!isOnline && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 font-medium text-amber-700 dark:text-amber-400">
                    <WifiOff className="h-3.5 w-3.5 shrink-0" />
                    <span>Offline Mode</span>
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <label className="inline-flex items-center gap-1 font-medium text-slate-700 dark:text-slate-300">
                <Cpu className="h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-slate-400" />
                <select
                  aria-label="Select local AI model"
                  value={activeEngine}
                  disabled={isModelBusy || isGenerating}
                  onChange={(e) => handleSelectEngine(e.target.value as AiEngineId)}
                  className="cursor-pointer rounded-md bg-transparent py-0.5 pr-1 font-medium text-slate-800 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:text-slate-200"
                >
                  {ENGINE_ORDER.map((id) => (
                    <option key={id} value={id} className="bg-white text-slate-900 dark:bg-[#161B22] dark:text-white">
                      {AI_ENGINES[id].name}
                    </option>
                  ))}
                </select>
              </label>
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
                Detected device RAM is under 4 GB
                {memoryInfo.deviceMemoryGb ? ` (${memoryInfo.deviceMemoryGb} GB)` : ''}; model
                responses may take slightly longer.
              </span>
            </div>
          )}

          {/* Empty State or Chat Messages */}
          {messages.length === 0 ? (
            <div className="flex flex-1 flex-col justify-center py-6">
              <div className="mx-auto w-full max-w-xl">
                <h1 className="text-balance text-2xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-3xl">
                  Private Local AI on Your Device
                </h1>
                <p className="mt-2.5 text-[15px] leading-relaxed text-slate-600 dark:text-slate-400">
                  Powered by <strong>LaMini-Flan-T5</strong> and <strong>Flan-T5 Small</strong>{' '}
                  running directly in your browser on phone or laptop without sending chats to any
                  server. Save conversations to <span className="font-mono text-xs">.json</span> /{' '}
                  <span className="font-mono text-xs">.aichat</span> files to reopen and continue
                  anytime.
                </p>

                {renderActivationPanel(false)}

                <div className="mt-6 flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    onClick={() => void handleOpenFileClick()}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-[#161B22] dark:text-slate-100 dark:hover:bg-slate-800"
                  >
                    <FileUp className="h-4 w-4 text-[#2B4ACB] dark:text-[#5C7CFA]" />
                    <span>Open &amp; Continue Chat File</span>
                  </button>
                  {sessions.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setHistorySheetOpen(true)}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-[#161B22] dark:text-slate-100 dark:hover:bg-slate-800"
                    >
                      <History className="h-4 w-4 text-slate-500 dark:text-slate-400" />
                      <span>Chat History ({sessions.length})</span>
                    </button>
                  )}
                </div>

                <div className="mt-8 border-t border-slate-200/80 pt-5 dark:border-slate-800">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    {isModelReady
                      ? `Try starting a conversation with ${activeEngineMeta.name}`
                      : `Example prompts (enabled once ${activeEngineMeta.name} finishes downloading)`}
                  </p>
                  <div className="mt-2.5 grid gap-2">
                    {STARTER_PROMPTS.map((prompt, idx) => (
                      <button
                        key={idx}
                        type="button"
                        disabled={!isModelReady || isGenerating}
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
                const timeStr = new Date(msg.timestamp).toLocaleTimeString('en-US', {
                  hour: '2-digit',
                  minute: '2-digit',
                });

                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`min-w-0 max-w-[92%] sm:max-w-[82%] rounded-2xl px-4 py-3 ${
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
                          <span>{activeEngineMeta.name} is thinking...</span>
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
                              : `${(msg.durationMs / 1000).toFixed(1)} s`}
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
                                  Copied
                                </span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" />
                                <span>Copy</span>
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
                Drop your chat file (.json, .aichat, .txt) here
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                History and context will load immediately so you can continue chatting
              </p>
            </div>
          </div>
        )}
      </main>

      {/* Bottom Thumb-Zone Composer */}
      <footer className="shrink-0 border-t border-slate-200/80 bg-white/95 pt-2.5 pb-safe dark:border-slate-800 dark:bg-[#161B22]/95">
        <div className="mx-auto w-full max-w-[920px] px-3.5 sm:px-6">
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
              disabled={!isModelReady}
              placeholder={
                isModelReady
                  ? `Message ${activeEngineMeta.name}... (Enter to send · Shift+Enter for new line)`
                  : `Activate ${activeEngineMeta.name} (${activeEngineMeta.approxSizeLabel}) above first...`
              }
              aria-label="Message for Local AI"
              className="max-h-40 min-h-[44px] flex-1 resize-none rounded-2xl border border-slate-300 bg-white px-4 py-2.5 text-[15px] leading-snug text-slate-900 caret-[#2B4ACB] placeholder:text-slate-400 focus:border-[#2B4ACB] focus:bg-white focus:text-slate-900 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500 dark:border-slate-700 dark:bg-[#0D1117] dark:text-[#F0F6FC] dark:caret-[#5C7CFA] dark:placeholder:text-slate-500 dark:focus:border-[#5C7CFA] dark:focus:bg-[#0D1117] dark:focus:text-[#F0F6FC] dark:disabled:bg-slate-900 dark:disabled:text-slate-500"
            />
            {isGenerating ? (
              <button
                type="button"
                onClick={handleStopGenerating}
                aria-label="Stop response"
                className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-2 rounded-2xl bg-rose-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-rose-700"
              >
                <Square className="h-4 w-4 fill-current" />
                <span className="hidden sm:inline">Stop</span>
              </button>
            ) : (
              <button
                type="submit"
                disabled={!isModelReady || !inputText.trim()}
                aria-label="Send message"
                className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-2 rounded-2xl bg-[#2B4ACB] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#233DA8] disabled:cursor-not-allowed disabled:opacity-45 dark:bg-[#3B5BDB] dark:hover:bg-[#2B4ACB]"
              >
                <SendHorizontal className="h-4 w-4" />
                <span className="hidden sm:inline">Send</span>
              </button>
            )}
          </form>
        </div>
      </footer>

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
          showNotice('info', 'File Auto-Save mode disconnected.');
        }}
        onSaveFormat={(format) => void handleSaveFormat(format)}
        messageCount={messages.length}
      />
    </div>
  );
}
