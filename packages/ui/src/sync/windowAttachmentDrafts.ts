import { isElectronShell } from '@/lib/desktop';
import type { AttachedFile } from '@/stores/types/sessionTypes';
import { z } from 'zod';

const STORE = 'drafts';
const SAVED_AT = 'savedAt';
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const recordSchema = z.object({
    savedAt: z.number(),
    files: z.array(z.looseObject({
        id: z.string(), file: z.instanceof(File), dataUrl: z.string(), mimeType: z.string(),
        filename: z.string(), size: z.number(), source: z.enum(['local', 'server', 'vscode']),
        serverPath: z.string().optional(), vscodePath: z.string().optional(), vscodeSource: z.enum(['file', 'selection']).optional(),
        agentPath: z.string().optional(), sourceDocumentId: z.string().optional(), draftAttachmentId: z.string().optional(),
        saveOnSend: z.boolean().optional(), saveCopyOnSend: z.boolean().optional(),
        original: z.object({ mimeType: z.string(), dataUrl: z.string(), saveOnSend: z.boolean().optional() }).optional(),
    })),
});
let database: Promise<IDBDatabase> | undefined;

function openDatabase(): Promise<IDBDatabase> {
    return database ??= new Promise((resolve, reject) => {
        const request = indexedDB.open('openchamber-window-attachment-drafts', 1);
        request.onupgradeneeded = () => request.result.createObjectStore(STORE).createIndex(SAVED_AT, SAVED_AT);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

export async function saveWindowAttachmentDrafts(drafts: ReadonlyMap<string, AttachedFile[]>): Promise<void> {
    if (!isElectronShell()) return;
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
        const transaction = db.transaction(STORE, 'readwrite');
        const store = transaction.objectStore(STORE);
        const expired = store.index(SAVED_AT).openKeyCursor(IDBKeyRange.upperBound(Date.now() - MAX_AGE_MS, true));
        expired.onsuccess = () => {
            const cursor = expired.result;
            if (!cursor) return;
            store.delete(cursor.primaryKey);
            cursor.continue();
        };
        for (const [key, files] of drafts) {
            if (files.length) store.put({ files, savedAt: Date.now() }, key);
            else store.delete(key);
        }
        transaction.oncomplete = () => resolve();
        transaction.onabort = () => reject(transaction.error);
    });
}

export async function readWindowAttachmentDraft(key: string): Promise<AttachedFile[]> {
    if (!isElectronShell()) return [];
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
        const request = db.transaction(STORE).objectStore(STORE).get(key);
        request.onsuccess = () => {
            const record = recordSchema.safeParse(request.result).data;
            resolve(record && record.savedAt >= Date.now() - MAX_AGE_MS ? record.files : []);
        };
        request.onerror = () => reject(request.error);
    });
}
