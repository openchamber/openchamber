import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

async function exercise(root) {
  const items = await import(pathToFileURL(resolve(root, 'lib/tracked-items/items.js')));
  const base = { provider: 'github', kind: 'pull', owner: ' Team ', repo: ' Repo ', number: 12 };
  const inputs = [
    base, { ...base, owner: 'team' }, { ...base, accountId: ' Local ' },
    { ...base, number: 0 }, { ...base, number: 2.5 }, { ...base, owner: 'nested/owner' },
    { ...base, kind: 'discussion' }, { ...base, instance: 'Example.test' },
    { ...base, provider: 'gitlab', instance: 'https://Host.test/path', owner: 'nested/owner' },
    { ...base, provider: 'gitea', instance: 'file:///path' },
    { provider: 'linear', identifier: ' oc-12 ' },
    { provider: 'external', identifier: 'a', kind: 'work-item' },
    { provider: 'custom', identifier: 'oc-12', kind: 'work-item', instance: 'https://HOST.test:443/page' },
    { provider: 'custom', identifier: 'bad/path', kind: 'work-item' }, null, [], {}, 0,
  ];
  assert.equal(items.parseTrackedItems(inputs, inputs.length - 1), null);
  const map = items.parseTrackedItems(inputs, inputs.length);
  assert.ok(map instanceof Map);
  const output = inputs.map(raw => {
    const parsed = items.parseTrackedItem(raw);
    return [items.isPlainRecord(raw), items.isCachedTrackedState(raw), items.isTrackedItemInput(raw),
      parsed, parsed && items.trackedItemKey(parsed), parsed && !items.isWorkItem(parsed) && items.threadInstance(parsed)];
  });
  return { map, output };
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('Tracked work items, account-specific threads, defaults and deduplication match');
