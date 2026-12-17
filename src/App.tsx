import {
  AlertTriangle,
  Brain,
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
  ShieldCheck,
  Square,
  Sun,
  WifiOff,
} from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { HistorySheet } from './components/HistorySheet';
import { MessageContent, ThinkingSection } from './components/MessageContent';
import { PWAInstallButton } from './components/PWAInstallModal';
import { SaveChatSheet } from './components/SaveChatSheet';
import { useOnlineStatus, usePWAInstall, useServiceWorkerOfflineReady } from './hooks/usePWAInstall';
import {
  detectDeviceLanguage,
  getAppStrings,
  type DeviceLanguage,
} from './i18n/translations';
import {
  getDeviceMemoryInfo,
  isModelCachedOffline,
  isModelLoaded,
  loadQwenModel,
  streamQwenReply,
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
const THINKING_MODE_STORAGE_KEY = 'local_ai_thinking_mode_v1';
const ACTIVE_ENGINE: AiEngineId = 'qwen-3-0.6b-wasm';

interface NoticeBanner {
  id: number;
  tone: 'info' | 'success' | 'error';
  text: string;
}

function createSessionId(): string {
  return `session-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export default function App() {
  const [deviceLang, setDeviceLang] = useState<DeviceLanguage>(detectDeviceLanguage);
  const strings = getAppStrings(deviceLang);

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

  const [thinkingEnabled, setThinkingEnabled] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(THINKING_MODE_STORAGE_KEY);
      if (saved === '0') return false;
      if (saved === '1') return true;
    } catch {
      // Ignore storage error
    }
    return true;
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
    const initialStrings = getAppStrings();
    try {
      const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
      if (!raw) return initialStrings.fileUtils.defaultNewFilename;
      const parsed = JSON.parse(raw) as { filename?: string };
      if (
        !parsed.filename ||
        parsed.filename === 'obrolan-baru.json' ||
        parsed.filename === 'new-chat.json'
      ) {
        return initialStrings.fileUtils.defaultNewFilename;
      }
      return parsed.filename;
    } catch {
      return initialStrings.fileUtils.defaultNewFilename;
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

  const [modelState, setModelState] = useState<ModelRuntimeState>(() => {
    const loaded = isModelLoaded();
    const meta = AI_ENGINES[ACTIVE_ENGINE];
    const initialStrings = getAppStrings();
    return {
      status: loaded ? 'ready' : 'checking',
      progress: loaded ? 100 : 0,
      loadedBytes: loaded ? meta.approxBytes : 0,
      totalBytes: loaded ? meta.approxBytes : 0,
      statusText: loaded
        ? initialStrings.activation.readyOffline
        : initialStrings.activation.checkingCache,
      cachedOffline: loaded,
    };
  });

  const [sessions, setSessions] = useState<ChatSessionRecord[]>([]);
  const [inputText, setInputText] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [streamingMessageId, setStreamingMessageId] = useState<string | null>(null);
  const [streamingIsThinking, setStreamingIsThinking] = useState(false);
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

  // Follow device/browser language automatically
  useEffect(() => {
    const handleLanguageChange = () => {
      setDeviceLang(detectDeviceLanguage());
    };
    window.addEventListener('languagechange', handleLanguageChange);
    return () => window.removeEventListener('languagechange', handleLanguageChange);
  }, []);

  // Sync <html lang>, <title>, and <meta name="description"> with device language
  useEffect(() => {
    document.documentElement.lang = deviceLang;
    document.title = strings.pageTitle;
    const descMeta = document.querySelector('meta[name="description"]');
    if (descMeta) {
      descMeta.setAttribute('content', strings.metaDescription);
    }
  }, [deviceLang, strings]);

  // Persist Thinking Mode preference
  useEffect(() => {
    try {
      localStorage.setItem(THINKING_MODE_STORAGE_KEY, thinkingEnabled ? '1' : '0');
    } catch {
      // Ignore storage error
    }
  }, [thinkingEnabled]);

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

  // Check browser cache & auto-load Qwen 3 0.6B (WASM) if already cached offline
  useEffect(() => {
    let cancelled = false;
    const meta = AI_ENGINES[ACTIVE_ENGINE];
    const currentStrings = getAppStrings();

    const initModelCheck = async () => {
      if (isModelLoaded()) {
        setModelState({
          status: 'ready',
          progress: 100,
          loadedBytes: meta.approxBytes,
          totalBytes: meta.approxBytes,
          statusText: currentStrings.activation.readyOffline,
          cachedOffline: true,
        });
        return;
      }

      const cached = await isModelCachedOffline();
      if (cancelled) return;

      if (cached) {
        try {
          await loadQwenModel(
            (next) => {
              if (!cancelled) setModelState(next);
            },
            currentStrings
          );
        } catch {
          // Error state already set inside loadQwenModel
        }
      } else {
        setModelState({
          status: 'idle',
          progress: 0,
          loadedBytes: 0,
          totalBytes: 0,
          statusText: currentStrings.activation.readyToDownload(meta.approxSizeLabel),
          cachedOffline: false,
        });
      }
    };

    void initModelCheck();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleActivateModel = async () => {
    if (
      modelState.status === 'downloading' ||
      modelState.status === 'loading' ||
      modelState.status === 'ready'
    ) {
      return;
    }

    try {
      await loadQwenModel((next) => setModelState(next), strings);
      showNotice('success', strings.activation.activatedNotice);
    } catch (err) {
      const msg = err instanceof Error ? err.message : strings.activation.activateFailed;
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
      created: string,
      files: DownloadedFileRecord[]
    ) => {
      if (msgs.length === 0 && files.length === 0) return;
      const record: ChatSessionRecord = {
        id: sessionId,
        title: sanitizeBaseFilename(filename, strings),
        filename,
        createdAt: created,
        updatedAt: new Date().toISOString(),
        engine: ACTIVE_ENGINE,
        messages: msgs,
        downloadedFiles: files,
      };
      await saveChatSession(record);
      await refreshSessions();
    },
    [refreshSessions, strings]
  );

  useEffect(() => {
    if (isGenerating) return;
    if (messages.length > 0 || downloadedFiles.length > 0) {
      void upsertSessionToHistory(
        activeSessionId,
        activeFilename,
        messages,
        createdAt,
        downloadedFiles
      );
    }
  }, [
    isGenerating,
    activeSessionId,
    activeFilename,
    messages,
    createdAt,
    downloadedFiles,
    upsertSessionToHistory,
  ]);

  // Auto-scroll to newest message or streaming chunk without smooth-scroll lag
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: isGenerating ? 'auto' : 'smooth' });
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
      created: string
    ) => {
      if (!handle) return;
      try {
        const json = serializeChatJson(filename, msgs, ACTIVE_ENGINE, created, strings);
        const ok = await writeContentToFileHandle(handle, json);
        if (ok) {
          setLastSavedAt(
            new Date().toLocaleTimeString(strings.locale, {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            })
          );
        }
      } catch {
        showNotice('error', strings.notices.autoSaveFailed);
      }
    },
    [showNotice, strings]
  );

  // Load imported chat file content into a session + AI context
  const loadFileIntoSession = useCallback(
    async (file: File, handle?: FileSystemFileHandleLike) => {
      try {
        const text = await file.text();
        const parsed = parseImportedChatFile(file.name, text, strings);
        const nextSessionId = createSessionId();
        const nextCreatedAt = parsed.createdAt || new Date().toISOString();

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
            new Date().toLocaleTimeString(strings.locale, {
              hour: '2-digit',
              minute: '2-digit',
            })
          );
        } else {
          setAutoSaveHandle(null);
          setLastSavedAt(null);
        }

        await upsertSessionToHistory(
          nextSessionId,
          file.name,
          parsed.messages,
          nextCreatedAt,
          fileEntry
        );

        showNotice('success', strings.notices.restoredFile(parsed.messages.length, file.name));
      } catch (err) {
        const msg = err instanceof Error ? err.message : strings.notices.unrecognizedFile;
        showNotice('error', msg);
      }
    },
    [showNotice, strings, upsertSessionToHistory]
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
        showNotice('error', strings.notices.pwaLauncherError);
      }
    });
  }, [loadFileIntoSession, showNotice, strings.notices.pwaLauncherError]);

  const handleOpenFileClick = async () => {
    if (supportsOpenFilePicker()) {
      try {
        const handle = await pickOpenChatFileHandle(strings);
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
    setActiveFilename(strings.fileUtils.defaultNewFilename);
    setCreatedAt(new Date().toISOString());
    try {
      localStorage.removeItem(DRAFT_STORAGE_KEY);
    } catch {
      // Ignore
    }
  }, [strings.fileUtils.defaultNewFilename]);

  const handleNewChat = () => {
    resetActiveWorkspace();
    showNotice('info', strings.notices.newSession);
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
      const handle = await pickSaveFileHandle(activeFilename, 'json', strings);
      setAutoSaveHandle(handle);
      setActiveFilename(handle.name);
      await syncAutoSaveFile(handle, messages, handle.name, createdAt);
      await registerSavedFile(handle.name, 'json', true, handle, 'autosave');
      setSaveSheetOpen(false);
      showNotice('success', strings.notices.autoSaveLinked(handle.name));
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      showNotice('error', strings.notices.autoSaveRestricted);
    }
  };

  const handleSaveFormat = async (format: 'json' | 'aichat' | 'txt') => {
    const base = sanitizeBaseFilename(activeFilename, strings);
    const defaultFilename = `${base}.${format}`;
    const content =
      format === 'txt'
        ? serializeChatTxt(defaultFilename, messages, strings)
        : serializeChatJson(defaultFilename, messages, ACTIVE_ENGINE, createdAt, strings);
    const mimeType = format === 'txt' ? 'text/plain' : 'application/json';

    if (supportsFileSystemAccess()) {
      try {
        const handle = await pickSaveFileHandle(defaultFilename, format, strings);
        const ok = await writeContentToFileHandle(handle, content);
        if (ok) {
          if (format !== 'txt') {
            setActiveFilename(handle.name);
          }
          setLastSavedAt(
            new Date().toLocaleTimeString(strings.locale, {
              hour: '2-digit',
              minute: '2-digit',
            })
          );
          await saveOpfsFileCopy(activeSessionId, handle.name, content);
          await registerSavedFile(handle.name, format, true, handle, 'downloaded');
          setSaveSheetOpen(false);
          showNotice('success', strings.notices.fileSavedDirect(handle.name));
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
      new Date().toLocaleTimeString(strings.locale, {
        hour: '2-digit',
        minute: '2-digit',
      })
    );
    await saveOpfsFileCopy(activeSessionId, defaultFilename, content);
    await registerSavedFile(defaultFilename, format, false);
    setSaveSheetOpen(false);
    showNotice('success', strings.notices.fileDownloaded(defaultFilename));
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
      new Date(session.updatedAt).toLocaleTimeString(strings.locale, {
        hour: '2-digit',
        minute: '2-digit',
      })
    );
    showNotice(
      'info',
      strings.notices.openedHistory(session.filename, session.messages.length)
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
        strings.notices.deletedWithPhysical(
          session.filename,
          result.deletedPhysicalFiles.join(', ')
        )
      );
    } else if (result.browserDownloadNotes.length > 0) {
      showNotice(
        'info',
        strings.notices.deletedWithBrowserNote(
          session.filename,
          result.browserDownloadNotes.join(', ')
        )
      );
    } else {
      showNotice('success', strings.notices.deletedHistoryOnly(session.filename));
    }
  };

  const handleStopGenerating = () => {
    abortControllerRef.current?.abort();
  };

  const handleSendMessage = async (overrideText?: string) => {
    const content = (overrideText ?? inputText).trim();
    if (!content || isGenerating) return;

    const activeMeta = AI_ENGINES[ACTIVE_ENGINE];

    if (modelState.status !== 'ready') {
      showNotice('info', strings.activation.activateFirstNotice(activeMeta.approxSizeLabel));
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
    setStreamingIsThinking(thinkingEnabled);

    let currentFilename = activeFilename;
    if (
      priorMessages.length === 0 &&
      (activeFilename === 'new-chat.json' || activeFilename === 'obrolan-baru.json') &&
      !autoSaveHandle
    ) {
      const slug = sanitizeBaseFilename(content.split(/\s+/).slice(0, 4).join('-'), strings);
      currentFilename = `${slug}.json`;
      setActiveFilename(currentFilename);
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;

    let latestStreamedAnswer = '';
    let latestStreamedThinking = '';
    const startedAt = performance.now();

    try {
      const reply = await streamQwenReply({
        prompt: content,
        history: priorMessages,
        enableThinking: thinkingEnabled,
        language: deviceLang,
        strings,
        abortSignal: controller.signal,
        onUpdate: (update) => {
          latestStreamedAnswer = update.answerContent;
          latestStreamedThinking = update.thinkingContent;
          setStreamingIsThinking(update.isThinkingPhase);
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    content: update.answerContent,
                    thinkingContent: update.thinkingContent || undefined,
                  }
                : m
            )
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
          thinkingContent: reply.thinkingContent,
          timestamp: new Date().toISOString(),
          engineLabel: reply.engineLabel,
          durationMs: reply.durationMs,
        },
      ];
      setMessages(completedMessages);
      await syncAutoSaveFile(autoSaveHandle, completedMessages, currentFilename, createdAt);
    } catch (err) {
      const isAborted =
        (err instanceof Error && err.name === 'AbortError') || controller.signal.aborted;
      const elapsed = Math.round(performance.now() - startedAt);

      if (
        isAborted &&
        (latestStreamedAnswer.trim().length > 0 || latestStreamedThinking.trim().length > 0)
      ) {
        const stoppedBody = latestStreamedAnswer.trim()
          ? `${latestStreamedAnswer.trim()}\n\n${strings.chat.stoppedByUser}`
          : strings.chat.stoppedByUser;
        const stoppedMessages: ChatMessage[] = [
          ...priorMessages,
          userMsg,
          {
            id: assistantId,
            role: 'assistant',
            content: stoppedBody,
            thinkingContent: latestStreamedThinking.trim() || undefined,
            timestamp: new Date().toISOString(),
            engineLabel: activeMeta.name,
            durationMs: elapsed,
          },
        ];
        setMessages(stoppedMessages);
        await syncAutoSaveFile(autoSaveHandle, stoppedMessages, currentFilename, createdAt);
      } else {
        const errText = isAborted
          ? strings.chat.canceledText
          : err instanceof Error
          ? err.message
          : strings.chat.genericError;
        const fallbackMessages: ChatMessage[] = [
          ...priorMessages,
          userMsg,
          {
            id: assistantId,
            role: 'assistant',
            content: strings.chat.unableToProcess(errText),
            timestamp: new Date().toISOString(),
            engineLabel: activeMeta.name,
          },
        ];
        setMessages(fallbackMessages);
        await syncAutoSaveFile(autoSaveHandle, fallbackMessages, currentFilename, createdAt);
      }
    } finally {
      abortControllerRef.current = null;
      setIsGenerating(false);
      setStreamingMessageId(null);
      setStreamingIsThinking(false);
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

  const activeEngineMeta = AI_ENGINES[ACTIVE_ENGINE];
  const isModelReady = modelState.status === 'ready';
  const isModelBusy =
    modelState.status === 'downloading' ||
    modelState.status === 'loading' ||
    modelState.status === 'checking';

  const statusLabel =
    modelState.status === 'ready'
      ? strings.metadata.statusReady
      : modelState.status === 'downloading'
      ? strings.metadata.statusDownloading(modelState.progress)
      : modelState.status === 'loading'
      ? strings.metadata.statusLoading
      : modelState.status === 'checking'
      ? strings.metadata.statusChecking
      : modelState.status === 'error'
      ? strings.metadata.statusError
      : swReady
      ? strings.metadata.statusCanDownload
      : strings.metadata.statusInactive;

  const renderActivationPanel = (compact = false) => {
    if (isModelReady) return null;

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
              {strings.engineDescription}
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
                {strings.activation.downloadAndActivate(activeEngineMeta.approxSizeLabel)}
              </span>
            </button>
          )}
        </div>

        {/* Low RAM Warning (< 4 GB) */}
        {memoryInfo.isLowMemory && (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs leading-relaxed text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>{strings.activation.lowRamWarning(memoryInfo.deviceMemoryGb)}</span>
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
        aria-label={strings.header.openFileTitle}
      />

      {/* Top Bar: Compact 56px single-row header */}
      <header className="shrink-0 border-b border-slate-200/80 bg-white/90 backdrop-blur-md dark:border-slate-800 dark:bg-[#161B22]/90">
        <div className="mx-auto flex h-14 max-w-[1140px] items-center justify-between gap-2 px-3 sm:gap-4 sm:px-6">
          {/* Zone 1: Brand Title */}
          <div className="flex min-w-0 items-center gap-2 text-left whitespace-nowrap shrink-0">
            <img
              src="/icon.svg"
              alt={strings.brandTitle}
              className="h-7 w-7 shrink-0 rounded-lg"
            />
            <span className="truncate text-sm font-bold tracking-tight text-slate-900 dark:text-white sm:text-base whitespace-nowrap">
              {strings.brandTitle}
            </span>
          </div>

          {/* Zone 2: Actions */}
          <div className="flex min-w-0 shrink-0 items-center gap-0.5 sm:gap-1">
            <button
              type="button"
              onClick={() => setHistorySheetOpen(true)}
              title={strings.header.historyTitle}
              aria-label={strings.header.historyTitle}
              className="inline-flex min-h-[40px] min-w-[36px] items-center justify-center gap-1.5 rounded-xl px-1.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white sm:min-w-[40px] sm:px-2 lg:px-2.5 whitespace-nowrap shrink-0"
            >
              <History className="h-4 w-4 shrink-0" />
              <span className="hidden lg:inline">
                {strings.header.historyLabel}
                {sessions.length > 0 ? ` (${sessions.length})` : ''}
              </span>
            </button>

            <button
              type="button"
              onClick={() => void handleOpenFileClick()}
              title={strings.header.openFileTitle}
              aria-label={strings.header.openFileTitle}
              className="inline-flex min-h-[40px] min-w-[36px] items-center justify-center gap-1.5 rounded-xl px-1.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white sm:min-w-[40px] sm:px-2 lg:px-2.5 whitespace-nowrap shrink-0"
            >
              <FolderOpen className="h-4 w-4 shrink-0" />
              <span className="hidden lg:inline">{strings.header.openFileLabel}</span>
            </button>

            <button
              type="button"
              onClick={() => setSaveSheetOpen(true)}
              title={strings.header.saveTitle}
              aria-label={strings.header.saveTitle}
              className="inline-flex min-h-[40px] min-w-[36px] items-center justify-center gap-1.5 rounded-xl px-1.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white sm:min-w-[40px] sm:px-2 lg:px-2.5 whitespace-nowrap shrink-0"
            >
              <Save className="h-4 w-4 shrink-0" />
              <span className="hidden lg:inline">{strings.header.saveLabel}</span>
            </button>

            <button
              type="button"
              onClick={handleNewChat}
              title={strings.header.newChatTitle}
              aria-label={strings.header.newChatTitle}
              className="inline-flex min-h-[40px] min-w-[36px] items-center justify-center gap-1.5 rounded-xl px-1.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white sm:min-w-[40px] sm:px-2 lg:px-2.5 whitespace-nowrap shrink-0"
            >
              <MessageSquarePlus className="h-4 w-4 shrink-0" />
              <span className="hidden lg:inline">{strings.header.newChatLabel}</span>
            </button>

            <button
              type="button"
              onClick={() => setIsDark((prev) => !prev)}
              aria-label={isDark ? strings.header.switchToLight : strings.header.switchToDark}
              title={isDark ? strings.header.lightTheme : strings.header.darkTheme}
              className="inline-flex min-h-[40px] min-w-[36px] items-center justify-center rounded-xl text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white sm:min-w-[40px] shrink-0"
            >
              {isDark ? <Sun className="h-4 w-4 shrink-0" /> : <Moon className="h-4 w-4 shrink-0" />}
            </button>

            <PWAInstallButton pwa={pwa} strings={strings} variant="header" />
          </div>
        </div>
      </header>

      {/* Main Scrollable Chat Workspace */}
      <main className="relative flex-1 overflow-x-hidden overflow-y-auto">
        <div className="mx-auto flex min-h-full w-full max-w-[920px] flex-col px-3.5 py-4 sm:px-6">
          {/* Mobile Install Banner */}
          <PWAInstallButton pwa={pwa} strings={strings} variant="mobile-bar" />

          {/* Clean Unboxed Metadata Strip */}
          <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-b border-slate-200/70 pb-3 text-xs text-slate-600 dark:border-slate-800/80 dark:text-slate-400">
            <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
              <span className="inline-flex min-w-0 max-w-[230px] sm:max-w-[340px] items-center gap-1.5 font-mono text-slate-800 dark:text-slate-200">
                <HardDrive className="h-3.5 w-3.5 shrink-0 text-[#2B4ACB] dark:text-[#5C7CFA]" />
                <span className="truncate">
                  {strings.metadata.activeFile}: {activeFilename}
                </span>
              </span>
              {autoSaveHandle && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-medium text-emerald-700 dark:text-emerald-400">
                    {strings.metadata.autoSaveActive}
                    {lastSavedAt ? ` (${lastSavedAt})` : ''}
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
                    <span>{strings.metadata.offlineMode}</span>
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
              <span>{strings.activation.lowRamWarning(memoryInfo.deviceMemoryGb)}</span>
            </div>
          )}

          {/* Empty State or Chat Messages */}
          {messages.length === 0 ? (
            <div className="flex flex-1 flex-col justify-center py-6">
              <div className="mx-auto w-full max-w-xl">
                <h1 className="text-balance text-2xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-3xl">
                  {strings.hero.title}
                </h1>
                <p className="mt-2.5 text-[15px] leading-relaxed text-slate-600 dark:text-slate-400">
                  {strings.hero.subtitleBefore}
                  <strong>Qwen 3 0.6B (WASM)</strong>
                  {strings.hero.subtitleMiddle}
                  <span className="font-mono text-xs">.json</span> /{' '}
                  <span className="font-mono text-xs">.aichat</span>
                  {strings.hero.subtitleAfter}
                </p>

                {renderActivationPanel(false)}

                <div className="mt-6 flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    onClick={() => void handleOpenFileClick()}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-[#161B22] dark:text-slate-100 dark:hover:bg-slate-800"
                  >
                    <FileUp className="h-4 w-4 text-[#2B4ACB] dark:text-[#5C7CFA]" />
                    <span>{strings.hero.openFileBtn}</span>
                  </button>
                  {sessions.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setHistorySheetOpen(true)}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-[#161B22] dark:text-slate-100 dark:hover:bg-slate-800"
                    >
                      <History className="h-4 w-4 text-slate-500 dark:text-slate-400" />
                      <span>{strings.hero.historyBtn(sessions.length)}</span>
                    </button>
                  )}
                </div>

                <div className="mt-8 border-t border-slate-200/80 pt-5 dark:border-slate-800">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    {isModelReady
                      ? strings.hero.promptsReady
                      : strings.hero.promptsDisabled}
                  </p>
                  <div className="mt-2.5 grid gap-2">
                    {strings.starterPrompts.map((prompt, idx) => (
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
                const isThisThinking = isThisStreaming && streamingIsThinking;
                const timeStr = new Date(msg.timestamp).toLocaleTimeString(strings.locale, {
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
                      ) : (
                        <>
                          {(msg.thinkingContent || isThisThinking) && (
                            <ThinkingSection
                              thinkingContent={msg.thinkingContent || ''}
                              isThinkingPhase={isThisThinking}
                              thinkingInProgressLabel={strings.chat.thinkingInProgress}
                              thinkingDoneLabel={strings.chat.thinkingDone}
                              thinkingStreamHint={strings.chat.thinkingStreamHint}
                              showLabel={strings.chat.showThinking}
                              hideLabel={strings.chat.hideThinking}
                            />
                          )}

                          {msg.content ? (
                            <MessageContent
                              content={msg.content}
                              isStreaming={isThisStreaming && !isThisThinking}
                              copyLabel={strings.chat.copy}
                              copiedLabel={strings.chat.copied}
                              codeFallbackLabel={strings.chat.codeFallback}
                            />
                          ) : !isThisThinking ? (
                            <span className="inline-flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              <span>{strings.chat.generatingPlaceholder}</span>
                            </span>
                          ) : null}
                        </>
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
                              : `${(msg.durationMs / 1000).toFixed(1)} ${strings.chat.secondsUnit}`}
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
                                  {strings.chat.copied}
                                </span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" />
                                <span>{strings.chat.copy}</span>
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
                {strings.dragDrop.title}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {strings.dragDrop.subtitle}
              </p>
            </div>
          </div>
        )}
      </main>

      {/* Bottom Thumb-Zone Composer with Thinking Mode Toggle */}
      <footer className="shrink-0 border-t border-slate-200/80 bg-white/95 pt-2 pb-safe dark:border-slate-800 dark:bg-[#161B22]/95">
        <div className="mx-auto w-full max-w-[920px] px-3.5 sm:px-6">
          <div className="mb-2 flex items-center justify-between gap-2">
            <button
              type="button"
              disabled={isGenerating}
              onClick={() => setThinkingEnabled((prev) => !prev)}
              aria-pressed={thinkingEnabled}
              title={
                thinkingEnabled ? strings.chat.thinkingOnTitle : strings.chat.thinkingOffTitle
              }
              className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-55 whitespace-nowrap ${
                thinkingEnabled
                  ? 'border-[#2B4ACB]/40 bg-[#2B4ACB]/10 text-[#2B4ACB] dark:border-[#5C7CFA]/50 dark:bg-[#5C7CFA]/15 dark:text-[#748FFC]'
                  : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-[#0D1117] dark:text-slate-400 dark:hover:bg-slate-800'
              }`}
            >
              <Brain className="h-3.5 w-3.5 shrink-0" />
              <span>
                {thinkingEnabled ? strings.chat.thinkingOnBadge : strings.chat.thinkingOffBadge}
              </span>
            </button>

            <span className="truncate text-[11px] text-slate-500 dark:text-slate-400">
              {thinkingEnabled ? strings.chat.thinkingOnTitle : strings.chat.thinkingOffTitle}
            </span>
          </div>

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
                  ? strings.chat.composerPlaceholderReady(thinkingEnabled)
                  : strings.chat.composerPlaceholderLocked(activeEngineMeta.approxSizeLabel)
              }
              aria-label={strings.chat.composerAria}
              className="max-h-40 min-h-[44px] flex-1 resize-none rounded-2xl border border-slate-300 bg-white px-4 py-2.5 text-[15px] leading-snug text-slate-900 caret-[#2B4ACB] placeholder:text-slate-400 focus:border-[#2B4ACB] focus:bg-white focus:text-slate-900 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500 dark:border-slate-700 dark:bg-[#0D1117] dark:text-[#F0F6FC] dark:caret-[#5C7CFA] dark:placeholder:text-slate-500 dark:focus:border-[#5C7CFA] dark:focus:bg-[#0D1117] dark:focus:text-[#F0F6FC] dark:disabled:bg-slate-900 dark:disabled:text-slate-500"
            />
            {isGenerating ? (
              <button
                type="button"
                onClick={handleStopGenerating}
                aria-label={strings.chat.stopAria}
                className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-2 rounded-2xl bg-rose-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-rose-700"
              >
                <Square className="h-4 w-4 fill-current" />
                <span className="hidden sm:inline">{strings.chat.stopLabel}</span>
              </button>
            ) : (
              <button
                type="submit"
                disabled={!isModelReady || !inputText.trim()}
                aria-label={strings.chat.sendAria}
                className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-2 rounded-2xl bg-[#2B4ACB] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#233DA8] disabled:cursor-not-allowed disabled:opacity-45 dark:bg-[#3B5BDB] dark:hover:bg-[#2B4ACB]"
              >
                <SendHorizontal className="h-4 w-4" />
                <span className="hidden sm:inline">{strings.chat.sendLabel}</span>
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
        strings={strings}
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
          showNotice('info', strings.notices.autoSaveDisconnected);
        }}
        onSaveFormat={(format) => void handleSaveFormat(format)}
        messageCount={messages.length}
        strings={strings}
      />
    </div>
  );
}
