import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { assertPathReachable } from './reachable-disk.js';

export async function readWorktreeTopologyFingerprint(repositoryKey: string) {
  const root = await assertPathReachable(join(repositoryKey, 'worktrees'));
  try {
    const { mtimeMs } = await stat(root);
    const entries = await readdir(root, { withFileTypes: true });
    const links = new Set(entries.filter(item => item.isSymbolicLink()).map(item => item.name));
    const names = entries.map(item => item.name).sort();
    const heads = await Promise.all(names.map(async name => {
      const path = join(root, name);
      if (links.has(name) && !await assertPathReachable(path).catch(() => null)) return '';
      return readFile(join(path, 'HEAD'), 'utf8').then(value => value.trim(), () => '');
    }));
    return [mtimeMs, names.join('\0'), heads.join('\0')].join(':');
  } catch {
    return 'none';
  }
}
