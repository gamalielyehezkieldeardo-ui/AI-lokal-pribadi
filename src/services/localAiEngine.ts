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
        n_ctx: meta.nCtx, // 2048 agar template chat & konteks cukup lega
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

  // 1. Deteksi pengulangan frasa/pola beruntun di akhir teks (3x berturut-turut)
  const tailRepeatMatch = text.match(/([\s\S]{6,80}?)\1{2,}$/);
  if (tailRepeatMatch && typeof tailRepeatMatch.index === 'number') {
    const firstUnitEnd = tailRepeatMatch.index + tailRepeatMatch[1].length;
    const candidate = text.slice(0, firstUnitEnd).trimEnd();
    if (candidate.length > 0) {
      return { looped: true, trimmed: candidate };
    }
  }

  // 2. Deteksi baris berulang berturut-turut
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

  // 3. Deteksi kalimat yang diulang dua kali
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
        !trimmed.startsWith('Gagal menghasilkan jawaban:')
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
  const meta = AI_ENGINES['gemma-3-270m-wasm'];

  if (!wllamaInstance || !wllamaInstance.isModelLoaded()) {
    throw new Error(
      'Model Gemma 3 270M belum aktif. Klik tombol "Unduh & Aktifkan Gemma (~250 MB)" terlebih dahulu.'
    );
  }

  const messages = buildGemmaChatMessages(options.prompt, options.history);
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
