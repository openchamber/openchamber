// The table of a group: one line per address, then the causes and what was not looked at.
//   bun report.ts <group> <out.md> <old-old.json> <search.json> <state.json ...>
import { spawnSync } from 'bun';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { quietFiles, quietHeaders } from './compare.ts';
import type { Result } from './hunt.ts';
import { groups } from './model.ts';
import type { Server } from './stand.ts';

const [name = '', out = '', calmPath = '', foundPath = '', ...states] = process.argv.slice(2);
const group = groups[name];
if (!group || !foundPath) throw new Error('Usage: report.ts <group> <out.md> <old-old.json> <search.json> <state.json ...>');
const calm: Result = JSON.parse(readFileSync(calmPath, 'utf8'));
const found: Result = JSON.parse(readFileSync(foundPath, 'utf8'));

// Coverage of both old servers of every stand, from their start until now.
type Cover = Record<string, { places: number; hit: number; missed: { line: number; whole: boolean }[]; at?: Record<string, [number, number]> }>;
const files = [...new Set(group.routes.flatMap((route) => route.code.map((item) => item.split('@')[0] as string)))];
const inputs: string[] = [];
let old = '';
for (const [i, file] of states.entries()) {
  const state = await Bun.file(file).json() as { old: string; servers: Server[] };
  old = state.old;
  for (const server of state.servers.filter((item) => item.hook)) {
    const target = `${out}.coverage-${i}${server.name}.json`;
    writeFileSync(target, await (await fetch(`${server.hook}/coverage`)).text());
    inputs.push(target);
  }
}
let cover: Cover = {};
if (inputs.length > 0) {
  const run = spawnSync(['/usr/bin/node', path.join(import.meta.dir, 'cover.mjs'), ...inputs, '--', ...files]);
  if (run.exitCode !== 0) throw new Error(run.stderr.toString());
  cover = JSON.parse(run.stdout.toString());
}
// Lines of the call that registers this method on this path.
function handlerLines(file: string, method: string, route: string): [number, number][] {
  const tree = ts.createSourceFile(file, readFileSync(path.join(old, file), 'utf8'), ts.ScriptTarget.Latest, true);
  const consts = new Map<string, string>();
  const ranges: [number, number][] = [];
  const line = (at: number) => tree.getLineAndCharacterOfPosition(at).line + 1;
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && ts.isStringLiteralLike(node.initializer)) consts.set(node.name.text, node.initializer.text);
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === method.toLowerCase()) {
      const first = node.arguments[0];
      const text = first && ts.isStringLiteralLike(first) ? first.text : first && ts.isIdentifier(first) ? consts.get(first.text) : undefined;
      if (text?.replaceAll(/:\w+/g, '{}') === route.replaceAll(/\{\w+\}/g, '{}')) ranges.push([line(node.getStart(tree)), line(node.end)]);
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return ranges;
}
const short = (file: string) => file.replace('packages/web/server/lib/', '');
const missedOf = (route: (typeof group.routes)[number]) => {
  const rows: string[] = [];
  let reached = 0;
  let total = 0;
  for (const item of route.code) {
    const [file = '', only] = item.split('@');
    const info = cover[file];
    if (!info || info.places === 0) { rows.push(`${short(file)}: no coverage`); continue; }
    const ranges = only ? handlerLines(file, route.method, route.path) : [[1, Number.MAX_SAFE_INTEGER] as [number, number]];
    const missed = info.missed.filter(({ line }) => ranges.some(([from, to]) => line >= from && line <= to));
    const size = only ? ranges.reduce((sum, [from, to]) => sum + to - from + 1, 0) : readFileSync(path.join(old, file), 'utf8').split('\n').length;
    total += size;
    reached += size - missed.length;
    if (missed.length > 0) rows.push(`${short(file)}:${missed.map(({ line, whole }) => (whole ? line : `${line}~`)).join(',')}`);
  }
  return { share: total === 0 ? null : Math.round((reached / total) * 100), rows };
};
const wide = group.routes.length / 2;
const shared = found.causes.filter((cause) => cause.routes.length > wide);
const text = [`# ${name}: old server at ee5b826bb2 against \`${found.server}\``, '',
  `Search: ${found.steps} requests to each server, ${found.requests} in all, ${found.seconds} s, ${Math.round(found.requests / Math.max(1, found.seconds))} a second. Old against old: ${calm.steps} requests to each, ${calm.causes.length} differences${calm.unstable.length ? `, ${calm.unstable.length} that did not come back` : ''}.`, '',
  '| Address | Result | Requests | Own causes | Causes shared by most addresses | Old handler reached |', '|---|---|---|---|---|---|'];
let compared = 0;
const uncovered: string[] = [];
for (const route of group.routes) {
  const id = `${route.method} ${route.path}`;
  const row = found.routes[id];
  const own = found.causes.filter((cause) => cause.routes.includes(id) && !shared.includes(cause)).length;
  const common = shared.filter((cause) => cause.routes.includes(id)).length;
  const { share, rows } = missedOf(route);
  if (row && row.sent > 0) compared += 1;
  text.push(`| \`${id}\` | ${!row || row.sent === 0 ? '**not compared**' : own + common > 0 ? 'differs' : 'same'} | ${row?.sent ?? 0} | ${own} | ${common} | ${share === null ? 'unknown' : `${share}% of lines`} |`);
  if (rows.length > 0) uncovered.push(`- \`${id}\`: ${rows.join('; ')}`);
}
text.push('', `## ${found.causes.length} causes`, '');
for (const [i, cause] of found.causes.entries()) {
  text.push(`${i + 1}. **${cause.title}**${cause.keys.length > 1 ? ` (${cause.keys.length} settings: ${cause.keys.slice(0, 90).join(', ')}${cause.keys.length > 90 ? ', ...' : ''})` : ''}`);
  text.push(`   - ${cause.steps.map((step) => `\`${step.replaceAll('`', "'")}\``).join(', then ')}`, `   - old \`${cause.old.replaceAll('`', "'")}\`, new \`${cause.now.replaceAll('`', "'")}\``, `   - ${cause.routes.length} addresses, replay \`${cause.replay}\``);
}
text.push('', '## Lines of the old handlers no request reached', '', 'A `~` marks a line that was reached, with a branch on it that was not.', '', ...uncovered);
text.push('', '## Not compared', '',
  ...group.routes.filter((route) => !found.routes[`${route.method} ${route.path}`]?.sent).map((route) => `- \`${route.method} ${route.path}\`: no request was sent`),
  ...Object.entries(quietHeaders).map(([header, why]) => `- header \`${header}\`: ${why}`), ...quietFiles.map(([pattern, why]) => `- files \`${pattern.source}\`: ${why}`),
  '- the order of keys in JSON, only the presence of an ETag and not its value', '- requests at the same moment, a paired computer or phone as the caller, enterprise mode, the desktop launch, macOS and Windows',
  '- requests to the internet: only those to OpenCode are recorded', ...found.unstable.length ? [`- seen but did not come back: ${[...new Set(found.unstable)].join('; ')}`] : []);
await Bun.write(out, `${text.join('\n')}\n`);
console.log(`${compared} of ${group.routes.length} addresses compared, ${found.causes.length} causes, ${out}`);
if (compared === 0 || found.steps === 0) { console.error('Nothing was compared'); process.exit(2); }
