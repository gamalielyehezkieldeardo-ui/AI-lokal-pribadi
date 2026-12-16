export type AiEngineId = 'gemma-3-270m-webgpu' | 'gemma-3-270m-wasm';

export type GemmaModelStatus =
  | 'checking'
  | 'idle'
  | 'downloading'
  | 'loading'
  | 'ready'
  | 'error';

export interface WebGPUCapabilityInfo {
  checked: boolean;
  supported: boolean;
  fp16Supported: boolean;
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
  approxSizeLabel: string;
  approxBytes: number;
  sizeLabel: string;
  modelRef: string;
  description: string;
}

export const GEMMA_WEBGPU_MODEL_ID = 'onnx-community/gemma-3-270m-it-ONNX';
export const GEMMA_WASM_MODEL_URL =
  'https://huggingface.co/unsloth/gemma-3-270m-it-GGUF/resolve/main/gemma-3-270m-it-Q4_K_M.gguf';

export const AI_ENGINES: Record<AiEngineId, EngineMetadata> = {
  'gemma-3-270m-webgpu': {
    id: 'gemma-3-270m-webgpu',
    name: 'Gemma 3 270M (WebGPU)',
    shortName: 'Gemma 3 270M (WebGPU)',
    approxSizeLabel: '~280 MB',
    approxBytes: 280 * 1024 * 1024,
    sizeLabel: '~280 MB · WebGPU GPU · Bahasa Indonesia',
    modelRef: GEMMA_WEBGPU_MODEL_ID,
    description:
      'Model Gemma 3 270M terkuantisasi (q4f16/q4) yang aktif otomatis menggunakan akselerasi WebGPU pada perangkat yang mendukung.',
  },
  'gemma-3-270m-wasm': {
    id: 'gemma-3-270m-wasm',
    name: 'Gemma 3 270M (WASM)',
    shortName: 'Gemma 3 270M (WASM)',
    approxSizeLabel: '~250 MB',
    approxBytes: 250 * 1024 * 1024,
    sizeLabel: '~250 MB · CPU WASM · Bahasa Indonesia',
    modelRef: GEMMA_WASM_MODEL_URL,
    description:
      'Model Gemma 3 270M (Q4_K_M) yang aktif otomatis via WebAssembly CPU saat perangkat belum mendukung WebGPU.',
  },
};
