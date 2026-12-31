// Applies deliberate faults to a copy of packages/server-blood. Never to a tree somebody works in.
//   bun mutate.ts <copy of server-blood> <id ...|all>
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const [tree = '', ...ids] = process.argv.slice(2);
if (!tree || ids.length === 0) throw new Error('Usage: mutate.ts <copy of server-blood> <id ...|all>');
if (existsSync(path.join(tree, '../../.git'))) throw new Error('This is a checkout. Copy packages/server-blood first');
const rows = readFileSync(path.join(import.meta.dir, 'mutants.tsv'), 'utf8').split('\n').filter((line) => line && !line.startsWith('#')).map((line) => line.split('\t') as [string, string, string, string, string]);
const chosen = ids[0] === 'all' ? rows : ids.map((id) => { const row = rows.find((item) => item[0] === id); if (!row) throw new Error(`No fault ${id}`); return row; });
for (const [id, , file, old, now] of chosen) {
  const text = readFileSync(path.join(tree, file), 'utf8');
  const count = text.split(old).length - 1;
  if (count !== 1) throw new Error(`${id}: the text occurs ${count} times in ${file}, renew mutants.tsv`);
  writeFileSync(path.join(tree, file), text.replace(old, () => now));
  console.log(`${id}: ${file}`);
}
