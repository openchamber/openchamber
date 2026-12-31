import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as pause } from 'node:timers/promises';

async function exercise(root) {
  const load = name => import(pathToFileURL(resolve(root, `lib/tracked-items/${name}.js`)));
  const { createTrackedItemsService } = await load('service');
  const { parseTrackedItems } = await load('items');
  const pull = { kind: 'pull', provider: 'github', owner: 'Example', repo: 'Repo', number: 7 };
  const thread = { ...pull, kind: 'issue' };
  const work = { kind: 'work-item', provider: 'linear', identifier: 'ABC-123' };
  const interest = parseTrackedItems([pull, thread, work], 3);
  const reads = [], events = [], seen = [];
  const result = { ...pull, repo: 'repo', state: 'open', checks: { state: 'pending' } };
  let attempts = 0;
  const service = createTrackedItemsService({
    isConnectionOpen: id => id === 'live',
    send(id, { properties }) {
      assert.equal(id, 'live');
      events.push(properties.states.map(({ key, state }) => [key, state]));
      return true;
    },
    readers: {
      async sourceControl(query) {
        reads.push(query);
        if (++attempts === 1) return { status: 'unavailable', retryAfterMs: 20 };
        return { status: 'ok', pulls: [result], issues: [{ ...thread, state: 'closed' }] };
      },
      async workItems(query) {
        reads.push(query);
        return { status: 'ok', items: [{ identifier: 'abc-123', state: { category: 'done' } }] };
      },
    },
  });
  async function until(predicate) {
    for (let i = 0; i < 300 && !predicate(); i++) await pause(5);
    assert.ok(predicate());
  }
  try {
    assert.equal(service.ready(), service.ready());
    await service.ready();
    assert.throws(() => service.setInterest('missing', interest), { code: 'unknown-connection' });
    const release = service.subscribe(states => {
      for (const { requestedAt, key, state } of states) {
        assert.ok(requestedAt > 0);
        seen.push([key, state]);
      }
    });
    assert.deepEqual(service.setInterest('live', interest, { visible: false }), []);
    await pause(10);
    assert.deepEqual(reads, []);
    service.setServerInterest('pr', parseTrackedItems([pull], 1), { queueRemovals: true });
    service.setPresence('live', true);
    await until(() => seen.length === 3);
    assert.equal(reads[0].pulls[0].queueRemoval, true);
    const known = service.setInterest('live', interest);
    assert.equal(known[0].state, result);
    assert.equal(known[1].state.state, 'closed');
    assert.equal(known[2].state.identifier, 'abc-123');
    service.refreshProvider('github');
    await until(() => seen.length === 4);
    assert.equal(events.length, 2);
    assert.deepEqual(reads.at(-1).issues, []);
    service.refreshItem('github', { owner: 'EXAMPLE', repo: 'repo', number: 7 });
    await until(() => seen.length === 5);
    assert.equal(reads.at(-1).issues.length, 1);
    assert.equal(release(), true);
    assert.equal(release(), false);
    return { reads, seen, events };
  } finally { service.dispose(); }
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('Tracked scheduling, provider retries, queue interest, unchanged server reads and listener identity match');
