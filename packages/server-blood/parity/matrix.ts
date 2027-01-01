// Flat deterministic matrix of the group: every address by every role, every frame on a few
// representative addresses, and HEAD and OPTIONS on every address. One line per difference.
//   bun matrix.ts <group> <catalog.json> <old|blood> <state.json ...>
import { Pair, quietHeaders, type Diff, type Reply, type Seen } from './compare.ts';
import { defaultAuths, groups, type Call, type Catalog, type Group, type Json, type Route } from './model.ts';
import type { Server } from './stand.ts';
import { strongRoles } from './fixtures.ts';

const [name = '', catalogPath = '', target = '', ...statePaths] = process.argv.slice(2);
const group = groups[name];
if (!group || !catalogPath || !target || statePaths.length === 0) {
  throw new Error('Usage: matrix.ts <group> <catalog.json> <old|blood> <state.json ...>');
}
const catalog: Catalog = await Bun.file(catalogPath).json();
const roles = group.auths ?? defaultAuths;
const frameNames = group.frames ?? ['plain'];

// Requests that would end a stand or start outside work are compared as refusals only.
const refusingOnly = new Set(['POST /api/system/shutdown', 'POST /api/auth/reset', 'POST /api/openchamber/update-install', 'POST /api/openchamber/tunnel/start']);
const framesOn = ['GET /api/version', 'GET /health', 'GET /auth/session', 'GET /api/client-auth/clients',
  'POST /api/client-auth/clients/hub-exchange', 'GET /api/openchamber/node/status', 'GET /api/passkeys', 'GET /'];

const resolveTarget = (route: Route) => {
  let path = route.path;
  for (const [key, list] of Object.entries(route.params ?? {})) path = path.replace(`{${key}}`, encodeURIComponent(list[0] ?? ''));
  return path;
};
// Without a password every caller but a bad device bearer is signed in, so those are
// the only roles sent to requests that would end a stand or install something.
const openRefusalRoles = new Set(['revoked bearer', 'expired bearer', 'unknown bearer']);
const allowedRole = (route: Route, role: string) => {
  if (route.path === '/api/unknown-address') return role === 'none';
  if (refusingOnly.has(`${route.method} ${route.path}`)) {
    if (group.name === 'signin-open' ? !openRefusalRoles.has(role) : strongRoles.has(role)) return false;
  }
  return true;
};
const sendsBody = (method: string) => method === 'POST' || method === 'PUT' || method === 'PATCH';
const makeCall = (route: Route, role: string, frame: string, method = route.method, body = sendsBody(route.method) ? '{}' : null): Call => ({
  method, route: `${route.method} ${route.path}`, target: resolveTarget(route), auth: role, frame,
  headers: body === null ? {} : { 'content-type': 'application/json' }, body, fields: [], shape: '', odd: false,
});

type Cell = { index: number; call: Call; reset: boolean };
const cells: Cell[] = [];
const add = (call: Call) => cells.push({ index: cells.length, call, reset: call.method !== 'GET' && call.method !== 'HEAD' && call.method !== 'OPTIONS' });

for (const route of group.routes) for (const role of roles) if (allowedRole(route, role)) add(makeCall(route, role, 'plain'));

// In open mode every caller reaches the handler, and some representative handlers are slow;
// two roles are enough to show what a frame changes about them.
const frameRoles = group.name === 'signin-open' ? roles.filter((role) => role === 'none' || role === 'owner') : roles;
for (const wanted of framesOn) {
  const route = group.routes.find((item) => `${item.method} ${item.path}` === wanted);
  if (!route) throw new Error(`No representative route ${wanted}`);
  for (const frame of frameNames) {
    if (frame === 'plain') continue;
    for (const role of frameRoles) if (allowedRole(route, role)) add(makeCall(route, role, frame));
  }
}

const seenPaths = new Map<string, Route>();
for (const route of group.routes) if (!seenPaths.has(route.path)) seenPaths.set(route.path, route);
for (const route of seenPaths.values()) for (const method of ['HEAD', 'OPTIONS']) {
  // These go on to OpenCode, which the Blood server takes only together with a password. signin compares them.
  if (group.name === 'signin-open' && route.path.startsWith('/api/') && (method === 'OPTIONS' || !group.routes.some((item) => item.path === route.path && item.method === 'GET'))) continue;
  for (const role of roles) if (allowedRole(route, role)) {
    const call = makeCall(route, role, 'plain', method, null);
    call.route = `${method} ${route.path}`;
    add(call);
  }
}

const unique = new Map<string, { call: Call; reset: boolean }>();
for (const cell of cells) {
  const key = JSON.stringify([cell.call.method, cell.call.target, cell.call.auth, cell.call.frame, cell.call.body, cell.call.headers['content-type'] ?? '']);
  if (!unique.has(key)) unique.set(key, cell);
  else if (cell.reset) unique.get(key)!.reset = true;
}
const frameRank = (frame = 'plain') => (frame === 'plain' ? 0 : frame.startsWith('host ') ? 1 : 2);
const work = [...unique.values()].sort((a, b) => {
  const order = a.call.method.localeCompare(b.call.method) || a.call.target.localeCompare(b.call.target);
  if (order !== 0) return order;
  if (group.name === 'signin-open') {
    const hostOrder = frameRank(a.call.frame) - frameRank(b.call.frame);
    if (hostOrder !== 0) return hostOrder;
  }
  return a.call.auth.localeCompare(b.call.auth) || (a.call.frame ?? '').localeCompare(b.call.frame ?? '');
});

const trim = (value: Json | undefined, max = 180) => {
  const text = value === undefined ? 'nothing' : typeof value === 'string' ? value : JSON.stringify(value);
  const clean = text.replaceAll(/\s+/g, ' ');
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
};
const headerDiff = (old: Reply, now: Reply) => {
  const rows: string[] = [];
  for (const key of new Set([...Object.keys(old.headers), ...Object.keys(now.headers)]).values()) {
    if (key in quietHeaders) continue;
    if (old.headers[key] !== now.headers[key]) rows.push(`${key}: ${trim(old.headers[key] ?? 'nothing', 80)} -> ${trim(now.headers[key] ?? 'nothing', 80)}`);
  }
  return rows.length === 0 ? 'headers same' : rows.join('; ');
};
const lineOf = (call: Call, old: Seen, now: Seen, diff: Diff) => {
  const address = `${call.method} ${call.target}`;
  return `${address} | role=${call.auth} | frame=${call.frame ?? 'plain'} | old=${old.reply.status} ${trim(old.reply.body)} | new=${now.reply.status} ${trim(now.reply.body)} | ${diff.name}: old=${trim(diff.old, 100)} new=${trim(diff.now, 100)} | ${headerDiff(old.reply, now.reply)}`;
};

type Stand = { old: string; servers: Server[] };
const stands: Stand[] = [];
for (const statePath of statePaths) {
  const state = await Bun.file(statePath).json() as Stand;
  const pick = (role: 'old' | 'new') => {
    if (role === 'old') return state.servers.find((server) => server.name === 'a') as Server;
    if (target === 'blood') return state.servers.find((server) => server.name === 'blood') ?? state.servers.at(-1) as Server;
    return state.servers.find((server) => server.name === target) ?? state.servers.at(-1) as Server;
  };
  const old = pick('old');
  const other = target === 'old' ? state.servers.find((server) => server.name === 'b') ?? state.servers.at(-1) as Server : pick('new');
  stands.push({ old: state.old, servers: [old, other] });
}

const totals = { compared: 0, differing: 0 };
const shards = await Promise.all(stands.map(async (stand, shard) => {
  const pair = new Pair(group, catalog, stand.servers);
  const lines: string[] = [];
  let dirty = false;
  let compared = 0;
  let differing = 0;
  await pair.reset();
  for (let i = shard; i < work.length; i += stands.length) {
    const { call, reset } = work[i] as { call: Call; reset: boolean };
    if ((reset || dirty) && call.method !== 'GET' && call.method !== 'HEAD' && call.method !== 'OPTIONS') {
      await pair.reset();
    } else if (dirty) {
      await pair.reset();
      dirty = false;
    }
    let result: Awaited<ReturnType<Pair['step']>>;
    const began = performance.now();
    try {
      result = await pair.step(call);
    } catch (error) {
      lines.push(`${call.method} ${call.target} | role=${call.auth} | frame=${call.frame ?? 'plain'} | error: ${String(error).replaceAll(/\s+/g, ' ').slice(0, 300)}`);
      differing += 1;
      dirty = true;
      continue;
    }
    compared += 1;
    const took = Math.round(performance.now() - began);
    if (took > 3000) console.error(`slow ${took} ms: ${call.method} ${call.target} ${call.auth} ${call.frame ?? 'plain'}`);
    const [old, now] = result.seen as [Seen, Seen];
    for (const diff of result.diffs) {
      lines.push(lineOf(call, old, now, diff));
      differing += 1;
    }
    if (call.method !== 'GET' && call.method !== 'HEAD' && call.method !== 'OPTIONS') dirty = true;
  }
  return { lines, compared, differing, index: shard };
}));
for (const shard of shards.sort((a, b) => a.index - b.index)) {
  for (const line of shard.lines) console.log(line);
  totals.compared += shard.compared;
  totals.differing += shard.differing;
}
console.error(`${totals.compared} cells compared on ${stands.length} stand${stands.length === 1 ? '' : 's'}, ${totals.differing} difference lines`);
if (totals.compared === 0) process.exit(2);
process.exit(totals.differing > 0 ? 1 : 0);
