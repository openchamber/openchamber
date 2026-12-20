import { describe, expect, jest, test } from 'bun:test';
import { OpencodeApiError, type MessagePage } from '@/lib/opencode/client';
import type { Message, Part, ToolInput } from '@/lib/opencode/model';
import { uiBlockKey } from '../../uiBlocks/answer';
import { liveUpdateOf } from './live';
import { DecisionScan, type ScanDeps, type ScanSnapshot } from './scan';

type Item = { info: Message; parts: Part[] };
type Synthetic = { info: Extract<Message, { role: 'synthetic' }>; parts: Part[] };

const SESSION = 'ses_1';

const ask = (name: string, question: string): string => `root = Stack([q])\nq = Choice("${name}", ["Yes", "No"], "${question}")`;
const fence = (program: string): string => `\`\`\`openui-lang\n${program}\n\`\`\``;
const keyOf = (program: string): string => uiBlockKey(`${program}\n`);

const reply = (id: string, text: string, options: { ended?: boolean } = {}): Item => {
  const ended = options.ended ?? true;
  return {
    info: { id, sessionID: SESSION, role: 'assistant', time: { created: 1, completed: ended ? 2 : undefined }, agent: 'a', providerID: 'p', modelID: 'm' },
    parts: [{ id: `${id}:text:0`, sessionID: SESSION, messageID: id, type: 'text', text, time: { start: 1, end: ended ? 2 : undefined } }],
  };
};

const pageCall = (messageId: string, callID: string, input: ToolInput): Part => ({
  id: callID, sessionID: SESSION, messageID: messageId, type: 'tool', callID, tool: 'openchamber_render',
  state: { status: 'completed', input, output: '', metadata: { openchamber: { ok: true } }, time: { start: 1, end: 2 } },
});

const scriptCall = (messageId: string, callID: string, input: ToolInput): Part => ({
  id: `${messageId}:script`, sessionID: SESSION, messageID: messageId, type: 'tool', callID: `${messageId}:script`, tool: 'execute',
  state: {
    status: 'completed', input: { code: 'tools.openchamber_render()' }, output: '', time: { start: 1, end: 2 },
    metadata: { toolCalls: [{ tool: 'openchamber_render', status: 'completed', input, metadata: { openchamber: { ok: true }, openchamberCallID: callID } }] },
  },
});

const withParts = (id: string, parts: Part[]): Item => ({ ...reply(id, ''), parts });

const synthetic = (id: string, metadata: Extract<Message, { role: 'synthetic' }>['metadata']): Synthetic => ({
  info: { id, sessionID: SESSION, role: 'synthetic', time: { created: 3 }, text: 'answered', metadata },
  parts: [],
});

const answer = (id: string, messageId: string, program: string): Synthetic => synthetic(id, {
  openchamberUiBlockAnswer: { messageId, block: keyOf(program), answer: { picks: [{ button: 'Yes' }], values: {}, skipped: [] } },
});

const user = (id: string): Item => ({ info: { id, sessionID: SESSION, role: 'user', time: { created: 1 } }, parts: [] });

type FakeState = {
  items: Item[];
  inbox: Synthetic[];
  failInbox: boolean;
  failPage: ((cursor: string | undefined) => boolean) | null;
  pageReads: (string | undefined)[];
  inboxReads: number;
  messageReads: string[];
  cursorOverride: ((cursor: string | undefined) => string | undefined) | null;
  anchorFailure: Error | null;
};

type FakeSession = ReturnType<typeof fakeSession>;

function fakeSession(items: Item[], { firstLimit = 200, pageSize = 2 }: { firstLimit?: number; pageSize?: number } = {}) {
  const state: FakeState = {
    items,
    inbox: [],
    failInbox: false,
    failPage: null,
    pageReads: [],
    inboxReads: 0,
    messageReads: [],
    cursorOverride: null,
    anchorFailure: null,
  };
  const deps: ScanDeps = {
    ready: async () => undefined,
    readPage: async (cursor) => {
      state.pageReads.push(cursor);
      if (state.failPage?.(cursor)) throw new Error('page failed');
      const desc = [...state.items].reverse();
      const from = cursor === undefined ? 0 : Number(cursor);
      const size = cursor === undefined ? firstLimit : pageSize;
      const slice = desc.slice(from, from + size);
      const next = cursor === undefined
        ? (slice.length < firstLimit ? undefined : String(from + size))
        : (slice.length === 0 ? undefined : String(from + size));
      const page: MessagePage = { items: slice, cursor: { next: state.cursorOverride ? state.cursorOverride(next) : next } };
      return page;
    },
    readMessage: async (id) => {
      state.messageReads.push(id);
      const found = state.items.find((item) => item.info.id === id);
      if (state.anchorFailure) throw state.anchorFailure;
      if (!found) throw new OpencodeApiError('session.message.get', 'missing', { status: 404 });
      return found;
    },
    readInbox: async () => {
      state.inboxReads += 1;
      if (state.failInbox) throw new Error('inbox failed');
      return state.inbox;
    },
  };
  return { state, deps, scan: (revertId?: string) => new DecisionScan(deps, revertId) };
}

const until = (scan: DecisionScan, done: (snapshot: ScanSnapshot) => boolean): Promise<void> => new Promise((resolve) => {
  if (done(scan.getSnapshot())) {
    resolve();
    return;
  }
  const stop = scan.subscribe(() => {
    if (!done(scan.getSnapshot())) return;
    stop();
    resolve();
  });
});

const idle = (scan: DecisionScan): Promise<void> => until(scan, (snapshot) => snapshot.status !== 'scanning' && !snapshot.rechecking);

const publishes = (scan: DecisionScan, count: number): Promise<void> => new Promise((resolve) => {
  let seen = 0;
  const stop = scan.subscribe(() => {
    seen += 1;
    if (seen < count) return;
    stop();
    resolve();
  });
});

import { NO_CATALOG } from '../../uiBlocks/replyBlocks';
import { listDecisions, verdictCacheOf, type OpenPagesSource } from './model';

const A = ask('deploy', 'Deploy now?');
const B = ask('again', 'Again?');
const none: OpenPagesSource = { status: 'unavailable' };
const rowsOf = (scan: DecisionScan, source: OpenPagesSource = none) => listDecisions(scan.getSnapshot(), source, NO_CATALOG);
const ids = (scan: DecisionScan, source: OpenPagesSource = none) => rowsOf(scan, source).rows.map((row) => row.id);
const started = async (server: FakeSession, revertId?: string) => {
  const scan = server.scan(revertId);
  scan.start();
  await idle(scan);
  return scan;
};
const refreshed = async (scan: DecisionScan, count = 1) => {
  const done = publishes(scan, count);
  scan.refresh();
  await done;
};
const readFirst = (server: FakeSession) => server.state.pageReads.filter((cursor) => cursor === undefined).length;

describe('the scan', () => {
  test('candidate-free pages, then Check older reaches the start and finds the block', async () => {
    const items = [reply('m01', fence(A)), ...Array.from({ length: 11 }, (_, index) => user(`m${String(index + 2).padStart(2, '0')}`))];
    const server = fakeSession(items, { firstLimit: 2, pageSize: 2 });
    const scan = await started(server);
    expect(scan.getSnapshot().status).toBe('incomplete');
    expect(rowsOf(scan).rows).toEqual([]);
    expect(rowsOf(scan).none).toBe(false);
    scan.more();
    await until(scan, (snapshot) => snapshot.status === 'complete');
    expect(ids(scan)).toEqual(['block:m01:0']);
    expect(server.state.messageReads).toEqual(['m01']);
  });

  test('a repeated cursor is an error, not the end', async () => {
    const server = fakeSession([user('m1'), user('m2'), user('m3'), user('m4')], { firstLimit: 2 });
    server.state.cursorOverride = () => '2';
    const scan = await started(server);
    expect(scan.getSnapshot().status).toBe('error');
    expect(rowsOf(scan).none).toBe(false);
    server.state.cursorOverride = null;
    scan.retry();
    await until(scan, (snapshot) => snapshot.status === 'complete');
    expect(readFirst(server)).toBe(2);
  });

  test('an empty last page whose anchor was deleted is an error, not the start, and Retry starts over and completes', async () => {
    const server = fakeSession([reply('m1', fence(B)), reply('m2', fence(A)), user('m3'), user('m4')], { firstLimit: 2 });
    const readPage = server.deps.readPage;
    server.deps.readPage = async (cursor, signal) => {
      if (cursor === '4' && server.state.items.length === 4) server.state.items = server.state.items.slice(1);
      return readPage(cursor, signal);
    };
    const scan = await started(server);
    expect(scan.getSnapshot().status).toBe('error');
    expect(rowsOf(scan).none).toBe(false);
    scan.retry();
    await until(scan, (snapshot) => snapshot.status === 'complete');
    expect(readFirst(server)).toBe(2);
    expect(ids(scan)).toEqual(['block:m2:0']);
  });

  test('an anchor read that fails for another reason keeps the cursor', async () => {
    const server = fakeSession([reply('m1', fence(A)), user('m2'), user('m3'), user('m4')], { firstLimit: 2 });
    server.state.anchorFailure = new OpencodeApiError('session.message.get', 'busy', { status: 503 });
    const scan = await started(server);
    expect(scan.getSnapshot().status).toBe('error');
    server.state.anchorFailure = null;
    scan.retry();
    await until(scan, (snapshot) => snapshot.status === 'complete');
    expect(server.state.pageReads).toEqual([undefined, '2', '4', '4']);
    expect(ids(scan)).toEqual(['block:m1:0']);
  });

  test('a cursor the server no longer accepts starts over on Retry', async () => {
    const server = fakeSession([reply('m1', fence(A)), user('m2'), user('m3')], { firstLimit: 2 });
    const readPage = server.deps.readPage;
    let refused = true;
    server.deps.readPage = async (cursor, signal) => {
      const page = await readPage(cursor, signal);
      if (cursor && refused) throw new OpencodeApiError('message.list', 'invalid cursor', { status: 400, tag: 'InvalidCursorError' });
      return page;
    };
    const scan = await started(server);
    expect(scan.getSnapshot().status).toBe('error');
    refused = false;
    scan.retry();
    await until(scan, (snapshot) => snapshot.status === 'complete');
    expect(readFirst(server)).toBe(2);
    expect(ids(scan)).toEqual(['block:m1:0']);
  });

  test('closing cancels the reads in flight, for history and for the inbox', async () => {
    const signals: AbortSignal[] = [];
    const held = <T,>(signal: AbortSignal) => { signals.push(signal); return new Promise<T>(() => undefined); };
    const server = fakeSession([user('m1')]);
    const history = new DecisionScan({ ...server.deps, readPage: (_cursor, signal) => held(signal) }, undefined);
    const inbox = new DecisionScan({ ...server.deps, readInbox: held }, undefined);
    history.start();
    inbox.start();
    for (let tick = 0; tick < 10; tick += 1) await Promise.resolve();
    expect(signals.map((signal) => signal.aborted)).toEqual([false, false]);
    history.dispose();
    inbox.dispose();
    expect(signals.map((signal) => signal.aborted)).toEqual([true, true]);
  });

  test('a failed page keeps its cursor and Retry continues from it', async () => {
    const server = fakeSession([reply('m1', fence(A)), user('m2'), user('m3'), user('m4')], { firstLimit: 2 });
    server.state.failPage = (cursor) => cursor === '2';
    const scan = await started(server);
    expect(scan.getSnapshot().status).toBe('error');
    server.state.failPage = null;
    scan.more();
    await until(scan, (snapshot) => snapshot.status === 'complete');
    expect(readFirst(server)).toBe(1);
    expect(ids(scan)).toEqual(['block:m1:0']);
  });

  test('a staged revert hides a later block, undo shows it, and each change starts again from nothing', async () => {
    const server = fakeSession([reply('m1', fence(A)), user('m2'), reply('m3', fence(B))]);
    const scan = await started(server, 'm2');
    expect(ids(scan)).toEqual(['block:m1:0']);
    scan.setRevert(undefined);
    expect(scan.getSnapshot().rechecking).toBe(false);
    expect(scan.getSnapshot().messages).toEqual([]);
    expect(rowsOf(scan).rows).toEqual([]);
    await idle(scan);
    expect(ids(scan)).toEqual(['block:m1:0', 'block:m3:0']);
    scan.setRevert('m2');
    expect(rowsOf(scan).rows).toEqual([]);
    await idle(scan);
    expect(ids(scan)).toEqual(['block:m1:0']);
  });

  test('a commit whose fresh read is held and then fails never brings a deleted decision back', async () => {
    const server = fakeSession([reply('m1', fence(A)), user('m2'), reply('m3', fence(B))]);
    const scan = await started(server, 'm2');
    server.state.items = server.state.items.slice(0, 1);
    server.state.failPage = () => true;
    scan.setRevert(undefined);
    expect(rowsOf(scan).rows).toEqual([]);
    await until(scan, (snapshot) => snapshot.status === 'error');
    expect(rowsOf(scan).rows).toEqual([]);
    expect(rowsOf(scan).failed).toBe(true);
  });

  test('a revert on another client that removes the messages restarts the scan', async () => {
    const server = fakeSession([reply('m1', fence(A)), user('m2'), reply('m3', fence(B))]);
    const scan = await started(server, 'm2');
    server.state.items = server.state.items.slice(0, 1);
    scan.setRevert(undefined);
    await idle(scan);
    expect(ids(scan)).toEqual(['block:m1:0']);
  });

  test('a refresh of the head keeps the revert boundary found on a deeper page, with a reply on each side', async () => {
    const items = [
      reply('m1', fence(A)), user('m2'), reply('m3', fence(B)), user('m4'), reply('m5', fence(ask('third', 'Third?'))),
      user('m6'), user('m7'), user('m8'), reply('m9', fence(ask('fourth', 'Fourth?'))),
    ];
    const scan = await started(fakeSession(items, { firstLimit: 1, pageSize: 1 }), 'm3');
    expect(scan.getSnapshot().status).toBe('incomplete');
    expect(ids(scan)).toEqual([]);
    await refreshed(scan);
    scan.more();
    await until(scan, (snapshot) => snapshot.status === 'complete');
    expect(ids(scan)).toEqual(['block:m1:0']);
  });

  test('a revert message missing from the history hides nothing, on completion and after a refresh', async () => {
    const server = fakeSession([reply('m1', fence(A)), reply('m2', fence(B))], { firstLimit: 1, pageSize: 1 });
    const scan = await started(server, 'gone');
    scan.more();
    await until(scan, (snapshot) => snapshot.status === 'complete');
    expect(ids(scan)).toEqual(['block:m1:0', 'block:m2:0']);
    await refreshed(scan);
    expect(ids(scan)).toEqual(['block:m1:0', 'block:m2:0']);
  });

  test('a disposed scan issues no further reads, and restarts coalesce into one new scan', async () => {
    const server = fakeSession([reply('m1', fence(A))]);
    const scan = server.scan();
    scan.start();
    scan.start();
    scan.start();
    scan.dispose();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(server.state.pageReads).toHaveLength(0);
    const second = server.scan();
    second.start();
    second.start();
    second.start();
    await idle(second);
    expect(readFirst(server)).toBe(1);
  });

  test('a revert message missing from the history hides nothing', async () => {
    const server = fakeSession([reply('m1', fence(A))]);
    const scan = await started(server, 'gone');
    expect(ids(scan)).toEqual(['block:m1:0']);
  });

  test('a newest page that does not overlap what was read restarts the scan', async () => {
    const server = fakeSession([reply('m1', fence(A)), user('m2'), user('m3'), user('m4')], { firstLimit: 2 });
    const scan = await started(server);
    server.state.items = [...server.state.items, user('m5'), user('m6'), user('m7'), reply('m8', fence(B))];
    scan.refresh();
    await until(scan, () => ids(scan).includes('block:m8:0'));
    expect(readFirst(server)).toBe(3);
    expect(ids(scan)).toEqual(['block:m1:0', 'block:m8:0']);
  });
});

describe('re-reading on events', () => {
  test('a text part that ends and an answer admitted to the inbox change the rows without waiting for idle', async () => {
    const server = fakeSession([reply('m1', fence(A), { ended: false })]);
    const scan = await started(server);
    expect(rowsOf(scan).rows).toEqual([]);
    expect(rowsOf(scan).checking).toBe(true);
    expect(rowsOf(scan).none).toBe(false);
    server.state.items = [reply('m1', fence(A), { ended: true })];
    await refreshed(scan);
    expect(ids(scan)).toEqual(['block:m1:0']);
    expect(rowsOf(scan).checking).toBe(false);
    server.state.inbox = [answer('i1', 'm1', A)];
    await refreshed(scan);
    expect(ids(scan)).toEqual([]);
    expect(rowsOf(scan).none).toBe(true);
  });

  test('a page call that settles lists its page', async () => {
    const server = fakeSession([withParts('m1', [])]);
    const scan = await started(server);
    expect(ids(scan, { status: 'loaded', open: ['c1'] })).toEqual(['page:c1']);
    expect(rowsOf(scan, { status: 'loaded', open: ['c1'] }).rows[0]).toMatchObject({ state: 'not-found' });
    server.state.items = [withParts('m1', [pageCall('m1', 'c1', { title: 'Plan', html: '<p>x</p>', answerLater: true })])];
    await refreshed(scan);
    expect(rowsOf(scan, { status: 'loaded', open: ['c1'] }).rows[0]).toMatchObject({ title: 'Plan', messageId: 'm1', state: 'found' });
  });

  test('a burst of events is one read in flight and one follow-up, and both publish', async () => {
    const server = fakeSession([reply('m1', fence(A))]);
    const scan = await started(server);
    const before = server.state.pageReads.length;
    const done = publishes(scan, 2);
    for (let event = 0; event < 6; event += 1) scan.refresh();
    await done;
    expect(server.state.pageReads.length - before).toBe(2);
    expect(server.state.inboxReads).toBe(3);
  });

  test('an event during a read publishes that read, then one more read follows', async () => {
    const server = fakeSession([reply('m1', fence(A))]);
    const order: string[] = [];
    const scan = new DecisionScan({
      ...server.deps,
      readInbox: async (signal) => { order.push('inbox'); return server.deps.readInbox(signal); },
      readPage: async (cursor, signal) => { order.push('page'); return server.deps.readPage(cursor, signal); },
    }, undefined);
    scan.start();
    await idle(scan);
    expect(order).toEqual(['inbox', 'page']);
    server.state.inbox = [answer('i1', 'm1', A)];
    const first = publishes(scan, 1);
    scan.refresh();
    scan.refresh();
    await first;
    expect(ids(scan)).toEqual([]);
    await publishes(scan, 1);
    expect(order).toEqual(['inbox', 'page', 'inbox', 'page', 'inbox', 'page']);
  });

  test('a tool appended while the first read is held lists the decision after the next read', async () => {
    const body = fence(A);
    const server = fakeSession([reply('m1', body, { ended: false })]);
    let open!: () => void;
    const gate = new Promise<void>((resolve) => { open = resolve; });
    let held = true;
    let captured!: () => void;
    const readStarted = new Promise<void>((resolve) => { captured = resolve; });
    const scan = new DecisionScan({
      ...server.deps,
      readPage: async (cursor, signal) => {
        const snapshot = await server.deps.readPage(cursor, signal);
        if (held) {
          held = false;
          captured();
          await gate;
        }
        return snapshot;
      },
    }, undefined);
    scan.start();
    await readStarted;
    server.state.items = [reply('m1', body, { ended: true })];
    scan.refresh();
    open();
    await until(scan, () => rowsOf(scan).checking);
    expect(ids(scan)).toEqual([]);
    await until(scan, () => ids(scan).length === 1);
    expect(ids(scan)).toEqual(['block:m1:0']);
  });

  test('a restart while a head read is in flight sends no second head read until it returns, and older pages stay independent', async () => {
    const items = [reply('m1', fence(A)), ...Array.from({ length: 5 }, (_, index) => user(`m${index + 2}`))];
    const server = fakeSession(items, { firstLimit: 2, pageSize: 2 });
    let active = 0;
    let most = 0;
    let holdNext = false;
    let heldStarted!: () => void;
    const held = new Promise<void>((resolve) => { heldStarted = resolve; });
    let open!: () => void;
    const gate = new Promise<void>((resolve) => { open = resolve; });
    const scan = new DecisionScan({
      ...server.deps,
      readPage: async (cursor, signal) => {
        if (cursor !== undefined) return server.deps.readPage(cursor, signal);
        active += 1;
        most = Math.max(most, active);
        try {
          if (holdNext) {
            holdNext = false;
            heldStarted();
            await gate;
          }
          return await server.deps.readPage(cursor, signal);
        } finally {
          active -= 1;
        }
      },
    }, undefined);
    scan.start();
    await idle(scan);
    holdNext = true;
    scan.refresh();
    await held;
    scan.start();
    for (let tick = 0; tick < 20; tick += 1) await Promise.resolve();
    expect(active).toBe(1);
    open();
    await until(scan, (snapshot) => snapshot.status === 'complete');
    expect(most).toBe(1);
    expect(ids(scan)).toEqual(['block:m1:0']);
  });

  test('a change per read still publishes every read and reaches the older pages', async () => {
    const items = [reply('m1', fence(A)), ...Array.from({ length: 11 }, (_, index) => user(`m${String(index + 2).padStart(2, '0')}`))];
    const server = fakeSession(items, { firstLimit: 2, pageSize: 2 });
    const scan = server.scan();
    let seen = 0;
    const stop = scan.subscribe(() => {
      seen += 1;
      scan.refresh();
    });
    scan.start();
    await until(scan, (snapshot) => snapshot.status === 'incomplete');
    scan.more();
    await until(scan, (snapshot) => snapshot.status === 'complete');
    stop();
    expect(ids(scan)).toEqual(['block:m1:0']);
    scan.dispose();
    expect(seen).toBeGreaterThan(2);
  });

  test('a failed re-read is shown as an error with Retry, never as nothing changed', async () => {
    const server = fakeSession([reply('m1', fence(A))]);
    const scan = await started(server);
    server.state.failPage = () => true;
    await refreshed(scan);
    expect(scan.getSnapshot().refreshFailed).toBe(true);
    expect(scan.getSnapshot().status).toBe('complete');
    expect(rowsOf(scan).failed).toBe(true);
    expect(rowsOf(scan).none).toBe(false);
    server.state.failPage = null;
    const done = publishes(scan, 1);
    scan.retry();
    await done;
    expect(scan.getSnapshot().refreshFailed).toBe(false);
    expect(rowsOf(scan).none).toBe(false);
    expect(ids(scan)).toEqual(['block:m1:0']);
  });

  test('a successful head refresh clears its own error and keeps the older scan\'s status', async () => {
    const server = fakeSession([reply('m1', fence(A)), user('m2'), user('m3'), user('m4')], { firstLimit: 2 });
    server.state.failPage = (cursor) => cursor === '2';
    const scan = await started(server);
    expect(scan.getSnapshot().status).toBe('error');
    server.state.failPage = (cursor) => cursor === undefined;
    await refreshed(scan);
    expect(scan.getSnapshot().refreshFailed).toBe(true);
    server.state.failPage = (cursor) => cursor === '2';
    await refreshed(scan);
    expect(scan.getSnapshot().refreshFailed).toBe(false);
    expect(scan.getSnapshot().status).toBe('error');
  });
});

describe('live updates', () => {
  type Records = Item[];
  const stateOf = (records: Records) => ({
    message: { [SESSION]: records.map((record) => record.info) },
    part: Object.fromEntries(records.map((record) => [record.info.id, record.parts])),
  });
  const change = (scan: DecisionScan, before: Records, after: Records) => {
    const update = liveUpdateOf(stateOf(after), stateOf(before), SESSION);
    if (update === 'reread') scan.refresh();
    else if (update) scan.applyLive(update);
    return update;
  };
  const reads = (server: FakeSession) => ({ pages: server.state.pageReads.length, inbox: server.state.inboxReads });
  const settled = async () => { for (let tick = 0; tick < 20; tick += 1) await Promise.resolve(); };

  test('parts that settle and replies that arrive change the rows without a request for history', async () => {
    const first = reply('m1', fence(A), { ended: false });
    const server = fakeSession([first]);
    const scan = await started(server);
    const before = reads(server);
    const ended = { ...first, parts: reply('m1', fence(A)).parts };
    change(scan, [first], [ended]);
    expect(ids(scan)).toEqual(['block:m1:0']);
    expect(reads(server)).toEqual(before);
    change(scan, [ended], [ended, reply('m2', fence(B))]);
    await settled();
    expect(ids(scan)).toEqual(['block:m1:0', 'block:m2:0']);
    expect(reads(server)).toEqual({ pages: before.pages, inbox: before.inbox + 1 });
  });

  test('a page a script opens on screen is found without a request for history', async () => {
    const call = scriptCall('m1', 'c1', { title: 'Plan', html: '<p>x</p>', answerLater: true });
    if (call.type !== 'tool') throw new Error('a script call is a tool part');
    const running = withParts('m1', [{ ...call, state: { status: 'running', input: {}, time: { start: 1 } } }]);
    const server = fakeSession([running]);
    const scan = await started(server);
    const before = reads(server);
    change(scan, [running], [{ ...running, parts: [call] }]);
    expect(rowsOf(scan, { status: 'loaded', open: ['c1'] }).rows).toMatchObject([{ state: 'found', title: 'Plan', messageId: 'm1' }]);
    expect(reads(server)).toEqual(before);
  });

  test('a batch of twenty settled messages costs no history page and at most two inbox reads', async () => {
    const server = fakeSession([user('m00')]);
    const scan = await started(server);
    const before = reads(server);
    jest.useFakeTimers();
    try {
      let records: Records = [user('m00')];
      for (let index = 1; index <= 20; index += 1) {
        const next = [...records, reply(`m${String(index).padStart(2, '0')}`, fence(A))];
        change(scan, records, next);
        records = next;
      }
      await settled();
      jest.advanceTimersByTime(1_000);
      await settled();
    } finally {
      jest.useRealTimers();
    }
    expect(ids(scan)).toHaveLength(20);
    expect(reads(server)).toEqual({ pages: before.pages, inbox: before.inbox + 2 });
  });

  test('an answer waiting in the inbox closes its block, and its delivery keeps it closed', async () => {
    const block = reply('m1', fence(A));
    const server = fakeSession([block]);
    const scan = await started(server);
    const pages = reads(server).pages;
    const delivered = answer('i1', 'm1', A);
    const waiting = { ...delivered, info: { ...delivered.info, pending: true as const } };
    server.state.inbox = [delivered];
    change(scan, [block], [block, waiting]);
    await settled();
    expect(ids(scan)).toEqual([]);
    server.state.inbox = [];
    server.state.items = [block, delivered];
    change(scan, [block, waiting], [block, delivered]);
    await settled();
    expect(ids(scan)).toEqual([]);
    expect(reads(server).pages).toBe(pages);
  });

  test('an answer that left the inbox before its delivery arrived stays closed and is looked up in the history', async () => {
    const block = reply('m1', fence(A));
    const server = fakeSession([block]);
    server.state.inbox = [answer('i1', 'm1', A)];
    const scan = await started(server);
    server.state.inbox = [];
    server.state.items = [block, answer('i1', 'm1', A)];
    const seen: string[][] = [];
    scan.subscribe(() => seen.push(ids(scan)));
    change(scan, [block], [block, user('m2')]);
    await settled();
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.flat()).toEqual([]);
    expect(reads(server).pages).toBe(2);
  });

  test('a message that leaves the store is read again from the server; a cancelled inbox message is not', async () => {
    const block = reply('m1', fence(A));
    const server = fakeSession([block, user('m2')]);
    const scan = await started(server);
    const waiting: Item = { ...user('i1'), info: { id: 'i1', sessionID: SESSION, role: 'user', time: { created: 4 }, pending: true } };
    const cancelled = liveUpdateOf(stateOf([block]), stateOf([block, waiting]), SESSION);
    expect(cancelled).toEqual({ order: ['m1'], changed: [], inbox: true });
    server.state.items = [user('m2')];
    const done = publishes(scan, 1);
    expect(change(scan, [block, user('m2')], [user('m2')])).toBe('reread');
    await done;
    expect(ids(scan)).toEqual([]);
  });

  test('a change during the first read is kept, and older messages the chat loads wait for the history pass', async () => {
    const items = [reply('m1', fence(A)), ...Array.from({ length: 11 }, (_, index) => user(`m${String(index + 2).padStart(2, '0')}`))];
    const server = fakeSession(items, { firstLimit: 2, pageSize: 2 });
    let open!: () => void;
    const gate = new Promise<void>((resolve) => { open = resolve; });
    const readPage = server.deps.readPage;
    server.deps.readPage = async (cursor, signal) => {
      const page = await readPage(cursor, signal);
      if (cursor === undefined) await gate;
      return page;
    };
    const scan = server.scan();
    scan.start();
    await settled();
    const arrived = reply('m13', fence(B));
    change(scan, items.slice(-2), [...items.slice(-2), arrived]);
    open();
    await idle(scan);
    expect(ids(scan)).toEqual(['block:m13:0']);
    change(scan, [...items.slice(-2), arrived], [...items, arrived]);
    expect(ids(scan)).toEqual(['block:m13:0']);
    scan.more();
    await until(scan, (snapshot) => snapshot.status === 'complete');
    expect(scan.getSnapshot().messages.map((message) => message.id)).toEqual([...items, arrived].map((item) => item.info.id));
    expect(ids(scan)).toEqual(['block:m1:0', 'block:m13:0']);
    expect(readFirst(server)).toBe(1);
  });

  test('a message the store holds without its content keeps what the scan read', async () => {
    const block = reply('m1', fence(A));
    const scan = await started(fakeSession([block]));
    scan.applyLive({ order: ['m1'], changed: [{ info: block.info, parts: undefined }], inbox: false });
    expect(ids(scan)).toEqual(['block:m1:0']);
  });

  test('a text delta is no change', () => {
    const first = reply('m1', fence(A), { ended: false });
    const longer = reply('m1', `${fence(A)} more`, { ended: false });
    expect(liveUpdateOf(stateOf([{ ...first, parts: longer.parts }]), stateOf([first]), SESSION)).toBeNull();
  });
});

describe('answers', () => {
  const closed = (answers: (Item | Synthetic)[], inbox: Synthetic[] = []) => {
    const server = fakeSession([reply('m1', fence(A)), ...answers]);
    server.state.inbox = inbox;
    return started(server);
  };

  test('a valid answer closes the block; an invalid or non-synthetic one does not', async () => {
    expect(ids(await closed([answer('m2', 'm1', A)]))).toEqual([]);
    const invalid = synthetic('m2', { openchamberUiBlockAnswer: { messageId: 'm1', block: keyOf(A) } });
    expect(ids(await closed([invalid]))).toEqual(['block:m1:0']);
    const plain: Item = {
      info: { id: 'm3', sessionID: SESSION, role: 'user', time: { created: 3 }, metadata: answer('m3', 'm1', A).info.metadata },
      parts: [],
    };
    expect(ids(await closed([plain]))).toEqual(['block:m1:0']);
    expect(ids(await closed([answer('m2', 'm1', B)]))).toEqual(['block:m1:0']);
  });

  test('an answer pending in the inbox closes the block, once delivered it still does, and cancelled it reopens it', async () => {
    const server = fakeSession([reply('m1', fence(A))]);
    server.state.inbox = [answer('i1', 'm1', A)];
    const scan = await started(server);
    expect(ids(scan)).toEqual([]);
    expect(rowsOf(scan).none).toBe(true);
    server.state.inbox = [];
    server.state.items = [reply('m1', fence(A)), answer('i1', 'm1', A)];
    await refreshed(scan);
    expect(ids(scan)).toEqual([]);
    server.state.items = [reply('m1', fence(A))];
    await refreshed(scan);
    expect(ids(scan)).toEqual(['block:m1:0']);
  });

  test('an answer delivered between the inbox read and the history read stays closed, and so does one delivered while the turn ends', async () => {
    const server = fakeSession([reply('m1', fence(A))]);
    server.state.inbox = [answer('i1', 'm1', A)];
    const scan = new DecisionScan({
      ...server.deps,
      readInbox: async (signal) => {
        const read = await server.deps.readInbox(signal);
        server.state.inbox = [];
        server.state.items = [reply('m1', fence(A)), answer('i1', 'm1', A)];
        return read;
      },
    }, undefined);
    scan.start();
    await idle(scan);
    expect(ids(scan)).toEqual([]);
    expect(rowsOf(scan).none).toBe(true);
    await refreshed(scan);
    expect(ids(scan)).toEqual([]);
    expect(rowsOf(scan).none).toBe(true);
  });

  test('an answer sent from a second client closes the block on the next re-read', async () => {
    const server = fakeSession([reply('m1', fence(A))]);
    const scan = await started(server);
    server.state.items = [reply('m1', fence(A)), answer('m2', 'm1', A)];
    await refreshed(scan);
    expect(ids(scan)).toEqual([]);
  });

  test('a failed inbox read leaves the block unknown, not a row and not none', async () => {
    const server = fakeSession([reply('m1', fence(A))]);
    server.state.failInbox = true;
    const scan = await started(server);
    const list = rowsOf(scan);
    expect(list.rows).toEqual([]);
    expect(list.unknown).toBe(true);
    expect(list.none).toBe(false);
    server.state.failInbox = false;
    await refreshed(scan);
    expect(ids(scan)).toEqual(['block:m1:0']);
  });

  test('an answer inside the staged revert answers nothing', async () => {
    const server = fakeSession([reply('m1', fence(A)), user('m2'), answer('m3', 'm1', A)]);
    expect(ids(await started(server, 'm2'))).toEqual(['block:m1:0']);
  });
});

describe('the verdict cache', () => {
  test('belongs to its scan: the same scan reuses it, a new scan (a switch) starts empty and judges again', async () => {
    const first = await started(fakeSession([reply('m1', fence(A))]));
    const second = await started(fakeSession([reply('m1', fence(A))]));
    const listOf = (scan: DecisionScan) => listDecisions(scan.getSnapshot(), none, NO_CATALOG, verdictCacheOf(scan)).rows.length;
    expect(verdictCacheOf(first)).toBe(verdictCacheOf(first));
    expect(verdictCacheOf(second)).not.toBe(verdictCacheOf(first));
    expect(listOf(first)).toBe(1);
    // Poison the first scan's cached verdict: only a reused cache can show it.
    for (const known of verdictCacheOf(first).get(NO_CATALOG)?.values() ?? []) Object.assign(known, { kind: 'none' });
    expect(listOf(first)).toBe(0);
    expect(verdictCacheOf(second).get(NO_CATALOG)).toBeUndefined();
    expect(listOf(second)).toBe(1);
  });
});

describe('later pages', () => {
  const open = (...callIDs: string[]): OpenPagesSource => ({ status: 'loaded', open: callIDs });
  const withPages = (...parts: Part[]) => fakeSession([withParts('m1', parts)]);
  const titles = (scan: DecisionScan, source: OpenPagesSource) => rowsOf(scan, source).rows.map((row) => row.kind === 'page' && row.title);

  test('the title comes through nested, flat and spilled inputs, and from a page opened by a script', async () => {
    const server = withPages(
      pageCall('m1', 'nested', { parameters: { title: 'Nested', html: '<p>x</p>', answerLater: true } }),
      pageCall('m1', 'flat', { title: 'Flat', html: '<p>x</p>', answerLater: true }),
      pageCall('m1', 'spilled', { action: JSON.stringify({ title: 'Spilled', html: '<p>x</p>', answerLater: true }) }),
      scriptCall('m1', 'scripted', { title: 'Scripted', html: '<p>x</p>', answerLater: true }),
    );
    const scan = await started(server);
    expect(titles(scan, open('nested', 'flat', 'spilled', 'scripted'))).toEqual(['Nested', 'Flat', 'Spilled', 'Scripted']);
  });

  test('an untitled html page has no title; an untitled ui page is named by its first question', async () => {
    const server = withPages(
      pageCall('m1', 'html', { html: '<p>x</p>', answerLater: true }),
      pageCall('m1', 'ui', { ui: A, answerLater: true }),
    );
    const scan = await started(server);
    expect(titles(scan, open('html', 'ui'))).toEqual([null, 'Deploy now?']);
  });

  test('an untitled ui page of a Card and Buttons is named by the Card, like a reply block; a ui page with neither stays untitled', async () => {
    const card = 'root = Stack([c])\nc = Card("Ship the release", [Button("Go", "primary", "ship"), Button("Wait", "secondary", "wait")])';
    const server = withPages(
      pageCall('m1', 'card', { ui: card, answerLater: true }),
      pageCall('m1', 'bare', { ui: 'root = Stack([t])\nt = Text("Nothing to ask")', answerLater: true }),
    );
    const scan = await started(server);
    expect(titles(scan, open('card', 'bare'))).toEqual(['Ship the release', null]);
  });

  test('a page is locating while the scan is incomplete and not found after a complete scan; it stays open', async () => {
    const server = fakeSession([withParts('m1', [pageCall('m1', 'c1', { title: 'Old', html: '<p>x</p>', answerLater: true })]), user('m2'), user('m3')], { firstLimit: 1, pageSize: 1 });
    const scan = server.scan();
    scan.start();
    expect(rowsOf(scan, open('c1', 'ghost')).rows.map((row) => row.kind === 'page' && row.state)).toEqual(['locating', 'locating']);
    await until(scan, (snapshot) => snapshot.status === 'complete');
    expect(rowsOf(scan, open('c1', 'ghost')).rows.map((row) => row.kind === 'page' && [row.callID, row.state, row.messageId]))
      .toEqual([['c1', 'found', 'm1'], ['ghost', 'not-found', null]]);
  });

  test('a page whose call a staged revert hides keeps its row without a jump; undo restores the jump and a commit says not found', async () => {
    const server = fakeSession([user('m1'), withParts('m2', [pageCall('m2', 'c1', { title: 'Plan', html: '<p>x</p>', answerLater: true })])]);
    const scan = await started(server, 'm2');
    expect(rowsOf(scan, open('c1')).rows[0]).toMatchObject({ state: 'hidden', title: 'Plan' });
    scan.setRevert(undefined);
    await idle(scan);
    expect(rowsOf(scan, open('c1')).rows[0]).toMatchObject({ state: 'found', messageId: 'm2' });
    server.state.items = [user('m1')];
    scan.setRevert('m2');
    await idle(scan);
    expect(rowsOf(scan, open('c1')).rows[0]).toMatchObject({ state: 'not-found', messageId: null });
  });

  test('pages are not listed while the source is loading, failed or unavailable, and none is not claimed', async () => {
    const scan = await started(withPages(pageCall('m1', 'c1', { title: 'Plan', html: '<p>x</p>', answerLater: true })));
    for (const status of ['loading', 'failed'] as const) {
      const list = rowsOf(scan, { status });
      expect(list.rows).toEqual([]);
      expect(list.none).toBe(false);
      expect(list.pages).toBe(status);
    }
    expect(rowsOf(scan, none).none).toBe(true);
  });

  test('rows are oldest first across older pages and both kinds, in part order within a message', async () => {
    const p1 = pageCall('m1', 'c1', { title: 'First', html: '<p>x</p>', answerLater: true });
    const p3 = pageCall('m3', 'c3', { title: 'Third', html: '<p>x</p>', answerLater: true });
    const withText = reply('m3', fence(B));
    const items = [withParts('m1', [p1]), user('m2'), { ...withText, parts: [p3, ...withText.parts] }, reply('m4', fence(A))];
    const scan = await started(fakeSession(items, { firstLimit: 1, pageSize: 1 }));
    expect(ids(scan, open('c1', 'c3'))).toEqual(['page:c1', 'page:c3', 'block:m3:1', 'block:m4:0']);
  });

  test('an empty history is none once every source is known', async () => {
    const scan = await started(fakeSession([]));
    expect(rowsOf(scan).none).toBe(true);
    expect(rowsOf(scan, { status: 'loaded', open: [] }).none).toBe(true);
  });
});
