import {
  env,
  InterruptableStoppingCriteria,
  LogLevel,
  pipeline,
  TextStreamer,
  type Text2TextGenerationPipeline,
} from '@huggingface/transformers';
import {
  AI_ENGINES,
  type AiEngineId,
  type ChatMessage,
  type ModelRuntimeState,
} from '../types/chat';

const CACHED_FLAG_KEYS: Record<AiEngineId, string> = {
  'lamini-flan-t5': 'local_ai_lamini_flan_t5_cached_v1',
  'flan-t5-small': 'local_ai_flan_t5_small_cached_v1',
};

// Configure Transformers.js for local browser cache & offline inference
env.allowLocalModels = false;
env.useBrowserCache = true;
env.logLevel = LogLevel.ERROR;

interface NavigatorWithMemory {
  deviceMemory?: number;
}

const pipelineCache = new Map<AiEngineId, Text2TextGenerationPipeline>();
const activeLoadPromises = new Map<AiEngineId, Promise<AiEngineId>>();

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

function setCachedFlag(engineId: AiEngineId, cached: boolean): void {
  const key = CACHED_FLAG_KEYS[engineId];
  try {
    if (cached) {
      localStorage.setItem(key, '1');
    } else {
      localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage error
  }
}

export function hasCachedFlag(engineId: AiEngineId): boolean {
  try {
    return localStorage.getItem(CACHED_FLAG_KEYS[engineId]) === '1';
  } catch {
    return false;
  }
}

export async function isModelCachedOffline(engineId: AiEngineId): Promise<boolean> {
  const meta = AI_ENGINES[engineId];
  try {
    if (typeof caches !== 'undefined') {
      const cacheKey = env.cacheKey || 'transformers-cache';
      const cache = await caches.open(cacheKey);
      const keys = await cache.keys();
      const hasEncoder = keys.some(
        (req) => req.url.includes(meta.cacheSlug) && req.url.includes('encoder_model')
      );
      const hasDecoder = keys.some(
        (req) => req.url.includes(meta.cacheSlug) && req.url.includes('decoder_model')
      );
      const hasWeights = hasEncoder && hasDecoder;
      setCachedFlag(engineId, hasWeights);
      return hasWeights;
    }
  } catch {
    // Fallback to localStorage flag
  }
  return hasCachedFlag(engineId);
}

export function isModelLoaded(engineId: AiEngineId): boolean {
  return pipelineCache.has(engineId);
}

export async function loadT5Model(
  engineId: AiEngineId,
  onStateChange: (state: ModelRuntimeState) => void
): Promise<AiEngineId> {
  const existingPromise = activeLoadPromises.get(engineId);
  if (existingPromise) {
    return existingPromise;
  }

  const meta = AI_ENGINES[engineId];

  const promise = (async (): Promise<AiEngineId> => {
    if (pipelineCache.has(engineId)) {
      onStateChange({
        status: 'ready',
        progress: 100,
        loadedBytes: meta.approxBytes,
        totalBytes: meta.approxBytes,
        statusText: `${meta.name} Ready Offline`,
        cachedOffline: true,
      });
      return engineId;
    }

    const cachedBefore = await isModelCachedOffline(engineId);
    onStateChange({
      status: cachedBefore ? 'loading' : 'downloading',
      progress: cachedBefore ? 90 : 0,
      loadedBytes: 0,
      totalBytes: meta.approxBytes,
      statusText: cachedBefore
        ? `Loading ${meta.name} from browser cache...`
        : `Downloading ${meta.name} (${meta.approxSizeLabel})...`,
      cachedOffline: cachedBefore,
    });

    const fileProgressMap = new Map<string, { loaded: number; total: number }>();

    try {
      const loadedPipeline = await pipeline('text2text-generation', meta.modelRef, {
        dtype: 'q8',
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
                ? `Initializing ${meta.name} runtime...`
                : cachedBefore
                ? `Loading from browser cache (${pct}%)...`
                : `Downloading ${meta.name}: ${pct}% (${formatMegabytes(info.loaded)} / ${formatMegabytes(safeTotal)})`,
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
                ? `Loading from browser cache (${pct}%)...`
                : `Downloading ${info.file}: ${pct}%`,
              cachedOffline: cachedBefore,
            });
          } else if (info.status === 'ready') {
            onStateChange({
              status: 'loading',
              progress: 99,
              loadedBytes: meta.approxBytes,
              totalBytes: meta.approxBytes,
              statusText: `Preparing ${meta.name} pipeline...`,
              cachedOffline: true,
            });
          }
        },
      });

      pipelineCache.set(engineId, loadedPipeline);
      setCachedFlag(engineId, true);
      onStateChange({
        status: 'ready',
        progress: 100,
        loadedBytes: meta.approxBytes,
        totalBytes: meta.approxBytes,
        statusText: `${meta.name} Ready Offline`,
        cachedOffline: true,
      });
      return engineId;
    } catch (err) {
      const rawMessage = err instanceof Error ? err.message : String(err);
      const isOfflineErr = typeof navigator !== 'undefined' && !navigator.onLine;
      const friendlyError = isOfflineErr
        ? `Your device is offline and ${meta.name} model files are not yet cached in this browser. Connect to the internet once to download (${meta.approxSizeLabel}).`
        : `Failed to load ${meta.name}: ${rawMessage}`;

      onStateChange({
        status: 'error',
        progress: 0,
        loadedBytes: 0,
        totalBytes: 0,
        statusText: 'Failed to Load Model',
        cachedOffline: await isModelCachedOffline(engineId).catch(() => false),
        errorMessage: friendlyError,
      });
      throw new Error(friendlyError);
    }
  })();

  activeLoadPromises.set(engineId, promise);
  try {
    return await promise;
  } finally {
    activeLoadPromises.delete(engineId);
  }
}

function sanitizeT5Output(rawText: string): string {
  return rawText
    .replace(/<pad>/gi, '')
    .replace(/<\/s>/gi, '')
    .replace(/<unk>/gi, '')
    .trimStart();
}

function detectAndTrimRepetitionLoop(text: string): {
  looped: boolean;
  trimmed: string;
} {
  if (text.length < 48) {
    return { looped: false, trimmed: text };
  }

  const tailRepeatMatch = text.match(/([\s\S]{6,80}?)\1{2,}$/);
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
    if (lastLine.length >= 8 && lastLine === prevLine) {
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
      if (norm.length >= 16 && seen.has(norm)) {
        return { looped: true, trimmed: kept.join(' ').trimEnd() };
      }
      seen.add(norm);
      kept.push(s);
    }
  }

  return { looped: false, trimmed: text };
}

export function buildT5Prompt(prompt: string, history: ChatMessage[]): string {
  const cleanPrompt = prompt.trim();
  const validHistory = history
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

  if (validHistory.length === 0) {
    return cleanPrompt;
  }

  const contextLines = validHistory.map((m) => {
    const speaker = m.role === 'user' ? 'User' : 'Assistant';
    const compactContent = m.content.trim().slice(0, 220);
    return `${speaker}: ${compactContent}`;
  });

  return `Conversation context:\n${contextLines.join('\n')}\n\nUser: ${cleanPrompt}\nAssistant:`;
}

export async function streamT5Reply(options: {
  engineId: AiEngineId;
  prompt: string;
  history: ChatMessage[];
  onToken: (partialText: string) => void;
  abortSignal?: AbortSignal;
}): Promise<{ text: string; engineLabel: string; durationMs: number }> {
  const start = performance.now();
  const meta = AI_ENGINES[options.engineId];
  const generator = pipelineCache.get(options.engineId);

  if (!generator) {
    throw new Error(
      `${meta.name} is not active yet. Click "Download & Activate ${meta.name} (${meta.approxSizeLabel})" first.`
    );
  }

  const inputPrompt = buildT5Prompt(options.prompt, options.history);
  const stoppingCriteria = new InterruptableStoppingCriteria();
  let loopDetected = false;
  let userAborted = false;
  let accumulatedRaw = '';
  let latestClean = '';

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

  const streamer = new TextStreamer(generator.tokenizer, {
    skip_prompt: true,
    skip_special_tokens: true,
    callback_function: (piece: string) => {
      if (loopDetected || userAborted || !piece) return;
      accumulatedRaw += piece;
      const cleaned = sanitizeT5Output(accumulatedRaw);
      const loopCheck = detectAndTrimRepetitionLoop(cleaned);
      if (loopCheck.looped) {
        loopDetected = true;
        latestClean = loopCheck.trimmed;
        options.onToken(latestClean);
        stoppingCriteria.interrupt();
        return;
      }
      latestClean = cleaned;
      options.onToken(cleaned);
    },
  });

  try {
    const output = await generator(inputPrompt, {
      max_new_tokens: 200,
      do_sample: true,
      temperature: 0.6,
      top_k: 40,
      top_p: 0.9,
      repetition_penalty: 1.2,
      no_repeat_ngram_size: 4,
      streamer,
      stopping_criteria: [stoppingCriteria],
    });

    if (userAborted) {
      const abortErr = new Error('Aborted');
      abortErr.name = 'AbortError';
      throw abortErr;
    }

    const firstItem = Array.isArray(output) ? output[0] : undefined;
    const extracted =
      firstItem && typeof firstItem.generated_text === 'string'
        ? sanitizeT5Output(firstItem.generated_text)
        : '';

    const finalText = (
      loopDetected
        ? latestClean
        : extracted.trim() || sanitizeT5Output(accumulatedRaw).trim()
    ).trim();

    if (!finalText) {
      throw new Error('The model did not produce any output. Please try rephrasing your question.');
    }

    return {
      text: finalText,
      engineLabel: meta.name,
      durationMs: Math.round(performance.now() - start),
    };
  } finally {
    options.abortSignal?.removeEventListener('abort', onExternalAbort);
  }
}
