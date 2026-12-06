import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';

import { initializeMainProcessLog } from './main-process-log.mjs';

const fakes = () => {
  const log = { initialize: () => {}, transports: { file: {}, console: {} }, functions: {}, error: () => {}, info: () => {}, debug: () => {} };
  const app = { getPath: (name) => (name === 'logs' ? '/profile/logs' : ''), on: () => {} };
  return { log, app };
};

test('an instance with its own profile keeps main.log in that profile', (t) => {
  const saved = { ...console };
  t.after(() => { Object.assign(console, saved); delete process.env.OPENCHAMBER_DESKTOP_USER_DATA_DIR; });
  process.env.OPENCHAMBER_DESKTOP_USER_DATA_DIR = '/profile';
  const { log, app } = fakes();
  initializeMainProcessLog({ app, log, isDev: false });
  assert.equal(log.transports.file.resolvePathFn({ fileName: 'main.log' }), path.join('/profile/logs', 'main.log'));

  delete process.env.OPENCHAMBER_DESKTOP_USER_DATA_DIR;
  const plain = fakes();
  initializeMainProcessLog({ app: plain.app, log: plain.log, isDev: false });
  assert.equal(plain.log.transports.file.resolvePathFn, undefined);
});
