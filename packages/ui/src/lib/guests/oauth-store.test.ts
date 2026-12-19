import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { switchRuntimeEndpoint } from '@/lib/runtime-switch';
import { useGuestOauthStore } from './oauth-store';

afterEach(() => useGuestOauthStore.getState().resetForRuntimeSwitch());

describe('instance-scoped extension accounts', () => {
  test('a slow status read cannot roll back a saved field, and a failed edit leaves it intact', async () => {
    const reply = (title: string) => Response.json({ connected: false, account: '', hasClient: false, settings: { title } });
    let finish: ((response: Response) => void) | undefined;
    const fetch = spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
      if (init?.method === 'PATCH') return reply('Planning');
      return new Promise<Response>((resolve) => { finish = resolve; });
    });
    try {
      const store = useGuestOauthStore.getState();
      const pending = store.refresh('board');
      expect(await store.saveSetting('board', 'title', 'Planning', false)).toBe(true);
      if (!finish) throw new Error('Expected a pending status request');
      finish(reply('Tasks'));
      expect((await pending)?.settings.title).toBe('Planning');
      fetch.mockResolvedValue(new Response('', { status: 500 }));
      expect(await store.saveSetting('board', 'title', 'New', false)).toBe(false);
      expect(useGuestOauthStore.getState().byId.board.settings.title).toBe('Planning');
    } finally { fetch.mockRestore(); }
  });

  test('a status read during a pending save keeps the callback and the new setting', async () => {
    const callback = 'https://host.example/api/guests/board/oauth/callback';
    const reply = (title: string, rest = {}) => Response.json({ connected: false, account: '', hasClient: true, settings: { title }, ...rest });
    let finish: ((response: Response) => void) | undefined;
    const fetch = spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
      if (init?.method === 'PATCH') return new Promise<Response>((resolve) => { finish = resolve; });
      return reply('Tasks', { redirectUri: callback });
    });
    try {
      const store = useGuestOauthStore.getState();
      const saving = store.saveSetting('board', 'title', 'Planning', false);
      await store.refresh('board');
      if (!finish) throw new Error('Expected a pending save');
      finish(reply('Planning'));
      expect(await saving).toBe(true);
      expect(useGuestOauthStore.getState().byId.board).toMatchObject({ redirectUri: callback, settings: { title: 'Planning' } });
    } finally { fetch.mockRestore(); }
  });

  test('a host switch fails the queued edit at once and sends neither edit to the next host', async () => {
    const patched: string[] = [];
    let finish: ((response: Response) => void) | undefined;
    let start = () => {};
    const started = new Promise<void>((resolve) => { start = resolve; });
    const fetch = spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (init?.method !== 'PATCH') return new Response('', { status: 404 });
      patched.push(`${new URL(String(input)).host} ${JSON.parse(String(init.body)).value}`);
      start();
      return new Promise<Response>((resolve) => { finish = resolve; });
    });
    try {
      switchRuntimeEndpoint({ apiBaseUrl: 'http://first.test', runtimeKey: 'first' });
      const store = useGuestOauthStore.getState();
      const sent = store.saveSetting('board', 'title', 'One', false);
      const queued = store.saveSetting('board', 'title', 'Two', false);
      await started;
      switchRuntimeEndpoint({ apiBaseUrl: 'http://next.test', runtimeKey: 'next' });
      store.resetForRuntimeSwitch();
      expect(await queued).toBe(false);
      if (!finish) throw new Error('Expected a pending save');
      finish(Response.json({ connected: false, account: '', hasClient: false, settings: { title: 'One' } }));
      expect(await sent).toBe(true);
      expect(patched).toEqual(['first.test One']);
      expect(useGuestOauthStore.getState().byId).toEqual({});
    } finally {
      switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: 'url:default' });
      fetch.mockRestore();
    }
  });

  test('a late account refresh cannot overwrite the next instance with the same built-in ID', async () => {
    let respond: ((response: Response) => void) | undefined;
    const fetch = spyOn(globalThis, 'fetch').mockImplementation(() => new Promise<Response>((resolve) => { respond = resolve; }));
    try {
      const pending = useGuestOauthStore.getState().refresh('openchamber-builtin-sdk-demo');
      await new Promise(resolve => setTimeout(resolve, 0));
      useGuestOauthStore.getState().resetForRuntimeSwitch();
      const current = { connection: { connected: true, account: 'current' }, hasClient: false, settings: {}, secretsSet: [], redirectUri: '' };
      useGuestOauthStore.getState().setStatus('openchamber-builtin-sdk-demo', current);
      if (!respond) throw new Error('Expected a pending status request');
      respond(Response.json({ connected: true, account: 'old', hasClient: false, settings: {}, redirectUri: '' }));
      expect(await pending).toBeNull();
      expect(useGuestOauthStore.getState().byId['openchamber-builtin-sdk-demo']).toEqual(current);
    } finally { fetch.mockRestore(); }
  });

  test('commits current responses and preserves known state on fetch failure', async () => {
    const fetch = spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ connected: true, account: 'current', hasClient: false, settings: {} }));
    try {
      await useGuestOauthStore.getState().refresh('demo');
      expect(useGuestOauthStore.getState().byId.demo.connection.account).toBe('current');
      fetch.mockResolvedValue(new Response('', { status: 500 }));
      expect(await useGuestOauthStore.getState().refresh('demo')).toBeNull();
      expect(useGuestOauthStore.getState().byId.demo.connection.account).toBe('current');
    } finally { fetch.mockRestore(); }
  });
});
