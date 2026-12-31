import type fs from 'node:fs/promises';
import { directoryReachability } from '../directory-reachability/index.js';

export function createProjectValidation(files: Pick<typeof fs, 'stat'>) {
  async function check(project: unknown) {
    if (!project || typeof project !== 'object' || !('path' in project) || typeof project.path !== 'string' || !project.path) {
      console.warn('[validateProjectEntries] Dropping project entry with missing or empty path');
      return null;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      if (await directoryReachability.isUnreachable(project.path)) return project;
      const info = await Promise.race([
        files.stat(project.path), new Promise<null>(resolve => { timer = setTimeout(resolve, 2000, null); }),
      ]);
      if (!info || info.isDirectory()) return project;
      console.warn(`[validateProjectEntries] Dropping project — path is not a directory: ${project.path}`);
      return null;
    } catch (error) {
      if (!error || typeof error !== 'object' || !('code' in error) || error.code !== 'ENOENT') return project;
      console.warn(`[validateProjectEntries] Dropping project — directory no longer exists: ${project.path}`);
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
  return async (projects: unknown[]) => (await Promise.all(projects.map(check))).filter(item => item !== null);
}
