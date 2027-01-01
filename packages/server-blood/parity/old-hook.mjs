// Loaded into the old server with --import. It only observes:
//   GET  /coverage  V8 block counts of the server bundles since the start
//   POST /schemas   the zod schemas that were given the request body in `body`
import { registerHooks } from 'node:module';
import { createServer } from 'node:http';
import { Session } from 'node:inspector';

const seen = [];
// V8 starts counting again after every reading, so earlier readings stay in the answer.
const counted = [];
globalThis.__parityParsed = (schema, value) => {
  seen.push([schema, value]);
  if (seen.length > 4000) seen.splice(0, 2000);
};
registerHooks({
  load(url, context, next) {
    const loaded = next(url, context);
    if (!url.endsWith('/zod/v4/core/parse.js')) return loaded;
    const source = String(loaded.source).replaceAll('schema._zod.run({ value, issues: [] }', '(globalThis.__parityParsed(schema, value), schema)._zod.run({ value, issues: [] }');
    if (!source.includes('__parityParsed')) throw new Error('zod changed, update old-hook.mjs');
    return { ...loaded, source };
  },
});
const session = new Session();
session.connect();
session.post('Profiler.enable');
session.post('Profiler.startPreciseCoverage', { callCount: true, detailed: true });

const server = createServer(async (req, res) => {
  const send = (value) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(value)); };
  if (req.url === '/coverage') {
    session.post('Profiler.takePreciseCoverage', (error, result) => {
      if (error) { res.statusCode = 500; res.end(String(error)); return; }
      counted.push(...result.result.filter((s) => s.url.includes('/packages/web/build/')).map(({ url, functions }) => ({ url, functions })));
      send(counted);
    });
    return;
  }
  // Anything else on this machine may look at an open port. Never let that reach the server.
  if (req.method !== 'POST' || req.url !== '/schemas') { res.statusCode = 404; res.end(); return; }
  let text = '';
  for await (const chunk of req) text += chunk;
  const { z } = await import(process.env.PARITY_ZOD);
  let wanted;
  try { wanted = JSON.stringify(JSON.parse(text).body); } catch { res.statusCode = 400; res.end(); return; }
  const out = new Set();
  for (const [schema, value] of seen) {
    let same = false;
    try { same = JSON.stringify(value) === wanted; } catch { /* not a body */ }
    if (!same) continue;
    try { out.add(JSON.stringify(z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }))); } catch { /* no JSON form */ }
  }
  seen.length = 0;
  send([...out].map((item) => JSON.parse(item)));
});
// A process the server forks loads this file too.
if (!process.send) server.listen(Number(process.env.PARITY_HOOK_PORT), '127.0.0.1');
server.unref();
