import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { ContextWindowMessage } from './protocol';

const OWNER_ID = 'owner-window-1234';

type AttachRequest = Extract<ContextWindowMessage, { kind: 'attach' }>;

// A panel window is the app page opened with `?contextWindow=<owner id>`. The
// window stub comes after the imports, so the stores load as outside a browser.
Object.assign(globalThis, { location: { search: `?contextWindow=${OWNER_ID}`, href: `http://localhost/?contextWindow=${OWNER_ID}` } });

const { startContextWindowPanel } = await import('./panel');
const { openContextWindowChannel } = await import('./protocol');
const { useInputStore } = await import('@/sync/input-store');
const { AttachmentLimitError } = await import('@/sync/document-archive-limits');

Object.assign(globalThis, { window: { addEventListener: () => {}, removeEventListener: () => {}, close: () => {} } });

describe('a file the main window cannot attach for a detached panel', () => {
  let stopPanel: () => void = () => {};
  const owner = openContextWindowChannel();
  let reply: Partial<Extract<ContextWindowMessage, { kind: 'attached' }>> = {};

  beforeAll(() => {
    if (!owner) throw new Error('BroadcastChannel is required');
    owner.onmessage = (event: MessageEvent<ContextWindowMessage>) => {
      if (event.data.kind !== 'attach') return;
      const { requestId } = event.data satisfies AttachRequest;
      owner.postMessage({ kind: 'attached', ownerId: OWNER_ID, requestId, files: null, ...reply } satisfies ContextWindowMessage);
    };
    stopPanel = startContextWindowPanel();
  });

  afterAll(() => {
    stopPanel();
    owner?.close();
  });

  const attach = () => useInputStore.getState().addAttachedFile(new File(['x'], 'report.docx'))
    .then((attached) => ({ attached, error: null }), (error: Error) => ({ attached: false, error }));

  test("fails with the main window's reason", async () => {
    reply = { error: 'Failed to attach report.docx: unreadable' };
    const { error } = await attach();
    expect(error?.message).toBe('Failed to attach report.docx: unreadable');
    expect(error?.cause).toBeUndefined();
  });

  test('keeps that the file was too large, so a share into the panel says so', async () => {
    reply = { error: 'Failed to attach report.docx: too large', tooLarge: true };
    const { error } = await attach();
    expect(error?.cause).toBeInstanceOf(AttachmentLimitError);
  });

  test('stays a plain refusal when the main window gave no reason', async () => {
    reply = {};
    expect(await attach()).toEqual({ attached: false, error: null });
  });
});
