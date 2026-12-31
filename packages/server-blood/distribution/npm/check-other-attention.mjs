import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

async function exercise(root) {
  const load = name => import(pathToFileURL(resolve(root, `lib/${name}.js`)));
  const policy = await load('pools/worker-policy');
  const link = { kind: 'workflow-agent', poolId: 'pool_id' };
  assert.equal(policy.workerLink({ openchamber: link }), link);
  const rules = policy.workerPermissions([]);
  assert.equal(policy.workerPermissions(rules), rules);
  const inherited = { action: 'read', resource: '*', effect: 'allow' };
  const prior = rules.filter(rule => rule.action !== 'opencode_api');
  const updated = policy.workerPermissions([inherited, { action: 'execute', resource: '*', effect: 'deny' }, ...prior]);
  assert.equal(updated[0], inherited);
  assert.deepEqual(updated, [inherited, ...rules]);
  if (prior.length !== rules.length) {
    assert.deepEqual(policy.workerPermissions([inherited, ...prior]), [inherited, ...rules]);
    assert.deepEqual(rules.filter(rule => rule.action === 'opencode_api'), [{ action: 'opencode_api', resource: '*', effect: 'deny' }]);
    assert.equal(policy.workerGuidance, 'Use the supplied inputs. Do not look up tools, poll or read other sessions. Only for missing data call tools.openchamber({action,parameters:{squad}}) in execute or openchamber directly. Your claim identifies the squad. The owner arranges review in manual squads, otherwise the coordinator does. Never delegate or ask the user. Report directly with openchamber_report.');
  }
  const { openOrchestrator } = await load('orchestrator/database');
  const { createAttention } = await load('watch/attention');
  const { configSchema, storedConfigSchema } = await load('watch/contracts');
  const { readSample, quotaNews } = await load('watch/quota');
  const config = configSchema.parse({ mode: 'quota', providerId: 'local', window: 'daily', reset: true, remainingPercent: 20 });
  const sample = readSample(config, { ok: true, fetchedAt: 500, usage: { windows: {
    daily: { remainingPercent: 50, resetAt: 'invalid', resetAfterSeconds: 10 },
  } } });
  assert.equal(sample.resetAt, 10500);
  const quota = [10, 50, null].flatMap(remaining => [0, 1000, 11000].map(at =>
    quotaNews(config, sample, { remaining, at, resetAt: 30000 })));
  assert.equal(storedConfigSchema.parse({ mode: 'overview' }).minutes, 20);
  const dir = await mkdtemp(join(tmpdir(), 'attention-'));
  const db = openOrchestrator(dir);
  let time = 1700000000000;
  try {
    const watch = createAttention(db, () => ++time);
    const owner = 'owner';
    const assignments = ['squad_one/a', 'squad_one/b'].map(item => ({ item, choice: { group: 'pair', total: 2, note: 'review' } }));
    const cancel = watch.started(owner, assignments);
    cancel();
    assert.deepEqual(watch.owners(), []);
    watch.started(owner, assignments);
    const first = watch.read(owner);
    watch.reported(owner, { item: assignments[0].item, text: 'ready' });
    const snapshot = { busy: false, completed: [{ item: assignments[1].item, text: 'done' }] };
    watch.settle(owner, first.revision, snapshot, 123);
    assert.equal(watch.read(owner).requests.length, 2);
    watch.settle(owner, watch.read(owner).revision, snapshot, 124);
    assert.deepEqual(watch.read(owner).requests, []);
    watch.started(owner);
    watch.settle(owner, watch.read(owner).revision, { busy: false, completed: [] }, 125);
    const alerts = db.all('SELECT payload FROM watch_deliveries ORDER BY rowid').map(row => {
      const { text, stoppedAt } = JSON.parse(row.payload);
      return { text, stoppedAt };
    });
    assert.equal(alerts.length, 2);
    assert.match(alerts[0].text, /Your assignment finished\.\nreview/);
    assert.equal(alerts[1].stoppedAt, 125);
    watch.discardStop(owner);
    assert.equal(db.all('SELECT * FROM watch_deliveries').length, 1);
    return { prior, alerts, quota, actions: policy.workerActions, tools: policy.workerTools };
  } finally { db.close(); await rm(dir, { recursive: true, force: true }); }
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('Worker policy identity, quota boundaries, grouped completion, stale settlement and stop alerts match');
