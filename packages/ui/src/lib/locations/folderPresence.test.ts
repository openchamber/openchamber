import { afterEach, expect, spyOn, test } from 'bun:test';
import { z } from 'zod';
import { checkFolders, probeFolder, useFolderPresenceStore } from './folderPresence';

const ISLAND = 'a1b2c3d4e5f6';
afterEach(() => {
  useFolderPresenceStore.setState({ missing: new Set(), checkedAt: new Map() });
});

const bodySchema = z.object({ paths: z.array(z.string()) });
const pathsOf = (body: BodyInit | null | undefined): string[] => bodySchema.parse(JSON.parse(String(body))).paths;

test('asks this computer and each machine about its own folders, and remembers which are gone', async () => {
  const requests: Array<[string | null, string[]]> = [];
  const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
    const paths = pathsOf(init?.body);
    const header = new Headers(init?.headers).get('x-opencode-directory');
    requests.push([header ? decodeURIComponent(header) : null, paths]);
    // A machine answers with its own paths, not the hub's keys.
    const results = paths.map((path, index) => ({
      path: header ? path.replace(`/nodes/${ISLAND}`, '') : path,
      ...(index === 0 ? { isDirectory: true } : { isDirectory: false, reason: 'not-found' }),
    }));
    return Response.json({ results });
  });
  try {
    await checkFolders(['/work/app', '/work/.wt/gone', `/nodes/${ISLAND}/srv/app`, `/nodes/${ISLAND}/srv/.wt/gone`]);
  } finally {
    fetchSpy.mockRestore();
  }

  expect(requests.sort()).toEqual([
    [`/nodes/${ISLAND}/srv/app`, [`/nodes/${ISLAND}/srv/app`, `/nodes/${ISLAND}/srv/.wt/gone`]],
    [null, ['/work/app', '/work/.wt/gone']],
  ].sort());
  expect([...useFolderPresenceStore.getState().missing].sort()).toEqual([`/nodes/${ISLAND}/srv/.wt/gone`, '/work/.wt/gone']);
});

test('a folder whose computer does not answer is not called gone', async () => {
  const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async () => { throw new Error('offline'); });
  try {
    expect(await probeFolder(`/nodes/${ISLAND}/srv/.wt/gone`)).toBe('unknown');
  } finally {
    fetchSpy.mockRestore();
  }
  expect(useFolderPresenceStore.getState().missing.size).toBe(0);
});
