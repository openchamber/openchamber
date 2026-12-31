import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const reference = pathToFileURL(resolve(process.argv[2]) + '/').href;
if (process.argv[4]) registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.startsWith(reference) && ['@openchamber/sdk', '@openchamber/sdk/schemas'].includes(specifier)) {
      const file = specifier.endsWith('/schemas') ? 'schemas' : 'index';
      return { shortCircuit: true, url: pathToFileURL(resolve(process.argv[4], `dist/${file}.js`)).href };
    }
    return next(specifier, context);
  },
});
async function exercise(root) {
  const { createBuiltInWaits } = await import(pathToFileURL(resolve(root, 'lib/extension-waits/builtin-waits.js')));
  const calls = [];
  const rows = [];
  let time = 600000;
  let runs = 0;
  const timers = new Set();
  const runtime = createBuiltInWaits({
    now: () => time, owner: 'server', createId: () => 'abcdefgh', storedWaits: () => rows,
    isSessionArchived: () => false, isCurrent: row => rows.includes(row), endWait: assert.fail,
    timers: { setTimeout(fn, delay) { timers.add(fn); assert.equal(delay, 300000); return fn; }, clearTimeout(fn) { timers.delete(fn); } },
    failureLimitMs: 120000, warn: () => {},
    async request(path, { method }) {
      calls.push([path, method]);
      if (path === '/api/info') return { version: '2.6.1' };
      if (method === 'POST') return { id: 'keep' };
      if (method === 'DELETE') return;
      if (path.endsWith('/keep')) {
        if (++runs === 1) throw new Error('offline');
        return runs === 2 ? { status: 'running', runCount: 1 } : { status: 'done', state: { wake: 'result' } };
      }
      return ['keep', 'expired', 'recent'].map(id => ({
        id, name: 'OpenChamber script wait server', time: { created: id === 'recent' ? time : 1 },
      }));
    },
  });
  const sources = await runtime.sources();
  assert.deepEqual(sources.map(item => item.source), ['timer', 'script']);
  const prepare = (name, args) => runtime.prepare(name, { sessionID: 'child', rawArgs: JSON.stringify(args) })();
  await assert.rejects(prepare('timer', { minutes: 0 }), { status: 400 });
  const timer = await prepare('timer', { minutes: 1 });
  runtime.markTimers([timer.record]);
  assert.equal(timer.record.wake.summary, '1 minute passed.');
  const { record, next, discard } = await prepare('script', { code: 'return state', minutes: 3 });
  rows.push(record);
  await runtime.checkPending(rows);
  assert.equal(record.failingSince, time);
  time += 30000;
  await runtime.checkPending(rows);
  assert.equal(record.failingSince, null);
  assert.equal(record.state.runCount, 1);
  assert.equal(record.nextCheckAt, time + 60000);
  await runtime.collectOrphans();
  assert.ok(calls.at(-1)[0].endsWith('/expired'));
  assert.equal(timers.size, 1);
  await runtime.checkPending(rows);
  assert.equal(record.wake.summary, 'result');
  await discard();
  runtime.stop();
  assert.equal(timers.size, 0);
  return { timer, record, next, calls };
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('Timer firing, script retry and recovery, orphan grace, discard and cleanup match');
