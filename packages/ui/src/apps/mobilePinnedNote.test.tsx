import React, { act } from 'react';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createRoot, type Root } from 'react-dom/client';

import { installDom, type TestDom } from '@/components/chat/engine/native/testing/dom';
import type { Session } from '@/lib/opencode/model';

const directory = '/mobile-pinned-note';
const projectId = 'mobile-pinned-note';
const sessionId = 'ses_pinned_note';
// Each test takes its note from its own chat, so a chat one test opened is unknown to the next.
let sourceCount = 0;
let sourceId = '';
const movedId = 'ses_00000000moved';

const projectNotes = () => [
  { id: 'hand', body: 'Written by hand', source: 'manual', pinned: false, createdAt: 2, updatedAt: 2 },
  { id: 'here', body: 'Taken from this chat', source: 'selection', pinned: false, createdAt: 1, updatedAt: 1, origin: { sessionId, messageId: 'msg_source' } },
  { id: 'there', body: 'Taken from another chat', source: 'selection', pinned: false, createdAt: 0, updatedAt: 0, origin: { sessionId: sourceId, messageId: 'msg_there' } },
];

// The chat a note came from, as the server answers for one the session list does not hold.
let sourceAnswer: () => Promise<Response>;
let moveGate: Promise<void> = Promise.resolve();
const moves = new Map<string, { sessionId: string; machine: string; key: string }>();
const missing = () => Response.json({ _tag: 'SessionNotFoundError', sessionID: sourceId, message: 'no such session' }, { status: 404 });

const answer = async (input: Request | string | URL): Promise<Response> => {
  const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost');
  if (url.pathname === '/api/session-knowledge/summary') {
    return Response.json({
      notes: projectNotes().map(({ id, body, origin }) => ({ id, body, origin: origin ?? null })),
      plans: [],
      memory: { global: 0, project: 0 },
    });
  }
  if (url.pathname === `/api/session/${sourceId}`) return sourceAnswer();
  const move = /\/session-moves\/([^/]+)$/.exec(url.pathname)?.[1];
  if (move) await moveGate;
  if (move) return Response.json({ redirect: moves.get(move) ?? null });
  if (url.pathname.startsWith('/api/project-context/')) return Response.json({ notes: projectNotes(), todos: [], plans: [] });
  if (url.pathname.endsWith('/home')) return Response.json({ home: '/home/test' });
  if (url.pathname.endsWith('/location')) return Response.json({ directory, project: { directory } });
  if (url.pathname === '/api/session-warming') return Response.json({ revision: 0, enabled: false, minutes: 60, sessions: [] });
  if (url.pathname.includes('event')) return new Response(new ReadableStream({}), { headers: { 'Content-Type': 'text/event-stream' } });
  return Response.json([]);
};

const session: Session = {
  id: sessionId, projectID: projectId, directory, title: 'Pinned note', cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
  metadata: { openchamber: { project_context_pins: { notes: ['hand', 'here'], plans: [] } } },
};

const otherSession = (id: string): Session => ({ ...session, id, title: id, metadata: {} });

let dom: TestDom;
let root: Root;
let restore: () => void;

const settle = async () => {
  for (let round = 0; round < 60; round += 1) await act(async () => { await Promise.resolve(); });
};
const press = async (element: HTMLElement | null | undefined) => {
  if (!element) throw new Error('Nothing to press');
  await act(async () => element.click());
  await settle();
};
const named = (rootNode: ParentNode | null, name: string) => (
  [...(rootNode?.querySelectorAll<HTMLElement>('button') ?? [])].find((button) => (button.getAttribute('aria-label') ?? button.textContent?.trim()) === name)
);
const sheet = () => document.querySelector<HTMLElement>('#mobile-overlay-root [role="dialog"]');
const workspace = () => document.querySelector<HTMLElement>('[data-test-workspace]');
const openNoteText = () => workspace()?.querySelector('.cm-content')?.textContent ?? null;

const mount = async (variant: 'drawer' | 'panel') => {
  const { ParityProviders } = await import('@/components/chat/engine/native/testing/ParityProviders');
  const { PinnedRow } = await import('@/components/chat/column/PinnedRow');
  const { MobileWorkspaceDrawer } = await import('./MobileWorkspaceDrawer');
  const { useMobileWorkspaceTab } = await import('./useMobileWorkspaceTab');
  const { connectMobileWorkspaceOpener, MobileWorkspaceContext } = await import('@/lib/mobileWorkspaceTabs');
  const { useUIStore } = await import('@/stores/useUIStore');
  const { useSessionUIStore } = await import('@/sync/session-ui-store');
  const { getSyncChildStores } = await import('@/sync/sync-refs');
  const { useProjectsStore } = await import('@/stores/useProjectsStore');
  const { useProjectContextStore } = await import('@/stores/useProjectContextStore');
  const { useGlobalSessionsStore } = await import('@/stores/useGlobalSessionsStore');
  const { resetSessionKnowledge } = await import('@/stores/useSessionKnowledgeStore');
  // The note editor loads on first use; loaded here, it is ready when a note opens.
  await import('@/components/session/project-context/NoteEditor');
  const previousUi = useUIStore.getState();
  const previousSession = useSessionUIStore.getState();
  resetSessionKnowledge();
  useProjectContextStore.getState().reset();

  function Shell() {
    const [open, setOpen] = React.useState(false);
    const { workspaceTab: tab, setWorkspaceTab: setTab, lead } = useMobileWorkspaceTab(setOpen);
    React.useEffect(() => connectMobileWorkspaceOpener((request) => {
      setTab(request.tab);
      setOpen(true);
      return Promise.resolve(true);
    }), [setTab]);
    return (
      <MobileWorkspaceContext.Provider value={open ? tab : null}>
        <PinnedRow draftOpen={false} sessionId={sessionId} directory={directory} carriesDraft={false} canUnpin onReveal={() => {}} />
        <div data-test-workspace="" data-open={open ? 'true' : 'false'}>
          {open ? <MobileWorkspaceDrawer open lead={lead} tab={tab} onTabChange={setTab} onClose={() => setOpen(false)}
            registerPreviewBackHandler={() => {}} pendingChangesDiff={null} pendingChangesCommit={null}
            onOpenPlan={() => {}} onOpenReceivedPage={() => {}} variant={variant} /> : null}
        </div>
      </MobileWorkspaceContext.Provider>
    );
  }

  useUIStore.setState({ isMobile: true, mobileWorkspaceHiddenTabs: ['notes'], projectContextTab: 'todos', projectKnowledgeNoteRequest: null });
  useProjectsStore.setState({ projects: [{ id: projectId, path: directory }] });
  // The app has its session list by the time a chat is on screen.
  useGlobalSessionsStore.setState({ hasLoaded: true, status: 'ready', activeSessions: [session], archivedSessions: [], entityById: new Map([[session.id, session]]) });
  useSessionUIStore.setState({ currentSessionId: sessionId, currentSessionDirectory: directory });
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(<ParityProviders sessionId={sessionId} directory={directory}><Shell /></ParityProviders>));
  await act(async () => getSyncChildStores().ensureChild(directory, { bootstrap: false }).setState({ session: [session] }));
  await settle();
  restore = () => {
    useUIStore.setState(previousUi);
    useSessionUIStore.setState(previousSession);
    useProjectContextStore.getState().reset();
  };
  const { peekMessageFocus } = await import('@/lib/router/messageFocus');
  return { useUIStore, shownMessage: (id = sessionId) => peekMessageFocus(id)?.messageId ?? null };
};

const workspaceOpen = () => workspace()?.getAttribute('data-open') === 'true';

beforeEach(() => {
  sourceCount += 1;
  sourceId = `ses_00000000source${sourceCount}`;
  sourceAnswer = async () => missing();
  moves.clear();
  moveGate = Promise.resolve();
  dom = installDom(answer);
});

afterEach(async () => {
  await act(async () => root.unmount());
  restore();
  await dom.restore();
});

test('a note opened from the pinned row opens in a drawer whose Notes tab is hidden and was never visited, and the tab stays hidden', async () => {
  const { useUIStore } = await mount('drawer');

  await press(document.querySelector<HTMLElement>('[data-pinned-row] button'));
  await press(named(sheet(), 'Open note: Written by hand'));
  await settle();

  expect(sheet()).toBeNull();
  expect(workspaceOpen()).toBe(true);
  expect(document.querySelector('[role="tab"][aria-selected="true"]')?.getAttribute('aria-label') ?? document.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toContain('Project knowledge');
  expect(document.body.querySelector('.cm-content')?.textContent).toBe('Written by hand');
  expect(useUIStore.getState().mobileWorkspaceHiddenTabs).toEqual(['notes']);
  expect(useUIStore.getState().projectKnowledgeNoteRequest).toBeNull();
});

test('"From chat" in the open note and on the card closes the phone drawer', async () => {
  await mount('drawer');
  await press(document.querySelector<HTMLElement>('[data-pinned-row] button'));
  await press(named(sheet(), 'Open note: Taken from this chat'));
  await settle();
  expect(document.body.querySelector('.cm-content')?.textContent).toBe('Taken from this chat');

  await press([...document.body.querySelectorAll<HTMLElement>('button')].find((button) => button.textContent?.trim() === 'From chat'));
  await settle();
  expect(workspaceOpen()).toBe(false);

  // Open the drawer again: the note is still open, and its card offers the same link.
  await press(document.querySelector<HTMLElement>('[data-pinned-row] button'));
  await press(named(sheet(), 'Open note: Taken from this chat'));
  await settle();
  await press([...document.body.querySelectorAll<HTMLElement>('button')].find((button) => button.getAttribute('aria-label') === 'Back to notes' || button.textContent?.trim() === 'Notes'));
  const cardLink = [...document.body.querySelectorAll<HTMLElement>('li button')].find((button) => button.textContent?.trim() === 'From chat');
  await press(cardLink);
  await settle();
  expect(workspaceOpen()).toBe(false);
});

test('"From chat" leaves a tablet side panel open', async () => {
  const { shownMessage } = await mount('panel');
  await press(document.querySelector<HTMLElement>('[data-pinned-row] button'));
  await press(named(sheet(), 'Open note: Taken from this chat'));
  await settle();
  expect(workspace()?.querySelector('.cm-content')?.textContent).toBe('Taken from this chat');

  await press([...document.body.querySelectorAll<HTMLElement>('button')].find((button) => button.textContent?.trim() === 'From chat'));
  await settle();

  expect(shownMessage()).toBe('msg_source');
  expect(workspaceOpen()).toBe(true);
  expect(openNoteText()).toBe('Taken from this chat');
});

describe('"From chat" on a note taken in a chat that is not on screen', () => {
  // The panel follows the chat on screen, so the link is pressed on the open note.
  const openSourceLink = async (variant: 'drawer' | 'panel' = 'drawer') => {
    const { shownMessage } = await mount(variant);
    const { useUIStore } = await import('@/stores/useUIStore');
    const { useSessionUIStore } = await import('@/sync/session-ui-store');
    const { openMobileWorkspaceAfterLeave } = await import('@/lib/mobileWorkspaceTabs');
    const { resolveProjectContextId } = await import('@/lib/projectContextApi');
    const contextId = resolveProjectContextId({ id: projectId, path: directory });
    if (!contextId) throw new Error('The project has no context id');
    await act(async () => { await openMobileWorkspaceAfterLeave({ tab: 'notes' }); });
    await act(async () => useUIStore.getState().requestProjectKnowledgeNote(contextId, 'there'));
    await settle();
    expect(document.body.querySelector('.cm-content')?.textContent).toBe('Taken from another chat');
    const followLink = () => press([...document.body.querySelectorAll<HTMLElement>('button')].find((button) => button.textContent?.trim() === 'From chat'));
    return { followLink, shownMessage, current: () => useSessionUIStore.getState().currentSessionId, useSessionUIStore };
  };
  const list = async (...sessions: Session[]) => {
    const { useGlobalSessionsStore } = await import('@/stores/useGlobalSessionsStore');
    await act(async () => useGlobalSessionsStore.setState({
      activeSessions: sessions, entityById: new Map(sessions.map((entry) => [entry.id, entry])),
    }));
  };
  const holdSource = () => {
    let release: (response: Response) => void = () => {};
    sourceAnswer = () => new Promise((resolve) => { release = resolve; });
    return async (response: Response) => {
      await act(async () => release(response));
      await settle();
    };
  };
  const found = () => Response.json({ data: { ...otherSession(sourceId), location: { directory } } });

  test('the drawer waits for a chat still being admitted and closes when it opens', async () => {
    const answerSource = holdSource();
    const { followLink, current } = await openSourceLink();
    await followLink();
    expect(current()).toBe(sessionId);
    expect(workspaceOpen()).toBe(true);

    await answerSource(found());
    expect(current()).toBe(sourceId);
    expect(workspaceOpen()).toBe(false);
  });

  test('the drawer stays open when the chat cannot be opened', async () => {
    const answerSource = holdSource();
    const { followLink, current } = await openSourceLink();
    await followLink();
    await answerSource(missing());

    expect(current()).toBe(sessionId);
    expect(workspaceOpen()).toBe(true);
  });

  test('the drawer stays open when another chat is chosen before this one opens', async () => {
    const answerSource = holdSource();
    const { followLink, current, useSessionUIStore } = await openSourceLink();
    await list(session, otherSession('ses_chosen'));
    await followLink();
    await act(async () => useSessionUIStore.getState().setCurrentSession('ses_chosen', directory));
    await answerSource(found());

    expect(current()).toBe('ses_chosen');
    expect(workspaceOpen()).toBe(true);
  });

  test('the drawer closes when the link follows a moved chat to its new id', async () => {
    moves.set(sourceId, { sessionId: movedId, machine: 'Laptop', key: directory });
    const { followLink, current, shownMessage } = await openSourceLink();
    await list(session, otherSession(movedId));
    await followLink();

    expect(current()).toBe(movedId);
    expect(workspaceOpen()).toBe(false);
    expect(shownMessage(movedId)).toBe('msg_there');
  });

  test('a slow move lookup does not take the reader away after they chose another chat and came back', async () => {
    moves.set(sourceId, { sessionId: movedId, machine: 'Laptop', key: directory });
    let release = () => {};
    moveGate = new Promise((resolve) => { release = resolve; });
    const { followLink, current, useSessionUIStore } = await openSourceLink();
    await list(session, otherSession('ses_chosen'), otherSession(movedId));
    await followLink();
    await act(async () => useSessionUIStore.getState().setCurrentSession('ses_chosen', directory));
    await act(async () => useSessionUIStore.getState().setCurrentSession(sessionId, directory));
    await act(async () => release());
    await settle();

    expect(current()).toBe(sessionId);
    expect(workspaceOpen()).toBe(true);
  });

  test('a tablet side panel stays open beside the chat it opened', async () => {
    const { followLink, current } = await openSourceLink('panel');
    await list(session, otherSession(sourceId));
    await followLink();

    expect(current()).toBe(sourceId);
    expect(workspaceOpen()).toBe(true);
  });
});
