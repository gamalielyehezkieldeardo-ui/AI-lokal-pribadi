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
  GEMMA_WEBGPU_MODEL_ID,
  type ChatMessage,
  type GemmaRuntimeState,
  type WebGPUCapabilityInfo,
} from '../types/chat';

const GEMMA_WEBGPU_CACHED_FLAG_KEY = 'ai_lokal_gemma_270m_webgpu_cached_v1';
const ESTIMATED_MODEL_BYTES = 280 * 1024 * 1024;

// Konfigurasi runtime Transformers.js khusus browser & cache offline (tanpa model lokal statis)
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

export const WEBGPU_UNSUPPORTED_BANNER_TEXT =
  'Perangkat atau browser Anda belum mendukung WebGPU untuk menjalankan AI lokal. Gunakan Google Chrome/Edge terbaru di Windows/Mac atau Android 12+.';

export const WEBGPU_UNSUPPORTED_CHAT_REPLY = `Mohon Maaf, Kak 🙏
Browser atau perangkat Kakak saat ini belum mendukung WebGPU untuk menjalankan AI lokal.
Untuk melanjutkan percakapan, silakan buka website ini menggunakan browser yang mendukung WebGPU pada perangkat berikut:
• Komputer/Laptop: Windows, Mac, atau Linux (dengan pengaturan WebGPU aktif).
• Android: Android 12 ke atas (menggunakan Chrome/Edge terbaru).
• Perangkat Apple: Safari 26 ke atas (tersedia bawaan mulai dari iOS 26, iPadOS 26, macOS Tahoe 26, dan visionOS 26).
Mohon maaf sekali lagi ya, Kakak!`;

let cachedCapability: WebGPUCapabilityInfo | null = null;
let generatorInstance: TextGenerationPipeline | null = null;
let loadPromise: Promise<void> | null = null;

export interface GemmaChatTurn {
  role: 'system' | 'user' | 'assistant';
  content: string;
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
      reason: 'Lingkungan browser tidak tersedia.',
    };
    return cachedCapability;
  }

  const nav = navigator as Navigator & NavigatorWithGpu;
  if (!('gpu' in nav) || !nav.gpu || typeof nav.gpu.requestAdapter !== 'function') {
    cachedCapability = {
      checked: true,
      supported: false,
      fp16Supported: false,
      reason: WEBGPU_UNSUPPORTED_BANNER_TEXT,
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
        reason: WEBGPU_UNSUPPORTED_BANNER_TEXT,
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
      reason: WEBGPU_UNSUPPORTED_BANNER_TEXT,
    };
    return cachedCapability;
  }
}

function setCachedFlag(cached: boolean): void {
  try {
    if (cached) {
      localStorage.setItem(GEMMA_WEBGPU_CACHED_FLAG_KEY, '1');
    } else {
      localStorage.removeItem(GEMMA_WEBGPU_CACHED_FLAG_KEY);
    }
  } catch {
    // Abaikan galat penyimpanan lokal
  }
}

export function hasCachedFlag(): boolean {
  try {
    return localStorage.getItem(GEMMA_WEBGPU_CACHED_FLAG_KEY) === '1';
  } catch {
    return false;
  }
}

export async function isGemmaCachedOffline(): Promise<boolean> {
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
      if (hasWeights) {
        setCachedFlag(true);
        return true;
      }
      setCachedFlag(false);
      return false;
    }
  } catch {
    // Fallback ke penanda lokal jika Cache API dibatasi
  }
  return hasCachedFlag();
}

export function isGemmaModelLoaded(): boolean {
  return Boolean(generatorInstance);
}

export async function loadGemmaModel(
  onStateChange: (state: GemmaRuntimeState) => void
): Promise<void> {
  const webgpu = await checkWebGPUSupport();
  if (!webgpu.supported) {
    onStateChange({
      status: 'unsupported',
      progress: 0,
      loadedBytes: 0,
      totalBytes: 0,
      statusText: 'WebGPU tidak didukung',
      cachedOffline: false,
      errorMessage: WEBGPU_UNSUPPORTED_BANNER_TEXT,
    });
    return;
  }

  if (generatorInstance) {
    onStateChange({
      status: 'ready',
      progress: 100,
      loadedBytes: ESTIMATED_MODEL_BYTES,
      totalBytes: ESTIMATED_MODEL_BYTES,
      statusText: 'Gemma Siap Offline (WebGPU)',
      cachedOffline: true,
    });
    return;
  }

  if (loadPromise) {
    return loadPromise;
  }

  loadPromise = (async () => {
    try {
      const cachedBefore = await isGemmaCachedOffline();
      // Gunakan q4f16 jika GPU mendukung shader-f16, atau q4 agar tetap ringan di VRAM semua GPU WebGPU
      const optimalDtype = webgpu.fp16Supported ? 'q4f16' : 'q4';

      onStateChange({
        status: cachedBefore ? 'loading' : 'downloading',
        progress: cachedBefore ? 90 : 0,
        loadedBytes: 0,
        totalBytes: ESTIMATED_MODEL_BYTES,
        statusText: cachedBefore
          ? 'Memuat Gemma 3 270M ke VRAM WebGPU dari cache...'
          : `Mengunduh Gemma 3 270M (${optimalDtype}, ~280 MB)...`,
        cachedOffline: cachedBefore,
      });

      const fileProgressMap = new Map<string, { loaded: number; total: number }>();

      const loadedPipeline = await pipeline('text-generation', GEMMA_WEBGPU_MODEL_ID, {
        device: 'webgpu',
        dtype: optimalDtype,
        progress_callback: (info) => {
          if (info.status === 'progress_total') {
            const safeTotal = info.total > 0 ? info.total : ESTIMATED_MODEL_BYTES;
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
                : `Mengunduh Gemma 3 270M (${optimalDtype}): ${pct}% (${formatMegabytes(info.loaded)} / ${formatMegabytes(safeTotal)})`,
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
            const safeTotal = totalSum > 0 ? totalSum : ESTIMATED_MODEL_BYTES;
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
              loadedBytes: ESTIMATED_MODEL_BYTES,
              totalBytes: ESTIMATED_MODEL_BYTES,
              statusText: 'Menyiapkan pipeline WebGPU...',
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
        loadedBytes: ESTIMATED_MODEL_BYTES,
        totalBytes: ESTIMATED_MODEL_BYTES,
        statusText: 'Gemma Siap Offline (WebGPU)',
        cachedOffline: true,
      });
    } catch (err) {
      generatorInstance = null;
      const rawMessage = err instanceof Error ? err.message : String(err);
      const isOfflineErr = typeof navigator !== 'undefined' && !navigator.onLine;
      const friendlyError = isOfflineErr
        ? 'Perangkat sedang offline dan file model Gemma 3 270M WebGPU belum tersimpan lengkap di cache browser. Sambungkan internet sekali untuk mengunduh (~280 MB).'
        : `Gagal memuat Gemma 3 270M pada WebGPU: ${rawMessage}`;

      onStateChange({
        status: 'error',
        progress: 0,
        loadedBytes: 0,
        totalBytes: 0,
        statusText: 'Gagal memuat model WebGPU',
        cachedOffline: await isGemmaCachedOffline().catch(() => false),
        errorMessage: friendlyError,
      });
      throw new Error(friendlyError);
    } finally {
      loadPromise = null;
    }
  })();

  return loadPromise;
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
  prompt: string;
  history: ChatMessage[];
  onToken: (partialText: string) => void;
  abortSignal?: AbortSignal;
}): Promise<{ text: string; engineLabel: string; durationMs: number }> {
  const start = performance.now();
  const meta = AI_ENGINES['gemma-3-270m-webgpu'];

  const webgpu = await checkWebGPUSupport();
  if (!webgpu.supported) {
    return {
      text: WEBGPU_UNSUPPORTED_CHAT_REPLY,
      engineLabel: meta.name,
      durationMs: Math.round(performance.now() - start),
    };
  }

  if (!generatorInstance) {
    throw new Error(
      'Model Gemma 3 270M (WebGPU) belum aktif. Klik tombol "Unduh & Aktifkan Gemma (~280 MB)" terlebih dahulu.'
    );
  }

  const messages = buildGemmaChatMessages(options.prompt, options.history);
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
