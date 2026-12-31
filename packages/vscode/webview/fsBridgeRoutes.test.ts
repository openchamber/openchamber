import { expect, test } from 'bun:test';
import { findMissingPaths } from '@openchamber/ui/components/chat/composer/attachments/inlineMentionAttachments';
import { FilesystemError, parseFilesystemErrorReason } from '@openchamber/ui/lib/api/files-errors';
import { handleFsBridgeRequest } from './fsBridgeRoutes';

const hostError = (code: string) => Object.assign(new Error(`Unable to read '/repo/gone' (${code})`), { code });

const listThroughBridge = async (path: string, error: Error) => {
  const url = new URL(`http://localhost/api/fs/list?path=${encodeURIComponent(path)}`);
  const response = await handleFsBridgeRequest(url, url, undefined, 'GET', async () => { throw error; });
  if (!response) throw new Error('Not a filesystem route');
  const body = await response.json();
  throw new FilesystemError(body.error, { reason: parseFilesystemErrorReason(body.reason), status: response.status });
};

for (const code of ['FileNotFound', 'FileNotADirectory']) {
  test(`a mention below a folder VS Code reports as ${code} counts as missing`, async () => {
    const missing = await findMissingPaths(['/repo/gone/name'], {
      listLocalDirectory: (directory) => listThroughBridge(directory, hostError(code)),
    });
    expect([...missing]).toEqual(['/repo/gone/name']);
  });
}

test('a folder VS Code could not read for another reason proves nothing about the mention', async () => {
  const missing = await findMissingPaths(['/repo/locked/name'], {
    listLocalDirectory: (directory) => listThroughBridge(directory, hostError('NoPermissions')),
  });
  expect(missing.size).toBe(0);
});
