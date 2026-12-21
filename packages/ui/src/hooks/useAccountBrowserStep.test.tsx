import React, { act } from 'react';
import { afterAll, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

import type { AccountBrowserStep } from './useAccountBrowserStep';

type StepBody = { state: string; reason?: string; returnPath?: string };
type Seen = { step: AccountBrowserStep | null };

const dom = new Window({ url: 'http://localhost:3000/sessions?account_login=browser' });
const assigned: string[] = [];
const requests: string[] = [];
let answerFirstCheck: (body: StepBody) => void = () => undefined;

const respond = (body: StepBody) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
const fetchStub = (_input: string | URL | Request, init?: RequestInit) => {
  const method = init?.method ?? 'GET';
  requests.push(method);
  if (method === 'GET' && requests.length === 1) return new Promise<Response>((resolve) => { answerFirstCheck = (body) => resolve(respond(body)); });
  return Promise.resolve(respond({ state: 'ended', reason: 'cancelled' }));
};

Object.defineProperty(dom.location, 'assign', { configurable: true, value: (url: string) => { assigned.push(url); } });
const originals = new Map<string, PropertyDescriptor | undefined>();
for (const [name, value] of Object.entries({
  window: dom, document: dom.document, navigator: dom.navigator, sessionStorage: dom.sessionStorage, localStorage: dom.localStorage,
  HTMLElement: dom.HTMLElement, Element: dom.Element, Node: dom.Node, fetch: fetchStub, IS_REACT_ACT_ENVIRONMENT: true,
})) {
  originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
}

afterAll(() => {
  for (const [name, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
});

test('a leftover browser step asks nothing and shows nothing while account sign-in is not offered', async () => {
  const { createRoot } = await import('react-dom/client');
  const { useAccountBrowserStep } = await import('./useAccountBrowserStep');
  const seen: Seen = { step: null };
  const Probe = () => {
    seen.step = useAccountBrowserStep(false, false);
    return null;
  };
  const root = createRoot(document.createElement('div'));
  await act(async () => root.render(<Probe />));
  expect(seen.step?.view).toBeNull();
  expect(requests).toEqual([]);
  await act(async () => root.unmount());
});

test('a check that answers after Cancel neither signs the browser in nor replaces the canceled state', async () => {
  const { createRoot } = await import('react-dom/client');
  const { useAccountBrowserStep } = await import('./useAccountBrowserStep');
  const seen: Seen = { step: null };
  const Probe = () => {
    seen.step = useAccountBrowserStep(false, true);
    return null;
  };
  const root = createRoot(document.createElement('div'));
  await act(async () => root.render(<Probe />));
  expect(seen.step?.view).toEqual({ kind: 'working' });

  await act(async () => seen.step?.cancel());
  expect(seen.step?.view).toEqual({ kind: 'problem', reason: 'cancelled' });

  await act(async () => answerFirstCheck({ state: 'done', returnPath: '/sessions' }));
  expect(assigned).toEqual([]);
  expect(seen.step?.view).toEqual({ kind: 'problem', reason: 'cancelled' });
  expect(requests).toEqual(['GET', 'DELETE']);
  await act(async () => root.unmount());
});
