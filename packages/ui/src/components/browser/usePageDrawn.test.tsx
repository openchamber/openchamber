import React, { act } from 'react';
import { expect, jest, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';
import { usePageDrawn } from './usePageDrawn';

test('input runs with a deadline on a drawn stage that the running action can shorten, and a timeout restores it', async () => {
  const dom = new Window();
  const originals = new Map<string, PropertyDescriptor | undefined>();
  for (const [name, value] of Object.entries({ window: dom, document: dom.document, navigator: dom.navigator, HTMLElement: dom.HTMLElement, Node: dom.Node, IS_REACT_ACT_ENVIRONMENT: true })) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  const { createRoot } = await import('react-dom/client');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  let withInput: (<T>(run: (expiresAt: number) => Promise<T>) => Promise<T>) | undefined;
  let drawn = false;
  let reveals = 0;
  let actionDeadline = Infinity;
  const reveal = () => { reveals++; drawn = true; return () => { drawn = false; }; };
  const wait = async () => true;
  function Probe() {
    const stage = React.useRef<HTMLElement | null>(null);
    const page = React.useRef<HTMLElement | null>(null);
    withInput = usePageDrawn(stage, page, reveal, wait, () => actionDeadline);
    return null;
  }
  const input = <T,>(run: (expiresAt: number) => Promise<T>) => {
    if (!withInput) throw new Error('Hook did not mount');
    return withInput(run);
  };
  try {
    await act(async () => root.render(<Probe />));
    const now = spyOn(Date, 'now').mockImplementation(() => 1_000);
    const deadline = await input(async (expiresAt) => { expect(drawn).toBe(true); return expiresAt; })
      .finally(() => now.mockRestore());
    expect(deadline).toBe(13_000);
    expect(reveals).toBe(1);
    expect(drawn).toBe(false);
    jest.useFakeTimers();
    let failure = '';
    const stuck = input(() => new Promise(() => {})).catch((error: Error) => { failure = error.message; });
    for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();
    jest.advanceTimersByTime(11_000);
    for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();
    expect(failure).toBe('');
    expect(drawn).toBe(true);
    jest.advanceTimersByTime(1_000);
    await stuck;
    jest.useRealTimers();
    expect(failure).toContain('did not take the input in time');
    expect(drawn).toBe(false);
    await input(async () => { expect(drawn).toBe(true); });
    expect(reveals).toBe(3);

    // The agent stops waiting at 5_000, before the 12 s the page is given for an input.
    actionDeadline = 5_000;
    const early = spyOn(Date, 'now').mockImplementation(() => 1_000);
    const capped = await input(async (expiresAt) => expiresAt).finally(() => early.mockRestore());
    expect(capped).toBe(5_000);

    // A step that never answers is cut off when the agent stops waiting, not after the 12 s.
    jest.useFakeTimers();
    actionDeadline = Date.now() + 50;
    failure = '';
    const cut = input(() => new Promise(() => {})).catch((error: Error) => { failure = error.message; });
    for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();
    expect(failure).toBe('');
    jest.advanceTimersByTime(50);
    for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();
    expect(failure).toContain('did not take the input in time');
    await cut;
  } finally {
    jest.useRealTimers();
    await act(async () => root.unmount());
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
    dom.happyDOM.abort();
  }
});
