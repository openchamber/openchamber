// Turns the DIFFERENT lines of a daily check into its list of accepted differences.
//   bash daily.sh settings | bun accept.ts cases/settings.accepted.tsv
// Read the list before you commit it: every line is a place where the new server is not the old one.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const out = process.argv[2];
if (!out) throw new Error('Usage: accept.ts <cases/group.accepted.tsv> < output of the check');
const lines = new Set(existsSync(out) ? readFileSync(out, 'utf8').split('\n').filter((line) => line && !line.startsWith('#')) : []);
let seen = false;
const often = new Map<string, Set<string>>();
for (const line of (await Bun.stdin.text()).split('\n')) {
  if (/^parity \w+: [1-9]\d* requests/.test(line.trim())) seen = true;
  const [mark, id, what, why] = line.trim().split('\t');
  if (mark !== 'DIFFERENT' || !id || !what) continue;
  if (why?.startsWith('same again')) lines.delete(`${id}\t${what}`);
  else (often.get(what) ?? often.set(what, new Set()).get(what))?.add(id);
}
if (!seen) throw new Error('This is not the output of a finished check');
// The same words on many requests are one difference, not many.
for (const [what, ids] of often) for (const id of ids.size > 20 ? ['*'] : ids) lines.add(`${id}\t${what}`);
writeFileSync(out, `# Accepted differences from the old server: request or *, place and values. Written by accept.ts.\n${[...lines].sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).join('\n')}\n`);
console.log(`${lines.size} accepted differences in ${out}`);
