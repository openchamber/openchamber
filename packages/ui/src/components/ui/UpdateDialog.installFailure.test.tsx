import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

for (const [name, runtimeType, storeFailure, liveError, expected, recordedVersion] of [
  ['a recorded install failure', 'desktop', 'The downloaded AppImage is damaged.', null, 'The downloaded AppImage is damaged.', '2.12.1'],
  ['no failure', 'desktop', null, null, null, null],
  ['a live failure of the running attempt', 'desktop', 'The downloaded AppImage is damaged.', 'The command is disabled and cannot be executed', 'The command is disabled and cannot be executed', '2.12.1'],
  ['a failure recorded for another release', 'desktop', 'The downloaded AppImage is damaged.', null, null, '2.12.0'],
  ['a recorded failure while a server dialog is open', 'web', 'The downloaded AppImage is damaged.', null, null, '2.12.1'],
] as const) {
  test(`the ${runtimeType} dialog shows ${name}`, async () => {
    const dom = new Window({ url: 'http://localhost' });
    const values = {
      window: dom, document: dom.document, navigator: dom.navigator,
      Node: dom.Node, Element: dom.Element, HTMLElement: dom.HTMLElement,
      requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
      cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
      getComputedStyle: dom.getComputedStyle.bind(dom),
      IS_REACT_ACT_ENVIRONMENT: true,
    };
    const previous = Object.entries(values).map(([key]) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
    for (const [key, value] of Object.entries(values)) Object.defineProperty(globalThis, key, { configurable: true, value });
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      const { I18nProvider } = await import('@/lib/i18n');
      const { useUpdateStore } = await import('@/stores/useUpdateStore');
      const { UpdateDialog } = await import('./UpdateDialog');
      useUpdateStore.setState({
        installFailure: storeFailure,
        installFailureId: storeFailure ? 'failure-a' : null,
        installFailureVersion: recordedVersion,
      });
      await act(async () => root.render(
        <I18nProvider>
          <UpdateDialog
            open={true}
            onOpenChange={() => {}}
            info={{ available: true, version: '2.12.1', currentVersion: '2.12.0' }}
            downloading={false}
            downloaded={true}
            progress={null}
            error={liveError}
            onDownload={() => {}}
            onRestart={() => {}}
            runtimeType={runtimeType}
          />
        </I18nProvider>,
      ));
      const alert = document.querySelector('[role="alert"]');
      expect(alert?.textContent ?? null).toBe(expected);
    } finally {
      await act(async () => root.unmount());
      await dom.happyDOM.close();
      for (const [key, descriptor] of previous) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else Reflect.deleteProperty(globalThis, key);
      }
    }
  });
}
