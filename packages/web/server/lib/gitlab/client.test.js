import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGitLabClient, createGitLabDownloader } from './client.js';

afterEach(() => vi.unstubAllGlobals());

const response = () => Response.json({ id: 1, username: 'user' });

describe('GitLab client credentials', () => {
  it('uses a bearer header for OAuth accounts', async () => {
    const fetch = vi.fn(async () => response());
    vi.stubGlobal('fetch', fetch);
    const client = createGitLabClient({ origin: 'https://gitlab.example.com', token: 'oauth-token', tokenType: 'oauth' });
    await client.Users.showCurrentUser();
    const headers = fetch.mock.calls[0][0].headers;
    expect(headers.get('authorization')).toBe('Bearer oauth-token');
  });

  it('uses a private-token header for PAT and glab accounts', async () => {
    const fetch = vi.fn(async () => response());
    vi.stubGlobal('fetch', fetch);
    const client = createGitLabClient({ origin: 'https://gitlab.example.com', token: 'pat-token' });
    await client.Users.showCurrentUser();
    const headers = fetch.mock.calls[0][0].headers;
    expect(headers.get('private-token')).toBe('pat-token');
  });

  it('refuses redirects so the credential header never leaves the instance', async () => {
    const fetch = vi.fn(async () => response());
    vi.stubGlobal('fetch', fetch);
    const client = createGitLabClient({ origin: 'https://gitlab.example.com', token: 'pat-token' });
    await client.Users.showCurrentUser();
    expect(fetch.mock.calls[0][0].redirect).toBe('error');
  });

  it('keeps GitBeaker query and body encoding', async () => {
    const fetch = vi.fn(async () => Response.json({ iid: 1 }));
    vi.stubGlobal('fetch', fetch);
    const client = createGitLabClient({ origin: 'https://gitlab.example.com', token: 'pat-token' });
    await client.MergeRequests.create(1, 'feature', 'main', 'Title', { targetProjectId: 2 });
    const request = fetch.mock.calls[0][0];
    expect(request.method).toBe('POST');
    expect(await request.json()).toMatchObject({ source_branch: 'feature', target_branch: 'main', target_project_id: 2 });
    await client.MergeRequests.all({ projectId: 1, perPage: 5, page: 2, state: 'opened' });
    expect(new URL(fetch.mock.calls[1][0].url).searchParams.get('per_page')).toBe('5');
  });

  it('does not re-send a mutation after a proxy 502', async () => {
    const fetch = vi.fn(async () => new Response('bad gateway', { status: 502, headers: { 'content-type': 'text/plain' } }));
    vi.stubGlobal('fetch', fetch);
    const client = createGitLabClient({ origin: 'https://gitlab.example.com', token: 'pat-token' });
    await expect(client.MergeRequests.create(1, 'feature', 'main', 'Title')).rejects.toMatchObject({ cause: { response: { status: 502 } } });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('retries reads after a transient 502', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    try {
      const fetch = vi.fn()
        .mockResolvedValueOnce(new Response('bad gateway', { status: 502 }))
        .mockResolvedValueOnce(response());
      vi.stubGlobal('fetch', fetch);
      const client = createGitLabClient({ origin: 'https://gitlab.example.com', token: 'pat-token' });
      const pending = client.Users.showCurrentUser();
      await vi.runAllTimersAsync();
      await expect(pending).resolves.toMatchObject({ id: 1 });
      expect(fetch).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('GitLab file downloads', () => {
  const project = { id: '2', owner: 'group/sub', name: 'repo' };
  const upload = { secret: 'abc', filename: 'demo.mp4' };

  it('follows a storage redirect once, without the credential, keeping the range', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: 'https://storage.example.com/file?sig=1' } }))
      .mockResolvedValueOnce(new Response('clip', { status: 206 }));
    const download = createGitLabDownloader({ origin: 'https://gitlab.example.com', token: 'pat-token', fetch });

    const result = await download(project, { ...upload, range: 'bytes=0-3' });

    expect(result.status).toBe(206);
    const [first, second] = fetch.mock.calls.map(([request]) => request);
    expect(first.url).toBe('https://gitlab.example.com/api/v4/projects/2/uploads/abc/demo.mp4');
    expect(first.headers.get('private-token')).toBe('pat-token');
    expect(second.url).toBe('https://storage.example.com/file?sig=1');
    expect(second.headers.get('private-token')).toBeNull();
    expect(second.headers.get('range')).toBe('bytes=0-3');
  });

  it('refuses a redirect to plain HTTP elsewhere', async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 302, headers: { location: 'http://storage.example.com/file' } }));
    const download = createGitLabDownloader({ origin: 'https://gitlab.example.com', token: 'oauth-token', tokenType: 'oauth', fetch });

    await expect(download(project, upload)).rejects.toThrow('may not be read from');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('keeps a plain-HTTP private-network instance on its own origin', async () => {
    for (const location of ['https://storage.example.com/file', 'https://192.168.1.20:3000/file', 'http://192.168.1.20:3001/file']) {
      const fetch = vi.fn(async () => new Response(null, { status: 302, headers: { location } }));
      const download = createGitLabDownloader({ origin: 'http://192.168.1.20:3000', token: 'pat-token', fetch });
      await expect(download(project, upload)).rejects.toThrow('may not be read from');
      expect(fetch).toHaveBeenCalledTimes(1);
    }
    const fetch = vi.fn(async ({ url }) => (url.includes('/api/v4/')
      ? new Response(null, { status: 302, headers: { location: '/files/demo.mp4' } })
      : new Response('data')));
    const download = createGitLabDownloader({ origin: 'http://192.168.1.20:3000', token: 'pat-token', fetch });
    await expect(download(project, upload)).resolves.toHaveProperty('status', 200);
    expect(fetch.mock.calls[1][0].url).toBe('http://192.168.1.20:3000/files/demo.mp4');
  });

  describe('on GitLab before 17.4, whose API cannot download an upload', () => {
    const setup = (web, { tokenType } = {}) => {
      const fetch = vi.fn(async ({ url }) => {
        if (url.includes('/api/v4/')) return Response.json({ error: '404 Not Found' }, { status: 404 });
        return web(url);
      });
      return { fetch, download: createGitLabDownloader({ origin: 'https://gitlab.example.com', token: 'secret', tokenType, fetch }) };
    };

    it.each(['token', 'oauth'])('reads the web address without the %s credential, keeping the range', async (tokenType) => {
      const { fetch, download } = setup(() => new Response('clip', { status: 206 }), { tokenType });
      const result = await download(project, { secret: 'abc', filename: 'demo clip.mp4', range: 'bytes=0-3' });
      expect(result.status).toBe(206);
      expect(await result.text()).toBe('clip');
      const request = fetch.mock.calls[1][0];
      expect(request.url).toBe('https://gitlab.example.com/group/sub/repo/uploads/abc/demo%20clip.mp4');
      expect(Object.fromEntries(request.headers)).toEqual({ range: 'bytes=0-3' });
    });

    it('reads the project-id address when the project path does not serve the upload', async () => {
      const { fetch, download } = setup((url) => (url.includes('/-/project/') ? new Response('clip') : new Response('', { status: 404 })));
      const result = await download(project, upload);
      expect(await result.text()).toBe('clip');
      expect(fetch.mock.calls.slice(1).map(([request]) => [request.url, Object.fromEntries(request.headers)])).toEqual([
        ['https://gitlab.example.com/group/sub/repo/uploads/abc/demo.mp4', {}],
        ['https://gitlab.example.com/-/project/2/uploads/abc/demo.mp4', {}],
      ]);
    });

    it.each([
      ['does not know the file', () => new Response('', { status: 404 })],
      ['asks to sign in', () => new Response(null, { status: 302, headers: { location: 'https://gitlab.example.com/users/sign_in' } })],
      ['asks to sign in over its HTTP external URL', () => new Response(null, { status: 302, headers: { location: 'http://gitlab.example.com/users/sign_in' } })],
    ])('answers 404 when the web address %s', async (_label, web) => {
      const { fetch, download } = setup(web);
      await expect(download(project, upload)).resolves.toHaveProperty('status', 404);
      expect(fetch).toHaveBeenCalledTimes(3);
    });

    it('applies the storage redirect rule to the web address', async () => {
      const stored = setup((url) => (url.startsWith('https://storage.example.com/')
        ? new Response('clip')
        : new Response(null, { status: 302, headers: { location: 'https://storage.example.com/file?sig=1' } })));
      await expect(stored.download(project, upload)).resolves.toHaveProperty('status', 200);
      expect(Object.fromEntries(stored.fetch.mock.calls[2][0].headers)).toEqual({});

      const insecure = setup(() => new Response(null, { status: 302, headers: { location: 'http://storage.example.com/file' } }));
      await expect(insecure.download(project, upload)).rejects.toThrow('may not be read from');
      expect(insecure.fetch).toHaveBeenCalledTimes(2);
    });
  });

  it.each([200, 401, 403, 500])('never tries the web address when the API answers %i', async (status) => {
    const fetch = vi.fn(async () => new Response('answer', { status }));
    const download = createGitLabDownloader({ origin: 'https://gitlab.example.com', token: 'pat-token', fetch });
    await expect(download(project, upload)).resolves.toHaveProperty('status', status);
    expect(fetch).toHaveBeenCalledOnce();
  });
});
