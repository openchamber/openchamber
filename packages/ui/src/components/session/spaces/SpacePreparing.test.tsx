import React, { act } from 'react';
import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';

// The panels of a draft whose isolated space is being made say so. Once a
// server switch has stopped that space, they say it is unavailable instead,
// as the composer's target does, and show no progress.
test('a draft whose space a switch stopped reads as unavailable, not preparing', async () => {
  const dom = new Window({ url: 'http://localhost/' });
  const originalFetch = globalThis.fetch;
  Object.assign(globalThis, {
    window: dom, document: dom.document, navigator: dom.navigator, localStorage: dom.localStorage,
    Event: dom.Event, CustomEvent: dom.CustomEvent, IS_REACT_ACT_ENVIRONMENT: true,
  });
  // Store modules probe the server on import; nothing here needs an answer.
  globalThis.fetch = Object.assign(async () => new Response(null, { status: 503 }), originalFetch);
  const { createRoot } = await import('react-dom/client');
  const { I18nProvider } = await import('@/lib/i18n');
  const { noteSpaceCreationRequest, stopSpaceCreationRequestsForRuntimeSwitch } = await import('@/lib/spaces/space-creation-requests');
  const { createPendingDraftWorktreeRequest } = await import('@/lib/worktrees/pendingDraftWorktree');
  const { useSessionUIStore } = await import('@/sync/session-ui-store');
  const { SpacePreparing } = await import('./SpacePreparing');
  const request = createPendingDraftWorktreeRequest();
  noteSpaceCreationRequest(request, 'a1b2c3d4e5f6');
  useSessionUIStore.getState().openNewSessionDraft({ directoryOverride: '/home/me/app', preserveDirectoryOverride: true });
  useSessionUIStore.getState().setPendingDraftWorktreeRequest(request);
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const shown = async () => {
    await act(async () => root.render(<I18nProvider><SpacePreparing /></I18nProvider>));
    return { text: container.textContent, progress: container.querySelector('[data-spinner]') !== null };
  };
  try {
    expect(await shown()).toEqual({ text: 'Preparing isolated space…', progress: true });
    stopSpaceCreationRequestsForRuntimeSwitch();
    expect(await shown()).toEqual({ text: 'Isolated space unavailable', progress: false });
  } finally {
    await act(async () => root.unmount());
    useSessionUIStore.getState().closeNewSessionDraft();
    globalThis.fetch = originalFetch;
    dom.close();
  }
});
