import { afterEach, describe, expect, test } from 'bun:test';

import { fileReferenceExists, isLookupableFilePath, lookupFilesByName } from './fileReferenceStat';

const originalFetch = globalThis.fetch;

const calls: Array<{ url: string; headers: Headers }> = [];

const stubFetchWith = (respond: () => Response) => {
  calls.length = 0;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : input.toString();
    const headers = new Headers(init?.headers);
    calls.push({ url, headers });
    return respond();
    // SAFETY: the stub preserves the fetch signature; every caller in this
    // file restores globalThis.fetch in afterEach.
  }) as typeof fetch;
};

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('fileReferenceExists directory scoping (issue 3019)', () => {
  test('keeps edge spaces in stat requests and cache keys', async () => {
    stubFetchWith(() => Response.json({ exists: true }));
    for (const path of ['/spaces-test/report.md', '/spaces-test/  report.md', '/spaces-test/report.md  ']) {
      expect(await fileReferenceExists(path, '/spaces-test')).toBe(true);
    }
    expect(calls.map(({ url }) => new URL(url, 'http://localhost').searchParams.get('path'))).toEqual([
      '/spaces-test/report.md', '/spaces-test/  report.md', '/spaces-test/report.md  ',
    ]);
  });

  test('sends the session directory on the stat probe', async () => {
    stubFetchWith(() => new Response(JSON.stringify({ path: '/repo-b/src/index.ts', isFile: true, size: 12 }), { status: 200 }));

    const exists = await fileReferenceExists('/repo-b/src/index.ts', '/repo-b');

    expect(exists).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('/api/fs/stat?path=%2Frepo-b%2Fsrc%2Findex.ts&optional=true');
    expect(calls[0].headers.get('x-opencode-directory')).toBe('/repo-b');
  });

  test('treats a workspace rejection under one directory as unknown under another directory', async () => {
    // Directory A resolves the workspace on the server (the browsed
    // lastDirectory), so the probe for a path under B is rejected with 400
    // and resolves false. The same path probed under B itself must issue a
    // fresh request rather than reuse A's cached rejection.
    stubFetchWith(() => {
      const directoryHint = calls[calls.length - 1]?.headers.get('x-opencode-directory') ?? null;
      if (directoryHint !== '/repo-b') {
        return new Response(JSON.stringify({ error: 'Path is outside of active workspace' }), { status: 400 });
      }
      return new Response(JSON.stringify({ path: '/repo-b/lib/main.ts', isFile: true, size: 12 }), { status: 200 });
    });

    const rejectedUnderA = await fileReferenceExists('/repo-b/lib/main.ts', '/repo-a');
    const acceptedUnderB = await fileReferenceExists('/repo-b/lib/main.ts', '/repo-b');

    expect(rejectedUnderA).toBe(false);
    expect(acceptedUnderB).toBe(true);
    expect(calls).toHaveLength(2);
  });

  test('asks again after the server could not answer', async () => {
    stubFetchWith(() => (calls.length === 1
      ? Response.json({ code: 'DIRECTORY_UNREACHABLE' }, { status: 503 })
      : Response.json({ exists: true })));
    expect(await fileReferenceExists('/nas/lib.ts', '/nas')).toBe(false);
    expect(await fileReferenceExists('/nas/lib.ts', '/nas')).toBe(true);
  });

  test('serves a repeated probe under the same directory from the cache', async () => {
    stubFetchWith(() => new Response(JSON.stringify({ path: '/repo-c/lib.ts', isFile: true, size: 4 }), { status: 200 }));

    await fileReferenceExists('/repo-c/lib.ts', '/repo-c');
    const warm = await fileReferenceExists('/repo-c/lib.ts', '/repo-c');

    expect(warm).toBe(true);
    expect(calls).toHaveLength(1);
  });
});

describe('isLookupableFilePath', () => {
  test('sends the short forms agents write to the name index', () => {
    expect(isLookupableFilePath('intro.md')).toBe(true);
    expect(isLookupableFilePath('scripts/intro.md')).toBe(true);
    expect(isLookupableFilePath('packages/ui/src/main.tsx')).toBe(true);
  });

  test('leaves absolute paths out, since the index only holds workspace files', () => {
    expect(isLookupableFilePath('/etc/intro.md')).toBe(false);
    expect(isLookupableFilePath('~/notes/intro.md')).toBe(false);
    expect(isLookupableFilePath('C:/work/intro.md')).toBe(false);
    expect(isLookupableFilePath('C:\\work\\intro.md')).toBe(false);
    expect(isLookupableFilePath('\\\\server\\share\\intro.md')).toBe(false);
  });

  test('leaves out values the name index refuses, so the miss stays a plain miss', () => {
    expect(isLookupableFilePath('docs\\intro.md')).toBe(false);
    expect(isLookupableFilePath('C:intro.md')).toBe(false);
    expect(isLookupableFilePath('scripts/a:b.md')).toBe(false);
    expect(isLookupableFilePath('app/[id]/page.tsx')).toBe(false);
    expect(isLookupableFilePath('scripts/../intro.md')).toBe(false);
    expect(isLookupableFilePath('scripts//intro.md')).toBe(false);
    expect(isLookupableFilePath(`${'a'.repeat(256)}.md`)).toBe(false);
  });
});

describe('lookupFilesByName', () => {
  test('names a file another machine found by the session directory key', async () => {
    stubFetchWith(() => Response.json({ paths: ['/home/me/repo/docs/scripts/intro.md'] }));
    expect(await lookupFilesByName('intro.md', '/nodes/0123456789ab/home/me/repo'))
      .toEqual(['/nodes/0123456789ab/home/me/repo/docs/scripts/intro.md']);
  });
});
