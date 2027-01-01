import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const directory = process.argv[2];
if (!directory || process.argv.length !== 3) {
  throw new Error('Usage: route-ids.mjs <staged server directory>');
}

const builders = new Map();
const roots = [];
const routes = new Map();
let registrations = 0;
function register(id, operation, location) {
  registrations++;
  const previous = routes.get(id);
  if (!previous) {
    routes.set(id, { operation, location });
  } else if (previous.operation !== operation && !shared.has(id)) {
    console.error(`route_id ${id}: ${previous.operation} (${previous.location}) conflicts with ${operation} (${location})`);
    process.exitCode = 1;
  }
}

const shared = new Set();
const calls = /\/\/[^\n]*|"""[\s\S]*?"""|"(?:\\.|[^"\\])*"|\b(\w+)\s*\(\s*mut\s+b\s*\)|\bb\s*\.\s*add(?:_with_plan)?\s*\(/g;
const args = /^\s*http\.Method\.(\w+)\s*,\s*("[^"]+"|\w+)\s*,\s*(\d+)\s*[,)]/;

function trackerRoutes(source, index, location) {
  const loop = /let tracker_route: u32 = (\d+)\s+for method in \[((?:http\.Method\.\w+,?\s*)+)\] \{([^{}]*)tracker_route \+= 2\s*\}/.exec(source);
  if (!loop || index < loop.index || index >= loop.index + loop[0].length) return false;
  const call = /^b\.add_with_plan\(method,\s*"([^"]+)",\s*tracker_route(\s*\+\s*1)?,/.exec(source.slice(index));
  if (!call) return false;
  const start = Number(loop[1]) + (call[2] ? 1 : 0);
  for (const [i, method] of loop[2].split(',').entries()) {
    register(start + i * 2, `${method.trim().slice('http.Method.'.length).toUpperCase()} ${call[1]}`, location);
  }
  return true;
}

for (const file of readdirSync(directory, { withFileTypes: true })) {
  if (!file.isFile() || !file.name.endsWith('.blood') || file.name.endsWith('_tests.blood')) continue;
  const source = readFileSync(join(directory, file.name), 'utf8');
  if (!source.includes('http.RouterBuilder')) continue;
  const empty = /^priv fn (\w+)\(mut _b: http\.RouterBuilder\) fails \{ http\.RouteConflict \} \{\}$/gm;
  for (const fn of source.matchAll(empty)) {
    builders.set(fn[1], { file: file.name, source: '', line: source.slice(0, fn.index).split('\n').length });
  }
  const definition = /^([ \t]*)(?:priv |pub )?fn (\w+)\(mut b: http\.RouterBuilder\)/gm;
  for (const fn of source.matchAll(definition)) {
    const start = fn.index + fn[0].length;
    if (/^[^\n]*\{ http\.Exchange\.routes\(mut b\)\? \}\n/.test(source.slice(start))) continue;
    const end = source.indexOf(`\n${fn[1]}}`, start);
    if (end === -1) throw new Error(`Missing end of ${fn[2]} in ${file.name}`);
    const builder = { file: file.name, source: source.slice(start, end), line: source.slice(0, start).split('\n').length };
    if (fn[2] === 'routes') roots.push(builder);
    else builders.set(fn[2], builder);
  }
}

function visit({ file, source, line }) {
  // Addresses of one kind may answer under one ID when the router says so.
  for (const [, id] of source.matchAll(/^\s*b\.share_id\((\d+)\)$/gm)) shared.add(Number(id));
  for (const call of source.matchAll(calls)) {
    const location = `${file}:${line + source.slice(0, call.index).split('\n').length - 1}`;
    if (call[1]) {
      const helper = builders.get(call[1]);
      if (!helper) throw new Error(`${location}: unknown route builder ${call[1]}`);
      visit(helper);
      continue;
    }
    if (!call[0].startsWith('b')) continue;
    const match = args.exec(source.slice(call.index + call[0].length));
    if (!match) {
      if (trackerRoutes(source, call.index, location)) continue;
      console.error(`${location}: unsupported route registration, cannot verify route_id`);
      process.exitCode = 1;
      continue;
    }
    const [, method, path, id] = match;
    const route = path.startsWith('"') && !path.includes('$') ? path.slice(1, -1) : `${path} at ${location}`;
    register(Number(id), `${method.toUpperCase()} ${route}`, location);
  }
}

if (!roots.some(root => root.file === 'routes.blood')) throw new Error(`Missing server router in ${directory}`);
for (const root of roots) {
  routes.clear();
  shared.clear();
  registrations = 0;
  visit(root);
  if (!registrations) throw new Error(`No route registrations in ${root.file}`);
  console.log(`${root.file}: ${registrations} registrations, ${routes.size} distinct route IDs`);
}
