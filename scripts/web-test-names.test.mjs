import assert from 'node:assert/strict';
import { test } from 'node:test';

import { testCommands, unmatchedNames } from '../packages/web/scripts/run-tests.mjs';

const available = ['opencode-server/prepare.test.mjs', 'opencode-server/serve.test.mjs'];
const vitest = (...rest) => ['node_modules/vitest/vitest.mjs', 'run', ...rest];

test('a named server test runs alone, and no names run everything', () => {
  assert.deepEqual(testCommands([], available), [vitest(), ['--test', ...available]]);
  assert.deepEqual(testCommands(['server/lib/git'], available), [vitest('server/lib/git')]);
  assert.deepEqual(testCommands(['packages/web/server/lib/git/service.test.js', '-t', 'stages'], available), [vitest('server/lib/git/service.test.js', '-t', 'stages')]);
  assert.deepEqual(testCommands(['opencode-server/serve.test.mjs'], available), [['--test', available[1]]]);
  assert.deepEqual(testCommands(['server/lib/git', 'opencode-server'], available), [vitest('server/lib/git'), ['--test', ...available]]);
  assert.deepEqual(testCommands(['opencode-server/gone.test.mjs'], available), []);
});

test('one mistyped name among good ones is reported', () => {
  const files = ['/repo/packages/web/server/lib/git/service.test.js', '/repo/packages/web/opencode-server/serve.test.mjs'];
  assert.deepEqual(unmatchedNames(['server/lib/git', 'packages/web/opencode-server/', 'service.test'], files), []);
  assert.deepEqual(unmatchedNames(['server/lib/git', 'opencode-server/gone.test.mjs', 'sevrer/lib'], files), ['opencode-server/gone.test.mjs', 'sevrer/lib']);
  assert.deepEqual(unmatchedNames(['server/lib/git', '-t', 'stages a file'], files), []);
});
