import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';

import { I18nProvider } from '@/lib/i18n';
import { dispatchToolViewEvent } from '@/lib/openchamberEvents';

import { useMachineGuestFrame } from './useMachineGuestFrame';

const NODE = 'a1b2c3d4e5f6';
const ENVELOPE = { channel: 'openchamber.sdk', v: 1 } as const;

type Copy = { type: string; id: string; payload: { text: string }; clicked?: boolean };

const dom = new Window({ url: 'http://hub.test', settings: { disableIframePageLoading: true } });
const originals = new Map<string, PropertyDescriptor | undefined>();
let root: Root;
let fetchSpy: ReturnType<typeof spyOn<typeof globalThis, 'fetch'>>;
let posted: unknown[] = [];
let taken = false;
let send = async (_data: Copy | { message: Copy; clicked?: boolean }) => {};

const Frame = () => {
  const { iframeRef } = useMachineGuestFrame({ nodeId: NODE, guestId: 'tasks', page: '<p>Tasks</p>', isolated: true, ready: null, postItem: () => {}, onKeyboardTaken: () => { taken = true; } });
  return <iframe ref={iframeRef} title="Tasks" />;
};

beforeEach(async () => {
  for (const [key, value] of Object.entries({ window: dom, document: dom.document, navigator: dom.navigator, MessageEvent: dom.MessageEvent, HTMLElement: dom.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true })) {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(new ReadableStream()));
  posted = [];
  taken = false;
  const container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root.render(<I18nProvider><Frame /></I18nProvider>));
  const page = new Window();
  spyOn(page, 'postMessage').mockImplementation((data) => { posted.push(data); });
  const frame = container.querySelector('iframe');
  if (!frame) throw new Error('The frame did not mount');
  Object.defineProperty(frame, 'contentWindow', { configurable: true, value: page });
  send = (data) => act(async () => { window.dispatchEvent(new MessageEvent('message', { source: frame.contentWindow, data })); });
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.replaceChildren();
  fetchSpy.mockRestore();
  for (const [key, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
  originals.clear();
});

const emit = (type: string, properties: { nodeId?: string; guestId: string }) => dispatchToolViewEvent({ type, properties: { topic: 'saved', data: { id: 7 }, ...properties } });

test('a service event reaches only the panel of its machine and extension', () => {
  emit('openchamber:guest-service-event', { guestId: 'tasks' });
  emit('openchamber:node-guest-service-event', { guestId: 'tasks' });
  emit('openchamber:node-guest-service-event', { nodeId: 'ffffffffffff', guestId: 'tasks' });
  emit('openchamber:node-guest-service-event', { nodeId: NODE, guestId: 'board' });
  expect(posted).toEqual([]);
  emit('openchamber:node-guest-service-event', { nodeId: NODE, guestId: 'tasks' });
  expect(posted).toEqual([{ ...ENVELOPE, type: 'service-event', payload: { topic: 'saved', data: { id: 7 } } }]);
});

test('a click counts only where our frame around the page says so and the page has the focus', async () => {
  const copy = { ...ENVELOPE, type: 'clipboard-write', id: '1', payload: { text: 'Copied' } };
  await send(copy);
  await send({ message: copy });
  expect(posted).toEqual([]);
  await send({ message: copy, clicked: true });
  document.querySelector('iframe')?.focus();
  await send({ message: { ...copy, clicked: true }, clicked: false });
  expect(posted).toEqual([1, 2].map(() => ({ ...ENVELOPE, type: 'result', id: '1', ok: false, error: 'A page copies only after a click.', code: 'HOST_REJECTED' })));
  posted = [];
  await send({ message: copy, clicked: true });
  expect(posted).toMatchObject([{ id: '1', ok: true }]);
});

test('copying the old way, which moves the focus, leaves the page with the keyboard and its clicks', async () => {
  Object.defineProperty(dom.navigator, 'clipboard', { configurable: true, value: undefined });
  Object.defineProperty(dom.document, 'execCommand', { configurable: true, value: () => {
    document.querySelector('textarea')?.focus();
    return true;
  } });
  const frame = document.querySelector('iframe');
  frame?.focus();
  await send({ message: { ...ENVELOPE, type: 'clipboard-write', id: '1', payload: { text: 'Copied' } }, clicked: true });
  expect(posted).toMatchObject([{ id: '1', ok: true }]);
  expect(document.activeElement === frame).toBe(true);
  expect(frame?.style.pointerEvents).toBe('');
  expect(taken).toBe(false);
});
