import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { OpenCode } from '@opencode/client';
import type { AssistantMessage, Session, UserMessage } from '@/lib/opencode/model';
import { useUIStore } from '@/stores/useUIStore';
import { I18nProvider } from '@/lib/i18n';
import { SyncProvider } from '@/sync/sync-context';
import { getSyncChildStores } from '@/sync/sync-refs';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { getSyncPerformanceDiagnostics, resetSyncPerformanceDiagnostics, setSyncPerformanceDiagnosticsEnabled } from '@/sync/performance-diagnostics';
let WorkStatusTelemetrySection: typeof import('./WorkStatusTelemetrySection').WorkStatusTelemetrySection;

const directory = '/repo';
const sessionId = 'session-1';
const user: UserMessage = { id: 'user-1', sessionID: sessionId, role: 'user', time: { created: 1000 } };
const session: Session = {
  id: sessionId, projectID: 'project', directory, title: 'test', cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 0, updated: 1 },
};
let tokenReads = 0;
const assistant: AssistantMessage = {
  id: 'assistant-final', sessionID: sessionId, role: 'assistant',
  agent: 'build', providerID: 'test', modelID: 'test',
  time: { created: 2000, completed: 7000 }, cost: 0.01,
  get tokens() { tokenReads += 1; return { input: 100, output: 20, reasoning: 10, cache: { read: 40, write: 0 } }; },
};
// The same turn at no cost, its token getter kept. The folded heading shows
// time plus cost for a paid turn and speed plus time for a free one, so tests
// about the heading's speed run on the free turn.
const freeAssistant: AssistantMessage = {
  id: 'assistant-final', sessionID: sessionId, role: 'assistant',
  agent: 'build', providerID: 'test', modelID: 'test',
  time: { created: 2000, completed: 7000 }, cost: 0,
  get tokens() { tokenReads += 1; return { input: 100, output: 20, reasoning: 10, cache: { read: 40, write: 0 } }; },
};

const DOM_GLOBAL_NAMES = ['window', 'document', 'navigator', 'Node', 'Element', 'HTMLElement', 'HTMLIFrameElement', 'localStorage', 'getComputedStyle', 'ResizeObserver', 'requestAnimationFrame', 'cancelAnimationFrame', 'IS_REACT_ACT_ENVIRONMENT'] as const;
const installDom = () => {
  const win = new Window({ url: 'http://localhost' });
  const previous = DOM_GLOBAL_NAMES.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  const values = { window: win, document: win.document, navigator: win.navigator, Node: win.Node, Element: win.Element,
    HTMLElement: win.HTMLElement, HTMLIFrameElement: win.HTMLIFrameElement, localStorage: win.localStorage,
    getComputedStyle: win.getComputedStyle.bind(win), ResizeObserver: win.ResizeObserver,
    requestAnimationFrame: win.requestAnimationFrame.bind(win), cancelAnimationFrame: win.cancelAnimationFrame.bind(win), IS_REACT_ACT_ENVIRONMENT: true };
  for (const name of DOM_GLOBAL_NAMES) Object.defineProperty(globalThis, name, { value: values[name], configurable: true, writable: true });
  const container = document.createElement('div');
  document.body.appendChild(container);
  return { container, restore: () => {
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
    void win.happyDOM.close();
  } };
};

describe('mounted turn telemetry with live sync stores', () => {
  let root: Root;
  let dom: ReturnType<typeof installDom>;
  let messageRequests = 0;
  // Keep bootstrap pending so each test controls real store publications. No
  // hook/module replacements: subscription and materialization paths are real.
  const sdk = OpenCode.make({ baseUrl: 'http://telemetry.test', fetch: (request) => {
    const url = new URL(request instanceof Request ? request.url : request.toString());
    if (/\/session\/[^/]+\/message$/.test(url.pathname)) messageRequests += 1;
    return new Promise<Response>(() => undefined);
  } });
  const render = async (visible = true, selectedDirectory = directory, selectedSession = sessionId) => {
    await act(async () => root.render(
      <SyncProvider sdk={sdk} directory={selectedDirectory}>
        <I18nProvider>{visible ? <WorkStatusTelemetrySection sessionId={selectedSession} directory={selectedDirectory} /> : null}</I18nProvider>
      </SyncProvider>,
    ));
  };
  const store = (dir = directory) => {
    const result = getSyncChildStores().getChild(dir);
    if (!result) throw new Error('Expected mounted directory store');
    return result;
  };

  beforeEach(async () => {
    dom = installDom();
    useGlobalSessionsStore.getState().applySnapshot([], []);
    ({ WorkStatusTelemetrySection } = await import('./WorkStatusTelemetrySection'));
    root = createRoot(dom.container);
    tokenReads = 0;
    messageRequests = 0;
    setSyncPerformanceDiagnosticsEnabled(true);
    // Most cases follow a user who opened the section; it starts folded (see below).
    useUIStore.setState({ workStatusExpandedSections: { telemetry: true }, workStatusHiddenSections: ['telemetry'], workStatusHiddenSectionsExplicit: false });
    await render();
    await act(async () => store().setState({ session: [session], message: { [sessionId]: [user, assistant] }, part: { [assistant.id]: [] }, session_status: {} }));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    useGlobalSessionsStore.getState().applySnapshot([], []);
    setSyncPerformanceDiagnosticsEnabled(false);
    dom.restore();
  });

  test('waits for authority, then shows actual token values even when idle is omitted from the snapshot', async () => {
    expect(dom.container.textContent).toContain('Turn stats');
    expect(dom.container.textContent).not.toContain('Whole turn');
    await act(async () => store().setState({ sessionStatusReady: true }));
    expect(dom.container.textContent).toContain('~6 tok/s');
    expect(dom.container.textContent).toContain('Elapsed6.0s');
    expect(dom.container.textContent).toContain('100 ↑ · 30 ↓');
    const heading = dom.container.querySelector('[data-work-status-heading]');
    if (!heading) throw new Error('Expected section heading');
    // No response speed without text parts; elapsed time and cost still show.
    expect(heading.textContent).toBe('Turn stats6.0s · $0.01');
    // The heading carries only its fold chevron; metric rows carry no icons.
    expect(heading.querySelectorAll('svg').length).toBe(1);
    expect(dom.container.querySelectorAll('svg').length).toBe(1);
    expect(tokenReads > 0).toBe(true);
    expect(messageRequests).toBe(0);
  });

  test('archived sessions still show completed turn stats when status is invalidated', async () => {
    await act(async () => {
      useGlobalSessionsStore.getState().applySnapshot([], [{ ...session, time: { ...session.time, archived: 123 } }]);
      store().setState({ session: [], sessionStatusReady: false, sessionStatusInvalidated: { [sessionId]: true } });
    });
    expect(dom.container.textContent).toContain('~6 tok/s');
    expect(dom.container.textContent).toContain('100 ↑ · 30 ↓');
  });

  test('a pre-archive snapshot cannot enable turn stats after status invalidation', async () => {
    await act(async () => store().setState({ sessionStatusReady: true }));
    expect(dom.container.textContent).toContain('~6 tok/s');
    await act(async () => store().setState({ sessionStatusInvalidated: { [sessionId]: true } }));
    expect(dom.container.textContent).not.toContain('~6 tok/s');
    tokenReads = 0;
    await act(async () => store().setState({ part: { [assistant.id]: [] } }));
    expect(tokenReads).toBe(0);
    await act(async () => store().setState({ sessionStatusInvalidated: {} }));
    expect(dom.container.textContent).toContain('~6 tok/s');
  });

  test('starts folded with time and cost in its heading, and keeps the user\'s choice', async () => {
    await render(false);
    await act(async () => {
      useUIStore.setState({ workStatusExpandedSections: {} });
      store().setState({ sessionStatusReady: true, part: { [assistant.id]: [
        { id: 'text', type: 'text', sessionID: sessionId, messageID: assistant.id, text: 'Final reply', time: { start: 3000, end: 5000 } },
      ] } });
    });
    await render();
    const toggle = () => dom.container.querySelector('button');
    const heading = () => dom.container.querySelector('[data-work-status-heading]');
    expect(toggle()?.getAttribute('aria-expanded')).toBe('false');
    expect(heading()?.textContent).toBe('Turn stats6.0s · $0.01');
    expect(dom.container.textContent).not.toContain('Whole turn');
    await act(async () => toggle()?.click());
    await render(false);
    await render();
    expect(toggle()?.getAttribute('aria-expanded')).toBe('true');
    expect(dom.container.textContent).toContain('Whole turn');
  });

  test('an initially collapsed section shows response speed once status is authoritative', async () => {
    await render(false);
    await act(async () => {
      useUIStore.getState().setWorkStatusSectionExpanded('telemetry', false);
      store().setState({ message: { [sessionId]: [user, freeAssistant] }, part: { [assistant.id]: [
        { id: 'text', type: 'text', sessionID: sessionId, messageID: assistant.id, text: 'Final reply', time: { start: 3000, end: 5000 } },
      ] } });
    });
    await render();
    expect(dom.container.querySelector('[data-work-status-heading]')?.textContent).toBe('Turn stats');
    await act(async () => store().setState({ sessionStatusReady: true }));
    expect(dom.container.querySelector('button')?.getAttribute('aria-expanded')).toBe('false');
    expect(dom.container.querySelector('[data-work-status-heading]')?.textContent).toBe('Turn stats~10 tok/s · 6.0s');
    expect(dom.container.textContent).not.toContain('Response');
    expect(dom.container.textContent).not.toContain('Whole turn');
    expect(messageRequests).toBe(0);
  });

  test('a turn completed while collapsed publishes its speed without opening the section', async () => {
    const completed: AssistantMessage = { ...assistant, cost: 0,
      get tokens() { tokenReads += 1; return { input: 100, output: 40, reasoning: 10, cache: { read: 40, write: 0 } }; },
    };
    await act(async () => {
      useUIStore.getState().setWorkStatusSectionExpanded('telemetry', false);
      store().setState({ session_status: { [sessionId]: { type: 'busy' } } });
    });
    tokenReads = 0;
    await act(async () => store().setState({
      message: { [sessionId]: [user, completed] },
      part: { [assistant.id]: [
        { id: 'text', type: 'text', sessionID: sessionId, messageID: assistant.id, text: 'Final reply', time: { start: 3000, end: 5000 } },
      ] },
    }));
    expect(tokenReads).toBe(0);
    expect(dom.container.querySelector('[data-work-status-heading]')?.textContent).toBe('Turn stats');
    await act(async () => store().setState({ session_status: { [sessionId]: { type: 'idle' } } }));
    expect(dom.container.querySelector('button')?.getAttribute('aria-expanded')).toBe('false');
    expect(dom.container.querySelector('[data-work-status-heading]')?.textContent).toBe('Turn stats~20 tok/s · 6.0s');
    expect(dom.container.textContent).not.toContain('Whole turn');
    expect(messageRequests).toBe(0);
  });

  test('collapsed remount retains the response headline and reopening reads fresh data', async () => {
    await act(async () => store().setState({ session_status: { [sessionId]: { type: 'idle' } }, message: { [sessionId]: [user, freeAssistant] }, part: { [assistant.id]: [
      { id: 'text', type: 'text', sessionID: sessionId, messageID: assistant.id, text: 'Final reply', time: { start: 3000, end: 5000 } },
    ] } }));
    const button = dom.container.querySelector('button');
    if (!button) throw new Error('Expected collapse button');
    await act(async () => button.click());
    await render(false);
    await render();
    expect(dom.container.querySelector('button')?.getAttribute('aria-expanded')).toBe('false');
    expect(dom.container.querySelector('[data-work-status-heading]')?.textContent).toBe('Turn stats~10 tok/s · 6.0s');
    expect(dom.container.textContent).not.toContain('Whole turn');
    const reopen = dom.container.querySelector('button');
    if (!reopen) throw new Error('Expected reopen button');
    await act(async () => reopen.click());
    expect(dom.container.textContent).toContain('~6 tok/s');
  });

  test('busy and retry updates do not notify records subscribers or aggregate tokens, expanded or collapsed', async () => {
    await act(async () => store().setState({ session_status: { [sessionId]: { type: 'idle' } } }));
    // Positive control: on idle, part replacement reaches the subscriber and calculator.
    tokenReads = 0;
    resetSyncPerformanceDiagnostics();
    await act(async () => store().setState({ part: { [assistant.id]: [] } }));
    expect(tokenReads > 0).toBe(true);
    expect((getSyncPerformanceDiagnostics()?.sessionMessageChangeCallbacks ?? 0) > 0).toBe(true);

    for (const expanded of [true, false]) {
      for (const mode of ['busy', 'retry'] as const) {
        await act(async () => {
          store().setState({ session_status: { [sessionId]: mode === 'retry'
            ? { type: 'retry', attempt: 1, message: 'retry', next: 0 }
            : { type: 'busy' } } });
          useUIStore.getState().setWorkStatusSectionExpanded('telemetry', expanded);
        });
        resetSyncPerformanceDiagnostics();
        tokenReads = 0;
        for (let i = 0; i < 100; i += 1) {
          await act(async () => store().setState({ part: { [assistant.id]: [{ id: 'text', sessionID: sessionId,
            messageID: assistant.id, type: 'text', text: String(i), time: { start: 2500 } }] } }));
        }
        expect(tokenReads).toBe(0);
        expect(getSyncPerformanceDiagnostics()?.sessionMessageChangeCallbacks).toBe(0);
        if (!expanded) expect(dom.container.textContent).toBe('Turn statsPrevious turn · 6.0s · $0.01');
        else expect(dom.container.textContent).toContain('~6 tok/s');
      }
    }
  });

  test('busy and retry mounts recover only the previous complete turn, including drawer reopen', async () => {
    const prompt: UserMessage = { ...user, id: 'user-2', time: { created: 8000 } };
    const step: AssistantMessage = { ...assistant, id: 'current-step', time: { created: 9000, completed: 10000 } };
    const streaming: AssistantMessage = { ...assistant, id: 'streaming', time: { created: 11000 } };
    for (const mode of ['busy', 'retry'] as const) {
      await render(false);
      await act(async () => store().setState({
        message: { [sessionId]: [user, assistant, prompt, step, streaming] },
        session_status: { [sessionId]: mode === 'busy' ? { type: 'busy' } : { type: 'retry', attempt: 1, message: 'retry', next: 0 } },
      }));
      for (let reopen = 0; reopen < 2; reopen += 1) {
        await render();
        expect(dom.container.querySelector('[data-work-status-heading]')?.textContent).toBe('Turn statsPrevious turn · 6.0s · $0.01');
        expect(dom.container.textContent).toContain('Elapsed6.0s');
        tokenReads = 0;
        resetSyncPerformanceDiagnostics();
        for (let i = 0; i < 100; i += 1) {
          await act(async () => store().setState({ part: { [streaming.id]: [{
            id: 'streaming-text', sessionID: sessionId, messageID: streaming.id, type: 'text', text: String(i),
          }] } }));
        }
        expect(tokenReads).toBe(0);
        expect(getSyncPerformanceDiagnostics()?.sessionMessageChangeCallbacks).toBe(0);
        expect(messageRequests).toBe(0);
        await render(false);
      }
    }
  });

  test('a turn that starts before the messages load shows the previous turn once they arrive, then ignores streaming', async () => {
    const prompt: UserMessage = { ...user, id: 'user-2', time: { created: 8000 } };
    const streaming: AssistantMessage = { ...assistant, id: 'streaming', time: { created: 9000 } };
    const heading = () => dom.container.querySelector('[data-work-status-heading]')?.textContent;
    await render(false);
    await act(async () => store().setState({ message: {}, session_status: { [sessionId]: { type: 'busy' } } }));
    await render();
    expect(heading()).toBe('Turn stats');
    await act(async () => store().setState({ message: { [sessionId]: [prompt] } }));
    expect(heading()).toBe('Turn stats');
    await act(async () => store().setState({ message: { [sessionId]: [user, assistant, prompt, streaming] } }));
    expect(heading()).toBe('Turn statsPrevious turn · 6.0s · $0.01');
    tokenReads = 0;
    for (let i = 0; i < 20; i += 1) {
      await act(async () => store().setState({ part: { [streaming.id]: [{
        id: 'streaming-text', sessionID: sessionId, messageID: streaming.id, type: 'text', text: String(i),
      }] } }));
    }
    expect(tokenReads).toBe(0);
    expect(messageRequests).toBe(0);
  });

  test('active mounts never substitute incomplete, missing or reverted history', async () => {
    const prompt: UserMessage = { ...user, id: 'user-2' };
    for (const messages of [[], [assistant, prompt], [user, { ...assistant, time: { created: 2000 } }, prompt]]) {
      await render(false);
      await act(async () => store().setState({ message: { [sessionId]: messages }, session_status: { [sessionId]: { type: 'busy' } } }));
      await render();
      expect(dom.container.textContent).toBe('Turn stats');
    }
    await render(false);
    await act(async () => store().setState({ message: { [sessionId]: [user, assistant, prompt] }, session: [{ ...session, revert: { messageID: user.id } }] }));
    await render();
    expect(dom.container.textContent).toBe('Turn stats');
    expect(messageRequests).toBe(0);
  });

  test('a new prompt keeps the finished turn on screen, labelled as the previous turn, until its reply completes', async () => {
    const reply = { id: 'text', type: 'text', sessionID: sessionId, messageID: assistant.id, text: 'Final reply', time: { start: 3000, end: 5000 } } as const;
    await act(async () => store().setState({ session_status: { [sessionId]: { type: 'idle' } }, message: { [sessionId]: [user, freeAssistant] }, part: { [assistant.id]: [reply] } }));
    const heading = () => dom.container.querySelector('[data-work-status-heading]')?.textContent;
    expect(heading()).toBe('Turn stats~10 tok/s · 6.0s');
    // The prompt lands while the session still reports idle.
    const prompt: UserMessage = { id: 'user-2', sessionID: sessionId, role: 'user', time: { created: 8000 } };
    await act(async () => store().setState({ message: { [sessionId]: [user, freeAssistant, prompt] } }));
    expect(heading()).toBe('Turn statsPrevious turn · ~10 tok/s · 6.0s');
    expect(dom.container.textContent).toContain('Elapsed6.0s');
    await act(async () => store().setState({ session_status: { [sessionId]: { type: 'busy' } } }));
    expect(heading()).toBe('Turn statsPrevious turn · ~10 tok/s · 6.0s');
    expect(dom.container.textContent).toContain('Elapsed6.0s');
    const next: AssistantMessage = { ...assistant, id: 'assistant-next', time: { created: 9000, completed: 11000 } };
    await act(async () => store().setState({
      message: { [sessionId]: [user, freeAssistant, prompt, next] },
      part: { [assistant.id]: [reply], [next.id]: [] },
      session_status: { [sessionId]: { type: 'idle' } },
    }));
    expect(heading()).toBe('Turn stats3.0s · $0.01');
    expect(dom.container.textContent).toContain('Elapsed3.0s');
  });

  test('collapsed headlines follow corrections and clear on revert, empty history and scope changes', async () => {
    await act(async () => {
      useUIStore.getState().setWorkStatusSectionExpanded('telemetry', false);
      store().setState({ sessionStatusReady: true, message: { [sessionId]: [user, freeAssistant] }, part: { [assistant.id]: [
        { id: 'text', type: 'text', sessionID: sessionId, messageID: assistant.id, text: 'Final reply', time: { start: 3000, end: 5000 } },
      ] } });
    });
    expect(dom.container.querySelector('[data-work-status-heading]')?.textContent).toBe('Turn stats~10 tok/s · 6.0s');
    await act(async () => store().setState({ part: { [assistant.id]: [
      { id: 'text', type: 'text', sessionID: sessionId, messageID: assistant.id, text: 'Final reply', time: { start: 3000, end: 4000 } },
    ] } }));
    expect(dom.container.querySelector('[data-work-status-heading]')?.textContent).toBe('Turn stats~20 tok/s · 6.0s');
    await act(async () => store().setState({ session: [{ ...session, revert: { messageID: user.id } }] }));
    expect(dom.container.querySelector('[data-work-status-heading]')?.textContent).toBe('Turn stats');
    await act(async () => store().setState({ session: [session] }));
    expect(dom.container.querySelector('[data-work-status-heading]')?.textContent).toBe('Turn stats~20 tok/s · 6.0s');
    await render(true, '/another-repo');
    expect(dom.container.querySelector('[data-work-status-heading]')?.textContent).toBe('Turn stats');
    await render();
    expect(dom.container.querySelector('[data-work-status-heading]')?.textContent).toBe('Turn stats~20 tok/s · 6.0s');
    await act(async () => store().setState({ message: {} }));
    expect(dom.container.querySelector('[data-work-status-heading]')?.textContent).toBe('Turn stats');
    expect(messageRequests).toBe(0);
  });

  test('session and directory changes cannot retain another scope, including equal IDs', async () => {
    await act(async () => store().setState({ session_status: { [sessionId]: { type: 'idle' } } }));
    expect(dom.container.textContent).toContain('~6 tok/s');
    await render(true, directory, 'another-session');
    expect(dom.container.textContent).not.toContain('~6 tok/s');
    await render(true, '/another-repo');
    await act(async () => store('/another-repo').setState({ session_status: { [sessionId]: { type: 'busy' } } }));
    expect(dom.container.textContent).not.toContain('~6 tok/s');
    await render(true, directory);
    expect(dom.container.textContent).toContain('~6 tok/s');
  });

  test('same-ID corrections, partial history and reverts replace rather than cache stale stats', async () => {
    await act(async () => store().setState({ session_status: { [sessionId]: { type: 'idle' } }, message: { [sessionId]: [assistant] } }));
    expect(dom.container.textContent).not.toContain('Whole turn');
    await act(async () => store().setState({ message: { [sessionId]: [user, assistant] } }));
    expect(dom.container.textContent).toContain('~6 tok/s');
    const corrected: AssistantMessage = { ...assistant, tokens: { input: 100, output: 90, reasoning: 10, cache: { read: 40, write: 0 } } };
    await act(async () => store().setState({ message: { [sessionId]: [user, corrected] } }));
    expect(dom.container.textContent).toContain('~20 tok/s');
    await act(async () => store().setState({ session: [{ ...session, revert: { messageID: user.id } }] }));
    expect(dom.container.textContent).not.toContain('~20 tok/s');
    await act(async () => store().setState({ session: [session] }));
    expect(dom.container.textContent).toContain('~20 tok/s');
    await act(async () => store().setState({ message: {} }));
    expect(dom.container.textContent).not.toContain('~20 tok/s');
  });

  test('runtime identity changes discard retained results even with equal directory and session IDs', async () => {
    await act(async () => store().setState({ session_status: { [sessionId]: { type: 'idle' } } }));
    await act(async () => store().setState({ session_status: { [sessionId]: { type: 'busy' } } }));
    expect(dom.container.textContent).toContain('~6 tok/s');
    Object.defineProperty(window, '__OPENCHAMBER_API_BASE_URL__', { value: 'https://second-runtime.test', configurable: true });
    await render();
    expect(dom.container.textContent).not.toContain('~6 tok/s');
  });

  test('the heading\'s speed is response speed only, never whole-turn speed as a fallback', async () => {
    await act(async () => store().setState({ sessionStatusReady: true, message: { [sessionId]: [user, freeAssistant] }, part: { [assistant.id]: [
      { id: 'text', type: 'text', sessionID: sessionId, messageID: assistant.id, text: 'Final reply', time: { start: 3000, end: 5000 } },
    ] } }));
    expect(dom.container.querySelector('[data-work-status-heading]')?.textContent).toBe('Turn stats~10 tok/s · 6.0s');
    expect(dom.container.textContent).toContain('Response~10 tok/s');
    expect(dom.container.textContent).toContain('Whole turn~6 tok/s');
    await act(async () => store().setState({ part: { [assistant.id]: [] } }));
    expect(dom.container.querySelector('[data-work-status-heading]')?.textContent).toBe('Turn stats6.0s');
    expect(dom.container.textContent).not.toContain('Response');
    expect(dom.container.textContent).toContain('Whole turn~6 tok/s');
  });

  test('the folded heading carries two figures: time and cost for a paid turn, speed and time for a free one', async () => {
    await act(async () => {
      useUIStore.getState().setWorkStatusSectionExpanded('telemetry', false);
      store().setState({ sessionStatusReady: true, part: { [assistant.id]: [
        { id: 'text', type: 'text', sessionID: sessionId, messageID: assistant.id, text: 'Final reply', time: { start: 3000, end: 5000 } },
      ] } });
    });
    const heading = () => dom.container.querySelector('[data-work-status-heading]')?.textContent;
    expect(heading()).toBe('Turn stats6.0s · $0.01');
    await act(async () => store().setState({ message: { [sessionId]: [user, freeAssistant] } }));
    expect(heading()).toBe('Turn stats~10 tok/s · 6.0s');
  });

  test('every metric has a full-row focus target and hover waits 300ms', async () => {
    const earlier = { ...assistant, id: 'earlier', time: { created: 1100, completed: 1900 } };
    await act(async () => store().setState({ sessionStatusReady: true,
      message: { [sessionId]: [user, earlier, assistant] }, part: {
        earlier: [{ id: 'earlier-text', type: 'text', sessionID: sessionId, messageID: earlier.id, text: 'Earlier', time: { start: 1200, end: 1800 } }],
        [assistant.id]: [{ id: 'text', type: 'text', sessionID: sessionId, messageID: assistant.id, text: 'Final reply', time: { start: 3000, end: 5000 } }],
      },
    }));
    const triggers = dom.container.querySelectorAll<HTMLElement>('[data-slot="tooltip-trigger"]');
    expect(triggers.length).toBe(10);
    for (const trigger of triggers) expect(trigger.tabIndex).toBe(0);
    expect(dom.container.querySelectorAll('[title]').length).toBe(0);
    const response = triggers[0];
    await act(async () => {
      response.dispatchEvent(new window.PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
      response.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true }));
      response.dispatchEvent(new window.MouseEvent('mouseenter', { bubbles: true }));
      response.dispatchEvent(new window.MouseEvent('mousemove', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 200));
    });
    expect(document.querySelector('[data-slot="tooltip-content"]')).toBeNull();
    expect(response.hasAttribute('data-popup-open')).toBe(false);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 150)); });
    expect(response.hasAttribute('data-popup-open')).toBe(true);
    expect(document.querySelector('[data-slot="tooltip-content"]')?.textContent).toContain('How fast the final text arrived');
    expect(dom.container.querySelector('[data-slot="tooltip-content"]')).toBeNull();
  });

  test('keyboard focus exposes the cost explanation without adding an icon or native title', async () => {
    await act(async () => store().setState({ sessionStatusReady: true }));
    const triggers = dom.container.querySelectorAll<HTMLElement>('[data-slot="tooltip-trigger"]');
    const cost = triggers[triggers.length - 1];
    await act(async () => cost.focus());
    expect(document.querySelector('[data-slot="tooltip-content"]')?.textContent).toContain('Cost reported by the provider');
    expect(cost.querySelector('svg')).toBeNull();
    expect(cost.hasAttribute('title')).toBe(false);
  });
});
