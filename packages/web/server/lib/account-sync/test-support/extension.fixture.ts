import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

export const extensionFixture = async (home: string, id: string, { origins = false, padding = 0 } = {}) => {
  const root = path.join(home, id);
  await fs.mkdir(root, { recursive: true });
  await fs.writeFile(path.join(root, 'index.html'), '<html><body>SDK playground</body></html>');
  const contributes = {
    panel: { id, name: id, icon: 'palette', entry: 'index.html' },
    filesystem: ['~/notes/**'],
    origins: origins ? ['https://example.com'] : undefined,
  };
  await fs.writeFile(path.join(root, 'package.json'), JSON.stringify({
    name: id,
    version: '1.0.0',
    openchamber: { apiVersion: 1, contributes },
  }));
  const archive = path.join(home, `${id}.zip`);
  const files = ['package.json', 'index.html'];
  if (padding) {
    await fs.writeFile(path.join(root, 'padding.bin'), randomBytes(padding));
    files.push('padding.bin');
  }
  execFileSync('python3', ['-m', 'zipfile', '-c', archive, ...files], { cwd: root });
  return { root, archive, bytes: await fs.readFile(archive) };
};

export const fixtureGit = (root: string, ...args: string[]) => execFileSync('git', [
  '-C', root, '-c', 'user.name=Extension fixture', '-c', 'user.email=fixture@example.test', ...args,
], { encoding: 'utf8' }).trim();
