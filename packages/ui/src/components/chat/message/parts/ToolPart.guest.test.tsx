import { act } from 'react';
import { expect, spyOn, test } from 'bun:test';
import { createRoot } from 'react-dom/client';
import { Window } from 'happy-dom';
import { GUEST_TOOL_PAYLOAD_MAX, type HostMessage } from '@openchamber/sdk';
import { hostMessageSchema } from '@openchamber/sdk/schemas';
import { OpenCode } from '@opencode/client';
import type { ToolInput, ToolPart as ToolPartData } from '@/lib/opencode/model';
import { SyncProvider } from '@/sync/sync-context';
import { I18nProvider } from '@/lib/i18n';
import { ThemeSystemContext, type ThemeContextValue } from '@/contexts/theme-system-context';
import { getDefaultTheme } from '@/lib/theme/themes';
import { loadHighlights } from '@/components/chat/markdown/highlightsEngine';
import { toast } from '@/components/ui';
import { ChatColumnSessionContext, type ChatColumnSession } from '@/components/chat/chatColumnSession';
import { useGuestDialogStore } from '@/lib/guests/dialog-store';
import { useGuestItemStore } from '@/lib/guests/item-store';
import { useContextWindowStore } from '@/lib/contextWindow/store';
import { useGuestsStore } from '@/lib/guests/store';
import type { InstalledGuest } from '@/lib/guests/types';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { useDirectoryStore } from '@/stores/useDirectoryStore';

const { default: ToolPart } = await import('./ToolPart');
await import('@/components/layout/PluginPane');

const unexpectedThemeChange = (): never => { throw new Error('Rendering must not change the theme'); };
const theme = getDefaultTheme(false);
const themeContext: ThemeContextValue = {
  currentTheme: theme,
  availableThemes: [theme],
  setTheme: unexpectedThemeChange,
  customThemesLoading: false,
  reloadCustomThemes: unexpectedThemeChange,
  importTheme: unexpectedThemeChange,
  deleteImportedTheme: unexpectedThemeChange,
  customThemeIds: [],
  themeMode: 'light',
  setThemeMode: unexpectedThemeChange,
  lightThemeId: theme.metadata.id,
  darkThemeId: getDefaultTheme(true).metadata.id,
  setLightThemePreference: unexpectedThemeChange,
  setDarkThemePreference: unexpectedThemeChange,
};

const tasksGuest: InstalledGuest = {
  id: 'tasks-demo',
  name: 'Tasks Demo',
  icon: 'task',
  entry: 'panel/index.html',
  capabilities: { requested: [], granted: [] },
  tools: [{
    match: 'mcp.tasks.*',
    name: 'Tasks',
    icon: 'checkbox-circle',
    title: 'Tasks for {input.project}',
    subtitle: '{output.total} open',
    output: 'table',
    columns: ['id', 'title', 'assignee.name'],
  }],
};

const part: ToolPartData = {
  id: 'prt_tasks_list', sessionID: 'ses_tasks', messageID: 'msg_tasks',
  type: 'tool', tool: 'mcp.tasks.list', callID: 'call_tasks_list',
  state: {
    status: 'completed',
    input: { project: 'DEMO' },
    output: JSON.stringify({ total: 2, items: [
      { id: 'DEMO-1', title: 'Write docs', assignee: { name: 'Ada' } },
      { id: 'DEMO-2', title: 'Ship it' },
    ] }),
    metadata: {},
    time: { start: 1, end: 2 },
  },
};

/** One mounted `ToolPart` in a fresh happy-dom window; `dispose` restores the globals. */
const mountToolPart = () => {
  const happyWindow = new Window({ url: 'http://localhost' });
  const globals = {
    window: happyWindow,
    document: happyWindow.document,
    navigator: happyWindow.navigator,
    localStorage: happyWindow.localStorage,
    customElements: happyWindow.customElements,
    Node: happyWindow.Node,
    Text: happyWindow.Text,
    NodeList: happyWindow.NodeList,
    Element: happyWindow.Element,
    HTMLElement: happyWindow.HTMLElement,
    SVGElement: happyWindow.SVGElement,
    requestAnimationFrame: happyWindow.requestAnimationFrame.bind(happyWindow),
    cancelAnimationFrame: happyWindow.cancelAnimationFrame.bind(happyWindow),
    getComputedStyle: happyWindow.getComputedStyle.bind(happyWindow),
    ResizeObserver: happyWindow.ResizeObserver,
    MutationObserver: happyWindow.MutationObserver,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const previous = Object.keys(globals).map(
    (name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const,
  );
  for (const [name, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  const sdk = OpenCode.make({
    baseUrl: 'http://localhost',
    fetch: async () => new Response('[]', { headers: { 'Content-Type': 'application/json' } }),
  });
  const render = async (shown: ToolPartData, column: ChatColumnSession | null = null) => {
    await act(async () => {
      root.render(
        <SyncProvider sdk={sdk} directory="">
          <I18nProvider>
            <ThemeSystemContext.Provider value={themeContext}>
              <ChatColumnSessionContext.Provider value={column}>
                <ToolPart part={shown} isExpanded isMobile={false} onToggle={() => {}} />
              </ChatColumnSessionContext.Provider>
            </ThemeSystemContext.Provider>
          </I18nProvider>
        </SyncProvider>,
      );
    });
  };
  const dispose = async () => {
    await act(async () => { root.unmount(); });
    await happyWindow.happyDOM.abort();
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  };
  return { container, render, dispose };
};

const tableRows = (container: HTMLElement) => Array.from(container.querySelectorAll('tbody tr')).map((row) => (
  Array.from(row.querySelectorAll('td')).map((cell) => cell.textContent)
));

test('a declared tool rule sets the header, icon, and table body of a matching tool part', async () => {
  const { container, render, dispose } = mountToolPart();

  try {
    useGuestsStore.setState({ status: 'ready', guests: [], runtimeKey: 'test' });
    await render(part);
    // Without a rule the built-in path runs: generic wrench, formatted tool name, JSON views.
    expect(container.querySelector('table')).toBeNull();
    expect(container.querySelector('use[href="#oc-checkbox-circle"]')).toBeNull();
    expect(container.textContent).not.toContain('Tasks for DEMO');

    await act(async () => {
      useGuestsStore.getState().replaceCatalog([tasksGuest], 'test');
    });
    expect(container.textContent).toContain('Tasks for DEMO');
    expect(container.textContent).toContain('2 open');
    expect(container.querySelector('use[href="#oc-checkbox-circle"]')).not.toBeNull();
    const headers = Array.from(container.querySelectorAll('th')).map((cell) => cell.textContent);
    expect(headers).toEqual(['id', 'title', 'assignee.name']);
    expect(tableRows(container)).toEqual([
      ['DEMO-1', 'Write docs', 'Ada'],
      ['DEMO-2', 'Ship it', ''],
    ]);

    // Pausing the extension takes its presentation away again.
    await act(async () => {
      useGuestsStore.getState().replaceCatalog([{ ...tasksGuest, enabled: false }], 'test');
    });
    expect(container.querySelector('table')).toBeNull();
    expect(container.textContent).not.toContain('Tasks for DEMO');
  } finally {
    await dispose();
  }
});

// Code Mode hands every MCP call over as one `execute` part; the rule is
// written for the name a direct call has (`tasks_list`), the script calls
// `tasks.list`.
const directRuleGuest: InstalledGuest = {
  ...tasksGuest,
  tools: [{ ...tasksGuest.tools![0], match: 'tasks_list', inputCode: { field: 'query', language: 'sql' } }],
};

const tasksOutput = { total: 2, items: [
  { id: 'DEMO-1', title: 'Write docs', assignee: { name: 'Ada' } },
  { id: 'DEMO-2', title: 'Ship it' },
] };

type ScriptCall = { tool: string; status: string; input?: { [key: string]: string } };

const script = (calls: ScriptCall[], output: string, status: 'completed' | 'running' | 'failed' = 'completed'): ToolPartData => ({
  id: 'prt_script', sessionID: 'ses_tasks', messageID: 'msg_tasks',
  type: 'tool', tool: 'execute', callID: 'call_script',
  state: status === 'running'
    ? { status, input: { code: 'return await tools.tasks.list({ project: "DEMO" })' }, metadata: { toolCalls: calls }, time: { start: 1 } }
    // OpenCode finishes a script that threw as `completed`, with `error: true` beside its calls.
    : { status: 'completed', input: { code: 'return await tools.tasks.list({ project: "DEMO" })' }, output, metadata: status === 'failed' ? { toolCalls: calls, error: true } : { toolCalls: calls }, time: { start: 1, end: 2 } },
});

const listCall: ScriptCall = { tool: 'tasks.list', status: 'completed', input: { project: 'DEMO', query: 'SELECT title\nFROM tasks;' } };

test('a Code Mode script that made one call shows as the row of that tool\'s rule', async () => {
  const { container, render, dispose } = mountToolPart();
  const ruleShows = () => container.textContent?.includes('Tasks for DEMO') === true;

  try {
    useGuestsStore.setState({ status: 'ready', guests: [], runtimeKey: 'test' });
    // Without a rule the call keeps its own name and the source is opt-in.
    await render(script([listCall], JSON.stringify(tasksOutput, null, 2)));
    expect(ruleShows()).toBe(false);
    expect(container.querySelector('table')).toBeNull();
    expect(container.textContent).toContain('Script code');
    expect(container.textContent).not.toContain('tools.tasks.list');

    await act(async () => {
      useGuestsStore.getState().replaceCatalog([directRuleGuest], 'test');
    });
    expect(ruleShows()).toBe(true);
    expect(container.textContent).toContain('2 open');
    expect(container.querySelector('use[href="#oc-checkbox-circle"]')).not.toBeNull();
    expect(container.querySelector('.tool-input-surface code')?.textContent).toBe('SELECT title\nFROM tasks;');
    expect(tableRows(container)).toEqual([
      ['DEMO-1', 'Write docs', 'Ada'],
      ['DEMO-2', 'Ship it', ''],
    ]);

    // A running script can still make another call, so it keeps the script row until it has finished.
    await render(script([listCall], '', 'running'));
    expect(ruleShows()).toBe(false);
    const row = container.querySelector('.group\\/tool');
    expect(row).not.toBeNull();
    await render(script([listCall], JSON.stringify(tasksOutput, null, 2)));
    expect(ruleShows()).toBe(true);
    expect(container.querySelector('.group\\/tool')).toBe(row);

    // The script returned something other than the tool's answer: the row keeps its title and shows what came back.
    await render(script([listCall], '2'));
    expect(ruleShows()).toBe(true);
    expect(container.textContent).not.toContain('2 open');
    expect(container.querySelector('table')).toBeNull();
    await render(script([listCall], `${JSON.stringify(tasksOutput, null, 2)}\n\nLogs:\nfetched`));
    expect(ruleShows()).toBe(true);
    expect(container.querySelector('table')).toBeNull();
    expect(container.textContent).toContain('fetched');

    // Several calls, a call without a rule, a failed call, and a script that failed after its call stay script rows.
    await render(script([listCall, { ...listCall, input: { project: 'OTHER' } }], '[]'));
    expect(ruleShows()).toBe(false);
    await render(script([{ ...listCall, tool: 'tasks.remove' }], '{}'));
    expect(ruleShows()).toBe(false);
    await render(script([{ ...listCall, status: 'error' }], 'The backend is down.'));
    expect(ruleShows()).toBe(false);
    expect(container.textContent).toContain('The backend is down.');
    await render(script([listCall], "TypeError: Cannot read properties of undefined (reading 'name')", 'failed'));
    expect(ruleShows()).toBe(false);
    expect(container.textContent).toContain('Script failed');

    // Pausing the extension gives the script row back.
    await render(script([listCall], JSON.stringify(tasksOutput, null, 2)));
    expect(ruleShows()).toBe(true);
    await act(async () => {
      useGuestsStore.getState().replaceCatalog([{ ...directRuleGuest, enabled: false }], 'test');
    });
    expect(ruleShows()).toBe(false);
    expect(container.querySelector('table')).toBeNull();
  } finally {
    await dispose();
  }
});

const issuesGuest = (toolLinkSettings?: Record<string, string>): InstalledGuest => ({
  id: 'issues-demo',
  name: 'Issues Demo',
  icon: 'bug',
  entry: 'panel/index.html',
  capabilities: { requested: [], granted: [] },
  tools: [{
    match: 'issues_*',
    name: 'Issue',
    output: 'card',
    card: {
      label: '{output.key} · {output.type}',
      title: '{output.summary}',
      status: { value: '{output.status}', tones: { 'In Progress': 'info', Blocked: 'error' } },
      fields: [{ label: 'Assignee', value: '{output.assignee.name}' }, { label: 'Priority', value: '{output.priority}' }],
      link: { label: 'Open in tracker', url: 'https://{settings.site}/browse/{output.key}' },
    },
  }],
  ...(toolLinkSettings ? { toolLinkSettings } : {}),
});

const issuePart = (tool: string, output: string, input: ToolInput = {}): ToolPartData => ({
  id: 'prt_issue', sessionID: 'ses_tasks', messageID: 'msg_tasks',
  type: 'tool', tool, callID: 'call_issue',
  state: { status: 'completed', input, output, metadata: {}, time: { start: 1, end: 2 } },
});

const issue = { key: 'DEMO-482', type: 'Bug', summary: 'Login fails after token refresh', status: 'In Progress', assignee: { name: 'Olena K.' }, priority: 'High' };

test('a tool rule draws one input as literal code and hides the ordinary preview only when requested', async () => {
  const { container, render, dispose } = mountToolPart();
  const guest = issuesGuest();
  const [cardRule] = guest.tools ?? [];
  if (!cardRule) throw new Error('Missing card rule');
  const inputCode = { field: 'script', language: 'javascript' };
  const script = 'const label = "<b>Demo</b>";\n  return label;';
  const input = { script, project: 'Preview project' };
  const output = JSON.stringify(issue);
  const readCode = () => container.querySelector('.tool-input-surface code');
  const readPreview = () => container.querySelector('.tool-input-text')?.textContent;
  const previousGuests = useGuestsStore.getState();

  try {
    useGuestsStore.setState({ status: 'ready', runtimeKey: 'test', guests: [{
      ...guest,
      tools: [
        { ...cardRule, match: 'issues_run', inputCode, hideInputPreview: true },
        { ...cardRule, match: 'issues_inspect', inputCode },
        { ...cardRule, match: 'issues_quiet', hideInputPreview: true },
        { ...cardRule, match: 'issues_ansi', inputCode: { ...inputCode, language: 'ANSI' }, hideInputPreview: true },
        cardRule,
      ],
    }] });

    await render(issuePart('issues_run', output, input));
    expect(readCode()?.textContent).toBe(script);
    expect(readCode()?.querySelector('b')).toBeNull();
    expect(readPreview()).toBeUndefined();
    expect(container.querySelector('dd')?.textContent).toBe('Olena K.');

    expect(await loadHighlights()).not.toBeNull();
    const ansi = '\u001b[32mReady\u001b[0m';
    await render(issuePart('issues_ansi', output, { ...input, script: ansi }));
    expect(readCode()?.textContent).toBe(ansi);
    expect(readPreview()).toBeUndefined();

    await render(issuePart('issues_inspect', output, input));
    expect(readCode()?.textContent).toBe(script);
    expect(readPreview()).toContain('Preview project');

    for (const args of [{ project: input.project }, { ...input, script: ['not a string'] }, { ...input, script: ' \n ' }]) {
      await render(issuePart('issues_inspect', output, args));
      expect(readCode()).toBeNull();
      expect(readPreview()).toContain('Preview project');
    }

    for (const tool of ['issues_quiet', 'issues_run']) {
      await render(issuePart(tool, output, { project: input.project }));
      expect(readCode()).toBeNull();
      expect(readPreview()).toBeUndefined();
      expect(container.querySelector('dd')?.textContent).toBe('Olena K.');
    }

    await render(issuePart('issues_get', output, input));
    expect(readCode()).toBeNull();
    expect(readPreview()).toContain('Preview project');
    expect(container.querySelector('dd')?.textContent).toBe('Olena K.');

    await render(issuePart('undeclared_tool', 'Original result', input));
    expect(readCode()).toBeNull();
    expect(readPreview()).toContain('Preview project');
    expect(container.textContent).toContain('Original result');
  } finally {
    await dispose();
    useGuestsStore.setState(previousGuests);
  }
});

const frameMetricsGuest = (withCard: boolean): InstalledGuest => ({
  id: 'metrics-frame-demo',
  name: 'Metrics Frame Demo',
  icon: 'bar-chart-2',
  capabilities: { requested: ['toolFrames'], granted: ['toolFrames'] },
  tools: [{
    match: 'metrics_query',
    name: 'Metrics',
    inputCode: { field: 'query', language: 'sql' },
    output: 'frame',
    frame: { entry: withCard ? 'tool/index.html' : 'tool/no-card.html', height: 160 },
    ...(withCard ? {
      card: {
        label: '{output.series}',
        title: '{output.title}',
        fields: [{ label: 'P99', value: '{output.p99}' }],
      },
    } : {}),
  }],
});

const metricsPart = (
  state: ToolPartData['state'],
  tool = 'metrics_query',
  id = 'prt_metrics',
): ToolPartData => ({
  id,
  sessionID: 'ses_metrics',
  messageID: 'msg_metrics',
  type: 'tool',
  tool,
  callID: `call_${id}`,
  state,
});

const mountExpandableToolPart = () => {
  const happyWindow = new Window({ url: 'http://localhost', settings: { disableIframePageLoading: true } });
  const guestWindow = new Window();
  let nextFrameId = 1;
  const frames = new Map<number, FrameRequestCallback>();
  const requestAnimationFrame = (cb: FrameRequestCallback) => {
    const id = nextFrameId++;
    frames.set(id, cb);
    return id;
  };
  const cancelAnimationFrame = (id: number) => {
    frames.delete(id);
  };
  Object.defineProperty(happyWindow, 'requestAnimationFrame', { configurable: true, writable: true, value: requestAnimationFrame });
  Object.defineProperty(happyWindow, 'cancelAnimationFrame', { configurable: true, writable: true, value: cancelAnimationFrame });
  const globals = {
    window: happyWindow,
    document: happyWindow.document,
    navigator: happyWindow.navigator,
    localStorage: happyWindow.localStorage,
    customElements: happyWindow.customElements,
    Node: happyWindow.Node,
    Text: happyWindow.Text,
    NodeList: happyWindow.NodeList,
    Element: happyWindow.Element,
    HTMLElement: happyWindow.HTMLElement,
    SVGElement: happyWindow.SVGElement,
    MessageEvent: happyWindow.MessageEvent,
    CustomEvent: happyWindow.CustomEvent,
    requestAnimationFrame,
    cancelAnimationFrame,
    getComputedStyle: happyWindow.getComputedStyle.bind(happyWindow),
    ResizeObserver: happyWindow.ResizeObserver,
    MutationObserver: happyWindow.MutationObserver,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const previous = Object.keys(globals).map(
    (name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const,
  );
  for (const [name, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  Reflect.deleteProperty(globalThis, 'IntersectionObserver');
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  const sdk = OpenCode.make({
    baseUrl: 'http://localhost',
    fetch: async () => new Response('[]', { headers: { 'Content-Type': 'application/json' } }),
  });
  const flushFrames = async () => {
    for (let tick = 0; tick < 6; tick += 1) {
      const pending = Array.from(frames.entries());
      frames.clear();
      await act(async () => {
        for (const [, cb] of pending) cb(performance.now());
        await Promise.resolve();
      });
    }
  };
  const render = async (shown: ToolPartData, isExpanded = true) => {
    await act(async () => {
      root.render(
        <SyncProvider sdk={sdk} directory="">
          <I18nProvider>
            <ThemeSystemContext.Provider value={themeContext}>
              <ChatColumnSessionContext.Provider value={{ sessionId: 'ses_metrics', directory: '/work/metrics' }}>
                <ToolPart part={shown} isExpanded={isExpanded} isMobile={false} onToggle={() => {}} />
              </ChatColumnSessionContext.Provider>
            </ThemeSystemContext.Provider>
          </I18nProvider>
        </SyncProvider>,
      );
    });
    await flushFrames();
  };
  const dispose = async () => {
    await act(async () => { root.unmount(); });
    await happyWindow.happyDOM.abort();
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  };
  return { container, guestWindow, render, dispose };
};

test('output: frame mounts for completed, empty-output error, and Code Mode unwrap while preserving host inputCode and error callout', async () => {
  const { container, guestWindow, render, dispose } = mountExpandableToolPart();
  const messages: HostMessage[] = [];
  const postSpy = spyOn(guestWindow, 'postMessage').mockImplementation((data) => {
    messages.push(hostMessageSchema.parse(data));
  });
  const grantCalls: string[] = [];
  const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const pathname = new URL(input instanceof Request ? input.url : String(input), 'http://localhost').pathname;
    if (pathname.endsWith('/frame-grant')) {
      grantCalls.push(pathname);
      return Response.json({ grant: 'metrics-grant', expiresAt: Date.now() + 60_000 });
    }
    if (pathname === '/auth/url-token') return Response.json({ token: 'tok', expiresAt: Date.now() + 60_000 });
    return Response.json({ data: [] });
  });

  try {
    const rk = getRuntimeKey();
    useGuestsStore.setState({ status: 'ready', guests: [], runtimeKey: rk });
    await act(async () => {
      useGuestsStore.getState().replaceCatalog([frameMetricsGuest(true)], rk);
    });

    const completedOutput = JSON.stringify({ series: 'api', title: 'API latency', p99: '42ms' });
    await render(metricsPart({
      status: 'completed',
      input: { query: 'SELECT p99 FROM latency;' },
      output: completedOutput,
      metadata: { window: '5m' },
      time: { start: 1, end: 2 },
    }));

    expect(container.querySelector('.tool-input-surface code')?.textContent).toBe('SELECT p99 FROM latency;');
    const iframe = container.querySelector('iframe');
    expect(iframe).not.toBeNull();
    Object.defineProperty(iframe!, 'contentWindow', { configurable: true, value: guestWindow });
    const completedSource = iframe!.contentWindow;
    await act(async () => {
      window.dispatchEvent(new MessageEvent('message', { source: completedSource, data: { channel: 'openchamber.sdk', v: 1, type: 'hello' } }));
    });
    const completedReady = messages.filter((message) => message.type === 'ready').at(-1);
    expect(completedReady?.type).toBe('ready');
    if (completedReady?.type === 'ready') {
      expect(completedReady.payload.surface).toBe('tool');
      expect(completedReady.payload.tool).toEqual({
        callId: 'call_prt_metrics',
        tool: 'metrics_query',
        status: 'completed',
        input: { query: 'SELECT p99 FROM latency;' },
        output: completedOutput,
        metadata: { window: '5m' },
        error: null,
      });
    }

    await render(metricsPart({
      status: 'error',
      input: { query: 'SELECT * FROM missing;' },
      error: 'Series not found',
      metadata: {},
      time: { start: 1, end: 2 },
    }, 'metrics_query', 'prt_metrics_err'));

    expect(container.textContent).toContain('Series not found');
    const errIframe = container.querySelector('iframe');
    expect(errIframe).not.toBeNull();
    Object.defineProperty(errIframe!, 'contentWindow', { configurable: true, value: guestWindow });
    const errSource = errIframe!.contentWindow;
    await act(async () => {
      window.dispatchEvent(new MessageEvent('message', { source: errSource, data: { channel: 'openchamber.sdk', v: 1, type: 'hello' } }));
    });
    const errReady = messages.filter((message) => message.type === 'ready').at(-1);
    expect(errReady?.type).toBe('ready');
    if (errReady?.type === 'ready') {
      expect(errReady.payload.tool?.status).toBe('error');
      expect(errReady.payload.tool?.output).toBeNull();
      expect(errReady.payload.tool?.error).toBe('Series not found');
    }

    await render(script(
      [{ tool: 'metrics.query', status: 'completed', input: { query: 'SELECT 1;' } }],
      completedOutput,
    ));
    const scriptIframe = container.querySelector('iframe');
    expect(scriptIframe).not.toBeNull();
    Object.defineProperty(scriptIframe!, 'contentWindow', { configurable: true, value: guestWindow });
    const scriptSource = scriptIframe!.contentWindow;
    await act(async () => {
      window.dispatchEvent(new MessageEvent('message', { source: scriptSource, data: { channel: 'openchamber.sdk', v: 1, type: 'hello' } }));
    });
    const scriptReady = messages.filter((message) => message.type === 'ready').at(-1);
    expect(scriptReady?.type).toBe('ready');
    if (scriptReady?.type === 'ready') {
      expect(scriptReady.payload.tool?.tool).toBe('metrics_query');
      expect(scriptReady.payload.tool?.input).toEqual({ query: 'SELECT 1;' });
    }
    expect(grantCalls.length).toBeGreaterThan(0);
  } finally {
    postSpy.mockRestore();
    fetchSpy.mockRestore();
    await dispose();
  }
});

test('output: frame bails out before mount on >4 MiB oversize, latches card fallback on load error, and keeps retry without card', async () => {
  const { container, render, dispose } = mountExpandableToolPart();
  let failGrants = true;
  let grantRequests = 0;
  const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const pathname = new URL(input instanceof Request ? input.url : String(input), 'http://localhost').pathname;
    if (pathname.endsWith('/frame-grant')) {
      grantRequests += 1;
      if (failGrants) return new Response('unavailable', { status: 500 });
      return Response.json({ grant: 'recovered-grant', expiresAt: Date.now() + 60_000 });
    }
    if (pathname === '/auth/url-token') return Response.json({ token: 'tok', expiresAt: Date.now() + 60_000 });
    return Response.json({ data: [] });
  });

  try {
    const rk = getRuntimeKey();
    useGuestsStore.setState({ status: 'ready', guests: [], runtimeKey: rk });
    await act(async () => {
      useGuestsStore.getState().replaceCatalog([frameMetricsGuest(true)], rk);
    });

    const oversizeJson = JSON.stringify({
      series: 'huge',
      title: 'Huge result',
      p99: '99ms',
      blob: 'a'.repeat(GUEST_TOOL_PAYLOAD_MAX + 128),
    });
    await render(metricsPart({
      status: 'completed',
      input: { query: 'SELECT *' },
      output: oversizeJson,
      metadata: {},
      time: { start: 1, end: 2 },
    }, 'metrics_query', 'prt_oversize'));

    expect(grantRequests).toBe(0);
    expect(container.querySelector('iframe')).toBeNull();
    expect(container.textContent).toContain('Huge result');
    expect(container.textContent).toContain('99ms');

    const smallJson = JSON.stringify({ series: 'api', title: 'Card fallback title', p99: '15ms' });
    const failingPart = metricsPart({
      status: 'completed',
      input: { query: 'SELECT 1' },
      output: smallJson,
      metadata: {},
      time: { start: 1, end: 2 },
    }, 'metrics_query', 'prt_load_err');
    await render(failingPart, true);

    expect(grantRequests).toBe(1);
    expect(container.querySelector('iframe')).toBeNull();
    expect(container.textContent).toContain('Card fallback title');

    failGrants = false;
    await render(failingPart, true);
    expect(grantRequests).toBe(1);
    expect(container.querySelector('iframe')).toBeNull();
    expect(container.textContent).toContain('Card fallback title');

    await render(failingPart, false);
    await render(failingPart, true);
    expect(grantRequests).toBe(2);
    expect(container.querySelector('iframe')).not.toBeNull();

    failGrants = true;
    await act(async () => {
      useGuestsStore.getState().replaceCatalog([frameMetricsGuest(false)], rk);
    });
    await render(metricsPart({
      status: 'completed',
      input: { query: 'SELECT 2' },
      output: smallJson,
      metadata: {},
      time: { start: 1, end: 2 },
    }, 'metrics_query', 'prt_no_card'), true);

    expect(container.querySelector('iframe')).toBeNull();
    expect(container.textContent).toContain('This block failed to load.');
    const retryButton = Array.from(container.querySelectorAll('button')).find((btn) => btn.textContent === 'Try again');
    expect(retryButton).toBeDefined();

    failGrants = false;
    await act(async () => { retryButton?.click(); });
    expect(container.querySelector('iframe')).not.toBeNull();
  } finally {
    fetchSpy.mockRestore();
    await dispose();
  }
});

test('a declared card draws the output as a card, an array as a list, and anything else as before', async () => {
  const { container, render, dispose } = mountToolPart();
  const link = () => container.querySelector('a[href^="https://"]');
  const badge = (text: string) => Array.from(container.querySelectorAll('span')).find((node) => node.textContent === text);

  try {
    useGuestsStore.setState({ status: 'ready', guests: [], runtimeKey: 'test' });
    await act(async () => {
      useGuestsStore.getState().replaceCatalog([issuesGuest({ site: 'acme.example' })], 'test');
    });

    await render(issuePart('issues_get', JSON.stringify(issue)));
    expect(container.textContent).toContain('DEMO-482 · Bug');
    expect(container.textContent).toContain('Login fails after token refresh');
    expect(Array.from(container.querySelectorAll('dt')).map((node) => node.textContent)).toEqual(['Assignee', 'Priority']);
    expect(Array.from(container.querySelectorAll('dd')).map((node) => node.textContent)).toEqual(['Olena K.', 'High']);
    expect(badge('In Progress')?.className).toContain('--status-info-background');
    expect(link()?.getAttribute('href')).toBe('https://acme.example/browse/DEMO-482');
    expect(link()?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(link()?.textContent).toBe('Open in tracker');
    // The raw answer is not drawn beside the card.
    expect(container.textContent).not.toContain('"summary"');
    // Each text takes its own direction, so a value in another script reads in its own order.
    const texts = ['DEMO-482 · Bug', 'In Progress', 'Login fails after token refresh', 'Assignee', 'Olena K.', 'Open in tracker'];
    const shown = Array.from(container.querySelectorAll('span, div, dt, dd'));
    expect(texts.map((text) => shown.find((node) => node.textContent === text && node.children.length === 0)?.getAttribute('dir'))).toEqual(texts.map(() => 'auto'));

    // The saved setting changed: the catalog brings the new value and the link follows it.
    await act(async () => {
      useGuestsStore.getState().replaceCatalog([issuesGuest({ site: 'other.example' })], 'test');
    });
    expect(link()?.getAttribute('href')).toBe('https://other.example/browse/DEMO-482');
    // No value saved: the card stays, the link goes.
    await act(async () => {
      useGuestsStore.getState().replaceCatalog([issuesGuest()], 'test');
    });
    expect(container.textContent).toContain('Login fails after token refresh');
    expect(link()).toBeNull();

    // A missing path hides its part; a status without a mapping is neutral.
    await render(issuePart('issues_get', JSON.stringify({ key: 'DEMO-470', summary: 'Billing export misses refunds', status: 'To Do' })));
    expect(container.querySelectorAll('dt')).toHaveLength(0);
    expect(badge('To Do')?.className).toContain('oc-tile-inset');

    // An array, or an `items` array, is a list: one row per item, the first field beside the status, no link.
    await act(async () => {
      useGuestsStore.getState().replaceCatalog([issuesGuest({ site: 'acme.example' })], 'test');
    });
    const blocked = { key: 'DEMO-477', summary: 'Rate limiter drops webhook retries', status: 'Blocked', assignee: { name: 'Ada L.' }, priority: 'Low' };
    for (const output of [[issue, blocked], { total: 2, items: [issue, blocked] }]) {
      await render(issuePart('issues_search', JSON.stringify(output)));
      const rows = Array.from(container.querySelectorAll('li'));
      expect(rows.map((row) => Array.from(row.children).map((cell) => cell.textContent))).toEqual([
        ['DEMO-482 · Bug', 'Login fails after token refresh', 'Olena K.', 'In Progress'],
        ['DEMO-477 ·', 'Rate limiter drops webhook retries', 'Ada L.', 'Blocked'],
      ]);
      expect(badge('Blocked')?.className).toContain('--status-error-background');
      expect(rows.flatMap((row) => Array.from(row.children).map((cell) => cell.getAttribute('dir')))).toEqual(Array.from({ length: 8 }, () => 'auto'));
      expect(link()).toBeNull();
      expect(container.textContent).not.toContain('High');
    }

    // An item without a title: its first field is the row's text, in the cell no width hides.
    await render(issuePart('issues_search', JSON.stringify([{ assignee: { name: 'Ada L.' }, priority: 'Low' }, blocked])));
    const cells = Array.from(container.querySelectorAll('li')).map((row) => Array.from(row.children));
    expect(cells.map((row) => row.map((cell) => cell.textContent))).toEqual([['Ada L.'], ['DEMO-477 ·', 'Rate limiter drops webhook retries', 'Ada L.', 'Blocked']]);
    expect(cells[0]?.[0]?.getAttribute('title')).toBe('Assignee: Ada L.');
    expect([cells[0]?.[0], cells[1]?.[2]].map((cell) => cell?.className.includes('hidden'))).toEqual([false, true]);

    // Nothing the card names is in the answer, or the answer is not JSON: the output shows as it would without the rule.
    await render(issuePart('issues_get', JSON.stringify({ message: 'No such issue' })));
    expect(container.querySelector('li, dl')).toBeNull();
    expect(container.textContent).toContain('No such issue');
    await render(issuePart('issues_get', 'Issue DEMO-1 was not found.'));
    expect(container.querySelector('li, dl')).toBeNull();
    expect(container.textContent).toContain('Issue DEMO-1 was not found.');
  } finally {
    await dispose();
  }
});

const openingIssuesGuest = (attach?: 'dialog'): InstalledGuest => {
  const guest = issuesGuest();
  const rule = guest.tools![0]!;
  return { ...guest, ...(attach ? { attach } : {}), tools: [{ ...rule, card: { ...rule.card!, open: { label: 'Open issue', item: '{output.key}' } } }] };
};

test('a card\'s open control hands over the tool name its rule matched, for a direct call and a one-call script alike', async () => {
  const { container, render, dispose } = mountToolPart();
  const openButton = () => Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Open issue');
  const { currentDirectory } = useDirectoryStore.getState();
  const toastError = spyOn(toast, 'error').mockImplementation(() => 'test-toast');
  const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('', { status: 404 }));

  try {
    useDirectoryStore.setState({ currentDirectory: '' });
    useGuestsStore.setState({ status: 'ready', guests: [], runtimeKey: 'test' });
    await act(async () => {
      useGuestsStore.getState().replaceCatalog([openingIssuesGuest('dialog')], 'test');
    });
    const opened = [];
    for (const shown of [issuePart('issues_get', JSON.stringify(issue)), script([{ tool: 'issues.get', status: 'completed' }], JSON.stringify(issue))]) {
      await render(shown);
      useGuestDialogStore.getState().close();
      await act(async () => { openButton()?.click(); });
      opened.push(useGuestDialogStore.getState().request);
    }
    const item = { kind: 'tool', tool: 'issues_get', value: 'DEMO-482' };
    expect(opened).toEqual([{ guestId: 'issues-demo', item }, { guestId: 'issues-demo', item }]);

    // A rail panel opens beside a chat or project: without a folder in view the card has no button.
    await act(async () => {
      useGuestsStore.getState().replaceCatalog([openingIssuesGuest()], 'test');
    });
    await render(issuePart('issues_get', JSON.stringify(issue)));
    expect(openButton()).toBeUndefined();
    await act(async () => { useDirectoryStore.setState({ currentDirectory: '/work/demo' }); });
    expect(openButton()).toBeDefined();

    // A chat pinned beside the view shows another folder's session: the panel there belongs to the view, so no button.
    await render(issuePart('issues_get', JSON.stringify(issue)), { sessionId: 'ses_other', directory: '/work/other' });
    expect(openButton()).toBeUndefined();
    await render(issuePart('issues_get', JSON.stringify(issue)), { sessionId: 'ses_same', directory: '/work/demo' });
    expect(openButton()).toBeDefined();
    // The detached panel window follows the view's folder; a chat tab there from another folder has no button either.
    await act(async () => { useContextWindowStore.setState({ followedDirectory: '/work/demo' }); });
    await render(issuePart('issues_get', JSON.stringify(issue)), { sessionId: 'ses_other', directory: '/work/other' });
    expect(openButton()).toBeUndefined();
    await render(issuePart('issues_get', JSON.stringify(issue)), { sessionId: 'ses_same', directory: '/work/demo' });
    expect(openButton()).toBeDefined();
    await act(async () => { useContextWindowStore.setState({ followedDirectory: null }); });

    // A second click while the panel has not taken the first item yet replaces it; only the latest click can fail aloud.
    await act(async () => { openButton()?.click(); });
    await act(async () => { openButton()?.click(); });
    expect(toastError).not.toHaveBeenCalled();
    await act(async () => { useGuestItemStore.getState().pendingItemByGuest['issues-demo']?.finish?.('failed'); });
    expect(toastError.mock.calls.map(([message]) => message)).toEqual(['Couldn\'t open this in Issues Demo.']);

    // A claimed link or the extension's own openSurface replacing a waiting card item opened the panel: no error for the card.
    await act(async () => { openButton()?.click(); });
    await act(async () => { useGuestItemStore.getState().setPendingItem('issues-demo', { kind: 'link', identifier: 'DEMO-9' }); });
    expect(toastError).toHaveBeenCalledTimes(1);
    expect(useGuestItemStore.getState().takePendingItem('issues-demo')?.item).toEqual({ kind: 'link', identifier: 'DEMO-9' });

    // A package SVG icon is fetched for the open control only: a card without one asks for nothing.
    const iconFetches = () => fetchSpy.mock.calls.filter(([input]) => String(input instanceof Request ? input.url : input).includes('/api/guests/issues-demo/icon.svg')).length;
    const withSvgIcon = (guest: InstalledGuest): InstalledGuest => ({ ...guest, icon: 'icon.svg', tools: [{ ...guest.tools![0]!, icon: 'bug' }] });
    await act(async () => {
      useGuestsStore.getState().replaceCatalog([withSvgIcon(issuesGuest())], 'test');
    });
    await render(issuePart('issues_get', JSON.stringify(issue)));
    expect(iconFetches()).toBe(0);
    await act(async () => {
      useGuestsStore.getState().replaceCatalog([withSvgIcon(openingIssuesGuest())], 'test');
    });
    expect(openButton()).toBeDefined();
    expect(iconFetches()).toBe(1);
  } finally {
    useContextWindowStore.setState({ followedDirectory: null });
    fetchSpy.mockRestore();
    toastError.mockRestore();
    await dispose();
    useGuestDialogStore.getState().close();
    useDirectoryStore.setState({ currentDirectory });
  }
});
