import type { promises as fs } from 'node:fs';
import type { PlatformPath } from 'node:path';
import { isRecord } from '../shared/guards.js';

type PlanDirectoryFiles = Pick<typeof fs, 'lstat' | 'realpath'>;

const outsideProject = (relative: string) => Object.assign(
  new Error(`The plans folder ${relative} leads outside the project through a symbolic link`),
  { code: 'plans_dir_outside_project' },
);

const realLocationOf = async (fsPromises: PlanDirectoryFiles, path: PlatformPath, root: string, directory: string): Promise<string | null> => {
  if (directory === root) return root;
  try {
    return await fsPromises.realpath(directory);
  } catch (error) {
    if (!isRecord(error) || error.code !== 'ENOENT') throw error;
  }
  try {
    await fsPromises.lstat(directory);
    return null;
  } catch (error) {
    if (!isRecord(error) || error.code !== 'ENOENT') throw error;
  }
  const parent = await realLocationOf(fsPromises, path, root, path.dirname(directory));
  return parent === null ? null : path.join(parent, path.basename(directory));
};

export const resolvePlansDirectory = async (fsPromises: PlanDirectoryFiles, path: PlatformPath, project: string, relative: string): Promise<string | null> => {
  let root;
  try {
    root = await fsPromises.realpath(project);
  } catch (error) {
    if (isRecord(error) && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) return null;
    throw error;
  }
  const real = await realLocationOf(fsPromises, path, root, path.join(root, ...relative.split('/')));
  const fromRoot = real === null ? null : path.relative(root, real);
  if (fromRoot === null || fromRoot === '..' || fromRoot.startsWith(`..${path.sep}`) || path.isAbsolute(fromRoot)) throw outsideProject(relative);
  return path.join(project, fromRoot);
};
