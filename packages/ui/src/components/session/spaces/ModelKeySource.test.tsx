import React, { act } from 'react';
import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';

import type { KeySourceChoice, SpaceModelProviderOption } from './spaceModelKeys';

const browser = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, {
  window: browser, document: browser.document, navigator: browser.navigator, localStorage: browser.localStorage,
  Node: browser.Node, Element: browser.Element, HTMLElement: browser.HTMLElement, Event: browser.Event,
  getComputedStyle: browser.getComputedStyle.bind(browser), matchMedia: browser.matchMedia.bind(browser),
  IS_REACT_ACT_ENVIRONMENT: true,
});
// React DOM reads the DOM when imported, so it goes in first.
const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { useEnterprisePolicyStore } = await import('@/stores/useEnterprisePolicyStore');
const { ModelKeySource } = await import('./ModelKeySource');

const go: SpaceModelProviderOption = { id: 'opencode-go', name: 'OpenCode Go', key: { upstream: null, envName: '' }, storedKey: false, storedLogin: false, custom: null };
const typed: KeySourceChoice = { source: 'typed', envName: '', value: '' };

const textOf = async (provider: SpaceModelProviderOption) => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => root.render(<I18nProvider><ModelKeySource provider={provider} login={null} choice={typed} onChange={() => {}} /></I18nProvider>));
  const text = container.textContent ?? '';
  await act(async () => root.unmount());
  container.remove();
  return text;
};

test('says under a provider signed in on the host why there is no saved key and how to get one', async () => {
  const signedIn = await textOf({ ...go, storedLogin: true });
  expect(signedIn).toContain('OpenCode Go is connected on this computer by signing in');
  expect(signedIn).toContain('Connect OpenCode Go with an API key in Settings → Providers');
  expect(await textOf(go)).not.toContain('by signing in');

  // Enterprise mode locks adding keys in Settings, so the hint does not send the user there.
  useEnterprisePolicyStore.setState({ enterpriseMode: true });
  try {
    const locked = await textOf({ ...go, storedLogin: true });
    expect(locked).toContain('Paste a key here instead');
    expect(locked).not.toContain('Connect OpenCode Go with an API key');
  } finally {
    useEnterprisePolicyStore.setState({ enterpriseMode: false });
  }
});
