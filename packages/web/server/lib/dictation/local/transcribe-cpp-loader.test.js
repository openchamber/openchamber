import { describe, expect, it } from 'vitest';
import { existsSync } from 'fs';
import { mkdtemp, rm, writeFile } from 'fs/promises';
import os from 'os';
import path from 'path';

import {
  applyTranscribeCppLoaderEnv,
  isTranscribeCppAvailable,
  resolveTranscribeCppLibraryPath,
  transcribeCppPlatformPackages,
} from './transcribe-cpp-loader.js';

describe('transcribe-cpp platform package resolution', () => {
  it('finds the installed platform library through transcribe-cpp on supported hosts', () => {
    const expectedPackages = transcribeCppPlatformPackages(process.platform, process.arch);
    if (expectedPackages.length === 0) {
      expect(isTranscribeCppAvailable({})).toBe(false);
      return;
    }

    const env = {};
    const { libraryPath } = applyTranscribeCppLoaderEnv(env);
    expect(libraryPath, 'the transcribe-cpp platform library was not resolved').toBeTruthy();
    expect(existsSync(libraryPath)).toBe(true);
    expect(env.TRANSCRIBE_LIBRARY).toBe(libraryPath);
  });

  it('reports unsupported architectures as unavailable unless TRANSCRIBE_LIBRARY points to a file', async () => {
    expect(transcribeCppPlatformPackages('win32', 'arm64')).toEqual([]);
    expect(resolveTranscribeCppLibraryPath({}, 'win32', 'arm64')).toBeNull();
    expect(isTranscribeCppAvailable({}, 'win32', 'arm64')).toBe(false);

    const dir = await mkdtemp(path.join(os.tmpdir(), 'oc-transcribe-lib-'));
    try {
      const fakeLib = path.join(dir, 'transcribe.dll');
      await writeFile(fakeLib, 'stub');
      expect(resolveTranscribeCppLibraryPath({ TRANSCRIBE_LIBRARY: fakeLib }, 'win32', 'arm64')).toBe(fakeLib);
      expect(isTranscribeCppAvailable({ TRANSCRIBE_LIBRARY: fakeLib }, 'win32', 'arm64')).toBe(true);
      expect(isTranscribeCppAvailable({ TRANSCRIBE_LIBRARY: path.join(dir, 'missing.dll') }, 'win32', 'arm64')).toBe(false);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
