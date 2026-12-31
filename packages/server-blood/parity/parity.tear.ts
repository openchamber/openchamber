// The model: any request of the group, in any order, against servers that are
// already running. PARITY names the run: state, catalog, group, known differences.
import { appendFileSync } from 'node:fs';
import { assert, g, generated, host, test } from '@anomaly/tear/mbt';
import { Pair, type Diff } from './compare.ts';
import { decode, groups, show, valueTable, wrapCount, type Act, type Catalog } from './model.ts';
import type { Server } from './stand.ts';

type Run = { state: string; catalog: string; group: string; known: string[]; avoid: string[]; stats: string; servers: string[] };
const run: Run = await Bun.file(process.env.PARITY ?? '/dev/null').json();
const group = groups[run.group];
if (!group) throw new Error(`Unknown group ${run.group}`);
const catalog: Catalog = await Bun.file(run.catalog).json();
const { servers } = await Bun.file(run.state).json() as { servers: Server[] };
const table = valueTable(catalog);
const pair = new Pair(group, catalog, run.servers.map((name) => servers.find((server) => server.name === name) as Server));
const known = new Set(run.known);
const avoid = new Set(run.avoid);
type Answer = { asked: string; status: number; fresh: Diff[] };

const both = host<Pair, Act, Answer, null>({
  open: async () => { await pair.reset(); return pair; },
  async act(app, act) {
    const call = decode(group, catalog, table, act, avoid);
    const before = app.requests;
    const { diffs, noise, status } = await app.step(call, known);
    appendFileSync(run.stats, `${JSON.stringify({ route: call.route, status, shape: call.shape, sent: app.requests - before, noise, known: diffs.filter((d) => known.has(d.name)).map((d) => d.name), keys: call.fields.length })}\n`);
    return { asked: show(call), status, fresh: diffs.filter((diff) => !known.has(diff.name)).sort((x, y) => (x.name < y.name ? -1 : 1)) };
  },
  observe: () => null,
});
const mostly = (max: number) => g.frequency([5, g.constant(0)], [1, g.int(0, max)]);
const request = g.object({
  r: g.int(0, group.routes.length - 1), q: mostly(15), p: g.int(0, 15), a: g.frequency([12, g.constant(0)], [1, g.int(0, 4)]), w: g.frequency([9, g.constant(0)], [1, g.int(0, wrapCount - 1)]),
  f: g.array(g.object({ k: g.int(0, Math.max(255, catalog.keys.length - 1)), v: g.int(0, 255) }), { minLen: 0, maxLen: 12 }),
});
export default test<Act, undefined, { both: typeof both }>({
  id: 'parity',
  maxSteps: 24,
  hosts: { both },
  choices: () => [generated('request', request as never)],
  act(w, act) { w.hosts.both.send(act); },
  reply(_w, _sent, reply) {
    const first = (reply as Answer).fresh[0];
    if (first) assert(false, first.name.replaceAll(/[^\x20-\x7e]/g, '?'), `old ${first.old}, new ${first.now}`);
  },
});
