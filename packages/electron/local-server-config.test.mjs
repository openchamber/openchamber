import assert from 'node:assert/strict';
import os from 'node:os';
import test from 'node:test';

import { isMachineLocalHostname } from './local-server-config.mjs';

test('local addresses include loopback, wildcard and this machine', () => {
  assert.equal(isMachineLocalHostname('localhost'), true);
  assert.equal(isMachineLocalHostname('127.0.0.1'), true);
  assert.equal(isMachineLocalHostname('[::1]'), true);
  assert.equal(isMachineLocalHostname('0.0.0.0'), true);
  assert.equal(isMachineLocalHostname('::'), true);
  const own = Object.values(os.networkInterfaces()).flat().find((entry) => entry?.address)?.address;
  if (own) assert.equal(isMachineLocalHostname(own), true);
});

test('a foreign host and an empty value are not local', () => {
  assert.equal(isMachineLocalHostname('example.com'), false);
  assert.equal(isMachineLocalHostname(''), false);
  assert.equal(isMachineLocalHostname(undefined), false);
});
