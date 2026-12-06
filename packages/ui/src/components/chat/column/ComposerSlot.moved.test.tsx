import React, { act } from 'react';
import { afterEach, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import type { Session } from '@/lib/opencode/model';

let cleanup: (() => void) | null = null;
afterEach(() => {
  cleanup?.();
  cleanup = null;
});

test('a session that moved to a machine has no text field, only a way to open it there', async () => {
  const dom = new Window({ url: 'http://localhost' });
  const globals = {
    window: dom, document: dom.document, navigator: dom.navigator, location: dom.location, localStorage: dom.localStorage,
    Element: dom.Element, HTMLElement: dom.HTMLElement, Node: dom.Node, Event: dom.Event, CustomEvent: dom.CustomEvent,
    MutationObserver: dom.MutationObserver, KeyboardEvent: dom.KeyboardEvent, customElements: dom.customElements, IS_REACT_ACT_ENVIRONMENT: true,
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom), cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  };
  for (const [name, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  const originalFetch = globalThis.fetch;
  globalThis.fetch = Object.assign(async () => Response.json({}), originalFetch);

  const { createRoot } = await import('react-dom/client');
  const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
  const { createWebAPIs } = await import('../../../../../web/src/api/index');
  const { I18nProvider } = await import('@/lib/i18n');
  const { TooltipProvider } = await import('@/components/ui/tooltip');
  const { useSessionUIStore } = await import('@/sync/session-ui-store');
  const { movedToOf } = await import('@/lib/locations/machine-work-api');
  const { ComposerSlot } = await import('./ComposerSlot');

  // The pointer metadata the server writes on the session left behind.
  const metadata: Session['metadata'] = {
    openchamber: { movedTo: { nodeId: 'a1b2c3d4e5f6', machine: 'island', sessionId: 'moved-copy', directory: '/home/me/repo', key: '/nodes/a1b2c3d4e5f6/home/me/repo', at: 2, sourceSessionId: 'moved-here' } },
  };
  expect(movedToOf(metadata, 'fork-here')).toBeNull();
  const movedTo = movedToOf(metadata, 'moved-here');
  expect(movedTo).not.toBeNull();

  const Column: React.FC = () => (
    <ComposerSlot
      attachComposerSlot={() => undefined} floatingComposer={false} isDesktopExpandedInput={false} draftLayoutVisible={false}
      useCompactDraftLayout={false} draftPresentationExiting={false} showRiders={false} showScrollToBottom={false}
      sessionIsWorking={false} onResumeToLatest={() => undefined} userOwnsScroll={false} onStatusOverlayNode={() => undefined}
      promptReadOnly messageSelectionActive={false} currentSessionId="moved-here"
      directory="/repo" isMobile={false} permissionCount={0} spaceArchiveName={null} movedTo={movedTo}
      sessionStatusType="idle" active scrollToBottomOnSend={() => undefined} resumeToLatestInstant={() => undefined}
    />
  );

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  cleanup = () => {
    act(() => root.unmount());
    globalThis.fetch = originalFetch;
  };
  await act(async () => root.render(
    <RuntimeAPIContext.Provider value={createWebAPIs()}>
      <I18nProvider>
        <TooltipProvider>
          <Column />
        </TooltipProvider>
      </I18nProvider>
    </RuntimeAPIContext.Provider>,
  ));

  expect(container.textContent).toContain('This session moved to island');
  expect(container.querySelector('textarea, [contenteditable="true"]')).toBeNull();
  const open = [...container.querySelectorAll('button')].find((button) => button.textContent === 'Open on island');
  expect(open).toBeDefined();
  await act(async () => open!.click());
  expect(useSessionUIStore.getState().currentSessionId).toBe('moved-copy');
});
