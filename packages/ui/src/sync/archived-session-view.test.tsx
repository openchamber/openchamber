import { act, useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { OpenCode } from '@opencode/client';
import type { Message, Metadata, Session, ToolPart } from '@/lib/opencode/model';
import { opencodeClient } from '@/lib/opencode/client';
import { useToolContentCompletion } from '@/hooks/useToolContentCompletion';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { SyncProvider, useDirectorySync, useParentSession, useSessionMessageRecords } from './sync-context';
import { getSyncChildStores } from './sync-refs';
import { useSync } from './use-sync';

// Reads in flight are shared per directory for the module's lifetime, so each test opens its own.
let directory = '';
let opened = 0;
const ID = 'ses_archived';
const OUTPUT = 'the whole output';

const active = (): Session => ({
  id: ID, projectID: 'project', directory, title: 'Archived', cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 5 },
});
const archived = (): Session => ({ ...active(), time: { created: 1, updated: 5, archived: 5 } });
const first: Message = { id: 'msg_1', sessionID: ID, role: 'user', time: { created: 1 } };
const reply: Message = {
  id: 'msg_2', sessionID: ID, role: 'assistant', time: { created: 2, completed: 3 },
  modelID: 'model', providerID: 'provider', agent: 'build',
};
const second: Message = { id: 'msg_3', sessionID: ID, role: 'user', time: { created: 4 } };
const tool = (output: string, metadata: Metadata): ToolPart => ({
  id: 'prt_tool', sessionID: ID, messageID: reply.id, type: 'tool', tool: 'bash', callID: 'call',
  state: { status: 'completed', input: { command: 'ls' }, output, metadata, time: { start: 2, end: 3 } },
});
const shell = tool('', { openchamberContentShell: { chars: OUTPUT.length } });

let dom: Window;
let root: Root;
let container: HTMLElement;
let restoreGlobals: () => void;
const sdk = OpenCode.make({ baseUrl: 'http://archived-view.test', fetch: () => new Promise<Response>(() => undefined) });

beforeEach(() => {
  opened += 1;
  directory = `/archived-view-${opened}`;
  dom = new Window({ url: 'http://localhost' });
  const values = {
    window: dom, document: dom.document, navigator: dom.navigator, localStorage: dom.localStorage,
    Node: dom.Node, Element: dom.Element, HTMLElement: dom.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true,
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
  document.body.append(container);
  root = createRoot(container);
  useGlobalSessionsStore.getState().applySnapshot([], []);
});

afterEach(async () => {
  await act(async () => root.unmount());
  useGlobalSessionsStore.getState().applySnapshot([], []);
  restoreGlobals();
  await dom.happyDOM.close();
});

const settle = () => act(async () => { for (let turn = 0; turn < 50; turn += 1) await Promise.resolve(); });
const store = () => getSyncChildStores().ensureChild(directory, { bootstrap: false });
const listed = () => useGlobalSessionsStore.getState().entityById.get(ID);

const ToolRow = ({ part }: { part: ToolPart }) => {
  const completion = useToolContentCompletion(part, true, directory);
  return <p data-status={completion.status}>{part.state.status === 'completed' ? part.state.output : ''}</p>;
};
const Opened = () => {
  const { ensureSessionRenderable } = useSync();
  useEffect(() => { void ensureSessionRenderable(ID); }, [ensureSessionRenderable]);
  const part = useDirectorySync((state) => state.part[reply.id]?.[0], directory);
  return part?.type === 'tool' ? <ToolRow part={part} /> : null;
};
const Parent = () => <p>{useParentSession(ID, directory)?.title ?? 'none'}</p>;
const Transcript = () => <p>{useSessionMessageRecords(ID, directory).map(({ info }) => info.id).join(',')}</p>;

const mount = async (child: React.ReactNode) => {
  const tree = (shown: boolean) => <SyncProvider sdk={sdk} directory={directory}>{shown ? child : null}</SyncProvider>;
  await act(async () => root.render(tree(false)));
  store().setState({
    message: { [ID]: [first, reply, second] },
    part: { [first.id]: [], [reply.id]: [shell], [second.id]: [] },
  });
  await act(async () => root.render(tree(true)));
};

describe('a cold link to an archived session', () => {
  let answer: (session: Session) => void;
  let restore: () => void;
  let toolReads: unknown[][];

  beforeEach(() => {
    const detail = spyOn(opencodeClient, 'getSession').mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    const unscoped = spyOn(opencodeClient, 'getSessionUnscoped').mockResolvedValue(archived());
    const output = spyOn(opencodeClient, 'getToolContentMessage').mockResolvedValue({ info: reply, parts: [tool(OUTPUT, {})] });
    toolReads = output.mock.calls;
    restore = () => { detail.mockRestore(); unscoped.mockRestore(); output.mockRestore(); };
  });
  afterEach(() => restore());

  test('indexes the fetched record outside the live list and completes the expanded shell row', async () => {
    await mount(<Opened />);
    await settle();
    expect(container.querySelector('p')?.dataset.status).toBe('failed');
    expect(listed()).toBeUndefined();

    await act(async () => answer(archived()));
    await settle();

    expect(listed()?.time.archived).toBe(5);
    expect(store().getState().session).toEqual([]);
    expect(toolReads).toEqual([[ID, reply.id, directory]]);
    expect(container.textContent).toBe(OUTPUT);
  });

  test('does not bring back a session deleted while its detail loads', async () => {
    await mount(<Opened />);
    await settle();
    await act(async () => useGlobalSessionsStore.getState().removeSessions([ID]));
    await act(async () => answer(archived()));
    await settle();
    expect(listed()).toBeUndefined();
  });

  test('does not archive again a session restored while its detail loads', async () => {
    await mount(<Opened />);
    await settle();
    await act(async () => useGlobalSessionsStore.getState().upsertSession(active()));
    await act(async () => answer(archived()));
    await settle();
    expect(listed()?.time.archived).toBeUndefined();
  });

  for (const [name, restoreSession] of [
    ['the folder list and the index', () => { useGlobalSessionsStore.getState().upsertSession(active()); store().setState({ session: [active()] }); }],
    ['the folder list alone', () => store().setState({ session: [active()] })],
  ] as const) {
    test(`keeps the live record of a session restored through ${name} while its detail loads`, async () => {
      await mount(<Opened />);
      await settle();
      await act(async () => restoreSession());
      await act(async () => answer(archived()));
      await settle();
      expect(store().getState().session).toEqual([active()]);
    });
  }

  test('marks a record the live list held unchanged since before the read', async () => {
    await mount(null);
    await act(async () => store().setState({ session: [active()] }));
    await act(async () => root.render(<SyncProvider sdk={sdk} directory={directory}><Opened /></SyncProvider>));
    await settle();
    await act(async () => answer(archived()));
    await settle();
    expect(store().getState().session[0]?.time.archived).toBe(5);
  });
});

test('a subsession finds its parent in another folder, live or archived', async () => {
  const parent: Session = { ...active(), id: 'ses_parent', title: 'Parent', directory: `${directory}-parent` };
  await mount(<Parent />);
  const parents = getSyncChildStores().ensureChild(parent.directory, { bootstrap: false });
  await act(async () => {
    store().setState({ session: [{ ...active(), parentID: parent.id }] });
    parents.setState({ session: [parent] });
  });
  expect(container.textContent).toBe('Parent');
  await act(async () => {
    parents.setState({ session: [] });
    useGlobalSessionsStore.getState().upsertSession({ ...parent, title: 'Archived parent', time: { ...parent.time, archived: 6 } });
  });
  expect(container.textContent).toBe('Archived parent');
});

test('a chat mounted before it is shown reads its messages once and follows only when shown', async () => {
  const Waiting = ({ shown }: { shown: boolean }) => (
    <p>{useSessionMessageRecords(ID, directory, { enabled: shown, readsOnceDisabled: true }).map(({ info }) => info.id).join(',')}</p>
  );
  await mount(<Waiting shown={false} />);
  expect(container.textContent).toBe('msg_1,msg_2,msg_3');
  const third: Message = { ...second, id: 'msg_4', time: { created: 5 } };
  await act(async () => store().setState((state) => ({
    message: { ...state.message, [ID]: [first, reply, second, third] }, part: { ...state.part, [third.id]: [] },
  })));
  expect(container.textContent).toBe('msg_1,msg_2,msg_3');
  await act(async () => root.render(<SyncProvider sdk={sdk} directory={directory}><Waiting shown /></SyncProvider>));
  expect(container.textContent).toBe('msg_1,msg_2,msg_3,msg_4');
});

describe('a staged revert of an archived session', () => {
  const publish = (session: Session) => act(async () => useGlobalSessionsStore.getState().upsertSession(session));

  test('changes the visible transcript when it is staged and cleared', async () => {
    await publish(archived());
    await mount(<Transcript />);
    expect(container.textContent).toBe('msg_1,msg_2,msg_3');
    await publish({ ...archived(), revert: { messageID: second.id } });
    expect(container.textContent).toBe('msg_1,msg_2');
    await publish({ ...archived(), revert: undefined });
    expect(container.textContent).toBe('msg_1,msg_2,msg_3');
  });

  test('yields to the marker of the live record', async () => {
    await publish({ ...archived(), revert: { messageID: second.id } });
    await mount(<Transcript />);
    await act(async () => store().setState({ session: [{ ...active(), revert: { messageID: reply.id } }] }));
    expect(container.textContent).toBe('msg_1');
    await act(async () => store().setState({ session: [active()] }));
    expect(container.textContent).toBe('msg_1,msg_2,msg_3');
  });
});
