import { afterEach, describe, expect, test } from 'bun:test';

import { getRuntimeKey } from '@/lib/runtime-switch';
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

const serve = (online: () => boolean, requests: Request[], onDelete?: (stored: Map<string, SessionDraft>) => Promise<Response>) => {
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
      if (onDelete) return onDelete(stored);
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
  serve(() => true, []);
  await useSessionDraftsStore.getState().discard('d1');
  globalThis.fetch = originalFetch;
  useSessionDraftsStore.setState({ drafts: [], runtimeKey: null });
});

describe('discarding a session draft', () => {
  test('saves edits to the same draft after a failed final discard', async () => {
    const requests: Request[] = [];
    serve(() => true, requests, async () => new Response(null, { status: 503 }));
    const store = useSessionDraftsStore.getState();
    await store.save('d1', content('Original'));
    await expect(store.discard('d1', { final: true, source: 'sidebar' })).rejects.toThrow('Failed to discard');
    expect(useSessionDraftsStore.getState().drafts).toMatchObject([{ id: 'd1', text: 'Original' }]);

    await store.save('d1', content('Edited'));
    await store.load();
    expect(requests.map(({ method }) => method)).toEqual(['PUT', 'DELETE', 'PUT', 'GET']);
    expect(requests[2]?.body?.attachments).toEqual([{ id: 'aimg', filename: 'shot.png', mimeType: 'image/png', size: 8 }]);
    expect(useSessionDraftsStore.getState().drafts).toMatchObject([{ id: 'd1', text: 'Edited' }]);
  });

  test('retries unsynced text and new attachment bytes after discard fails', async () => {
    const requests: Request[] = [];
    let online = true;
    serve(() => online, requests);
    const store = useSessionDraftsStore.getState();
    await store.save('d1', content('Original'));
    online = false;
    const added = { ...image, id: 'new' };
    await expect(store.save('d1', { ...content('Offline'), attachments: [image, added] })).rejects.toThrow();
    await expect(store.discard('d1', { final: true, source: 'sidebar' })).rejects.toThrow('Failed to discard');
    expect(hasUnsyncedSessionDraft('d1')).toBe(true);
    expect(useSessionDraftsStore.getState().drafts).toMatchObject([{ text: 'Offline' }]);
    expect(getDeferredSafeStorage().getItem('openchamber.sessionDrafts.unsynced.v1')).toContain('Offline');

    online = true;
    await store.load();
    await store.move('d1', '/repo');
    expect(requests.at(-1)).toMatchObject({
      method: 'PUT', body: { text: 'Offline', attachments: [{ id: 'aimg' }, { id: 'anew', dataUrl: PNG }] },
    });
    expect(hasUnsyncedSessionDraft('d1')).toBe(false);
    await store.save('d1', { ...content('Removed'), attachments: [] });
    expect(requests.at(-1)?.body?.attachments).toEqual([]);
  });

  test('keeps a downloading attachment on an edit queued while discard fails', async () => {
    const requests: Request[] = [];
    const store = useSessionDraftsStore.getState();
    let edit: Promise<void> | undefined;
    serve(() => true, requests, async () => {
      edit = store.save('d1', { ...content('Changed'), attachments: [] });
      return new Response(null, { status: 503 });
    });
    await store.save('d1', content('Original'));
    forgetSessionDraftComposerAttachments('d1');
    await expect(store.discard('d1', { final: true, source: 'sidebar' })).rejects.toThrow('Failed to discard');
    await edit;
    expect(requests.at(-1)?.body).toMatchObject({ text: 'Changed', attachments: [{ id: 'aimg' }] });
  });

  test('drops a late save queued behind a successful final discard', async () => {
    const requests: Request[] = [];
    serve(() => true, requests);
    const store = useSessionDraftsStore.getState();
    await store.save('done', content('Original'));
    await Promise.all([store.discard('done', { final: true, source: 'sidebar' }), store.save('done', content('Late'))]);
    await store.load();
    expect(requests.map(({ method }) => method)).toEqual(['PUT', 'DELETE', 'GET']);
    expect(useSessionDraftsStore.getState().drafts).toEqual([]);
  });

  test('does not leave a retry for a window opened while the delete response is pending', async () => {
    const store = useSessionDraftsStore.getState();
    let online = true;
    let pending: string | null | undefined;
    serve(() => online, [], async (stored) => {
      stored.delete('pending');
      pending = getDeferredSafeStorage().getItem('openchamber.sessionDrafts.unsynced.v1');
      return new Response(null, { status: 204 });
    });
    await store.save('pending', content('Saved'));
    online = false;
    await expect(store.save('pending', content('Offline'))).rejects.toThrow();
    online = true;
    await store.discard('pending', { final: true, source: 'sidebar' });
    expect(pending).toBeNull();
  });

  test('removes a row restored by a list read during a successful discard', async () => {
    const store = useSessionDraftsStore.getState();
    const requests: Request[] = [];
    serve(() => true, requests, async () => {
      await store.load();
      return new Response(null, { status: 204 });
    });
    await store.save('local', content('Saved'));
    await store.discard('local', { final: true, source: 'sidebar' });
    await store.move('local', '/repo');
    expect(useSessionDraftsStore.getState().drafts).toEqual([]);
    expect(hasUnsyncedSessionDraft('local')).toBe(false);
    expect(requests.map(({ method }) => method)).toEqual(['PUT', 'DELETE', 'GET']);
  });

  test('can move a draft after a failed sidebar discard', async () => {
    const requests: Request[] = [];
    serve(() => true, requests, async () => new Response(null, { status: 503 }));
    const store = useSessionDraftsStore.getState();
    await store.save('d1', content('Original'));
    await expect(store.discard('d1', { final: true, source: 'sidebar' })).rejects.toThrow('Failed to discard');
    await store.move('d1', '/other');
    await store.load();
    expect(useSessionDraftsStore.getState().drafts).toMatchObject([{ id: 'd1', directory: '/other', text: 'Original' }]);
  });

  test('does not undo a deletion confirmed by another client while discard is pending', async () => {
    const requests: Request[] = [];
    const store = useSessionDraftsStore.getState();
    serve(() => true, requests, async (stored) => {
      stored.delete('gone');
      await store.load();
      return new Response(null, { status: 503 });
    });
    await store.save('gone', content('Original'));
    await store.discard('gone', { final: true, source: 'sidebar' });
    await store.save('gone', content('Late'));
    expect(requests.map(({ method }) => method)).toEqual(['PUT', 'DELETE', 'GET']);
    expect(useSessionDraftsStore.getState().drafts).toEqual([]);
  });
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
    await useSessionDraftsStore.getState().discard('d2', { final: true, source: 'sidebar' });
    await useSessionDraftsStore.getState().save('d2', content('Late'));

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
