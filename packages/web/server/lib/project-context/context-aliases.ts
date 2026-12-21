import path from 'node:path';
import { hasErrorCode, type ProjectContextDependencies } from './contracts.js';

export const mayShareLocalContext = async (fs: ProjectContextDependencies['fsPromises'], projectsDir: string, file: string) => {
  try {
    const root = await fs.realpath(projectsDir);
    const owner = path.basename(path.dirname(file));
    if (await fs.realpath(file) !== path.join(root, owner, 'context.json')) return true;

    const current = await fs.stat(file);
    const peers = await fs.readdir(root, { withFileTypes: true });
    for (const peer of peers) {
      if (peer.name === owner || (!peer.isDirectory() && !peer.isSymbolicLink())) continue;
      try {
        const other = await fs.stat(path.join(root, peer.name, 'context.json'));
        if (other.dev === current.dev && other.ino === current.ino) return true;
      } catch (error) {
        if (hasErrorCode(error) && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) continue;
        throw error;
      }
    }
    return false;
  } catch {
    return true;
  }
};
