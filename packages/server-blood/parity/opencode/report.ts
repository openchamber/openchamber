// One row per address of the group: how often it was asked, by whom and what the old server answered.
//   bun opencode/report.ts <routes.json> <report.md>
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { scenes } from './scenes.ts';

const [result = '', out = ''] = process.argv.slice(2);
if (!out) throw new Error('Usage: report.ts <routes.json> <report.md>');
const rows = readFileSync(path.join(import.meta.dir, '../../lab/routes/old-server.tsv'), 'utf8').split('\n').map((line) => line.split('\t')).filter((row) => row[0]?.startsWith('03 ') || /machine-classification|routing\/(classifier|token)/.test(row[2] ?? ''));
const seen = new Map(readFileSync(path.join(import.meta.dir, '../cases/opencode.jsonl'), 'utf8').trim().split('\n').map((line) => { const row = JSON.parse(line) as { id: string; steps: { seen: { status: number } }[] }; return [row.id, row.steps]; }));
const wrong = new Set((JSON.parse(readFileSync(result, 'utf8')) as { scene: string; step: number }[]).map((row) => `${row.scene}\n${row.step}`));
const steps = scenes.flatMap((scene) => scene.steps.map((step, i) => ({ scene: scene.id, i, step, status: seen.get(scene.id)?.[i]?.seen.status ?? 0 })));
const all = rows.map(([, method = '', target = '']) => {
  const rule = new RegExp(`^${target.split('{}').map((part) => part.replaceAll(/[.*+?^$()|[\]\\]/g, '\\$&')).join('[^/?]+')}$`);
  // A literal address wins over a name in the same place.
  const literal = new Set(rows.filter((row) => row[1] === method && !row[2]?.includes('{}')).map((row) => row[2]));
  return { method, target, hits: steps.filter(({ step }) => { const at = step.target.split('?')[0] as string; return (method === 'ALL' || step.method === method) && rule.test(at) && (!target.includes('{}') || !literal.has(at)); }) };
});
const line = ({ method, target, hits }: typeof all[number]) => {
  const who = ['owner', 'device', 'hub', 'none'].filter((name) => hits.some(({ step }) => (step.who ?? 'owner') === name));
  const count = new Map<number, number>();
  for (const { status } of hits) count.set(status, (count.get(status) ?? 0) + 1);
  const bad = hits.filter((hit) => wrong.has(`${hit.scene}\n${hit.i}`)).length;
  return `| ${method} | \`${target}\` | ${hits.length || '-'} | ${who.join(', ') || '-'} | ${[...count].sort(([a], [b]) => a - b).map(([status, n]) => `${status} ×${n}`).join(', ') || '-'} | ${hits.length ? bad || 'none' : 'not compared here'} |`;
};
writeFileSync(out, `# OpenCode configuration and lifecycle\n\n${all.length} addresses, ${steps.length} requests in ${scenes.length} scenes. Written by \`opencode/report.ts\`.\n\n| Method | Address | Requests | Asked by | Old answers | Differences |\n|---|---|---|---|---|---|\n${all.map(line).join('\n')}\n`);
for (const row of all) if (!row.hits.length) console.log('not compared', row.method, row.target);
for (const row of all) { const who = new Set(row.hits.map(({ step }) => step.who ?? 'owner')); if (row.hits.length && who.size < 3) console.log('few roles', row.method, row.target, [...who].join()); }
for (const row of all) if (row.hits.length && !row.hits.some(({ status }) => status < 400) && seen.size) console.log('no success', row.method, row.target);
