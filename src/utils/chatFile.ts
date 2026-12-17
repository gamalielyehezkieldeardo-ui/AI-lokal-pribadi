import { getAppStrings, type AppStrings } from '../i18n/translations';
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

export function sanitizeBaseFilename(
  name: string,
  strings: AppStrings = getAppStrings()
): string {
  const cleaned = name
    .replace(/\.(json|aichat|txt)$/i, '')
    .trim()
    .replace(/[^a-zA-Z0-9-_\s]/g, '')
    .replace(/\s+/g, '-')
    .toLowerCase();
  return cleaned || strings.fileUtils.defaultBaseName;
}

export function serializeChatJson(
  title: string,
  messages: ChatMessage[],
  engine: AiEngineId,
  createdAt?: string,
  strings: AppStrings = getAppStrings()
): string {
  const now = new Date().toISOString();
  const payload: ChatFilePayload = {
    format: 'ai-lokal-pribadi-v1',
    title: sanitizeBaseFilename(title, strings),
    createdAt: createdAt || messages[0]?.timestamp || now,
    updatedAt: now,
    engine,
    messages,
  };
  return JSON.stringify(payload, null, 2);
}

export function serializeChatTxt(
  title: string,
  messages: ChatMessage[],
  strings: AppStrings = getAppStrings()
): string {
  const header = [
    strings.fileUtils.txtHeader,
    `${strings.fileUtils.txtFileLabel}: ${title}`,
    `${strings.fileUtils.txtExportedLabel}: ${new Date().toLocaleString(strings.locale)}`,
    `${strings.fileUtils.txtTotalMessagesLabel}: ${messages.length}`,
    `${'='.repeat(48)}`,
    '',
  ].join('\n');

  const body = messages
    .map((msg) => {
      const time = new Date(msg.timestamp).toLocaleString(strings.locale, {
        dateStyle: 'short',
        timeStyle: 'short',
      });
      const speaker =
        msg.role === 'user'
          ? strings.fileUtils.speakerUser
          : `${strings.fileUtils.speakerAssistantPrefix} (${msg.engineLabel || 'WASM'})`;
      return `[${time}] ${speaker}:\n${msg.content}\n`;
    })
    .join('\n');

  return `${header}${body}`;
}

export async function pickSaveFileHandle(
  suggestedName: string,
  format: 'json' | 'aichat' | 'txt' = 'json',
  strings: AppStrings = getAppStrings()
): Promise<FileSystemFileHandleLike> {
  if (!window.showSaveFilePicker) {
    throw new Error(strings.fileUtils.fsUnsupported);
  }
  const base = sanitizeBaseFilename(suggestedName, strings);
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
            ? strings.fileUtils.txtPickerDesc
            : strings.fileUtils.jsonPickerDesc,
        accept: acceptMap[format],
      },
    ],
  });
}

export async function pickOpenChatFileHandle(
  strings: AppStrings = getAppStrings()
): Promise<FileSystemFileHandleLike | null> {
  if (!window.showOpenFilePicker) {
    return null;
  }
  const handles = await window.showOpenFilePicker({
    multiple: false,
    types: [
      {
        description: strings.fileUtils.allPickerDesc,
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

export function parseImportedChatFile(
  filename: string,
  rawText: string,
  strings: AppStrings = getAppStrings()
): ParsedChatResult {
  const trimmed = rawText.trim();
  const baseTitle =
    filename.replace(/\.(json|aichat|txt)$/i, '') || strings.fileUtils.defaultRestoredTitle;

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
            thinkingContent:
              typeof m.thinkingContent === 'string' ? m.thinkingContent : undefined,
            timestamp:
              typeof m.timestamp === 'string' && !Number.isNaN(Date.parse(m.timestamp))
                ? m.timestamp
                : new Date().toISOString(),
            engineLabel: typeof m.engineLabel === 'string' ? m.engineLabel : undefined,
          }));

        if (messages.length > 0) {
          const payloadObj = Array.isArray(parsed) ? undefined : parsed;
          return {
            title: payloadObj?.title || baseTitle,
            engine: 'qwen-3-0.6b-wasm',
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
          engineLabel:
            currentRole === 'assistant' ? strings.fileUtils.restoredLabel : undefined,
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
    throw new Error(strings.fileUtils.noReadableMessages);
  }

  return {
    title: baseTitle,
    messages,
  };
}
