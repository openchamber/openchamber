import { withSettingsFileLock } from '@openchamber/web/server/lib/settings/settings-lock.js';
import { publishSettingsFile } from '@openchamber/web/server/lib/settings/settings-publication.js';
import { parseJsonFileText } from '@openchamber/web/server/lib/shared/json-values.js';
import { readJsonObjectForUpdate, replaceFileWithRetry } from './windows-file-replace.mjs';

export { parseJsonFileText };

export const mutateDesktopSettings = (filePath, mutate) => withSettingsFileLock(filePath, async () => {
  const current = await readJsonObjectForUpdate(filePath, { parse: parseJsonFileText });
  const next = await mutate(current);
  await publishSettingsFile(filePath, JSON.stringify(next ?? current, null, 2), { replaceFile: replaceFileWithRetry });
});
