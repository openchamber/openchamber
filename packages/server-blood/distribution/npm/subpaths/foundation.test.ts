import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as events from './lib/event-stream/guards.ts';
import * as guests from './lib/guests/input-guards.ts';
import { asControlError, controlErrorFields, OpenChamberControlError } from './lib/openchamber-control/error.ts';

test('control errors preserve native details but only forward explicit goal state from foreign errors', () => {
  const stash = { ref: 'ref', hash: 'abc', message: 'saved' };
  const error = new OpenChamberControlError('busy', 409, { stash, busy: 'queued' });
  assert.equal(asControlError(error, 'fallback'), error);
  assert.equal(error.stash, stash);
  assert.equal(error.busy, 'queued');

  const foreign = Object.assign(new Error('failed'), { statusCode: '0', status: '422', goalConfigured: true, stash });
  const normalized = asControlError(foreign, 'fallback');
  assert.equal(normalized.message, 'failed');
  assert.equal(normalized.statusCode, 422);
  assert.equal(normalized.goalConfigured, true);
  assert.equal('stash' in normalized, false);
  assert.equal(asControlError({ message: 'ignored' }, 'fallback').message, 'fallback');
  assert.equal(asControlError(null, 'fallback', 503).statusCode, 503);
  assert.equal(controlErrorFields(undefined), undefined);
  assert.equal(controlErrorFields('text')?.valueOf(), 'text');
});

test('guest errors accept inherited and undefined fields on objects and functions', () => {
  assert.ok(guests.hasErrorCode(Object.create({ code: undefined })));
  assert.ok(guests.hasErrorName(() => {}));
  assert.ok(guests.hasErrorMessage(new Error()));
  assert.ok(guests.hasStatusCode({ statusCode: null }));
  assert.equal(guests.hasStatusCode({ status: 500 }), false);
  assert.equal(guests.hasErrorName(null), false);
  assert.equal(guests.hasErrorCode('code'), false);
});

test('JSON arrays are containers but never objects in both public guard modules', () => {
  for (const guards of [events, guests]) {
    assert.ok(guards.isJsonContainer([]));
    assert.equal(guards.isJsonObject([]), false);
    assert.ok(guards.isJsonObject({}));
    assert.equal(guards.isJsonContainer(null), false);
    assert.equal(guards.isJsonContainer(undefined), false);
    assert.ok(guards.isString(''));
    assert.equal(guards.isString(0), false);
  }
  assert.ok(events.isNumber(NaN));
  assert.equal(events.isNumber('1'), false);
});
