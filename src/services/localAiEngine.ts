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

const QWEN3_CACHED_FLAG_KEY = 'local_ai_qwen3_06b_wasm_cached_v1';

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

let generatorInstance: TextGenerationPipeline | null = null;
let loadPromise: Promise<AiEngineId> | null = null;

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
      const hasOnnx = keys.some(
        (req) =>
          req.url.includes(meta.cacheSlug) &&
          req.url.includes('model_q4') &&
          (req.url.includes('.onnx_data') || req.url.includes('.onnx'))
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
  return Boolean(generatorInstance);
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
    if (generatorInstance) {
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
      const loadedPipeline = await pipeline('text-generation', QWEN3_WASM_MODEL_ID, {
        device: 'wasm',
        dtype: 'q4',
        progress_callback: (info) => {
          if (info.status === 'progress_total') {
            const safeTotal = info.total > 0 ? info.total : meta.approxBytes;
            const pct = Math.min(99, Math.max(0, Math.round(info.progress)));
            const isFinishing = info.loaded >= safeTotal && safeTotal > 0;
            onStateChange({
              status: isFinishing ? 'loading' : cachedBefore ? 'loading' : 'downloading',
              progress: isFinishing ? 99 : pct,
              loadedBytes: info.loaded,
              totalBytes: safeTotal,
              statusText: isFinishing
                ? strings.activation.initializingRuntime
                : cachedBefore
                ? strings.activation.loadingFromCache(pct)
                : strings.activation.downloadingModel(
                    pct,
                    formatMegabytes(info.loaded),
                    formatMegabytes(safeTotal)
                  ),
              cachedOffline: cachedBefore || isFinishing,
            });
            return;
          }

          if (info.status === 'progress' && info.file) {
            fileProgressMap.set(info.file, {
              loaded: info.loaded,
              total: info.total > 0 ? info.total : 0,
            });
            let loadedSum = 0;
            let totalSum = 0;
            for (const entry of fileProgressMap.values()) {
              loadedSum += entry.loaded;
              totalSum += entry.total;
            }
            const safeTotal = totalSum > 0 ? totalSum : meta.approxBytes;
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
              loadedBytes: meta.approxBytes,
              totalBytes: meta.approxBytes,
              statusText: strings.activation.preparingPipeline,
              cachedOffline: true,
            });
          }
        },
      });

      generatorInstance = loadedPipeline;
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

export function splitThinkingAndAnswer(
  rawText: string,
  thinkingEnabled: boolean
): ParsedThinkingOutput {
  const sanitized = sanitizeQwenRawText(rawText);

  if (!thinkingEnabled) {
    const cleaned = sanitized
      .replace(/<think>\s*<\/think>/gi, '')
      .replace(/^<\/?think>/gi, '')
      .trimStart();
    return {
      thinkingContent: '',
      answerContent: cleaned,
      isThinkingPhase: false,
    };
  }

  const openIdx = sanitized.indexOf('<think>');
  const closeIdx = sanitized.indexOf('</think>');

  if (closeIdx !== -1) {
    const startAfterOpen = openIdx !== -1 && openIdx < closeIdx ? openIdx + '<think>'.length : 0;
    const thinkingContent = sanitized.slice(startAfterOpen, closeIdx).trim();
    const answerContent = sanitized.slice(closeIdx + '</think>'.length).trimStart();
    return {
      thinkingContent,
      answerContent,
      isThinkingPhase: false,
    };
  }

  if (openIdx !== -1) {
    const thinkingContent = sanitized.slice(openIdx + '<think>'.length).trimStart();
    return {
      thinkingContent,
      answerContent: '',
      isThinkingPhase: true,
    };
  }

  return {
    thinkingContent: '',
    answerContent: sanitized.trimStart(),
    isThinkingPhase: false,
  };
}

function detectAndTrimRepetitionLoop(text: string): {
  looped: boolean;
  trimmed: string;
} {
  if (text.length < 64) {
    return { looped: false, trimmed: text };
  }

  const tailRepeatMatch = text.match(/([\s\S]{8,90}?)\1{2,}$/);
  if (tailRepeatMatch && typeof tailRepeatMatch.index === 'number') {
    const firstUnitEnd = tailRepeatMatch.index + tailRepeatMatch[1].length;
    const candidate = text.slice(0, firstUnitEnd).trimEnd();
    if (candidate.length > 0) {
      return { looped: true, trimmed: candidate };
    }
  }

  const lines = text.split('\n');
  if (lines.length >= 3) {
    const lastLine = lines[lines.length - 1].trim();
    const prevLine = lines[lines.length - 2].trim();
    if (lastLine.length >= 10 && lastLine === prevLine) {
      const candidate = lines.slice(0, -1).join('\n').trimEnd();
      if (candidate.length > 0) {
        return { looped: true, trimmed: candidate };
      }
    }
  }

  const sentences = text
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (sentences.length >= 3) {
    const seen = new Set<string>();
    const kept: string[] = [];
    for (const s of sentences) {
      const norm = s.toLowerCase().replace(/\s+/g, ' ');
      if (norm.length >= 18 && seen.has(norm)) {
        return { looped: true, trimmed: kept.join(' ').trimEnd() };
      }
      seen.add(norm);
      kept.push(s);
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

  if (!generatorInstance) {
    throw new Error(options.strings.chat.notActiveError(meta.approxSizeLabel));
  }

  const messages = buildQwenChatMessages(options.prompt, options.history, options.language);
  const stoppingCriteria = new InterruptableStoppingCriteria();
  let loopDetected = false;
  let userAborted = false;
  let accumulatedRaw = '';
  let latestParsed: ParsedThinkingOutput = {
    thinkingContent: '',
    answerContent: '',
    isThinkingPhase: false,
  };

  const onExternalAbort = () => {
    userAborted = true;
    stoppingCriteria.interrupt();
  };

  if (options.abortSignal) {
    if (options.abortSignal.aborted) {
      onExternalAbort();
      const abortErr = new Error('Aborted');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    options.abortSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const streamer = new TextStreamer(generatorInstance.tokenizer, {
    skip_prompt: true,
    skip_special_tokens: true,
    callback_function: (piece: string) => {
      if (loopDetected || userAborted || !piece) return;
      accumulatedRaw += piece;
      const parsed = splitThinkingAndAnswer(accumulatedRaw, options.enableThinking);

      if (!parsed.isThinkingPhase && parsed.answerContent.length > 0) {
        const loopCheck = detectAndTrimRepetitionLoop(parsed.answerContent);
        if (loopCheck.looped) {
          loopDetected = true;
          latestParsed = {
            ...parsed,
            answerContent: loopCheck.trimmed,
          };
          options.onUpdate(latestParsed);
          stoppingCriteria.interrupt();
          return;
        }
      } else if (parsed.isThinkingPhase && parsed.thinkingContent.length > 0) {
        const thinkLoop = detectAndTrimRepetitionLoop(parsed.thinkingContent);
        if (thinkLoop.looped) {
          loopDetected = true;
          latestParsed = {
            thinkingContent: thinkLoop.trimmed,
            answerContent: '',
            isThinkingPhase: false,
          };
          options.onUpdate(latestParsed);
          stoppingCriteria.interrupt();
          return;
        }
      }

      latestParsed = parsed;
      options.onUpdate(parsed);
    },
  });

  try {
    const output = await generatorInstance(messages, {
      max_new_tokens: options.enableThinking ? 512 : 256,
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

    let extractedRaw = '';
    const firstItem = Array.isArray(output) ? output[0] : undefined;
    if (firstItem && Array.isArray(firstItem.generated_text)) {
      const lastMsg = firstItem.generated_text[firstItem.generated_text.length - 1];
      if (lastMsg && typeof lastMsg.content === 'string') {
        extractedRaw = lastMsg.content;
      }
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
  } finally {
    options.abortSignal?.removeEventListener('abort', onExternalAbort);
  }
}
