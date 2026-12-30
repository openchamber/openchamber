import { afterEach, describe, expect, it, vi } from 'vitest';
import { mergeMetadataPatch } from '../openchamber-sessions/session-metadata-store.js';
import { decideAssist, decideWrapUp } from './questions.js';
import { createSessionWorkRuntime } from './runtime.js';
import { createSessionLineage } from '../session-lineage.js';
import { createQuietCompaction } from '../event-stream/quiet-compaction.js';
import { translateWireEvent } from '../event-stream/translate-v2.js';

const ENDPOINT = { url: 'https://jev.test', model: 'jev', headers: {} };
const OPEN_RETRY_DELAYS_MS = [5, 5];
const DONE_HINT_DELAY_MS = 5;

// v2 serves a session's messages newest first.
const settledPair = [
  { id: 'msg_a1', type: 'assistant', content: [{ type: 'text', text: 'Here is how it works.' }], finish: 'stop', time: { completed: 2 } },
  { id: 'msg_u1', type: 'user', text: 'How does the sidebar work?', time: { created: 1 } },
];
const answeredTurn = [
  { id: 'msg_idle', type: 'idle', outcome: 'succeeded' },
  { id: 'msg_a2', type: 'assistant', content: [{ type: 'text', text: 'Done, try it.' }], finish: 'stop', time: { completed: 4 } },
  { id: 'msg_u2', type: 'user', text: 'Implement it', time: { created: 3 } },
  ...settledPair,
];

const stubOpenCode = ({ session = {}, records = answeredTurn } = {}) => {
  const fetchMock = vi.fn(async (input) => {
    const url = new URL(String(input));
    let body;
    if (url.pathname === '/api/session/ses_1') body = { data: { id: 'ses_1', ...session } };
    else if (url.pathname === '/api/session/ses_1/message') body = { data: records, cursor: {} };
    else throw new Error(`unexpected ${url.pathname}`);
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};

const makeRuntime = ({
  metadata = {},
  answers = {},
  askError = null,
  settings = {},
  endpoint = ENDPOINT,
  lineage = null,
  isSessionArchived = async () => false,
  isWorktreePinned = async () => false,
  doneHintDelayMs = DONE_HINT_DELAY_MS,
  activityProbe = null,
  globalEventHub = null,
} = {}) => {
  const records = new Map([['ses_1', metadata]]);
  const written = Promise.withResolvers();
  const readMetadata = vi.fn(async (id) => records.get(id) ?? {});
  const updateMetadata = vi.fn(async (id, decide) => {
    const current = records.get(id) ?? {};
    const patch = decide(current);
    if (!patch) {
      written.resolve();
      return { metadata: current, changed: false };
    }
    const merged = mergeMetadataPatch(current, patch);
    records.set(id, merged);
    written.resolve();
    return { metadata: merged, changed: true };
  });
  const jev = { ask: vi.fn(async () => { if (askError) throw askError; return { answers, ms: 5 }; }) };
  let time = 100;
  const runtime = createSessionWorkRuntime({
    buildOpenCodeUrl: (fetchPath) => `http://opencode.test${fetchPath}`,
    getOpenCodeAuthHeaders: () => ({}),
    getSettings: () => ({ enabled: true, pinnedInWork: false, doneHint: true, reviewOffer: true, ...settings }),
    classifierEndpoint: async () => endpoint,
    jev,
    readMetadata,
    updateMetadata,
    isSessionArchived,
    isWorktreePinned,
    chatRoots: ['/home/me/.config/openchamber/chats'],
    lineage,
    now: () => time++,
    openRetryDelaysMs: OPEN_RETRY_DELAYS_MS,
    doneHintDelayMs,
    activityProbe,
    globalEventHub,
  });
  return { runtime, jev, readMetadata, updateMetadata, records, written: written.promise };
};

const restored = { type: 'session.unarchived', properties: { sessionID: 'ses_1' } };
const busy = { type: 'session.status', properties: { sessionID: 'ses_1', status: { type: 'busy' } } };
const workState = (records) => records.get('ses_1').openchamber?.work?.state;

const sent = (id = 'msg_new', text = 'Now fix the header') => ({
  type: 'message.updated',
  properties: { sessionID: 'ses_1', info: { id, role: 'user', text, time: { created: 50 } } },
});

/** Jev's answers to the looks-done signs: a report with nothing going on, waited for or offered. */
const looksDone = { report: { noul: 0.9 }, agent_continues: { noul: 0.1 }, waits_reader: { noul: 0.1 }, offers_agent: { noul: 0.1 } };
const notDone = { ...looksDone, agent_continues: { noul: 0.8 } };

const settle = async (check) => {
  for (let i = 0; i < 50 && !check(); i += 1) await new Promise((resolve) => setTimeout(resolve, 5));
};

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('session work decisions', () => {
  it('keeps an assist field Jev did not answer, and drops only a clear no', () => {
    expect(decideAssist({})).toEqual({ recap: true, suggestion: true });
    // Looks done needs every sign answered: an unanswered one never hints.
    expect(decideWrapUp(looksDone)).toBe(true);
    expect(decideWrapUp({ ...looksDone, offers_agent: undefined })).toBe(false);
    expect(decideWrapUp(notDone)).toBe(false);
    expect(decideAssist({ recap: { noul: 0.2 }, agent_continues: { noul: 0.1 }, waits_reader: { noul: 0.1 }, offers_agent: { noul: 0.1 } })).toEqual({ recap: false, suggestion: false });
    // A question or an offer is what the ready replies answer.
    expect(decideAssist({ agent_continues: { noul: 0.1 }, waits_reader: { noul: 0.8 }, offers_agent: { noul: 0.1 } })).toMatchObject({ suggestion: true });
    expect(decideAssist({ agent_continues: { noul: 0.1 }, waits_reader: { noul: 0.1 }, offers_agent: { noul: 0.8 } })).toMatchObject({ suggestion: true });
    expect(decideAssist({ recap: { noul: 0.6 }, agent_continues: { noul: 0.7 }, waits_reader: { noul: 0.2 } })).toEqual({ recap: true, suggestion: true });
  });
});

describe('session work runtime: a message was sent', () => {
  it('opens the session on a sent message without asking Jev', async () => {
    stubOpenCode();
    const { runtime, jev, records, written } = makeRuntime();

    runtime.processPayload(sent());
    await written;

    expect(jev.ask).not.toHaveBeenCalled();
    expect(records.get('ses_1')).toMatchObject({ openchamber: { work: { state: 'open', openedBy: 'auto' } } });
  });

  it('opens nothing in a pinned session or in a session of a pinned worktree', async () => {
    stubOpenCode({ session: { location: { directory: '/repo-wt' } } });
    const pinnedSession = makeRuntime({ metadata: { openchamber: { pinned: { at: 1 } } } });
    pinnedSession.runtime.processPayload(sent());
    await settle(() => pinnedSession.updateMetadata.mock.calls.length > 0);
    expect(pinnedSession.records.get('ses_1')).toEqual({ openchamber: { pinned: { at: 1 } } });

    const isWorktreePinned = vi.fn(async () => true);
    const inPinnedWorktree = makeRuntime({ isWorktreePinned });
    inPinnedWorktree.runtime.processPayload(sent());
    await settle(() => isWorktreePinned.mock.calls.length > 0);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(isWorktreePinned).toHaveBeenCalledWith('/repo-wt');
    expect(inPinnedWorktree.updateMetadata).not.toHaveBeenCalled();
  });

  it('opens a pinned session in a pinned worktree while pinned ones may be in work', async () => {
    stubOpenCode({ session: { location: { directory: '/repo-wt' } } });
    const { runtime, records, written } = makeRuntime({
      metadata: { openchamber: { pinned: { at: 1 } } }, settings: { pinnedInWork: true }, isWorktreePinned: async () => true,
    });
    runtime.processPayload(sent());
    await written;
    expect(records.get('ses_1')).toMatchObject({ openchamber: { pinned: { at: 1 }, work: { state: 'open', openedBy: 'auto' } } });
  });

  it('opens the session on a message with only an attachment or attached context', async () => {
    stubOpenCode();
    const { runtime, records, written } = makeRuntime();

    runtime.processPayload(sent('msg_files', ''));
    await written;

    expect(records.get('ses_1')).toMatchObject({ openchamber: { work: { state: 'open', openedBy: 'auto' } } });
  });

  it('opens the session on a shell command the user ran', async () => {
    stubOpenCode();
    const { runtime, records, written } = makeRuntime();

    runtime.processPayload({ type: 'session.shell.started', id: 'evt_shell', created: 50, properties: { sessionID: 'ses_1' } });
    await written;

    expect(records.get('ses_1')).toMatchObject({ openchamber: { work: { state: 'open', openedBy: 'auto' } } });
  });

  it('reopens a session closed before the message was sent, and keeps one closed after it', async () => {
    stubOpenCode();
    // `sent()` is created at 50.
    const reopened = makeRuntime({ metadata: { openchamber: { work: { state: 'done', doneAt: 40 } } } });
    reopened.runtime.processPayload(sent());
    await reopened.written;
    expect(reopened.records.get('ses_1').openchamber.work.state).toBe('open');

    const kept = makeRuntime({ metadata: { openchamber: { work: { state: 'done', doneAt: 60 } } } });
    kept.runtime.processPayload(sent());
    await kept.written;
    expect(kept.records.get('ses_1').openchamber.work.state).toBe('done');
  });

  it('reads nothing for a session already in work, and handles a message once', async () => {
    const fetchMock = stubOpenCode();
    const open = makeRuntime({ metadata: { openchamber: { work: { state: 'open' } } } });
    open.runtime.processPayload(sent());
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(open.updateMetadata).not.toHaveBeenCalled();

    const fresh = makeRuntime();
    fresh.runtime.processPayload(sent('msg_x'));
    fresh.runtime.processPayload(sent('msg_x'));
    await settle(() => fresh.updateMetadata.mock.calls.length > 0);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fresh.updateMetadata).toHaveBeenCalledTimes(1);
  });

  it('skips a known subsession without reading it, and learns one it had to read', async () => {
    const lineage = createSessionLineage();
    lineage.remember('ses_1', 'ses_parent');
    const fetchMock = stubOpenCode();
    const known = makeRuntime({ lineage });
    known.runtime.processPayload(sent());
    expect(await known.runtime.evaluateTurnEnd({ sessionId: 'ses_1', directory: '/repo', assist: { recap: true, suggestion: true } })).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(known.jev.ask).not.toHaveBeenCalled();
    vi.unstubAllGlobals();

    const learning = createSessionLineage();
    stubOpenCode({ session: { parentID: 'ses_parent' } });
    const unknown = makeRuntime({ lineage: learning });
    await unknown.runtime.evaluateTurnEnd({ sessionId: 'ses_1', directory: '/repo', assist: { recap: true, suggestion: true } });
    expect(learning.isChild('ses_1')).toBe(true);
  });

  it('opens nothing with In work off, or in a child, review, /btw, scheduled, or chat session', async () => {
    for (const setup of [
      { runtime: { settings: { enabled: false } } },
      { session: { parentID: 'ses_parent' } },
      { session: { metadata: { openchamber: { kind: 'review', originalSessionID: 'ses_0' } } } },
      { session: { metadata: { openchamber: { kind: 'btw', originalSessionID: 'ses_0' } } } },
      { session: { metadata: { openchamber: { kind: 'scheduled' } } } },
      { session: { location: { directory: '/home/me/.config/openchamber/chats/2026-09-27/hello' } } },
    ]) {
      stubOpenCode({ session: setup.session });
      const { runtime, updateMetadata } = makeRuntime(setup.runtime);
      runtime.processPayload(sent());
      await new Promise((resolve) => setTimeout(resolve, 30));
      expect(updateMetadata).not.toHaveBeenCalled();
      vi.unstubAllGlobals();
    }
  });
});

describe('session work runtime: recovering an open that failed', () => {
  it('opens after a failed metadata read, session read or write, with no second delivery', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (const fail of ['metadata', 'session', 'write']) {
      const fetchMock = stubOpenCode();
      const { runtime, readMetadata, updateMetadata, records, written } = makeRuntime();
      if (fail === 'metadata') readMetadata.mockRejectedValueOnce(new Error('store unreadable'));
      if (fail === 'session') fetchMock.mockRejectedValueOnce(new Error('ECONNRESET'));
      if (fail === 'write') updateMetadata.mockRejectedValueOnce(new Error('write failed'));

      runtime.processPayload(sent('msg_retry'));
      await vi.advanceTimersByTimeAsync(OPEN_RETRY_DELAYS_MS[0]);
      await written;
      expect(workState(records), fail).toBe('open');
      vi.unstubAllGlobals();
    }
  });

  it('gives up after its bounded retries', async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    stubOpenCode();
    const { runtime, updateMetadata } = makeRuntime();
    updateMetadata.mockRejectedValue(new Error('write failed'));

    runtime.processPayload(sent('msg_retry'));
    for (const delay of OPEN_RETRY_DELAYS_MS) await vi.advanceTimersByTimeAsync(delay);
    // The first try and one per retry delay.
    expect(updateMetadata).toHaveBeenCalledTimes(3);
    expect(warn).toHaveBeenLastCalledWith(expect.stringContaining('gave up'), 'write failed');
  });

  it('does not retry a session OpenCode no longer has', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fetchMock = vi.fn(async () => new Response(
      JSON.stringify({ _tag: 'SessionNotFoundError', sessionID: 'ses_1', message: 'Session not found' }),
      { status: 404, headers: { 'content-type': 'application/json' } },
    ));
    vi.stubGlobal('fetch', fetchMock);
    const { runtime } = makeRuntime();

    runtime.processPayload(sent('msg_gone'));
    for (const delay of OPEN_RETRY_DELAYS_MS) await vi.advanceTimersByTimeAsync(delay);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('opens a session a message reached while archived once it is restored', async () => {
    stubOpenCode();
    let archived = true;
    const { runtime, updateMetadata, records } = makeRuntime({ isSessionArchived: async () => archived });

    runtime.processPayload(sent('msg_archived'));
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(updateMetadata).not.toHaveBeenCalled();

    archived = false;
    runtime.processPayload(restored);
    await settle(() => workState(records) === 'open');
    expect(workState(records)).toBe('open');

    // A later restore owes nothing more.
    runtime.processPayload(restored);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(updateMetadata).toHaveBeenCalledTimes(1);
  });

  it('keeps a session closed when the user closed it after the message, even once restored', async () => {
    stubOpenCode();
    let archived = true;
    const { runtime, records } = makeRuntime({ isSessionArchived: async () => archived });

    runtime.processPayload(sent('msg_archived'));
    await new Promise((resolve) => setTimeout(resolve, 20));
    // The user marks it done after the message was sent (`sent()` is created at 50).
    records.set('ses_1', { openchamber: { work: { state: 'done', doneAt: 60 } } });
    archived = false;
    runtime.processPayload(restored);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(workState(records)).toBe('done');
  });

  it('opens nothing on a restore once In work was turned off', async () => {
    stubOpenCode();
    let archived = true;
    const settings = { enabled: true };
    const { runtime, records } = makeRuntime({ settings, isSessionArchived: async () => archived });
    runtime.processPayload(sent('msg_archived'));
    await new Promise((resolve) => setTimeout(resolve, 20));
    archived = false;
    settings.enabled = false;
    runtime.processPayload(restored);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(workState(records)).toBeUndefined();
  });

  it('writes nothing once stopped while it read the archive state', async () => {
    stubOpenCode();
    let answerArchived;
    const { runtime, updateMetadata } = makeRuntime({
      isSessionArchived: () => new Promise((resolve) => { answerArchived = resolve; }),
    });
    runtime.processPayload(sent('msg_stop'));
    await settle(() => answerArchived !== undefined);
    runtime.stop();
    answerArchived(false);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(updateMetadata).not.toHaveBeenCalled();
  });

  it('does not start another turn when it retries: the current turn still gets its hint', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    stubOpenCode();
    const { runtime, jev, updateMetadata, records, written } = makeRuntime({ settings: { enabled: true, reviewOffer: true } });
    const asked = Promise.withResolvers();
    let answer;
    jev.ask.mockImplementation(() => new Promise((resolve) => { answer = resolve; asked.resolve(); }));
    updateMetadata.mockRejectedValueOnce(new Error('write failed'));

    runtime.processPayload(sent('msg_turn'));
    runtime.processPayload(busy);
    const pending = runtime.evaluateTurnEnd({ sessionId: 'ses_1', directory: '/repo', assist: { recap: false, suggestion: false } });
    await asked.promise;
    await vi.advanceTimersByTimeAsync(OPEN_RETRY_DELAYS_MS[0]);
    await written;
    expect(workState(records)).toBe('open');

    answer({ answers: { review_ready: { noul: 0.9 } }, ms: 5 });
    await pending;
    expect(records.get('ses_1').openchamber.reviewOffer.at).toBeTypeOf('number');
  });
});

describe('session work runtime: a turn ended', () => {
  it('asks only the assist and review questions for a session not in work, and never opens it', async () => {
    stubOpenCode();
    const { runtime, jev, records } = makeRuntime({
      answers: { recap: { noul: 0.9 }, agent_continues: { noul: 0.1 }, waits_reader: { noul: 0.1 }, offers_agent: { noul: 0.1 } },
    });

    const gate = await runtime.evaluateTurnEnd({ sessionId: 'ses_1', directory: '/repo', assist: { recap: true, suggestion: true } });

    expect(jev.ask).toHaveBeenCalledTimes(1);
    expect(Object.keys(jev.ask.mock.calls[0][0].questions).sort()).toEqual(['agent_continues', 'offers_agent', 'recap', 'review_ready', 'waits_reader']);
    expect(jev.ask.mock.calls[0][0].state).toMatchObject({ request: 'Implement it', answer: 'Done, try it.' });
    expect(gate).toEqual({ recap: true, suggestion: false });
    expect(records.get('ses_1')).toEqual({});
  });

  it('asks only about the end of the work and a review in a session already in work, and a new turn retires the hint', async () => {
    vi.useFakeTimers();
    stubOpenCode();
    const { runtime, jev, records, updateMetadata } = makeRuntime({
      metadata: { openchamber: { work: { state: 'open', openedAt: 1 } } },
      answers: looksDone,
    });

    const gate = await runtime.evaluateTurnEnd({ sessionId: 'ses_1', directory: '/repo', assist: { recap: false, suggestion: false } });

    expect(Object.keys(jev.ask.mock.calls[0][0].questions)).toEqual(['report', 'agent_continues', 'waits_reader', 'offers_agent', 'review_ready']);
    expect(gate).toBeNull();
    await vi.advanceTimersByTimeAsync(DONE_HINT_DELAY_MS);
    expect(records.get('ses_1').openchamber.work.suggestDoneAt).toBeTypeOf('number');

    const busy = { type: 'session.status', properties: { sessionID: 'ses_1', status: { type: 'busy' } } };
    runtime.processPayload(busy);
    runtime.processPayload(busy);
    await updateMetadata.mock.results.at(-1).value;
    expect(records.get('ses_1').openchamber.work).not.toHaveProperty('suggestDoneAt');
    // One write for the hint, one to retire it: the second busy found nothing to retire.
    expect(updateMetadata).toHaveBeenCalledTimes(2);
  });

  it('classifies an opted-in notification with all composer hints off, and expires the verdict at the next turn', async () => {
    stubOpenCode({ session: { location: { directory: '/home/me/.config/openchamber/chats/my-chat' } } });
    const { runtime, jev, records } = makeRuntime({
      settings: { enabled: false, reviewOffer: false },
      answers: { ...looksDone, waits_reader: { noul: 0.95 } },
    });
    const onVerdict = vi.fn();
    await runtime.evaluateTurnEnd({
      sessionId: 'ses_1', directory: '/home/me/.config/openchamber/chats/my-chat',
      assist: { recap: false, suggestion: false },
      notifications: { workDone: true, waitingOnYou: true },
      notificationReplyId: 'msg_a2',
      onVerdict,
    });
    expect(jev.ask).toHaveBeenCalledTimes(1);
    expect(jev.ask.mock.calls[0][0].questions).toHaveProperty('waits_reader');
    expect(jev.ask.mock.calls[0][0].state).toEqual({ request: '', history: [], answer: 'Done, try it.' });
    expect(onVerdict).toHaveBeenCalledWith(expect.objectContaining({ kind: 'waitingOnYou', messageId: 'msg_a2' }));
    const [verdict] = onVerdict.mock.calls[0];
    expect(verdict.isCurrent()).toBe(true);
    expect(records.get('ses_1').openchamber.turnSigns).toMatchObject({ forMessageID: 'msg_a2', waits_reader: true });
    runtime.processPayload(busy);
    expect(verdict.isCurrent()).toBe(false);
    expect(records.get('ses_1')).toEqual({ openchamber: { turnSigns: { forMessageID: 'msg_a2', at: expect.any(Number), waits_reader: true } } });
  });

  it('never sends the next reply as the answer to an older turn check', async () => {
    stubOpenCode();
    const { runtime, jev } = makeRuntime();
    await runtime.evaluateTurnEnd({
      sessionId: 'ses_1', directory: '/repo',
      assist: { recap: true, suggestion: true },
      notifications: { workDone: true, waitingOnYou: true },
      notificationReplyId: 'msg_a1',
    });
    expect(jev.ask).not.toHaveBeenCalled();
  });

  it('leaves the end of the work unasked when the done hint is off, and still offers the review', async () => {
    vi.useFakeTimers();
    stubOpenCode();
    const { runtime, jev, records } = makeRuntime({
      metadata: { openchamber: { work: { state: 'open', openedAt: 1 } } },
      answers: { ...looksDone, review_ready: { noul: 0.9 } },
      settings: { doneHint: false },
    });

    await runtime.evaluateTurnEnd({ sessionId: 'ses_1', directory: '/repo', assist: { recap: false, suggestion: false } });

    expect(Object.keys(jev.ask.mock.calls[0][0].questions)).toEqual(['review_ready']);
    expect(records.get('ses_1').openchamber.reviewOffer.at).toBeTypeOf('number');
    await vi.advanceTimersByTimeAsync(DONE_HINT_DELAY_MS);
    expect(records.get('ses_1').openchamber.work).not.toHaveProperty('suggestDoneAt');
  });

  it('drops a pending done hint when the setting turns off before the pause ends', async () => {
    vi.useFakeTimers();
    stubOpenCode();
    const settings = { doneHint: true, reviewOffer: false };
    const { runtime, records } = makeRuntime({
      metadata: { openchamber: { work: { state: 'open', openedAt: 1 } } },
      answers: looksDone,
      settings,
      doneHintDelayMs: 20,
    });

    await runtime.evaluateTurnEnd({ sessionId: 'ses_1', directory: '/repo', assist: { recap: false, suggestion: false } });
    settings.doneHint = false;
    await vi.advanceTimersByTimeAsync(20);

    expect(records.get('ses_1').openchamber.work).not.toHaveProperty('suggestDoneAt');
  });

  it('offers a review at once, and looks done replaces it after the quiet pause', async () => {
    vi.useFakeTimers();
    stubOpenCode();
    const open = { openchamber: { work: { state: 'open', openedAt: 1 } } };
    const review = makeRuntime({ metadata: open, answers: { ...notDone, review_ready: { noul: 0.75 } } });
    await review.runtime.evaluateTurnEnd({ sessionId: 'ses_1', directory: '/repo', assist: { recap: false, suggestion: false } });
    expect(review.records.get('ses_1').openchamber.reviewOffer.at).toBeTypeOf('number');
    expect(review.records.get('ses_1').openchamber.work).not.toHaveProperty('suggestDoneAt');

    const both = makeRuntime({ metadata: open, answers: { ...looksDone, review_ready: { noul: 0.9 } }, doneHintDelayMs: 20 });
    await both.runtime.evaluateTurnEnd({ sessionId: 'ses_1', directory: '/repo', assist: { recap: false, suggestion: false } });
    expect(both.records.get('ses_1').openchamber.reviewOffer.at).toBeTypeOf('number');
    await vi.advanceTimersByTimeAsync(19);
    expect(both.records.get('ses_1').openchamber.work).not.toHaveProperty('suggestDoneAt');
    await vi.advanceTimersByTimeAsync(1);
    expect(both.records.get('ses_1').openchamber.work.suggestDoneAt).toBeTypeOf('number');
    expect(both.records.get('ses_1').openchamber).not.toHaveProperty('reviewOffer');
  });

  it('shows no done hint when the user writes again within the pause, or the runtime stops', async () => {
    vi.useFakeTimers();
    const doneHintDelayMs = 30;
    stubOpenCode();
    const open = { openchamber: { work: { state: 'open', openedAt: 1 } } };
    const replied = makeRuntime({ metadata: open, answers: looksDone, doneHintDelayMs });
    await replied.runtime.evaluateTurnEnd({ sessionId: 'ses_1', directory: '/repo', assist: { recap: false, suggestion: false } });
    replied.runtime.processPayload(sent('msg_next'));
    await vi.advanceTimersByTimeAsync(doneHintDelayMs);
    expect(replied.records.get('ses_1').openchamber.work).not.toHaveProperty('suggestDoneAt');

    // A late answer about an older turn leaves the newer turn's pending hint alone.
    const late = makeRuntime({ metadata: open, doneHintDelayMs });
    const answers = [];
    const asked = [Promise.withResolvers(), Promise.withResolvers()];
    late.jev.ask.mockImplementation(() => new Promise((resolve) => {
      answers.push(resolve);
      asked[answers.length - 1].resolve();
    }));
    const older = late.runtime.evaluateTurnEnd({ sessionId: 'ses_1', directory: '/repo', assist: { recap: false, suggestion: false } });
    await asked[0].promise;
    late.runtime.processPayload(busy);
    const newer = late.runtime.evaluateTurnEnd({ sessionId: 'ses_1', directory: '/repo', assist: { recap: false, suggestion: false } });
    await asked[1].promise;
    answers[1]({ answers: looksDone, ms: 5 });
    await newer;
    answers[0]({ answers: looksDone, ms: 5 });
    await older;
    await vi.advanceTimersByTimeAsync(doneHintDelayMs);
    expect(late.records.get('ses_1').openchamber.work.suggestDoneAt).toBeTypeOf('number');

    const stopped = makeRuntime({ metadata: open, answers: looksDone, doneHintDelayMs });
    await stopped.runtime.evaluateTurnEnd({ sessionId: 'ses_1', directory: '/repo', assist: { recap: false, suggestion: false } });
    stopped.runtime.stop();
    await vi.advanceTimersByTimeAsync(doneHintDelayMs);
    expect(stopped.updateMetadata).not.toHaveBeenCalled();
  });

  it('offers a review without In work, asks nothing about it when it is off, and a new turn retires it', async () => {
    stubOpenCode();
    const solo = makeRuntime({ settings: { enabled: false }, answers: { review_ready: { noul: 0.8 } } });
    await solo.runtime.evaluateTurnEnd({ sessionId: 'ses_1', directory: '/repo', assist: { recap: false, suggestion: false } });
    expect(Object.keys(solo.jev.ask.mock.calls[0][0].questions)).toEqual(['review_ready']);
    expect(solo.records.get('ses_1')).toEqual({ openchamber: { reviewOffer: { at: expect.any(Number) } } });
    solo.runtime.processPayload({ type: 'session.status', properties: { sessionID: 'ses_1', status: { type: 'busy' } } });
    await solo.updateMetadata.mock.results.at(-1).value;
    expect(solo.records.get('ses_1').openchamber).not.toHaveProperty('reviewOffer');

    const off = makeRuntime({ settings: { reviewOffer: false }, answers: { recap: { noul: 0.1 } } });
    await off.runtime.evaluateTurnEnd({ sessionId: 'ses_1', directory: '/repo', assist: { recap: true, suggestion: false } });
    expect(Object.keys(off.jev.ask.mock.calls[0][0].questions)).toEqual(['recap']);
  });

  it('drops a late done answer once the next turn started', async () => {
    vi.useFakeTimers();
    stubOpenCode();
    const { runtime, jev, records } = makeRuntime({
      metadata: { openchamber: { work: { state: 'open', openedAt: 1 } } },
    });
    let answer;
    jev.ask.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));

    const busy = { type: 'session.status', properties: { sessionID: 'ses_1', status: { type: 'busy' } } };
    // The ordinary lifecycle, several turns in a row: every turn starts with a
    // busy, ends, gets checked, and the user moves on before Jev answers.
    for (let turn = 0; turn < 3; turn += 1) {
      answer = undefined;
      runtime.processPayload(busy);
      const pending = runtime.evaluateTurnEnd({ sessionId: 'ses_1', directory: '/repo', assist: { recap: false, suggestion: false } });
      await vi.advanceTimersByTimeAsync(0);
      runtime.processPayload(busy);
      answer({ answers: looksDone, ms: 5 });
      await pending;
      await vi.advanceTimersByTimeAsync(5);
      expect(records.get('ses_1').openchamber.work).not.toHaveProperty('suggestDoneAt');
    }

    // A check nobody overtook still writes its hint.
    answer = undefined;
    const current = runtime.evaluateTurnEnd({ sessionId: 'ses_1', directory: '/repo', assist: { recap: false, suggestion: false } });
    await vi.advanceTimersByTimeAsync(0);
    answer({ answers: looksDone, ms: 5 });
    await current;
    await vi.advanceTimersByTimeAsync(5);
    expect(records.get('ses_1').openchamber.work.suggestDoneAt).toBeTypeOf('number');
  });

  it('neither hints done nor suggests a next step while the agent waits on its own background work', async () => {
    vi.useFakeTimers();
    stubOpenCode();
    const open = { openchamber: { work: { state: 'open', openedAt: 1 } } };
    const probe = (jobs, children = false) => ({
      fetchRunningBackgroundJobs: vi.fn(async () => jobs),
      fetchActiveSessionStatuses: vi.fn(async () => ({})),
      hasWorkingChildren: vi.fn(async () => children),
    });
    const continues = { ...looksDone, agent_continues: { noul: 0.9 } };
    const assist = { recap: false, suggestion: true };
    // The turn's user message was sent at 3; `now` starts at 100.
    const waiting = [
      [{ kind: 'subagent', sessionID: 'ses_child', startedAt: 1 }],
      [{ kind: 'shell', sessionID: 'ses_1', command: 'bun test', startedAt: 50 }],
      [],
    ];
    for (const [index, jobs] of waiting.entries()) {
      const done = makeRuntime({ metadata: open, answers: looksDone, activityProbe: probe(jobs, index === 2) });
      expect(await done.runtime.evaluateTurnEnd({ sessionId: 'ses_1', directory: '/repo', assist })).toMatchObject({ suggestion: false });
      const next = makeRuntime({ answers: continues, activityProbe: probe(jobs, index === 2) });
      expect(await next.runtime.evaluateTurnEnd({ sessionId: 'ses_1', directory: '/repo', assist })).toMatchObject({ suggestion: false });
      await vi.advanceTimersByTimeAsync(DONE_HINT_DELAY_MS);
      expect(done.records.get('ses_1').openchamber.work).not.toHaveProperty('suggestDoneAt');
    }

    // Known background work still rules out a next step when Jev fails.
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const failed = makeRuntime({ askError: new Error('Jev timed out'), activityProbe: probe(waiting[0]) });
    expect(await failed.runtime.evaluateTurnEnd({ sessionId: 'ses_1', directory: '/repo', assist })).toEqual({ recap: true, suggestion: false });

    // A dev server started before this turn is not work the agent waits on.
    const server = [{ kind: 'shell', sessionID: 'ses_1', command: 'bun run dev', startedAt: 1 }];
    const free = makeRuntime({ answers: continues, activityProbe: probe(server) });
    expect(await free.runtime.evaluateTurnEnd({ sessionId: 'ses_1', directory: '/repo', assist })).toMatchObject({ suggestion: true });
    const finished = makeRuntime({ metadata: open, answers: looksDone, activityProbe: probe(server) });
    await finished.runtime.evaluateTurnEnd({ sessionId: 'ses_1', directory: '/repo', assist });
    await vi.advanceTimersByTimeAsync(DONE_HINT_DELAY_MS);
    expect(finished.records.get('ses_1').openchamber.work.suggestDoneAt).toBeTypeOf('number');
  });

  it('asks about a review only when the turn changed files on disk, or when OpenCode took no snapshot', async () => {
    const withSnapshot = (files) => [
      answeredTurn[0],
      { ...answeredTurn[1], snapshot: { start: 'a', end: 'b', files } },
      { id: 'msg_step', type: 'assistant', content: [], finish: 'tool-calls', snapshot: { start: 'a', end: 'a', files: [] } },
      ...answeredTurn.slice(2),
    ];
    const questionsFor = async (records) => {
      stubOpenCode({ records });
      const { runtime, jev } = makeRuntime({ settings: { enabled: false }, answers: { review_ready: { noul: 0.9 } } });
      await runtime.evaluateTurnEnd({ sessionId: 'ses_1', directory: '/repo', assist: { recap: true, suggestion: false } });
      return Object.keys(jev.ask.mock.calls[0][0].questions);
    };
    expect(await questionsFor(withSnapshot([]))).toEqual(['recap']);
    expect(await questionsFor(withSnapshot(['src/app.ts']))).toEqual(['review_ready', 'recap']);
    expect(await questionsFor(answeredTurn)).toEqual(['review_ready', 'recap']);
  });

  it('answers unknown on a Jev failure and changes nothing', async () => {
    stubOpenCode();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { runtime, updateMetadata } = makeRuntime({ askError: new Error('Jev timed out after 4000ms') });

    const gate = await runtime.evaluateTurnEnd({ sessionId: 'ses_1', directory: '/repo', assist: { recap: true, suggestion: true } });

    expect(gate).toBeNull();
    expect(updateMetadata).not.toHaveBeenCalled();
  });

  it('makes no call when In work, the review offer and both assist fields are off', async () => {
    const fetchMock = stubOpenCode();
    const { runtime, jev } = makeRuntime({ settings: { enabled: false, reviewOffer: false } });
    expect(await runtime.evaluateTurnEnd({ sessionId: 'ses_1', directory: '/repo', assist: { recap: false, suggestion: false } })).toBeNull();
    expect(jev.ask).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('session work runtime: a reply that waits for the reader', () => {
  const waits = { waits_reader: { noul: 0.9 }, agent_continues: { noul: 0.1 }, recap: { noul: 0.9 } };
  const nextStepOnly = { recap: false, suggestion: true };
  // In work off, no review offer, no notification: only the next-step suggestion asks.
  const quiet = { enabled: false, doneHint: false, reviewOffer: false };
  const turnEnd = (runtime, assist = nextStepOnly) => runtime.evaluateTurnEnd({ sessionId: 'ses_1', directory: '/repo', assist });
  const signs = (records) => records.get('ses_1').openchamber?.turnSigns;

  it('keeps a yes with the id of the reply, beside what else the session records, with no extra classifier call', async () => {
    stubOpenCode();
    const other = { work: { state: 'open', openedAt: 1 }, assist: { recap: 'r' }, pinned: { at: 1 }, goal: { id: 'g' } };
    const { runtime, jev, records } = makeRuntime({ metadata: { openchamber: other }, settings: quiet, answers: waits });

    await turnEnd(runtime);

    expect(records.get('ses_1')).toEqual({ openchamber: { ...other, turnSigns: { forMessageID: 'msg_a2', at: expect.any(Number), waits_reader: true } } });
    expect(jev.ask).toHaveBeenCalledTimes(1);
    expect(Object.keys(jev.ask.mock.calls[0][0].questions).sort()).toEqual(['agent_continues', 'offers_agent', 'waits_reader']);
  });

  it('writes nothing for a no, no answer, a failed check or an agent waiting on its own background work', async () => {
    stubOpenCode();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const busyWork = {
      fetchRunningBackgroundJobs: vi.fn(async () => [{ kind: 'subagent', sessionID: 'ses_child', startedAt: 1 }]),
      fetchActiveSessionStatuses: vi.fn(async () => ({})),
      hasWorkingChildren: vi.fn(async () => false),
    };
    for (const options of [
      { answers: { ...waits, waits_reader: { noul: 0.2 } } },
      { answers: {} },
      { askError: new Error('Jev timed out') },
      { answers: waits, activityProbe: busyWork },
    ]) {
      const { runtime, updateMetadata } = makeRuntime({ settings: quiet, ...options });
      await turnEnd(runtime);
      expect(updateMetadata).not.toHaveBeenCalled();
    }
  });

  it('writes nothing for an answer that arrives after the next turn started', async () => {
    stubOpenCode();
    const { runtime, jev, records } = makeRuntime({ settings: quiet });
    jev.ask.mockImplementation(async () => {
      runtime.processPayload(busy);
      return { answers: waits, ms: 5 };
    });

    await turnEnd(runtime);

    expect(signs(records)).toBeUndefined();
  });

  it('writes nothing when Done was pressed while the classifier answered, however slow the clock that stamped it', async () => {
    stubOpenCode();
    // The reply completed at 4.
    for (const doneAt of [3, 4, 50]) {
      const { runtime, jev, records } = makeRuntime({ settings: quiet });
      jev.ask.mockImplementation(async () => {
        records.set('ses_1', { openchamber: { work: { state: 'done', doneAt } } });
        return { answers: waits, ms: 5 };
      });
      await turnEnd(runtime);
      expect(signs(records)).toBeUndefined();
    }
  });

  it('writes nothing when Done and then Track were pressed while the classifier answered, and still does after Track alone', async () => {
    for (const [work, written] of [[{ state: 'open', openedAt: 1 }, false], [{ state: 'done', doneAt: 3 }, true], [undefined, true]]) {
      const metadata = work ? { openchamber: { work } } : {};
      stubOpenCode({ session: { metadata } });
      const { runtime, jev, records } = makeRuntime({ metadata, settings: quiet });
      jev.ask.mockImplementation(async () => {
        records.set('ses_1', { openchamber: { work: { state: 'open', openedAt: 60, openedBy: 'user' } } });
        return { answers: waits, ms: 5 };
      });
      await turnEnd(runtime);
      expect(Boolean(signs(records))).toBe(written);
    }
  });

  it('keeps the sign of a reply that came after the work was done, and none for a reply Done already covered', async () => {
    for (const [doneAt, written] of [[3, true], [4, false]]) {
      const metadata = { openchamber: { work: { state: 'done', doneAt } } };
      stubOpenCode({ session: { metadata } });
      const { runtime, records } = makeRuntime({ metadata, settings: quiet, answers: waits });
      await turnEnd(runtime);
      expect(Boolean(signs(records))).toBe(written);
    }
  });

  it('writes nothing when the next turn starts while the write waits in the queue', async () => {
    stubOpenCode();
    const { runtime, records, updateMetadata } = makeRuntime({ settings: quiet, answers: waits });
    updateMetadata.mockImplementation(async (id, decide) => {
      runtime.processPayload(busy);
      const patch = decide(records.get(id));
      if (patch) records.set(id, mergeMetadataPatch(records.get(id), patch));
      return { changed: Boolean(patch) };
    });
    await turnEnd(runtime);
    expect(updateMetadata).toHaveBeenCalledTimes(1);
    expect(signs(records)).toBeUndefined();
  });
});

describe('session work runtime: the sign after a compaction or a committed revert', () => {
  const idle = (id, outcome = 'succeeded') => ({ id, type: 'idle', outcome });
  const compaction = (id) => ({ id, type: 'compaction', status: 'completed' });
  // Newest first: the compaction turn's records on top of the answered turn.
  const compacted = [idle('msg_idle2'), compaction('msg_c1'), ...answeredTurn];
  const sign = { forMessageID: 'msg_a2', at: 10, waits_reader: true };
  const signed = (openchamber = {}) => ({ openchamber: { turnSigns: sign, ...openchamber } });
  const signs = (records) => records.get('ses_1').openchamber?.turnSigns;
  const renewed = { forMessageID: 'msg_a2', at: expect.any(Number), waits_reader: true };

  const wire = (type) => ({ id: `evt_${type}`, type, created: 500, data: { sessionID: 'ses_1', reason: 'manual' }, location: { directory: '/repo' } });
  const COMPACTION_TURN = ['session.execution.started', 'session.compaction.started', 'session.compaction.ended', 'session.execution.succeeded'];

  /** A turn as the server sees it: through the quiet filter, then raw and translated. */
  const compact = async (runtime, { quietly, turn = COMPACTION_TURN }) => {
    let settled = null;
    const quiet = createQuietCompaction({
      client: () => ({ session: { get: async () => ({ time: { idle: 4 } }), view: async () => {} } }),
      onSettled: (sessionID) => { settled = runtime.renewWaitingSign(sessionID); },
      warn: () => {},
    });
    if (quietly) await quiet.mark('ses_1');
    for (const type of turn) {
      for (const admitted of quiet.admit(wire(type))) {
        runtime.processWirePayload(admitted, '/repo');
        for (const payload of translateWireEvent(admitted)) runtime.processPayload(payload, '/repo');
      }
    }
    await settled;
    await new Promise((resolve) => setImmediate(resolve));
    return settled !== null;
  };

  const messageReads = (fetchMock) => fetchMock.mock.calls.filter(([input]) => new URL(String(input)).pathname.endsWith('/message')).length;

  it.each([['a compaction the hub shows', false], ['a quiet compaction', true]])('renews the sign of the same reply after %s, in a process that did not write it', async (_name, quietly) => {
    stubOpenCode({ records: compacted });
    const { runtime, jev, records } = makeRuntime({ metadata: signed({ work: { state: 'done', doneAt: 9 } }) });

    expect(await compact(runtime, { quietly })).toBe(quietly);
    await settle(() => signs(records).at !== sign.at);

    expect(signs(records)).toEqual(renewed);
    expect(signs(records).at).toBeGreaterThan(sign.at);
    expect(jev.ask).not.toHaveBeenCalled();
  });

  const switched = { id: 'msg_model', type: 'model-switched' };
  it.each([
    ['failed', 'compaction.failed', 'succeeded', [idle('msg_idle2'), compaction('msg_c1')]],
    ['was interrupted by the user', 'compaction.failed', 'interrupted', [idle('msg_idle2', 'interrupted'), switched, compaction('msg_c1')]],
    ['ended its turn with an error', 'compaction.failed', 'failed', [idle('msg_idle2', 'failed'), compaction('msg_c1')]],
    ['completed in a turn that then failed', 'compaction.ended', 'failed', [idle('msg_idle2', 'failed'), compaction('msg_c1')]],
    ['succeeded after an interrupted one', 'compaction.ended', 'succeeded', [idle('msg_idle3'), compaction('msg_c2'), idle('msg_idle2', 'interrupted'), compaction('msg_c1')]],
  ])('renews the sign after a compaction that %s, visible or quiet', async (_name, end, outcome, records) => {
    stubOpenCode({ records: [...records, ...answeredTurn] });
    const turn = ['session.execution.started', 'session.compaction.started', `session.${end}`, `session.execution.${outcome}`];
    for (const quietly of [false, true]) {
      const { runtime, records: stored } = makeRuntime({ metadata: signed() });
      await compact(runtime, { quietly, turn });
      await settle(() => signs(stored).at !== sign.at);
      expect(signs(stored)).toEqual(renewed);
      expect(signs(stored).at).toBeGreaterThan(sign.at);
    }
  });

  it.each([
    ['a newer user message exists', [idle('msg_idle3'), compaction('msg_c1'), { id: 'msg_u3', type: 'user', text: 'and now?' }, ...answeredTurn], {}],
    ['a newer reply exists', [idle('msg_idle3'), compaction('msg_c1'), { id: 'msg_a3', type: 'assistant', content: [] }, ...answeredTurn], {}],
    ['a later turn failed', [idle('msg_idle3'), compaction('msg_c1'), idle('msg_failed', 'failed'), ...answeredTurn], {}],
    ['a turn failed before a compaction that failed too', [idle('msg_idle3', 'failed'), compaction('msg_c1'), idle('msg_failed', 'failed'), ...answeredTurn], {}],
    ['the user closed the work after the sign', compacted, { work: { state: 'done', doneAt: 10 } }],
  ])('leaves the sign as it was when %s', async (_name, history, openchamber) => {
    const fetchMock = stubOpenCode({ records: history });
    for (const quietly of [false, true]) {
      const { runtime, records } = makeRuntime({ metadata: signed(openchamber) });
      await compact(runtime, { quietly });
      await settle(() => signs(records).at !== sign.at);
      expect(signs(records)).toEqual(sign);
    }
    expect(messageReads(fetchMock)).toBe(2);
  });

  it('reads no message without a sign, and nothing at all after a turn that did not compact', async () => {
    const fetchMock = stubOpenCode({ records: compacted });
    const unsigned = makeRuntime();
    await compact(unsigned.runtime, { quietly: false });
    await compact(unsigned.runtime, { quietly: true });
    expect(unsigned.readMetadata).toHaveBeenCalledTimes(2);
    expect(fetchMock).not.toHaveBeenCalled();

    const plain = makeRuntime({ metadata: signed() });
    for (const type of ['session.execution.started', 'session.execution.succeeded']) {
      for (const payload of translateWireEvent(wire(type))) plain.runtime.processPayload(payload, '/repo');
    }
    expect(plain.readMetadata).not.toHaveBeenCalled();

    // A turn that ends with an error takes the mark with it.
    const failed = makeRuntime();
    for (const type of ['session.compaction.ended', 'session.execution.failed', 'session.execution.succeeded']) {
      for (const payload of translateWireEvent(wire(type))) failed.runtime.processPayload(payload, '/repo');
    }
    expect(failed.readMetadata).toHaveBeenCalledTimes(1);
  });

  it('keeps no compaction mark for a child session', async () => {
    const lineage = { remember: () => {}, isChild: vi.fn(() => true) };
    const { runtime, readMetadata } = makeRuntime({ metadata: signed(), lineage });
    const event = (type) => ({ type, properties: { sessionID: 'ses_1' } });

    runtime.processPayload(event('session.compacted'), '/repo');
    runtime.processPayload(event('session.idle'));
    lineage.isChild.mockReturnValue(false);
    runtime.processPayload(event('session.idle'));

    expect(readMetadata).not.toHaveBeenCalled();
  });

  it('writes nothing when the next turn starts while the history is read', async () => {
    stubOpenCode({ records: compacted });
    const { runtime, records, readMetadata, updateMetadata } = makeRuntime({ metadata: signed() });
    readMetadata.mockImplementation(async () => {
      queueMicrotask(() => runtime.processPayload(busy));
      return records.get('ses_1');
    });

    await compact(runtime, { quietly: false });
    await settle(() => updateMetadata.mock.calls.length > 0);

    expect(updateMetadata).toHaveBeenCalledTimes(1);
    expect(signs(records)).toEqual(sign);
  });

  const committed = { id: 'evt_revert', type: 'session.revert.committed', data: { sessionID: 'ses_1', to: 'msg_u3' } };

  it.each([
    ['the reply is gone', answeredTurn.filter((record) => record.id !== 'msg_a2'), false],
    ['the reply is answered', [{ id: 'msg_u3', type: 'user', text: 'yes' }, ...answeredTurn], false],
    ['the answer was taken back', answeredTurn, true],
    ['only a compaction turn is newer', compacted, true],
  ])('after a committed revert, when %s', async (_name, history, kept) => {
    stubOpenCode({ records: history });
    const { runtime, records } = makeRuntime({ metadata: signed({ pinned: { at: 1 } }) });

    await runtime.processWirePayload(committed, '/repo');

    expect(records.get('ses_1').openchamber).toEqual(kept ? { turnSigns: sign, pinned: { at: 1 } } : { pinned: { at: 1 } });
  });

  const turnEnd = (runtime) => runtime.evaluateTurnEnd({ sessionId: 'ses_1', directory: '/repo', assist: { recap: false, suggestion: true } });
  const waits = { waits_reader: { noul: 0.9 }, agent_continues: { noul: 0.1 } };

  it('writes nothing for an answer that arrives after a standalone revert', async () => {
    stubOpenCode();
    const { runtime, jev, records } = makeRuntime();
    jev.ask.mockImplementation(async () => {
      await runtime.processWirePayload(committed, '/repo');
      return { answers: waits, ms: 5 };
    });
    await turnEnd(runtime);
    expect(jev.ask).toHaveBeenCalledTimes(1);
    expect(signs(records)).toBeUndefined();
  });

  it('takes back a sign whose write was already under way when the revert removed its reply', async () => {
    stubOpenCode();
    const { runtime, records, updateMetadata } = makeRuntime({ answers: waits });
    const store = updateMetadata.getMockImplementation();
    updateMetadata.mockImplementationOnce(async (id, decide) => {
      const before = records.get(id);
      const result = await store(id, decide);
      const after = records.get(id);
      // OpenCode has not stored the write yet when the revert reads the record.
      records.set(id, before);
      stubOpenCode({ records: settledPair });
      await runtime.processWirePayload(committed, '/repo');
      records.set(id, after);
      return result;
    });
    await turnEnd(runtime);
    await settle(() => updateMetadata.mock.calls.length > 1 && !signs(records));
    expect(updateMetadata).toHaveBeenCalledTimes(2);
    expect(signs(records)).toBeUndefined();
  });

  it.each([
    ['the revert dropped it', undefined],
    ['another reply wrote its own', { ...sign, forMessageID: 'msg_a4' }],
    ['it was written again', { ...sign, at: 20 }],
  ])('a delayed renewal leaves the sign alone once %s', async (_name, stored) => {
    stubOpenCode({ records: compacted });
    const { runtime, records, updateMetadata } = makeRuntime({ metadata: signed() });
    const store = updateMetadata.getMockImplementation();
    updateMetadata.mockImplementationOnce(async (id, decide) => {
      records.set(id, { openchamber: stored ? { turnSigns: stored } : {} });
      return store(id, decide);
    });
    await compact(runtime, { quietly: false });
    await settle(() => updateMetadata.mock.calls.length > 0);
    expect(updateMetadata).toHaveBeenCalledTimes(1);
    expect(signs(records)).toEqual(stored);
  });

  it('forgets a compaction whose end was missed at the next turn, on removal, and past its limit', async () => {
    stubOpenCode({ records: compacted });
    const event = (type, sessionID = 'ses_1') => ({ type, properties: { sessionID } });
    for (const retire of [busy, event('session.archived'), event('session.deleted')]) {
      const { runtime, readMetadata } = makeRuntime({ metadata: signed() });
      runtime.processPayload(event('session.compacted'), '/repo');
      runtime.processPayload(retire);
      runtime.processPayload(event('session.idle'));
      expect(readMetadata).not.toHaveBeenCalled();
    }

    const { runtime, readMetadata } = makeRuntime();
    for (let i = 0; i <= 500; i += 1) runtime.processPayload(event('session.compacted', `ses_many_${i}`), '/repo');
    runtime.processPayload(event('session.idle', 'ses_many_0'));
    expect(readMetadata).not.toHaveBeenCalled();
    runtime.processPayload(event('session.idle', 'ses_many_500'));
    expect(readMetadata).toHaveBeenCalledTimes(1);
  });

  it('hears a committed revert from the hub until it stops', async () => {
    stubOpenCode({ records: [{ id: 'msg_u3', type: 'user', text: 'yes' }] });
    const unsubscribe = vi.fn();
    const globalEventHub = { subscribeEvent: vi.fn(() => unsubscribe) };
    const { runtime, records } = makeRuntime({ metadata: signed(), globalEventHub });

    globalEventHub.subscribeEvent.mock.calls[0][0]({ payload: committed, directory: '/repo' });
    await settle(() => !signs(records));
    runtime.stop();

    expect(signs(records)).toBeUndefined();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('reads no message after a committed revert without a sign, and keeps a sign for another reply written meanwhile', async () => {
    const fetchMock = stubOpenCode({ records: [{ id: 'msg_u3', type: 'user', text: 'yes' }] });
    const unsigned = makeRuntime();
    await unsigned.runtime.processWirePayload(committed, '/repo');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(unsigned.updateMetadata).not.toHaveBeenCalled();

    const newer = { ...sign, forMessageID: 'msg_a4' };
    const { runtime, records, readMetadata } = makeRuntime({ metadata: signed() });
    readMetadata.mockImplementation(async () => {
      records.set('ses_1', { openchamber: { turnSigns: newer } });
      return signed();
    });
    await runtime.processWirePayload(committed, '/repo');
    expect(signs(records)).toEqual(newer);
  });
});
