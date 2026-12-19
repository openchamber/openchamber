import { afterEach, beforeEach, describe, expect, jest, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { OpenCode } from '@opencode/client';
import type { Message, Part } from '@/lib/opencode/model';
import type { State } from '@/sync/types';
import { I18nProvider } from '@/lib/i18n';
import { SyncProvider } from '@/sync/sync-context';
import { getSyncChildStores } from '@/sync/sync-refs';
import { opencodeClient } from '@/lib/opencode/client';
import { useGuestsStore } from '@/lib/guests/store';
import { parseGuestCatalogJson } from '@/lib/guests/parse';
import { peekMessageFocus, settleMessageFocus } from '@/lib/router/messageFocus';
import { resetLaterPagesForRuntimeSwitch, setLaterPagesHostRead } from '@/sync/later-pages';
import { loadProgramCheck } from '../uiBlocks/taggedBlocks';
import { notifyStreamGap, notifyUpstreamGap } from '@/sync/stream-gap';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { registerRuntimeAPIs } from '@/contexts/runtimeAPIRegistry';

let WorkStatusOpenDecisionsSection: typeof import('./WorkStatusOpenDecisionsSection').WorkStatusOpenDecisionsSection;

const directory = '/decisions-test';
const sessionId = 'ses_1';
const program = (name: string, question: string) => `root = Stack([q])\nq = Choice("${name}", ["Yes", "No"], "${question}")`;
const fence = (body: string) => `\`\`\`openui-lang\n${body}\n\`\`\``;

type Item = { info: Message; parts: Part[] };
type TextPart = Extract<Part, { type: 'text' }>;
const textPart = (id: string, text: string, ended: boolean): TextPart => (
  { id: `${id}:text:0`, sessionID: sessionId, messageID: id, type: 'text', text, time: { start: 1, end: ended ? 2 : undefined } }
);
const reply = (id: string, text: string, ended = true, extra: Part[] = []): Item => ({
  info: { id, sessionID: sessionId, role: 'assistant', time: { created: 1, completed: ended ? 2 : undefined }, agent: 'a', providerID: 'p', modelID: 'm' },
  parts: [...extra, textPart(id, text, ended)],
});
const pageCall = (messageId: string, callID: string, title: string): Part => ({
  id: callID, sessionID: sessionId, messageID: messageId, type: 'tool', callID, tool: 'openchamber_render',
  state: { status: 'completed', input: { title, html: '<p>x</p>', answerLater: true }, output: '', metadata: { openchamber: { ok: true } }, time: { start: 1, end: 2 } },
});
const guests = parseGuestCatalogJson(JSON.stringify({ guests: [{
  id: 'desk', name: 'Desk', icon: 'apps', capabilities: { requested: [], granted: [] },
  blocks: [{ name: 'DeskPicker', description: 'Picks', args: ['title'], entry: 'p.html', answers: true }],
}] }))?.guests ?? [];

const commits: string[] = [];
const Probe: React.FC = () => {
  React.useLayoutEffect(() => {
    commits.push(document.body.textContent ?? '');
  });
  return null;
};

describe('the Open decisions section', () => {
  let win: Window;
  let root: Root;
  let container: HTMLElement;
  let restoreGlobals: () => void;
  let fetchSpy: ReturnType<typeof spyOn>;
  let items: Item[];
  let pageReads: number;
  let failPages: boolean;
  let laterPages: () => Promise<Response>;
  const sdk = OpenCode.make({ baseUrl: 'http://decisions.test', fetch: () => new Promise<Response>(() => undefined) });

  const render = async (visible = true, session = sessionId, dir = directory) => {
    await act(async () => root.render(
      <SyncProvider sdk={sdk} directory={dir}>
        <I18nProvider>
          <WorkStatusOpenDecisionsSection sessionId={session} directory={dir} visible={visible} />
          <Probe />
        </I18nProvider>
      </SyncProvider>,
    ));
    await settle();
  };
  const settle = async () => {
    await act(async () => {
      for (let tick = 0; tick < 100; tick += 1) await Promise.resolve();
    });
  };
  const publish = async (patch: Partial<State>, dir = directory) => {
    const store = getSyncChildStores().getChild(dir);
    if (!store) throw new Error('Expected directory store');
    await act(async () => store.setState(patch));
    await settle();
  };
  const text = () => container.textContent ?? '';

  beforeEach(async () => {
    win = new Window({ url: 'http://localhost' });
    const values = {
      window: win, document: win.document, navigator: win.navigator,
      Node: win.Node, Element: win.Element, HTMLElement: win.HTMLElement,
      HTMLButtonElement: win.HTMLButtonElement, localStorage: win.localStorage, sessionStorage: win.sessionStorage,
      getComputedStyle: win.getComputedStyle.bind(win), ResizeObserver: win.ResizeObserver,
      MutationObserver: win.MutationObserver, requestAnimationFrame: win.requestAnimationFrame.bind(win),
      cancelAnimationFrame: win.cancelAnimationFrame.bind(win), IS_REACT_ACT_ENVIRONMENT: true,
    };
    const previous = Object.keys(values).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
    for (const [name, value] of Object.entries(values)) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
    restoreGlobals = () => {
      for (const [name, descriptor] of previous) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else Reflect.deleteProperty(globalThis, name);
      }
    };
    fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const target = String(input instanceof Request ? input.url : input);
      if (target.includes('/api/openchamber/render/later')) return laterPages();
      if (target.includes('/api/session-warming')) return Response.json({ revision: 0, enabled: false, minutes: 60, sessions: [] });
      if (target.includes('/event')) return new Response(new ReadableStream(), { headers: { 'content-type': 'text/event-stream' } });
      return Response.json({ data: [], cursor: {} });
    });
    items = [];
    commits.length = 0;
    pageReads = 0;
    failPages = false;
    laterPages = async () => Response.json({ revision: 1, pages: [] });
    spyOn(opencodeClient, 'getSessionMessages').mockImplementation(async () => {
      pageReads += 1;
      if (failPages) throw new Error('offline');
      return { items: [...items].reverse(), cursor: {} };
    });
    spyOn(opencodeClient, 'getSessionInbox').mockResolvedValue([]);
    spyOn(opencodeClient, 'getSessionMessage').mockRejectedValue(new Error('not found'));
    ({ WorkStatusOpenDecisionsSection } = await import('./WorkStatusOpenDecisionsSection'));
    resetLaterPagesForRuntimeSwitch();
    useGuestsStore.setState({ status: 'ready', guests: [] });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    fetchSpy.mockRestore();
    spyOn(opencodeClient, 'getSessionMessages').mockRestore();
    spyOn(opencodeClient, 'getSessionInbox').mockRestore();
    spyOn(opencodeClient, 'getSessionMessage').mockRestore();
    await win.happyDOM.close();
    restoreGlobals();
  });

  test('lists a reply block and an open page from the server, and a row jumps to its message', async () => {
    items = [reply('msg_1', fence(program('deploy', 'Deploy now?')), true, [pageCall('msg_1', 'call_1', 'Rollout plan')])];
    laterPages = async () => Response.json({ revision: 1, pages: [{ sessionID: sessionId, callID: 'call_1', status: 'open' }] });
    await render();
    expect(text()).toContain('Deploy now?');
    expect(text()).toContain('Rollout plan');
    expect(text()).not.toContain('No open decisions');
    const rows = container.querySelectorAll<HTMLButtonElement>('[data-open-decision-row] button');
    expect(rows).toHaveLength(2);
    const names = Array.from(rows, (row) => document.getElementById(row.getAttribute('aria-labelledby') ?? '')?.textContent);
    expect(names).toEqual(['Rollout plan', 'Deploy now?']);
    await act(async () => rows[0].click());
    const request = peekMessageFocus(sessionId);
    expect(request?.messageId).toBe('msg_1');
    await act(async () => { if (request) settleMessageFocus(request); });
  });

  test('says no open decisions only once every source is known', async () => {
    laterPages = () => new Promise<Response>(() => undefined);
    await render();
    expect(text()).toContain('Open pages are loading');
    expect(text()).not.toContain('No open decisions');
    laterPages = async () => new Response('no', { status: 503 });
    await act(async () => setLaterPagesHostRead('failed'));
    expect(text()).toContain('Could not read the open pages');
    expect(text()).not.toContain('No open decisions');
    await act(async () => { setLaterPagesHostRead('loaded'); });
    expect(text()).toContain('No open decisions');
  });

  test('a failed open-pages read shows Retry; Retry reads again, the rows appear and the failure note goes', async () => {
    items = [reply('msg_1', 'nothing to ask', true, [pageCall('msg_1', 'call_1', 'Rollout plan')])];
    laterPages = async () => new Response('no', { status: 503 });
    await render();
    await act(async () => setLaterPagesHostRead('failed'));
    const retryButtons = () => Array.from(container.querySelectorAll('button')).filter((button) => button.textContent === 'Retry');
    expect(text()).toContain('Could not read the open pages');
    expect(retryButtons()).toHaveLength(1);
    await act(async () => retryButtons()[0].click());
    await settle();
    expect(text()).toContain('Could not read the open pages');
    expect(retryButtons()).toHaveLength(1);
    laterPages = async () => Response.json({ revision: 1, pages: [{ sessionID: sessionId, callID: 'call_1', status: 'open' }] });
    await act(async () => retryButtons()[0].click());
    await settle();
    expect(text()).not.toContain('Could not read the open pages');
    expect(text()).toContain('Rollout plan');
    expect(retryButtons()).toHaveLength(0);
  });

  test('when the messages and the open pages both fail, each Retry button names its own failure', async () => {
    failPages = true;
    laterPages = async () => new Response('no', { status: 503 });
    await render();
    await act(async () => setLaterPagesHostRead('failed'));
    const names = Array.from(container.querySelectorAll('button'))
      .filter((button) => button.textContent === 'Retry')
      .map((button) => button.getAttribute('aria-label'));
    expect(names).toEqual(['Retry: Could not read the messages', 'Retry: Could not read the open pages']);
  });

  test('a read that fails shows the error with Retry, and Retry reads again', async () => {
    failPages = true;
    await render();
    expect(text()).toContain('Could not read the messages');
    expect(text()).not.toContain('No open decisions');
    failPages = false;
    items = [reply('msg_1', fence(program('deploy', 'Deploy now?')))];
    const retry = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Retry');
    await act(async () => retry?.click());
    await settle();
    expect(text()).toContain('Deploy now?');
  });

  test('a text part that ends lists its decision without reading the history again', async () => {
    const open = reply('msg_1', fence(program('deploy', 'Deploy now?')), false);
    const first = textPart('msg_1', fence(program('deploy', 'Deploy now?')), false);
    items = [open];
    await render();
    expect(text()).toContain('Still checking some replies');
    expect(text()).not.toContain('Deploy now?');
    await publish({ message: { [sessionId]: [open.info] }, part: { msg_1: [first] } });
    const reads = pageReads;
    await publish({ part: { msg_1: [{ ...first, text: `${first.text}\n\nmore` }] } });
    await publish({ part: { msg_1: [{ ...first, text: `${first.text}\n\nmore words` }] } });
    expect(text()).not.toContain('Deploy now?');
    await publish({ part: { msg_1: [{ ...first, time: { start: 1, end: 2 } }] } });
    expect(pageReads).toBe(reads);
    expect(text()).toContain('Deploy now?');
    expect(text()).not.toContain('Still checking some replies');
  });

  test('a gap of the host message stream restarts the scan and keeps the known rows meanwhile', async () => {
    items = [reply('msg_1', fence(program('deploy', 'Deploy now?')))];
    await render();
    const reads = pageReads;
    let release!: () => void;
    spyOn(opencodeClient, 'getSessionMessages').mockImplementation(() => new Promise((resolve) => {
      release = () => resolve({ items: [...items].reverse(), cursor: {} });
    }));
    await act(async () => notifyStreamGap(getRuntimeKey()));
    expect(text()).toContain('Deploy now?');
    expect(text()).toContain('Checking again');
    await act(async () => release());
    await settle();
    expect(text()).toContain('Deploy now?');
    expect(text()).not.toContain('Checking again');
    expect(pageReads).toBe(reads);
  });

  test('an upstream gap restarts the scan only for the session\'s own machine', async () => {
    const machine = '/nodes/a1b2c3d4e5f6/project';
    items = [reply('msg_1', fence(program('deploy', 'Deploy now?')))];
    await render(true, sessionId, machine);
    const reads = pageReads;
    await act(async () => { notifyUpstreamGap('space:a1b2c3d4e5f6'); notifyUpstreamGap('node:ffffffffffff'); });
    await settle();
    expect(pageReads).toBe(reads);
    await act(async () => notifyUpstreamGap('node:a1b2c3d4e5f6'));
    await settle();
    expect(pageReads).toBe(reads + 1);
    expect(text()).toContain('Deploy now?');
  });

  test('a tool appended while the first read is held lists the decision', async () => {
    const body = fence(program('deploy', 'Deploy now?'));
    items = [reply('msg_1', body, false)];
    let open!: () => void;
    const gate = new Promise<void>((resolve) => { open = resolve; });
    spyOn(opencodeClient, 'getSessionMessages').mockImplementation(async () => {
      pageReads += 1;
      const snapshot = [...items].reverse();
      await gate;
      return { items: snapshot, cursor: {} };
    });
    await loadProgramCheck();
    jest.useFakeTimers();
    try {
      await render();
      expect(pageReads).toBeGreaterThan(0);
      const running: Part = { id: 'call_x', sessionID: sessionId, messageID: 'msg_1', type: 'tool', callID: 'call_x', tool: 'bash', state: { status: 'running', input: {}, time: { start: 1 } } };
      items = [reply('msg_1', body, true, [running])];
      await publish({ message: { [sessionId]: [items[0].info] }, part: { msg_1: [textPart('msg_1', body, true), running] } });
      expect(text()).not.toContain('Deploy now?');
      await act(async () => open());
      await settle();
      await act(async () => { jest.advanceTimersByTime(300); });
      await settle();
      expect(text()).toContain('Deploy now?');
      expect(text()).not.toContain('Still checking some replies');
    } finally {
      jest.useRealTimers();
    }
  });

  test('closing and reopening the section never commits the old rows first', async () => {
    items = [reply('msg_1', fence(program('deploy', 'Deploy now?')))];
    await render(true);
    expect(text()).toContain('Deploy now?');
    await render(false);
    items = [];
    commits.length = 0;
    await render(true);
    expect(commits.length).toBeGreaterThan(0);
    expect(commits.filter((seen) => seen.includes('Deploy now?'))).toEqual([]);
    expect(text()).toContain('No open decisions');
  });

  test('switching session shows nothing of the previous session in any commit', async () => {
    items = [reply('msg_1', fence(program('deploy', 'Deploy now?')))];
    await render(true, 'ses_1');
    expect(text()).toContain('Deploy now?');
    items = [];
    commits.length = 0;
    await render(true, 'ses_2');
    expect(commits.length).toBeGreaterThan(0);
    expect(commits.filter((seen) => seen.includes('Deploy now?'))).toEqual([]);
    expect(text()).toContain('No open decisions');
  });

  test('an answering extension block waits for the local catalog, is unknown when it failed, and is listed once it loads', async () => {
    items = [reply('msg_1', fence('root = Stack([pick])\npick = DeskPicker("Which way?")'))];
    useGuestsStore.setState({ status: 'loading', guests: [] });
    await render();
    expect(text()).toContain('Still checking some replies');
    await act(async () => useGuestsStore.setState({ status: 'error', guests: [] }));
    expect(text()).toContain('Some replies could not be checked');
    expect(text()).not.toContain('No open decisions');
    await act(async () => useGuestsStore.setState({ status: 'ready', guests }));
    expect(text()).not.toContain('could not be checked');
    expect(text()).toContain('Choices in a reply');
    expect(container.querySelectorAll('[data-open-decision-row] button')).toHaveLength(1);
    await act(async () => useGuestsStore.setState({ failure: { method: 'GET', path: '/api/guests', kind: 'network' } }));
    expect(text()).toContain('Some replies could not be checked');
    expect(container.querySelectorAll('[data-open-decision-row] button')).toHaveLength(0);
  });

  test('in VS Code a reply block is listed and pages are not available here', async () => {
    const unavailable = (): never => { throw new Error('not used'); };
    registerRuntimeAPIs({
      runtime: { platform: 'vscode', isDesktop: false, isVSCode: true },
      get terminal() { return unavailable(); }, get git() { return unavailable(); },
      get files() { return unavailable(); }, get settings() { return unavailable(); },
      get permissions() { return unavailable(); }, get notifications() { return unavailable(); },
      get sourceControl() { return unavailable(); },
    });
    try {
      items = [reply('msg_1', fence(program('deploy', 'Deploy now?')))];
      laterPages = async () => { throw new Error('later pages must not be read in VS Code'); };
      await render();
      expect(text()).toContain('Deploy now?');
      expect(text()).toContain('Pages are not available here');
      expect(text()).not.toContain('No open decisions');
      expect(container.querySelectorAll('[data-open-decision-row] button')).toHaveLength(1);
    } finally {
      registerRuntimeAPIs(null);
    }
  });

  test('nothing is read while the section is not visible', async () => {
    items = [reply('msg_1', fence(program('deploy', 'Deploy now?')))];
    await render(false);
    expect(pageReads).toBe(0);
    await render(true);
    expect(pageReads).toBe(1);
  });
});
