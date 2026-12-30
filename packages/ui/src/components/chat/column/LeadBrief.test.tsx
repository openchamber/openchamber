import { afterEach, beforeEach, expect, jest, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { OpenCode } from '@opencode/client';
import { I18nProvider } from '@/lib/i18n';
import { SyncProvider } from '@/sync/sync-context';
import { loadMarkdownRendererModule } from '@/components/chat/markdownRendererLoader';

import { LeadBrief } from './LeadBrief';

const LEAD = 'ses_lead';
const MACHINE = 'a1b2c3d4e5f6';
const MACHINE_LEAD = `/nodes/${MACHINE}/home/me/repo`;
const SPACE = '0f0f0f0f0f0f';
const SPACE_LEAD = `/spaces/${SPACE}/repo`;

class ControlStream {
  static CLOSED = 2;
  static current: ControlStream | undefined;
  readyState = 1;
  onmessage: ((event: { data: string }) => void) | null = null;

  constructor() { ControlStream.current = this; }
  close() { this.readyState = ControlStream.CLOSED; }
  machineConnected(nodeId: string) {
    this.onmessage?.({
      data: JSON.stringify({ type: 'openchamber:node-queue-stream', properties: { nodeId, status: 'connected' } }),
    });
  }
  spaceConnected(spaceId: string) {
    this.onmessage?.({
      data: JSON.stringify({ type: 'openchamber:space-queue-stream', properties: { spaceId, status: 'connected' } }),
    });
  }
}

let win: Window;
let root: Root;
let container: HTMLElement;
let restoreGlobals: () => void;
let request: ReturnType<typeof spyOn<typeof globalThis, 'fetch'>> | null = null;
const sdk = OpenCode.make({ baseUrl: 'http://brief.test', fetch: () => new Promise<Response>(() => undefined) });

beforeEach(() => {
  win = new Window({ url: 'http://localhost' });
  ControlStream.current = undefined;
  const values = {
    window: win, document: win.document, navigator: win.navigator, localStorage: win.localStorage,
    EventSource: ControlStream, MutationObserver: win.MutationObserver, IS_REACT_ACT_ENVIRONMENT: true,
  };
  const previous = Object.keys(values).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  for (const [name, value] of Object.entries(values)) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  restoreGlobals = () => {
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  };
  container = document.createElement('div');
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  request?.mockRestore();
  request = null;
  await win.happyDOM.close();
  restoreGlobals();
});

async function openBrief(directory: string, expectedDirectoryHeader: string | null) {
  await loadMarkdownRendererModule();
  let brief = 'Ship the widget port.';
  const routed: Array<string | null> = [];
  request = spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (new URL(url, 'http://app.test').pathname !== '/api/openchamber/control') return new Response(null, { status: 404 });
    const header = (input instanceof Request ? input.headers : new Headers(init?.headers)).get('x-opencode-directory');
    routed.push(header);
    if (header !== expectedDirectoryHeader) return Response.json({ error: 'This session is not a lead.' }, { status: 409 });
    return Response.json({ sessionId: LEAD, brief });
  });
  await act(async () => root.render(
    <SyncProvider sdk={sdk} directory={directory}>
      <I18nProvider><LeadBrief sessionId={LEAD} directory={directory} /></I18nProvider>
    </SyncProvider>,
  ));
  await expectBrief(brief);
  expect(routed).toEqual([expectedDirectoryHeader]);
  return { routed, setBrief: (text: string) => { brief = text; } };
}

async function expectBrief(text: string) {
  if (!container.textContent?.includes(text)) {
    await new Promise<void>((resolve) => {
      const observer = new MutationObserver(() => {
        if (!container.textContent?.includes(text)) return;
        observer.disconnect();
        resolve();
      });
      observer.observe(container, { childList: true, subtree: true, characterData: true });
    });
  }
  expect(container.textContent).toContain(text);
}

test('the open panel reloads the current file only for its own lead', async () => {
  const { routed, setBrief } = await openBrief('/repo', null);
  const change = (sessionId: string) => ControlStream.current?.onmessage?.({
    data: JSON.stringify({ type: 'openchamber:lead-brief-changed', properties: { sessionId } }),
  });
  setBrief('Check the phone before shipping.');
  jest.useFakeTimers();
  try {
    await act(async () => { change('ses_other'); jest.advanceTimersByTime(200); });
    expect(routed).toHaveLength(1);
    await act(async () => { change(LEAD); jest.advanceTimersByTime(200); });
    expect(routed).toHaveLength(2);
  } finally {
    jest.useRealTimers();
  }
  await expectBrief('Check the phone before shipping.');
  expect(container.textContent).not.toContain('widget');
});

for (const { owner, directory, id, connect, other } of [
  { owner: 'machine', directory: MACHINE_LEAD, id: MACHINE, connect: 'machineConnected', other: 'spaceConnected' },
  { owner: 'space', directory: SPACE_LEAD, id: SPACE, connect: 'spaceConnected', other: 'machineConnected' },
] as const) {
  test(`an open brief recovers a missed update when its ${owner} reconnects the control stream`, async () => {
    const header = encodeURIComponent(directory);
    const { routed, setBrief } = await openBrief(directory, header);
    const stream = ControlStream.current;
    if (!stream) throw new Error('Missing hub control stream');

    setBrief('Ship the port with tests.');
    jest.useFakeTimers();
    try {
      await act(async () => {
        stream[connect]('111111111111');
        stream[other](id);
        jest.advanceTimersByTime(150);
      });
      await act(async () => { jest.advanceTimersByTime(1); });
      expect(routed).toEqual([header]);
      expect(container.textContent).toContain('Ship the widget port.');

      await act(async () => {
        stream[connect](id);
        jest.advanceTimersByTime(150);
      });
      await act(async () => { jest.advanceTimersByTime(1); });
    } finally {
      jest.useRealTimers();
    }
    await expectBrief('Ship the port with tests.');
    expect(routed).toEqual([header, header]);
  });
}

test('a local lead reads its brief without a routing header', async () => {
  await openBrief('/home/me/repo', null);
});
