export type AiEngineId = 'qwen-3-0.6b-wasm';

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
  thinkingContent?: string;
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
  modelRef: string;
  cacheSlug: string;
}

export const QWEN3_WASM_MODEL_ID = 'onnx-community/Qwen3-0.6B-ONNX';

export const AI_ENGINES: Record<AiEngineId, EngineMetadata> = {
  'qwen-3-0.6b-wasm': {
    id: 'qwen-3-0.6b-wasm',
    name: 'Qwen 3 0.6B (WASM)',
    shortName: 'Qwen 3 0.6B',
    approxSizeLabel: '~600 MB',
    approxBytes: 600 * 1024 * 1024,
    modelRef: QWEN3_WASM_MODEL_ID,
    cacheSlug: 'onnx-community/Qwen3-0.6B-ONNX/',
  },
};
