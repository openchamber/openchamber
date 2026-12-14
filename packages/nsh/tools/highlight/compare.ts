import { readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

type Span = [number, number, string];
const dir = resolve(process.argv[2] ?? join(homedir(), '.openchamber-nsh/evidence/highlighter/compare'));
const react: { name: string; spans: Span[] }[] = JSON.parse(readFileSync(join(dir, 'react.json'), 'utf8'));
const native: { name: string; whole: Span[]; streamed: Span[]; live: Span[] }[] = JSON.parse(readFileSync(join(dir, 'native.json'), 'utf8'));
if (react.length !== native.length || react.length === 0) throw new Error(`${react.length} React inputs, ${native.length} native`);

const key = (s: Span) => `${s[0]}:${s[1]}:${s[2]}`;
const differ = (a: Span[], b: Span[]) => {
  const out: { at: number; react: string | null; native: string | null }[] = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ? key(a[i]) : null, y = b[i] ? key(b[i]) : null;
    if (x !== y) out.push({ at: i, react: x, native: y });
  }
  return out;
};

const rows = react.map((r, i) => {
  const n = native[i];
  if (n.name !== r.name) throw new Error(`input ${i}: ${r.name} vs ${n.name}`);
  return { name: r.name, spans: r.spans.length, whole: differ(r.spans, n.whole), streamed: differ(r.spans, n.streamed), live: differ(r.spans, n.live) };
});
const total = rows.reduce((t, r) => t + r.spans, 0);
const mismatches = rows.reduce((t, r) => t + r.whole.length + r.streamed.length, 0);
for (const r of rows) console.log(`${r.name.padEnd(16)} ${String(r.spans).padStart(7)} spans  whole ${r.whole.length}  streamed ${r.streamed.length} mismatches  (live while streaming: ${r.live.length})`);
console.log(`total ${total} spans, ${mismatches} mismatches; live while streaming: ${rows.reduce((t, r) => t + r.live.length, 0)} differing spans`);
for (const r of rows) for (const d of [...r.whole, ...r.streamed].slice(0, 5)) console.log(`  ${r.name} #${d.at}: React ${d.react}, native ${d.native}`);
writeFileSync(join(dir, 'agreement.json'), JSON.stringify({ total, mismatches, rows }, null, 1));
process.exit(mismatches === 0 ? 0 : 1);
