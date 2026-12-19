import React, { act } from 'react';
import { expect, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';

const NODE = 'a1b2c3d4e5f6';

class EventSourceFixture {
  static CLOSED = 2;
  static last: EventSourceFixture | null = null;
  readyState = 1;
  onmessage: ((event: { data: string }) => void) | null = null;
  constructor(readonly url: string) { EventSourceFixture.last = this; }
  close() { this.readyState = EventSourceFixture.CLOSED; }
}

// Real hooks and stores; only the browser's stream and the machine's answers are fixtures.
test('a block page is read once for many blocks, and again after the machine may have changed it', async () => {
  const dom = new Window({ url: 'http://machine.test' });
  for (const [name, value] of Object.entries({
    window: dom, document: dom.document, navigator: dom.navigator, localStorage: dom.localStorage, DOMParser: dom.DOMParser,
    Element: dom.Element, HTMLElement: dom.HTMLElement, Node: dom.Node, Event: dom.Event, CustomEvent: dom.CustomEvent,
    EventSource: EventSourceFixture, IS_REACT_ACT_ENVIRONMENT: true,
  })) Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  let build = 'first build';
  let status = 200;
  let pageReads = 0;
  let pageRead: Promise<string> | null = null;
  spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const address = input instanceof Request ? input.url : input;
    const { pathname } = new URL(address, 'http://machine.test');
    if (pathname.endsWith('/guests')) return Response.json({ guests: [{ id: 'desk', name: 'Desk', icon: 'apps', version: '1.0.0', capabilities: { requested: [], granted: [] } }] }, { status });
    if (!pathname.endsWith('/file')) return new Promise<Response>(() => undefined);
    pageReads += 1;
    const page = new Response(`<html><head></head><body>${build}</body></html>`, { headers: { 'x-openchamber-file-type': 'text/html' } });
    pageRead = page.clone().text();
    return page;
  });
  const { createRoot } = await import('react-dom/client');
  const { applyNodeMarks, parseNodeMarks } = await import('@/lib/locations/nodes-store');
  const { useMachineGuestsWatch } = await import('@/lib/guests/machine-store');
  const { useMachinePage } = await import('./useMachinePage');
  let shown = '';
  function Chat({ children }: { children?: React.ReactNode }) {
    useMachineGuestsWatch(NODE);
    return children;
  }
  function Block() {
    shown = useMachinePage(NODE, 'desk', false, true, 'block.html').html ?? '';
    return null;
  }
  const root = createRoot(document.body.appendChild(document.createElement('div')));
  const draw = async (key: string) => {
    shown = '';
    await act(async () => root.render(<Chat><Block key={key} /></Chat>));
    if (!shown) await act(async () => pageRead);
  };
  const changed = () => act(async () => EventSourceFixture.last?.onmessage?.({ data: JSON.stringify({ type: 'openchamber:node-guests-changed', properties: { nodeId: NODE } }) }));
  applyNodeMarks(parseNodeMarks([{ id: NODE, name: 'Shop', state: 'complete', conflicts: 0, reach: 'online', projects: [] }]));
  await act(async () => root.render(<Chat />));
  await draw('one');
  await draw('two');
  expect([shown.includes('first build'), pageReads]).toEqual([true, 1]);

  // A list that could not be read says nothing about the page.
  status = 502;
  await changed();
  await draw('away');
  expect(pageReads).toBe(1);
  status = 200;

  // A rebuild of the same version after a restart keeps its version and revision; only the list is read again.
  build = 'second build';
  await changed();
  expect(shown).toContain('first build');
  await draw('three');
  expect([shown.includes('second build'), pageReads]).toEqual([true, 2]);
  await act(async () => root.unmount());
});
