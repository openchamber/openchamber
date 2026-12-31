import { basename, dirname, join } from 'node:path';
import { hasErrorCode } from '../guests/input-guards.js';
import type { ProjectContextDependencies } from '../../../contracts/lib/project-context/contracts.js';

export async function mayShareLocalContext(
  fs: ProjectContextDependencies['fsPromises'], projectsDir: string, file: string,
) {
  try {
    const root = await fs.realpath(projectsDir);
    const owner = basename(dirname(file));
    if (await fs.realpath(file) !== join(root, owner, 'context.json')) return true;
    const current = await fs.stat(file);
    for (const entry of await fs.readdir(root, { withFileTypes: true })) {
      if (entry.name === owner || !(entry.isDirectory() || entry.isSymbolicLink())) continue;
      try {
        const peer = await fs.stat(join(root, entry.name, 'context.json'));
        if (peer.dev === current.dev && peer.ino === current.ino) return true;
      } catch (error) {
        const code = hasErrorCode(error) ? error.code : undefined;
        if (code !== 'ENOENT' && code !== 'ENOTDIR') return true;
      }
    }
    return false;
  } catch {
    return true;
  }
}
