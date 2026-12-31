import { isAbsolute, relative, sep } from 'node:path';

export function containsDirectory(root: string, directory: string) {
  const suffix = relative(root, directory);
  return !isAbsolute(suffix) && suffix !== '..' && !suffix.startsWith('..' + sep);
}
