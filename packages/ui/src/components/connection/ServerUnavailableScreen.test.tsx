import React, { act } from 'react';
import { expect, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';
import { createRoot } from 'react-dom/client';
import { ThemeSystemProvider } from '@/contexts/ThemeSystemContext';
import { I18nProvider } from '@/lib/i18n';
import { useServerAvailabilityStore } from '@/lib/serverAvailability';
import { useConfigStore } from '@/stores/useConfigStore';
import { ServerUnavailableScreen } from './ServerUnavailableScreen';
import { isChatActionUnavailable } from './connectionRecovery';
import { startConnectionRecoveryWatch } from './watchConnectionRecovery';
import { ConnectionNoticeHost } from './ConnectionNoticeHost';

test('cold recovery keeps its full screen; an open reader keeps its editor and focus', async () => {
  const win = new Window({ url: 'http://localhost' });
  const globals = { window: win, document: win.document, localStorage: win.localStorage, IS_REACT_ACT_ENVIRONMENT: true };
  const before = new Map(Object.keys(globals).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, value });
  const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ isOpenCodeReady: true }));
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const noticeParents: unknown[] = [];
  const recordNotice = (records: ReturnType<InstanceType<typeof win.MutationObserver>['takeRecords']>) => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node instanceof win.HTMLElement && (node.hasAttribute('data-connection-notice') || node.querySelector('[data-connection-notice]'))) {
          noticeParents.push(record.target);
        }
      }
    }
  };
  const observer = new win.MutationObserver(recordNotice);
  useConfigStore.setState({ isConnected: false, connectionPhase: 'connecting' });
  const stop = startConnectionRecoveryWatch();
  const render = (warmOnly: boolean) => act(async () => root.render(
      <ThemeSystemProvider><I18nProvider>
        <textarea defaultValue="Unsent reply" />
        <div data-composer><ConnectionNoticeHost /></div>
        <ServerUnavailableScreen apis={{ settings: {} }} warmOnly={warmOnly} />
      </I18nProvider></ThemeSystemProvider>,
  ));
  try {
    await render(false);
    await act(async () => useServerAvailabilityStore.setState({ unavailable: 'server' }));
    const coldDialog = container.querySelector('[role="alertdialog"][aria-modal="true"]');
    expect(coldDialog?.querySelector('h1')?.textContent).toBe("OpenChamber isn't answering");
    expect([...coldDialog?.querySelectorAll('button') ?? []].map((button) => button.textContent)).toEqual(['Check again', 'Copy logs']);
    await act(async () => useServerAvailabilityStore.setState({ unavailable: 'opencode' }));
    expect([...coldDialog?.querySelectorAll('button') ?? []].map((button) => button.textContent)).toEqual(['Restart OpenCode', 'Check again', 'Copy logs']);
    await render(true);
    expect(container.querySelectorAll('[role="alertdialog"]')).toHaveLength(0);
    expect(isChatActionUnavailable()).toBe(false);
    await act(async () => useConfigStore.setState({ isConnected: true, connectionPhase: 'connected' }));
    const editor = container.querySelector('textarea');
    const status = container.querySelector('[role="status"]');
    const host = container.querySelector('[data-composer] > div');
    expect(host).not.toBeNull();
    observer.observe(win.document.body, { childList: true, subtree: true });
    expect(status?.textContent).toBe('');
    editor?.focus();
    await act(async () => {
      useConfigStore.setState({ isConnected: false, connectionPhase: 'reconnecting' });
      useServerAvailabilityStore.setState({ unavailable: 'server' });
    });
    expect(container.querySelectorAll('[aria-modal="true"]')).toHaveLength(0);
    expect(container.querySelectorAll('[role="status"]')).toHaveLength(1);
    expect(container.querySelector('[data-composer] [data-connection-notice]')?.textContent).toContain("OpenChamber isn't answering");
    recordNotice(observer.takeRecords());
    expect(noticeParents).toEqual([host]);
    expect(status?.textContent).toContain("OpenChamber isn't answering");
    expect(container.textContent).toContain("OpenChamber isn't answering");
    expect(document.activeElement).toBe(editor);
    expect(editor?.value).toBe('Unsent reply');
    expect(isChatActionUnavailable()).toBe(true);
    const disclosure = host?.querySelector('details');
    if (!disclosure) throw new Error('Connection disclosure did not mount');
    disclosure.open = true;
    await act(async () => useServerAvailabilityStore.setState({ unavailable: 'opencode' }));
    expect(host?.querySelector('details')).toBe(disclosure);
    expect(disclosure.open).toBe(true);
    expect(container.textContent).toContain("OpenCode isn't answering");
    expect(container.textContent).toContain('Restart OpenCode');
    expect(container.textContent).toContain('Copy logs');
    const retry = [...container.querySelectorAll('button')].find((button) => button.textContent === 'Check again');
    expect(retry).toBeDefined();
    await act(async () => { retry?.click(); });
    expect(fetchSpy.mock.calls.some(([request]) => String(request).endsWith('/health'))).toBe(true);
    expect(container.querySelectorAll('[data-connection-notice]')).toHaveLength(0);
    expect(status?.textContent).toBe('');
    expect(editor?.value).toBe('Unsent reply');
    await act(async () => useConfigStore.setState({ isConnected: true }));
    expect(isChatActionUnavailable()).toBe(false);
  } finally {
    observer.disconnect();
    await act(async () => root.unmount());
    stop();
    fetchSpy.mockRestore();
    useConfigStore.setState({ isConnected: false, connectionPhase: 'connecting' });
    useServerAvailabilityStore.setState({ unavailable: null });
    for (const [key, descriptor] of before) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
    await win.happyDOM.close();
  }
});
