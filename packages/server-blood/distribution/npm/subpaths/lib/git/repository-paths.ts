import { isAbsolute, relative, sep } from 'node:path';

export function toGitPath(value: string) {
  return sep === '\\' ? value.replaceAll('\\', '/') : value;
}

export function isInsideOrSameDirectory(root: string, target: string) {
  const path = relative(root, target);
  return path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path);
}
