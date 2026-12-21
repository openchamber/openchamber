import { expect, test } from 'bun:test';

import { readStatusEntries } from './batch';

const clean = { current: 'main', tracking: null, ahead: 0, behind: 0, files: [], isClean: true };

test('a malformed line costs only its own entry, the lines after it are still read', async () => {
  const body = [
    JSON.stringify({ directory: '/a', status: clean, isGitRepository: true }),
    '{"directory": "/b", "status": broken',
    JSON.stringify({ directory: '/c', error: 'not readable' }),
    JSON.stringify({ directory: '/d', status: clean, isGitRepository: true }),
  ].join('\n');
  const directories: string[] = [];
  for await (const entry of readStatusEntries(new Response(body, { status: 200 }))) directories.push(entry.directory);
  expect(directories).toEqual(['/a', '/c', '/d']);
});
