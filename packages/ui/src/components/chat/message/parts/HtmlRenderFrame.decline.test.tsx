import { afterAll, afterEach, describe, expect, test } from 'bun:test';
import React, { act } from 'react';
import { Window } from 'happy-dom';
import { OpenCode } from '@opencode/client';
import { z } from 'zod';

import type { JsonValue, ToolPart } from '@/lib/opencode/model';
import type { RenderedPageAsk } from '@/lib/opencode/tools';

const sentAnswerSchema = z.object({
  sessionId: z.string(),
  callId: z.string(),
  declined: z.literal(true).optional(),
  summary: z.string().optional(),
  data: z.json().optional(),
  notDrawn: z.array(z.string()).optional(),
});
type SentAnswer = z.infer<typeof sentAnswerSchema>;
const answers: SentAnswer[] = [];
let holdAnswer: Promise<void> | null = null;
let refusedAnswer: { error: string; status: number } | null = null;

const realFetch = globalThis.fetch;
globalThis.fetch = async (request, init) => {
  const url = new URL(request instanceof Request ? request.url : String(request), 'http://localhost/');
  if (url.pathname === '/api/openchamber/render/answer') {
    const incoming = request instanceof Request ? request : new Request(url, init);
    const body = sentAnswerSchema.parse(JSON.parse(await incoming.text()));
    answers.push(body);
    await holdAnswer;
    if (refusedAnswer) return Response.json({ error: refusedAnswer.error }, { status: refusedAnswer.status });
    return Response.json({ answered: !body.declined });
  }
  if (url.pathname === '/api/location') {
    return Response.json({ directory: '/repo', project: { directory: '/repo' } });
  }
  return Response.json([]);
};

const browser = new Window({ url: 'http://localhost/' });
browser.document.write('<!doctype html><html><head></head><body></body></html>');
Object.assign(globalThis, {
  window: browser,
  document: browser.document,
  navigator: browser.navigator,
  localStorage: browser.localStorage,
  sessionStorage: browser.sessionStorage,
  Node: browser.Node,
  Element: browser.Element,
  HTMLElement: browser.HTMLElement,
  SVGElement: browser.SVGElement,
  Text: browser.Text,
  Event: browser.Event,
  CustomEvent: browser.CustomEvent,
  MessageEvent: browser.MessageEvent,
  MutationObserver: browser.MutationObserver,
  ResizeObserver: browser.ResizeObserver,
  IntersectionObserver: browser.IntersectionObserver,
  DOMParser: browser.DOMParser,
  getComputedStyle: browser.getComputedStyle.bind(browser),
  requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
  cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
});
Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { configurable: true, value: true });

const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { TooltipProvider } = await import('@/components/ui/tooltip');
const { ThemeSystemContext } = await import('@/contexts/theme-system-context');
const { getDefaultTheme } = await import('@/lib/theme/themes');
const { SyncRuntimeContext } = await import('@/sync/sync-runtime-context');
const { ChildStoreManager } = await import('@/sync/child-store');
const { SessionMessageLoader } = await import('@/sync/session-message-loader');
const { getRuntimeKey } = await import('@/lib/runtime-switch');
const { opencodeClient } = await import('@/lib/opencode/client');
const { useGlobalBlockingRequestsStore } = await import('@/sync/global-blocking-requests');
const { applyLaterPages, laterPagesUpdatedEventSchema, resetLaterPagesForRuntimeSwitch } = await import('@/sync/later-pages');
const { toast } = await import('@/components/ui/toast');
const { useUiBlockComponent } = await import('../../uiBlocks/useUiBlockComponent');
const { ShownPage } = await import('./HtmlRenderFrame');
const { UiPageFrame } = await import('./UiPageFrame');

await useUiBlockComponent.load();

const childStores = new ChildStoreManager();
const runtimeKey = getRuntimeKey();
const runtime = {
  childStores,
  runtimeKey,
  sdk: OpenCode.make({ baseUrl: browser.location.origin, fetch: globalThis.fetch }),
  messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
  currentDirectory: { get: () => '/repo', subscribe: () => () => undefined },
};
// SAFETY: Theme consumers in these components read only `currentTheme`.
const themeSystem = { currentTheme: getDefaultTheme(false) } as React.ContextType<typeof ThemeSystemContext>;

const mount = async (node: React.ReactNode) => {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const wrap = (element: React.ReactNode) => (
    <I18nProvider>
      <ThemeSystemContext.Provider value={themeSystem}>
        <TooltipProvider>
          <SyncRuntimeContext.Provider value={runtime}>
            {element}
          </SyncRuntimeContext.Provider>
        </TooltipProvider>
      </ThemeSystemContext.Provider>
    </I18nProvider>
  );
  await act(async () => root.render(wrap(node)));
  return {
    container,
    rerender: (next: React.ReactNode) => act(async () => root.render(wrap(next))),
    unmount: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
};

const htmlPart = (callID: string, html: string): ToolPart => ({
  id: `part-${callID}`,
  sessionID: 'ses-1',
  messageID: 'msg-1',
  type: 'tool',
  tool: 'openchamber_render',
  callID,
  state: { status: 'running', input: { action: 'render.page', parameters: { html, title: 'Decision', awaitAnswer: true } }, time: { start: 0 } },
});

const uiPart = (callID: string): ToolPart => ({
  id: `part-${callID}`,
  sessionID: 'ses-1',
  messageID: 'msg-1',
  type: 'tool',
  tool: 'openchamber_render',
  callID,
  state: { status: 'running', input: {}, time: { start: 0 } },
});

const seedWaitingCall = (callID: string) => {
  useGlobalBlockingRequestsStore.setState({
    bySession: new Map([['ses-1', { directory: '/repo', permissions: [], forms: [], pages: [{ id: callID, sessionID: 'ses-1', title: 'Decision' }] }]]),
  });
};

const buttonByText = (label: string) => [...document.querySelectorAll('button')].find((button) => button.textContent?.trim() === label);
const clickButton = async (label: string) => {
  const button = buttonByText(label);
  if (!button) throw new Error(`Expected button "${label}"`);
  await act(async () => button.click());
};
const setTextarea = async (textarea: HTMLTextAreaElement, value: string) => {
  // SAFETY: React attaches controlled onChange props under this key in happy-dom.
  const handlers = Object.entries(textarea).find(([key]) => key.startsWith('__reactProps'))?.[1] as { onChange: (event: { target: { value: string } }) => void };
  await act(async () => handlers.onChange({ target: { value } }));
};

type FrameInboundMessage =
  | { type: 'openchamber:html-render:decline' }
  | { type: 'openchamber:html-render:decline-placed'; placed: boolean };

type FrameOutboundMessage = { type?: string; waiting?: boolean; answer?: JsonValue; withdrawn?: boolean };

const postFromFrame = async (frame: HTMLIFrameElement, data: FrameInboundMessage) => {
  await act(async () => {
    const event = new MessageEvent('message', { data });
    Object.defineProperty(event, 'source', { value: frame.contentWindow });
    window.dispatchEvent(event);
  });
};

afterEach(() => {
  answers.length = 0;
  holdAnswer = null;
  refusedAnswer = null;
  resetLaterPagesForRuntimeSwitch();
  useGlobalBlockingRequestsStore.setState({ bySession: new Map() });
});

afterAll(() => {
  runtime.messageLoader.dispose();
  childStores.disposeAll();
  browser.happyDOM.abort();
  globalThis.fetch = realFetch;
});

describe('waiting HTML page decline protection and note-only controls', () => {
  test('places Answer with the note only ahead of Decline and confirms before discarding a typed note', async () => {
    seedWaitingCall('call-html-1');
    const view = await mount(<ShownPage part={htmlPart('call-html-1', '<p>Pick one</p>')} />);
    try {
      const frame = view.container.querySelector('iframe');
      if (!frame) throw new Error('Expected iframe');
      await postFromFrame(frame, { type: 'openchamber:html-render:decline-placed', placed: false });

      await clickButton('Add a note');
      const controls = [...view.container.querySelectorAll('button')]
        .map((button) => button.textContent?.trim())
        .filter((label) => label === 'Answer with the note only' || label === 'Decline');
      expect(controls).toEqual(['Answer with the note only', 'Decline']);
      expect(buttonByText('Answer with the note only')?.disabled).toBe(true);

      const textarea = view.container.querySelector('textarea');
      if (!textarea) throw new Error('Expected note textarea');
      await setTextarea(textarea, 'Wait until Friday');

      await clickButton('Decline');
      expect(answers).toEqual([]);
      expect(document.querySelector('[data-slot="dialog-title"]')?.textContent).toBe('Discard note and decline?');

      await clickButton('Cancel');
      expect(answers).toEqual([]);
      expect(view.container.querySelector('textarea')?.value).toBe('Wait until Friday');

      await clickButton('Decline');
      await clickButton('Discard and decline');
      expect(answers).toEqual([{ sessionId: 'ses-1', callId: 'call-html-1', declined: true }]);
    } finally {
      await view.unmount();
    }
  });

  test('declines immediately without confirmation when the note is empty or whitespace', async () => {
    seedWaitingCall('call-html-empty');
    const view = await mount(<ShownPage part={htmlPart('call-html-empty', '<p>Pick one</p>')} />);
    try {
      const frame = view.container.querySelector('iframe');
      if (!frame) throw new Error('Expected iframe');
      await postFromFrame(frame, { type: 'openchamber:html-render:decline-placed', placed: false });
      await clickButton('Add a note');
      const textarea = view.container.querySelector('textarea');
      if (!textarea) throw new Error('Expected note textarea');
      await setTextarea(textarea, '   ');

      await clickButton('Decline');
      expect(document.querySelector('[data-slot="dialog-title"]')).toBeNull();
      expect(answers).toEqual([{ sessionId: 'ses-1', callId: 'call-html-empty', declined: true }]);
    } finally {
      await view.unmount();
    }
  });

  test('protects in-frame Decline and re-posts waiting answer-state on cancel so the iframe button re-enables', async () => {
    seedWaitingCall('call-html-inframe');
    const view = await mount(<ShownPage part={htmlPart('call-html-inframe', '<button class="oc-button">Send</button>')} />);
    try {
      const frame = view.container.querySelector('iframe');
      if (!frame) throw new Error('Expected iframe');
      const posted: FrameOutboundMessage[] = [];
      const fakeFrameWindow = { postMessage: (message: FrameOutboundMessage) => { posted.push(message); } };
      Object.defineProperty(frame, 'contentWindow', { value: fakeFrameWindow, configurable: true });
      await postFromFrame(frame, { type: 'openchamber:html-render:decline-placed', placed: true });

      await clickButton('Add a note');
      const textarea = view.container.querySelector('textarea');
      if (!textarea) throw new Error('Expected note textarea');
      await setTextarea(textarea, 'Keep option B');

      posted.length = 0;
      await postFromFrame(frame, { type: 'openchamber:html-render:decline' });
      expect(answers).toEqual([]);
      expect(document.querySelector('[data-slot="dialog-title"]')?.textContent).toBe('Discard note and decline?');

      await clickButton('Cancel');
      expect(answers).toEqual([]);
      expect(posted.some((entry) => entry.type === 'openchamber:html-render:answer-state' && entry.waiting === true && entry.answer === null)).toBe(true);

      await postFromFrame(frame, { type: 'openchamber:html-render:decline' });
      await clickButton('Discard and decline');
      expect(answers).toEqual([{ sessionId: 'ses-1', callId: 'call-html-inframe', declined: true }]);
    } finally {
      await view.unmount();
    }
  });
});

const renderUntil = async (settled: () => boolean) => {
  while (!settled()) await act(async () => {});
};

const heldAnswer = () => {
  let resolve = () => {};
  holdAnswer = new Promise<void>((done) => { resolve = done; });
  return async (settled: () => boolean) => {
    resolve();
    await renderUntil(settled);
  };
};

describe('feedback stays in the control that was pressed', () => {
  const mountWithNote = async (callID: string) => {
    seedWaitingCall(callID);
    const view = await mount(<ShownPage part={htmlPart(callID, '<p>Pick one</p>')} />);
    const frame = view.container.querySelector('iframe');
    if (!frame) throw new Error('Expected iframe');
    await postFromFrame(frame, { type: 'openchamber:html-render:decline-placed', placed: false });
    await clickButton('Add a note');
    const textarea = view.container.querySelector('textarea');
    if (!textarea) throw new Error('Expected note textarea');
    return { view, textarea };
  };
  const busyButtons = () => [...document.querySelectorAll('button[aria-busy="true"]')].map((button) => button.textContent?.trim());

  test('Decline shows its own progress, then the outcome takes the row of the buttons', async () => {
    const { view } = await mountWithNote('call-html-busy');
    try {
      const release = heldAnswer();
      await clickButton('Decline');
      expect(busyButtons()).toEqual(['Decline']);
      expect(buttonByText('Answer with the note only')?.disabled).toBe(true);
      await release(() => buttonByText('Decline') === undefined);
      expect(view.container.querySelectorAll('[data-html-render-status]')).toHaveLength(1);
      expect(view.container.querySelector('[data-html-render-status="declined"]')).not.toBeNull();
      expect(view.container.querySelector('textarea')?.disabled).toBe(true);
    } finally {
      await view.unmount();
    }
  });

  test('a Decline that fails gives both buttons and the note back', async () => {
    const { view, textarea } = await mountWithNote('call-html-refused');
    try {
      refusedAnswer = { error: 'offline', status: 503 };
      await clickButton('Decline');
      await renderUntil(() => busyButtons().length === 0);
      expect(busyButtons()).toEqual([]);
      expect(buttonByText('Decline')?.disabled).toBe(false);
      await setTextarea(textarea, 'Later');
      expect(buttonByText('Answer with the note only')?.disabled).toBe(false);
    } finally {
      await view.unmount();
    }
  });

  test('the note-only button shows its own progress, and Decline waits without one', async () => {
    const { view, textarea } = await mountWithNote('call-html-note');
    try {
      await setTextarea(textarea, 'Wait until Friday');
      const release = heldAnswer();
      await clickButton('Answer with the note only');
      expect(busyButtons()).toEqual(['Answer with the note only']);
      expect(buttonByText('Decline')?.disabled).toBe(true);
      await release(() => view.container.querySelector('[data-html-render-status]')?.textContent?.includes('Wait until Friday') === true);
      expect(view.container.querySelector('textarea')?.value).toBe('Wait until Friday');
    } finally {
      await view.unmount();
    }
  });

  test('a UI page puts the outcome where its Decline was', async () => {
    const view = await mount(<UiPageFrame part={uiPart('call-ui-busy')} source={'root = Stack([scope])\nscope = Choice("scope", ["API", "UI"], "Scope")'} ask={{ kind: 'waiting' }} />);
    try {
      const release = heldAnswer();
      await clickButton('Decline');
      expect(busyButtons()).toEqual(['Decline']);
      await release(() => buttonByText('Decline') === undefined);
      expect(buttonByText('Send')?.disabled).toBe(true);
      expect(view.container.querySelectorAll('[data-html-render-status="declined"]')).toHaveLength(1);
    } finally {
      await view.unmount();
    }
  });

  test('a UI page that cannot be drawn still says what became of it', async () => {
    const view = await mount(<UiPageFrame part={uiPart('call-ui-broken')} source="root = Nothing(" ask={{ kind: 'waiting' }} />);
    try {
      await view.rerender(<UiPageFrame part={uiPart('call-ui-broken')} source="root = Nothing(" ask={{ kind: 'not-drawn' }} />);
      expect(view.container.querySelectorAll('[data-html-render-status="not-drawn"]')).toHaveLength(1);
    } finally {
      await view.unmount();
    }
  });
});

describe('later pages withdrawn while open', () => {
  const reason = '<b>Settled in chat</b>';
  const setStatus = (callID: string, withdrawn: boolean) => {
    const { properties } = laterPagesUpdatedEventSchema.parse({
      type: 'openchamber:render-later.updated',
      properties: {
        revision: withdrawn ? 2 : 1,
        sessionID: 'ses-1',
        pages: [{
          sessionID: 'ses-1', callID,
          ...(withdrawn ? { status: 'declined', withdrawalReason: reason } : { status: 'open' }),
        }],
      },
    });
    return act(async () => applyLaterPages(properties.revision, properties.sessionID, properties.pages));
  };
  const laterPart = (callID: string, fields: { html: string } | { ui: string }): ToolPart => ({
    ...uiPart(callID),
    state: {
      status: 'completed',
      input: { action: 'render.page', parameters: { ...fields, title: 'Decision', answerLater: true } },
      output: '',
      metadata: { openchamber: { ok: true } },
      time: { start: 0, end: 1 },
    },
  });

  test('removes a draft note and closes the HTML iframe, with the reason as text', async () => {
    const callID = 'withdraw-html';
    await setStatus(callID, false);
    const view = await mount(<ShownPage part={laterPart(callID, { html: '<button class="oc-button">Send</button>' })} />);
    try {
      const frame = view.container.querySelector('iframe');
      if (!frame) throw new Error('Expected iframe');
      const posted: FrameOutboundMessage[] = [];
      Object.defineProperty(frame, 'contentWindow', { value: { postMessage: (message: FrameOutboundMessage) => { posted.push(message); } }, configurable: true });
      await clickButton('Add a note');
      const textarea = view.container.querySelector('textarea');
      if (!textarea) throw new Error('Expected note textarea');
      await setTextarea(textarea, 'Unsent note');
      expect(buttonByText('Answer with the note only')?.disabled).toBe(false);

      await setStatus(callID, true);
      expect(view.container.querySelector('textarea')).toBeNull();
      expect(buttonByText('Answer with the note only')).toBeUndefined();
      expect(posted.find((entry) => entry.withdrawn)).toEqual({ type: 'openchamber:html-render:answer-state', waiting: false, answer: null, withdrawn: true });
      const status = view.container.querySelector('[data-html-render-status="withdrawn"]');
      expect(status?.textContent).toBe(`The agent withdrew this question: ${reason}`);
      expect(status?.querySelector('b')).toBeNull();
      expect(answers).toEqual([]);
    } finally {
      await view.unmount();
    }
  });

  test('removes UI form controls and reports the existing error for an answer already on its way', async () => {
    const callID = 'withdraw-ui';
    const closedMessage = 'This page is no longer waiting for an answer';
    await setStatus(callID, false);
    const view = await mount(<ShownPage part={laterPart(callID, { ui: 'root = Stack([scope, note])\nscope = Choice("scope", ["Minimal", "Full"], "Which fix?")\nnote = Input("why")' })} />);
    try {
      await renderUntil(() => view.container.textContent.includes('Which fix?'));
      await clickButton('Add a note');
      const textarea = view.container.querySelector('textarea');
      if (!textarea) throw new Error('Expected note textarea');
      await setTextarea(textarea, 'Unsent note');
      const release = heldAnswer();
      await clickButton('Send');
      await renderUntil(() => answers.length === 1);
      await setStatus(callID, true);
      refusedAnswer = { error: closedMessage, status: 404 };
      await release(() => toast.getHistory().some((entry) => 'description' in entry && entry.description === closedMessage));

      expect(view.container.querySelector('input, textarea')).toBeNull();
      expect(buttonByText('Send')).toBeUndefined();
      expect(buttonByText('Decline')).toBeUndefined();
      expect(view.container.textContent).toContain('Which fix?');
      expect(view.container.textContent).not.toContain('Minimal');
      expect(view.container.querySelector('[data-html-render-status="withdrawn"]')?.textContent).toBe(`The agent withdrew this question: ${reason}`);
    } finally {
      await view.unmount();
    }
  });
});

describe('waiting UI page decline protection', () => {
  const WAITING: RenderedPageAsk = { kind: 'waiting' };
  const LATER: RenderedPageAsk = { kind: 'waiting', later: true };
  const buttonsSource = 'root = Stack([q, Row([a, b])])\nq = Text("Which fix?")\na = Button("Minimal", "primary", "minimal")\nb = Button("Full", "secondary", "full")';
  const choiceSource = 'root = Stack([scope])\nscope = Choice("scope", ["API", "UI"], "Scope")';

  test('confirms before discarding a typed form note and preserves it on Cancel', async () => {
    const view = await mount(<UiPageFrame part={uiPart('call-ui-1')} source={buttonsSource} ask={WAITING} />);
    try {
      await clickButton('Add a note');
      const textarea = view.container.querySelector('textarea');
      if (!textarea) throw new Error('Expected note textarea');
      await setTextarea(textarea, 'Ask the author first');

      await clickButton('Decline');
      expect(answers).toEqual([]);
      expect(document.querySelector('[data-slot="dialog-title"]')?.textContent).toBe('Discard note and decline?');

      await clickButton('Cancel');
      expect(answers).toEqual([]);
      expect(view.container.querySelector('textarea')?.value).toBe('Ask the author first');

      await clickButton('Decline');
      await clickButton('Discard and decline');
      expect(answers).toEqual([{ sessionId: 'ses-1', callId: 'call-ui-1', declined: true }]);
    } finally {
      await view.unmount();
    }
  });

  test('protects a per-Choice note on Decline including answerLater pages', async () => {
    const view = await mount(<UiPageFrame part={uiPart('call-ui-choice')} source={choiceSource} ask={LATER} />);
    try {
      const toggle = view.container.querySelector<HTMLButtonElement>('button[aria-label="Add a note to Scope"]');
      if (!toggle) throw new Error('Expected Choice note toggle');
      await act(async () => toggle.click());
      const textarea = view.container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Note on Scope"]');
      if (!textarea) throw new Error('Expected Choice note textarea');
      await setTextarea(textarea, 'Public routes only');

      await clickButton('Decline');
      expect(answers).toEqual([]);
      expect(document.querySelector('[data-slot="dialog-title"]')?.textContent).toBe('Discard note and decline?');

      await clickButton('Discard and decline');
      expect(answers).toEqual([{ sessionId: 'ses-1', callId: 'call-ui-choice', declined: true }]);
    } finally {
      await view.unmount();
    }
  });

  test('does not fire a stale decline if the page stops waiting while confirmation is open', async () => {
    const part = uiPart('call-ui-settled');
    const view = await mount(<UiPageFrame part={part} source={buttonsSource} ask={WAITING} />);
    try {
      await clickButton('Add a note');
      const textarea = view.container.querySelector('textarea');
      if (!textarea) throw new Error('Expected note textarea');
      await setTextarea(textarea, 'Draft note');

      await clickButton('Decline');
      expect(document.querySelector('[data-slot="dialog-title"]')?.textContent).toBe('Discard note and decline?');

      await view.rerender(<UiPageFrame part={part} source={buttonsSource} ask={{ kind: 'answered', summary: 'Minimal', data: { button: 'Minimal', values: {} } }} />);
      await clickButton('Discard and decline');
      expect(answers).toEqual([]);
    } finally {
      await view.unmount();
    }
  });
});
