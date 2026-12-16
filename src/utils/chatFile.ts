import type { AiEngineId, ChatFilePayload, ChatMessage } from '../types/chat';

export interface FileSystemWritableFileStreamLike {
  write(data: string | Blob): Promise<void>;
  close(): Promise<void>;
}

export interface FileSystemFileHandleLike {
  name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<FileSystemWritableFileStreamLike>;
  remove?: () => Promise<void>;
  queryPermission?: (descriptor: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (descriptor: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
}

declare global {
  interface Window {
    showSaveFilePicker?: (options?: {
      suggestedName?: string;
      types?: Array<{
        description: string;
        accept: Record<string, string[]>;
      }>;
    }) => Promise<FileSystemFileHandleLike>;
    showOpenFilePicker?: (options?: {
      multiple?: boolean;
      types?: Array<{
        description: string;
        accept: Record<string, string[]>;
      }>;
    }) => Promise<FileSystemFileHandleLike[]>;
    launchQueue?: {
      setConsumer: (
        consumer: (launchParams: {
          files?: FileSystemFileHandleLike[];
        }) => void | Promise<void>
      ) => void;
    };
  }
}

export function supportsFileSystemAccess(): boolean {
  return typeof window !== 'undefined' && typeof window.showSaveFilePicker === 'function';
}

export function supportsOpenFilePicker(): boolean {
  return typeof window !== 'undefined' && typeof window.showOpenFilePicker === 'function';
}

export function sanitizeBaseFilename(name: string): string {
  const cleaned = name
    .replace(/\.(json|aichat|txt)$/i, '')
    .trim()
    .replace(/[^a-zA-Z0-9-_\s]/g, '')
    .replace(/\s+/g, '-')
    .toLowerCase();
  return cleaned || 'local-chat';
}

export function serializeChatJson(
  title: string,
  messages: ChatMessage[],
  engine: AiEngineId,
  createdAt?: string
): string {
  const now = new Date().toISOString();
  const payload: ChatFilePayload = {
    format: 'ai-lokal-pribadi-v1',
    title: sanitizeBaseFilename(title),
    createdAt: createdAt || messages[0]?.timestamp || now,
    updatedAt: now,
    engine,
    messages,
  };
  return JSON.stringify(payload, null, 2);
}

export function serializeChatTxt(title: string, messages: ChatMessage[]): string {
  const header = [
    `LOCAL PRIVATE AI — CONVERSATION ARCHIVE`,
    `File: ${title}`,
    `Exported: ${new Date().toLocaleString('en-US')}`,
    `Total Messages: ${messages.length}`,
    `${'='.repeat(48)}`,
    '',
  ].join('\n');

  const body = messages
    .map((msg) => {
      const time = new Date(msg.timestamp).toLocaleString('en-US', {
        dateStyle: 'short',
        timeStyle: 'short',
      });
      const speaker = msg.role === 'user' ? 'You' : `Local AI (${msg.engineLabel || 'Local'})`;
      return `[${time}] ${speaker}:\n${msg.content}\n`;
    })
    .join('\n');

  return `${header}${body}`;
}

export async function pickSaveFileHandle(
  suggestedName: string,
  format: 'json' | 'aichat' | 'txt' = 'json'
): Promise<FileSystemFileHandleLike> {
  if (!window.showSaveFilePicker) {
    throw new Error('This browser does not support the File System Access API');
  }
  const base = sanitizeBaseFilename(suggestedName);
  const normalized = suggestedName.toLowerCase().endsWith(`.${format}`)
    ? suggestedName
    : `${base}.${format}`;

  const acceptMap: Record<string, Record<string, string[]>> = {
    json: { 'application/json': ['.json'] },
    aichat: { 'application/json': ['.aichat'] },
    txt: { 'text/plain': ['.txt'] },
  };

  return window.showSaveFilePicker({
    suggestedName: normalized,
    types: [
      {
        description:
          format === 'txt'
            ? 'Text Chat Transcript (.txt)'
            : 'Local AI Chat File (.json, .aichat)',
        accept: acceptMap[format],
      },
    ],
  });
}

export async function pickOpenChatFileHandle(): Promise<FileSystemFileHandleLike | null> {
  if (!window.showOpenFilePicker) {
    return null;
  }
  const handles = await window.showOpenFilePicker({
    multiple: false,
    types: [
      {
        description: 'Local AI Chat File (.json, .aichat, .txt)',
        accept: {
          'application/json': ['.json', '.aichat'],
          'text/plain': ['.txt'],
        },
      },
    ],
  });
  return handles[0] || null;
}

export async function writeContentToFileHandle(
  handle: FileSystemFileHandleLike,
  content: string
): Promise<boolean> {
  if (handle.queryPermission && handle.requestPermission) {
    let status = await handle.queryPermission({ mode: 'readwrite' });
    if (status !== 'granted') {
      status = await handle.requestPermission({ mode: 'readwrite' });
    }
    if (status !== 'granted') {
      return false;
    }
  }
  const writable = await handle.createWritable();
  await writable.write(content);
  await writable.close();
  return true;
}

export async function deletePhysicalFileHandle(handle: FileSystemFileHandleLike): Promise<boolean> {
  try {
    if (handle.queryPermission && handle.requestPermission) {
      let status = await handle.queryPermission({ mode: 'readwrite' });
      if (status !== 'granted') {
        status = await handle.requestPermission({ mode: 'readwrite' });
      }
      if (status !== 'granted') {
        return false;
      }
    }
    if (typeof handle.remove === 'function') {
      await handle.remove();
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function downloadTextFile(filename: string, content: string, mimeType = 'application/json'): void {
  const blob = new Blob([content], { type: `${mimeType};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, 150);
}

export interface ParsedChatResult {
  title: string;
  engine?: AiEngineId;
  createdAt?: string;
  messages: ChatMessage[];
}

export function parseImportedChatFile(filename: string, rawText: string): ParsedChatResult {
  const trimmed = rawText.trim();
  const baseTitle = filename.replace(/\.(json|aichat|txt)$/i, '') || 'restored-chat';

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as Partial<ChatFilePayload> | ChatMessage[];
      const rawMessages = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed.messages)
        ? parsed.messages
        : null;

      if (rawMessages && rawMessages.length > 0) {
        const messages: ChatMessage[] = rawMessages
          .filter(
            (m): m is ChatMessage =>
              Boolean(m) &&
              (m.role === 'user' || m.role === 'assistant') &&
              typeof m.content === 'string' &&
              m.content.trim().length > 0
          )
          .map((m, idx) => ({
            id: typeof m.id === 'string' && m.id ? m.id : `imported-${Date.now()}-${idx}`,
            role: m.role,
            content: m.content,
            timestamp:
              typeof m.timestamp === 'string' && !Number.isNaN(Date.parse(m.timestamp))
                ? m.timestamp
                : new Date().toISOString(),
            engineLabel: typeof m.engineLabel === 'string' ? m.engineLabel : undefined,
          }));

        if (messages.length > 0) {
          const payloadObj = Array.isArray(parsed) ? undefined : parsed;
          const parsedEngine: AiEngineId =
            payloadObj?.engine === 'flan-t5-small' ? 'flan-t5-small' : 'lamini-flan-t5';
          return {
            title: payloadObj?.title || baseTitle,
            engine: parsedEngine,
            createdAt: payloadObj?.createdAt,
            messages,
          };
        }
      }
    } catch {
      // Fallback to plain text parser below
    }
  }

  const lines = rawText.split(/\r?\n/);
  const messages: ChatMessage[] = [];
  let currentRole: 'user' | 'assistant' | null = null;
  let buffer: string[] = [];

  const flush = () => {
    if (currentRole && buffer.length > 0) {
      const content = buffer.join('\n').trim();
      if (content) {
        messages.push({
          id: `txt-${Date.now()}-${messages.length}`,
          role: currentRole,
          content,
          timestamp: new Date().toISOString(),
          engineLabel: currentRole === 'assistant' ? 'Restored from File' : undefined,
        });
      }
    }
    buffer = [];
  };

  const markerRegex =
    /^(?:\[[^\]]+\]\s*)?(You|Anda|User|Pengguna|Local AI(?:\s*\([^)]+\))?|AI Lokal(?:\s*\([^)]+\))?|AI|Assistant)\s*:\s*(.*)$/i;

  for (const line of lines) {
    const match = line.match(markerRegex);
    if (match) {
      flush();
      const speaker = match[1].toLowerCase();
      currentRole =
        speaker === 'you' || speaker === 'anda' || speaker === 'user' || speaker === 'pengguna'
          ? 'user'
          : 'assistant';
      if (match[2]) {
        buffer.push(match[2]);
      }
    } else if (currentRole) {
      buffer.push(line);
    }
  }
  flush();

  if (messages.length === 0 && trimmed.length > 0) {
    messages.push({
      id: `txt-raw-${Date.now()}`,
      role: 'user',
      content: trimmed,
      timestamp: new Date().toISOString(),
    });
  }

  if (messages.length === 0) {
    throw new Error('This file does not contain any readable chat messages.');
  }

  return {
    title: baseTitle,
    messages,
  };
}
