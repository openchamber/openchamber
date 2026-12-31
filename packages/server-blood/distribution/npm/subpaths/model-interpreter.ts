import { realpathSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';

function outside(root: string, file: string) {
  const path = relative(root, file);
  return !path || path === '..' || path.startsWith(`..${sep}`) || isAbsolute(path);
}

export function modelInterpreter(dir: string, name: string) {
  const root = resolve(dir);
  const file = resolve(root, name);
  const refuse = () => new Error('Speech runtime must be inside the model directory');
  if (outside(root, file)) throw refuse();
  let actual: string;
  try { actual = realpathSync(file); }
  catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return file;
    throw error;
  }
  if (outside(realpathSync(root), actual)) throw refuse();
  return file;
}
