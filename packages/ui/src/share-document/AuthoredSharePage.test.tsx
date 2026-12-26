import { afterAll, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';

import type { JsonValue } from '@/lib/opencode/model';

// A message's text loads the app's markdown renderer, whose stores read the directory from the server.
const realFetch = globalThis.fetch;
globalThis.fetch = async (request) => {
  const url = new URL(request instanceof Request ? request.url : String(request), 'http://localhost/');
  return Response.json(url.pathname === '/api/location' ? { directory: '/repo', project: { directory: '/repo' } } : []);
};
const browser = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, { window: browser, document: browser.document, navigator: browser.navigator, localStorage: browser.localStorage, HTMLElement: browser.HTMLElement,
  HTMLTextAreaElement: browser.HTMLTextAreaElement, Event: browser.Event, CustomEvent: browser.CustomEvent, InputEvent: browser.InputEvent, MouseEvent: browser.MouseEvent,
  Element: browser.Element, Node: browser.Node, ResizeObserver: browser.ResizeObserver, requestAnimationFrame: browser.requestAnimationFrame,
  cancelAnimationFrame: browser.cancelAnimationFrame, getComputedStyle: browser.getComputedStyle.bind(browser) });
Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { configurable: true, value: true });

const { createRoot } = await import('react-dom/client');
const { MessageSharePage, PlanSharePage } = await import('./AuthoredSharePage');
const { messageAnswer, planAnswer } = await import('./authoredAnswers');
const { I18nProvider } = await import('@/lib/i18n');
const { useUIStore } = await import('@/stores/useUIStore');

const host = document.createElement('div');
document.body.append(host);
const root = createRoot(host);
afterAll(async () => { await act(() => root.unmount()); browser.happyDOM.abort(); globalThis.fetch = realFetch; });

const sent: Array<{ data: JsonValue; summary: string }> = [];
const send = async (data: JsonValue, summary: string) => { sent.push({ data, summary }); };

const button = (label: string) => {
  const found = [...host.querySelectorAll('button')].find((candidate) => candidate.textContent?.includes(label));
  if (!found) throw new Error(`no ${label} button`);
  return found;
};

const type = async (text: string) => {
  const field = host.querySelector('textarea');
  if (!field) throw new Error('no field');
  await act(async () => {
    Object.getOwnPropertyDescriptor(browser.HTMLTextAreaElement.prototype, 'value')?.set?.call(field, text);
    field.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));
  });
};

describe('a shared message', () => {
  test('answers { reply } with the reply as its summary, and nothing for an empty reply', () => {
    expect(messageAnswer('  Sushi, at noon \n')).toEqual({ data: { reply: 'Sushi, at noon' }, summary: 'Sushi, at noon' });
    expect(messageAnswer(' \n ')).toBeNull();
  });
});

test('a reply and a plan comment are corrected by the keyboard on a phone only', async () => {
  const wasMobile = useUIStore.getState().isMobile;
  const setMobile = (isMobile: boolean) => act(async () => useUIStore.setState({ isMobile }));
  const keyboards = () => [...host.querySelectorAll('textarea')].map((field) => (
    ['autocorrect', 'autocapitalize', 'spellcheck'].map((name) => field.getAttribute(name))
  ));
  try {
    await setMobile(false);
    await act(async () => root.render(
      <I18nProvider>
        <MessageSharePage title="Lunch" text="Pizza?" sent={null} send={send} />
        <PlanSharePage title="Plan" steps={[{ id: 's1', title: 'Drop the cache', detail: null }]} sent={null} send={send} />
      </I18nProvider>,
    ));
    await act(async () => button('Add a comment').click());
    expect(keyboards()).toEqual([['off', 'off', 'false'], ['off', 'off', 'false']]);
    await setMobile(true);
    expect(keyboards()).toEqual([['on', 'sentences', 'false'], ['on', 'sentences', 'false']]);
  } finally {
    await setMobile(wasMobile);
  }
});

const text = { none: 'none', one: (step: number, excerpt: string) => `${step}: ${excerpt}`, many: (count: number, numbers: string, excerpt: string) => `${count} on ${numbers}: ${excerpt}` };

describe('a shared plan', () => {
  const steps = [
    { id: 's1', title: 'Move the index to disk', detail: null },
    { id: 's2', title: 'Drop the cache', detail: null },
    { id: 'db', title: 'Migrate', detail: null },
  ];

  test('sends only the commented steps, by id, in one answer', async () => {
    sent.length = 0;
    await act(async () => root.render(<I18nProvider><PlanSharePage key="p1" title="Plan" steps={steps} sent={null} send={send} /></I18nProvider>));
    const toggles = [...host.querySelectorAll('button')].filter((candidate) => candidate.textContent?.includes('Add a comment'));
    expect(toggles).toHaveLength(3);
    expect(() => button('Send feedback')).toThrow();
    await act(async () => toggles[2]?.click());
    await type('Not before Friday');
    expect(() => button('Plan looks good')).toThrow();
    await act(async () => button('Send feedback').click());
    expect(sent).toEqual([{ data: { comments: [{ stepId: 'db', text: 'Not before Friday' }] }, summary: 'Comment on step 3: Not before Friday' }]);
  });

  test('without comments it still sends, saying so', () => {
    expect(planAnswer(steps, { s1: '  ', s2: '' }, text)).toEqual({ data: { comments: [] }, summary: 'none' });
  });

  test('sending with no comments is the plan approved as it is', async () => {
    sent.length = 0;
    await act(async () => root.render(<I18nProvider><PlanSharePage key="p2" title="Plan" steps={steps} sent={null} send={send} /></I18nProvider>));
    await act(async () => button('Plan looks good').click());
    expect(sent).toEqual([{ data: { comments: [] }, summary: 'Plan looks good' }]);
  });

  test('a long answer keeps every comment in full and a bounded summary', () => {
    const long = 'word '.repeat(1_000);
    const answer = planAnswer(steps, { s1: long, db: 'Friday' }, text);
    expect(answer.data.comments).toEqual([{ stepId: 's1', text: long.trim() }, { stepId: 'db', text: 'Friday' }]);
    expect(answer.summary.startsWith('2 on 1, 3: word word')).toBe(true);
    expect(answer.summary.endsWith('…')).toBe(true);
    expect(answer.summary.length).toBeLessThan(500);
    const message = messageAnswer(long);
    expect(message?.data.reply).toBe(long.trim());
    expect(Array.from(message?.summary ?? '')).toHaveLength(200);
  });
});
