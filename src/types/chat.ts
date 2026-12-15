export type AiEngineId = 'instant-nlp';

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
  description: string;
}

export const AI_ENGINES: Record<AiEngineId, EngineMetadata> = {
  'instant-nlp': {
    id: 'instant-nlp',
    name: 'Mode Ringan Instan',
    shortName: 'Ringan Instan',
    sizeLabel: '0 MB · Bahasa Indonesia',
    description:
      'Mesin AI lokal Bahasa Indonesia yang langsung siap dipakai 100% offline tanpa unduhan, membaca konteks file chat, kalkulasi, konversi, ringkasan, dan draf cepat.',
  },
};
