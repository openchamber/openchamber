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
    const opening = openGuestSessionFromFrame('ses_1', 'msg_1').then(() => 'settled' as const);

    const request = await nextRequest();
    expect(request).toMatchObject({ ownerId: OWNER_ID, sessionId: 'ses_1', messageId: 'msg_1' });
    expect(await Promise.race([opening, Promise.resolve('pending' as const)])).toBe('pending');
    // The panel window's own selection follows the owner; it is never written here.
    expect(useSessionUIStore.getState().currentSessionId).toBe(before);

    reply(request, null);
    expect(await opening).toBe('settled');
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
