// Preload for the old backend: write down every route it registers with Express.
//   OLD_ROUTES=/tmp/old-routes.tsv node stand.mjs web <checkout>
// Routes behind a switch that is off in the stand are not registered and stay in the source list only.
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const need = createRequire(createRequire(process.argv[1]).resolve('express'));
const prototype = need('router').prototype;
const routes = [];
const mounts = new Map();
const { route, use } = prototype;
prototype.route = function record(path) {
  const made = route.call(this, path);
  routes.push({ router: this, path, made });
  return made;
};
prototype.use = function record(first, ...rest) {
  const path = typeof first === 'string' ? first : '';
  for (const handler of [first, ...rest].flat(9)) if (typeof handler === 'function') mounts.set(handler, { parent: this, path });
  return use.call(this, first, ...rest);
};
const prefix = (router) => {
  const mount = mounts.get(router);
  return mount ? prefix(mount.parent) + mount.path : '';
};
const save = () => {
  const rows = new Set();
  for (const { router, path, made } of routes) {
    for (const one of [path].flat()) {
      for (const method of Object.keys(made.methods)) rows.add([method === '_all' ? 'ALL' : method.toUpperCase(), prefix(router) + String(one)].join('\t'));
    }
  }
  const uses = new Set([...mounts.values()].filter((mount) => mount.path).map((mount) => `USE\t${prefix(mount.parent)}${mount.path}`));
  writeFileSync(process.env.OLD_ROUTES, `method\tpath\n${[...rows, ...uses].sort().join('\n')}\n`);
};
setInterval(save, 3000).unref();
process.on('exit', save);
