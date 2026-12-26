import { act } from 'react';
import { expect, test } from 'bun:test';
import { createRoot } from 'react-dom/client';
import { Window } from 'happy-dom';
import { OpenCode } from '@opencode/client';
import type { JsonValue, ToolPart as ToolPartData } from '@/lib/opencode/model';
import { SyncProvider } from '@/sync/sync-context';
import { I18nProvider } from '@/lib/i18n';
import { ThemeSystemContext, type ThemeContextValue } from '@/contexts/theme-system-context';
import { getDefaultTheme } from '@/lib/theme/themes';
import { useGuestsStore } from '@/lib/guests/store';

const { default: ToolPart } = await import('./ToolPart');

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

const part: ToolPartData = {
  id: 'prt_execute', sessionID: 'ses_exec', messageID: 'msg_exec',
  type: 'tool', tool: 'execute', callID: 'call_exec',
  state: {
    status: 'completed',
    input: { code: 'const issues = await linear.list_issues({ teamId: "OPE" });\nreturn issues;' },
    output: '{"count":3}',
    metadata: {
      truncated: true,
      outputPath: '/tmp/oc-script-output.json',
      toolCalls: [
        { tool: 'linear.list_issues', status: 'completed', input: { teamId: 'OPE' } },
        { tool: 'linear.list_issues', status: 'error', input: { teamId: 'OPE' } },
        { tool: 'openchamber_web', status: 'completed', input: { action: 'browser.open' } },
        { tool: 'openchamber_web', status: 'completed', input: { action: 'browser.capture' } },
        { tool: 'opencode.worktree_list', status: 'completed', input: {} },
        { tool: 'opencode.session_rename', status: 'error', input: { title: 'x' } },
      ],
    },
    time: { start: 1, end: 2 },
  },
};

test('a Code Mode call shows its script, the tools it called, and the truncation note', async () => {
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

  try {
    useGuestsStore.setState({ status: 'ready', guests: [], runtimeKey: 'test' });
    await act(async () => {
      root.render(
        <SyncProvider sdk={sdk} directory="">
          <I18nProvider>
            <ThemeSystemContext.Provider value={themeContext}>
              <ToolPart part={part} isExpanded isMobile={false} onToggle={() => {}} />
            </ThemeSystemContext.Provider>
          </I18nProvider>
        </SyncProvider>,
      );
    });

    expect(container.textContent).toContain('Actions');
    expect(container.textContent).not.toContain('execute');
    expect(container.querySelector('use[href="#oc-braces"]')).not.toBeNull();

    // The description names the called tools, deduplicated and counted.
    expect(container.textContent).toContain('Linear.list issues ×2');
    expect(container.textContent).toContain('Failed ×2');
    // The failed OpenCode call (session_rename) keeps its tool's name: its verb would claim it happened.

    const calls = container.querySelectorAll<HTMLButtonElement>('button[aria-expanded]');
    expect(calls).toHaveLength(6);
    expect(container.textContent).not.toContain('teamId');
    await act(async () => { calls[1].click(); });
    expect(container.textContent).toContain('teamId');
    expect(container.textContent).not.toContain('const issues');
    expect(container.textContent).toContain('Output was truncated');
    expect(container.textContent).toContain('/tmp/oc-script-output.json');

    // Even calls within a single namespace form a group.
    const namespacePart: ToolPartData = {
      ...part,
      id: 'prt_namespace',
      state: {
        status: 'completed',
        input: { code: 'await tools.opencode.worktree_list({})' },
        output: '"done"',
        metadata: {
          toolCalls: [
            { tool: 'opencode.worktree_list', status: 'completed', input: {} },
            { tool: 'opencode.session_rename', status: 'completed', input: { title: 'x' } },
          ],
        },
        time: { start: 1, end: 2 },
      },
    };
    await act(async () => {
      root.render(
        <SyncProvider sdk={sdk} directory="">
          <I18nProvider>
            <ThemeSystemContext.Provider value={themeContext}>
              <ToolPart part={namespacePart} isExpanded={false} isMobile={false} onToggle={() => {}} />
            </ThemeSystemContext.Provider>
          </I18nProvider>
        </SyncProvider>,
      );
    });
    expect(container.textContent).toContain('Listed worktrees, Renamed the session');
    expect(container.textContent).not.toContain('Script');
    expect(container.textContent).toContain('Actions');

    const failing: ToolPartData = {
      ...part,
      id: 'prt_failing',
      state: {
        status: 'running', input: { code: 'return true' }, time: { start: 1 },
        metadata: { toolCalls: [{
          tool: 'openchamber', status: 'running', input: { action: 'session.send', parameters: { prompt: 'Go' } },
          metadata: { openchamber: { action: 'session.send', schemaVersion: 1, ok: false } },
        }] },
      },
    };
    await act(async () => {
      root.render(<SyncProvider sdk={sdk} directory=""><I18nProvider>
        <ThemeSystemContext.Provider value={themeContext}>
          <ToolPart key={failing.id} part={failing} isExpanded={false} isMobile={false} onToggle={() => {}} />
        </ThemeSystemContext.Provider>
      </I18nProvider></SyncProvider>);
    });
    expect(container.textContent).toContain('session.send');
    expect(container.textContent).not.toContain('Sent a prompt');

    const squadCall = (action: string) => ({
      tool: 'openchamber', status: 'completed', input: { action, parameters: { squadId: 'squad_1' } },
      metadata: { openchamber: { action, schemaVersion: 1, ok: true } },
    });
    const squadPart: ToolPartData = {
      ...part,
      id: 'prt_squad',
      state: {
        status: 'completed', input: { code: 'return true' }, output: 'true', time: { start: 1, end: 2 },
        metadata: { toolCalls: ['squad.status', 'squad.result', 'squad.result'].map(squadCall) },
      },
    };
    await act(async () => {
      root.render(<SyncProvider sdk={sdk} directory=""><I18nProvider>
        <ThemeSystemContext.Provider value={themeContext}>
          <ToolPart key={squadPart.id} part={squadPart} isExpanded={false} isMobile={false} onToggle={() => {}} />
        </ThemeSystemContext.Provider>
      </I18nProvider></SyncProvider>);
    });
    expect(container.textContent).toContain('Checked a squad, Read squad results ×2');

    for (const ok of [true, false, undefined]) {
      const action = 'session.send';
      const prompt = `Review the menu.\n${'x'.repeat(200)} End of the message.`;
      const send: ToolPartData = {
        ...part,
        id: `send-${ok}`,
        state: {
          status: 'completed', input: { code: 'return true' }, output: 'true', time: { start: 1, end: 2 },
          metadata: { toolCalls: [{
            tool: 'openchamber', status: 'completed', input: { action, parameters: { sessionId: 'ses_target', prompt } },
            metadata: ok === undefined ? {} : { openchamber: { action, schemaVersion: 1, ok } },
          }] },
        },
      };
      await act(async () => {
        root.render(<SyncProvider sdk={sdk} directory=""><I18nProvider>
          <ThemeSystemContext.Provider value={themeContext}>
            <ToolPart key={send.id} part={send} isExpanded isMobile={false} onToggle={() => {}} />
          </ThemeSystemContext.Provider>
        </I18nProvider></SyncProvider>);
      });
      expect(container.textContent).toContain('ses_target');
      expect(container.textContent).toContain(prompt);
      expect(container.textContent).not.toContain('true');
      expect(container.textContent).toContain(ok === undefined ? 'Sending was not confirmed.' : ok ? 'Sent a prompt' : 'Failed');
    }

    // OpenChamber actions draw their own view of the answer, never the envelope's JSON.
    const views: Array<[string, string, { [key: string]: JsonValue }, string[]]> = [
      ['openchamber_memory', 'memory.read', { memory: { memoryId: 'm1', title: 'Telemetry caveats', type: 'reference', scope: 'project', body: 'Counts are per install.' } }, ['Read a memory', 'Reference · This project', 'Telemetry caveats', 'Counts are per install.', 'Show the raw answer']],
      ['openchamber', 'session.messages', { sessionId: 'ses_x', directory: '/repo', role: 'all', messages: [{ id: 'b', role: 'assistant', createdAt: 2, completedAt: 3, model: 'a/b', text: 'Fixed the cookie.' }] }, ['Agent · a/b', 'Fixed the cookie.', 'Open session']],
      ['openchamber', 'pr.watch', { watching: { url: 'https://github.com/a/b/pull/7', number: 7, title: 'Fix login', status: 'pending' }, next: 'x' }, ['#7 Fix login', 'Checks running']],
      ['openchamber', 'wait.start', { waiting: { waitId: 'wait_1', source: 'timer', extension: 'OpenChamber', title: 'Timer', label: '20 min', args: { minutes: 20 }, status: 'waiting' }, next: 'x' }, ['Timer · 20 min']],
      ['openchamber', 'wait.start', { waiting: { waitId: 'wait_2', source: 'kit/deploy', extension: 'Deploy Kit', title: 'Deploy', label: 'prod', args: {}, status: 'waiting' }, next: 'x' }, ['Deploy (prod)', 'Deploy Kit']],
      ['openchamber', 'wait.list', { waiting: [{ waitId: 'https://github.com/a/b/pull/7', source: 'pr', extension: 'OpenChamber', title: '#7 Fix login', label: 'failed', args: { url: 'https://github.com/a/b/pull/7' }, status: 'waiting' }], sources: [{ source: 'timer', extension: 'OpenChamber', title: 'Timer' }, { source: 'pr', extension: 'OpenChamber', title: 'Pull request' }] }, ['Waiting on', '#7 Fix login', 'Can wait on', 'Timer', 'Pull request']],
      ['openchamber_web', 'browser.inspect', { ok: true, selector: '#save', tag: 'button', label: 'Save', styles: { color: 'red' } }, ['button · Save', '#save', 'color', 'red']],
      ['openchamber_web', 'browser.scroll', { ok: true, scrollY: 400, maxScrollY: 1200, atTop: false, atBottom: false }, ['Position', '400 of 1200 px']],
      ['openchamber_workflow', 'workflow.check', { name: 'audit-routes', description: 'Audit every route', phases: ['Find', 'Audit'], limits: { concurrentAgents: 8, agentsPerRun: 200 } }, ['audit-routes', 'Audit every route', '1. Find', '2. Audit']],
      ['openchamber_workflow', 'workflow.status', { id: 'run_1', parentSessionId: 'ses_exec', directory: '/repo', name: 'audit-routes', description: 'Audit every route', state: 'running', attempt: 1, createdAt: 1, currentPhase: 'Audit', phases: ['Find', 'Audit'], agents: [{ key: 'a', label: 'One', phase: 'Audit', state: 'completed' }, { key: 'b', label: 'Two', phase: 'Audit', state: 'running' }], logs: [] }, ['Running', 'Audit', '1 of 2 done']],
      ['openchamber_workflow', 'workflow.result', { runId: 'run_1', state: 'completed', result: 'Two routes lack auth.' }, ['Done', 'Two routes lack auth.']],
      ['openchamber_workflow', 'workflow.list', { workflows: [{ name: 'audit-routes', description: 'Audit every route' }], runs: [{ runId: 'run_1', name: 'audit-routes', state: 'failed', createdAt: 1 }] }, ['Saved', 'Runs', 'Failed']],
    ];
    for (const [tool, action, data, expected] of views) {
      const viewPart: ToolPartData = {
        ...part,
        id: `prt_${action}`,
        state: {
          status: 'completed',
          input: { code: 'return await tools.x()' },
          output: JSON.stringify({ schemaVersion: 1, ok: true, action, data }),
          metadata: { toolCalls: [{ tool, status: 'completed', input: { action, parameters: {} } }] },
          time: { start: 1, end: 2 },
        },
      };
      await act(async () => {
        root.render(
          <SyncProvider sdk={sdk} directory="">
            <I18nProvider>
              <ThemeSystemContext.Provider value={themeContext}>
                <ToolPart key={viewPart.id} part={viewPart} isExpanded isMobile={false} onToggle={() => {}} />
              </ThemeSystemContext.Provider>
            </I18nProvider>
          </SyncProvider>,
        );
      });
      for (const text of expected) expect(container.textContent).toContain(text);
      expect(container.textContent).not.toContain('schemaVersion');
    }
  } finally {
    await act(async () => { root.unmount(); });
    await happyWindow.happyDOM.abort();
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
});
