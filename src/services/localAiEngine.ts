import {
  env,
  InterruptableStoppingCriteria,
  LogLevel,
  pipeline,
  TextStreamer,
  type TextGenerationPipeline,
} from '@huggingface/transformers';
import {
  AI_ENGINES,
  GEMMA_WASM_MODEL_URL,
  GEMMA_WEBGPU_MODEL_ID,
  type AiEngineId,
  type ChatMessage,
  type GemmaRuntimeState,
  type WebGPUCapabilityInfo,
} from '../types/chat';

const WLLAMA_CDN_BASE = 'https://cdn.jsdelivr.net/npm/@wllama/wllama@4.0.0/esm';
const WLLAMA_INDEX_URL = `${WLLAMA_CDN_BASE}/index.js`;
const WLLAMA_WASM_PATHS = {
  default: `${WLLAMA_CDN_BASE}/wasm/wllama.wasm`,
};

const GEMMA_WEBGPU_CACHED_FLAG_KEY = 'ai_lokal_gemma_270m_webgpu_cached_v1';
const GEMMA_WASM_CACHED_FLAG_KEY = 'ai_lokal_gemma_270m_cached_v1';

// Konfigurasi Transformers.js untuk mode WebGPU browser & cache offline
env.allowLocalModels = false;
env.useBrowserCache = true;
env.logLevel = LogLevel.ERROR;

interface GpuAdapterLike {
  features?: {
    has?: (feature: string) => boolean;
  };
}

interface NavigatorWithGpu {
  gpu?: {
    requestAdapter: (options?: {
      powerPreference?: 'high-performance' | 'low-power';
    }) => Promise<GpuAdapterLike | null>;
  };
  deviceMemory?: number;
}

interface WllamaRawChunk {
  choices?: Array<{
    text?: string;
    delta?: {
      content?: string | null;
    };
    finish_reason?: string | null;
  }>;
}

interface WllamaCachedModelLike {
  url: string;
  size: number;
  validate?: () => string;
}

export interface GemmaChatTurn {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

interface WllamaInstanceLike {
  modelManager?: {
    getModels?: (opts?: { includeInvalid?: boolean }) => Promise<WllamaCachedModelLike[]>;
  };
  isModelLoaded: () => boolean;
  loadModelFromUrl: (
    url: string,
    params?: {
      n_ctx?: number;
      n_gpu_layers?: number;
      useCache?: boolean;
      progressCallback?: (opts: { loaded: number; total: number }) => void;
    }
  ) => Promise<void>;
  createChatCompletion: (options: {
    messages: GemmaChatTurn[];
    stream: true;
    max_tokens?: number;
    temperature?: number;
    temp?: number;
    top_p?: number;
    top_k?: number;
    min_p?: number;
    repeat_penalty?: number;
    penalty_repeat?: number;
    repeat_last_n?: number;
    penalty_last_n?: number;
    presence_penalty?: number;
    penalty_present?: number;
    frequency_penalty?: number;
    penalty_freq?: number;
    dry_multiplier?: number;
    dry_base?: number;
    dry_allowed_length?: number;
    dry_penalty_last_n?: number;
    stop?: string[];
    abortSignal?: AbortSignal;
    onData: (chunk: WllamaRawChunk) => void;
  }) => Promise<void>;
  exit: () => Promise<void>;
}

interface WllamaModuleLike {
  Wllama: new (
    pathConfig: { default: string },
    wllamaConfig?: {
      suppressNativeLog?: boolean;
      allowOffline?: boolean;
    }
  ) => WllamaInstanceLike;
}

let cachedCapability: WebGPUCapabilityInfo | null = null;
let generatorInstance: TextGenerationPipeline | null = null;
let wllamaModulePromise: Promise<WllamaModuleLike> | null = null;
let wllamaInstance: WllamaInstanceLike | null = null;
let loadPromise: Promise<AiEngineId> | null = null;

async function getWllamaModule(): Promise<WllamaModuleLike> {
  if (!wllamaModulePromise) {
    wllamaModulePromise = import(/* @vite-ignore */ WLLAMA_INDEX_URL) as Promise<WllamaModuleLike>;
  }
  return wllamaModulePromise;
}

async function getOrCreateWllama(): Promise<WllamaInstanceLike> {
  if (wllamaInstance) return wllamaInstance;
  const { Wllama } = await getWllamaModule();
  wllamaInstance = new Wllama(WLLAMA_WASM_PATHS, {
    suppressNativeLog: true,
    allowOffline: true,
  });
  return wllamaInstance;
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
  const nav = navigator as Navigator & NavigatorWithGpu;
  if (typeof nav.deviceMemory === 'number' && Number.isFinite(nav.deviceMemory)) {
    return {
      deviceMemoryGb: nav.deviceMemory,
      isLowMemory: nav.deviceMemory < 4,
    };
  }
  return { deviceMemoryGb: null, isLowMemory: false };
}

export async function checkWebGPUSupport(): Promise<WebGPUCapabilityInfo> {
  if (cachedCapability) {
    return cachedCapability;
  }

  if (typeof navigator === 'undefined') {
    cachedCapability = {
      checked: true,
      supported: false,
      fp16Supported: false,
    };
    return cachedCapability;
  }

  const nav = navigator as Navigator & NavigatorWithGpu;
  if (!('gpu' in nav) || !nav.gpu || typeof nav.gpu.requestAdapter !== 'function') {
    cachedCapability = {
      checked: true,
      supported: false,
      fp16Supported: false,
    };
    return cachedCapability;
  }

  try {
    let adapter = await nav.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) {
      adapter = await nav.gpu.requestAdapter();
    }

    if (!adapter) {
      cachedCapability = {
        checked: true,
        supported: false,
        fp16Supported: false,
      };
      return cachedCapability;
    }

    const fp16Supported = Boolean(adapter.features?.has?.('shader-f16'));
    cachedCapability = {
      checked: true,
      supported: true,
      fp16Supported,
    };
    return cachedCapability;
  } catch {
    cachedCapability = {
      checked: true,
      supported: false,
      fp16Supported: false,
    };
    return cachedCapability;
  }
}

export async function detectOptimalEngine(): Promise<{
  engineId: AiEngineId;
  capability: WebGPUCapabilityInfo;
}> {
  const capability = await checkWebGPUSupport();
  return {
    engineId: capability.supported ? 'gemma-3-270m-webgpu' : 'gemma-3-270m-wasm',
    capability,
  };
}

function setCachedFlag(engineId: AiEngineId, cached: boolean): void {
  const key =
    engineId === 'gemma-3-270m-webgpu'
      ? GEMMA_WEBGPU_CACHED_FLAG_KEY
      : GEMMA_WASM_CACHED_FLAG_KEY;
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
  const key =
    engineId === 'gemma-3-270m-webgpu'
      ? GEMMA_WEBGPU_CACHED_FLAG_KEY
      : GEMMA_WASM_CACHED_FLAG_KEY;
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

export async function isGemmaCachedOffline(engineId: AiEngineId): Promise<boolean> {
  if (engineId === 'gemma-3-270m-webgpu') {
    try {
      if (typeof caches !== 'undefined') {
        const cacheKey = env.cacheKey || 'transformers-cache';
        const cache = await caches.open(cacheKey);
        const keys = await cache.keys();
        const hasWeights = keys.some(
          (req) =>
            req.url.includes('gemma-3-270m-it-ONNX') &&
            (req.url.includes('.onnx_data') || req.url.includes('.onnx'))
        );
        setCachedFlag('gemma-3-270m-webgpu', hasWeights);
        return hasWeights;
      }
    } catch {
      // Fallback to localStorage flag
    }
    return hasCachedFlag('gemma-3-270m-webgpu');
  }

  try {
    const instance = await getOrCreateWllama();
    const models = await instance.modelManager?.getModels?.();
    if (Array.isArray(models)) {
      const found = models.find(
        (m) =>
          m.url === GEMMA_WASM_MODEL_URL &&
          m.size > 0 &&
          (!m.validate || m.validate() === 'valid')
      );
      const isValid = Boolean(found);
      setCachedFlag('gemma-3-270m-wasm', isValid);
      return isValid;
    }
  } catch {
    // Fallback to localStorage flag
  }
  return hasCachedFlag('gemma-3-270m-wasm');
}

export function isGemmaModelLoaded(engineId?: AiEngineId): boolean {
  if (engineId === 'gemma-3-270m-webgpu') return Boolean(generatorInstance);
  if (engineId === 'gemma-3-270m-wasm') return Boolean(wllamaInstance?.isModelLoaded());
  return Boolean(generatorInstance) || Boolean(wllamaInstance?.isModelLoaded());
}

async function loadWebGpuGemma(
  capability: WebGPUCapabilityInfo,
  onStateChange: (state: GemmaRuntimeState) => void
): Promise<void> {
  const meta = AI_ENGINES['gemma-3-270m-webgpu'];
  if (generatorInstance) {
    onStateChange({
      status: 'ready',
      progress: 100,
      loadedBytes: meta.approxBytes,
      totalBytes: meta.approxBytes,
      statusText: 'Gemma Siap Offline (WebGPU)',
      cachedOffline: true,
    });
    return;
  }

  const cachedBefore = await isGemmaCachedOffline('gemma-3-270m-webgpu');
  const optimalDtype = capability.fp16Supported ? 'q4f16' : 'q4';

  onStateChange({
    status: cachedBefore ? 'loading' : 'downloading',
    progress: cachedBefore ? 90 : 0,
    loadedBytes: 0,
    totalBytes: meta.approxBytes,
    statusText: cachedBefore
      ? 'Memuat Gemma 3 270M ke VRAM WebGPU dari cache...'
      : `Mengunduh Gemma 3 270M WebGPU (${optimalDtype}, ${meta.approxSizeLabel})...`,
    cachedOffline: cachedBefore,
  });

  const fileProgressMap = new Map<string, { loaded: number; total: number }>();

  const loadedPipeline = await pipeline('text-generation', GEMMA_WEBGPU_MODEL_ID, {
    device: 'webgpu',
    dtype: optimalDtype,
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
            ? 'Mengompilasi shader WebGPU Gemma 3 270M...'
            : cachedBefore
            ? `Memuat dari cache ke WebGPU (${pct}%)...`
            : `Mengunduh Gemma 3 270M WebGPU: ${pct}% (${formatMegabytes(info.loaded)} / ${formatMegabytes(safeTotal)})`,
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
            ? `Memuat dari cache ke WebGPU (${pct}%)...`
            : `Mengunduh ${info.file}: ${pct}%`,
          cachedOffline: cachedBefore,
        });
      } else if (info.status === 'ready') {
        onStateChange({
          status: 'loading',
          progress: 99,
          loadedBytes: meta.approxBytes,
          totalBytes: meta.approxBytes,
          statusText: 'Menyiapkan pipeline WebGPU...',
          cachedOffline: true,
        });
      }
    },
  });

  generatorInstance = loadedPipeline;
  setCachedFlag('gemma-3-270m-webgpu', true);
  onStateChange({
    status: 'ready',
    progress: 100,
    loadedBytes: meta.approxBytes,
    totalBytes: meta.approxBytes,
    statusText: 'Gemma Siap Offline (WebGPU)',
    cachedOffline: true,
  });
}

async function loadWasmGemma(onStateChange: (state: GemmaRuntimeState) => void): Promise<void> {
  const meta = AI_ENGINES['gemma-3-270m-wasm'];
  if (wllamaInstance?.isModelLoaded()) {
    onStateChange({
      status: 'ready',
      progress: 100,
      loadedBytes: meta.approxBytes,
      totalBytes: meta.approxBytes,
      statusText: 'Gemma Siap Offline (WASM)',
      cachedOffline: true,
    });
    return;
  }

  const cachedBefore = await isGemmaCachedOffline('gemma-3-270m-wasm');
  onStateChange({
    status: cachedBefore ? 'loading' : 'downloading',
    progress: cachedBefore ? 92 : 0,
    loadedBytes: 0,
    totalBytes: meta.approxBytes,
    statusText: cachedBefore
      ? 'Memuat Gemma 3 270M (WASM) dari cache browser...'
      : `Menghubungkan & mengunduh Gemma 3 270M (WASM, ${meta.approxSizeLabel})...`,
    cachedOffline: cachedBefore,
  });

  const instance = await getOrCreateWllama();
  await instance.loadModelFromUrl(GEMMA_WASM_MODEL_URL, {
    n_ctx: 2048,
    n_gpu_layers: 0,
    useCache: true,
    progressCallback: ({ loaded, total }) => {
      const safeTotal = total > 0 ? total : meta.approxBytes;
      const pct = Math.min(99, Math.max(0, Math.round((loaded / safeTotal) * 100)));
      const isFinishing = loaded >= safeTotal && safeTotal > 0;
      onStateChange({
        status: isFinishing ? 'loading' : cachedBefore ? 'loading' : 'downloading',
        progress: isFinishing ? 99 : pct,
        loadedBytes: loaded,
        totalBytes: safeTotal,
        statusText: isFinishing
          ? 'Menginisialisasi runtime WebAssembly Gemma...'
          : cachedBefore
          ? `Memuat dari cache lokal (${pct}%)...`
          : `Mengunduh Gemma 3 270M (WASM): ${pct}% (${formatMegabytes(loaded)} / ${formatMegabytes(safeTotal)})`,
        cachedOffline: cachedBefore || isFinishing,
      });
    },
  });

  setCachedFlag('gemma-3-270m-wasm', true);
  onStateChange({
    status: 'ready',
    progress: 100,
    loadedBytes: meta.approxBytes,
    totalBytes: meta.approxBytes,
    statusText: 'Gemma Siap Offline (WASM)',
    cachedOffline: true,
  });
}

export async function loadGemmaModel(
  preferredEngine: AiEngineId,
  onStateChange: (state: GemmaRuntimeState) => void,
  onEngineResolved?: (resolvedEngine: AiEngineId) => void
): Promise<AiEngineId> {
  if (loadPromise) {
    return loadPromise;
  }

  loadPromise = (async () => {
    const capability = await checkWebGPUSupport();
    const targetEngine: AiEngineId =
      preferredEngine === 'gemma-3-270m-webgpu' && capability.supported
        ? 'gemma-3-270m-webgpu'
        : 'gemma-3-270m-wasm';

    onEngineResolved?.(targetEngine);

    if (targetEngine === 'gemma-3-270m-webgpu') {
      try {
        await loadWebGpuGemma(capability, onStateChange);
        return 'gemma-3-270m-webgpu';
      } catch (webGpuErr) {
        // Jika GPU/driver gagal menginisialisasi sesi WebGPU, otomatis beralih ke WASM tanpa pesan error WebGPU
        generatorInstance = null;
        cachedCapability = {
          checked: true,
          supported: false,
          fp16Supported: false,
        };
        onEngineResolved?.('gemma-3-270m-wasm');
        try {
          await loadWasmGemma(onStateChange);
          return 'gemma-3-270m-wasm';
        } catch (wasmErr) {
          const fallbackMsg =
            wasmErr instanceof Error
              ? wasmErr.message
              : webGpuErr instanceof Error
              ? webGpuErr.message
              : String(wasmErr);
          const isOfflineErr = typeof navigator !== 'undefined' && !navigator.onLine;
          const friendlyError = isOfflineErr
            ? 'Perangkat sedang offline dan file model Gemma 3 270M belum tersimpan lengkap di cache browser. Sambungkan internet sekali untuk mengunduh.'
            : `Gagal memuat Gemma 3 270M: ${fallbackMsg}`;
          onStateChange({
            status: 'error',
            progress: 0,
            loadedBytes: 0,
            totalBytes: 0,
            statusText: 'Gagal memuat model',
            cachedOffline: await isGemmaCachedOffline('gemma-3-270m-wasm').catch(() => false),
            errorMessage: friendlyError,
          });
          throw new Error(friendlyError);
        }
      }
    }

    try {
      await loadWasmGemma(onStateChange);
      return 'gemma-3-270m-wasm';
    } catch (err) {
      const rawMessage = err instanceof Error ? err.message : String(err);
      const isOfflineErr = typeof navigator !== 'undefined' && !navigator.onLine;
      const friendlyError = isOfflineErr
        ? 'Perangkat sedang offline dan file model Gemma 3 270M (WASM) belum tersimpan lengkap di cache browser. Sambungkan internet sekali untuk mengunduh (~250 MB).'
        : `Gagal memuat Gemma 3 270M (WASM): ${rawMessage}`;

      onStateChange({
        status: 'error',
        progress: 0,
        loadedBytes: 0,
        totalBytes: 0,
        statusText: 'Gagal memuat model',
        cachedOffline: await isGemmaCachedOffline('gemma-3-270m-wasm').catch(() => false),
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

function sanitizeGemmaOutput(rawText: string): string {
  return rawText
    .replace(/<end_of_turn>[\s\S]*$/i, '')
    .replace(/<eos>[\s\S]*$/i, '')
    .replace(/<bos>/gi, '')
    .replace(/^<start_of_turn>model\s*/i, '')
    .replace(/<start_of_turn>[\s\S]*$/i, '')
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

export function buildGemmaChatMessages(prompt: string, history: ChatMessage[]): GemmaChatTurn[] {
  const systemMessage: GemmaChatTurn = {
    role: 'system',
    content:
      'Jawab langsung ke inti dalam bahasa Indonesia yang natural, singkat, padat, dan akurat (maksimal 2-3 kalimat). Jangan mengarang dan jangan mengulang kata atau kalimat. Jika diminta kode, langsung tulis blok kode singkat tanpa basa-basi.',
  };

  const recentHistory = history
    .filter((m) => {
      const trimmed = m.content.trim();
      return (
        trimmed.length > 0 &&
        trimmed !== '_(Dihentikan oleh pengguna)_' &&
        !trimmed.startsWith('Gagal menghasilkan jawaban:') &&
        !trimmed.startsWith('Tidak dapat memproses pesan saat ini:')
      );
    })
    .slice(-4);

  const alternating: GemmaChatTurn[] = [];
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

export async function streamGemmaReply(options: {
  engineId: AiEngineId;
  prompt: string;
  history: ChatMessage[];
  onToken: (partialText: string) => void;
  abortSignal?: AbortSignal;
}): Promise<{ text: string; engineLabel: string; durationMs: number }> {
  const start = performance.now();
  const messages = buildGemmaChatMessages(options.prompt, options.history);

  // Gunakan backend yang saat ini aktif dimuat (WebGPU jika tersedia, atau WASM fallback)
  const useWebGpu =
    options.engineId === 'gemma-3-270m-webgpu'
      ? Boolean(generatorInstance)
      : !wllamaInstance?.isModelLoaded() && Boolean(generatorInstance);

  if (useWebGpu && generatorInstance) {
    const meta = AI_ENGINES['gemma-3-270m-webgpu'];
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

    const streamer = new TextStreamer(generatorInstance.tokenizer, {
      skip_prompt: true,
      skip_special_tokens: true,
      callback_function: (piece: string) => {
        if (loopDetected || userAborted || !piece) return;
        accumulatedRaw += piece;
        const cleaned = sanitizeGemmaOutput(accumulatedRaw);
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
      const output = await generatorInstance(messages, {
        max_new_tokens: 150,
        do_sample: true,
        temperature: 0.45,
        top_k: 30,
        top_p: 0.85,
        repetition_penalty: 1.25,
        no_repeat_ngram_size: 4,
        streamer,
        stopping_criteria: [stoppingCriteria],
      });

      if (userAborted) {
        const abortErr = new Error('Aborted');
        abortErr.name = 'AbortError';
        throw abortErr;
      }

      let extracted = '';
      const firstItem = Array.isArray(output) ? output[0] : undefined;
      if (firstItem && Array.isArray(firstItem.generated_text)) {
        const lastMsg = firstItem.generated_text[firstItem.generated_text.length - 1];
        if (lastMsg && typeof lastMsg.content === 'string') {
          extracted = sanitizeGemmaOutput(lastMsg.content);
        }
      }

      const finalText = (
        loopDetected
          ? latestClean
          : sanitizeGemmaOutput(accumulatedRaw).trim() || extracted
      ).trim();

      if (!finalText) {
        throw new Error('Model tidak menghasilkan teks balasan. Silakan coba kirim ulang pertanyaan.');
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

  if (wllamaInstance && wllamaInstance.isModelLoaded()) {
    const meta = AI_ENGINES['gemma-3-270m-wasm'];
    const internalAbort = new AbortController();
    let loopDetected = false;
    let accumulatedRaw = '';
    let latestClean = '';

    const onExternalAbort = () => {
      internalAbort.abort();
    };
    if (options.abortSignal) {
      if (options.abortSignal.aborted) {
        internalAbort.abort();
      } else {
        options.abortSignal.addEventListener('abort', onExternalAbort, { once: true });
      }
    }

    try {
      await wllamaInstance.createChatCompletion({
        messages,
        stream: true,
        max_tokens: 150,
        temperature: 0.45,
        temp: 0.45,
        top_k: 30,
        top_p: 0.85,
        min_p: 0.05,
        repeat_penalty: 1.25,
        penalty_repeat: 1.25,
        repeat_last_n: 64,
        penalty_last_n: 64,
        presence_penalty: 0.35,
        penalty_present: 0.35,
        frequency_penalty: 0.35,
        penalty_freq: 0.35,
        dry_multiplier: 0.8,
        dry_base: 1.75,
        dry_allowed_length: 2,
        dry_penalty_last_n: 64,
        stop: ['<end_of_turn>', '<eos>', '<start_of_turn>'],
        abortSignal: internalAbort.signal,
        onData: (chunk) => {
          if (loopDetected) return;
          const choice = chunk.choices?.[0];
          const piece = choice?.delta?.content ?? choice?.text;
          if (typeof piece === 'string' && piece.length > 0) {
            accumulatedRaw += piece;
            const cleaned = sanitizeGemmaOutput(accumulatedRaw);
            const loopCheck = detectAndTrimRepetitionLoop(cleaned);
            if (loopCheck.looped) {
              loopDetected = true;
              latestClean = loopCheck.trimmed;
              options.onToken(latestClean);
              internalAbort.abort();
              return;
            }
            latestClean = cleaned;
            options.onToken(cleaned);
          }
        },
      });
    } catch (err) {
      if (!loopDetected || options.abortSignal?.aborted) {
        throw err;
      }
    } finally {
      options.abortSignal?.removeEventListener('abort', onExternalAbort);
    }

    const finalText = (loopDetected ? latestClean : sanitizeGemmaOutput(accumulatedRaw)).trim();
    if (!finalText) {
      throw new Error('Model tidak menghasilkan teks balasan. Silakan coba kirim ulang pertanyaan.');
    }

    return {
      text: finalText,
      engineLabel: meta.name,
      durationMs: Math.round(performance.now() - start),
    };
  }

  const fallbackMeta = AI_ENGINES[options.engineId];
  throw new Error(
    `Model ${fallbackMeta.name} belum aktif. Klik tombol "Unduh & Aktifkan Gemma (${fallbackMeta.approxSizeLabel})" terlebih dahulu.`
  );
}
