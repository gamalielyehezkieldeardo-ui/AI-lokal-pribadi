import {
  env,
  InterruptableStoppingCriteria,
  LogLevel,
  pipeline,
  TextStreamer,
  type TextGenerationPipeline,
} from '@huggingface/transformers';
import { getAppStrings, type AppStrings, type DeviceLanguage } from '../i18n/translations';
import {
  AI_ENGINES,
  QWEN3_WASM_MODEL_ID,
  type AiEngineId,
  type ChatMessage,
  type ModelRuntimeState,
} from '../types/chat';
import type {
  WorkerInboundMessage,
  WorkerOutboundMessage,
  WorkerProgressInfo,
} from '../workers/localAiWorker';

const QWEN3_CACHED_FLAG_KEY = 'local_ai_qwen3_06b_wasm_q8_cached_v1';
const MAX_TOKENS_THINKING_ON = 2048;
const MAX_TOKENS_THINKING_OFF = 1024;

// Configure Transformers.js for browser WASM execution & offline weight caching
env.allowLocalModels = false;
env.useBrowserCache = true;
env.logLevel = LogLevel.ERROR;

interface NavigatorWithMemory {
  deviceMemory?: number;
}

export interface QwenChatTurn {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ParsedThinkingOutput {
  thinkingContent: string;
  answerContent: string;
  isThinkingPhase: boolean;
}

let workerInstance: Worker | null = null;
let workerUnavailable = false;
let workerModelLoaded = false;

let fallbackGeneratorInstance: TextGenerationPipeline | null = null;
let loadPromise: Promise<AiEngineId> | null = null;

function createRequestId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function getOrCreateWorker(): Worker | null {
  if (workerUnavailable || typeof Worker === 'undefined') {
    return null;
  }
  if (workerInstance) {
    return workerInstance;
  }
  try {
    workerInstance = new Worker(new URL('../workers/localAiWorker.ts', import.meta.url), {
      type: 'module',
    });
    return workerInstance;
  } catch {
    workerUnavailable = true;
    return null;
  }
}

export function formatMegabytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function getDeviceMemoryInfo(): {
  deviceMemoryGb: number | null;
  isLowMemory: boolean;
} {
  if (typeof navigator === 'undefined') {
    return { deviceMemoryGb: null, isLowMemory: false };
  }
  const nav = navigator as Navigator & NavigatorWithMemory;
  if (typeof nav.deviceMemory === 'number' && Number.isFinite(nav.deviceMemory)) {
    return {
      deviceMemoryGb: nav.deviceMemory,
      isLowMemory: nav.deviceMemory < 4,
    };
  }
  return { deviceMemoryGb: null, isLowMemory: false };
}

function setCachedFlag(cached: boolean): void {
  try {
    if (cached) {
      localStorage.setItem(QWEN3_CACHED_FLAG_KEY, '1');
    } else {
      localStorage.removeItem(QWEN3_CACHED_FLAG_KEY);
    }
  } catch {
    // Ignore storage error
  }
}

export function hasCachedFlag(): boolean {
  try {
    return localStorage.getItem(QWEN3_CACHED_FLAG_KEY) === '1';
  } catch {
    return false;
  }
}

export async function isModelCachedOffline(): Promise<boolean> {
  const meta = AI_ENGINES['qwen-3-0.6b-wasm'];
  try {
    if (typeof caches !== 'undefined') {
      const cacheKey = env.cacheKey || 'transformers-cache';
      const cache = await caches.open(cacheKey);
      const keys = await cache.keys();
      // Remove any previously cached Qwen3-0.6B-ONNX-OPT entries that fail WASM GatherBlockQuantized
      for (const req of keys) {
        if (req.url.includes('Qwen3-0.6B-ONNX-OPT')) {
          void cache.delete(req);
        }
      }
      const hasOnnx = keys.some(
        (req) =>
          req.url.includes(meta.cacheSlug) &&
          req.url.includes('model_quantized.onnx')
      );
      setCachedFlag(hasOnnx);
      return hasOnnx;
    }
  } catch {
    // Fallback to localStorage flag
  }
  return hasCachedFlag();
}

export function isModelLoaded(): boolean {
  return workerModelLoaded || Boolean(fallbackGeneratorInstance);
}

function handleProgressEvent(
  info: WorkerProgressInfo,
  cachedBefore: boolean,
  approxBytes: number,
  fileProgressMap: Map<string, { loaded: number; total: number }>,
  onStateChange: (state: ModelRuntimeState) => void,
  strings: AppStrings
): void {
  if (info.status === 'progress_total') {
    const loaded = info.loaded ?? 0;
    const total = info.total ?? 0;
    const safeTotal = total > 0 ? total : approxBytes;
    const pct = Math.min(99, Math.max(0, Math.round(info.progress ?? 0)));
    const isFinishing = loaded >= safeTotal && safeTotal > 0;
    onStateChange({
      status: isFinishing ? 'loading' : cachedBefore ? 'loading' : 'downloading',
      progress: isFinishing ? 99 : pct,
      loadedBytes: loaded,
      totalBytes: safeTotal,
      statusText: isFinishing
        ? strings.activation.initializingRuntime
        : cachedBefore
        ? strings.activation.loadingFromCache(pct)
        : strings.activation.downloadingModel(
            pct,
            formatMegabytes(loaded),
            formatMegabytes(safeTotal)
          ),
      cachedOffline: cachedBefore || isFinishing,
    });
    return;
  }

  if (info.status === 'progress' && info.file) {
    const loaded = info.loaded ?? 0;
    const total = info.total ?? 0;
    fileProgressMap.set(info.file, {
      loaded,
      total: total > 0 ? total : 0,
    });
    let loadedSum = 0;
    let totalSum = 0;
    for (const entry of fileProgressMap.values()) {
      loadedSum += entry.loaded;
      totalSum += entry.total;
    }
    const safeTotal = totalSum > 0 ? totalSum : approxBytes;
    const pct = Math.min(99, Math.max(0, Math.round((loadedSum / safeTotal) * 100)));
    onStateChange({
      status: cachedBefore ? 'loading' : 'downloading',
      progress: pct,
      loadedBytes: loadedSum,
      totalBytes: safeTotal,
      statusText: cachedBefore
        ? strings.activation.loadingFromCache(pct)
        : strings.activation.downloadingFile(info.file, pct),
      cachedOffline: cachedBefore,
    });
  } else if (info.status === 'ready') {
    onStateChange({
      status: 'loading',
      progress: 99,
      loadedBytes: approxBytes,
      totalBytes: approxBytes,
      statusText: strings.activation.preparingPipeline,
      cachedOffline: true,
    });
  }
}

async function loadModelInWorker(
  worker: Worker,
  cachedBefore: boolean,
  approxBytes: number,
  fileProgressMap: Map<string, { loaded: number; total: number }>,
  onStateChange: (state: ModelRuntimeState) => void,
  strings: AppStrings
): Promise<void> {
  const requestId = createRequestId('load');

  await new Promise<void>((resolve, reject) => {
    const onMessage = (event: MessageEvent<WorkerOutboundMessage>) => {
      const msg = event.data;
      if (!msg || msg.requestId !== requestId) return;

      if (msg.type === 'load_progress') {
        handleProgressEvent(
          msg.info,
          cachedBefore,
          approxBytes,
          fileProgressMap,
          onStateChange,
          strings
        );
      } else if (msg.type === 'load_done') {
        cleanup();
        workerModelLoaded = true;
        resolve();
      } else if (msg.type === 'load_error') {
        cleanup();
        reject(new Error(msg.error || 'Failed to load model in worker'));
      }
    };

    const onError = (err: ErrorEvent) => {
      cleanup();
      reject(new Error(err.message || 'Worker load error'));
    };

    const cleanup = () => {
      worker.removeEventListener('message', onMessage);
      worker.removeEventListener('error', onError);
    };

    worker.addEventListener('message', onMessage);
    worker.addEventListener('error', onError);
    const payload: WorkerInboundMessage = {
      type: 'load',
      requestId,
      modelId: QWEN3_WASM_MODEL_ID,
    };
    worker.postMessage(payload);
  });
}

export async function loadQwenModel(
  onStateChange: (state: ModelRuntimeState) => void,
  strings: AppStrings = getAppStrings()
): Promise<AiEngineId> {
  if (loadPromise) {
    return loadPromise;
  }

  const engineId: AiEngineId = 'qwen-3-0.6b-wasm';
  const meta = AI_ENGINES[engineId];

  loadPromise = (async (): Promise<AiEngineId> => {
    if (isModelLoaded()) {
      onStateChange({
        status: 'ready',
        progress: 100,
        loadedBytes: meta.approxBytes,
        totalBytes: meta.approxBytes,
        statusText: strings.activation.readyOffline,
        cachedOffline: true,
      });
      return engineId;
    }

    const cachedBefore = await isModelCachedOffline();
    onStateChange({
      status: cachedBefore ? 'loading' : 'downloading',
      progress: cachedBefore ? 90 : 0,
      loadedBytes: 0,
      totalBytes: meta.approxBytes,
      statusText: cachedBefore
        ? strings.activation.loadingFromCache()
        : strings.activation.downloadingModel(0, '0 MB', meta.approxSizeLabel),
      cachedOffline: cachedBefore,
    });

    const fileProgressMap = new Map<string, { loaded: number; total: number }>();

    try {
      const worker = getOrCreateWorker();
      if (worker) {
        try {
          await loadModelInWorker(
            worker,
            cachedBefore,
            meta.approxBytes,
            fileProgressMap,
            onStateChange,
            strings
          );
        } catch (workerErr) {
          // If the worker itself could not initialize (e.g., strict CSP), fall back to main-thread WASM
          if (!workerModelLoaded && !fallbackGeneratorInstance) {
            workerUnavailable = true;
            workerInstance?.terminate();
            workerInstance = null;
            fallbackGeneratorInstance = await pipeline('text-generation', QWEN3_WASM_MODEL_ID, {
              device: 'wasm',
              dtype: 'q8',
              progress_callback: (info) =>
                handleProgressEvent(
                  {
                    status: String(info.status ?? ''),
                    file: 'file' in info && typeof info.file === 'string' ? info.file : undefined,
                    progress:
                      'progress' in info && typeof info.progress === 'number'
                        ? info.progress
                        : undefined,
                    loaded:
                      'loaded' in info && typeof info.loaded === 'number' ? info.loaded : undefined,
                    total:
                      'total' in info && typeof info.total === 'number' ? info.total : undefined,
                  },
                  cachedBefore,
                  meta.approxBytes,
                  fileProgressMap,
                  onStateChange,
                  strings
                ),
            });
          } else {
            throw workerErr;
          }
        }
      } else {
        fallbackGeneratorInstance = await pipeline('text-generation', QWEN3_WASM_MODEL_ID, {
          device: 'wasm',
          dtype: 'q8',
          progress_callback: (info) =>
            handleProgressEvent(
              {
                status: String(info.status ?? ''),
                file: 'file' in info && typeof info.file === 'string' ? info.file : undefined,
                progress:
                  'progress' in info && typeof info.progress === 'number'
                    ? info.progress
                    : undefined,
                loaded:
                  'loaded' in info && typeof info.loaded === 'number' ? info.loaded : undefined,
                total: 'total' in info && typeof info.total === 'number' ? info.total : undefined,
              },
              cachedBefore,
              meta.approxBytes,
              fileProgressMap,
              onStateChange,
              strings
            ),
        });
      }

      setCachedFlag(true);
      onStateChange({
        status: 'ready',
        progress: 100,
        loadedBytes: meta.approxBytes,
        totalBytes: meta.approxBytes,
        statusText: strings.activation.readyOffline,
        cachedOffline: true,
      });
      return engineId;
    } catch (err) {
      const rawMessage = err instanceof Error ? err.message : String(err);
      const isOfflineErr = typeof navigator !== 'undefined' && !navigator.onLine;
      const friendlyError = isOfflineErr
        ? strings.activation.offlineNotCachedError(meta.approxSizeLabel)
        : strings.activation.failedWithMessage(rawMessage);

      onStateChange({
        status: 'error',
        progress: 0,
        loadedBytes: 0,
        totalBytes: 0,
        statusText: strings.activation.failedToLoad,
        cachedOffline: await isModelCachedOffline().catch(() => false),
        errorMessage: friendlyError,
      });
      throw new Error(friendlyError);
    }
  })();

  try {
    return await loadPromise;
  } finally {
    loadPromise = null;
  }
}

function sanitizeQwenRawText(rawText: string): string {
  return rawText
    .replace(/<\|im_end\|>[\s\S]*$/i, '')
    .replace(/<\|endoftext\|>[\s\S]*$/i, '')
    .replace(/^<\|im_start\|>assistant\s*/i, '');
}

function stripTrailingPartialTag(text: string): string {
  // Prevent incomplete `<think` or `</think` tag fragments from flickering during streaming
  return text.replace(/<\/?t(?:h(?:i(?:n(?:k)?)?)?)?$/i, '');
}

export function splitThinkingAndAnswer(
  rawText: string,
  thinkingEnabled: boolean
): ParsedThinkingOutput {
  const sanitized = sanitizeQwenRawText(rawText);

  if (!thinkingEnabled) {
    const cleaned = sanitized
      .replace(/<think>[\s\S]*?<\/think>/gi, '')
      .replace(/<think>[\s\S]*$/gi, '')
      .replace(/<\/?think>/gi, '')
      .trimStart();
    return {
      thinkingContent: '',
      answerContent: stripTrailingPartialTag(cleaned),
      isThinkingPhase: false,
    };
  }

  const lower = sanitized.toLowerCase();
  const openIdx = lower.indexOf('<think>');
  const closeIdx = lower.indexOf('</think>');

  if (closeIdx !== -1) {
    const startAfterOpen = openIdx !== -1 && openIdx < closeIdx ? openIdx + '<think>'.length : 0;
    const thinkingContent = sanitized.slice(startAfterOpen, closeIdx).trim();
    const rawAnswer = sanitized.slice(closeIdx + '</think>'.length).trimStart();
    return {
      thinkingContent,
      answerContent: stripTrailingPartialTag(rawAnswer),
      isThinkingPhase: false,
    };
  }

  if (openIdx !== -1) {
    const rawThought = sanitized.slice(openIdx + '<think>'.length).trimStart();
    return {
      thinkingContent: stripTrailingPartialTag(rawThought),
      answerContent: '',
      isThinkingPhase: true,
    };
  }

  // If the very beginning is just `<` / `<thi`, stay in thinking phase cleanly without flashing raw tag
  if (/^\s*<\/?t(?:h(?:i(?:n(?:k)?)?)?)?$/i.test(sanitized)) {
    return {
      thinkingContent: '',
      answerContent: '',
      isThinkingPhase: true,
    };
  }

  return {
    thinkingContent: '',
    answerContent: stripTrailingPartialTag(sanitized.trimStart()),
    isThinkingPhase: false,
  };
}

function detectConsecutiveRepetitionLoop(
  text: string,
  isThinkingPhase: boolean
): {
  looped: boolean;
  trimmed: string;
} {
  if (text.length < 80) {
    return { looped: false, trimmed: text };
  }

  // Check for 3+ consecutive repetitions of any trailing phrase (8..110 chars)
  const tailRepeatMatch = text.match(/([\s\S]{8,110}?)\1{2,}$/);
  if (tailRepeatMatch && typeof tailRepeatMatch.index === 'number') {
    const firstUnitEnd = tailRepeatMatch.index + tailRepeatMatch[1].length;
    const candidate = text.slice(0, firstUnitEnd).trimEnd();
    if (candidate.length > 0) {
      return { looped: true, trimmed: candidate };
    }
  }

  // Check for 3+ identical consecutive non-empty lines
  const lines = text.split('\n').map((l) => l.trimEnd());
  if (lines.length >= 3) {
    const l1 = lines[lines.length - 1].trim();
    const l2 = lines[lines.length - 2].trim();
    const l3 = lines[lines.length - 3].trim();
    if (l1.length >= 12 && l1 === l2 && l2 === l3) {
      const candidate = lines.slice(0, -2).join('\n').trimEnd();
      if (candidate.length > 0) {
        return { looped: true, trimmed: candidate };
      }
    }
  }

  // In final answer only (never inside <think>), stop if 3+ consecutive identical sentences appear
  if (!isThinkingPhase) {
    const sentences = text
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (sentences.length >= 3) {
      const s1 = sentences[sentences.length - 1].toLowerCase().replace(/\s+/g, ' ');
      const s2 = sentences[sentences.length - 2].toLowerCase().replace(/\s+/g, ' ');
      const s3 = sentences[sentences.length - 3].toLowerCase().replace(/\s+/g, ' ');
      if (s1.length >= 20 && s1 === s2 && s2 === s3) {
        return {
          looped: true,
          trimmed: sentences.slice(0, -2).join(' ').trimEnd(),
        };
      }
    }
  }

  return { looped: false, trimmed: text };
}

export function buildQwenChatMessages(
  prompt: string,
  history: ChatMessage[],
  language: DeviceLanguage
): QwenChatTurn[] {
  const systemMessage: QwenChatTurn = {
    role: 'system',
    content:
      language === 'id'
        ? 'Anda adalah asisten AI lokal yang membantu, akurat, dan ringkas. Jawablah dalam bahasa yang sama dengan pertanyaan pengguna tanpa mengulang kalimat.'
        : 'You are a helpful, accurate, and concise local AI assistant. Reply in the same language as the user prompt without repeating sentences.',
  };

  const recentHistory = history
    .filter((m) => {
      const trimmed = m.content.trim();
      return (
        trimmed.length > 0 &&
        trimmed !== '_(Stopped by user)_' &&
        trimmed !== '_(Dihentikan oleh pengguna)_' &&
        !trimmed.startsWith('Unable to process message right now:') &&
        !trimmed.startsWith('Tidak dapat memproses pesan saat ini:') &&
        !trimmed.startsWith('Failed to generate response:')
      );
    })
    .slice(-4);

  const alternating: QwenChatTurn[] = [];
  for (const msg of recentHistory) {
    const role: 'user' | 'assistant' = msg.role === 'assistant' ? 'assistant' : 'user';
    const cleanContent = msg.content.trim();
    if (alternating.length === 0 && role === 'assistant') {
      continue;
    }
    const prev = alternating[alternating.length - 1];
    if (prev && prev.role === role) {
      prev.content = `${prev.content}\n\n${cleanContent}`;
    } else {
      alternating.push({ role, content: cleanContent });
    }
  }

  const trimmedPrompt = prompt.trim();
  const lastTurn = alternating[alternating.length - 1];
  if (lastTurn && lastTurn.role === 'user') {
    lastTurn.content = `${lastTurn.content}\n\n${trimmedPrompt}`;
  } else {
    alternating.push({ role: 'user', content: trimmedPrompt });
  }

  return [systemMessage, ...alternating];
}

export async function streamQwenReply(options: {
  prompt: string;
  history: ChatMessage[];
  enableThinking: boolean;
  language: DeviceLanguage;
  strings: AppStrings;
  onUpdate: (update: ParsedThinkingOutput) => void;
  abortSignal?: AbortSignal;
}): Promise<{
  text: string;
  thinkingContent?: string;
  engineLabel: string;
  durationMs: number;
}> {
  const start = performance.now();
  const meta = AI_ENGINES['qwen-3-0.6b-wasm'];

  if (!isModelLoaded()) {
    throw new Error(options.strings.chat.notActiveError(meta.approxSizeLabel));
  }

  const messages = buildQwenChatMessages(options.prompt, options.history, options.language);
  const maxNewTokens = options.enableThinking ? MAX_TOKENS_THINKING_ON : MAX_TOKENS_THINKING_OFF;

  let loopDetected = false;
  let userAborted = false;
  let accumulatedRaw = '';
  let latestParsed: ParsedThinkingOutput = {
    thinkingContent: '',
    answerContent: '',
    isThinkingPhase: options.enableThinking,
  };

  if (options.abortSignal?.aborted) {
    const abortErr = new Error('Aborted');
    abortErr.name = 'AbortError';
    throw abortErr;
  }

  const handlePiece = (piece: string, interruptFn: () => void) => {
    if (loopDetected || userAborted || !piece) return;
    accumulatedRaw += piece;
    const parsed = splitThinkingAndAnswer(accumulatedRaw, options.enableThinking);

    if (!parsed.isThinkingPhase && parsed.answerContent.length > 0) {
      const loopCheck = detectConsecutiveRepetitionLoop(parsed.answerContent, false);
      if (loopCheck.looped) {
        loopDetected = true;
        latestParsed = {
          ...parsed,
          answerContent: loopCheck.trimmed,
        };
        options.onUpdate(latestParsed);
        interruptFn();
        return;
      }
    } else if (parsed.isThinkingPhase && parsed.thinkingContent.length > 0) {
      const thinkLoop = detectConsecutiveRepetitionLoop(parsed.thinkingContent, true);
      if (thinkLoop.looped) {
        loopDetected = true;
        latestParsed = {
          thinkingContent: thinkLoop.trimmed,
          answerContent: '',
          isThinkingPhase: false,
        };
        options.onUpdate(latestParsed);
        interruptFn();
        return;
      }
    }

    latestParsed = parsed;
    options.onUpdate(parsed);
  };

  let extractedRaw = '';

  if (workerModelLoaded && workerInstance) {
    const worker = workerInstance;
    const requestId = createRequestId('gen');

    const sendInterrupt = () => {
      const interruptMsg: WorkerInboundMessage = { type: 'interrupt', requestId };
      worker.postMessage(interruptMsg);
    };

    const onExternalAbort = () => {
      userAborted = true;
      sendInterrupt();
    };

    options.abortSignal?.addEventListener('abort', onExternalAbort, { once: true });

    try {
      extractedRaw = await new Promise<string>((resolve, reject) => {
        const onMessage = (event: MessageEvent<WorkerOutboundMessage>) => {
          const msg = event.data;
          if (!msg || msg.requestId !== requestId) return;

          if (msg.type === 'stream_piece') {
            handlePiece(msg.piece, sendInterrupt);
          } else if (msg.type === 'generate_done') {
            cleanup();
            if (userAborted || (msg.aborted && !loopDetected)) {
              const abortErr = new Error('Aborted');
              abortErr.name = 'AbortError';
              reject(abortErr);
            } else {
              resolve(msg.extractedRaw || '');
            }
          } else if (msg.type === 'generate_error') {
            cleanup();
            if (userAborted || (msg.aborted && !loopDetected)) {
              const abortErr = new Error('Aborted');
              abortErr.name = 'AbortError';
              reject(abortErr);
            } else {
              reject(new Error(msg.error || options.strings.chat.genericError));
            }
          }
        };

        const onError = (err: ErrorEvent) => {
          cleanup();
          reject(new Error(err.message || options.strings.chat.genericError));
        };

        const cleanup = () => {
          worker.removeEventListener('message', onMessage);
          worker.removeEventListener('error', onError);
        };

        worker.addEventListener('message', onMessage);
        worker.addEventListener('error', onError);

        const generateMsg: WorkerInboundMessage = {
          type: 'generate',
          requestId,
          messages,
          enableThinking: options.enableThinking,
          maxNewTokens,
        };
        worker.postMessage(generateMsg);
      });
    } finally {
      options.abortSignal?.removeEventListener('abort', onExternalAbort);
    }
  } else if (fallbackGeneratorInstance) {
    const generator = fallbackGeneratorInstance;
    const stoppingCriteria = new InterruptableStoppingCriteria();

    const onExternalAbort = () => {
      userAborted = true;
      stoppingCriteria.interrupt();
    };

    options.abortSignal?.addEventListener('abort', onExternalAbort, { once: true });

    const streamer = new TextStreamer(generator.tokenizer, {
      skip_prompt: true,
      skip_special_tokens: true,
      callback_function: (piece: string) => {
        handlePiece(piece, () => stoppingCriteria.interrupt());
      },
    });

    try {
      const output = await generator(messages, {
        max_new_tokens: maxNewTokens,
        do_sample: true,
        temperature: options.enableThinking ? 0.6 : 0.7,
        top_k: 20,
        top_p: options.enableThinking ? 0.95 : 0.8,
        repetition_penalty: options.enableThinking ? 1.1 : 1.15,
        tokenizer_encode_kwargs: {
          enable_thinking: options.enableThinking,
        },
        streamer,
        stopping_criteria: [stoppingCriteria],
      });

      if (userAborted) {
        const abortErr = new Error('Aborted');
        abortErr.name = 'AbortError';
        throw abortErr;
      }

      const firstItem = Array.isArray(output) ? output[0] : undefined;
      if (firstItem && Array.isArray(firstItem.generated_text)) {
        const lastMsg = firstItem.generated_text[firstItem.generated_text.length - 1];
        if (lastMsg && typeof lastMsg.content === 'string') {
          extractedRaw = lastMsg.content;
        }
      }
    } finally {
      options.abortSignal?.removeEventListener('abort', onExternalAbort);
    }
  } else {
    throw new Error(options.strings.chat.notActiveError(meta.approxSizeLabel));
  }

  const finalParsed = loopDetected
    ? latestParsed
    : splitThinkingAndAnswer(accumulatedRaw || extractedRaw, options.enableThinking);

  const finalAnswer = finalParsed.answerContent.trim() || finalParsed.thinkingContent.trim();
  const finalThinking =
    finalParsed.answerContent.trim() && finalParsed.thinkingContent.trim()
      ? finalParsed.thinkingContent.trim()
      : undefined;

  if (!finalAnswer) {
    throw new Error(options.strings.chat.emptyOutputError);
  }

  return {
    text: finalAnswer,
    thinkingContent: finalThinking,
    engineLabel: meta.name,
    durationMs: Math.round(performance.now() - start),
  };
}
