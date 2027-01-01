// One row per address of the group: how often it was asked, by whom, old statuses and differences.
//   bun extensions/report.ts <result.json> <report.md> [answers.jsonl]
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { scenes } from './scenes.ts';

const [result = '', out = '', answers = ''] = process.argv.slice(2);
if (!out) throw new Error('Usage: report.ts <result.json> <report.md> [answers.jsonl]');
const rows = readFileSync(path.join(import.meta.dir, '../../lab/routes/old-server.tsv'), 'utf8').split('\n').map((line) => line.split('\t')).filter((row) => row[0]?.startsWith('12 '));
const answerPath = answers || path.join(import.meta.dir, '../cases/extensions.jsonl');
const seen = new Map((existsSync(answerPath) ? readFileSync(answerPath, 'utf8').trim().split('\n').filter(Boolean) : []).map((line) => {
  const row = JSON.parse(line) as { id: string; steps: { seen: { status: number } }[] };
  return [row.id, row.steps];
}));
const wrong = new Set((JSON.parse(readFileSync(result, 'utf8')) as { scene: string; step: number }[]).map((row) => `${row.scene}\n${row.step}`));
const steps = scenes.flatMap((scene) => scene.steps.map((step, i) => ({ scene: scene.id, i, step, status: seen.get(scene.id)?.[i]?.seen.status ?? 0 })));
const all = rows.map(([, method = '', target = '']) => {
  const rule = new RegExp(`^${target.split('{}').map((part) => part.replaceAll(/[.*+?^$()|[\]\\]/g, '\\$&')).join('[^/?]+')}$`);
  const literal = new Set(rows.filter((row) => row[1] === method && !row[2]?.includes('{}')).map((row) => row[2]));
  return { method, target, hits: steps.filter(({ step }) => { const at = step.target.split('?')[0] as string; return (method === 'ALL' || step.method === method) && rule.test(at) && (!target.includes('{}') || !literal.has(at)); }) };
});
const line = ({ method, target, hits }: typeof all[number]) => {
  const who = ['owner', 'device', 'hub', 'none'].filter((name) => hits.some(({ step }) => (step.who ?? 'owner') === name));
  const count = new Map<number, number>();
  for (const { status } of hits) count.set(status, (count.get(status) ?? 0) + 1);
  const bad = hits.filter((hit) => wrong.has(`${hit.scene}\n${hit.i}`)).length;
  const statuses = seen.size ? [...count].sort(([a], [b]) => a - b).map(([status, n]) => `${status} ×${n}`).join(', ') || '-' : '-';
  return `| ${method} | \`${target}\` | ${hits.length || '-'} | ${who.join(', ') || '-'} | ${statuses} | ${hits.length ? bad || 'none' : 'not compared here'} |`;
};
writeFileSync(out, `# Extensions\n\n${all.length} addresses, ${steps.length} requests in ${scenes.length} scenes. Written by \`extensions/report.ts\`.\n\n| Method | Address | Requests | Asked by | Old answers | Differences |\n|---|---|---|---|---|---|\n${all.map(line).join('\n')}\n`);
for (const row of all) if (!row.hits.length) console.log('not compared', row.method, row.target);
for (const row of all) { const who = new Set(row.hits.map(({ step }) => step.who ?? 'owner')); if (row.hits.length && who.size < 4) console.log('few roles', row.method, row.target, [...who].join()); }
if (seen.size) for (const row of all) if (row.hits.length && !row.hits.some(({ status }) => status < 400)) console.log('no success', row.method, row.target);
