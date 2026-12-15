import { expect, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Window } from 'happy-dom';

import { I18nProvider } from '@/lib/i18n';
import { useMachineGuestFrame } from './useMachineGuestFrame';

const ENVELOPE = { channel: 'openchamber.sdk', v: 1 } as const;

type Asked = typeof ENVELOPE & { type: string; id: string; payload: { text: string }; clicked?: boolean };
type Sent = Asked | { message: Asked; clicked?: boolean };

const Frame = () => {
  const { iframeRef } = useMachineGuestFrame({ nodeId: 'a1b2c3d4e5f6', guestId: 'tasks', page: '<p>Tasks</p>', isolated: true, ready: null, postItem: () => {}, answerBlock: async () => {}, onKeyboardTaken: () => {} });
  return <iframe ref={iframeRef} title="Tasks" />;
};

test('a block\'s click counts only where our frame around its page says so', async () => {
  const dom = new Window({ url: 'http://hub.test', settings: { disableIframePageLoading: true } });
  for (const [key, value] of Object.entries({ window: dom, document: dom.document, navigator: dom.navigator, MessageEvent: dom.MessageEvent, HTMLElement: dom.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true })) {
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  const root = createRoot(document.body);
  await act(async () => root.render(<I18nProvider><Frame /></I18nProvider>));
  const frame = document.querySelector('iframe');
  if (!frame) throw new Error('The frame did not mount');
  const posted: unknown[] = [];
  const page = new Window();
  spyOn(page, 'postMessage').mockImplementation((data) => { posted.push(data); });
  Object.defineProperty(frame, 'contentWindow', { configurable: true, value: page });
  const send = (data: Sent) => act(async () => { window.dispatchEvent(new MessageEvent('message', { source: frame.contentWindow, data })); });

  // The window itself was clicked, and the page's frame holds the focus.
  Object.defineProperty(navigator, 'userActivation', { configurable: true, value: { isActive: true } });
  frame.focus();
  const message = { ...ENVELOPE, type: 'block-answer', id: '1', payload: { text: 'Taken' } };
  await send(message);
  await send({ message });
  expect(posted).toEqual([]);
  await send({ message: { ...message, clicked: true }, clicked: false });
  expect(posted).toEqual([{ ...ENVELOPE, type: 'result', id: '1', ok: false, error: 'answerBlock works only from a click.', code: 'HOST_REJECTED' }]);
  await act(async () => root.unmount());
});
