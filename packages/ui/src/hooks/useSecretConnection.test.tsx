import React, { act } from 'react';
import { afterAll, expect, jest, test } from 'bun:test';
import { Window } from 'happy-dom';

import type { SecretConnection } from '@/lib/secretRequestAnswer';

const dom = new Window({ url: 'https://openchamber.example/' });
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const notFound = () => json(404, { error: 'Not Found' });
const openCodePage = () => new Response('<!doctype html><title>OpenCode</title>', { status: 200, headers: { 'content-type': 'text/html' } });
const plainHttp = () => json(403, { error: 'This connection is plain HTTP', code: 'insecure_connection' });
const hangs = () => new Promise<Response>(() => undefined);

let connectionReply: () => Response | Promise<Response> = notFound;
let answerReply: () => Response = plainHttp;
const posts: unknown[] = [];
const fetchStub = async (input: string | URL | Request, init?: RequestInit) => {
  if (String(input).includes('/secret/connection')) return connectionReply();
  posts.push(JSON.parse(String(init?.body)));
  return answerReply();
};

const originals = new Map<string, PropertyDescriptor | undefined>();
for (const [name, value] of Object.entries({
  window: dom, document: dom.document, navigator: dom.navigator, HTMLElement: dom.HTMLElement, Element: dom.Element, Node: dom.Node, fetch: fetchStub, IS_REACT_ACT_ENVIRONMENT: true,
})) {
  originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
}

const { createRoot } = await import('react-dom/client');
const { useSecretConnection } = await import('./useSecretConnection');
const { answerSecretRequest } = await import('@/lib/secretRequestAnswer');
const { configureRuntimeUrlResolver } = await import('@/lib/runtime-url');

afterAll(() => {
  configureRuntimeUrlResolver({});
  for (const [name, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
});

type Seen = { connection: SecretConnection | null; refresh: (afterTypedValue?: boolean) => Promise<void> };
const seen: Seen = { connection: null, refresh: async () => undefined };
const Probe = ({ enabled }: { enabled: boolean }) => {
  const { connection, refreshConnection } = useSecretConnection(enabled);
  seen.connection = connection;
  seen.refresh = refreshConnection;
  return null;
};

const settle = () => act(async () => {
  for (let turn = 0; turn < 50; turn += 1) await Promise.resolve();
});
const mount = async () => {
  const root = createRoot(document.createElement('div'));
  await act(async () => root.render(<Probe enabled />));
  await settle();
  return {
    enable: async (enabled: boolean) => {
      await act(async () => root.render(<Probe enabled={enabled} />));
      await settle();
    },
    unmount: () => act(async () => root.unmount()),
  };
};
const canSend = () => seen.connection?.canSendValues ?? null;
const typed = { sessionId: 'ses-1', callId: 'call-1', value: 'fixture-not-a-secret' };
const sendTyped = async () => {
  await act(async () => {
    await answerSecretRequest(typed, '/project', seen.connection).catch(() => undefined);
  });
};
const refresh = async (afterTypedValue: boolean) => {
  await act(async () => {
    void seen.refresh(afterTypedValue);
  });
  await settle();
};
const endpointChanged = async () => {
  await act(async () => {
    dom.dispatchEvent(new dom.CustomEvent('openchamber:runtime-endpoint-changed', { detail: {} }));
  });
  await settle();
};
const reset = (apiBaseUrl: string) => {
  configureRuntimeUrlResolver({ apiBaseUrl });
  connectionReply = notFound;
  answerReply = plainHttp;
  posts.length = 0;
  seen.connection = null;
};

test('a typed value the server refused stays refused when the card is enabled again, as when its call leaves the waiting list and comes back, though the connection then answers without its verdict', async () => {
  reset('https://relist.example.com');
  const probe = await mount();
  try {
    expect(seen.connection).toMatchObject({ canSendValues: true, judged: false });
    await sendTyped();
    expect(posts.length).toBe(1);
    connectionReply = () => json(200, { canSendValues: false });
    await refresh(true);
    expect(canSend()).toBe(false);

    for (const reply of [notFound, openCodePage]) {
      connectionReply = reply;
      await probe.enable(false);
      await probe.enable(true);
      expect(canSend()).toBe(false);
    }
    await sendTyped();
    expect(posts.length).toBe(1);
  } finally {
    await probe.unmount();
  }
});

test('a typed value the server refuses on a connection it never judges takes the permission away there, so it cannot go a second time', async () => {
  reset('https://unjudged.example.com');
  const probe = await mount();
  try {
    expect(canSend()).toBe(true);
    await sendTyped();
    await refresh(true);
    expect(canSend()).toBe(false);
    await sendTyped();
    expect(posts.length).toBe(1);
  } finally {
    await probe.unmount();
  }
});

test('a card mounted again on a route whose server refused a typed value starts refused, while its connection read hangs and once it answers without its verdict', async () => {
  reset('https://remount.example.com');
  jest.useFakeTimers();
  try {
    const first = await mount();
    await sendTyped();
    connectionReply = hangs;
    await refresh(true);
    expect(canSend()).toBe(false);
    await first.unmount();

    seen.connection = null;
    const waiting = await mount();
    expect(canSend()).toBe(false);
    await waiting.unmount();
  } finally {
    jest.useRealTimers();
  }

  connectionReply = notFound;
  seen.connection = null;
  const answered = await mount();
  expect(canSend()).toBe(false);
  await answered.unmount();
  expect(posts.length).toBe(1);
});

test('after the server refuses a typed value on this route, a failed read or an answer without its verdict keeps the refusal until it allows, and a new route starts over', async () => {
  reset('https://verdicts.example.com');
  connectionReply = () => json(200, { canSendValues: false });
  jest.useFakeTimers();
  const probe = await mount();
  try {
    expect(canSend()).toBe(false);

    connectionReply = () => {
      throw new TypeError('Failed to fetch');
    };
    await refresh(false);
    expect(canSend()).toBe(false);
    connectionReply = openCodePage;
    await act(async () => {
      jest.advanceTimersByTime(2_000);
    });
    await settle();
    expect(canSend()).toBe(false);

    connectionReply = () => json(200, { canSendValues: true });
    await refresh(false);
    expect(canSend()).toBe(true);
    connectionReply = () => json(200, { canSendValues: false });
    await refresh(false);
    expect(canSend()).toBe(false);

    configureRuntimeUrlResolver({ apiBaseUrl: 'https://another-route.example.com' });
    connectionReply = openCodePage;
    await endpointChanged();
    expect(canSend()).toBe(true);
  } finally {
    await probe.unmount();
    jest.useRealTimers();
  }
});

test('a card enabled again after the window moved to another route meanwhile takes no value until the new route answers', async () => {
  reset('https://first-route.example.com');
  connectionReply = () => json(200, { canSendValues: true });
  jest.useFakeTimers();
  const probe = await mount();
  try {
    expect(canSend()).toBe(true);
    await probe.enable(false);
    configureRuntimeUrlResolver({ apiBaseUrl: 'https://second-route.example.com' });
    connectionReply = hangs;
    await endpointChanged();
    await probe.enable(true);
    expect(canSend()).toBeNull();
  } finally {
    await probe.unmount();
    jest.useRealTimers();
  }
});
