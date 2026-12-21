import crypto from 'node:crypto';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

const BUILD_METADATA = /\.(?:d\.[cm]?ts|map|tsbuildinfo)$/;

const filesUnder = async (root) => {
  const entries = await fs.readdir(root, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && !BUILD_METADATA.test(entry.name))
    .map((entry) => path.join(entry.parentPath ?? entry.path, entry.name))
    .sort();
};

export const serverBuildHash = async ({ roots, files, view = (_relative, content) => content }) => {
  const hash = crypto.createHash('sha256');
  for (const root of roots.filter((candidate) => existsSync(candidate))) {
    for (const file of await filesUnder(root)) {
      const relative = path.relative(root, file).split(path.sep).join('/');
      const content = view(relative, await fs.readFile(file), root);
      if (content === null) continue;
      hash.update(relative);
      hash.update('\0');
      hash.update(content);
      hash.update('\0');
    }
  }
  for (const file of files.filter((candidate) => existsSync(candidate))) {
    hash.update(path.basename(file));
    hash.update('\0');
    hash.update(await fs.readFile(file));
  }
  return hash.digest('hex').slice(0, 16);
};
