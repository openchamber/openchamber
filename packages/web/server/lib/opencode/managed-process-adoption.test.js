import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { managedLaunchFingerprint } from './managed-process-adoption.js';

describe('the managed OpenCode launch fingerprint', () => {
  it('still adopts a worker started before its process got a name', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-fingerprint-'));
    try {
      const binary = path.join(dir, 'openchamber');
      const entry = path.join(dir, 'serve.mjs');
      await fs.writeFile(binary, 'binary');
      await fs.writeFile(entry, 'entry');
      const before = await managedLaunchFingerprint(binary, [entry, 'serve', '--port', '4096']);
      expect(await managedLaunchFingerprint(binary, ['--title=OpenCode', entry, 'serve', '--port', '4096'])).toBe(before);
      expect(await managedLaunchFingerprint(binary, [entry, 'serve', '--port', '4097'])).not.toBe(before);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});
