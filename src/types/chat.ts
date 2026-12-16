export type AiEngineId = 'lamini-flan-t5' | 'flan-t5-small';

export type ModelStatus =
  | 'checking'
  | 'idle'
  | 'downloading'
  | 'loading'
  | 'ready'
  | 'error';

export interface ModelRuntimeState {
  status: ModelStatus;
  progress: number; // 0..100
  loadedBytes: number;
  totalBytes: number;
  statusText: string;
  cachedOffline: boolean;
  errorMessage?: string;
}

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

export interface EngineMetadata {
  id: AiEngineId;
  name: string;
  shortName: string;
  approxSizeLabel: string;
  approxBytes: number;
  sizeLabel: string;
  modelRef: string;
  cacheSlug: string;
  description: string;
}

export const LAMINI_FLAN_T5_MODEL_ID = 'Xenova/LaMini-Flan-T5-248M';
export const FLAN_T5_SMALL_MODEL_ID = 'Xenova/flan-t5-small';

export const AI_ENGINES: Record<AiEngineId, EngineMetadata> = {
  'lamini-flan-t5': {
    id: 'lamini-flan-t5',
    name: 'LaMini-Flan-T5',
    shortName: 'LaMini-Flan-T5',
    approxSizeLabel: '~260 MB',
    approxBytes: 262 * 1024 * 1024,
    sizeLabel: '~260 MB · Local ONNX · Balanced Quality',
    modelRef: LAMINI_FLAN_T5_MODEL_ID,
    cacheSlug: 'LaMini-Flan-T5-248M',
    description:
      'Instruction-tuned LaMini-Flan-T5 (248M, q8 quantized) running completely offline in your browser with stronger reasoning and helpful responses.',
  },
  'flan-t5-small': {
    id: 'flan-t5-small',
    name: 'Flan-T5 Small',
    shortName: 'Flan-T5 Small',
    approxSizeLabel: '~91 MB',
    approxBytes: 91 * 1024 * 1024,
    sizeLabel: '~91 MB · Local ONNX · Ultra Lightweight',
    modelRef: FLAN_T5_SMALL_MODEL_ID,
    cacheSlug: 'flan-t5-small',
    description:
      'Compact Flan-T5 Small (80M, q8 quantized) designed for fast downloads, low memory usage, and quick local replies on mobile and laptop.',
  },
};
