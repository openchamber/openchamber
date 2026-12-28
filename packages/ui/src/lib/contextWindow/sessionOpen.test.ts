import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { HostRequestError } from '@openchamber/sdk';
import type { ContextWindowMessage } from './protocol';

const OWNER_ID = 'owner-window-1234';

type OpenRequest = Extract<ContextWindowMessage, { kind: 'open-session' }>;

// A panel window is the app page opened with `?contextWindow=<owner id>`; the
// owner is the main window on the other end of the BroadcastChannel. The
// window stub comes after the imports, so the stores load as outside a browser.
Object.assign(globalThis, { location: { search: `?contextWindow=${OWNER_ID}`, href: `http://localhost/?contextWindow=${OWNER_ID}` } });

const { startContextWindowPanel } = await import('./panel');
const { openContextWindowChannel } = await import('./protocol');
const { openGuestSessionFromFrame } = await import('@/lib/guests/workspace');
const { useSessionUIStore } = await import('@/sync/session-ui-store');

Object.assign(globalThis, { window: { addEventListener: () => {}, removeEventListener: () => {}, close: () => {} } });

describe('an extension opening a session from a detached panel window', () => {
  let stopPanel: () => void = () => {};
  const owner = openContextWindowChannel();
  const requests: OpenRequest[] = [];
  const waiters: Array<(request: OpenRequest) => void> = [];

  beforeAll(() => {
    if (!owner) throw new Error('BroadcastChannel is required');
    owner.onmessage = (event: MessageEvent<ContextWindowMessage>) => {
      if (event.data.kind !== 'open-session') return;
      const waiter = waiters.shift();
      if (waiter) waiter(event.data);
      else requests.push(event.data);
    };
    stopPanel = startContextWindowPanel();
  });

  afterAll(() => {
    stopPanel();
    owner?.close();
  });

  const nextRequest = () => new Promise<OpenRequest>((resolve) => {
    const queued = requests.shift();
    if (queued) resolve(queued);
    else waiters.push(resolve);
  });

  const reply = (request: OpenRequest, error: { code: string; message: string } | null) => {
    owner?.postMessage({ kind: 'session-opened', ownerId: OWNER_ID, requestId: request.requestId, error } satisfies ContextWindowMessage);
  };

  test('asks the main window, which has the transcript, and resolves once it accepts', async () => {
    const before = useSessionUIStore.getState().currentSessionId;
    const opening = openGuestSessionFromFrame('ses_1', { messageId: 'msg_1' }).then(() => 'settled' as const);

    const request = await nextRequest();
    expect(request).toMatchObject({ ownerId: OWNER_ID, sessionId: 'ses_1', messageId: 'msg_1' });
    expect(await Promise.race([opening, Promise.resolve('pending' as const)])).toBe('pending');
    // The panel window's own selection follows the owner; it is never written here.
    expect(useSessionUIStore.getState().currentSessionId).toBe(before);

    reply(request, null);
    expect(await opening).toBe('settled');
  });

  test('a side open goes to the main window too, which knows what its own chat shows', async () => {
    const opening = openGuestSessionFromFrame('ses_1', { placement: 'side' });
    const request = await nextRequest();
    expect(request).toMatchObject({ sessionId: 'ses_1', placement: 'side' });
    reply(request, null);
    await opening;
  });

  test('Open chat on a sent page selects the source session in the owner', async () => {
    const { installDom } = await import('@/components/chat/engine/native/testing/dom');
    const dom = installDom();
    const { act, createElement } = await import('react');
    const { createRoot } = await import('react-dom/client');
    const { I18nProvider } = await import('@/lib/i18n');
    const { SharedPageActions } = await import('@/components/chat/sharePages/inbox/SharedPageActions');
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    try {
      const before = useSessionUIStore.getState().currentSessionId;
      await act(async () => root.render(createElement(I18nProvider, {
        children: createElement(SharedPageActions, { route: { kind: 'sent', sessionId: 'ses_page', callId: 'call_1' } }),
      })));
      await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Open chat"]')?.click());
      const request = await nextRequest();
      reply(request, null);
      expect(request).toMatchObject({ ownerId: OWNER_ID, sessionId: 'ses_page' });
      expect(useSessionUIStore.getState().currentSessionId).toBe(before);
    } finally {
      await act(async () => root.unmount());
      await dom.restore();
    }
  });

  const nextOwnerMessage = (kind: ContextWindowMessage['kind']) => new Promise<ContextWindowMessage>((resolve) => {
    const listener = openContextWindowChannel();
    if (!listener) throw new Error('BroadcastChannel is required');
    listener.onmessage = (event: MessageEvent<ContextWindowMessage>) => {
      if (event.data.kind !== kind) return;
      listener.close();
      resolve(event.data);
    };
  });

  test('a comment saved here hands composer focus to the main window, which has the composer', async () => {
    const { focusChatInput } = await import('@/components/chat/composer/editor/dom');
    const asked = nextOwnerMessage('focus-composer');
    Object.assign(globalThis, { document: { querySelectorAll: () => [], hasFocus: () => true } });
    try {
      focusChatInput();
    } finally {
      Reflect.deleteProperty(globalThis, 'document');
    }
    expect(await asked).toEqual({ kind: 'focus-composer', ownerId: OWNER_ID });
  });

  test('a selection added to chat here goes to the main window\'s composer, and the panel\'s own composers keep theirs', async () => {
    const { sendToOwnerComposer } = await import('./ownerComposer');
    const { useInputStore } = await import('@/sync/input-store');
    const sent = nextOwnerMessage('pending-text');
    expect(sendToOwnerComposer({ kind: 'text', text: '> picked line' })).toBe(true);
    expect(await sent).toEqual({ kind: 'pending-text', ownerId: OWNER_ID, text: '> picked line' });
    useInputStore.getState().setPendingInputText('pinned chat quote', 'append', 'pinned');
    expect(useInputStore.getState().pendingInputText).toBe('pinned chat quote');
  });

  test('Ask agent with no chat asks the owner for a draft, keeping private page content out of the channel', async () => {
    const { addReceivedPageToChat } = await import('@/components/chat/sharePages/received/addReceivedPageToChat');
    const { contextWindowMessageSchema } = await import('./protocol');
    const sent = nextOwnerMessage('ask-about-page');
    const page = { receivedId: 'rp_1', host: 'share.test', title: 'Review', opened: true };
    const received = { ...page, source: { text: 'private' }, answer: { summary: 'private' } };
    const before = useSessionUIStore.getState().newSessionDraft;
    Object.assign(window, { location: { origin: 'http://localhost' } });
    Object.assign(globalThis, { document: { querySelectorAll: () => [], hasFocus: () => true } });
    try {
      addReceivedPageToChat(received);
      const message = await sent;
      expect(contextWindowMessageSchema.parse(message)).toMatchObject({ ownerId: OWNER_ID, page, sessionId: null, draftId: null });
      expect(JSON.stringify(message)).not.toContain('private');
      expect(useSessionUIStore.getState().newSessionDraft).toBe(before);
    } finally {
      Reflect.deleteProperty(globalThis, 'document');
      Reflect.deleteProperty(window, 'location');
    }
  });

  test('rejects with the main window\'s reason when it cannot open the session', async () => {
    const opening = openGuestSessionFromFrame('ses_missing');
    const request = await nextRequest();
    expect(request.messageId).toBeUndefined();
    reply(request, { code: 'NO_SESSION', message: 'Session is not available.' });

    const error = await opening.then(() => null, (cause: unknown) => cause);
    expect(error).toBeInstanceOf(HostRequestError);
    expect(error instanceof HostRequestError ? error.code : null).toBe('NO_SESSION');
  });
});
