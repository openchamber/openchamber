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

describe('a draft list that arrives late', () => {
  const A = 'https://a.example';
  const B = 'https://b.example';
  const switchTo = (server: string) => switchRuntimeEndpoint({ apiBaseUrl: server, runtimeKey: server });
  const text = (value: string) => ({ directory: '/repo', projectId: 'p1', text: value, mentions: [], attachments: [] });
  const row = (id: string, updatedAt = 1): SessionDraft => ({ ...text(id), id, createdAt: 1, updatedAt });
  const shown = () => useSessionDraftsStore.getState().drafts.map((draft) => draft.id).sort();

  type Sent = { answer: (body: { drafts: SessionDraft[] } | { draft: SessionDraft } | { deleted: boolean }) => void; fail: (status?: number) => void; body: SentBody | null };
  let sent: Sent[] = [];
  let waiting: Array<(request: Sent) => void> = [];
  const nextRequest = () => new Promise<Sent>((resolve) => {
    const request = sent.shift();
    if (request) resolve(request);
    else waiting.push(resolve);
  });
  const arrive = (request: Sent) => {
    const resolve = waiting.shift();
    if (resolve) resolve(request);
    else sent.push(request);
  };

  // A write is answered whole. A list gets its headers at once and counts as sent when its body is being read.
  const holdAnswers = () => {
    sent = [];
    waiting = [];
    globalThis.fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (!url.pathname.startsWith('/api/session-drafts')) return new Response('{}');
      if (init?.method) {
        return new Promise<Response>((resolve) => arrive({
          answer: (body) => resolve(Response.json(body)),
          fail: (status = 413) => resolve(new Response(null, { status })),
          body: init.body ? JSON.parse(String(init.body)) : null,
        }));
      }
      return new Response(new ReadableStream<Uint8Array>({
        pull: (controller) => new Promise<void>((resolve) => arrive({
          answer: (body) => {
            controller.enqueue(new TextEncoder().encode(JSON.stringify(body)));
            controller.close();
            resolve();
          },
          fail: () => {
            controller.error(new Error('connection lost'));
            resolve();
          },
          body: null,
        })),
      }, { highWaterMark: 0 }));
    }, originalFetch);
    switchTo(A);
    return useSessionDraftsStore.getState();
  };

  const loadList = async (drafts: SessionDraft[]) => {
    const loading = useSessionDraftsStore.getState().load();
    (await nextRequest()).answer({ drafts });
    await loading;
  };

  afterEach(() => switchRuntimeEndpoint({ apiBaseUrl: '' }));

  test('does not replace a newer list', async () => {
    const store = holdAnswers();
    const older = store.load();
    const olderList = await nextRequest();
    await loadList([row('new')]);
    olderList.answer({ drafts: [] });
    await older;

    expect(shown()).toEqual(['new']);
  });

  test('still shows when the newer read fails', async () => {
    const store = holdAnswers();
    const older = store.load();
    const olderList = await nextRequest();
    const newer = store.load();
    (await nextRequest()).fail();
    await newer;
    olderList.answer({ drafts: [row('kept')] });
    await older;

    expect(shown()).toEqual(['kept']);
  });

  test('does not replace the list of the server the user switched to, or of a later visit', async () => {
    const store = holdAnswers();
    const firstVisit = store.load();
    const firstList = await nextRequest();
    const alsoFirstVisit = store.load();
    const alsoFirstList = await nextRequest();
    switchTo(B);
    await loadList([row('on-b')]);
    firstList.answer({ drafts: [row('on-a')] });
    await firstVisit;
    expect(shown()).toEqual(['on-b']);
    expect(useSessionDraftsStore.getState().runtimeKey).toBe(B);

    switchTo(A);
    const secondVisit = store.load();
    const secondList = await nextRequest();
    alsoFirstList.answer({ drafts: [row('on-a')] });
    await alsoFirstVisit;
    expect(shown()).toEqual([]);
    secondList.answer({ drafts: [row('on-a-now')] });
    await secondVisit;
    expect(shown()).toEqual(['on-a-now']);
  });

  test('reads again while the other server\'s save is unanswered', async () => {
    const store = holdAnswers();
    const savingOnA = store.save('d19', text('On A'));
    const putOnA = await nextRequest();
    switchTo(B);
    const firstReadOnB = store.load();
    const firstListOnB = await nextRequest();
    const savingOnB = store.save('d20', text('On B'));
    (await nextRequest()).answer({ draft: row('d20', 2) });
    await savingOnB;
    // The first list never had the new draft; it reads again without waiting for the save held on A.
    firstListOnB.answer({ drafts: [row('d21')] });
    (await nextRequest()).answer({ drafts: [row('d21'), row('d20', 2)] });
    await firstReadOnB;

    expect(shown()).toEqual(['d20', 'd21']);
    putOnA.answer({ draft: row('d19', 2) });
    await savingOnA;
  });

  for (const [order, id] of [['before', 'd8'], ['during', 'd9']]) {
    test(`does not hide a draft when it was requested ${order} the save`, async () => {
      const store = holdAnswers();
      let list: Sent | undefined;
      let loading: Promise<void> | undefined;
      const request = async () => {
        loading = store.load();
        list = await nextRequest();
      };
      if (order === 'before') await request();
      const saving = store.save(id, text('Saved'));
      const put = await nextRequest();
      if (order === 'during') await request();
      put.answer({ draft: row(id, 2) });
      await saving;
      list?.answer({ drafts: [] });
      const again = await Promise.race([loading, nextRequest()]);
      expect(shown()).toEqual([id]);
      again?.answer({ drafts: [row(id, 2), row('other')] });
      await loading;

      expect(shown()).toEqual([id, 'other']);
    });
  }

  test('shows at once when it already has the save and another client\'s draft', async () => {
    const store = holdAnswers();
    const saving = store.save('d10', text('Saved'));
    const put = await nextRequest();
    // The server announces a save before it answers it, so this read can be the one the event asked for.
    const loading = store.load();
    const list = await nextRequest();
    put.answer({ draft: row('d10', 2) });
    await saving;
    list.answer({ drafts: [row('d10', 2), row('other')] });
    await loading;

    expect(shown()).toEqual(['d10', 'other']);
  });

  test('does not bring back a discarded draft', async () => {
    const store = holdAnswers();
    await loadList([row('d11')]);
    const discarding = store.discard('d11');
    const deletion = await nextRequest();
    const loading = store.load();
    const list = await nextRequest();
    deletion.answer({ deleted: true });
    await discarding;
    list.answer({ drafts: [row('d11')] });
    const again = await Promise.race([loading, nextRequest()]);
    expect(shown()).toEqual([]);
    again?.answer({ drafts: [row('other')] });
    await loading;

    expect(shown()).toEqual(['other']);
  });

  test('is read again after a save that failed meanwhile', async () => {
    const store = holdAnswers();
    const loading = store.load();
    const list = await nextRequest();
    const saving = store.save('d12', text('Not saved')).catch(() => undefined);
    const put = await nextRequest();
    list.answer({ drafts: [row('other')] });
    put.fail();
    await saving;
    (await Promise.race([loading, nextRequest()]))?.answer({ drafts: [row('other')] });
    await loading;
    expect(shown()).toEqual(['d12', 'other']);

    serve(() => true, []);
    await store.discard('d12');
  });

  test('does not make the next save drop a stored image that is still loading', async () => {
    const store = holdAnswers();
    const older = store.load();
    const olderList = await nextRequest();
    await loadList([{ ...row('d13'), attachments: [{ id: 'aimg', filename: 'shot.png', mimeType: 'image/png', size: 8, kind: 'data' }] }]);
    olderList.answer({ drafts: [] });
    await older;
    const saving = store.save('d13', text('Edited'));
    const put = await nextRequest();
    put.answer({ draft: row('d13', 2) });
    await saving;

    expect(put.body?.attachments).toMatchObject([{ id: 'aimg' }]);
  });

  describe('is followed by the answer of a save it overlapped', () => {
    const shownText = (id: string) => useSessionDraftsStore.getState().drafts.find((draft) => draft.id === id)?.text;
    const answerTo = async (saving: Promise<void>, put: Sent, draft: SessionDraft) => {
      put.answer({ draft });
      await saving;
    };
    const answerReadAgain = async (drafts: SessionDraft[]) => {
      const again = await nextRequest();
      const applied = new Promise<void>((resolve) => {
        const stop = useSessionDraftsStore.subscribe(() => {
          stop();
          resolve();
        });
      });
      again.answer({ drafts });
      await applied;
    };

    test('and keeps another client\'s newer edit', async () => {
      const store = holdAnswers();
      await loadList([row('d14')]);
      const saving = store.save('d14', text('Mine'));
      const put = await nextRequest();
      const theirs = { ...row('d14', 3), text: 'Theirs' };
      await loadList([theirs]);
      await answerTo(saving, put, { ...row('d14', 2), text: 'Mine' });
      expect(shownText('d14')).toBe('Theirs');

      await answerReadAgain([{ ...theirs, text: 'Theirs, later' }]);
      expect(shownText('d14')).toBe('Theirs, later');
    });

    test('and replaces a draft kept here with another client\'s newer edit', async () => {
      const store = holdAnswers();
      const failing = store.save('d15', text('Kept here')).catch(() => undefined);
      (await nextRequest()).fail(500);
      await failing;
      await loadList([]);
      const put = await nextRequest();
      const theirs = { ...row('d15', 3), text: 'Theirs' };
      await loadList([theirs]);
      expect(shownText('d15')).toBe('Kept here');
      // A move to the folder the draft is in does nothing and ends after the retry.
      await answerTo(store.move('d15', '/repo'), put, { ...row('d15', 2), text: 'Kept here' });
      await answerReadAgain([theirs]);

      expect(shownText('d15')).toBe('Theirs');
      expect(hasUnsyncedSessionDraft('d15')).toBe(false);
    });

    for (const [known, id] of [['known', 'd16'], ['new', 'd17']]) {
      test(`and asks again about a ${known} draft it does not have`, async () => {
        const store = holdAnswers();
        await loadList(known === 'known' ? [row(id)] : []);
        const saving = store.save(id, text(id));
        const put = await nextRequest();
        await loadList([]);
        await answerTo(saving, put, row(id, 2));
        // Read before the save was stored, or after another client discarded the draft: only a new list can tell.
        expect(shown()).toEqual([id]);
        await answerReadAgain([]);

        expect(shown()).toEqual([]);
      });
    }

    test('and shows the save without another read when it had nothing newer', async () => {
      const store = holdAnswers();
      // The clock of the server that stored this copy was ahead.
      await loadList([row('d18', 9)]);
      const first = store.save('d18', text('First'));
      const firstPut = await nextRequest();
      await loadList([row('d18', 9)]);
      await answerTo(first, firstPut, { ...row('d18', 5), text: 'First' });
      expect(shownText('d18')).toBe('First');

      const second = store.save('d18', text('Second'));
      const secondPut = await nextRequest();
      const saved = { ...row('d18', 6), text: 'Second' };
      await loadList([saved]);
      await answerTo(second, secondPut, saved);
      expect(shownText('d18')).toBe('Second');
      // The next list asked for is this one: the two saves asked for none.
      await loadList([saved]);
      expect(sent).toHaveLength(0);
    });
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
