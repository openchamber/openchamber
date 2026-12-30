import React, { act } from 'react';
import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { createRoot, type Root } from 'react-dom/client';
import { toast } from 'sonner';
import { z } from 'zod';

import { installDom, type TestDom } from '@/components/chat/engine/native/testing/dom';
import type { Session } from '@/lib/opencode/model';
import { resolveProjectContextId } from '@/lib/projectContextApi';

const directory = '/pinned-row';
const projectId = 'pinned-row-project';

type Note = { id: string; body: string; origin?: { sessionId: string; messageId?: string } | null };
type Pins = { notes: string[]; plans: string[] };

// What the server holds. The fetch below answers from it, as the server would.
type Server = {
  notes: Note[];
  plans: Array<{ id: string; title: string }>;
  pins: Map<string, Pins>;
  messages: Map<string, string>;
  summaryFails: boolean;
  pinFails: boolean;
  pinNeverAnswers: boolean;
  draftContext: null | { notes: unknown[]; todos: unknown[]; plans: unknown[] };
  failingMessages: Set<string>;
  heldMessages: Map<string, () => void>;
  summaryRequests: string[];
  messageRequests: string[];
};
const server: Server = {
  notes: [],
  plans: [],
  pins: new Map(),
  messages: new Map(),
  summaryFails: false,
  pinFails: false,
  pinNeverAnswers: false,
  draftContext: null,
  failingMessages: new Set(),
  heldMessages: new Map(),
  summaryRequests: [],
  messageRequests: [],
};

const pinBody = z.object({ sessionId: z.string(), kind: z.enum(['note', 'plan']), id: z.string(), pinned: z.boolean() });

const answer = async (input: Request | string | URL, init?: RequestInit): Promise<Response> => {
  const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost');
  const method = input instanceof Request ? input.method : init?.method ?? 'GET';
  if (url.pathname === '/api/session-knowledge/summary') {
    const sessionId = url.searchParams.get('sessionId') ?? '';
    server.summaryRequests.push(sessionId);
    if (server.summaryFails) return Response.json({ error: 'Unable to read session knowledge' }, { status: 500 });
    const pins = server.pins.get(sessionId) ?? { notes: [], plans: [] };
    return Response.json({
      notes: server.notes.filter((note) => pins.notes.includes(note.id)),
      plans: server.plans.filter((plan) => pins.plans.includes(plan.id)),
      memory: { global: 0, project: 0 },
    });
  }
  if (url.pathname.startsWith('/api/project-context/') && server.draftContext) return Response.json(server.draftContext);
  if (url.pathname === '/api/session-knowledge/pin' && method === 'POST') {
    if (server.pinNeverAnswers) return new Promise<Response>(() => undefined);
    if (server.pinFails) return Response.json({ error: 'offline' }, { status: 500 });
    const body = pinBody.parse(JSON.parse(String(input instanceof Request ? await input.text() : init?.body)));
    const pins = server.pins.get(body.sessionId) ?? { notes: [], plans: [] };
    const key = body.kind === 'note' ? 'notes' : 'plans';
    const next = { ...pins, [key]: body.pinned ? [...new Set([...pins[key], body.id])] : pins[key].filter((id) => id !== body.id) };
    server.pins.set(body.sessionId, next);
    return Response.json({ pins: next });
  }
  const message = url.pathname.match(/^\/api\/session\/([^/]+)\/message\/([^/]+)$/);
  if (message) {
    const [, sessionId, messageId] = message;
    server.messageRequests.push(messageId);
    if (server.heldMessages.has(messageId)) await new Promise<void>((resolve) => { server.heldMessages.set(messageId, resolve); });
    if (server.failingMessages.has(messageId)) return Response.json({ error: 'unavailable' }, { status: 503 });
    const text = server.messages.get(messageId);
    if (text === undefined) return Response.json({ _tag: 'MessageNotFoundError', sessionID: sessionId, messageID: messageId, message: 'Message not found' }, { status: 404 });
    return Response.json({ data: { id: messageId, time: { created: 1 }, text, type: 'user' } });
  }
  if (url.pathname === '/api/session-warming') return Response.json({ revision: 0, enabled: false, minutes: 60, sessions: [] });
  if (url.pathname.endsWith('/home')) return Response.json({ home: '/home/test' });
  if (url.pathname.endsWith('/location')) return Response.json({ directory, project: { directory } });
  if (url.pathname.includes('event')) return new Response(new ReadableStream({}), { headers: { 'Content-Type': 'text/event-stream' } });
  return Response.json([]);
};

const pinMetadata = (messages: string[], pins: Pins) => ({
  context_obligatory_messages: messages.map((messageId, index) => ({ id: messageId, createdAt: 10 + index, role: 'user' })),
  project_context_pins: pins,
});

const sessionWith = (id: string, messages: string[], pins: Pins = { notes: [], plans: [] }, revertMessageId?: string): Session => ({
  id,
  projectID: projectId,
  directory,
  title: id,
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
  metadata: { openchamber: pinMetadata(messages, pins) },
  ...(revertMessageId ? { revert: { messageID: revertMessageId } } : null),
});

describe('the pinned row above the chat', () => {
  let dom: TestDom;
  let root: Root;
  let modules: Awaited<ReturnType<typeof load>>;
  let revealed: string[];
  let openedPlans: string[];
  let openedPlanProjects: string[];
  let workspaceOpens: boolean;
  let workspaceRequests: string[];
  let releaseOpener: () => void;
  let toastError: ReturnType<typeof spyOn>;

  const load = async () => ({
    ...(await import('@/components/chat/engine/native/testing/ParityProviders')),
    ...(await import('./PinnedRow')),
    ...(await import('./ColumnStrips')),
    ...(await import('@/apps/mobileAppContext')),
    ...(await import('@/lib/mobileWorkspaceTabs')),
    ...(await import('@/lib/mobileBackLayers')),
    ...(await import('@/lib/router/messageFocus')),
    ...(await import('@/lib/runtime-switch')),
    ...(await import('@/stores/useUIStore')),
    ...(await import('@/stores/useProjectsStore')),
    ...(await import('@/stores/useGlobalSessionsStore')),
    ...(await import('@/stores/useProjectContextStore')),
    ...(await import('@/stores/useSessionKnowledgeStore')),
    ...(await import('@/sync/session-ui-store')),
    ...(await import('@/sync/sync-refs')),
    ...(await import('@/components/session/project-context/useSessionKnowledgePins')),
    ...(await import('@/components/chat/work-status/WorkStatusContextSection')),
  });

  const settle = async () => {
    for (let round = 0; round < 40; round += 1) await act(async () => { await Promise.resolve(); });
  };
  const store = () => modules.getSyncChildStores().ensureChild(directory, { bootstrap: false });
  const publish = async (...sessions: Session[]) => {
    await act(async () => store().setState({ session: sessions }));
    await settle();
  };

  // The pin state Project knowledge shows on its notes and plans.
  const KnowledgePins: React.FC = () => {
    const { pinnedNoteIds, pinnedPlanIds } = modules.useSessionKnowledgePins({ id: projectId, path: directory });
    return <output data-knowledge-pins="">{[...pinnedNoteIds, ...pinnedPlanIds].sort().join(',')}</output>;
  };

  const render = async (sessionId: string | null, options: { canUnpin?: boolean; surfaces?: boolean; strips?: { readOnly?: boolean; showPins?: boolean } } = {}) => {
    const { ParityProviders, PinnedRow, ColumnStrips, DedicatedMobileAppProvider, WorkStatusContextSection, useSessionUIStore } = modules;
    const pins = {
      draftOpen: sessionId === null,
      sessionId,
      directory,
      carriesDraft: false,
      canUnpin: options.canUnpin ?? true,
      onReveal: (messageId: string) => {
        revealed.push(messageId);
        if (sessionId) modules.requestMessageFocus(sessionId, messageId);
      },
    };
    await act(async () => useSessionUIStore.setState({ currentSessionId: sessionId, currentSessionDirectory: directory }));
    await act(async () => root.render(
      <ParityProviders sessionId={sessionId ?? ''} directory={directory}>
        <DedicatedMobileAppProvider actions={{
          openChanges: () => {}, openFiles: () => {}, openSourceBoard: () => {}, openSharedPage: () => {},
          openPlan: (plan) => { openedPlans.push(plan.id); openedPlanProjects.push(plan.projectRef.path); },
        }}>
          {options.strips
            ? <ColumnStrips {...pins} visible compact={false} showPins={options.strips.showPins ?? true} readOnly={options.strips.readOnly ?? false} />
            : <PinnedRow {...pins} />}
          {options.surfaces ? (
            <>
              <section data-work-status=""><WorkStatusContextSection sessionId={sessionId} directory={directory} /></section>
              <KnowledgePins />
            </>
          ) : null}
        </DedicatedMobileAppProvider>
      </ParityProviders>,
    ));
    await settle();
  };

  const row = () => document.querySelector<HTMLElement>('[data-pinned-row]');
  const rowText = () => row()?.querySelector('[dir="auto"]')?.textContent ?? null;
  const rowCount = () => row()?.querySelector('[aria-hidden="true"]:not(svg)')?.textContent ?? null;
  const sheet = () => document.querySelector<HTMLElement>('#mobile-overlay-root [role="dialog"]');
  const sheetRows = () => [...(sheet()?.querySelectorAll('li') ?? [])].map((item) => item.querySelector('button')?.textContent?.trim() ?? '');
  const control = (name: string) => {
    const found = [...(sheet()?.querySelectorAll('button') ?? [])].find((button) => button.getAttribute('aria-label') === name);
    if (!found) throw new Error(`No control named "${name}" among: ${[...(sheet()?.querySelectorAll('button') ?? [])].map((button) => button.getAttribute('aria-label')).join(' | ')}`);
    return found;
  };
  const press = async (button: HTMLElement) => {
    await act(async () => button.click());
    await settle();
  };
  const openSheet = async () => {
    const button = row()?.querySelector('button');
    if (!button) throw new Error('The pinned row is not on screen');
    await press(button);
  };

  beforeEach(async () => {
    dom = installDom(answer);
    Object.assign(server, {
      notes: [], plans: [], summaryFails: false, pinFails: false, pinNeverAnswers: false, draftContext: null,
      summaryRequests: [], messageRequests: [],
    });
    server.pins.clear();
    server.messages.clear();
    server.failingMessages.clear();
    server.heldMessages.clear();
    revealed = [];
    openedPlans = [];
    openedPlanProjects = [];
    workspaceOpens = true;
    workspaceRequests = [];
    modules = await load();
    modules.resetSessionKnowledge();
    modules.useUIStore.setState({ isMobile: true, projectKnowledgeNoteRequest: null });
    modules.useProjectsStore.setState({ projects: [{ id: projectId, path: directory }] });
    releaseOpener = modules.connectMobileWorkspaceOpener((request) => {
      workspaceRequests.push(request.tab);
      return Promise.resolve(workspaceOpens);
    });
    toastError = spyOn(toast, 'error').mockImplementation(() => '');
    const host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    releaseOpener();
    toastError.mockRestore();
    await act(async () => store().setState({ session: [], part: {} }));
    modules.useSessionUIStore.setState({ currentSessionId: null, currentSessionDirectory: null });
    modules.useProjectContextStore.getState().reset();
    await dom.restore();
  });

  test('a chat with nothing pinned has no row and asks the server nothing', async () => {
    await render('ses_empty');
    await publish(sessionWith('ses_empty', []));

    expect(row()).toBeNull();
    expect(server.summaryRequests).toEqual([]);
    expect(server.messageRequests).toEqual([]);
  });

  test('pinned messages show the last one and their count, read one message and no notes', async () => {
    server.messages.set('msg_1', 'First pinned prompt').set('msg_2', 'Second pinned prompt');
    await render('ses_messages');
    await publish(sessionWith('ses_messages', ['msg_1', 'msg_2']));

    expect(rowText()).toBe('Second pinned prompt');
    expect(rowCount()).toBe('2');
    expect(server.messageRequests).toEqual(['msg_2']);
    expect(server.summaryRequests).toEqual([]);

    await openSheet();
    expect(sheetRows()).toEqual(['First pinned prompt', 'Second pinned prompt']);
    expect(server.messageRequests.sort()).toEqual(['msg_1', 'msg_2']);
  });

  test('one pinned item shows no count', async () => {
    server.messages.set('msg_1', 'The only pin');
    await render('ses_single');
    await publish(sessionWith('ses_single', ['msg_1']));

    expect(rowText()).toBe('The only pin');
    expect(rowCount()).toBeNull();
  });

  test('a message still being read shows a placeholder, and a read that failed keeps the item under a neutral name', async () => {
    server.heldMessages.set('msg_slow', () => {});
    server.failingMessages.add('msg_slow');
    await render('ses_slow');
    await publish(sessionWith('ses_slow', ['msg_slow']));

    expect(row()).not.toBeNull();
    expect(row()?.textContent).not.toContain('Pinned message');

    await act(async () => server.heldMessages.get('msg_slow')?.());
    await settle();
    expect(rowText()).toBe('Pinned message');
  });

  test('a message whose read was cut by a switch to another server is read again on the way back', async () => {
    server.messages.set('msg_cut', 'Read at last');
    server.heldMessages.set('msg_cut', () => {});
    await render('ses_cut');
    await publish(sessionWith('ses_cut', ['msg_cut']));
    const home = { apiBaseUrl: modules.getRuntimeApiBaseUrl(), runtimeKey: modules.getRuntimeKey() };

    await act(async () => modules.switchRuntimeEndpoint({ apiBaseUrl: 'http://elsewhere.test', runtimeKey: 'elsewhere' }));
    const release = server.heldMessages.get('msg_cut');
    server.heldMessages.delete('msg_cut');
    await act(async () => release?.());
    await settle();
    await act(async () => modules.switchRuntimeEndpoint(home));
    await render('ses_cut');
    await publish(sessionWith('ses_cut', ['msg_cut']));

    expect(rowText()).toBe('Read at last');
  });

  test('a pinned message the server no longer has leaves the row, and the one before it takes the line', async () => {
    server.messages.set('msg_kept', 'Still here');
    await render('ses_gone');
    await publish(sessionWith('ses_gone', ['msg_kept', 'msg_gone']));

    expect(rowText()).toBe('Still here');
    expect(rowCount()).toBeNull();
  });

  test('a message past a staged revert leaves the row', async () => {
    server.messages.set('msg_1', 'Before the revert').set('msg_2', 'After the revert');
    await render('ses_revert');
    await publish(sessionWith('ses_revert', ['msg_1', 'msg_2'], undefined, 'msg_2'));

    expect(rowText()).toBe('Before the revert');
    expect(server.messageRequests).toEqual(['msg_1']);
  });

  test('a chat known only from the session list, with a staged revert and no metadata, draws no row', async () => {
    const { metadata: _none, ...listed } = sessionWith('ses_listed', [], undefined, 'msg_2');
    const before = modules.useGlobalSessionsStore.getState();
    await act(async () => modules.useGlobalSessionsStore.setState({ entityById: new Map([[listed.id, listed]]) }));

    await render('ses_listed');
    expect(row()).toBeNull();

    await act(async () => modules.useGlobalSessionsStore.setState(before));
  });

  describe('notes and plans', () => {
    beforeEach(() => {
      server.notes = [
        { id: 'hand', body: 'Written by hand\nwith a second line', origin: null },
        { id: 'here', body: 'Taken from this chat', origin: { sessionId: 'ses_notes', messageId: 'msg_source' } },
        { id: 'elsewhere', body: 'Taken in another chat', origin: { sessionId: 'ses_other' } },
      ];
      server.plans = [{ id: 'plan', title: 'Release plan' }];
      server.pins.set('ses_notes', { notes: ['hand', 'here', 'elsewhere'], plans: ['plan'] });
    });
    const pinned = () => sessionWith('ses_notes', [], server.pins.get('ses_notes'));

    test('a note written by hand, one taken here and a plan show; a note from another chat stays out', async () => {
      await render('ses_notes');
      await publish(pinned());

      expect(rowText()).toBe('Written by hand');
      expect(rowCount()).toBe('3');
      await openSheet();
      expect(sheetRows()).toEqual(['Written by handnote', 'Taken from this chat', 'Release planplan']);
    });

    test('a note from an older server, which reports no origin, stays out', async () => {
      server.notes = server.notes.map(({ id, body }) => ({ id, body }));
      await render('ses_notes');
      await publish(pinned());

      expect(rowText()).toBe('Release plan');
      expect(rowCount()).toBeNull();
    });

    test('a failed read keeps the list it had, and with no list the row shows the messages alone', async () => {
      server.messages.set('msg_1', 'A pinned prompt');
      await render('ses_notes');
      await publish(sessionWith('ses_notes', ['msg_1'], server.pins.get('ses_notes')));
      expect(rowCount()).toBe('4');

      // Another client pins a second plan while the server cannot answer.
      server.summaryFails = true;
      server.plans.push({ id: 'plan-2', title: 'Second plan' });
      server.pins.set('ses_notes', { notes: ['hand', 'here', 'elsewhere'], plans: ['plan', 'plan-2'] });
      await publish(sessionWith('ses_notes', ['msg_1'], server.pins.get('ses_notes')));
      expect(rowCount()).toBe('4');

      modules.resetSessionKnowledge();
      await settle();
      await render('ses_notes');
      await publish(sessionWith('ses_notes', ['msg_1'], { notes: ['hand'], plans: [] }));
      expect(rowText()).toBe('A pinned prompt');
      expect(rowCount()).toBeNull();
    });

    test('a pin another client changes shows at once, inside the minute an answer is reused for', async () => {
      await render('ses_notes');
      await publish(pinned());
      expect(rowCount()).toBe('3');

      server.pins.set('ses_notes', { notes: ['hand'], plans: [] });
      await publish(pinned());

      expect(rowText()).toBe('Written by hand');
      expect(rowCount()).toBeNull();
      expect(server.summaryRequests).toEqual(['ses_notes', 'ses_notes']);
    });

    test('a switch to another chat shows nothing of the previous one', async () => {
      await render('ses_notes');
      await publish(pinned(), sessionWith('ses_next', []));
      expect(rowText()).toBe('Written by hand');
      await openSheet();
      expect(sheet()).not.toBeNull();

      await render('ses_next');

      expect(row()).toBeNull();
      expect(sheet()).toBeNull();
    });

    test('a tap goes to the message a note came from, opens the note, or opens the plan, and closes the sheet', async () => {
      await render('ses_notes');
      await publish(pinned());

      await openSheet();
      await press(control('Go to message: Taken from this chat'));
      expect(sheet()).toBeNull();
      expect(revealed).toEqual(['msg_source']);

      await openSheet();
      await press(control('Open note: Taken from this chat'));
      expect(sheet()).toBeNull();
      expect(workspaceRequests).toEqual(['notes']);
      expect(modules.useUIStore.getState().projectKnowledgeNoteRequest).toMatchObject({ noteId: 'here' });

      await openSheet();
      await press(control('Open note: Written by hand'));
      expect(modules.useUIStore.getState().projectKnowledgeNoteRequest).toMatchObject({ noteId: 'hand' });

      await openSheet();
      await press(control('Open plan Release plan'));
      expect(sheet()).toBeNull();
      expect(openedPlans).toEqual(['plan']);
    });

    test('while a chat of another project loads, the row still on screen opens its own project\'s items', async () => {
      const other = { id: 'other-project', path: '/other-project' };
      await act(async () => modules.useProjectsStore.setState({ projects: [{ id: projectId, path: directory }, other] }));
      await render('ses_notes');
      await publish(pinned());
      // The new chat is selected; the column holds the previous one until it loads.
      await act(async () => modules.useSessionUIStore.setState({ currentSessionId: 'ses_loading', currentSessionDirectory: other.path }));
      await settle();
      expect(rowText()).toBe('Written by hand');

      await openSheet();
      await press(control('Open note: Written by hand'));
      const own = resolveProjectContextId({ id: projectId, path: directory });
      expect(modules.useUIStore.getState().projectKnowledgeNoteRequest).toMatchObject({ noteId: 'hand', projectContextId: own });

      await openSheet();
      await press(control('Open plan Release plan'));
      expect(openedPlans).toEqual(['plan']);
      expect(openedPlanProjects).toEqual([directory]);
    });

    test('a drawer that declines to open leaves no note waiting for a later visit', async () => {
      workspaceOpens = false;
      await render('ses_notes');
      await publish(pinned());

      await openSheet();
      await press(control('Open note: Written by hand'));

      expect(workspaceRequests).toEqual(['notes']);
      expect(modules.useUIStore.getState().projectKnowledgeNoteRequest).toBeNull();
    });

    test('unpinning in the row unpins in Work status and Project knowledge, and the reverse', async () => {
      await render('ses_notes', { surfaces: true });
      modules.useUIStore.setState({ workStatusExpandedSections: { 'context-sources': true } });
      await publish(pinned());
      const workStatus = () => document.querySelector('[data-work-status]')?.textContent ?? '';
      const knowledgePins = () => document.querySelector('[data-knowledge-pins]')?.textContent;
      expect(knowledgePins()).toBe('elsewhere,hand,here,plan');
      expect(workStatus()).toContain('Written by hand');

      await openSheet();
      await press(control('Unpin: Written by hand'));
      expect(sheetRows()).toEqual(['Taken from this chat', 'Release planplan']);
      expect(workStatus()).not.toContain('Written by hand');
      expect(knowledgePins()).toBe('elsewhere,here,plan');

      // The other way: Work status unpins the plan.
      const unpinInWorkStatus = [...document.querySelectorAll<HTMLButtonElement>('[data-work-status] button[aria-label="Unpin from context"]')].at(-1);
      if (!unpinInWorkStatus) throw new Error('Work status offers no unpin');
      await press(unpinInWorkStatus);
      expect(sheetRows()).toEqual(['Taken from this chat']);
      expect(knowledgePins()).toBe('elsewhere,here');
      expect(server.pins.get('ses_notes')).toEqual({ notes: ['here', 'elsewhere'], plans: [] });
    });

    test('an unpin the server refuses keeps the item and says so', async () => {
      await render('ses_notes');
      await publish(pinned());
      server.pinFails = true;

      await openSheet();
      await press(control('Unpin: Release plan'));

      expect(sheetRows()).toContain('Release planplan');
      expect(toastError.mock.calls.map((call) => call[0])).toEqual(['Could not unpin the plan']);
    });

    test('where the session cannot be written the sheet offers no unpin and still navigates', async () => {
      await render('ses_notes', { canUnpin: false });
      await publish(pinned());

      await openSheet();
      expect([...(sheet()?.querySelectorAll('button') ?? [])].some((button) => button.getAttribute('aria-label')?.startsWith('Unpin'))).toBe(false);
      await press(control('Go to message: Taken from this chat'));
      expect(revealed).toEqual(['msg_source']);
    });

    test('the sheet closes and the row goes when the last item is unpinned, and a later pin brings the row back closed', async () => {
      server.pins.set('ses_notes', { notes: ['hand'], plans: [] });
      await render('ses_notes');
      await publish(pinned());

      await openSheet();
      await press(control('Unpin: Written by hand'));

      expect(sheet()).toBeNull();
      expect(row()).toBeNull();

      await publish(pinned());
      server.pins.set('ses_notes', { notes: ['hand'], plans: [] });
      await publish(pinned());
      expect(rowText()).toBe('Written by hand');
      expect(sheet()).toBeNull();
    });
  });

  describe('the sheet', () => {
    beforeEach(() => {
      server.messages.set('msg_1', 'First').set('msg_2', 'Second');
    });

    test('a tap on a message closes the sheet and asks the transcript for that message', async () => {
      await render('ses_sheet');
      await publish(sessionWith('ses_sheet', ['msg_1', 'msg_2']));

      await openSheet();
      await press(control('Go to message: First'));

      expect(sheet()).toBeNull();
      expect(modules.peekMessageFocus('ses_sheet')?.messageId).toBe('msg_1');
      expect(row()?.querySelector('.animate-spin')).not.toBeNull();
    });

    test('Back and Escape close it', async () => {
      await render('ses_sheet');
      await publish(sessionWith('ses_sheet', ['msg_1', 'msg_2']));

      await openSheet();
      await act(async () => { modules.closeTopmostBackLayer(); });
      expect(sheet()).toBeNull();

      await openSheet();
      await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
      expect(sheet()).toBeNull();
      expect(modules.hasOpenBackLayer()).toBe(false);
    });

    test('an unpin left waiting when the sheet closes does not come back on the next opening', async () => {
      server.notes = [{ id: 'hand', body: 'A note', origin: null }];
      server.pins.set('ses_sheet', { notes: ['hand'], plans: [] });
      await render('ses_sheet');
      await publish(sessionWith('ses_sheet', ['msg_1'], server.pins.get('ses_sheet')));
      server.pinNeverAnswers = true;

      await openSheet();
      await press(control('Unpin: A note'));
      expect(control('Unpin: A note').hasAttribute('disabled')).toBe(true);
      await act(async () => { modules.closeTopmostBackLayer(); });

      await openSheet();
      expect(control('Unpin: A note').hasAttribute('disabled')).toBe(false);
    });
  });

  describe('with a lead strip above the chat', () => {
    const PHONE = { width: 390, height: 844 };
    const TABLET = { width: 820, height: 1180 };
    const lead = (id: string, messages: string[]): Session => ({
      ...sessionWith(id, messages),
      metadata: { openchamber: {
        ...pinMetadata(messages, { notes: [], plans: [] }),
        lead: { at: 1, digest: { questions: [], news: [], suggestions: [], updatedAt: 1 } },
      } },
    });
    const leadStrip = () => document.querySelector('[data-lead-digest]')?.closest('[data-chat-strip]') ?? null;
    const strips = () => document.querySelectorAll('[data-chat-strip]').length;

    beforeEach(() => {
      dom.window.happyDOM.setViewport(PHONE);
      server.messages.set('msg_1', 'First').set('msg_2', 'Second');
    });

    test('a phone counts the pins of a lead chat inside its strip and opens the same sheet from there', async () => {
      await render('ses_lead', { strips: {} });
      await publish(lead('ses_lead', []));
      expect(leadStrip()).not.toBeNull();
      expect(row()).toBeNull();

      await publish(lead('ses_lead', ['msg_1']));
      expect(row()?.getAttribute('aria-label')).toBe('Pinned items: 1');
      await publish(lead('ses_lead', ['msg_1', 'msg_2']));
      expect(row()?.textContent).toBe('2');
      expect(leadStrip()?.contains(row())).toBe(true);
      expect(strips()).toBe(1);

      const count = row();
      if (!count) throw new Error('The pin count is not on screen');
      await press(count);
      expect(count.getAttribute('aria-expanded')).toBe('true');
      expect(sheetRows()).toEqual(['First', 'Second']);
      await press(control('Go to message: First'));
      expect(sheet()).toBeNull();
      expect(revealed).toEqual(['msg_1']);
    });

    for (const { name, viewport, readOnly } of [
      { name: 'a read-only lead chat', viewport: PHONE, readOnly: true },
      { name: 'a lead chat on a tablet', viewport: TABLET, readOnly: false },
    ]) {
      test(`${name} keeps the pinned row under its strip`, async () => {
        dom.window.happyDOM.setViewport(viewport);
        await render('ses_lead', { strips: { readOnly } });
        await publish(lead('ses_lead', ['msg_1', 'msg_2']));

        expect(rowText()).toBe('Second');
        expect(leadStrip()?.contains(row())).toBe(false);
        expect(strips()).toBe(2);
      });
    }

    test('an ordinary chat keeps the pinned row, also right after a lead chat and before the next one', async () => {
      await render('ses_lead', { strips: {} });
      await publish(lead('ses_lead', ['msg_1', 'msg_2']), sessionWith('ses_plain', ['msg_1']));
      expect(leadStrip()?.contains(row())).toBe(true);

      await render('ses_plain', { strips: {} });
      expect(leadStrip()).toBeNull();
      expect(rowText()).toBe('First');

      await render('ses_lead', { strips: {} });
      expect(leadStrip()?.contains(row())).toBe(true);
      expect(strips()).toBe(1);
    });

    test('a column that shows no pins has the lead strip alone', async () => {
      await render('ses_lead', { strips: { showPins: false } });
      await publish(lead('ses_lead', ['msg_1', 'msg_2']));
      expect(leadStrip()).not.toBeNull();
      expect(row()).toBeNull();
    });
  });

  test('on a draft a hand-written note and a plan show, and a note taken from a chat does not', async () => {
    const { useSessionUIStore, useProjectContextStore } = modules;
    server.draftContext = {
      notes: [
        { id: 'hand', body: 'Draft note', source: 'manual', pinned: false, createdAt: 1, updatedAt: 1 },
        { id: 'chat', body: 'From a chat', source: 'selection', pinned: false, createdAt: 1, updatedAt: 1, origin: { sessionId: 'ses_other' } },
      ],
      todos: [],
      plans: [{ id: 'plan', file: 'plan.md', title: 'Draft plan', createdAt: 1, pinned: false }],
    };
    await act(async () => useSessionUIStore.getState().openNewSessionDraft({ selectedProjectId: projectId, directoryOverride: directory }));
    await act(async () => {
      const draft = useSessionUIStore.getState();
      draft.setDraftProjectContextPin('note', 'hand', true);
      draft.setDraftProjectContextPin('note', 'chat', true);
      draft.setDraftProjectContextPin('plan', 'plan', true);
    });
    await render(null);

    expect(rowText()).toBe('Draft note');
    expect(rowCount()).toBe('2');

    await openSheet();
    await press(control('Unpin: Draft note'));
    expect(useSessionUIStore.getState().newSessionDraft.projectContextPins).toEqual({ notes: ['chat'], plans: ['plan'] });
    expect(rowText()).toBe('Draft plan');

    await act(async () => useSessionUIStore.getState().closeNewSessionDraft());
    useProjectContextStore.getState().reset();
  });
});
