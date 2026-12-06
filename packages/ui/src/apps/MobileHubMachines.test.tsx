import { expect, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

import { I18nProvider } from '@/lib/i18n';
import { MobileHubMachines } from './MobileHubMachines';

test('offers only hub machines the phone has not already saved', async () => {
  const browser = new Window({ url: 'http://localhost/' });
  const globals = {
    window: browser, document: browser.document, localStorage: browser.localStorage,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const previous = new Map(Object.keys(globals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  Object.assign(globalThis, globals);
  const machines = ['Address machine', 'Paired machine', 'Unsaved machine'].map((name, index) => ({
    id: `machine-${index}`, serverId: `server-${index}`, name, source: 'desktop', routes: [], auto: true, addedAt: '',
    lastSeenAt: null, last: null, reach: 'online', route: null, error: null, slots: null, projects: null, checkedAt: null,
  }));
  const fetchMock = spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ nodes: machines }));
  const root = createRoot(document.body);
  const connections = [
    { id: 'address', label: 'Address', candidates: [], lastUsedAt: 0, pushServerId: 'server-0' },
    { id: 'paired', label: 'Paired', candidates: [], lastUsedAt: 0, serverId: 'server-1' },
  ];
  try {
    await act(async () => root.render(<I18nProvider><MobileHubMachines hubLabel="Home" connections={connections} onConnect={() => undefined} /></I18nProvider>));
    expect(document.body.textContent).toContain('Unsaved machine');
    expect(document.body.textContent).not.toContain('Address machine');
    expect(document.body.textContent).not.toContain('Paired machine');
  } finally {
    await act(async () => root.unmount());
    fetchMock.mockRestore();
    browser.close();
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
});
