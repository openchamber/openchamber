import { afterEach, beforeEach, expect, test } from 'bun:test';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { OpenCode } from '@opencode/client';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { AssistantMessage, Part, Session, UserMessage } from '@/lib/opencode/model';
import { SyncProvider } from '@/sync/sync-context';
import { getSyncChildStores } from '@/sync/sync-refs';
import { I18nProvider } from '@/lib/i18n';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { getInlineCommentDraftKey, useInlineCommentDraftStore } from '@/stores/useInlineCommentDraftStore';
import { useBtwStore } from '@/stores/useBtwStore';
import { addBtwForwardDrafts, listBtwForwardMessages } from './useBtwForwardToMain';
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
const PARENT_ID = 'ses_parent';
const FORK_ID = 'ses_fork';

const panel: BtwPanelState = {
  parentPromoted: false,
  btwSessionId: FORK_ID,
  btwDirectory: PARENT_DIRECTORY,
  boundaryMessageID: null,
  collapsed: false,
  creating: false,
  pending: false,
};

const session: Session = {
  id: FORK_ID,
  parentID: PARENT_ID,
  projectID: 'project',
  directory: PARENT_DIRECTORY,
  title: 'btw',
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 20 },
};

const question: UserMessage = { id: 'msg_question', sessionID: FORK_ID, role: 'user', time: { created: 1 } };
const answer: AssistantMessage = {
  id: 'msg_answer',
  sessionID: FORK_ID,
  role: 'assistant',
  time: { created: 2, completed: 3 },
  modelID: 'model',
  providerID: 'provider',
  agent: 'build',
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  finish: 'stop',
};
const parts = {
  [question.id]: [{ id: 'prt_question', sessionID: FORK_ID, messageID: question.id, type: 'text', text: 'check the repo' }],
  msg_answer: [{ id: 'prt_answer', sessionID: FORK_ID, messageID: 'msg_answer', type: 'text', text: 'The **repo** is clean.' }],
} satisfies Record<string, Part[]>;

let happyWindow: Window;
let previous: Array<readonly [string, PropertyDescriptor | undefined]>;
let originalFetch: typeof fetch;
let root: Root;
let container: HTMLElement;
const sdk = OpenCode.make({ baseUrl: 'http://btw.test', fetch: () => new Promise<Response>(() => undefined) });

beforeEach(async () => {
  useInlineCommentDraftStore.setState({ drafts: {} });
  useBtwStore.setState({ byParent: {} });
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
  originalFetch = globalThis.fetch;
  globalThis.fetch = () => new Promise<Response>(() => undefined);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(
    <SyncProvider sdk={sdk} directory={PARENT_DIRECTORY}>
      <I18nProvider>
        <ThemeSystemContext.Provider value={themeContext}>
          <TooltipProvider>
            <ChatColumnSessionContext.Provider value={{ sessionId: PARENT_ID, directory: PARENT_DIRECTORY }}>
              <BtwPanel parentSessionId={PARENT_ID} panel={panel} hidden={false} onExit={() => {}} />
            </ChatColumnSessionContext.Provider>
          </TooltipProvider>
        </ThemeSystemContext.Provider>
      </I18nProvider>
    </SyncProvider>,
  ));
});

afterEach(async () => {
  await act(async () => { root.unmount(); });
  globalThis.fetch = originalFetch;
  useInlineCommentDraftStore.setState({ drafts: {} });
  useBtwStore.setState({ byParent: {} });
  for (const [name, descriptor] of previous) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
  void happyWindow.happyDOM.close();
});

const setForkMessages = async (messages: Array<UserMessage | AssistantMessage>, messageParts: Record<string, Part[]>) => {
  const store = getSyncChildStores().getChild(PARENT_DIRECTORY);
  if (!store) throw new Error('Expected mounted directory store');
  await act(async () => store.setState({
    session: [session],
    message: { [FORK_ID]: messages },
    part: messageParts,
  }));
  await act(async () => { await happyWindow.happyDOM.waitUntilComplete(); });
};

const forwardButton = (messageId: string) =>
  container.querySelector<HTMLButtonElement>(`[data-message-id="${messageId}"] button[aria-label="Forward to main chat"]`);

const draftsForParent = () => {
  const key = getInlineCommentDraftKey(getRuntimeKey(), PARENT_DIRECTORY, PARENT_ID);
  return key ? useInlineCommentDraftStore.getState().drafts[key] ?? [] : [];
};

test('forwarding a side-chat prompt and answer drafts a chat quote in the parent composer and collapses the panel', async () => {
  await setForkMessages([question, answer], parts);

  const askForward = forwardButton(question.id);
  const answerForward = forwardButton(answer.id);
  expect(askForward).not.toBeNull();
  expect(answerForward).not.toBeNull();

  await act(async () => { askForward?.click(); });
  expect(draftsForParent()).toHaveLength(1);
  const asked = draftsForParent()[0]!;
  expect(asked.source).toBe('chat-quote');
  expect(asked.sideChat).toBe('user');
  expect(asked.fileLabel).toBe('');
  expect(asked.code).toBe('check the repo');
  expect(asked.text).toBe('');
  expect(useBtwStore.getState().byParent[PARENT_ID]?.collapsed).toBe(true);
  await act(async () => { useBtwStore.setState({ byParent: { [PARENT_ID]: { collapsed: false } } }); });
  await act(async () => { await happyWindow.happyDOM.waitUntilComplete(); });
  const answerForwardAgain = forwardButton(answer.id);
  expect(answerForwardAgain).not.toBeNull();
  await act(async () => { answerForwardAgain?.click(); });
  expect(draftsForParent()).toHaveLength(2);
  const answered = draftsForParent()[1]!;
  expect(answered.source).toBe('chat-quote');
  expect(answered.sideChat).toBe('assistant');
  expect(answered.fileLabel).toBe('');
  expect(answered.code).toBe('The **repo** is clean.');
  expect(answered.text).toBe('');
  expect(useBtwStore.getState().byParent[PARENT_ID]?.collapsed).toBe(true);
});

test('keeps the panel open when the parent draft store has no room', async () => {
  await setForkMessages([question], parts);
  const store = useInlineCommentDraftStore;
  const addDraft = store.getState().addDraft;
  store.setState({ addDraft: () => null });
  try {
    await act(async () => { forwardButton(question.id)?.click(); });
    expect(useBtwStore.getState().byParent[PARENT_ID]?.collapsed).toBeUndefined();
  } finally {
    store.setState({ addDraft });
  }
});

test('header Forward all drafts every completed message in the shown tail and collapses the panel', async () => {
  await setForkMessages([question, answer], parts);
  const forwardAll = container.querySelector<HTMLButtonElement>('button[aria-label="Forward all to main chat"]');
  expect(forwardAll).not.toBeNull();
  expect(forwardAll?.disabled).toBe(false);
  await act(async () => { forwardAll?.click(); });
  expect(draftsForParent().map((draft) => [draft.sideChat, draft.code])).toEqual([
    ['user', 'check the repo'],
    ['assistant', 'The **repo** is clean.'],
  ]);
  expect(useBtwStore.getState().byParent[PARENT_ID]?.collapsed).toBe(true);
});

test('listBtwForwardMessages keeps completed prompts and answers in order', () => {
  const streaming: AssistantMessage = { ...answer, id: 'msg_streaming', time: { created: 2 } };
  const pending: UserMessage = { ...question, id: 'msg_pending', pending: true, steer: true };
  const messages = listBtwForwardMessages([
    { info: question, parts: parts[question.id]! },
    { info: answer, parts: parts[answer.id]! },
    { info: pending, parts: [{ id: 'prt_p', sessionID: FORK_ID, messageID: pending.id, type: 'text', text: 'queued' }] },
    { info: streaming, parts: [{ id: 'prt_s', sessionID: FORK_ID, messageID: streaming.id, type: 'text', text: 'Still going' }] },
  ]);
  expect(messages).toEqual([
    { role: 'user', text: 'check the repo' },
    { role: 'assistant', text: 'The **repo** is clean.' },
  ]);
});

test('batch forwarding writes one quote draft per selected message and rolls back when the store has no room', () => {
  const target = { directory: PARENT_DIRECTORY, sessionKey: PARENT_ID };
  expect(addBtwForwardDrafts(target, [
    { role: 'user', text: 'check the repo' },
    { role: 'assistant', text: 'The repo is clean.' },
  ])).toBe(true);
  expect(draftsForParent().map((draft) => [draft.sideChat, draft.code])).toEqual([
    ['user', 'check the repo'],
    ['assistant', 'The repo is clean.'],
  ]);
  useInlineCommentDraftStore.setState({ drafts: {} });
  const addDraft = useInlineCommentDraftStore.getState().addDraft;
  let calls = 0;
  useInlineCommentDraftStore.setState({ addDraft: (...args) => (++calls === 2 ? null : addDraft(...args)) });
  try {
    expect(addBtwForwardDrafts(target, [
      { role: 'user', text: 'first' },
      { role: 'assistant', text: 'second' },
    ])).toBe(false);
    expect(draftsForParent()).toHaveLength(0);
  } finally {
    useInlineCommentDraftStore.setState({ addDraft });
  }
});

test('a streaming answer and a prompt with no text carry no forward action', async () => {
  const streaming: AssistantMessage = { ...answer, id: 'msg_streaming', time: { created: 2 } };
  const empty: UserMessage = { ...question, id: 'msg_empty' };
  const emptyParts = {
    ...parts,
    [empty.id]: [{ id: 'prt_empty', sessionID: FORK_ID, messageID: empty.id, type: 'text', text: ' ' }],
    [streaming.id]: [{ id: 'prt_streaming', sessionID: FORK_ID, messageID: streaming.id, type: 'text', text: 'Still working' }],
  } satisfies Record<string, Part[]>;
  await act(async () => {
    const store = getSyncChildStores().getChild(PARENT_DIRECTORY);
    if (!store) throw new Error('Expected mounted directory store');
    store.setState({ session: [session], message: { [FORK_ID]: [empty, streaming] }, part: emptyParts });
  });
  await act(async () => {});

  expect(forwardButton(empty.id)).toBeNull();
  expect(forwardButton(streaming.id)).toBeNull();
  const forwardAll = container.querySelector<HTMLButtonElement>('button[aria-label="Forward all to main chat"]');
  expect(forwardAll?.disabled).toBe(true);
});
