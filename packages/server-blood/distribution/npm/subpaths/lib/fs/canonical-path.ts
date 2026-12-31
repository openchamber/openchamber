import type fs from 'node:fs/promises';
import type path from 'node:path';
import { isMissingFileError } from '../shared/file-errors.js';

export async function canonicalDirectoryPath(
  directory: string, files: Pick<typeof fs, 'realpath'>,
  paths: Pick<typeof path, 'resolve' | 'join' | 'dirname' | 'basename'>,
) {
  const suffix: string[] = [];
  let current = paths.resolve(directory);
  while (true) {
    try {
      return paths.join(await files.realpath(current), ...suffix);
    } catch (error) {
      const parent = paths.dirname(current);
      if (current === parent || !isMissingFileError(error)) throw error;
      suffix.unshift(paths.basename(current));
      current = parent;
    }
  }
}
