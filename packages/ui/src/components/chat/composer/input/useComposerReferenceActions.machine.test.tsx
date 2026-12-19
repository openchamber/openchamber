import React, { act } from 'react';
import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';

import { getRuntimeKey } from '@/lib/runtime-switch';
import { createComposerText } from '../state/composerText';
import type { ComposerChipTarget } from '../language/tokenize';
import type { ComposerReference } from '../composerReferences';
import { useComposerReferenceActions } from './useComposerReferenceActions';

const NODE = 'a1b2c3d4e5f6';
const DIRECTORY = `/nodes/${NODE}/repo`;
const dom = new Window({ url: 'http://machine.test' });
for (const [name, value] of Object.entries({
  window: dom, document: dom.document, navigator: dom.navigator, localStorage: dom.localStorage,
  Element: dom.Element, HTMLElement: dom.HTMLElement, Node: dom.Node, Event: dom.Event, CustomEvent: dom.CustomEvent,
  IS_REACT_ACT_ENVIRONMENT: true,
})) Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });

const { createRoot } = await import('react-dom/client');
const { OpenCode } = await import('@opencode/client');
const { SyncRuntimeContext } = await import('@/sync/sync-runtime-context');
const { ChildStoreManager } = await import('@/sync/child-store');
const { SessionMessageLoader } = await import('@/sync/session-message-loader');
const { opencodeClient } = await import('@/lib/opencode/client');
const { toast } = await import('sonner');
const { useGuestsStore } = await import('@/lib/guests/store');
const { useGuestDialogStore } = await import('@/lib/guests/dialog-store');
const { useGuestItemStore } = await import('@/lib/guests/item-store');
const { useUIStore } = await import('@/stores/useUIStore');
const { useSessionUIStore } = await import('@/sync/session-ui-store');
const { setGuestScopePaths } = await import('@/lib/guests/folders');

const localDesk = {
  id: 'desk', name: 'Local Desk', icon: 'window', entry: 'panel/index.html', attach: 'dialog' as const,
  capabilities: { requested: [], granted: [] },
};
const reference: ComposerReference = {
  kind: 'guest', providerId: 'desk', id: 'T1', title: 'Ticket', url: 'https://example.com/T1',
  contextText: 'Attached ticket', thread: 'issue',
};
const chipOpenRef: React.RefObject<(target: ComposerChipTarget) => void> = { current: () => {} };
const composerText = createComposerText('');
const composerRef = { current: null };
const noop = () => {};

function Probe() {
  useComposerReferenceActions({
    referenceDrafts: {
      setAttachDialogItem: noop, setAttachDialogGuestId: noop, handleGuestAttach: noop, updateLinkedReferences: noop,
    },
    sessionScope: {
      currentDirectory: DIRECTORY, attachedFiles: [], pendingGuestIssue: null, isBtwActive: false,
      consumePendingGuestIssue: () => null, currentSessionId: 'ses_machine', newSessionDraftOpen: false,
      newSessionDraft: useSessionUIStore.getState().newSessionDraft, activeRuntimeKey: getRuntimeKey(),
      pendingComposerReferenceCount: 0,
    },
    i18n: { t: (key) => key },
    editorState: { composerRef },
    draftText: { composerText },
    column: { columnPinned: true },
    language: {
      openSharedPageKey: null, linkedReferences: [reference], chipOpenRef, setOpenSharedPageKey: noop, chatDraftIdentityKey: 'draft',
    },
    attachmentPreview: { handleShowAttachmentPreview: noop },
    mentionAttachments: { sanitizeAttachmentsForSend: (files) => [...(files ?? [])] },
    fileIntake: { insertCitationAtSelection: noop },
    referencePicker: { trackerSources: [] },
    referencePickerState: { setReferencePicker: noop },
    runtime: { isVSCode: false },
  });
  return null;
}

const runtimeKey = getRuntimeKey();
const sdk = OpenCode.make({ baseUrl: 'http://machine.test/', fetch: (input, init) => globalThis.fetch(input, init) });
const childStores = new ChildStoreManager();
const sync = {
  sdk, childStores, runtimeKey, directory: DIRECTORY,
  messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
  currentDirectory: { get: () => DIRECTORY, subscribe: () => () => undefined },
};
const originalFetch = globalThis.fetch;
let infoSpy: ReturnType<typeof spyOn<typeof toast, 'info'>>;
beforeEach(() => {
  globalThis.fetch = async () => Response.json({ guests: [localDesk] });
  const runtime = getRuntimeKey();
  useGuestsStore.setState({ status: 'ready', runtimeKey: runtime, guests: [localDesk] });
  setGuestScopePaths([DIRECTORY]);
  useGuestDialogStore.setState({ request: null });
  useGuestItemStore.setState({ pendingItemByGuest: {} });
  useUIStore.setState({ contextPanelByDirectory: {} });
  useSessionUIStore.setState({ currentSessionId: 'ses_machine', currentSessionDirectory: DIRECTORY });
  infoSpy = spyOn(toast, 'info').mockImplementation(() => 'info-toast');
});
afterEach(() => {
  infoSpy.mockRestore();
  globalThis.fetch = originalFetch;
  void dom.happyDOM.close();
});

test('a raw machine chip in an offline or unlisted machine chat refuses locally instead of opening the hub extension with the same id', async () => {
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  try {
    await act(async () => { root.render(<SyncRuntimeContext.Provider value={sync}><Probe /></SyncRuntimeContext.Provider>); });
    await act(async () => { chipOpenRef.current({ kind: 'link', url: reference.url }); });
    expect(infoSpy.mock.calls.map(([message]) => message)).toEqual(['chat.chatInput.toast.guestUnavailableHere']);
    expect(useGuestDialogStore.getState().request).toBeNull();
    expect(useGuestItemStore.getState().pendingItemByGuest).toEqual({});
    expect(useUIStore.getState().contextPanelByDirectory).toEqual({});
  } finally {
    await act(async () => root.unmount());
    container.remove();
    sync.messageLoader.dispose();
  }
});
