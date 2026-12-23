import { afterAll, afterEach, beforeEach, expect, test } from 'bun:test';
import { act } from 'react';
import type { Root } from 'react-dom/client';

import { installDom } from '@/components/chat/engine/native/testing/dom';

const OLD_SERVER = 'https://old-server.test';
const NEW_SERVER = 'https://new-server.test';

let trustWrites: string[] = [];
let saveAnswer: () => Promise<Response>;

const assessment = (directory: string, trusted: boolean) => Response.json({
  directory,
  trusted,
  fingerprint: 'fp-1',
  items: [{ kind: 'plugin', source: '.opencode/plugins/probe.js', name: '', detail: '' }],
});

const dom = installDom(async (input: Request | string | URL, init?: RequestInit) => {
  const request = new Request(input, init);
  const url = new URL(request.url);
  if (url.pathname !== '/api/opencode/trust') return Response.json({});
  if (request.method === 'POST') {
    trustWrites.push(url.origin);
    return saveAnswer();
  }
  return assessment(url.searchParams.get('directory') ?? '', false);
});
// React DOM and the trust module read the window when imported, so the DOM goes in first.
const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { getRuntimeApiBaseUrl, getRuntimeKey, switchRuntimeEndpoint } = await import('@/lib/runtime-switch');
const { getRuntimeUrlResolver, setRuntimeUrlResolver } = await import('@/lib/runtime-url');
const {
  getOpenCodeTrustSnapshot, isOpenCodeTrustPaused, requestOpenCodeTrust, settleOpenCodeTrust, subscribeOpenCodeTrust,
} = await import('@/lib/opencodeTrust');
const { OpenCodeTrustDialog } = await import('./OpenCodeTrustDialog');

const previousResolver = getRuntimeUrlResolver();
const previousRuntime = { apiBaseUrl: getRuntimeApiBaseUrl(), runtimeKey: getRuntimeKey() };

let root: Root;

const nextPrompt = () => new Promise<void>((resolve) => {
  if (getOpenCodeTrustSnapshot()) { resolve(); return; }
  const unsubscribe = subscribeOpenCodeTrust(() => {
    if (!getOpenCodeTrustSnapshot()) return;
    unsubscribe();
    resolve();
  });
});

const openPrompt = async (directory: string) => {
  const pending = requestOpenCodeTrust(directory, { deliberate: true });
  await act(nextPrompt);
  return { pending };
};

const element = (selector: string) => {
  const found = document.querySelector<HTMLElement>(selector);
  if (!found) throw new Error(`Missing ${selector}`);
  return found;
};

const button = (label: string) => {
  const found = [...document.querySelectorAll('button')].find((candidate) => candidate.textContent === label);
  if (!found) throw new Error(`Missing button ${label}`);
  return found;
};

const switchTo = (apiBaseUrl: string) => act(async () => switchRuntimeEndpoint({ apiBaseUrl, runtimeKey: apiBaseUrl }));

const press = (target: HTMLElement) => act(async () => {
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
    const EventType = type.startsWith('pointer') ? PointerEvent : MouseEvent;
    target.dispatchEvent(new EventType(type, { bubbles: true, cancelable: true, button: 0 }));
  }
});

const pressEscape = () => act(async () => {
  element('[data-slot="dialog-content"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
});

const holdSave = () => {
  let finish = (_response: Response) => {};
  const answer = new Promise<Response>((resolve) => { finish = resolve; });
  saveAnswer = () => answer;
  return finish;
};

beforeEach(async () => {
  trustWrites = [];
  saveAnswer = async () => assessment('', true);
  await switchTo(OLD_SERVER);
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(<I18nProvider><OpenCodeTrustDialog /></I18nProvider>));
});

afterEach(async () => {
  await act(async () => { await settleOpenCodeTrust('cancel'); });
  await act(async () => root.unmount());
  document.body.replaceChildren();
});

afterAll(async () => {
  switchRuntimeEndpoint(previousRuntime);
  setRuntimeUrlResolver(previousResolver);
  await dom.restore();
});

test('a click outside leaves the prompt open and the folder untouched', async () => {
  const { pending } = await openPrompt('/repo/outside');
  const prompt = getOpenCodeTrustSnapshot();

  await press(element('[data-slot="dialog-overlay"]'));

  expect(getOpenCodeTrustSnapshot()).toBe(prompt);
  expect(document.querySelector('[data-slot="dialog-content"]')).not.toBeNull();
  expect(isOpenCodeTrustPaused('/repo/outside')).toBe(false);

  await act(async () => button('Trust and open').click());
  expect(await pending).toBe(true);
});

for (const [name, dismiss] of [
  ['Escape', pressEscape],
  ['the close button', () => press(element('[data-slot="dialog-close"]'))],
] as const) {
  test(`${name} cancels without pausing the folder, and only a deliberate open asks again`, async () => {
    const directory = `/repo/cancel ${name}`;
    const { pending } = await openPrompt(directory);

    await dismiss();

    expect(getOpenCodeTrustSnapshot()).toBeNull();
    expect(await pending).toBe(false);
    expect(isOpenCodeTrustPaused(directory)).toBe(false);
    expect(trustWrites).toEqual([]);

    expect(await Promise.race([
      requestOpenCodeTrust(directory, { deliberate: false }),
      nextPrompt().then(() => 'asked again'),
    ])).toBe(false);
    expect(isOpenCodeTrustPaused(directory)).toBe(false);

    const again = await openPrompt(directory);
    await act(async () => button('Not this time').click());
    expect(await again.pending).toBe(false);
  });
}

test('Not this time pauses the folder', async () => {
  const { pending } = await openPrompt('/repo/refused');
  await act(async () => button('Not this time').click());
  expect(await pending).toBe(false);
  expect(getOpenCodeTrustSnapshot()).toBeNull();
  expect(isOpenCodeTrustPaused('/repo/refused')).toBe(true);
  expect(trustWrites).toEqual([]);
});

test('Trust and open saves the answer', async () => {
  const { pending } = await openPrompt('/repo/trusted');
  await act(async () => button('Trust and open').click());
  expect(await pending).toBe(true);
  expect(getOpenCodeTrustSnapshot()).toBeNull();
  expect(isOpenCodeTrustPaused('/repo/trusted')).toBe(false);
  expect(trustWrites).toEqual([OLD_SERVER]);
});

test('switching servers before an answer cancels the request and leaves the new server alone', async () => {
  const { pending } = await openPrompt('/repo/switched');

  await switchTo(NEW_SERVER);

  expect(await pending).toBe(false);
  expect(getOpenCodeTrustSnapshot()).toBeNull();
  expect(isOpenCodeTrustPaused('/repo/switched')).toBe(false);
  expect(trustWrites).toEqual([]);
});

for (const [name, lateAnswer] of [
  ['a saved answer', () => assessment('/repo/shared', true)],
  ['a changed configuration', () => Response.json({ directory: '/repo/shared', trusted: false, fingerprint: 'fp-2', items: [] }, { status: 409 })],
  ['a failed save', () => new Response(null, { status: 500 })],
] as const) {
  test(`${name} arriving after a server switch leaves the new server's prompt and paused folders alone`, async () => {
    const finishSave = holdSave();
    const old = await openPrompt('/repo/shared');
    let late: Promise<string> = Promise.resolve('');
    await act(async () => { late = settleOpenCodeTrust('trust'); });

    await switchTo(NEW_SERVER);
    expect(await old.pending).toBe(false);

    const refused = await openPrompt('/repo/shared');
    await act(async () => button('Not this time').click());
    expect(await refused.pending).toBe(false);
    const current = await openPrompt('/repo/shared');
    const prompt = getOpenCodeTrustSnapshot();

    await act(async () => {
      finishSave(lateAnswer());
      expect(await late).toBe('skipped');
    });

    expect(getOpenCodeTrustSnapshot()).toBe(prompt);
    expect(isOpenCodeTrustPaused('/repo/shared')).toBe(true);
    expect(trustWrites).toEqual([OLD_SERVER]);

    await act(async () => button('Not this time').click());
    expect(await current.pending).toBe(false);
  });
}

test('a save still running on the old server does not lock the new server\'s prompt', async () => {
  const finishSave = holdSave();
  const old = await openPrompt('/repo/slow');
  await act(async () => button('Trust and open').click());
  expect(button('Trust and open').disabled).toBe(true);
  await pressEscape();
  expect(getOpenCodeTrustSnapshot()).not.toBeNull();

  await switchTo(NEW_SERVER);
  expect(await old.pending).toBe(false);
  const current = await openPrompt('/repo/slow');
  expect(button('Trust and open').disabled).toBe(false);

  await act(async () => finishSave(assessment('/repo/slow', true)));
  expect(getOpenCodeTrustSnapshot()).not.toBeNull();
  await act(async () => button('Not this time').click());
  expect(await current.pending).toBe(false);
});
