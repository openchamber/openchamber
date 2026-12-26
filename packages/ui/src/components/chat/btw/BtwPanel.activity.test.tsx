import { act } from 'react';
import { afterEach, beforeEach, expect, test } from 'bun:test';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { OpenCode } from '@opencode/client';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { AssistantFinish, AssistantMessage, Part, Session, UserMessage } from '@/lib/opencode/model';
import { SyncProvider } from '@/sync/sync-context';
import { getSyncChildStores } from '@/sync/sync-refs';
import { I18nProvider } from '@/lib/i18n';
import { ThemeSystemContext, type ThemeContextValue } from '@/contexts/theme-system-context';
import { getDefaultTheme } from '@/lib/theme/themes';
import { ChatColumnSessionContext } from '../chatColumnSession';
import type { BtwPanelState } from './useBtwPanelState';

const { BtwPanel } = await import('./BtwPanel');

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
  isSystemPreference: false,
  setSystemPreference: unexpectedThemeChange,
  themeMode: 'light',
  setThemeMode: unexpectedThemeChange,
  lightThemeId: theme.metadata.id,
  darkThemeId: getDefaultTheme(true).metadata.id,
  setLightThemePreference: unexpectedThemeChange,
  setDarkThemePreference: unexpectedThemeChange,
};

const PARENT_DIRECTORY = '/repo/chat';
const FORK_DIRECTORY = '/repo/chat';
const PARENT_ID = 'ses_parent';
const FORK_ID = 'ses_fork';

const panel: BtwPanelState = {
  parentPromoted: false,
  btwSessionId: FORK_ID,
  btwDirectory: FORK_DIRECTORY,
  boundaryMessageID: null,
  collapsed: false,
  creating: false,
  pending: false,
};

const session: Session = {
  id: FORK_ID,
  parentID: PARENT_ID,
  projectID: 'project',
  directory: FORK_DIRECTORY,
  title: 'btw',
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 20 },
};

const question: UserMessage = { id: 'msg_question', sessionID: FORK_ID, role: 'user', time: { created: 1 } };
const step = (id: string, created: number, finish: AssistantFinish): AssistantMessage => ({
  id,
  sessionID: FORK_ID,
  role: 'assistant',
  time: { created, completed: created + 1 },
  modelID: 'model',
  providerID: 'provider',
  agent: 'build',
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  finish,
});
const bash = (messageID: string, command: string): Part => ({
  id: `prt_${messageID}`,
  sessionID: FORK_ID,
  messageID,
  type: 'tool',
  tool: 'bash',
  callID: `call_${messageID}`,
  state: { status: 'completed', input: { command, description: `Run ${command}` }, output: 'ok', metadata: {}, time: { start: 1, end: 2 } },
});

const messages = [question, step('msg_list', 2, 'tool-calls'), step('msg_status', 4, 'tool-calls'), step('msg_answer', 6, 'stop')];
const parts = {
  [question.id]: [{ id: 'prt_question', sessionID: FORK_ID, messageID: question.id, type: 'text', text: 'check the repo' }],
  msg_list: [bash('msg_list', 'ls')],
  msg_status: [bash('msg_status', 'git status')],
  msg_answer: [{ id: 'prt_answer', sessionID: FORK_ID, messageID: 'msg_answer', type: 'text', text: 'The repo is clean.' }],
} satisfies Record<string, Part[]>;

let happyWindow: Window;
let previous: Array<readonly [string, PropertyDescriptor | undefined]>;
let root: Root;
let container: HTMLElement;

beforeEach(() => {
  happyWindow = new Window({ url: 'http://localhost' });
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
    Event: happyWindow.Event,
    CustomEvent: happyWindow.CustomEvent,
    requestAnimationFrame: happyWindow.requestAnimationFrame.bind(happyWindow),
    cancelAnimationFrame: happyWindow.cancelAnimationFrame.bind(happyWindow),
    getComputedStyle: happyWindow.getComputedStyle.bind(happyWindow),
    ResizeObserver: happyWindow.ResizeObserver,
    MutationObserver: happyWindow.MutationObserver,
    CSS: happyWindow.CSS,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  previous = Object.keys(globals).map(
    (name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const,
  );
  for (const [name, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => { root.unmount(); });
  await happyWindow.happyDOM.abort();
  for (const [name, descriptor] of previous) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
});

const settle = () => act(async () => { await happyWindow.happyDOM.waitUntilComplete(); });

const renderFork = async () => {
  const sdk = OpenCode.make({
    baseUrl: 'http://localhost',
    fetch: async () => new Response('[]', { headers: { 'Content-Type': 'application/json' } }),
  });
  const tree = (showPanel: boolean) => (
    <SyncProvider sdk={sdk} directory={PARENT_DIRECTORY}>
      <I18nProvider>
        <ThemeSystemContext.Provider value={themeContext}>
          <TooltipProvider>
            <ChatColumnSessionContext.Provider value={{ sessionId: PARENT_ID, directory: PARENT_DIRECTORY }}>
              {showPanel ? <BtwPanel parentSessionId={PARENT_ID} panel={panel} hidden={false} onExit={() => {}} /> : null}
            </ChatColumnSessionContext.Provider>
          </TooltipProvider>
        </ThemeSystemContext.Provider>
      </I18nProvider>
    </SyncProvider>
  );
  await act(async () => { root.render(tree(false)); });
  const fork = getSyncChildStores().ensureChild(FORK_DIRECTORY, { bootstrap: false });
  fork.setState({ session: [session], message: { [FORK_ID]: messages }, part: parts });
  await act(async () => { root.render(tree(true)); });
  await settle();
};

const foldButton = () => [...container.querySelectorAll<HTMLButtonElement>('button[aria-expanded]:not([aria-haspopup])')]
  .find((button) => button.closest('[data-transcript]') !== null) ?? null;

test('a finished tool turn in the panel folds its Activity and opens it on click', async () => {
  await renderFork();

  expect(container.textContent).toContain('The repo is clean.');
  const fold = foldButton();
  expect(fold).not.toBeNull();
  expect(fold?.getAttribute('aria-expanded')).toBe('false');
  expect(container.textContent).not.toContain('git status');

  await act(async () => { fold?.click(); });
  await settle();

  expect(foldButton()?.getAttribute('aria-expanded')).toBe('true');
  expect(container.textContent).toContain('git status');

  await act(async () => { foldButton()?.click(); });
  await settle();

  expect(foldButton()?.getAttribute('aria-expanded')).toBe('false');
  expect(container.textContent).not.toContain('git status');
});
