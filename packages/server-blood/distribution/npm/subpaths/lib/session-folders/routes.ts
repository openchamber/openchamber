import { folderChangesBodySchema } from './folder-changes.js';
import { createSessionFoldersStore, SessionFoldersError, isObjectRecord,
  isStoredFolderSnapshot, isPositiveRevision, MAX_SESSION_FOLDERS_BODY_BYTES } from './store.js';
import type { registerSessionFoldersRoutes as Register } from '../../../contracts/lib/session-folders/routes.js';

export const registerSessionFoldersRoutes: typeof Register = (app, dependencies) => {
  const store = 'store' in dependencies ? dependencies.store : createSessionFoldersStore(dependencies);
  const path = '/api/session-folders';
  function failure(res: Parameters<Parameters<typeof app.get>[1]>[1], error: unknown, action = 'write') {
    const status = error instanceof SessionFoldersError ? error.status : 500;
    return res.status(status).json({ error: error instanceof Error ? error.message : `Failed to ${action} session folders` });
  }
  app.get(path, async (_req, res) => {
    try { return res.json(await store.readSnapshot()); }
    catch (error) { return failure(res, error, 'read'); }
  });
  app.post(path, async ({ body }, res) => {
    if (!isObjectRecord(body)) return res.status(400).json({ error: 'Body must be an object' });
    if (!isStoredFolderSnapshot(body)) return res.status(400).json({ error: 'Invalid session folders payload' });
    if (Buffer.byteLength(JSON.stringify(body, null, 2)) > MAX_SESSION_FOLDERS_BODY_BYTES) return res.status(413).json({ error: 'Payload too large' });
    if (!isPositiveRevision(body.updatedAt)) return res.status(400).json({ error: 'updatedAt must be a positive finite number' });
    try {
      await store.mergeWholeCopy(body);
      return res.json({ success: true });
    } catch (error) { return failure(res, error); }
  });
  app.patch(path, async ({ body }, res) => {
    const parsed = folderChangesBodySchema.safeParse(body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid session folder changes' });
    try {
      const { snapshot, exists } = await store.applyChanges(parsed.data.changes);
      return res.json({ ...snapshot, exists });
    } catch (error) { return failure(res, error); }
  });
};
