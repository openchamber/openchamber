import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { compactWebServer } from './compact-web-server.mjs';

test('compacts server files with and without a source map, as vendored packages ship none', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'compact-web-server-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await fs.mkdir(path.join(root, 'vendor', 'account-core'), { recursive: true });
  const mapped = path.join(root, 'mapped.js');
  await fs.writeFile(mapped, 'export const answer = 1 + 1;\n');
  await fs.writeFile(`${mapped}.map`, JSON.stringify({ version: 3, sources: ['mapped.ts'], names: [], mappings: 'AAAA' }));
  const vendored = path.join(root, 'vendor', 'account-core', 'bytes.js');
  await fs.writeFile(vendored, 'export const twice = (value) => value * 2;\n');

  await compactWebServer(root);

  for (const file of [mapped, vendored]) {
    assert.match(await fs.readFile(file, 'utf8'), /\/\/# sourceMappingURL=/);
    assert.equal(JSON.parse(await fs.readFile(`${file}.map`, 'utf8')).version, 3);
  }
});
