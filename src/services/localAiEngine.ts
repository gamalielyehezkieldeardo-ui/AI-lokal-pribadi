import { AI_ENGINES, type AiEngineId, type ChatMessage, type ModelLoadState } from '../types/chat';

const CACHED_MODELS_KEY = 'ai_lokal_cached_models_v1';
const TRANSFORMERS_CDN_URL = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.4.0/+esm';

type Text2TextGenerator = (
  input: string,
  options?: Record<string, unknown>
) => Promise<Array<{ generated_text: string }>>;

const loadedPipelines = new Map<string, Text2TextGenerator>();

export function getCachedModelIds(): AiEngineId[] {
  try {
    const raw = localStorage.getItem(CACHED_MODELS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function markModelCached(engineId: AiEngineId): void {
  try {
    const existing = new Set(getCachedModelIds());
    existing.add(engineId);
    localStorage.setItem(CACHED_MODELS_KEY, JSON.stringify([...existing]));
  } catch {
    // Ignore storage quota errors
  }
}

export function isModelCachedOffline(engineId: AiEngineId): boolean {
  if (engineId === 'instant-nlp') return true;
  return getCachedModelIds().includes(engineId) || loadedPipelines.has(engineId);
}

export function getRuntimeEnvironmentInfo() {
  const hasSharedArrayBuffer = typeof SharedArrayBuffer !== 'undefined';
  const crossOriginIsolated = typeof self !== 'undefined' && Boolean(self.crossOriginIsolated);
  const multiThreadWasm = hasSharedArrayBuffer && crossOriginIsolated;
  return {
    multiThreadWasm,
    wasmModeLabel: multiThreadWasm ? 'WASM Multi-Thread' : 'WASM Single-Thread (Universal)',
  };
}

export async function loadNeuralModel(
  engineId: AiEngineId,
  onProgress: (state: ModelLoadState) => void
): Promise<Text2TextGenerator> {
  if (engineId === 'instant-nlp') {
    throw new Error('Mode Ringan Instan tidak memerlukan pemuatan model neural.');
  }

  const existing = loadedPipelines.get(engineId);
  if (existing) {
    onProgress({
      status: 'ready',
      progress: 100,
      progressText: 'Model siap digunakan offline',
      cachedOffline: true,
    });
    return existing;
  }

  const meta = AI_ENGINES[engineId];
  const hfModelId = meta.hfModelId;
  if (!hfModelId) {
    throw new Error('ID model tidak ditemukan.');
  }

  const alreadyCached = isModelCachedOffline(engineId);
  if (!navigator.onLine && !alreadyCached) {
    throw new Error(
      'Perangkat sedang offline dan model neural ini belum pernah diunduh. Gunakan "Mode Ringan Instan" atau hubungkan internet sekali untuk mengunduh model.'
    );
  }

  onProgress({
    status: 'loading',
    progress: 5,
    progressText: alreadyCached
      ? 'Memuat model dari cache offline perangkat...'
      : 'Menyiapkan runtime WebAssembly (CPU)...',
    cachedOffline: alreadyCached,
  });

  // Dynamic import from CDN (cached by sw.js CacheFirst after first load)
  const transformers = (await import(/* @vite-ignore */ TRANSFORMERS_CDN_URL)) as {
    env: {
      allowLocalModels: boolean;
      allowRemoteModels: boolean;
      useBrowserCache: boolean;
      backends: {
        onnx: {
          wasm: {
            numThreads: number;
            proxy: boolean;
          };
        };
      };
    };
    pipeline: (
      task: string,
      model: string,
      options?: Record<string, unknown>
    ) => Promise<Text2TextGenerator>;
  };

  const { env, pipeline } = transformers;
  env.allowLocalModels = false;
  env.allowRemoteModels = true;
  env.useBrowserCache = true;

  // Safe WASM thread configuration for Firefox Android/Desktop & static hosts without COOP/COEP
  const { multiThreadWasm } = getRuntimeEnvironmentInfo();
  env.backends.onnx.wasm.numThreads = multiThreadWasm
    ? Math.min(4, navigator.hardwareConcurrency || 2)
    : 1;
  env.backends.onnx.wasm.proxy = false;

  const fileProgress = new Map<string, number>();

  const generator = await pipeline('text2text-generation', hfModelId, {
    device: 'wasm',
    progress_callback: (info: {
      status?: string;
      file?: string;
      progress?: number;
      loaded?: number;
      total?: number;
    }) => {
      if (info.file && typeof info.progress === 'number') {
        fileProgress.set(info.file, info.progress);
        const values = Array.from(fileProgress.values());
        const avg = Math.round(values.reduce((sum, v) => sum + v, 0) / values.length);
        onProgress({
          status: 'loading',
          progress: Math.max(8, Math.min(99, avg)),
          progressText: alreadyCached
            ? `Memuat file cache (${info.file})... ${avg}%`
            : `Mengunduh ${info.file}... ${avg}%`,
          cachedOffline: alreadyCached,
        });
      } else if (info.status === 'initiate' && info.file) {
        onProgress({
          status: 'loading',
          progress: 10,
          progressText: alreadyCached
            ? `Membuka cache ${info.file}...`
            : `Menyiapkan ${info.file}...`,
          cachedOffline: alreadyCached,
        });
      }
    },
  });

  loadedPipelines.set(engineId, generator);
  markModelCached(engineId);

  onProgress({
    status: 'ready',
    progress: 100,
    progressText: 'Model neural aktif & siap 100% offline',
    cachedOffline: true,
  });

  return generator;
}

function buildConversationPrompt(history: ChatMessage[], userInput: string): string {
  const recent = history.slice(-6);
  const contextLines = recent
    .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content.slice(0, 320)}`)
    .join('\n');

  if (!contextLines) {
    return `Answer clearly and helpfully:\n${userInput}`;
  }

  return `Previous conversation context:\n${contextLines}\n\nContinue the conversation concisely and helpfully.\nUser: ${userInput}\nAssistant:`;
}

// Pure JS safe arithmetic evaluator (no eval/Function)
function tryEvaluateMath(expr: string): string | null {
  const normalized = expr
    .toLowerCase()
    .replace(/berapa|hasil|hitung|kalkulasi|sama dengan|\?/g, '')
    .replace(/×|x/g, '*')
    .replace(/÷|:/g, '/')
    .replace(/,/g, '.')
    .trim();

  if (!/^[0-9+\-*/().%\s^]+$/.test(normalized) || !/[0-9]/.test(normalized)) {
    return null;
  }
  if (!/[+\-*/%^]/.test(normalized)) {
    return null;
  }

  try {
    const tokens = normalized.match(/(\d+(?:\.\d+)?|\*\*|[+\-*/()%^])/g);
    if (!tokens || tokens.length === 0) return null;

    let pos = 0;
    const peek = () => tokens[pos];
    const consume = () => tokens[pos++];

    const parsePrimary = (): number => {
      const tok = peek();
      if (tok === '(') {
        consume();
        const val = parseAddSub();
        if (peek() !== ')') throw new Error('Kurung tidak seimbang');
        consume();
        return val;
      }
      if (tok === '-') {
        consume();
        return -parsePrimary();
      }
      if (tok === '+') {
        consume();
        return parsePrimary();
      }
      if (tok && /^\d+(\.\d+)?$/.test(tok)) {
        consume();
        let num = parseFloat(tok);
        if (peek() === '%') {
          consume();
          num = num / 100;
        }
        return num;
      }
      throw new Error('Ekspresi tidak valid');
    };

    const parsePower = (): number => {
      let left = parsePrimary();
      while (peek() === '^') {
        consume();
        const right = parsePrimary();
        left = Math.pow(left, right);
      }
      return left;
    };

    const parseMulDiv = (): number => {
      let left = parsePower();
      while (peek() === '*' || peek() === '/') {
        const op = consume();
        const right = parsePower();
        if (op === '/') {
          if (right === 0) throw new Error('Pembagian dengan nol');
          left /= right;
        } else {
          left *= right;
        }
      }
      return left;
    };

    const parseAddSub = (): number => {
      let left = parseMulDiv();
      while (peek() === '+' || peek() === '-') {
        const op = consume();
        const right = parseMulDiv();
        left = op === '+' ? left + right : left - right;
      }
      return left;
    };

    const result = parseAddSub();
    if (pos !== tokens.length || !Number.isFinite(result)) return null;

    const formatted = Number.isInteger(result)
      ? result.toLocaleString('id-ID')
      : Number(result.toFixed(6)).toLocaleString('id-ID', { maximumFractionDigits: 6 });

    return `Hasil perhitungan \`${normalized}\` adalah **${formatted}**.`;
  } catch {
    return null;
  }
}

function extractContextMemory(history: ChatMessage[]) {
  const userMessages = history.filter((m) => m.role === 'user');
  const allText = history.map((m) => m.content).join('\n');

  let userName: string | null = null;
  for (const msg of userMessages) {
    const nameMatch = msg.content.match(/(?:nama saya|panggil saya|saya bernama|aku)\s+([A-Z][a-zA-Z]{1,20})/i);
    if (nameMatch) {
      userName = nameMatch[1];
    }
  }

  const keywords = new Set<string>();
  const stopWords = new Set([
    'yang', 'dan', 'atau', 'untuk', 'dengan', 'dari', 'pada', 'dalam', 'adalah', 'bisa',
    'tolong', 'buat', 'buatkan', 'apa', 'bagaimana', 'kenapa', 'mengapa', 'saya', 'aku',
    'kamu', 'anda', 'kita', 'itu', 'ini', 'di', 'ke', 'sebagai', 'tentang', 'agar', 'juga',
    'sudah', 'belum', 'akan', 'the', 'and', 'for', 'with', 'that', 'this', 'you', 'are',
  ]);

  for (const msg of userMessages) {
    const words = msg.content
      .toLowerCase()
      .replace(/[^a-z0-9\s]/gi, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 4 && !stopWords.has(w));
    for (const w of words.slice(0, 8)) {
      keywords.add(w);
    }
  }

  return {
    userName,
    totalTurns: history.length,
    userMessageCount: userMessages.length,
    lastUserTopic: userMessages[userMessages.length - 1]?.content || '',
    topics: Array.from(keywords).slice(0, 8),
    hasPriorFileContext: history.length > 0,
    allText,
  };
}

function runInstantLocalNlp(prompt: string, history: ChatMessage[]): string {
  const q = prompt.trim();
  const lower = q.toLowerCase();
  const mem = extractContextMemory(history);

  // 1. Check safe math calculation
  const mathAnswer = tryEvaluateMath(q);
  if (mathAnswer) {
    return mathAnswer;
  }

  // 2. Unit conversions (km/m, c/f, kg/g, mb/gb)
  const unitMatch = lower.match(/(\d+(?:[.,]\d+)?)\s*(km|m|cm|kg|g|gb|mb|c|f)\s*(?:ke|to|=|dalam)\s*(km|m|cm|kg|g|gb|mb|c|f)/i);
  if (unitMatch) {
    const val = parseFloat(unitMatch[1].replace(',', '.'));
    const from = unitMatch[2].toLowerCase();
    const to = unitMatch[3].toLowerCase();
    let converted: number | null = null;
    if (from === 'km' && to === 'm') converted = val * 1000;
    else if (from === 'm' && to === 'km') converted = val / 1000;
    else if (from === 'm' && to === 'cm') converted = val * 100;
    else if (from === 'cm' && to === 'm') converted = val / 100;
    else if (from === 'kg' && to === 'g') converted = val * 1000;
    else if (from === 'g' && to === 'kg') converted = val / 1000;
    else if (from === 'gb' && to === 'mb') converted = val * 1024;
    else if (from === 'mb' && to === 'gb') converted = val / 1024;
    else if (from === 'c' && to === 'f') converted = (val * 9) / 5 + 32;
    else if (from === 'f' && to === 'c') converted = ((val - 32) * 5) / 9;

    if (converted !== null) {
      return `${val} ${from.toUpperCase()} = **${Number(converted.toFixed(4))} ${to.toUpperCase()}**.`;
    }
  }

  // 3. Date & time queries
  if (/\b(jam berapa|waktu sekarang|tanggal berapa|hari apa)\b/.test(lower)) {
    const now = new Date();
    const dateStr = now.toLocaleDateString('id-ID', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
    const timeStr = now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
    return `Menurut jam lokal perangkat Anda: **${dateStr}**, pukul **${timeStr}**.`;
  }

  // 4. Context recall / resume file conversation queries
  if (
    /\b(ringkas|rangkum|kesimpulan|tadi|sebelumnya|riwayat|konteks|lanjut|ingat|siapa nama)\b/.test(lower)
  ) {
    if (/\bsiapa nama\b/.test(lower) && mem.userName) {
      return `Nama Anda yang tercatat dalam konteks percakapan ini adalah **${mem.userName}**.`;
    }
    if (mem.hasPriorFileContext) {
      const userSamples = history
        .filter((m) => m.role === 'user')
        .slice(-4)
        .map((m, i) => `${i + 1}. "${m.content.slice(0, 120)}${m.content.length > 120 ? '...' : ''}"`)
        .join('\n');
      return [
        `Berikut ringkasan konteks aktif (${mem.totalTurns} pesan tersimpan${mem.userName ? `, atas nama ${mem.userName}` : ''}):`,
        '',
        userSamples,
        '',
        mem.topics.length > 0
          ? `Kata kunci topik: ${mem.topics.join(', ')}.`
          : '',
        'Silakan ketik pertanyaan atau instruksi lanjutan Anda.',
      ]
        .filter(Boolean)
        .join('\n');
    }
  }

  // 5. Summarize pasted long text
  if (/^(ringkas|rangkum|summarize)\s*:/i.test(q) || (lower.includes('ringkas') && q.length > 180)) {
    const body = q.replace(/^(ringkas|rangkum|summarize)\s*:?\s*/i, '').trim();
    const sentences = body
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 15);
    if (sentences.length >= 2) {
      const picked = sentences.slice(0, Math.min(3, sentences.length));
      return [
        'Ringkasan poin utama dari teks Anda:',
        ...picked.map((s) => `- ${s}`),
      ].join('\n');
    }
  }

  // 6. Greetings & identity
  if (/^(halo|hai|hi|hello|pagi|siang|sore|malam|assalamualaikum)\b/i.test(lower)) {
    const greeting = mem.userName ? `Halo ${mem.userName}!` : 'Halo!';
    if (mem.hasPriorFileContext) {
      return `${greeting} Konteks obrolan sebelumnya (${mem.totalTurns} pesan) sudah dimuat ke memori lokal. Ada bagian yang ingin kita lanjutkan sekarang?`;
    }
    return `${greeting} Saya berjalan 100% lokal di perangkat Anda tanpa mengirim data ke server luar. Anda bisa mulai bertanya, menghitung cepat, meringkas catatan, atau membuka file chat lama untuk dilanjutkan.`;
  }

  // 7. Structured checklist / outline / email draft helpers
  if (/\b(checklist|daftar tugas|to-do|todo|rencana|jadwal|poin)\b/.test(lower)) {
    const topic = q.replace(/buatkan|buat|tolong|daftar tugas|checklist|rencana/gi, '').trim() || 'kegiatan Anda';
    return [
      `Draf checklist awal untuk **${topic}**:`,
      `1. Tentukan tujuan utama dan batas waktu selesai.`,
      `2. Pecah pekerjaan menjadi 3 langkah kecil yang bisa langsung dikerjakan hari ini.`,
      `3. Siapkan bahan, catatan, atau file referensi yang dibutuhkan.`,
      `4. Kerjakan prioritas pertama selama 25 menit tanpa gangguan.`,
      `5. Simpan progres atau catatan hasilnya ke file lokal Anda.`,
      '',
      'Jika ingin disesuaikan dengan konteks spesifik, tuliskan detail langkah yang sudah Anda miliki.',
    ].join('\n');
  }

  if (/\b(email|surat|pesan resmi|chat sopan)\b/.test(lower)) {
    const topic = q.replace(/buatkan|buat|tolong|draf|email|surat/gi, '').trim() || 'keperluan kerja';
    return [
      `Berikut kerangka draf pesan untuk **${topic}**:`,
      '',
      `Subjek: Pembaruan Terkait ${topic.charAt(0).toUpperCase() + topic.slice(1)}`,
      '',
      `Yth. Bapak/Ibu [Nama Penerima],`,
      '',
      `Melalui pesan ini, saya ingin menyampaikan informasi terkait ${topic}. [Tuliskan inti keperluan atau progres terbaru Anda secara ringkas di bagian ini].`,
      '',
      `Apabila ada hal yang perlu didiskusikan lebih lanjut, saya siap menyesuaikan jadwal. Terima kasih atas waktu dan perhatiannya.`,
      '',
      `Hormat saya,`,
      `${mem.userName || '[Nama Anda]'}`,
    ].join('\n');
  }

  // 8. Contextual fallback when prior file context exists
  if (mem.hasPriorFileContext && mem.topics.length > 0) {
    return [
      `Catatan diterima (${mem.userName ? `${mem.userName}, ` : ''}konteks aktif memiliki ${mem.totalTurns} pesan dengan topik: ${mem.topics.slice(0, 5).join(', ')}).`,
      '',
      `Saat ini Anda menggunakan **Mode Ringan Instan** (0 MB, offline JavaScript). Untuk jawaban generatif bebas berbasis model neural AI, Anda dapat mengaktifkan **LaMini-Flan-T5 77M (WASM)** di menu Pengaturan Model (hanya perlu diunduh sekali, lalu berjalan offline total).`,
      '',
      `Tips cepat di Mode Ringan Instan:`,
      `- Ketik ekspresi matematika (mis. \`125000 * 0.15\`) atau konversi satuan (\`5 km ke m\`).`,
      `- Ketik \`ringkas: [teks panjang]\` untuk mengekstrak poin utama.`,
      `- Ketik \`ringkas obrolan sebelumnya\` untuk meninjau konteks file chat yang dibuka.`,
    ].join('\n');
  }

  return [
    `Pesan Anda ("${q.slice(0, 90)}${q.length > 90 ? '...' : ''}") telah dicatat secara lokal.`,
    '',
    `Anda sedang memakai **Mode Ringan Instan** (0 MB, siap offline seketika tanpa unduhan). Mode ini mendukung:`,
    `- Mengingat & merangkum isi file chat yang Anda buka/lanjutkan.`,
    `- Kalkulator cepat (contoh: \`(250000 - 15%) / 3\`) & konversi satuan (\`32 c ke f\`).`,
    `- Ringkasan teks (\`ringkas: ...\`), pembuatan checklist tugas, dan kerangka surat/email.`,
    '',
    `Ingin jawaban percakapan neural generatif? Buka panel **Model AI** di atas dan aktifkan **LaMini-Flan-T5 77M (WASM)** (unduh sekali saat online, lalu 100% offline).`,
  ].join('\n');
}

export async function generateLocalAiReply(options: {
  engineId: AiEngineId;
  prompt: string;
  history: ChatMessage[];
  onModelProgress?: (state: ModelLoadState) => void;
}): Promise<{ text: string; engineLabel: string; durationMs: number }> {
  const start = performance.now();
  const { engineId, prompt, history, onModelProgress } = options;
  const meta = AI_ENGINES[engineId];

  if (engineId === 'instant-nlp') {
    // Brief realistic local processing delay (50ms)
    await new Promise((resolve) => setTimeout(resolve, 60));
    const text = runInstantLocalNlp(prompt, history);
    return {
      text,
      engineLabel: meta.shortName,
      durationMs: Math.round(performance.now() - start),
    };
  }

  const generator = await loadNeuralModel(
    engineId,
    onModelProgress || (() => undefined)
  );

  const formattedPrompt = buildConversationPrompt(history, prompt);
  const output = await generator(formattedPrompt, {
    max_new_tokens: 220,
    temperature: 0.7,
    do_sample: true,
    repetition_penalty: 1.15,
  });

  const generatedText =
    output?.[0]?.generated_text?.trim() ||
    'Model selesai memproses tetapi tidak menghasilkan teks. Silakan coba ulangi pertanyaan dengan kalimat yang lebih spesifik.';

  return {
    text: generatedText,
    engineLabel: meta.shortName,
    durationMs: Math.round(performance.now() - start),
  };
}
