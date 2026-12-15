import { AI_ENGINES, type ChatMessage } from '../types/chat';

// Pure JS safe arithmetic evaluator (supports calculator percentages like 555000 - 15%)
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
    const tokens = normalized.match(/(\d+(?:\.\d+)?|[+\-*/()%^])/g);
    if (!tokens || tokens.length === 0) return null;

    let pos = 0;
    const peek = () => tokens[pos];
    const consume = () => tokens[pos++];

    interface CalcVal {
      value: number;
      isPercent: boolean;
    }

    const parsePrimary = (): CalcVal => {
      const tok = peek();
      if (tok === '(') {
        consume();
        const inner = parseAddSub();
        if (peek() !== ')') throw new Error('Kurung tidak seimbang');
        consume();
        if (peek() === '%') {
          consume();
          return { value: inner.value / 100, isPercent: true };
        }
        return { value: inner.value, isPercent: false };
      }
      if (tok === '-') {
        consume();
        const inner = parsePrimary();
        return { value: -inner.value, isPercent: inner.isPercent };
      }
      if (tok === '+') {
        consume();
        return parsePrimary();
      }
      if (tok && /^\d+(\.\d+)?$/.test(tok)) {
        consume();
        const num = parseFloat(tok);
        if (peek() === '%') {
          consume();
          return { value: num / 100, isPercent: true };
        }
        return { value: num, isPercent: false };
      }
      throw new Error('Ekspresi tidak valid');
    };

    const parsePower = (): CalcVal => {
      let left = parsePrimary();
      while (peek() === '^') {
        consume();
        const right = parsePrimary();
        left = { value: Math.pow(left.value, right.value), isPercent: false };
      }
      return left;
    };

    const parseMulDiv = (): CalcVal => {
      let left = parsePower();
      while (peek() === '*' || peek() === '/') {
        const op = consume();
        const right = parsePower();
        if (op === '/') {
          if (right.value === 0) throw new Error('Pembagian dengan nol');
          left = { value: left.value / right.value, isPercent: false };
        } else {
          left = { value: left.value * right.value, isPercent: false };
        }
      }
      return left;
    };

    const parseAddSub = (): CalcVal => {
      let left = parseMulDiv();
      while (peek() === '+' || peek() === '-') {
        const op = consume();
        const right = parseMulDiv();
        if (right.isPercent) {
          left = {
            value:
              op === '+'
                ? left.value * (1 + right.value)
                : left.value * (1 - right.value),
            isPercent: false,
          };
        } else {
          left = {
            value: op === '+' ? left.value + right.value : left.value - right.value,
            isPercent: false,
          };
        }
      }
      return left;
    };

    const result = parseAddSub();
    if (pos !== tokens.length || !Number.isFinite(result.value)) return null;

    const formatted = Number.isInteger(result.value)
      ? result.value.toLocaleString('id-ID')
      : Number(result.value.toFixed(6)).toLocaleString('id-ID', { maximumFractionDigits: 6 });

    return `Hasil perhitungan \`${normalized}\` adalah **${formatted}**.`;
  } catch {
    return null;
  }
}

function extractContextMemory(history: ChatMessage[]) {
  const userMessages = history.filter((m) => m.role === 'user');

  let userName: string | null = null;
  for (const msg of userMessages) {
    const nameMatch = msg.content.match(
      /(?:nama saya|panggil saya|saya bernama|nama aku|panggil aku)\s+([A-Z][a-zA-Z]{1,20})/i
    );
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
    topics: Array.from(keywords).slice(0, 8),
    hasPriorFileContext: history.length > 0,
  };
}

function tryUnitConversion(lower: string): string | null {
  const unitMatch = lower.match(
    /(\d+(?:[.,]\d+)?)\s*(km|m|cm|mm|ton|kg|g|mg|tb|gb|mb|kb|c|f|k|jam|menit|detik)\s*(?:ke|to|=|dalam|jadi)\s*(km|m|cm|mm|ton|kg|g|mg|tb|gb|mb|kb|c|f|k|jam|menit|detik)\b/i
  );
  if (!unitMatch) return null;

  const val = parseFloat(unitMatch[1].replace(',', '.'));
  const from = unitMatch[2].toLowerCase();
  const to = unitMatch[3].toLowerCase();
  let converted: number | null = null;

  const lengthFactors: Record<string, number> = { km: 1000, m: 1, cm: 0.01, mm: 0.001 };
  const weightFactors: Record<string, number> = { ton: 1000000, kg: 1000, g: 1, mg: 0.001 };
  const dataFactors: Record<string, number> = {
    tb: 1024 * 1024 * 1024,
    gb: 1024 * 1024,
    mb: 1024,
    kb: 1,
  };
  const timeFactors: Record<string, number> = { jam: 3600, menit: 60, detik: 1 };

  if (from in lengthFactors && to in lengthFactors) {
    converted = (val * lengthFactors[from]) / lengthFactors[to];
  } else if (from in weightFactors && to in weightFactors) {
    converted = (val * weightFactors[from]) / weightFactors[to];
  } else if (from in dataFactors && to in dataFactors) {
    converted = (val * dataFactors[from]) / dataFactors[to];
  } else if (from in timeFactors && to in timeFactors) {
    converted = (val * timeFactors[from]) / timeFactors[to];
  } else if (from === 'c' && to === 'f') {
    converted = (val * 9) / 5 + 32;
  } else if (from === 'f' && to === 'c') {
    converted = ((val - 32) * 5) / 9;
  } else if (from === 'c' && to === 'k') {
    converted = val + 273.15;
  } else if (from === 'k' && to === 'c') {
    converted = val - 273.15;
  }

  if (converted === null || !Number.isFinite(converted)) return null;
  return `${val} ${from.toUpperCase()} = **${Number(converted.toFixed(6)).toLocaleString('id-ID', {
    maximumFractionDigits: 6,
  })} ${to.toUpperCase()}**.`;
}

function runInstantLocalNlp(prompt: string, history: ChatMessage[]): string {
  const q = prompt.trim();
  const lower = q.toLowerCase();
  const mem = extractContextMemory(history);

  // 1. Safe math calculation
  const mathAnswer = tryEvaluateMath(q);
  if (mathAnswer) {
    return mathAnswer;
  }

  // 2. Unit conversions
  const unitAnswer = tryUnitConversion(lower);
  if (unitAnswer) {
    return unitAnswer;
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

  // 4. Word & character counter
  if (/^(hitung kata|jumlah kata|jumlah huruf|hitung huruf)\s*:/i.test(q)) {
    const body = q.replace(/^(hitung kata|jumlah kata|jumlah huruf|hitung huruf)\s*:\s*/i, '').trim();
    const words = body ? body.split(/\s+/).length : 0;
    const chars = body.length;
    const charsNoSpace = body.replace(/\s+/g, '').length;
    return [
      'Hasil analisis panjang teks:',
      `- Jumlah kata: **${words}** kata`,
      `- Jumlah karakter (dengan spasi): **${chars}** karakter`,
      `- Jumlah karakter (tanpa spasi): **${charsNoSpace}** karakter`,
    ].join('\n');
  }

  // 5. Context recall / resume file conversation queries
  if (
    /\b(ringkas|rangkum|kesimpulan|tadi|sebelumnya|riwayat|konteks|lanjut|ingat|siapa nama)\b/.test(
      lower
    ) &&
    !/^(ringkas|rangkum|summarize)\s*:/i.test(q)
  ) {
    if (/\bsiapa nama\b/.test(lower) && mem.userName) {
      return `Nama Anda yang tercatat dalam konteks percakapan ini adalah **${mem.userName}**.`;
    }
    if (mem.hasPriorFileContext) {
      const userSamples = history
        .filter((m) => m.role === 'user')
        .slice(-4)
        .map(
          (m, i) =>
            `${i + 1}. "${m.content.slice(0, 120)}${m.content.length > 120 ? '...' : ''}"`
        )
        .join('\n');
      return [
        `Berikut ringkasan konteks aktif (${mem.totalTurns} pesan tersimpan${
          mem.userName ? `, atas nama ${mem.userName}` : ''
        }):`,
        '',
        userSamples,
        '',
        mem.topics.length > 0 ? `Kata kunci topik: ${mem.topics.join(', ')}.` : '',
        'Silakan ketik pertanyaan atau instruksi lanjutan Anda.',
      ]
        .filter(Boolean)
        .join('\n');
    }
  }

  // 6. Summarize pasted long text
  if (
    /^(ringkas|rangkum|summarize)\s*:/i.test(q) ||
    (lower.includes('ringkas') && q.length > 140)
  ) {
    const body = q.replace(/^(ringkas|rangkum|summarize)\s*:?\s*/i, '').trim();
    const sentences = body
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 12);
    if (sentences.length >= 2) {
      const picked = sentences.slice(0, Math.min(3, sentences.length));
      return ['Ringkasan poin utama dari teks Anda:', ...picked.map((s) => `- ${s}`)].join('\n');
    }
    if (body.length > 20) {
      return `Ringkasan singkat:\n- ${body}`;
    }
  }

  // 7. Greetings & "apa kabar"
  if (
    /^(halo|hai|hi|hello|pagi|siang|sore|malam|selamat pagi|selamat siang|selamat sore|selamat malam|assalamualaikum|permisi)\b/i.test(
      lower
    ) ||
    /\bapa kabar\b/i.test(lower)
  ) {
    const greeting = mem.userName ? `Halo ${mem.userName}!` : 'Halo!';
    if (/\bapa kabar\b/i.test(lower)) {
      return `${greeting} Kabar baik, terima kasih sudah menyapa. Asisten AI lokal di perangkat Anda siap membantu. Ada yang ingin kita kerjakan hari ini?`;
    }
    if (mem.hasPriorFileContext) {
      return `${greeting} Konteks obrolan sebelumnya (${mem.totalTurns} pesan) sudah dimuat ke memori lokal. Ada bagian yang ingin kita lanjutkan sekarang?`;
    }
    return `${greeting} Saya berjalan 100% lokal di perangkat Anda tanpa mengirim data ke server luar. Anda bisa mulai bertanya, menghitung cepat, meringkas catatan, atau membuka file chat lama untuk dilanjutkan.`;
  }

  // 8. Polite thanks & acknowledgments
  if (
    /^(terima kasih|makasih|thanks|thank you|oke|ok|sip|baik|siap|mantap|noted|paham)\b[!.\s]*$/i.test(
      lower
    )
  ) {
    if (/\b(terima kasih|makasih|thanks|thank you)\b/i.test(lower)) {
      return `Sama-sama${mem.userName ? `, ${mem.userName}` : ''}! Jika ada catatan, perhitungan, atau pertanyaan lain yang ingin diproses secara lokal, silakan tulis saja.`;
    }
    return 'Siap! Silakan lanjutkan instruksi atau pertanyaan Anda berikutnya.';
  }

  // 9. Identity & capability queries
  if (
    /\b(siapa kamu|kamu siapa|apa fungsi|bisa apa saja|bisa bantu apa|apakah offline|cara kerja)\b/i.test(
      lower
    ) &&
    q.length < 100
  ) {
    return [
      'Saya adalah asisten **AI Lokal Pribadi** (Mode Ringan Instan) yang berbahasa Indonesia dan berjalan langsung di perangkat Anda tanpa mengirim isi obrolan ke server luar.',
      '',
      'Hal yang bisa langsung saya bantu dengan akurat:',
      '- **Hitung & Konversi Cepat**: misalnya `(185000 * 3) - 15%` atau `5 km ke m`.',
      '- **Ringkasan & Analisis Teks**: awali dengan `ringkas: [teks]` atau `hitung kata: [teks]`.',
      '- **Checklist & Draf Surat/Email**: misalnya `buatkan checklist rencana belajar`.',
      '- **Riwayat File Lokal**: membaca ulang konteks file `.json` / `.aichat` yang Anda buka.',
    ].join('\n');
  }

  // 10. Structured checklist / outline
  if (/\b(checklist|daftar tugas|to-do|todo|rencana|jadwal|poin)\b/.test(lower)) {
    const topic =
      q.replace(/buatkan|buat|tolong|daftar tugas|checklist|rencana/gi, '').trim() ||
      'kegiatan Anda';
    return [
      `Draf checklist awal untuk **${topic}**:`,
      '1. Tentukan tujuan utama dan batas waktu selesai.',
      '2. Pecah pekerjaan menjadi 3 langkah kecil yang bisa langsung dikerjakan hari ini.',
      '3. Siapkan bahan, catatan, atau file referensi yang dibutuhkan.',
      '4. Kerjakan prioritas pertama selama 25 menit tanpa gangguan.',
      '5. Simpan progres atau catatan hasilnya ke file lokal Anda.',
      '',
      'Jika ingin disesuaikan dengan konteks spesifik, tuliskan detail langkah yang sudah Anda miliki.',
    ].join('\n');
  }

  // 11. Structured formal email / letter draft
  if (/\b(email|surat|pesan resmi|chat sopan)\b/.test(lower)) {
    const topic =
      q.replace(/buatkan|buat|tolong|draf|email|surat/gi, '').trim() || 'keperluan kerja';
    return [
      `Berikut kerangka draf pesan untuk **${topic}**:`,
      '',
      `Subjek: Pembaruan Terkait ${topic.charAt(0).toUpperCase() + topic.slice(1)}`,
      '',
      'Yth. Bapak/Ibu [Nama Penerima],',
      '',
      `Melalui pesan ini, saya ingin menyampaikan informasi terkait ${topic}. [Tuliskan inti keperluan atau progres terbaru Anda secara ringkas di bagian ini].`,
      '',
      'Apabila ada hal yang perlu didiskusikan lebih lanjut, saya siap menyesuaikan jadwal. Terima kasih atas waktu dan perhatiannya.',
      '',
      'Hormat saya,',
      `${mem.userName || '[Nama Anda]'}`,
    ].join('\n');
  }

  // 12. Contextual fallback when prior file context exists
  if (mem.hasPriorFileContext && mem.topics.length > 0) {
    return [
      `Catatan diterima (${
        mem.userName ? `${mem.userName}, ` : ''
      }konteks aktif memiliki ${mem.totalTurns} pesan dengan topik: ${mem.topics
        .slice(0, 5)
        .join(', ')}).`,
      '',
      'Mode Ringan Instan menjaga jawaban tetap akurat dalam Bahasa Indonesia menggunakan pemrosesan lokal terstruktur.',
      '',
      'Perintah yang bisa langsung dipakai:',
      '- Matematika & diskon: contoh `(185000 * 3) - 15%` atau `125000 * 0.15`.',
      '- Konversi satuan: contoh `5 km ke m`, `32 c ke f`, atau `2 gb ke mb`.',
      '- Ringkasan & analisis teks: `ringkas: [teks]` atau `hitung kata: [teks]`.',
      '- Pembuatan draf: `buatkan checklist ...` atau `buatkan draf email ...`.',
    ].join('\n');
  }

  return [
    `Pesan Anda ("${q.slice(0, 90)}${q.length > 90 ? '...' : ''}") telah diterima secara lokal.`,
    '',
    'Anda menggunakan **Mode Ringan Instan** (0 MB, 100% offline & Bahasa Indonesia). Perintah yang bisa langsung dipakai:',
    '- **Kalkulator & Persen**: contoh `(185000 * 3) - 15%` atau `250 * 12`.',
    '- **Konversi Satuan**: contoh `5 km ke m`, `32 c ke f`, atau `2 gb ke mb`.',
    '- **Ringkas / Hitung Kata**: awali dengan `ringkas: [teks]` atau `hitung kata: [teks]`.',
    '- **Draf Cepat**: ketik `buatkan checklist ...` atau `buatkan draf email ...`.',
  ].join('\n');
}

export async function generateLocalAiReply(options: {
  prompt: string;
  history: ChatMessage[];
}): Promise<{ text: string; engineLabel: string; durationMs: number }> {
  const start = performance.now();
  const { prompt, history } = options;
  const meta = AI_ENGINES['instant-nlp'];

  await new Promise((resolve) => setTimeout(resolve, 60));
  const text = runInstantLocalNlp(prompt, history);

  return {
    text,
    engineLabel: meta.shortName,
    durationMs: Math.round(performance.now() - start),
  };
}
