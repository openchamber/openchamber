import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveStartupUiPassword } from './ui-password-file.js';
import { hashUiPassword } from './ui-password-hash.js';

describe('startup UI password', () => {
  const uiPassword = 'example-option';
  const envPassword = 'example-environment';

  it('preserves existing sources when no file is configured', async () => {
    await expect(resolveStartupUiPassword({ uiPassword }, envPassword)).resolves.toBe(uiPassword);
    await expect(resolveStartupUiPassword({}, envPassword)).resolves.toBe(envPassword);
    await expect(resolveStartupUiPassword({}, undefined)).resolves.toBeNull();
  });

  it('uses the mounted password ahead of both fallback values', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'ui-password-'));
    try {
      const uiPasswordFile = path.join(dir, 'password');
      await writeFile(uiPasswordFile, 'example-file-password\r\n');
      await expect(resolveStartupUiPassword({ uiPassword, uiPasswordFile }, envPassword)).resolves.toBe('example-file-password');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('preserves a salted scrypt hash from the mounted file', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'ui-password-'));
    try {
      const uiPasswordFile = path.join(dir, 'password');
      const hash = hashUiPassword('file-hash-password', { N: 1024 });
      await writeFile(uiPasswordFile, `${hash}\r\n`);
      await expect(resolveStartupUiPassword({ uiPassword, uiPasswordFile }, envPassword)).resolves.toBe(hash);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('rejects invalid paths and blank file contents even with a fallback password', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'ui-password-'));
    try {
      for (const uiPasswordFile of ['', ' \t', path.join(dir, 'missing'), dir]) {
        await expect(resolveStartupUiPassword({ uiPassword, uiPasswordFile }, envPassword))
          .rejects.toThrow(/OPENCHAMBER_UI_PASSWORD_FILE.*readable/);
      }
      const uiPasswordFile = path.join(dir, 'password');
      for (const contents of ['', ' \r\n\t\u00a0']) {
        await writeFile(uiPasswordFile, contents);
        await expect(resolveStartupUiPassword({ uiPassword, uiPasswordFile }, envPassword))
          .rejects.toThrow(/OPENCHAMBER_UI_PASSWORD_FILE.*blank/);
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
