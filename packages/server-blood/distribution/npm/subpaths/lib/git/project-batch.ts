import { directoryReachability, directoryUnreachableError } from '../directory-reachability/index.js';
import { whileReachable } from '../directory-reachability/while-reachable.js';

export async function readProjects<T>(directories: string[], readDirectory: (directory: string) => Promise<T>,
  failedDirectory: (directory: string, message: string) => T) {
  const unavailable = await Promise.all(directories.map(directoryReachability.isUnreachable));
  const pending = directories.entries();
  const results: T[] = [];
  async function worker() {
    for (const [index, path] of pending) {
      if (path === undefined) continue;
      if (unavailable[index]) results[index] = failedDirectory(path, directoryUnreachableError(path).message);
      else {
        try { results[index] = await whileReachable(path, () => readDirectory(path)); }
        catch (error) { results[index] = failedDirectory(path, error instanceof Error ? error.message : 'Failed to read project repository'); }
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, directories.length) }, worker));
  return results.filter(Boolean);
}
