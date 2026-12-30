import path from 'node:path';

export const toGitPath = (value: string) => (path.sep === '\\' ? value.replace(/\\/g, '/') : value);

export const isInsideOrSameDirectory = (root: string, target: string) => {
  const relative = path.relative(root, target);
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
};
