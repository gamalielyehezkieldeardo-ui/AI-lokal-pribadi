export type AiEngineId = 'instant-nlp' | 'lamini-flan-t5-77m' | 'flan-t5-small';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  engineLabel?: string;
  durationMs?: number;
}

export interface ChatFilePayload {
  format: 'ai-lokal-pribadi-v1';
  title: string;
  createdAt: string;
  updatedAt: string;
  engine: AiEngineId;
  messages: ChatMessage[];
}

export interface DownloadedFileRecord {
  id: string;
  filename: string;
  format: 'json' | 'aichat' | 'txt';
  savedAt: string;
  hasPhysicalHandle: boolean;
}

export interface ChatSessionRecord {
  id: string;
  title: string;
  filename: string;
  createdAt: string;
  updatedAt: string;
  engine: AiEngineId;
  messages: ChatMessage[];
  downloadedFiles: DownloadedFileRecord[];
}

export interface ModelLoadState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  progress: number;
  progressText: string;
  cachedOffline: boolean;
  errorMessage?: string;
}

export interface EngineMetadata {
  id: AiEngineId;
  name: string;
  shortName: string;
  sizeLabel: string;
  description: string;
  hfModelId?: string;
}

export const AI_ENGINES: Record<AiEngineId, EngineMetadata> = {
  'instant-nlp': {
    id: 'instant-nlp',
    name: 'Mode Ringan Instan',
    shortName: 'Ringan Instan',
    sizeLabel: '0 MB · Tanpa Unduhan',
    description:
      'Mesin NLP lokal JavaScript yang langsung siap dipakai offline, membaca konteks file chat, kalkulasi, ringkasan, dan draf cepat di HP RAM terbatas.',
  },
  'lamini-flan-t5-77m': {
    id: 'lamini-flan-t5-77m',
    name: 'LaMini-Flan-T5 77M (WASM)',
    shortName: 'LaMini 77M',
    sizeLabel: '~77 MB · Neural WASM',
    description:
      'Model instruksi neural ringan berbasis WebAssembly CPU (kompatibel Firefox & Chrome tanpa WebGPU). Diunduh sekali, lalu tersimpan di cache untuk offline total.',
    hfModelId: 'Xenova/LaMini-Flan-T5-77M',
  },
  'flan-t5-small': {
    id: 'flan-t5-small',
    name: 'Flan-T5 Small (WASM)',
    shortName: 'Flan-T5 Small',
    sizeLabel: '~60 MB · Neural WASM',
    description:
      'Alternatif model neural ringkas untuk tanya jawab, terjemahan sederhana, dan ringkasan teks secara lokal di perangkat.',
    hfModelId: 'Xenova/flan-t5-small',
  },
};
