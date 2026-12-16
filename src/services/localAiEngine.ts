import { AI_ENGINES, GEMMA_MODEL_URL, type ChatMessage, type GemmaRuntimeState } from '../types/chat';

const WLLAMA_CDN_BASE = 'https://cdn.jsdelivr.net/npm/@wllama/wllama@4.0.0/esm';
const WLLAMA_INDEX_URL = `${WLLAMA_CDN_BASE}/index.js`;
const WLLAMA_WASM_PATHS = {
  default: `${WLLAMA_CDN_BASE}/wasm/wllama.wasm`,
};
const GEMMA_CACHED_FLAG_KEY = 'ai_lokal_gemma_270m_cached_v1';

interface WllamaRawChunk {
  choices?: Array<{
    text?: string;
    finish_reason?: string | null;
  }>;
}

interface WllamaCachedModelLike {
  url: string;
  size: number;
  validate?: () => string;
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
  createCompletion: (options: {
    prompt: string;
    stream: true;
    max_tokens?: number;
    temp?: number;
    top_p?: number;
    top_k?: number;
    penalty_repeat?: number;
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

let wllamaModulePromise: Promise<WllamaModuleLike> | null = null;
let wllamaInstance: WllamaInstanceLike | null = null;
let loadPromise: Promise<void> | null = null;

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
  const nav = navigator as Navigator & { deviceMemory?: number };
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
      localStorage.setItem(GEMMA_CACHED_FLAG_KEY, '1');
    } else {
      localStorage.removeItem(GEMMA_CACHED_FLAG_KEY);
    }
  } catch {
    // Ignore storage error
  }
}

export function hasCachedFlag(): boolean {
  try {
    return localStorage.getItem(GEMMA_CACHED_FLAG_KEY) === '1';
  } catch {
    return false;
  }
}

export async function isGemmaCachedOffline(): Promise<boolean> {
  try {
    const instance = await getOrCreateWllama();
    const models = await instance.modelManager?.getModels?.();
    if (Array.isArray(models)) {
      const found = models.find(
        (m) =>
          m.url === GEMMA_MODEL_URL &&
          m.size > 0 &&
          (!m.validate || m.validate() === 'valid')
      );
      if (found) {
        setCachedFlag(true);
        return true;
      }
      setCachedFlag(false);
      return false;
    }
  } catch {
    // Fall back to local flag if offline module import failed before SW cached it
  }
  return hasCachedFlag();
}

export function isGemmaModelLoaded(): boolean {
  return Boolean(wllamaInstance?.isModelLoaded());
}

export async function loadGemmaModel(
  onStateChange: (state: GemmaRuntimeState) => void
): Promise<void> {
  if (wllamaInstance?.isModelLoaded()) {
    onStateChange({
      status: 'ready',
      progress: 100,
      loadedBytes: 250 * 1024 * 1024,
      totalBytes: 250 * 1024 * 1024,
      statusText: 'Gemma Siap Offline',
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
      onStateChange({
        status: cachedBefore ? 'loading' : 'downloading',
        progress: cachedBefore ? 92 : 0,
        loadedBytes: 0,
        totalBytes: 0,
        statusText: cachedBefore
          ? 'Memuat Gemma 3 270M dari cache browser...'
          : 'Menghubungkan & mengunduh Gemma 3 270M (~250 MB)...',
        cachedOffline: cachedBefore,
      });

      const instance = await getOrCreateWllama();
      const meta = AI_ENGINES['gemma-3-270m-wasm'];

      await instance.loadModelFromUrl(GEMMA_MODEL_URL, {
        n_ctx: meta.nCtx, // 1024 agar hemat RAM
        n_gpu_layers: 0, // 100% CPU WASM, tanpa bergantung WebGPU
        useCache: true,
        progressCallback: ({ loaded, total }) => {
          const safeTotal = total > 0 ? total : 250 * 1024 * 1024;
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
              : `Mengunduh model Gemma 3 270M: ${pct}% (${formatMegabytes(loaded)} / ${formatMegabytes(safeTotal)})`,
            cachedOffline: cachedBefore || isFinishing,
          });
        },
      });

      setCachedFlag(true);
      onStateChange({
        status: 'ready',
        progress: 100,
        loadedBytes: 250 * 1024 * 1024,
        totalBytes: 250 * 1024 * 1024,
        statusText: 'Gemma Siap Offline',
        cachedOffline: true,
      });
    } catch (err) {
      const rawMessage = err instanceof Error ? err.message : String(err);
      const isOfflineErr = typeof navigator !== 'undefined' && !navigator.onLine;
      const friendlyError = isOfflineErr
        ? 'Perangkat sedang offline dan file model Gemma 3 270M belum tersimpan lengkap di cache browser. Sambungkan internet sekali untuk mengunduh (~250 MB).'
        : `Gagal memuat Gemma 3 270M: ${rawMessage}`;

      onStateChange({
        status: 'error',
        progress: 0,
        loadedBytes: 0,
        totalBytes: 0,
        statusText: 'Gagal memuat model',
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
    .replace(/^<start_of_turn>model\s*/i, '')
    .trimStart();
}

export function buildGemmaIndonesianPrompt(prompt: string, history: ChatMessage[]): string {
  const recentHistory = history
    .filter((m) => m.content.trim().length > 0)
    .slice(-4);

  const systemInstruction =
    'Instruksi: Kamu adalah asisten AI Lokal Pribadi yang cerdas dan membantu. ' +
    'Selalu jawab seluruh pertanyaan pengguna dalam Bahasa Indonesia yang natural, jelas, sopan, akurat, dan ringkas. ' +
    'Jika pengguna bertanya dalam bahasa lain tetap jawab dalam Bahasa Indonesia kecuali diminta menerjemahkan.';

  const turns: string[] = [];

  if (recentHistory.length === 0) {
    turns.push(
      `<start_of_turn>user\n${systemInstruction}\n\nPertanyaan pengguna:\n${prompt.trim()}<end_of_turn>`
    );
  } else {
    recentHistory.forEach((msg, index) => {
      const cleanContent = msg.content.trim();
      if (msg.role === 'user') {
        if (index === 0) {
          turns.push(
            `<start_of_turn>user\n${systemInstruction}\n\n${cleanContent}<end_of_turn>`
          );
        } else {
          turns.push(`<start_of_turn>user\n${cleanContent}<end_of_turn>`);
        }
      } else {
        turns.push(`<start_of_turn>model\n${cleanContent}<end_of_turn>`);
      }
    });

    const firstWasAssistant = recentHistory[0]?.role === 'assistant';
    if (firstWasAssistant) {
      turns.unshift(`<start_of_turn>user\n${systemInstruction}<end_of_turn>`);
    }

    turns.push(`<start_of_turn>user\n${prompt.trim()}<end_of_turn>`);
  }

  turns.push('<start_of_turn>model\n');
  return turns.join('\n');
}

export async function streamGemmaReply(options: {
  prompt: string;
  history: ChatMessage[];
  onToken: (partialText: string) => void;
  abortSignal?: AbortSignal;
}): Promise<{ text: string; engineLabel: string; durationMs: number }> {
  const start = performance.now();
  const meta = AI_ENGINES['gemma-3-270m-wasm'];

  if (!wllamaInstance || !wllamaInstance.isModelLoaded()) {
    throw new Error(
      'Model Gemma 3 270M belum aktif. Klik tombol "Unduh & Aktifkan Gemma (~250 MB)" terlebih dahulu.'
    );
  }

  const formattedPrompt = buildGemmaIndonesianPrompt(options.prompt, options.history);
  let accumulatedRaw = '';

  await wllamaInstance.createCompletion({
    prompt: formattedPrompt,
    stream: true,
    max_tokens: 450,
    temp: 0.45,
    top_p: 0.9,
    top_k: 40,
    penalty_repeat: 1.12,
    stop: ['<end_of_turn>', '<eos>', '<start_of_turn>'],
    abortSignal: options.abortSignal,
    onData: (chunk) => {
      const piece = chunk.choices?.[0]?.text;
      if (typeof piece === 'string' && piece.length > 0) {
        accumulatedRaw += piece;
        const cleaned = sanitizeGemmaOutput(accumulatedRaw);
        options.onToken(cleaned);
      }
    },
  });

  const finalText = sanitizeGemmaOutput(accumulatedRaw).trim();
  if (!finalText) {
    throw new Error('Model tidak menghasilkan teks balasan. Silakan coba kirim ulang pertanyaan.');
  }

  return {
    text: finalText,
    engineLabel: meta.name,
    durationMs: Math.round(performance.now() - start),
  };
}
