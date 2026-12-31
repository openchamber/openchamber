import { resolve } from 'node:path';

export function samePath(left: string, right: string, platform = process.platform) {
  const key = (input: string) => {
    const absolute = resolve(input).replace(/[\\/]+$/, '');
    return platform === 'win32' || platform === 'darwin' ? absolute.toLowerCase() : absolute;
  };
  return key(left) === key(right);
}
