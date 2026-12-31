import assert from 'node:assert/strict';
import test from 'node:test';
import { cacheStatements } from './sqlite-statements.mjs';

test('SQLite reuses statements per connection, evicts the least recently used and expires from preparation', (t) => {
  const now = t.mock.method(Date, 'now', () => 100);
  const db = { prepare: (sql) => ({ sql }) };
  const prepare = cacheStatements(db, 2, 10);
  const first = prepare('first');
  const second = prepare('second');
  now.mock.mockImplementation(() => 109);
  assert.equal(prepare('first'), first);
  prepare('third');
  assert.equal(prepare('first'), first);
  assert.notEqual(prepare('second'), second);
  assert.notEqual(cacheStatements(db, 2, 10)('first'), first);
  now.mock.mockImplementation(() => 110);
  assert.notEqual(prepare('first'), first);
});

test('failed preparations leave cached statements usable and retry on the next lookup', () => {
  let failed = false;
  const prepare = cacheStatements({
    prepare(sql) {
      if (sql === 'missing' && !failed) {
        failed = true;
        throw new Error('no such table');
      }
      return { sql };
    },
  }, 1, Infinity);
  const first = prepare('first');
  assert.throws(() => prepare('missing'), /no such table/);
  assert.equal(prepare('first'), first);
  assert.equal(prepare('missing').sql, 'missing');
});
