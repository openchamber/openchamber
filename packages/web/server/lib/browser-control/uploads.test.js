import { describe, expect, test } from 'bun:test';

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createUploadStore, resolveUploadFiles } from './uploads.js';

describe('upload store', () => {
  test('answers the files of a live upload by index, and nothing after two minutes', () => {
    let clock = 0;
    const store = createUploadStore({ now: () => clock });
    const file = { name: 'a.png', path: '/p/a.png', size: 3, bytes: Buffer.from('png') };
    const { token, files } = store.put([file]);

    expect(files).toEqual([{ name: 'a.png', size: 3 }]);
    expect(store.get(token, 0)).toBe(file);
    expect(store.get(token, 1)).toBeNull();
    expect(store.get('other', 0)).toBeNull();

    clock = 2 * 60 * 1000;
    expect(store.get(token, 0)).toBeNull();
  });
});

describe('upload files', () => {
  test('takes a file whose name starts with two dots and refuses one above the session folder', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-uploads-'));
    try {
      const directory = path.join(root, 'project');
      fs.mkdirSync(directory);
      fs.writeFileSync(path.join(directory, '..draft.txt'), 'in');
      fs.writeFileSync(path.join(root, 'secret.txt'), 'out');
      const read = (file) => resolveUploadFiles({ paths: [file], directory, tempDirectory: path.join(root, 'none') });
      expect((await read('..draft.txt')).map(({ name }) => name)).toEqual(['..draft.txt']);
      await expect(read('../secret.txt')).rejects.toThrow();
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
