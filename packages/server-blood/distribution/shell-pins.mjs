import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [stage, ui, manifest] = process.argv.slice(2).map(path => realpathSync(path));
const names = new Set();
const buckets = Array(64).fill('');
for (const line of readFileSync(manifest, 'utf8').replace(/\r?\n$/, '').split(/\r?\n/)) {
  const match = /^([a-f0-9]{64})  dist\/([A-Za-z0-9_./-]+)$/.exec(line);
  if (!match) throw Error('Invalid UI manifest');
  const [, digest, name] = match;
  if (names.has(name) || name.split('/').some(part => !part || part.startsWith('.'))) throw Error('Ambiguous UI path');
  names.add(name);
  const file = join(ui, name);
  if (realpathSync(file) !== file || createHash('sha256').update(readFileSync(file)).digest('hex') !== digest) {
    throw Error('UI manifest mismatch');
  }
  if (name === 'index.html' || /^(?:assets\/[\w./-]+\.(?:js|mjs|css|woff2?|ttf|svg|png|webp|wasm|onnx)|(?:apple-touch-icon|favicon|logo-dark|logo-light|pwa)[\w-]*\.(?:png|svg))$/.test(name)) {
    buckets[name.length % 64] += `|${name}:${digest}`;
  }
}
if (!names.has('index.html')) throw Error('Missing release HTML');
mkdirSync(join(stage, 'include'), { recursive: true });
writeFileSync(join(stage, 'include/oc_shell.inc'),
  buckets.map((row, i) => row ? `[${8 + i}] = "${row}",\n` : '').join(''), { flag: 'wx' });
