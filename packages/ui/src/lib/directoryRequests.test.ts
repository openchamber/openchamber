import { afterEach, expect, test } from 'bun:test';

import { recordRuntimeRequestDirectory, wasDirectoryRequested } from './directoryRequests';
import { getRuntimeApiBaseUrl, getRuntimeKey, switchRuntimeEndpoint } from '@/lib/runtime-switch';

const originalRuntime = getRuntimeKey();
const originalBase = getRuntimeApiBaseUrl();
afterEach(() => switchRuntimeEndpoint({ apiBaseUrl: originalBase, runtimeKey: originalRuntime }));

test('a request scoped to an OpenCode location marks its directory as opened', () => {
  recordRuntimeRequestDirectory(new Headers({ 'x-opencode-directory': encodeURIComponent('/work/a b/') }));
  expect(wasDirectoryRequested('/work/a b')).toBe(true);
  expect(wasDirectoryRequested('/work/never')).toBe(false);
});

test('opened directories do not carry over to another server', () => {
  recordRuntimeRequestDirectory(new Headers({ 'x-opencode-directory': '/work/d' }));
  switchRuntimeEndpoint({ apiBaseUrl: 'https://runtime-b.test', runtimeKey: 'runtime-b' });
  expect(wasDirectoryRequested('/work/d')).toBe(false);
});
