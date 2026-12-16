import type { ChatSessionRecord } from '../types/chat';
import { deletePhysicalFileHandle, type FileSystemFileHandleLike } from './chatFile';

const DB_NAME = 'ai-lokal-pribadi-db';
const DB_VERSION = 1;
const SESSIONS_STORE = 'sessions';
const HANDLES_STORE = 'handles';
const FALLBACK_LS_KEY = 'ai_lokal_sessions_fallback_v1';

interface HandleRecord {
  id: string;
  sessionId: string;
  kind: 'autosave' | 'downloaded';
  filename: string;
  handle: FileSystemFileHandleLike;
}

function openHistoryDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(SESSIONS_STORE)) {
        db.createObjectStore(SESSIONS_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(HANDLES_STORE)) {
        const store = db.createObjectStore(HANDLES_STORE, { keyPath: 'id' });
        store.createIndex('sessionId', 'sessionId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
  });
}

function readFallbackSessions(): ChatSessionRecord[] {
  try {
    const raw = localStorage.getItem(FALLBACK_LS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeFallbackSessions(sessions: ChatSessionRecord[]): void {
  try {
    localStorage.setItem(FALLBACK_LS_KEY, JSON.stringify(sessions));
  } catch {
    // Ignore quota errors
  }
}

export async function listChatSessions(): Promise<ChatSessionRecord[]> {
  try {
    const db = await openHistoryDb();
    const sessions = await new Promise<ChatSessionRecord[]>((resolve, reject) => {
      const tx = db.transaction(SESSIONS_STORE, 'readonly');
      const store = tx.objectStore(SESSIONS_STORE);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as ChatSessionRecord[]) || []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return sessions.sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );
  } catch {
    return readFallbackSessions().sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );
  }
}

export async function saveChatSession(session: ChatSessionRecord): Promise<void> {
  try {
    const db = await openHistoryDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(SESSIONS_STORE, 'readwrite');
      tx.objectStore(SESSIONS_STORE).put(session);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    const existing = readFallbackSessions().filter((s) => s.id !== session.id);
    writeFallbackSessions([session, ...existing]);
  }
}

export async function saveFileHandleForSession(
  sessionId: string,
  kind: 'autosave' | 'downloaded',
  filename: string,
  handle: FileSystemFileHandleLike
): Promise<void> {
  try {
    const db = await openHistoryDb();
    const id = kind === 'autosave' ? `${sessionId}::autosave` : `${sessionId}::file::${filename}`;
    const record: HandleRecord = {
      id,
      sessionId,
      kind,
      filename,
      handle,
    };
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(HANDLES_STORE, 'readwrite');
      tx.objectStore(HANDLES_STORE).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Handles cannot be serialized into localStorage
  }
}

export async function removeAutoSaveHandleForSession(sessionId: string): Promise<void> {
  try {
    const db = await openHistoryDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(HANDLES_STORE, 'readwrite');
      tx.objectStore(HANDLES_STORE).delete(`${sessionId}::autosave`);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore
  }
}

export async function getAutoSaveHandleForSession(
  sessionId: string
): Promise<FileSystemFileHandleLike | null> {
  try {
    const db = await openHistoryDb();
    const record = await new Promise<HandleRecord | undefined>((resolve, reject) => {
      const tx = db.transaction(HANDLES_STORE, 'readonly');
      const req = tx.objectStore(HANDLES_STORE).get(`${sessionId}::autosave`);
      req.onsuccess = () => resolve(req.result as HandleRecord | undefined);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return record?.handle || null;
  } catch {
    return null;
  }
}

export async function saveOpfsFileCopy(
  sessionId: string,
  filename: string,
  content: string
): Promise<void> {
  try {
    if (!navigator.storage?.getDirectory) return;
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle(`session-${sessionId}`, { create: true });
    const fileHandle = await dir.getFileHandle(filename, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(content);
    await writable.close();
  } catch {
    // Ignore OPFS errors in unsupported contexts
  }
}

export interface DeleteSessionResult {
  deletedPhysicalFiles: string[];
  deletedAppFiles: string[];
  browserDownloadNotes: string[];
}

export async function deleteChatSessionAndFiles(
  session: ChatSessionRecord
): Promise<DeleteSessionResult> {
  const deletedPhysicalFiles: string[] = [];
  const deletedAppFiles: string[] = [];
  const browserDownloadNotes: string[] = [];

  try {
    const db = await openHistoryDb();

    // 1. Fetch all FileSystemFileHandles linked to this session
    const handles = await new Promise<HandleRecord[]>((resolve, reject) => {
      const tx = db.transaction(HANDLES_STORE, 'readonly');
      const index = tx.objectStore(HANDLES_STORE).index('sessionId');
      const req = index.getAll(session.id);
      req.onsuccess = () => resolve((req.result as HandleRecord[]) || []);
      req.onerror = () => reject(req.error);
    });

    // 2. Physically delete files on disk via FileSystemFileHandle.remove()
    const deletedNamesSet = new Set<string>();
    for (const item of handles) {
      const removed = await deletePhysicalFileHandle(item.handle);
      if (removed) {
        if (!deletedNamesSet.has(item.filename)) {
          deletedPhysicalFiles.push(item.filename);
          deletedNamesSet.add(item.filename);
        }
      }
    }

    // 3. Track downloaded file records that are cleared from app
    for (const fileRec of session.downloadedFiles) {
      deletedAppFiles.push(fileRec.filename);
      if (!deletedNamesSet.has(fileRec.filename) && !fileRec.hasPhysicalHandle) {
        browserDownloadNotes.push(fileRec.filename);
      }
    }

    // 4. Delete session & handle records from IndexedDB
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([SESSIONS_STORE, HANDLES_STORE], 'readwrite');
      tx.objectStore(SESSIONS_STORE).delete(session.id);
      const handlesStore = tx.objectStore(HANDLES_STORE);
      for (const h of handles) {
        handlesStore.delete(h.id);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });

    db.close();
  } catch {
    // Fallback removal if IndexedDB failed
    const remaining = readFallbackSessions().filter((s) => s.id !== session.id);
    writeFallbackSessions(remaining);
    for (const fileRec of session.downloadedFiles) {
      deletedAppFiles.push(fileRec.filename);
    }
  }

  // 5. Remove OPFS directory & stored files for this session
  try {
    if (navigator.storage?.getDirectory) {
      const root = await navigator.storage.getDirectory();
      await root.removeEntry(`session-${session.id}`, { recursive: true });
    }
  } catch {
    // Ignore if OPFS entry does not exist
  }

  // 6. Clean fallback localStorage copy as well
  const existingFallback = readFallbackSessions().filter((s) => s.id !== session.id);
  writeFallbackSessions(existingFallback);

  return {
    deletedPhysicalFiles,
    deletedAppFiles,
    browserDownloadNotes,
  };
}
