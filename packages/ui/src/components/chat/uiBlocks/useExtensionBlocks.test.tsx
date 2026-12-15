import React, { act } from 'react';
import { expect, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';

const NODE = 'a1b2c3d4e5f6';
const desk = (entry: string, enabled = true) => ({
  id: 'desk', name: 'Desk', icon: 'apps', enabled, capabilities: { requested: [], granted: [] },
  blocks: [{ name: 'DeskChart', description: 'A chart', args: ['title'], entry }],
});

class EventSourceFixture {
  static CLOSED = 2;
  static last: EventSourceFixture | null = null;
  readyState = 1;
  onmessage: ((event: { data: string }) => void) | null = null;
  constructor(readonly url: string) { EventSourceFixture.last = this; }
  close() { this.readyState = EventSourceFixture.CLOSED; }
}

// Real hooks and stores; only the browser's stream and the machine's answer are fixtures.
test('a chat draws the blocks of the computer its session runs on', async () => {
  const dom = new Window({ url: 'http://machine.test' });
  for (const [name, value] of Object.entries({
    window: dom, document: dom.document, navigator: dom.navigator, localStorage: dom.localStorage,
    Element: dom.Element, HTMLElement: dom.HTMLElement, Node: dom.Node, Event: dom.Event, CustomEvent: dom.CustomEvent,
    EventSource: EventSourceFixture, IS_REACT_ACT_ENVIRONMENT: true,
  })) Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  let served = [desk('machine.html')];
  served[0].blocks.push({ name: 'ShopChart', description: 'Shop totals', args: ['title'], entry: 'totals.html' });
  let status = 200;
  spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const address = input instanceof Request ? input.url : input;
    if (new URL(address, 'http://machine.test').pathname !== `/api/openchamber/nodes/${NODE}/guests`) return new Promise<Response>(() => undefined);
    return Response.json({ guests: served }, { status });
  });
  const { createRoot } = await import('react-dom/client');
  const { applyNodeMarks, parseNodeMarks } = await import('@/lib/locations/nodes-store');
  const { parseGuestCatalogJson } = await import('@/lib/guests/parse');
  const { useGuestsStore } = await import('@/lib/guests/store');
  const { I18nProvider } = await import('@/lib/i18n');
  const { ChatColumnSessionContext } = await import('@/components/chat/chatColumnSession');
  const { extensionBlocksFor, useExtensionBlocks } = await import('./useExtensionBlocks');
  const { useLeadReplyBlocks } = await import('./useLeadReplyBlocks');
  useGuestsStore.setState({ guests: parseGuestCatalogJson(JSON.stringify({ guests: [desk('own.html')] }))?.guests ?? [], status: 'ready' });
  const own = useGuestsStore.getState().guests;
  expect(extensionBlocksFor(own, null).get('DeskChart')?.entry).toBe('own.html');

  const seen: Record<string, string | null> = {};
  function Probe({ chat }: { chat: string }) {
    const { blocks, unread } = useExtensionBlocks();
    const block = blocks.get('DeskChart');
    seen[chat] = unread ?? (block ? `${block.nodeId ?? 'own'} ${block.entry}` : null);
    return null;
  }
  const root = createRoot(document.body.appendChild(document.createElement('div')));
  const chat = (name: string, directory: string) => (
    <ChatColumnSessionContext.Provider key={name} value={{ sessionId: name, directory }}><Probe chat={name} /></ChatColumnSessionContext.Provider>
  );
  const reach = (value: string) => act(async () => {
    applyNodeMarks(parseNodeMarks([{ id: NODE, name: 'Shop', state: 'complete', conflicts: 0, reach: value, projects: [] }]));
  });
  const changed = () => act(async () => EventSourceFixture.last?.onmessage?.({ data: JSON.stringify({ type: 'openchamber:node-guests-changed', properties: { nodeId: NODE } }) }));
  const machineChat = `/nodes/${NODE}/home/shop/app`;
  const alert = '```openui-lang\nroot = Stack([ShopChart("Today")])\n```';
  let projected: string | undefined;
  function Lead() {
    const read = useLeadReplyBlocks(true, machineChat);
    projected = read?.(`Internal note\n${alert}`);
    return null;
  }

  await act(async () => root.render(<I18nProvider>{chat('machine', machineChat)}</I18nProvider>));
  expect(seen.machine).toContain('Loading');
  await act(async () => applyNodeMarks([]));
  expect(seen.machine).toBeNull();

  // VS Code never reads the machine's list, so the block has nothing to wait for.
  Object.assign(dom, { __VSCODE_CONFIG__: { panelType: 'chat' } });
  try {
    expect(extensionBlocksFor(own, null).size).toBe(0);
    await reach('online');
    await act(async () => root.render(<I18nProvider>{chat('machine', machineChat)}</I18nProvider>));
    expect(seen.machine).toBeNull();
  } finally {
    Reflect.deleteProperty(dom, '__VSCODE_CONFIG__');
  }

  await reach('unreachable');
  await act(async () => root.render(<I18nProvider>{chat('own', '/Users/me/app')}{chat('machine', machineChat)}</I18nProvider>));
  expect(seen.own).toBe('own own.html');
  expect(seen.machine).toContain('Shop');

  // Online, yet its list cannot be read: no answer is not an empty list.
  status = 502;
  await reach('online');
  expect(seen.machine).toContain('failed to load');
  status = 200;
  await act(async () => root.render(<Lead />));
  await changed();
  expect(projected).toBe(alert);
  await act(async () => root.render(<I18nProvider>{chat('own', '/Users/me/app')}{chat('machine', machineChat)}</I18nProvider>));
  expect(seen).toEqual({ own: 'own own.html', machine: `${NODE} machine.html` });

  // The machine can't be asked for a while: what its chat already drew stays.
  status = 502;
  await changed();
  await reach('unreachable');
  expect(seen.machine).toBe(`${NODE} machine.html`);
  await act(async () => applyNodeMarks([]));
  expect(seen).toEqual({ own: 'own own.html', machine: null });

  // It pauses the extension, then removes it: this computer's extension of the same name does not step in.
  status = 200;
  served = [desk('machine.html', false)];
  await reach('online');
  expect(seen).toEqual({ own: 'own own.html', machine: null });
  served = [];
  await changed();
  expect(seen).toEqual({ own: 'own own.html', machine: null });
  await act(async () => root.unmount());
});
