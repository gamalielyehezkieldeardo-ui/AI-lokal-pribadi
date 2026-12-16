export type AiEngineId = 'gemma-3-270m-wasm';

export type GemmaModelStatus =
  | 'checking'
  | 'idle'
  | 'downloading'
  | 'loading'
  | 'ready'
  | 'error';

export interface GemmaRuntimeState {
  status: GemmaModelStatus;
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
  sizeLabel: string;
  modelUrl: string;
  nCtx: number;
  description: string;
}

export const GEMMA_MODEL_URL =
  'https://huggingface.co/ggml-org/gemma-3-270m-it-GGUF/resolve/main/gemma-3-270m-it-Q4_K_M.gguf';

export const AI_ENGINES: Record<AiEngineId, EngineMetadata> = {
  'gemma-3-270m-wasm': {
    id: 'gemma-3-270m-wasm',
    name: 'Gemma 3 270M (Lokal WASM)',
    shortName: 'Gemma 3 270M (Lokal WASM)',
    sizeLabel: '~180 MB · CPU WASM · Bahasa Indonesia',
    modelUrl: GEMMA_MODEL_URL,
    nCtx: 1024,
    description:
      'Model bahasa Gemma 3 270M terkuantisasi (Q4_K_M) yang berjalan 100% di CPU perangkat lewat WebAssembly (@wllama/wllama) tanpa perlu WebGPU.',
  },
};
