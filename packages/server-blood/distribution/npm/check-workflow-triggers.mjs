import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
const file = 'lib/workflows/triggers/meta.js';
async function exercise(source) {
  const { readTriggerMeta, nextCronFire, webhookTriggerOf, WorkflowTriggerError } = await import(pathToFileURL(source).href);
  const cron = { cron: '0 9 * * 1-5', timezone: 'Europe/Kyiv' };
  const hook = { webhook: 'generic', deliveryHeader: 'X-Id' };
  const parsed = readTriggerMeta({ triggers: [cron, { event: 'pr' }, hook] });
  assert.equal(webhookTriggerOf(parsed.triggers).trigger, parsed.triggers[2]);
  const next = nextCronFire(cron, Date.parse('2026-03-27T13:00:00Z'));
  assert.equal(next, Date.parse('2026-03-30T06:00:00Z'));
  const errors = [[hook, hook], [{ event: 'broken' }], [cron, { cron: 'x y' }],
    [{ webhook: 'github', deliveryHeader: 'Custom' }], [{ event: 'pr', args: { x: null } }]].map(triggers => {
    try { readTriggerMeta({ triggers }); } catch (error) {
      assert(error instanceof WorkflowTriggerError);
      return error.message;
    }
    assert.fail('Expected WorkflowTriggerError');
  });
  return { parsed, next, errors };
}
assert.deepEqual(await exercise(require.resolve(`@openchamber/web/server/${file}`)), await exercise(resolve(reference, file)));
console.log('Trigger identity, webhook constraints, validation errors and daylight saving time match');
