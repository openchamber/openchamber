import { withSettingsFileLock } from '@openchamber/web/server/lib/settings/settings-lock.js';
import { publishSettingsFile } from '@openchamber/web/server/lib/settings/settings-publication.js';
import { readJsonObjectForUpdate, replaceFileWithRetry } from './windows-file-replace.mjs';

export { parseJsonFileText } from '@openchamber/web/server/lib/shared/json-values.js';

export const mutateDesktopSettings = (filePath, mutate) => withSettingsFileLock(filePath, async () => {
  const current = await readJsonObjectForUpdate(filePath);
  const next = await mutate(current);
  await publishSettingsFile(filePath, JSON.stringify(next ?? current, null, 2), { replaceFile: replaceFileWithRetry });
});
