export interface QueuedChatMessage {
  clientId: string;
  spaceId: string;
  senderId: string;
  content: string;
  replyToId: string | null;
  createdAt: string;
}

const DB_NAME = 'spaira-offline-db';
const DB_VERSION = 1;
const STORE_QUEUE = 'message_queue';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_QUEUE)) {
        db.createObjectStore(STORE_QUEUE, { keyPath: 'clientId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function enqueueOfflineMessage(msg: QueuedChatMessage): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_QUEUE, 'readwrite');
    tx.objectStore(STORE_QUEUE).put(msg);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function getQueuedMessages(spaceId: string): Promise<QueuedChatMessage[]> {
  const db = await openDb();
  const items = await new Promise<QueuedChatMessage[]>((resolve, reject) => {
    const tx = db.transaction(STORE_QUEUE, 'readonly');
    const req = tx.objectStore(STORE_QUEUE).getAll();
    req.onsuccess = () => resolve((req.result as QueuedChatMessage[]) || []);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return items.filter((m) => m.spaceId === spaceId);
}

export async function removeQueuedMessage(clientId: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_QUEUE, 'readwrite');
    tx.objectStore(STORE_QUEUE).delete(clientId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}
