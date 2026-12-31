import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
const file = 'lib/guests/settings.js';
async function exercise(source) {
  const { acceptsSetting, extensionSettingsOf, serviceSettingsOf } = await import(pathToFileURL(source).href);
  const fields = [
    { type: 'text', id: 'key', secret: true },
    { type: 'text', id: 'label', default: 'public' },
    { type: 'select', id: 'choice', options: [{ value: 'blue' }], default: 'blue' },
    { type: 'boolean', id: 'active', default: false },
  ];
  assert(acceptsSetting(fields[0], '🚲'.repeat(1000)));
  assert(!acceptsSetting(fields[0], '🚲'.repeat(1001)));
  assert(!acceptsSetting(fields[0], ''));
  const entry = {
    settings: { label: 'old', keep: 'kept', extra: 'removed' },
    extensionSettings: {
      label: { secret: true, value: 'private' },
      key: { secret: true, value: 'test' },
      choice: { secret: false, value: 'unknown' },
    },
  };
  const settings = [{ fields }];
  const projected = extensionSettingsOf(entry, settings);
  assert.equal(projected.settings.label, 'public');
  assert.deepEqual(projected.secrets, { key: 'test' });
  const service = serviceSettingsOf(entry, { integration: { settings: [{ id: 'label' }, { id: 'keep' }] }, settings });
  assert.deepEqual(service, { keep: 'kept', label: 'public', key: 'test', active: 'false', choice: 'blue' });
  return { projected, service };
}
assert.deepEqual(await exercise(require.resolve(`@openchamber/web/server/${file}`)), await exercise(resolve(reference, file)));
console.log('Guest setting limits, private field changes, defaults and declared service values match');
