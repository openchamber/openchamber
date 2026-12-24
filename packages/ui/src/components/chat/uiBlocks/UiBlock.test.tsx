import { afterAll, afterEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { OpenCode } from '@opencode/client';
import { useConnectionRecoveryStore } from '@/components/connection/connectionRecovery';
import type { AssistantMessage } from '@/lib/opencode/model';

const realFetch = globalThis.fetch;
globalThis.fetch = async (request) => {
  const url = new URL(request instanceof Request ? request.url : String(request), 'http://localhost/');
  if (url.pathname === '/api/location') {
    return Response.json({ directory: '/repo', project: { directory: '/repo' } });
  }
  return Response.json([]);
};
const browser = new Window({ url: 'http://localhost/' });
browser.document.write('<!doctype html><html><head></head><body></body></html>');
Object.assign(globalThis, { window: browser, document: browser.document, navigator: browser.navigator,
  localStorage: browser.localStorage, sessionStorage: browser.sessionStorage, HTMLElement: browser.HTMLElement,
  Element: browser.Element, Node: browser.Node, Text: browser.Text, SVGElement: browser.SVGElement, Event: browser.Event,
  customElements: browser.customElements, MutationObserver: browser.MutationObserver, DOMParser: browser.DOMParser, CustomEvent: browser.CustomEvent,
  ResizeObserver: browser.ResizeObserver, IntersectionObserver: browser.IntersectionObserver,
  KeyboardEvent: browser.KeyboardEvent,
  requestAnimationFrame: browser.requestAnimationFrame, cancelAnimationFrame: browser.cancelAnimationFrame });
Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { configurable: true, value: true });
const { UiBlock } = await import('./UiBlock');
const { STRAY_QUOTE_ERROR } = await import('./strayQuote');
const { onTabStep } = await import('../lib/scroll/timelineScrollIntent');
const { I18nProvider } = await import('@/lib/i18n');
const { ThemeSystemContext } = await import('@/contexts/theme-system-context');
const { getDefaultTheme } = await import('@/lib/theme/themes');
const { loadMarkdownRendererModule } = await import('../markdownRendererLoader');
const { renderMarkdownForExport } = await import('../markdown/renderMarkdownForExport');
const { SyncRuntimeContext } = await import('@/sync/sync-runtime-context');
const { ChildStoreManager } = await import('@/sync/child-store');
const { SessionMessageLoader } = await import('@/sync/session-message-loader');
const { getRuntimeKey } = await import('@/lib/runtime-switch');
const { opencodeClient } = await import('@/lib/opencode/client');
const { useUIStore } = await import('@/stores/useUIStore');
type Answer = Parameters<NonNullable<Extract<React.ComponentProps<typeof UiBlock>['host'], { kind: 'page' }>['submit']>>[0];
type ReplyAnswer = Parameters<NonNullable<Extract<React.ComponentProps<typeof UiBlock>['host'], { kind: 'reply' }>['submit']>>[0];

const host = document.createElement('div');
document.body.append(host);
const root = createRoot(host);
const childStores = new ChildStoreManager();
const runtimeKey = getRuntimeKey();
const runtime = {
  childStores,
  runtimeKey,
  sdk: OpenCode.make({ baseUrl: browser.location.origin, fetch: globalThis.fetch }),
  messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
  currentDirectory: { get: () => '/repo', subscribe: () => () => undefined },
};
afterAll(async () => {
  await act(() => root.unmount());
  runtime.messageLoader.dispose();
  childStores.disposeAll();
  browser.happyDOM.abort();
  globalThis.fetch = realFetch;
});

// SAFETY: UiBlock reads only `currentTheme` from the theme system.
const themeSystem = { currentTheme: getDefaultTheme(false) } as React.ContextType<typeof ThemeSystemContext>;
// A key per draw: a reused instance would keep the previous block's sent state.
let drawn = 0;
const render = (source: string, blockHost: React.ComponentProps<typeof UiBlock>['host'], outlineNoteAnswer = false) => {
  const key = ++drawn;
  return act(() => root.render(
    <I18nProvider>
      <ThemeSystemContext.Provider value={themeSystem}>
        <SyncRuntimeContext.Provider value={runtime}>
          <UiBlock key={key} source={source} complete host={blockHost} outlineNoteAnswer={outlineNoteAnswer} />
        </SyncRuntimeContext.Provider>
      </ThemeSystemContext.Provider>
    </I18nProvider>,
  ));
};
// Without submit it draws as in a reply.
const draw = (source: string, submit?: (answer: Answer) => Promise<void>) => render(source, submit ? { kind: 'page', submit, answered: null } : undefined);
type ReplySubmit = NonNullable<Extract<React.ComponentProps<typeof UiBlock>['host'], { kind: 'reply' }>['submit']>;
const drawReply = (source: string, submit: ReplySubmit) => render(source, { kind: 'reply', submit, answered: null });
const buttons = () => [...host.querySelectorAll('button')].map((button) => button.textContent);

const option = (label: string) => [...host.querySelectorAll('span')].find((element) => element.textContent === label);
const send = () => [...host.querySelectorAll('button')].find((button) => button.textContent === 'Send');
const press = async (label: string) => {
  const button = [...host.querySelectorAll('button')].find((candidate) => candidate.textContent === label);
  if (!button) throw new Error(`Expected a ${label} button, got ${buttons().join(', ')}`);
  await act(async () => button.click());
};
const noteField = () => host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Note"]');
const openNote = async () => {
  const toggle = [...host.querySelectorAll('button')].find((button) => (
    button.textContent === 'Add a note' || button.getAttribute('aria-label') === 'Add a note'
  ));
  if (!toggle) throw new Error(`Expected an Add a note control, got ${buttons().join(', ')}`);
  await act(async () => toggle.click());
};
const typeNote = async (text: string) => {
  const field = noteField();
  if (!field) throw new Error('Expected a note field');
  // SAFETY: React keeps a textarea's props under this key, onChange among them.
  const handlers = Object.entries(field).find(([key]) => key.startsWith('__reactProps'))?.[1] as { onChange: (event: { target: { value: string } }) => void };
  await act(async () => handlers.onChange({ target: { value: text } }));
};
const noteKey = async (init: KeyboardEventInit) => {
  const field = noteField();
  if (!field) throw new Error('Expected a note field');
  await act(async () => field.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })));
};

test('range charts preserve missing readings, running totals and overlapping task offsets', async () => {
  await draw([
    'root = Stack([heat, changes, tasks])',
    'heat = Heatmap(["A","B"],[Series("Run",[null,0])])',
    'changes = Waterfall("First",8,[{label:"Loss",delta:-12},{label:"Gain",delta:3}],"Last")',
    'tasks = Gantt([{label:"Build",start:2,end:7},{label:"Lint",start:2,end:4}])',
  ].join('\n'));
  const labels = Array.from(host.querySelectorAll('button'), (button) => button.getAttribute('aria-label'));
  expect(labels).toContain('Run · A · –');
  expect(labels).toContain('Run · B · 0');
  expect(labels).toContain('Gain · -4 → -1');
  expect(labels).toContain('Last · -1');
  expect(labels).toContain('Lint · 2 → 4');
});

test('a small change on top of a large total keeps its sign and magnitude', async () => {
  await draw('root = Stack([Waterfall("Base",100000000000000,[{label:"Extra",delta:1}],"Final")])');
  expect(host.textContent).toContain('+1');
  expect(host.textContent).toContain('100 000 000 000 001');
});

test('finished chat replies draw recovered charts and the full step title', async () => {
  await loadMarkdownRendererModule();
  await draw('root = BarChart(series: Series("Sales",[6,3]), labels: ["Jan","Feb"])');
  expect(host.textContent).toContain('Jan');
  expect(host.textContent).toContain('Feb');
  await draw('root = Stack([Card("Deploy", Steps([{title:"Run "build" first"}], direction:"row"))])');
  expect(host.textContent).toContain('Deploy');
  expect(host.textContent).toContain('Run "build" first');
});

test('a history cell keeps the readings for copying and preserves Markdown in ordinary cells', async () => {
  await loadMarkdownRendererModule();
  await draw('root = Stack([Table(["Load","History"],[["**Build**",[4,null,9]],["Lint","[4,null,9]"]])])');
  const cells = host.querySelectorAll('td');
  expect(cells).toHaveLength(4);
  expect(cells[0].querySelector('strong')?.textContent).toBe('Build');
  expect(cells[1].querySelector('svg')).not.toBeNull();
  expect(cells[1].textContent).toBe('4, –, 9');
  expect(cells[3].querySelector('svg')).toBeNull();
});

test('a whole with missing parts stays a list and never draws missing values as zero slices', async () => {
  await draw('root = Stack([BarChart(["A","B","C"],[Series("Parts",[6,3,1])],"",true)])');
  expect(host.querySelectorAll('circle').length).toBe(3);
  await draw('root = Stack([BarChart(["A","B","C"],[Series("Parts",[6,null,1])],"",true)])');
  expect(host.querySelectorAll('circle').length).toBe(0);
  expect(host.textContent).toContain('–');
});

test('keeps paths literal and double tildes as strikethrough in chat blocks and image exports', async () => {
  const source = [
    'root = Stack([table, text, note, card, values, steps, details])',
    'table = Table(["Path"], [["~/Documents/Projects/~ Archive/Example"], ["~/a/~ b"], ["~~Table strike~~"]])',
    'text = Text("~/text/~ folder · ~~Text strike~~")',
    'note = Callout("~/callout/~ folder · ~~Callout strike~~")',
    'card = Card("~/card/~ folder · ~~Card strike~~", [Badge("Example")])',
    'values = KeyValue([{label: "Path", value: "~/value/~ folder"}])',
    'steps = Steps([{title: "Check path", markdown: "~/steps/~ folder · ~~Steps strike~~"}])',
    'details = Details("~/details/~ folder · ~~Details strike~~", [Badge("Example")])',
  ].join('\n');

  await loadMarkdownRendererModule();
  await draw(source);
  const exported = renderMarkdownForExport(`\`\`\`openui-lang\n${source}\n\`\`\``, { purpose: 'image' });
  await act(async () => { await exported; });
  const image = await exported;
  for (const block of [host, image]) {
    expect(Array.from(block.querySelectorAll('td'), (node) => node.textContent))
      .toEqual(['~/Documents/Projects/~ Archive/Example', '~/a/~ b', 'Table strike']);
    for (const path of ['text', 'callout', 'card', 'value', 'steps', 'details']) {
      expect(block.textContent).toContain(`~/${path}/~ folder`);
    }
    expect(Array.from(block.querySelectorAll('del'), (node) => node.textContent))
      .toEqual(['Table strike', 'Text strike', 'Callout strike', 'Card strike', 'Steps strike', 'Details strike']);
  }
});

test('a waiting form without buttons gets one that sends its fields', async () => {
  const answers: Answer[] = [];
  await draw('root = Stack([scope])\nscope = Choice("scope", ["API", "Links"], "Scope")', async (answer) => { answers.push(answer); });
  const send = [...host.querySelectorAll('button')].find((button) => button.textContent === 'Send');
  if (!send) throw new Error(`Expected a Send button, got ${buttons().join(', ')}`);
  await act(async () => send.click());
  expect(answers).toHaveLength(1);
  expect(answers[0].data.button).toBe('Send');
});

describe('a form the agent prefilled', () => {
  const form = [
    'root = Stack([scope, checks, why])',
    'scope = Choice("scope", ["API", "Links"], "Scope", false, "Links")',
    'checks = Choice("checks", ["Lint", "Types", "Tests"], "Checks", true, ["Types", "Docs", "Tests"])',
    'why = Input("why", "Why", "", true, "Flaky on CI")',
  ].join('\n');
  // A single Choice is a toggle button (aria-pressed), a multiple one a checkbox.
  const checked = (label: string) => {
    const control = host.querySelector(`[aria-label="${label}"]`);
    return control?.getAttribute('aria-checked') ?? control?.getAttribute('aria-pressed');
  };
  const reason = () => host.querySelector<HTMLTextAreaElement>('textarea:not([aria-label])')?.value;

  test('starts with those values and sends them untouched as if the user had picked them', async () => {
    const answers: Answer[] = [];
    await draw(form, async (answer) => { answers.push(answer); });
    expect(['API', 'Links', 'Lint', 'Types', 'Tests'].map(checked)).toEqual(['false', 'true', 'false', 'true', 'true']);
    expect(reason()).toBe('Flaky on CI');
    await press('Send');
    expect(answers[0].data).toEqual({ button: 'Send', values: { scope: 'Links', checks: ['Types', 'Tests'], why: 'Flaky on CI' } });
    expect(answers[0].summary).toBe('Scope: Links\nChecks: Types, Tests\nWhy: Flaky on CI');
  });

  test('sends what the user changed instead', async () => {
    const answers: Answer[] = [];
    await draw(form, async (answer) => { answers.push(answer); });
    await act(async () => option('API')?.click());
    await act(async () => option('Tests')?.click());
    await press('Send');
    expect(answers[0].data.values).toEqual({ scope: 'API', checks: ['Types'], why: 'Flaky on CI' });
  });

  test('a second press clears a single choice, prefilled or picked, and its note alone answers it', async () => {
    const answers: Answer[] = [];
    await draw(form, async (answer) => { answers.push(answer); });
    const links = host.querySelector<HTMLElement>('[aria-label="Links"]');
    expect(links?.getAttribute('role')).toBeNull();
    await act(async () => links?.click());
    expect(['API', 'Links'].map(checked)).toEqual(['false', 'false']);
    // Keyboard: Space picks, a second Space clears.
    const api = host.querySelector<HTMLElement>('[aria-label="API"]');
    await act(async () => api?.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true })));
    expect(checked('API')).toBe('true');
    await act(async () => option('API')?.click());
    expect(checked('API')).toBe('false');
    const toggle = host.querySelector<HTMLElement>('[aria-label="Add a note to Scope"]');
    await act(async () => toggle?.click());
    const scopeNote = host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Note on Scope"]');
    // SAFETY: React keeps a textarea's props under this key, onChange among them.
    const handlers = Object.entries(scopeNote ?? {}).find(([key]) => key.startsWith('__reactProps'))?.[1] as { onChange: (event: { target: { value: string } }) => void };
    await act(async () => handlers.onChange({ target: { value: 'whatever is smaller' } }));
    await press('Send');
    expect(answers[0].data).toEqual({
      button: 'Send',
      values: { checks: ['Types', 'Tests'], why: 'Flaky on CI' },
      notes: { scope: 'whatever is smaller' },
    });
  });

  test('shows the recorded answer after a reload, not the prefill', async () => {
    await render(form, { kind: 'page', submit: null, answered: { button: 'Send', values: { scope: 'API' } } });
    expect(['API', 'Links', 'Types', 'Tests'].map(checked)).toEqual(['true', 'false', 'false', 'false']);
    expect(reason()).toBe('');
  });
});

test('a form with its own button gets no second one', async () => {
  await draw('root = Stack([scope, go])\nscope = Choice("scope", ["API"])\ngo = Button("Go")', async () => {});
  expect(buttons()).toContain('Go');
  expect(buttons()).not.toContain('Send');
});

test('Ctrl+Enter sends a waiting form from its note, while Enter alone does not', async () => {
  const answers: Answer[] = [];
  await draw('root = Stack([scope])\nscope = Choice("scope", ["API"])', async (answer) => { answers.push(answer); });
  await openNote();
  await typeNote('keep it small');
  await noteKey({ key: 'Enter' });
  expect(answers).toHaveLength(0);
  // A key that confirms IME composition is not a send.
  await noteKey({ key: 'Enter', ctrlKey: true, isComposing: true });
  expect(answers).toHaveLength(0);
  await noteKey({ key: 'Enter', ctrlKey: true });
  expect(answers).toHaveLength(1);
  expect(answers[0].data).toEqual({ button: 'Send', values: {}, note: 'keep it small' });
});

test('Ctrl+Enter in a note does nothing when the form has its own button', async () => {
  const answers: Answer[] = [];
  await draw('root = Stack([scope, go])\nscope = Choice("scope", ["API"])\ngo = Button("Go")', async (answer) => { answers.push(answer); });
  await openNote();
  await typeNote('only if it stays small');
  await noteKey({ key: 'Enter', metaKey: true });
  expect(answers).toHaveLength(0);
});

test('Ctrl+Enter in a card note does not answer a card with its own buttons', async () => {
  const answers: { answer: ReplyAnswer; text: string }[] = [];
  await drawReply('root = Stack([c])\nc = Card("#12 Login", [Button("Fix now", "primary", "#12")])', async (answer, text) => { answers.push({ answer, text }); });
  await openNote();
  await typeNote('ask the author first');
  await noteKey({ key: 'Enter', ctrlKey: true });
  expect(answers).toHaveLength(0);
  await press('Answer with the note only');
  expect(answers).toHaveLength(1);
  expect(answers[0].answer.picks).toEqual([{ value: '#12 Login', note: 'ask the author first' }]);
});

describe('a form in a reply without buttons', () => {
  const buttonNamed = (name: string) => [...host.querySelectorAll('button')].find((button) => button.textContent === name);
  const form = 'root = Stack([deploy])\ndeploy = Choice("deploy", ["Yes", "No"], "What should Deploy do?")';

  test('reopening a recovered reply shows its previously saved answer and keeps the form frozen', async () => {
    const { MarkdownContent } = await loadMarkdownRendererModule();
    const { fenceReplyUiBlocks } = await import('./taggedBlocks');
    const { uiBlockKey } = await import('./answer');
    const { useReplyUiBlockComponent } = await import('./useUiBlockComponent');
    await useReplyUiBlockComponent.load();
    const sessionId = 'ses_recovered_form';
    const messageId = 'msg_recovered_form';
    const original = `openui-lang\n${form}\n`;
    const store = childStores.ensureChild('/repo', { bootstrap: false });
    store.setState((state) => ({
      message: {
        ...state.message,
        [sessionId]: [{
          id: 'msg_saved_answer',
          sessionID: sessionId,
          role: 'synthetic',
          time: { created: 1 },
          text: '',
          metadata: {
            openchamberUiBlockAnswer: {
              messageId,
              block: uiBlockKey(original),
              answer: { picks: [], values: { deploy: 'Yes' }, skipped: [] },
            },
          },
        }],
      },
    }));

    await act(() => root.render(
      <I18nProvider>
        <ThemeSystemContext.Provider value={themeSystem}>
          <SyncRuntimeContext.Provider value={runtime}>
            <MarkdownContent
              content={fenceReplyUiBlocks(`\`\`\`\n${original}\`\`\``)}
              directory="/repo" sessionId={sessionId} messageId={messageId} uiBlocks enableFileReferences={false}
            />
          </SyncRuntimeContext.Provider>
        </ThemeSystemContext.Provider>
      </I18nProvider>,
    ));
    const selected = host.querySelector<HTMLButtonElement>('button[aria-label="Yes"]');
    expect(selected?.getAttribute('aria-pressed')).toBe('true');
    expect(selected?.disabled).toBe(true);
    expect(buttonNamed('Send')).toBeUndefined();
    expect(host.textContent).toContain('Sent');
  });

  test('sends the chosen fields, and offers Send only once one is filled', async () => {
    const answers: { answer: ReplyAnswer; text: string }[] = [];
    await drawReply(form, async (answer, text) => { answers.push({ answer, text }); });
    expect(buttonNamed('Send')?.disabled).toBe(true);
    await act(async () => host.querySelector<HTMLElement>('[aria-label="Yes"]')?.click());
    expect(buttonNamed('Send')?.disabled).toBe(false);
    await act(async () => useConnectionRecoveryStore.setState({ actionsUnavailable: true }));
    try {
      expect(buttonNamed('Send')?.disabled).toBe(true);
      await act(async () => buttonNamed('Send')?.click());
      expect(answers).toEqual([]);
    } finally {
      await act(async () => useConnectionRecoveryStore.setState({ actionsUnavailable: false }));
    }
    expect(answers).toEqual([]);
    expect(buttonNamed('Send')?.disabled).toBe(false);
    await act(async () => buttonNamed('Send')?.click());
    expect(answers).toEqual([{
      answer: { picks: [], values: { deploy: 'Yes' }, skipped: [] },
      text: 'The user answered the UI block in your previous reply:\n- What should Deploy do? Yes',
    }]);
    expect(host.textContent).toContain('Sent');
  });

  test('a block that lost a part draws the rest and says what it lost', async () => {
    await drawReply('root = Stack([state, note])\nstate = Badge("Done")\nnote = Callout()', async () => {});
    expect(host.textContent).toContain('Done');
    expect(host.textContent).toContain('Part of this block could not be drawn.');
    expect(host.textContent).toContain('missing required field');
  });

  test('a fold with nothing inside draws nothing and says nothing', async () => {
    await drawReply('root = Stack([state, a, b])\nstate = Badge("Done")\na = Details("Method notes")\nb = Details("Sources", [])', async () => {});
    expect(host.textContent).toContain('Done');
    expect(host.textContent).not.toContain('Method notes');
    expect(host.textContent).not.toContain('Sources');
    expect(host.textContent).not.toContain('could not be drawn');
  });

  test('a block with no fields gets no button', async () => {
    await drawReply('root = Stack([state])\nstate = Badge("Done")', async () => {});
    expect(host.textContent).toContain('Done');
    expect(buttons()).not.toContain('Send');
  });
});

test('a block that cannot be drawn says why and folds its source', async () => {
  await draw('root = Stack([question, missing])\nquestion = Choice("approach", ["A"])', async () => {});
  expect(host.textContent).toContain('Undefined names: missing');
  const source = host.querySelector('pre');
  expect(source?.hidden).toBe(true);
  const toggle = [...host.querySelectorAll('button')].find((button) => button.textContent === 'Source');
  await act(async () => toggle?.click());
  expect(source?.hidden).toBe(false);
});

test('a reply whose last call lacks its closing parenthesis draws in full, with no error', async () => {
  await render('root = Stack([c])\nc = Card("Example", [Badge("Hello")]', { kind: 'reply', submit: null, answered: null });
  expect(host.textContent).toContain('Example');
  expect(host.textContent).toContain('Hello');
  expect(host.textContent).not.toContain('could not be drawn');
  expect(host.querySelector('pre')).toBeNull();
});

test('a reply\'s form without its root line draws, and its saved answer comes back on reload', async () => {
  const { MarkdownContent } = await loadMarkdownRendererModule();
  const { uiBlockKey } = await import('./answer');
  const { useReplyUiBlockComponent } = await import('./useUiBlockComponent');
  await useReplyUiBlockComponent.load();
  const sessionId = 'ses_rootless_form';
  const messageId = 'msg_rootless_form';
  const program = 'Choice("next", ["Reboot now", "Later"], "What next?")\n';
  childStores.ensureChild('/repo', { bootstrap: false }).setState((state) => ({
    message: {
      ...state.message,
      [sessionId]: [{
        id: 'msg_rootless_answer', sessionID: sessionId, role: 'synthetic', time: { created: 1 }, text: '',
        metadata: { openchamberUiBlockAnswer: { messageId, block: uiBlockKey(program), answer: { picks: [], values: { next: 'Later' }, skipped: [] } } },
      }],
    },
  }));
  await act(() => root.render(
    <I18nProvider>
      <ThemeSystemContext.Provider value={themeSystem}>
        <SyncRuntimeContext.Provider value={runtime}>
          <MarkdownContent content={`\`\`\`openui-lang\n${program}\`\`\``} directory="/repo" sessionId={sessionId} messageId={messageId} uiBlocks enableFileReferences={false} />
        </SyncRuntimeContext.Provider>
      </ThemeSystemContext.Provider>
    </I18nProvider>,
  ));
  expect(host.textContent).not.toContain('could not be drawn');
  expect(host.textContent).toContain('What next?');
  expect(host.querySelector('button[aria-label="Later"]')?.getAttribute('aria-pressed')).toBe('true');
  expect(host.textContent).toContain('Sent');
});

test('a rootless reply block waits for completion, keeps a stopped error, and draws when finished while a rooted block stays interactive', async () => {
  const { MarkdownContent } = await loadMarkdownRendererModule();
  const { useReplyUiBlockComponent } = await import('./useUiBlockComponent');
  await useReplyUiBlockComponent.load();
  const sessionId = 'ses_cut_block';
  const reply = 'The host status.\n\n```openui-lang\nCallout("The host restarted.", "warning")\nChoice("next", ["Reboot now", "Later"], "What next?")\n';
  const quoted = reply.replace(/^/gm, '> ');
  const store = childStores.ensureChild('/repo', { bootstrap: false });
  const setReply = (messageId: string, text: string, end: Pick<AssistantMessage, 'finish' | 'error'> & { completed?: number }) => act(() => store.setState((state) => ({
    message: { ...state.message, [sessionId]: [{
      id: messageId, sessionID: sessionId, role: 'assistant', agent: 'build', providerID: 'fake', modelID: 'replies',
      time: { created: 1, completed: end.completed }, finish: end.finish, error: end.error,
    }] },
    part: { ...state.part, [messageId]: [{ id: `prt_${messageId}`, sessionID: sessionId, messageID: messageId, type: 'text', text, time: { start: 1, end: 2 } }] },
  })));
  const laterButton = () => host.querySelector<HTMLButtonElement>('button[aria-label="Later"]');
  const showReply = (messageId: string, text: string) => act(() => root.render(
    <I18nProvider>
      <ThemeSystemContext.Provider value={themeSystem}>
        <SyncRuntimeContext.Provider value={runtime}>
          <MarkdownContent key={messageId} content={text} directory="/repo" sessionId={sessionId} messageId={messageId} uiBlocks enableFileReferences={false} />
        </SyncRuntimeContext.Provider>
      </ThemeSystemContext.Provider>
    </I18nProvider>,
  ));
  const stopped = { completed: 3, finish: 'error', error: { type: 'aborted', message: 'Step interrupted' } } as const;

  await setReply('msg_stopped', reply, {});
  await showReply('msg_stopped', reply);
  expect(laterButton()).toBeNull();
  expect(host.textContent).not.toContain('could not be drawn');
  await setReply('msg_stopped', reply, stopped);
  expect(host.textContent).toContain('The block needs root = Stack([...])');
  expect(laterButton()).toBeNull();

  await setReply('msg_stopped_quoted', quoted, { completed: 3, finish: 'error' });
  await showReply('msg_stopped_quoted', quoted);
  expect(host.textContent).toContain('The block needs root = Stack([...])');

  await setReply('msg_finished', reply, { completed: 3, finish: 'stop' });
  await showReply('msg_finished', reply);
  expect(laterButton()).not.toBeNull();
  expect(host.textContent).not.toContain('could not be drawn');

  const rooted = 'The host status.\n\n```openui-lang\nroot = Stack([q])\nq = Choice("next", ["Reboot now", "Later"], "What next?")\n';
  await setReply('msg_rooted_running', rooted, {});
  await showReply('msg_rooted_running', rooted);
  expect(laterButton()?.disabled).toBe(false);
});

test('a quote hint is drawn in the interface language with a literal escape, and the agent gets it in English', async () => {
  const reported: string[][] = [];
  const { I18nContext } = await import('@/lib/i18n/react-context');
  const { useI18n } = await import('@/lib/i18n');
  const { SHARE_DOCUMENT_MESSAGES } = await import('@/share-document/messages.generated');
  const hint = SHARE_DOCUMENT_MESSAGES.uk['chat.uiBlock.strayQuote'];
  function Ukrainian({ children }: { children: React.ReactNode }) {
    const i18n = useI18n();
    return <I18nContext.Provider value={{ ...i18n, t: (key, params) => (key === 'chat.uiBlock.strayQuote' ? hint : i18n.t(key, params)) }}>{children}</I18nContext.Provider>;
  }
  const show = (key: string, source: string, blockHost: React.ComponentProps<typeof UiBlock>['host']) => act(() => root.render(
    <I18nProvider>
      <Ukrainian>
        <ThemeSystemContext.Provider value={themeSystem}>
          <SyncRuntimeContext.Provider value={runtime}>
            <UiBlock key={key} source={source} complete host={blockHost} onNotDrawn={(errors) => { reported.push(errors); }} />
          </SyncRuntimeContext.Provider>
        </ThemeSystemContext.Provider>
      </Ukrainian>
    </I18nProvider>,
  ));
  await show('page', 'root = Stack([a])\na = Text("ein „X". Das war so.")', { kind: 'page', submit: null, answered: null });
  expect(host.textContent).toContain(hint);
  expect(hint).toContain('\\"');
  expect(reported).toEqual([[STRAY_QUOTE_ERROR]]);
  await show('reply', 'root = Stack([Text("Keep, "Drop" now"), Badge("draft", "info")])', { kind: 'reply', submit: null, answered: null });
  expect(host.textContent).toContain('draft');
  expect(host.textContent).toContain(hint);
  expect(host.textContent).not.toContain(STRAY_QUOTE_ERROR);
  await show('chart', 'root = Stack([BarChart(["Team "A" today","B"],[Series("Sales",[6,3])])])', { kind: 'reply', submit: null, answered: null });
  expect(host.textContent).toContain('Team "A" today');
  expect(host.textContent).not.toContain(hint);
});

test('an unused definition does not stop the block from drawing and is named under it', async () => {
  await draw('root = Stack([question])\nquestion = Choice("approach", ["A"])\nConfirm = Button("Go")', async () => {});
  expect(host.textContent).not.toContain('could not be drawn');
  expect(option('A')).toBeTruthy();
  expect(host.textContent).toContain('Defined but never used: Confirm');
});

const tabbedForm = 'root = Stack([tabs])\ntabs = Tabs([Tab("Editor", [Choice("editor", ["Zed"])]), Tab("Why", [Input("why", "Why?")])])';

test('a waiting form that ends with tabs steps through them with Next and sends from the last tab', async () => {
  const answers: Answer[] = [];
  await draw(tabbedForm, async (answer) => { answers.push(answer); });
  expect(buttons()).toContain('Next');
  expect(buttons()).not.toContain('Send');
  await press('Next');
  expect(host.textContent).toContain('Why?');
  expect(buttons()).not.toContain('Next');
  // Next went away, so focus moved to the tab it opened.
  expect(document.activeElement?.classList.contains('oc-box')).toBe(true);
  await press('Send');
  expect(answers).toHaveLength(1);
});

test('Next keeps the fields of earlier tabs and asks for the new tab to come into view, and the first draw does not', async () => {
  const answers: Answer[] = [];
  const steps: HTMLElement[] = [];
  const stop = onTabStep(host, (tabs) => { steps.push(tabs); });
  await draw(tabbedForm, async (answer) => { answers.push(answer); });
  expect(steps).toHaveLength(0);
  await act(async () => host.querySelector<HTMLElement>('[aria-label="Zed"]')?.click());
  await press('Next');
  stop();
  expect(steps).toHaveLength(1);
  expect(steps[0].contains(document.activeElement)).toBe(true);
  await press('Send');
  expect(answers[0].data.values).toEqual({ editor: 'Zed' });
});

test('the host\'s controls stay under the block on every tab', async () => {
  await act(() => root.render(
    <I18nProvider>
      <ThemeSystemContext.Provider value={themeSystem}>
        <UiBlock key={++drawn} source={tabbedForm} complete host={{ kind: 'page', submit: async () => {}, answered: null }} actions={() => <button type="button">Decline</button>} />
      </ThemeSystemContext.Provider>
    </I18nProvider>,
  ));
  const decline = () => [...host.querySelectorAll('button')].find((button) => button.textContent === 'Decline');
  const tile = () => host.querySelector('.oc-box');
  expect(decline()).toBeDefined();
  expect(tile()?.contains(decline() ?? null)).toBe(false);
  await press('Next');
  expect(tile()?.contains(decline() ?? null)).toBe(false);
  expect(buttons()).toContain('Send');
  expect(tile()?.textContent).toContain('Send');
});

test('a tab with buttons of its own takes Next on their line', async () => {
  await draw('root = Stack([tabs])\ntabs = Tabs([Tab("A", [Choice("a", ["x"]), Button("Send A", "primary", "a")]), Tab("B", [Input("b")])])', async () => {});
  const row = [...host.querySelectorAll('button')].find((button) => button.textContent === 'Next')?.parentElement;
  expect([...row?.querySelectorAll('button') ?? []].map((button) => button.textContent)).toEqual(['Send A', 'Next']);
});

test('tabs in a reply, or on a page nobody answers, step only through their strip', async () => {
  await draw(tabbedForm);
  expect(buttons()).not.toContain('Next');
  await act(() => root.render(
    <I18nProvider>
      <ThemeSystemContext.Provider value={themeSystem}>
        <UiBlock key={++drawn} source={tabbedForm} complete host={{ kind: 'page', submit: null, answered: null }} />
      </ThemeSystemContext.Provider>
    </I18nProvider>,
  ));
  expect(buttons()).not.toContain('Next');
});

test("a reply's form without buttons gets one that sends its fields", async () => {
  const answers: Parameters<ReplySubmit>[] = [];
  await drawReply('root = Stack([scope])\nscope = Choice("scope", ["API", "Links"], "Scope")', async (...answer) => { answers.push(answer); });
  const pick = option('API');
  if (!pick) throw new Error(`Expected an option, got ${buttons().join(', ')}`);
  await act(async () => pick.click());
  const press = send();
  if (!press) throw new Error(`Expected a Send button, got ${buttons().join(', ')}`);
  await act(async () => press.click());
  expect(answers).toHaveLength(1);
  expect(answers[0][0].values).toEqual({ scope: 'API' });
  expect(answers[0][0].picks).toEqual([]);
  expect(host.textContent).toContain('Sent');
  expect(send()?.disabled).toBe(true);
});

test("a reply's form with its own button gets no second one", async () => {
  await drawReply('root = Stack([scope, go])\nscope = Choice("scope", ["API"])\ngo = Button("Go")', async () => {});
  expect(buttons()).toContain('Go');
  expect(buttons()).not.toContain('Send');
});

test("a reply's block without fields or buttons gets no Send", async () => {
  await drawReply('root = Stack([badge])\nbadge = Badge("status")', async () => {});
  expect(buttons()).not.toContain('Send');
});

test("a reply's field-only form offers Send once a field has a value", async () => {
  await drawReply('root = Stack([scope])\nscope = Choice("scope", ["API", "Links"])', async () => {});
  expect(send()?.disabled).toBe(true);
  const pick = option('API');
  if (!pick) throw new Error(`Expected an option, got ${buttons().join(', ')}`);
  await act(async () => pick.click());
  expect(send()?.disabled).toBe(false);
});

test("an answered reply's field-only form shows Sent and no Send", async () => {
  await render('root = Stack([scope])\nscope = Choice("scope", ["API"])', {
    kind: 'reply', submit: null, answered: { picks: [], values: { scope: 'API' }, skipped: [] },
  });
  expect(host.textContent).toContain('Sent');
  expect(buttons()).not.toContain('Send');
});

test("a reply's Send can be tried again after a failed send", async () => {
  const attempts: number[] = [];
  await drawReply('root = Stack([scope])\nscope = Choice("scope", ["API"])', async () => {
    attempts.push(attempts.length);
    if (attempts.length === 1) throw new Error('The server did not answer');
  });
  const pick = option('API');
  if (!pick) throw new Error(`Expected an option, got ${buttons().join(', ')}`);
  await act(async () => pick.click());
  const first = send();
  if (!first) throw new Error(`Expected a Send button, got ${buttons().join(', ')}`);
  await act(async () => first.click());
  expect(host.textContent).toContain('Not sent. Try again.');
  expect(send()?.disabled).toBe(false);
  const second = send();
  if (!second) throw new Error(`Expected a Send button to retry, got ${buttons().join(', ')}`);
  await act(async () => second.click());
  expect(attempts).toHaveLength(2);
  expect(host.textContent).toContain('Sent');
});

test("a reply's failed send stops asking to retry once its fields are empty", async () => {
  await drawReply('root = Stack([scope])\nscope = Choice("scope", ["API", "Links"], "Scope", true)', async () => {
    throw new Error('The server did not answer');
  });
  const pick = option('API');
  if (!pick) throw new Error(`Expected an option, got ${buttons().join(', ')}`);
  await act(async () => pick.click());
  const first = send();
  if (!first) throw new Error(`Expected a Send button, got ${buttons().join(', ')}`);
  await act(async () => first.click());
  expect(host.textContent).toContain('Not sent. Try again.');
  await act(async () => pick.click());
  expect(send()?.disabled).toBe(true);
  expect(host.textContent).not.toContain('Not sent. Try again.');
});

test("a reply's decision keeps its failure line after the choice is cleared, since a press retries", async () => {
  await drawReply('root = Stack([go])\ngo = Button("Go")', async () => {
    throw new Error('The server did not answer');
  });
  const go = () => [...host.querySelectorAll('button')].find((button) => button.textContent === 'Go');
  await act(async () => go()?.click());
  expect(host.textContent).toContain('Not sent. Try again.');
  await act(async () => go()?.click());
  expect(host.textContent).toContain('Not sent. Try again.');
});

describe('a note on one question', () => {
  const form = 'root = Stack([scope, when])\nscope = Choice("scope", ["API", "Links"], "Scope")\nwhen = Choice("when", ["Now", "Later"], "When")';
  const writeNote = async (question: string, text: string) => {
    const add = host.querySelector<HTMLButtonElement>(`button[aria-label="Add a note to ${question}"]`);
    if (!add) throw new Error(`Expected a note button for ${question}`);
    await act(async () => add.click());
    const field = host.querySelector<HTMLTextAreaElement>(`textarea[aria-label="Note on ${question}"]`);
    if (!field) throw new Error(`Expected the note field for ${question}`);
    // SAFETY: React keeps a textarea's props under this key, onChange among them.
    // happy-dom's textarea does not reach React's change tracking, so the handler is called directly.
    const handlers = Object.entries(field).find(([key]) => key.startsWith('__reactProps'))?.[1] as { onChange: (event: { target: { value: string } }) => void };
    await act(async () => handlers.onChange({ target: { value: text } }));
  };

  test('goes out on a page beside the option chosen, and stands for an answer to a question left without one', async () => {
    const answers: Answer[] = [];
    await draw(form, async (answer) => { answers.push(answer); });
    await act(async () => option('API')?.click());
    await writeNote('Scope', 'public routes only');
    await writeNote('When', 'after the release');
    await press('Send');
    expect(answers[0].data).toMatchObject({ values: { scope: 'API' }, notes: { scope: 'public routes only', when: 'after the release' } });
    expect(answers[0].summary).toBe('Scope: API\nScope · Note: public routes only\nWhen · Note: after the release');
  });

  test("lets a reply's form be sent with the note alone", async () => {
    const answers: Parameters<ReplySubmit>[] = [];
    await drawReply(form, async (...answer) => { answers.push(answer); });
    expect(send()?.disabled).toBe(true);
    await writeNote('When', 'ask the author first');
    expect(send()?.disabled).toBe(false);
    await press('Send');
    expect(answers[0][0]).toMatchObject({ values: {}, notes: { when: 'ask the author first' } });
    expect(answers[0][1]).toContain('- When: no option chosen\n  Their note: ask the author first');
  });

  test('shows read-only on a reloaded answer, with no way to add one where none was written', async () => {
    await render(form, { kind: 'page', submit: null, answered: { button: 'Send', values: { scope: 'API' }, notes: { when: 'later' } } });
    expect(host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Note on When"]')?.value).toBe('later');
    expect(host.querySelector('button[aria-label="Add a note to Scope"]')).toBeNull();
  });
});

test('a page whose question is its buttons can be answered with the note alone', async () => {
  const answers: Answer[] = [];
  await render('root = Stack([q, Row([a, b])])\nq = Text("Which fix?")\na = Button("Minimal", "primary", "minimal")\nb = Button("Full", "secondary", "full")', { kind: 'page', submit: async (answer) => { answers.push(answer); }, answered: null }, true);
  await press('Add a note');
  const only = () => [...host.querySelectorAll('button')].find((button) => button.textContent === 'Answer with the note only');
  expect(only()?.disabled).toBe(true);
  const field = host.querySelector('textarea');
  if (!field) throw new Error('Expected the note field');
  // SAFETY: React keeps a textarea's props under this key, onChange among them.
  const handlers = Object.entries(field).find(([key]) => key.startsWith('__reactProps'))?.[1] as { onChange: (event: { target: { value: string } }) => void };
  await act(async () => handlers.onChange({ target: { value: 'neither, ask the author' } }));
  await act(async () => only()?.click());
  expect(answers[0].data).toEqual({ values: {}, note: 'neither, ask the author' });
  expect(answers[0].summary).toBe('Note: neither, ask the author');
});

const held = () => {
  let resolve = () => {};
  let reject: (error: Error) => void = () => {};
  const promise = new Promise<void>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve: () => act(async () => resolve()), reject: () => act(async () => reject(new Error('offline'))) };
};
const busyButtons = () => [...host.querySelectorAll('button[aria-busy="true"]')].map((button) => button.textContent);

test('Send shows progress and the confirmation over its own label, without a sibling that widens it', async () => {
  const delivery = held();
  await draw('root = Stack([scope])\nscope = Choice("scope", ["API"], "Scope")', () => delivery.promise);
  await act(async () => option('API')?.click());
  const label = send()?.firstElementChild;
  await press('Send');
  expect(busyButtons()).toEqual(['Send']);
  expect(send()?.children).toHaveLength(1);
  expect(send()?.querySelector('[data-spinner]')).not.toBeNull();
  await delivery.resolve();
  expect(busyButtons()).toEqual([]);
  expect(send()?.firstElementChild).toBe(label);
  expect(send()?.children).toHaveLength(1);
  expect(send()?.disabled).toBe(true);
  expect(send()?.querySelector('svg')).not.toBeNull();
});

test('a failed delivery gives Send back for another try', async () => {
  const delivery = held();
  await draw('root = Stack([scope])\nscope = Choice("scope", ["API"], "Scope")', () => delivery.promise);
  await act(async () => option('API')?.click());
  await press('Send');
  await delivery.reject();
  expect(busyButtons()).toEqual([]);
  expect(send()?.disabled).toBe(false);
  expect(send()?.querySelector('svg')).toBeNull();
});

test('the chosen answer keeps its readable label while it is sent, after it, and after a reload', async () => {
  const source = 'root = Stack([a, b])\na = Button("Minimal", "primary", "fix")\nb = Button("Full", "secondary", "fix")';
  const chosen = () => [...host.querySelectorAll('button[aria-pressed="true"]')].map((button) => button.textContent);
  const delivery = held();
  await draw(source, () => delivery.promise);
  await press('Full');
  expect(chosen()).toEqual(['Full']);
  expect(busyButtons()).toEqual(['Full']);
  expect(host.querySelector('button .opacity-0')).toBeNull();
  await delivery.resolve();
  expect(chosen()).toEqual(['Full']);
  expect(host.querySelector('button .opacity-0')).toBeNull();

  await render(source, { kind: 'page', submit: null, answered: { button: 'Full', value: 'fix', values: {} } });
  expect(chosen()).toEqual(['Full']);
  expect(host.querySelector('button .opacity-0')).toBeNull();
});

test('a shared page keeps the quiet note-only button', async () => {
  await draw('root = Stack([q, Row([a, b])])\nq = Text("Which fix?")\na = Button("Minimal", "primary", "minimal")\nb = Button("Full", "secondary", "full")', async () => {});
  await press('Add a note');
  const only = [...host.querySelectorAll('button')].find((button) => button.textContent === 'Answer with the note only');
  expect(only?.className).toContain('text-muted-foreground');
});

test('passes note presence to page actions for both form notes and Choice notes', async () => {
  const form = 'root = Stack([scope])\nscope = Choice("scope", ["API", "Links"], "Scope")';
  const key = ++drawn;
  await act(() => root.render(
    <I18nProvider>
      <ThemeSystemContext.Provider value={themeSystem}>
        <SyncRuntimeContext.Provider value={runtime}>
          <UiBlock
            key={key}
            source={form}
            complete
            host={{ kind: 'page', submit: async () => {}, answered: null }}
            actions={(hasNote) => <button type="button" data-has-note={String(hasNote)}>Decline</button>}
          />
        </SyncRuntimeContext.Provider>
      </ThemeSystemContext.Provider>
    </I18nProvider>,
  ));
  const hasNoteAttr = () => host.querySelector<HTMLButtonElement>('button[data-has-note]')?.dataset.hasNote;
  expect(hasNoteAttr()).toBe('false');

  const setTextarea = async (textarea: HTMLTextAreaElement, value: string) => {
    // SAFETY: React keeps a textarea's props under this key, onChange among them.
    const handlers = Object.entries(textarea).find(([name]) => name.startsWith('__reactProps'))?.[1] as { onChange: (event: { target: { value: string } }) => void };
    await act(async () => handlers.onChange({ target: { value } }));
  };

  await press('Add a note');
  const formNote = host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Note"]');
  if (!formNote) throw new Error('Expected form note field');
  await setTextarea(formNote, '   ');
  expect(hasNoteAttr()).toBe('false');
  await setTextarea(formNote, 'Wait for review');
  expect(hasNoteAttr()).toBe('true');
  await setTextarea(formNote, '');
  expect(hasNoteAttr()).toBe('false');

  const addChoiceNote = host.querySelector<HTMLButtonElement>('button[aria-label="Add a note to Scope"]');
  if (!addChoiceNote) throw new Error('Expected Choice note button');
  await act(async () => addChoiceNote.click());
  const choiceNote = host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Note on Scope"]');
  if (!choiceNote) throw new Error('Expected Choice note field');
  await setTextarea(choiceNote, 'Public routes only');
  expect(hasNoteAttr()).toBe('true');
  await setTextarea(choiceNote, '   ');
  expect(hasNoteAttr()).toBe('false');
});

describe('fields that take a written answer', () => {
  const form = [
    'root = Stack([scope, title, why])',
    'scope = Choice("scope", ["API", "Links"], "Scope")',
    'title = Input("title", "Title")',
    'why = Input("why", "Why", "", true)',
  ].join('\n');
  const card = 'root = Stack([c])\nc = Card("#12 Login", [Button("Fix now", "primary", "#12")])';
  const wasMobile = useUIStore.getState().isMobile;
  const setMobile = async (isMobile: boolean) => {
    await act(async () => useUIStore.setState({ isMobile }));
  };
  afterEach(() => setMobile(wasMobile));

  const keyboards = () => [...host.querySelectorAll('input, textarea')].map((field) => ({
    field: field.getAttribute('aria-label') ?? field.closest('label')?.textContent ?? '',
    autocorrect: field.getAttribute('autocorrect'),
    capitals: field.getAttribute('autocapitalize'),
    spelling: field.getAttribute('spellcheck'),
  }));
  const drawEveryField = async () => {
    await draw(form, async () => {});
    await press('Add a note');
    await act(async () => host.querySelector<HTMLElement>('[aria-label="Add a note to Scope"]')?.click());
    const inForm = keyboards();
    await drawReply(card, async () => {});
    await openNote();
    return [...inForm, ...keyboards().map((entry) => ({ ...entry, field: `Card ${entry.field}` }))]
      .sort((a, b) => a.field.localeCompare(b.field));
  };
  const everyField = ['Card Note', 'Note', 'Note on Scope', 'Title', 'Why'];

  test('are corrected by the keyboard on a phone, without the spell check that makes iOS rewrite -- and straight quotes', async () => {
    await setMobile(true);
    expect(await drawEveryField()).toEqual(everyField.map((field) => (
      { field, autocorrect: 'on', capitals: 'sentences', spelling: 'false' }
    )));
  });

  test('keep what is typed as it is off a phone', async () => {
    await setMobile(false);
    expect(await drawEveryField()).toEqual(everyField.map((field) => (
      { field, autocorrect: 'off', capitals: 'off', spelling: 'false' }
    )));
  });
});

describe('a Steps block', () => {
  const classOf = (element: Element | undefined) => element?.getAttribute('class') ?? '';
  // The title is the element carrying the weight, whatever wrapper holds it.
  const titleOf = (title: string) => [...host.querySelectorAll('div')]
    .find((element) => element.textContent === title && classOf(element).includes('font-medium'));
  const markOf = (index: number) => [...host.querySelectorAll('span')]
    .find((element) => element.textContent === String(index) && classOf(element).includes('rounded-full'));

  test('a static flow reads at normal contrast instead of looking pending', async () => {
    await drawReply('root = Stack([flow])\nflow = Steps([{title: "Sender"}, {title: "Router"}], "row")', async () => {});
    expect(host.textContent).toContain('Sender');
    const title = classOf(titleOf('Sender'));
    expect(title).not.toContain('text-muted-foreground');
    const mark = classOf(markOf(1));
    expect(mark).toContain('text-foreground');
    expect(mark).not.toContain('text-muted-foreground');
  });

  test('an explicit todo step still reads as not started', async () => {
    await drawReply('root = Stack([flow])\nflow = Steps([{title: "Sender", status: "done"}, {title: "Router", status: "todo"}], "row")', async () => {});
    expect(classOf(titleOf('Router'))).toContain('text-muted-foreground');
    expect(classOf(markOf(2))).toContain('text-muted-foreground');
  });
});

test('a Choice in a right-to-left language lays out right to left, mixed English words and all', async () => {
  await draw('root = Stack([transport, scope])\ntransport = Choice("transport", [{label: "Polling (پیشنهادی)", description: "بدون پکیج جدید؛ پیام‌ها هر ۳ ثانیه"}, {label: "WebSocket", description: "لحظه‌ای دوطرفه (socket.io)"}], "۱. مکانیزم آنی بودن پیام")\nscope = Choice("scope", ["API", "Links"], "Scope")');
  const direction = (label: string) => option(label)?.closest('[dir]')?.getAttribute('dir');
  expect(direction('WebSocket')).toBe('rtl');
  expect(direction('API')).toBe('ltr');
});
