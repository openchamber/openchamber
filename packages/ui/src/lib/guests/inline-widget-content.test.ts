import { afterAll, beforeEach, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

import type { GuestInlineWidgetClaim } from './inline-widgets';

const browser = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, { window: browser, document: browser.document, navigator: browser.navigator, localStorage: browser.localStorage, CustomEvent: browser.CustomEvent });

const { loadInlineWidgetContent, runInlineWidgetServiceAction, useInlineWidgetContentStore } = await import('./inline-widget-content');
const { inlineWidgetClaimKey } = await import('./inline-widgets');
const { getRuntimeKey, switchRuntimeEndpoint } = await import('@/lib/runtime-switch');

type Asked = { url: string; body: string; answer: (response: Response) => void };
const asked: Asked[] = [];
const realFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  if (!url.includes('/inline-widgets/') && !url.includes('/guests/ci/call')) return Promise.resolve(new Response('{}', { status: 404 }));
  return new Promise((answer) => { asked.push({ url, body: String(init?.body), answer }); });
};

const saying = (text: string) => ({ parts: [{ text }] });
const widget = (text: string) => Response.json({ widget: saying(text) });
const claimHere = (): GuestInlineWidgetClaim => ({
  rule: { runtimeKey: getRuntimeKey(), installation: { storageId: 'install-1', version: '1.0.0', revision: 2 }, guestId: 'ci', name: 'CiRun', args: ['id'], urls: null, template: null, content: true },
  args: { id: '7' }, values: { id: '7' }, link: null, label: '#7',
});
const entryOf = (claim: GuestInlineWidgetClaim) => useInlineWidgetContentStore.getState().content.get(inlineWidgetClaimKey(claim));
const isBusy = (claim: GuestInlineWidgetClaim) => useInlineWidgetContentStore.getState().busy.has(inlineWidgetClaimKey(claim));
const until = async (reached: () => boolean) => {
  for (let turn = 0; turn < 200 && !reached(); turn += 1) await Promise.resolve();
  expect(reached()).toBe(true);
};
const settle = async () => { for (let turn = 0; turn < 200; turn += 1) await Promise.resolve(); };
const ask = async (start: () => void): Promise<Asked> => {
  const before = asked.length;
  start();
  await until(() => asked.length === before + 1);
  return asked[before];
};
const open = (server: 'a' | 'b') => switchRuntimeEndpoint({ apiBaseUrl: `http://${server}.test`, runtimeKey: server });

beforeEach(() => {
  open('b');
  open('a');
});
afterAll(() => {
  globalThis.fetch = realFetch;
  return browser.happyDOM.abort();
});

test('a widget that mounts again asks a service that failed, and keeps an answer it has', async () => {
  const claim = claimHere();
  (await ask(() => loadInlineWidgetContent(claim))).answer(new Response('{}', { status: 502 }));
  await until(() => entryOf(claim)?.state === 'failed');
  (await ask(() => loadInlineWidgetContent(claim))).answer(widget('passed'));
  await until(() => entryOf(claim)?.state === 'ready');
  const before = asked.length;
  loadInlineWidgetContent(claim);
  await settle();
  expect(asked).toHaveLength(before);
  expect(entryOf(claim)).toEqual({ state: 'ready', widget: saying('passed') });
});

test('the same widget on another server starts empty, and the first server\'s late answer reaches neither', async () => {
  const onA = claimHere();
  (await ask(() => loadInlineWidgetContent(onA))).answer(widget('A'));
  await until(() => entryOf(onA)?.state === 'ready');
  const late = await ask(() => loadInlineWidgetContent(onA, true));

  open('b');
  const onB = claimHere();
  expect(entryOf(onB)).toBeUndefined();
  const fromB = await ask(() => loadInlineWidgetContent(onB));
  expect(new URL(fromB.url).origin).toBe('http://b.test');
  late.answer(widget('A, late'));
  await settle();
  expect(entryOf(onA)).toBeUndefined();
  fromB.answer(widget('B'));
  await until(() => entryOf(onB)?.state === 'ready');
  expect(entryOf(onB)?.widget).toEqual(saying('B'));

  const before = asked.length;
  loadInlineWidgetContent(onA);
  expect(await runInlineWidgetServiceAction(onA, '/rerun', undefined)).toBe(false);
  expect(asked).toHaveLength(before);
});

test('an action left running on another server neither holds nor frees the widget here', async () => {
  const onA = claimHere();
  let first: Promise<boolean> | undefined;
  const running = await ask(() => { first = runInlineWidgetServiceAction(onA, '/rerun', undefined); });
  expect(isBusy(onA)).toBe(true);
  open('b');
  open('a');
  expect(isBusy(onA)).toBe(false);
  let second: Promise<boolean> | undefined;
  const again = await ask(() => { second = runInlineWidgetServiceAction(onA, '/rerun', undefined); });
  running.answer(Response.json({ ok: true }));
  await first;
  expect(isBusy(onA)).toBe(true);
  again.answer(new Response('{}', { status: 502 }));
  expect(await second).toBe(false);
  expect(isBusy(onA)).toBe(false);
});

test('every request names the installation the widget was drawn from, on this server and on a paired machine', async () => {
  const here = claimHere();
  const there: GuestInlineWidgetClaim = { ...here, rule: { ...here.rule, guestId: 'node:a1b2c3d4e5f6:ci' } };
  const { installation } = here.rule;
  for (const claim of [here, there]) {
    const requests = [await ask(() => loadInlineWidgetContent(claim)), await ask(() => { void runInlineWidgetServiceAction(claim, '/rerun', undefined); })];
    const sent = requests.map(({ body }) => JSON.parse(body));
    expect(sent.map((request) => (claim === there ? request.payload : request))).toEqual([
      { name: 'CiRun', args: { id: '7' }, installation }, { name: 'CiRun', args: { id: '7' }, installation, path: '/rerun' },
    ]);
  }
});

test('an answer asked for after an action wins over one still on its way', async () => {
  const claim = claimHere();
  const before = await ask(() => loadInlineWidgetContent(claim));
  const after = await ask(() => loadInlineWidgetContent(claim, true));
  after.answer(widget('after'));
  await until(() => entryOf(claim)?.state === 'ready');
  before.answer(widget('before'));
  await settle();
  expect(entryOf(claim)?.widget).toEqual(saying('after'));
});
