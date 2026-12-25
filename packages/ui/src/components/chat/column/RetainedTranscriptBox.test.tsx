import { afterEach, beforeEach, expect, test } from 'bun:test';
import { act, useState } from 'react';
import { createPortal } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { OpenCode } from '@opencode/client';
import { Window } from 'happy-dom';

const dom = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, { window: dom, document: dom.document, HTMLElement: dom.HTMLElement, localStorage: dom.localStorage, Event: dom.Event, CustomEvent: dom.CustomEvent, fetch: () => new Promise(() => {}), MutationObserver: dom.MutationObserver, requestAnimationFrame: dom.requestAnimationFrame.bind(dom), IS_REACT_ACT_ENVIRONMENT: true });
const { KeepAlive } = await import('@/components/ui/KeepAlive');
const { useSessionUIStore } = await import('@/sync/session-ui-store');
const { selectSession } = await import('@/sync/session-select');
const { SyncProvider } = await import('@/sync/sync-context');
const { RetainedTranscriptBox } = await import('./RetainedTranscriptBox');

const sdk = OpenCode.make({ baseUrl: 'http://box.test', fetch: () => new Promise<Response>(() => undefined) });
let host: HTMLDivElement;
let root: Root;

const Transcript = ({ id }: { id: string }) => {
  const [block] = useState(() => document.createElement('div'));
  return <section data-session={id}><div ref={(node) => { node?.append(block); }} />{createPortal(<p data-block={id} />, block)}</section>;
};

const column = (sessionId: string | null) => act(async () => root.render(
  <SyncProvider sdk={sdk} directory="/project"><KeepAlive cacheKey={sessionId} capacity={4} retention={RetainedTranscriptBox}><Transcript id={sessionId ?? ''} /></KeepAlive></SyncProvider>,
));
const open = (currentSessionId: string | null) => act(async () => useSessionUIStore.setState({ currentSessionId }));
const press = (id: string) => act(async () => selectSession(id, '/project'));
const boxes = () => Object.fromEntries([...host.querySelectorAll<HTMLElement>('[data-session]')].map((section) => {
  const box = section.parentElement;
  return [section.dataset.session, { skipped: box?.style.getPropertyValue('content-visibility') === 'hidden', laidOut: section.style.display !== 'none' }];
}));
const SHOWN = { skipped: false, laidOut: true };
const SKIPPED = { skipped: true, laidOut: true };

beforeEach(async () => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await open('a');
  await column('a');
  await open('b');
  await column('b');
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  await open(null);
});

test('a hidden transcript is skipped as a whole and keeps its layout', () => {
  expect(boxes()).toEqual({ a: SKIPPED, b: SHOWN });
  expect(host.querySelector<HTMLElement>('[data-block="a"]')?.style.display).toBe('');
});

test('a block hidden again by a later commit keeps its layout too', async () => {
  const block = host.querySelector<HTMLElement>('[data-block="a"]');
  await act(async () => block?.style.setProperty('display', 'none', 'important'));
  expect(block?.style.display).toBe('');
});

test('a retained transcript shows with the highlight and stays while the column catches up', async () => {
  const kept = host.querySelector('[data-session="a"]');
  await press('a');
  expect(boxes()).toEqual({ a: SHOWN, b: SKIPPED });
  await open('a');
  expect(boxes()).toEqual({ a: SHOWN, b: SKIPPED });
  expect(host.querySelector('[data-session="a"]')?.closest('[data-previewed]')).not.toBeNull();
  await column('a');
  expect(boxes()).toEqual({ a: SHOWN, b: SKIPPED });
  expect(host.querySelector('[data-session="a"]')).toBe(kept);
});

test('a session that is not retained leaves the previous transcript until its own is ready', async () => {
  await press('c');
  expect(boxes()).toEqual({ a: SKIPPED, b: SHOWN });
  await open('c');
  await column('c');
  expect(boxes()).toEqual({ a: SKIPPED, b: SKIPPED, c: SHOWN });
});

test('a column that shows no transcript keeps every one hidden', async () => {
  await column(null);
  await press('a');
  expect(boxes()).toEqual({ a: SKIPPED, b: SKIPPED });
});

test('a session opened without a press shows together with its column', async () => {
  await open('a');
  expect(boxes()).toEqual({ a: SKIPPED, b: SHOWN });
  await column('a');
  expect(boxes()).toEqual({ a: SHOWN, b: SKIPPED });
});
