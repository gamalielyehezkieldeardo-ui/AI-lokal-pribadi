export type AiEngineId = 'gemma-3-270m-webgpu';

export type GemmaModelStatus =
  | 'checking'
  | 'unsupported'
  | 'idle'
  | 'downloading'
  | 'loading'
  | 'ready'
  | 'error';

export interface WebGPUCapabilityInfo {
  checked: boolean;
  supported: boolean;
  fp16Supported: boolean;
  reason?: string;
}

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
  modelId: string;
  description: string;
}

export const GEMMA_WEBGPU_MODEL_ID = 'onnx-community/gemma-3-270m-it-ONNX';

export const AI_ENGINES: Record<AiEngineId, EngineMetadata> = {
  'gemma-3-270m-webgpu': {
    id: 'gemma-3-270m-webgpu',
    name: 'Gemma 3 270M (WebGPU)',
    shortName: 'Gemma 3 270M (WebGPU)',
    sizeLabel: '~280 MB · WebGPU GPU · Bahasa Indonesia',
    modelId: GEMMA_WEBGPU_MODEL_ID,
    description:
      'Model bahasa Gemma 3 270M terkuantisasi (q4f16/q4) yang berjalan secara eksklusif menggunakan akselerasi WebGPU di GPU perangkat Anda.',
  },
};
