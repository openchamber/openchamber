import React, { act } from 'react';
import { expect, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';

import type { GuestMarkEntry } from '@/lib/guests/marks';
import type { InstalledGuest } from '@/lib/guests/types';

class EventSourceFixture {
  static CLOSED = 2;
  static instances: EventSourceFixture[] = [];
  readyState = 1;
  onmessage: ((event: { data: string }) => void) | null = null;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(readonly url: string) { EventSourceFixture.instances.push(this); }
  close() { this.readyState = EventSourceFixture.CLOSED; }
  emit(type: string, properties: Record<string, string> = {}) {
    this.onmessage?.({ data: JSON.stringify({ type, properties }) });
  }
}

const guest = (id: string, overrides: Partial<InstalledGuest> = {}): InstalledGuest => ({
  id,
  name: id,
  icon: 'window',
  source: 'path',
  marks: true,
  capabilities: { requested: ['service', 'marks'], granted: ['service', 'marks'] },
  ...overrides,
});

const mark = (text: string): GuestMarkEntry => ({
  guestId: 'ci',
  target: { sessionId: 'ses_1' },
  mark: { icon: 'check', tone: 'success', text },
});

const pathOf = (input: string | URL | Request): string => {
  const address = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  return new URL(address, 'http://marks-sync.test').pathname;
};

const installWindow = () => {
  const dom = new Window({ url: 'http://marks-sync.test' });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  for (const [name, value] of Object.entries({
    window: dom, document: dom.document, navigator: dom.navigator, localStorage: dom.localStorage,
    Element: dom.Element, HTMLElement: dom.HTMLElement, Node: dom.Node, Event: dom.Event, CustomEvent: dom.CustomEvent,
    EventSource: EventSourceFixture, IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  EventSourceFixture.instances = [];
  const restore = () => {
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  };
  return { dom, restore };
};

// Real mounted hook, event module, loader and stores; only the browser stream and the server's answer are fixtures.
test('reads the marks when an extension may show them, on each announced change and on a reconnect, and never otherwise', async () => {
  const { dom, restore } = installWindow();
  let served: GuestMarkEntry[] = [mark('Checks passed')];
  let reads = 0;
  const fetch = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    // The stores this hook reads start requests of their own when they load; those stay unanswered here.
    if (pathOf(input) !== '/api/guests/marks') return new Promise<Response>(() => undefined);
    reads += 1;
    return Response.json({ marks: served });
  });
  const { createRoot } = await import('react-dom/client');
  const { getRuntimeKey } = await import('@/lib/runtime-switch');
  const { useGuestsStore } = await import('@/lib/guests/store');
  const { useGuestMarksStore } = await import('@/lib/guests/marks-store');
  const { useGuestMarksSync } = await import('./useGuestMarksSync');
  const root = createRoot(document.body.appendChild(document.createElement('div')));
  function Probe() {
    useGuestMarksSync();
    return null;
  }
  const catalog = (guests: InstalledGuest[]) => act(async () => { useGuestsStore.getState().replaceCatalog(guests, getRuntimeKey()); });
  const shown = () => [...useGuestMarksStore.getState().bySession.values()].flat().map((entry) => entry.text);
  try {
    useGuestsStore.getState().resetForRuntimeSwitch(getRuntimeKey());
    await act(async () => root.render(<Probe />));
    expect(EventSourceFixture.instances).toHaveLength(1);
    const source = EventSourceFixture.instances[0];

    // No extension shows marks: the server is not asked, whatever it announces.
    await catalog([guest('plain', { marks: undefined, capabilities: { requested: [], granted: [] } }), guest('paused', { enabled: false })]);
    await act(async () => source.emit('openchamber:guest-marks-changed'));
    await act(async () => source.emit('openchamber:event-stream-ready'));
    expect(reads).toBe(0);

    // The first extension that may show marks starts the reads.
    await catalog([guest('ci')]);
    expect(reads).toBe(1);
    expect(shown()).toEqual(['Checks passed']);

    // A catalog change that leaves the showing set alone reads nothing.
    await catalog([guest('ci', { name: 'CI Watch' })]);
    expect(reads).toBe(1);

    // A service set a mark: the list is read again.
    served = [mark('Checks failed')];
    await act(async () => source.emit('openchamber:guest-marks-changed'));
    expect(reads).toBe(2);
    expect(shown()).toEqual(['Checks failed']);

    // A reconnect reads again too; an unrelated event does not.
    await act(async () => source.emit('openchamber:guests-changed'));
    expect(reads).toBe(2);
    served = [mark('Checks passed')];
    await act(async () => source.emit('openchamber:event-stream-ready'));
    expect(reads).toBe(3);
    expect(shown()).toEqual(['Checks passed']);

    // Paused: its mark is gone with the catalog change, and the server is left alone again.
    await catalog([guest('ci', { enabled: false })]);
    expect(shown()).toEqual([]);
    await act(async () => source.emit('openchamber:guest-marks-changed'));
    expect(reads).toBe(3);
  } finally {
    await act(async () => root.unmount());
    fetch.mockRestore();
    useGuestsStore.getState().resetForRuntimeSwitch(getRuntimeKey());
    useGuestMarksStore.getState().resetForRuntimeSwitch(getRuntimeKey());
    restore();
    await dom.happyDOM.close();
  }
});

test('follows the marks of each online machine that has some, and asks an older one or one out of reach for nothing', async () => {
  const { dom, restore } = installWindow();
  const STUDIO = 'f0f00f5875a1';
  const ATTIC = 'a1a1a1a1a1a1';
  const OLDER = 'b2b2b2b2b2b2';
  const catalogs = new Map([[STUDIO, [guest('ci')]], [ATTIC, [guest('ci')]], [OLDER, [guest('ci', { marks: undefined })]]]);
  const served = new Map([[STUDIO, [mark('Studio passed')]], [ATTIC, [mark('Attic passed')]]]);
  const failing = new Set<string>();
  const reads: string[] = [];
  const fetch = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const [, nodeId, marks] = /^\/api\/openchamber\/nodes\/([0-9a-f]{12})\/guests(\/marks)?$/.exec(pathOf(input)) ?? [];
    if (!nodeId) return new Promise<Response>(() => undefined);
    if (!marks) return Response.json({ guests: catalogs.get(nodeId) });
    reads.push(nodeId);
    return failing.has(nodeId) ? Response.json({ error: {} }, { status: 502 }) : Response.json({ marks: served.get(nodeId) ?? [] });
  });
  const { createRoot } = await import('react-dom/client');
  const { getRuntimeKey } = await import('@/lib/runtime-switch');
  const { useNodesStore, parseNodeMarks } = await import('@/lib/locations/nodes-store');
  const { useGuestsStore } = await import('@/lib/guests/store');
  const { useGuestMarksStore } = await import('@/lib/guests/marks-store');
  const { useGuestMarksSync } = await import('./useGuestMarksSync');
  const root = createRoot(document.body.appendChild(document.createElement('div')));
  function Probe() {
    useGuestMarksSync();
    return null;
  }
  const settle = async () => {
    for (let turn = 0; turn < 50; turn += 1) await Promise.resolve();
  };
  const machines = (reach: Record<string, string>) => act(async () => {
    useNodesStore.getState().applyMarks(parseNodeMarks(Object.entries(reach).map(([id, state]) => ({ id, name: id.slice(0, 2), state: 'complete', reach: state }))) ?? []);
    await settle();
  });
  const shown = () => [...useGuestMarksStore.getState().bySession].flatMap(([key, marks]) => marks.map((entry) => `${key} ${entry.guestName} ${entry.text}`)).sort();
  const studio = (text: string) => `["${STUDIO}","ses_1"] ci · f0 ${text}`;
  const attic = (text: string) => `["${ATTIC}","ses_1"] ci · a1 ${text}`;
  try {
    useGuestsStore.getState().resetForRuntimeSwitch(getRuntimeKey());
    useGuestMarksStore.getState().resetForRuntimeSwitch(getRuntimeKey());
    await act(async () => root.render(<Probe />));
    const source = EventSourceFixture.instances[0];
    const emit = (type: string, nodeId: string) => act(async () => { source.emit(type, { nodeId }); await settle(); });

    await machines({ [STUDIO]: 'online', [ATTIC]: 'online', [OLDER]: 'online' });
    expect(shown()).toEqual([attic('Attic passed'), studio('Studio passed')]);
    expect(reads.sort()).toEqual([ATTIC, STUDIO]);

    // A change on one machine reads that machine alone; an older one is never asked, whatever arrives in its name.
    reads.length = 0;
    served.set(STUDIO, [mark('Studio failed')]);
    await emit('openchamber:node-guest-marks-changed', STUDIO);
    await emit('openchamber:node-guest-marks-changed', OLDER);
    expect(reads).toEqual([STUDIO]);
    expect(shown()).toEqual([attic('Attic passed'), studio('Studio failed')]);

    // A failed read keeps what is shown; an empty list clears it.
    failing.add(STUDIO);
    await emit('openchamber:node-guest-marks-changed', STUDIO);
    expect(shown()).toEqual([attic('Attic passed'), studio('Studio failed')]);
    failing.clear();
    served.set(STUDIO, []);
    await emit('openchamber:node-guest-marks-changed', STUDIO);
    expect(shown()).toEqual([attic('Attic passed')]);

    // Paused, then with its approval taken back: gone with the machine's own list.
    served.set(STUDIO, [mark('Studio passed')]);
    await emit('openchamber:node-guest-marks-changed', STUDIO);
    const turnedOff: Partial<InstalledGuest>[] = [{ enabled: false }, { capabilities: { requested: ['service', 'marks'], granted: ['service'] } }];
    for (const off of turnedOff) {
      catalogs.set(STUDIO, [guest('ci', off)]);
      await emit('openchamber:node-guests-changed', STUDIO);
      expect(shown()).toEqual([attic('Attic passed')]);
      catalogs.set(STUDIO, [guest('ci')]);
      await emit('openchamber:node-guests-changed', STUDIO);
      expect(shown()).toEqual([attic('Attic passed'), studio('Studio passed')]);
    }

    // Out of reach: its marks go, nothing asks it, and they are read again when it is back.
    reads.length = 0;
    await machines({ [STUDIO]: 'unreachable', [ATTIC]: 'online', [OLDER]: 'online' });
    expect(shown()).toEqual([attic('Attic passed')]);
    await emit('openchamber:node-guest-marks-changed', STUDIO);
    expect(reads).toEqual([]);
    served.set(STUDIO, [mark('Studio back')]);
    await machines({ [STUDIO]: 'online', [ATTIC]: 'online', [OLDER]: 'online' });
    expect(shown()).toEqual([attic('Attic passed'), studio('Studio back')]);

    // Unpaired: nothing of it is left.
    await machines({ [ATTIC]: 'online' });
    expect(shown()).toEqual([attic('Attic passed')]);
  } finally {
    await act(async () => root.unmount());
    fetch.mockRestore();
    useNodesStore.getState().resetForRuntimeSwitch();
    useGuestMarksStore.getState().resetForRuntimeSwitch(getRuntimeKey());
    restore();
    await dom.happyDOM.close();
  }
});
