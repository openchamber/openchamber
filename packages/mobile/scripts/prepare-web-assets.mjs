import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkBloodArtifact } from '../../../scripts/blood-release-pair.mjs';
import { useBlood } from '../../../scripts/workspace-runtime.mjs';

const mobileRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const blood = useBlood || args.includes('--blood-ui');
const webDist = path.resolve(mobileRoot, blood ? '../../dist' : '../web/dist');
const mobileDist = path.resolve(mobileRoot, 'dist');
const indexHtml = path.join(mobileDist, 'index.html');

const run = (...command) => execFileSync('bun', ['run', ...command], { cwd: mobileRoot, stdio: 'inherit' });
if (!blood && args.includes('--build')) {
  run('--cwd', '../web', 'build');
}

const html = await readFile(path.join(webDist, 'mobile.html'), 'utf8');
if (blood) {
  const root = path.dirname(webDist);
  if (existsSync(path.join(root, 'ui-dist.sha256'))) checkBloodArtifact(root);
  const resources = new Set(['sw.js', 'share-document.js', 'mini-chat.html']);
  for (const [, url] of html.matchAll(/\b(?:href|src)="(\/assets\/[^"]+)"/g)) resources.add(url);
  if (!/<script\b[^>]*\bsrc="\/assets\/[^"]+"/.test(html)) {
    throw new Error('Incomplete Blood mobile UI');
  }
  for (const resource of resources) {
    const file = path.join(webDist, new URL(resource, 'https://localhost/').pathname);
    const info = await stat(file);
    if (!info.isFile() || !info.size) throw new Error(`Invalid UI resource: ${resource}`);
  }
}
await rm(mobileDist, { recursive: true, force: true });
await mkdir(mobileDist, { recursive: true });
await cp(webDist, mobileDist, { recursive: true });

await writeFile(indexHtml, html);

if (args.includes('--sync')) {
  run('cap', 'sync', ...args.filter((arg) => !['--build', '--sync', '--blood-ui'].includes(arg)));
}
