import { isRecord } from '../shared/guards.js';
import type { resolvePlansDirectory as Resolve } from '../../../contracts/lib/projects/plans-directory.js';

export const resolvePlansDirectory: typeof Resolve = async (fs, path, project, relative) => {
  let root: string;
  try {
    root = await fs.realpath(project);
  } catch (error) {
    if (isRecord(error) && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) return null;
    throw error;
  }
  const outside = () => Object.assign(
    new Error(`The plans folder ${relative} leads outside the project through a symbolic link`),
    { code: 'plans_dir_outside_project' },
  );
  const missing: string[] = [];
  let current = path.join(root, ...relative.split('/'));
  while (current !== root) {
    try {
      current = await fs.realpath(current);
      break;
    } catch (error) {
      if (!isRecord(error) || error.code !== 'ENOENT') throw error;
    }
    try {
      await fs.lstat(current);
      throw outside();
    } catch (error) {
      if (!isRecord(error) || error.code !== 'ENOENT') throw error;
    }
    missing.push(path.basename(current));
    const parent = path.dirname(current);
    if (parent === current) throw outside();
    current = parent;
  }
  const local = path.relative(root, path.join(current, ...missing.reverse()));
  if (local === '..' || local.startsWith(`..${path.sep}`) || path.isAbsolute(local)) throw outside();
  return path.join(project, local);
};
