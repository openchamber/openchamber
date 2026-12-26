import { afterEach, describe, expect, test } from 'bun:test';

import { getRuntimeKey, switchRuntimeEndpoint } from '@/lib/runtime-switch';
import type { AttachedFile } from '@/stores/types/sessionTypes';
import { getDeferredSafeStorage } from '@/stores/utils/safeStorage';
import {
  forgetSessionDraftComposerAttachments,
  hasUnloadedSessionDraftAttachments,
  hasUnsyncedSessionDraft,
  useSessionDraftsStore,
  type SessionDraft,
} from './useSessionDraftsStore';

const originalFetch = globalThis.fetch;
const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const image: AttachedFile = { id: 'img', file: new File([], 'shot.png'), filename: 'shot.png', mimeType: 'image/png', size: 8, source: 'local', dataUrl: PNG };
const content = (text: string) => ({ directory: '/repo', projectId: 'p1', text, mentions: [], attachments: [image] });

type SentBody = { directory?: string; text?: string; attachments?: Array<{ id: string; dataUrl?: string }> };
type Request = { method: string; path: string; body: SentBody | null };

const serve = (online: () => boolean, requests: Request[]) => {
  const stored = new Map<string, SessionDraft>();
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input), 'http://host').pathname;
    const method = init?.method ?? 'GET';
    const body: SentBody | null = init?.body ? JSON.parse(String(init.body)) : null;
    requests.push({ method, path, body });
    if (!online()) throw new TypeError('Failed to fetch');
    if (method === 'GET') return new Response(JSON.stringify({ drafts: [...stored.values()] }));
    const id = path.split('/').at(-1) ?? '';
    if (method === 'DELETE') {
      stored.delete(id);
      return new Response(JSON.stringify({ deleted: true }));
    }
    const draft: SessionDraft = {
      id, directory: String(body?.directory), projectId: 'p1', text: String(body?.text), mentions: [],
      attachments: [{ id: 'aimg', filename: 'shot.png', mimeType: 'image/png', size: 8, kind: 'data' }], createdAt: 1, updatedAt: 2,
    };
    stored.set(id, draft);
    return new Response(JSON.stringify({ draft }));
  }, originalFetch);
};

afterEach(async () => {
  globalThis.fetch = originalFetch;
  await useSessionDraftsStore.getState().discard('d1').catch(() => undefined);
  useSessionDraftsStore.setState({ drafts: [], runtimeKey: null });
});

describe('a new session draft the server did not get', () => {
  test('keeps a row with its text and is sent again once the server answers', async () => {
    let online = false;
    const requests: Request[] = [];
    serve(() => online, requests);
    const store = useSessionDraftsStore.getState();

    await expect(store.save('d1', content('Fix the login page'))).rejects.toThrow();

    expect(hasUnsyncedSessionDraft('d1')).toBe(true);
    expect(useSessionDraftsStore.getState().drafts).toMatchObject([{ id: 'd1', text: 'Fix the login page', attachments: [{ kind: 'data' }] }]);
    expect(useSessionDraftsStore.getState().runtimeKey).toBe(getRuntimeKey());
    const kept = JSON.parse(getDeferredSafeStorage().getItem('openchamber.sessionDrafts.unsynced.v1') ?? '[]');
    // The stored copy names the image without its bytes, so a send that did reach the server keeps it there.
    expect(kept).toMatchObject([{ draft: { id: 'd1', text: 'Fix the login page' }, body: { attachments: [{ id: 'aimg' }] } }]);
    expect(kept[0].body.attachments[0].dataUrl).toBeUndefined();

    // A window that starts with no connection shows the row before any list arrives.
    useSessionDraftsStore.setState({ drafts: [], runtimeKey: null });
    await store.load();
    expect(useSessionDraftsStore.getState().drafts.map((draft) => draft.id)).toEqual(['d1']);

    // Back online: the list comes back without the draft, the row stays and the draft is sent again with its image.
    online = true;
    requests.length = 0;
    await store.load();
    expect(useSessionDraftsStore.getState().drafts.map((draft) => draft.id)).toEqual(['d1']);
    // A move to where the draft already is does nothing, and finishes after the retry queued before it.
    await useSessionDraftsStore.getState().move('d1', '/repo');

    const puts = requests.filter((request) => request.method === 'PUT');
    expect(puts[0]?.body).toMatchObject({ text: 'Fix the login page', attachments: [{ id: 'aimg', dataUrl: PNG }] });
    expect(hasUnsyncedSessionDraft('d1')).toBe(false);
    expect(getDeferredSafeStorage().getItem('openchamber.sessionDrafts.unsynced.v1')).toBeNull();
    expect(useSessionDraftsStore.getState().drafts).toMatchObject([{ id: 'd1', updatedAt: 2 }]);
  });

  test('loses its row when the user throws it away offline', async () => {
    serve(() => false, []);
    await useSessionDraftsStore.getState().save('d2', content('Draft')).catch(() => undefined);
    await useSessionDraftsStore.getState().discard('d2');

    expect(hasUnsyncedSessionDraft('d2')).toBe(false);
    expect(useSessionDraftsStore.getState().drafts).toEqual([]);
  });
});

describe('a saved draft opened while its attachments load', () => {
  test('keeps a stored attachment the composer has not loaded and drops one the user removed', async () => {
    const requests: Request[] = [];
    serve(() => true, requests);
    const store = useSessionDraftsStore.getState();
    // Another device saved the draft with its image; this window opens it while the image downloads.
    await store.load();
    useSessionDraftsStore.setState({ drafts: [{
      id: 'd1', directory: '/repo', projectId: 'p1', text: 'See [shot.png]', mentions: [],
      attachments: [
        { id: 'aimg', filename: 'shot.png', mimeType: 'image/png', size: 8, kind: 'data' },
        { id: 'adoc', filename: 'spec.md', mimeType: 'text/markdown', size: 3, kind: 'path', path: '/repo/spec.md' },
      ], createdAt: 1, updatedAt: 1,
    }] });
    forgetSessionDraftComposerAttachments('d1');
    const puts = () => requests.filter((request) => request.method === 'PUT').map((request) => request.body?.attachments);
    expect(hasUnloadedSessionDraftAttachments('d1')).toBe(true);

    // Leaving before the download ends saves the composer without the files: they are kept by id only, so the
    // server keeps what it has and recreates nothing another device removed. The composer's next save, with the
    // downloaded image under its stored id, is taken while the first waits in the queue and changes nothing in it.
    const leaving = store.save('d1', { ...content('See [shot.png]'), attachments: [] });
    const loaded = store.save('d1', { ...content('See [shot.png]'), attachments: [{ ...image, id: 'restored-1', draftAttachmentId: 'aimg' }] });
    await Promise.all([leaving, loaded]);
    expect(puts()).toEqual([
      [{ id: 'aimg', filename: 'shot.png', mimeType: 'image/png', size: 8 }, { id: 'adoc', filename: 'spec.md', mimeType: 'text/markdown', size: 3 }],
      [{ id: 'aimg', filename: 'shot.png', mimeType: 'image/png', size: 8 }, { id: 'adoc', filename: 'spec.md', mimeType: 'text/markdown', size: 3 }],
    ]);
    expect(hasUnloadedSessionDraftAttachments('d1')).toBe(false);

    // The user removes the image the composer held: the save leaves it out.
    await store.save('d1', { ...content('See'), attachments: [] });
    expect(puts().at(-1)).toEqual([]);
  });
});

describe('a draft synced from another machine', () => {
  test('keeps the notes about attachments that stayed there, also on a save that fails', async () => {
    const notes = [
      { id: 'abig', reason: 'too-large' as const, size: 12_000_000, filename: 'report.pdf' },
      { id: 'alocal', reason: 'machine-bound' as const, size: 300 },
    ];
    let online = true;
    globalThis.fetch = Object.assign(async () => {
      if (!online) throw new TypeError('Failed to fetch');
      return new Response(JSON.stringify({ drafts: [{
        id: 'd1', directory: '/repo', projectId: 'p1', text: 'Look', mentions: [], attachments: [], attachmentNotes: notes, createdAt: 1, updatedAt: 1,
      }] }));
    }, originalFetch);
    const store = useSessionDraftsStore.getState();

    await store.load();
    expect(useSessionDraftsStore.getState().drafts).toMatchObject([{ id: 'd1', attachmentNotes: notes }]);

    online = false;
    await store.save('d1', { ...content('Look again'), attachments: [] }).catch(() => undefined);
    expect(useSessionDraftsStore.getState().drafts).toMatchObject([{ id: 'd1', text: 'Look again', attachmentNotes: notes }]);
  });
});

describe('a draft whose id two servers hold', () => {
  const A = 'https://a.example';
  const B = 'https://b.example';
  const switchTo = (server: string) => switchRuntimeEndpoint({ apiBaseUrl: server, runtimeKey: server });
  const text = (value: string, directory = '/a') => ({ directory, projectId: 'p1', text: value, mentions: [], attachments: [] });
  const row = (id: string, directory: string, value: string): SessionDraft => ({ ...text(value, directory), id, createdAt: 1, updatedAt: 1 });

  const saveHeldOnA = async (id: string) => {
    const stored = new Map([[A, new Map<string, SessionDraft>()], [B, new Map([[id, row(id, '/b', 'Kept on B')]])]]);
    const writes: string[] = [];
    let release = () => {};
    const held = new Promise<void>((resolve) => { release = resolve; });
    let reached = () => {};
    const sent = new Promise<void>((resolve) => { reached = resolve; });
    globalThis.fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (!url.pathname.startsWith('/api/session-drafts')) return new Response('{}');
      const drafts = stored.get(url.origin) ?? new Map<string, SessionDraft>();
      const method = init?.method ?? 'GET';
      if (method === 'GET') return Response.json({ drafts: [...drafts.values()] });
      writes.push(`${url.origin === A ? 'A' : 'B'} ${method}`);
      if (method === 'DELETE') return Response.json({ deleted: drafts.delete(id) });
      const body: SentBody = JSON.parse(String(init?.body));
      const draft = row(id, String(body.directory), String(body.text));
      drafts.set(id, draft);
      if (writes.length === 1) {
        reached();
        await held;
      }
      return Response.json({ draft });
    }, originalFetch);
    switchTo(A);
    const saving = useSessionDraftsStore.getState().save(id, text('Typed on A'));
    await sent;
    return { stored, writes, saving, release };
  };

  afterEach(() => switchRuntimeEndpoint({ apiBaseUrl: '' }));

  test('keeps the other server\'s draft when a discard waits through a switch', async () => {
    const { stored, writes, saving, release } = await saveHeldOnA('d5');
    const store = useSessionDraftsStore.getState();
    const discarding = store.discard('d5', { final: true });
    switchTo(B);
    await store.load();
    release();
    await Promise.all([saving, discarding]);

    expect(writes).toEqual(['A PUT']);
    expect(useSessionDraftsStore.getState().drafts).toMatchObject([{ id: 'd5', text: 'Kept on B' }]);
    await store.save('d5', text('Edited on B', '/b'));
    expect(stored.get(B)?.get('d5')?.text).toBe('Edited on B');

    switchTo(A);
    await store.load();
    expect(useSessionDraftsStore.getState().drafts).toMatchObject([{ id: 'd5', text: 'Typed on A' }]);
    await store.save('d5', text('Edited on A'));
    expect(stored.get(A)?.get('d5')?.text).toBe('Edited on A');
  });

  test('keeps the other server\'s folder when a move waits through a switch', async () => {
    const { stored, writes, saving, release } = await saveHeldOnA('d6');
    const store = useSessionDraftsStore.getState();
    const moving = store.move('d6', '/a2');
    switchTo(B);
    await store.load();
    release();
    await Promise.all([saving, moving]);

    expect(writes).toEqual(['A PUT']);
    expect(stored.get(B)?.get('d6')?.directory).toBe('/b');
    expect(useSessionDraftsStore.getState().drafts).toMatchObject([{ id: 'd6', directory: '/b' }]);
  });

  test('writes to one server while the other has not answered', async () => {
    const { stored, writes, saving, release } = await saveHeldOnA('d7');
    switchTo(B);
    const store = useSessionDraftsStore.getState();
    await store.load();
    await store.discard('d7');
    expect(writes).toEqual(['A PUT', 'B DELETE']);
    release();
    await saving;

    expect(stored.get(B)?.size).toBe(0);
    expect(stored.get(A)?.get('d7')?.text).toBe('Typed on A');
  });

  test('discards on the first server when the user is back before the save ends', async () => {
    const { stored, writes, saving, release } = await saveHeldOnA('d8');
    const store = useSessionDraftsStore.getState();
    const discarding = store.discard('d8', { final: true });
    switchTo(B);
    await store.load();
    switchTo(A);
    release();
    await Promise.all([saving, discarding]);

    expect(writes).toEqual(['A PUT', 'A DELETE']);
    expect(stored.get(A)?.size).toBe(0);
    expect(stored.get(B)?.get('d8')?.text).toBe('Kept on B');
  });
});
