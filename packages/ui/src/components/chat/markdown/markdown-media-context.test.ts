import { expect, test } from 'bun:test';

import { MarkdownMediaOwner } from './markdown-media-context';

for (const mode of ['document', 'local'] as const) test(`a picture or video of a ${mode} page cannot ask the app for a file on a network server`, async () => {
  const owner = new MarkdownMediaOwner({ mode, directory: '/repo' });
  for (const source of [
    '/api/fs/raw?path=%2F%2Fevil.example%2Fshare%2Fa.png&allowOutsideWorkspace=true',
    '/api/fs/raw?path=%5C%5Cevil.example%5Cshare%5Ca.png',
    '/api/fs/raw?path=%22%2F%2Fevil.example%2Fshare%2Fa.png%22',
    '/api/fs/raw?path=%27%2F%2Fevil.example%2Fshare%2Fa.png%27',
    '/api/git/status?directory=%20//evil.example/share',
    '/x/../API/fs/list?path=//evil.example/share',
  ]) {
    await expect(owner.resolve(source)).rejects.toThrow('Media source is unavailable');
    await expect(owner.resolve(source, true)).rejects.toThrow('Media source is unavailable');
  }
  for (const source of ['/api/fs/raw?path=%2Frepo%2Fa.png', 'a.png']) expect(await owner.resolve(source)).toBe(source);
  owner.dispose();
});
