import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, expect, it, vi } from 'vitest';

import { satelliteGit } from './satellites-git.js';

let folder;
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await fs.rm(folder, { force: true, recursive: true });
});

it.runIf(process.platform !== 'win32').each([
  ['win32', 'C:/Users/me/projects/app'],
  ['linux', '/c/Users/me/projects/app'],
])('turns the drive mount MSYS2 Git prints into a drive letter only on Windows (%s)', async (platform, expected) => {
  folder = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-satellite-msys-'));
  const msysGit = path.join(folder, 'git');
  await fs.writeFile(msysGit, '#!/bin/sh\necho /c/Users/me/projects/app\n', { mode: 0o700 });
  vi.stubEnv('GIT_BINARY', msysGit);
  vi.spyOn(process, 'platform', 'get').mockReturnValue(platform);
  await expect(satelliteGit.topLevel(folder)).resolves.toBe(expected);
});
