import { existsSync, mkdirSync, realpathSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const web = fileURLToPath(new URL('../../web', import.meta.url));
if (existsSync(path.join(web, 'package.json'))) {
  const link = fileURLToPath(new URL('../node_modules/@openchamber/web', import.meta.url));
  mkdirSync(path.dirname(link), { recursive: true });
  try {
    const target = process.platform === 'win32' ? web : path.relative(path.dirname(link), web);
    symlinkSync(target, link, 'junction');
  } catch (error) {
    if (error.code !== 'EEXIST' || realpathSync(link) !== realpathSync(web)) throw error;
  }
}
