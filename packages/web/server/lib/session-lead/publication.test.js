import { mkdtemp, rm } from 'node:fs/promises';
import { once } from 'node:events';
import express from 'express';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLeadActions } from './actions.js';
import { createLeadJournal } from './journal.js';
import { cardAnchor, createPublications, publicationTarget } from './publication.js';
import { createPublishReminder, PUBLISH_REMINDER_SOURCE } from './publish-reminder.js';
import { mergeMetadataPatch } from '../openchamber-sessions/session-metadata-store.js';
import { publishedText, summaryFacts } from './summary.js';
import { createChatReplies } from './chat-replies.js';
import { leadConversation, leadPublications } from '@/lib/leadConversation';
import { projectMessages } from '@/lib/opencode/projection';
import { classifyStreamPayload } from '@/sync/event-pipeline';
import { createOpenCodeClient } from '../openchamber-sessions/opencode-client.js';
import { registerOpenCodeProxy } from '../opencode/proxy.js';
import { handleProxyBridgeMessage } from '../../../../vscode/src/bridge-proxy-runtime';
import { createSessionWorkRuntime } from '../session-work/runtime.js';
import { createSessionTurns } from '../../session-turns.js';
import { createNotificationTriggerRuntime } from '../notifications/runtime.js';

const idle = { id: 'end', type: 'idle', outcome: 'succeeded' };
const answer = { type: 'assistant', id: 'answer', time: { completed: 42 }, finish: 'stop', content: [{ type: 'text', text: 'Ready' }] };
const tool = { type: 'assistant', id: 'request', agent: 'build', model: { providerID: 'test', id: 'model' }, finish: 'tool-calls' };

describe('lead publication', () => {
  it('replays only the requested answer even after a later human turn', () => {
    const history = [idle, { ...answer, id: 'later' }, { type: 'user' }, idle, answer, tool];
    expect(publicationTarget(history, tool.id)).toBe(answer.id);
    expect(publicationTarget(history, 'another-session')).toBeNull();
    expect(publicationTarget([answer, tool], tool.id)).toBeUndefined();
  });

  it('discards interruptions, steering, tool continuations and empty replies', () => {
    for (const history of [
      [{ ...idle, outcome: 'interrupted' }, answer, tool],
      [idle, answer, { type: 'user' }, tool],
      [idle, answer, { type: 'synthetic' }, tool],
      [idle, answer, { ...tool, id: 'more' }, tool],
      [idle, { ...answer, content: [{ type: 'reasoning', text: 'private' }] }, tool],
      [idle, answer, idle, tool],
    ]) expect(publicationTarget(history, tool.id)).toBeNull();
  });
});

describe('a background reply the user has not seen', () => {
  const owner = 'ses_lead';
  const report = { id: 'report', type: 'synthetic', metadata: { source: 'openchamber-session' } };
  const start = { ...idle, id: 'before' };
  const extra = { ...tool, id: 'extra' };
  const question = { id: 'junk', at: 5, title: 'Delete the old caches?', about: 'About', question: 'Delete?', options: [] };
  const card = cardAnchor(tool.id, 'junk@5');
  let dataDir;
  let journal;
  let metadata;
  let session;
  let synthetic;

  beforeEach(async () => {
    dataDir = await mkdtemp(path.join(os.tmpdir(), 'lead-publication-'));
    journal = createLeadJournal(dataDir, (text) => new Error(text));
    metadata = { openchamber: { lead: { at: 1, digest: { questions: [question], tracks: [], news: [], suggestions: [], updatedAt: 5 } } } };
    session = { time: {} };
    synthetic = vi.fn(async () => ({}));
  });
  afterEach(async () => {
    journal.close();
    await rm(dataDir, { force: true, recursive: true });
  });

  const changedOverview = vi.fn();
  const publishing = (history, inbox = [], offline = false, queued = [], notify, recovered) => {
    const events = [];
    const client = () => ({
      message: { list: async () => ({ data: history }) },
      session: { inbox: { list: async () => inbox } },
    });
    const updateMetadata = async (_, decide) => {
      const patch = decide(metadata);
      if (offline) throw new Error('offline');
      if (patch) metadata = mergeMetadataPatch(metadata, patch);
      return { changed: Boolean(patch) };
    };
    const createError = text => new Error(text);
    const replies = createChatReplies(journal, client, updateMetadata, changedOverview, createError, event => events.push(event), notify, async () => queued, recovered);
    const actions = createLeadActions({
      journal, updateMetadata, createError, publish: replies.publish,
      getSession: async () => ({ id: owner, directory: dataDir, metadata }),
    });
    return { replies, events, call: (text, anchor = tool.id) => actions.execute('lead.publish', { text }, owner, anchor) };
  };
  const open = (list, replay) => {
    const client = () => ({ message: { list }, session: { get: async () => session, synthetic } });
    return createPublications(journal, client, async () => dataDir, async (_, decide) => {
      const patch = decide(metadata);
      if (patch) metadata = mergeMetadataPatch(metadata, patch);
      return { changed: Boolean(patch) };
    }, createPublishReminder({ client, readSessionMetadata: async () => metadata, readArchiveOverlay: async () => ({}) }), changedOverview, replay);
  };

  const settle = async (pages, anchors) => {
    const runtime = open(async ({ cursor }) => {
      const at = Number(cursor ?? 0);
      return { data: pages[at], cursor: { next: at + 1 < pages.length ? String(at + 1) : undefined } };
    });
    for (const anchor of anchors) journal.stagePublication(owner, anchor, 1);
    runtime.idle(owner);
    await vi.waitFor(() => expect(journal.publications.has(owner)).toBe(false), { interval: 1 });
    runtime.stop();
  };

  it.each(['succeeded', 'interrupted', 'failed'])('keeps each supplied answer after other steps, a queued turn, restart and %s', async outcome => {
    const history = [tool, report, start];
    const { call, events } = publishing(history);
    const texts = ['  **Done**  \n\n    test\n', 'Another answer'];
    const results = await Promise.all(texts.map(text => call(text)));
    expect(results.map(result => result.published)).toEqual([true, true]);
    const ids = results.map(result => result.messageId);
    expect(new Set(ids).size).toBe(2);
    const updates = events.flatMap(event => classifyStreamPayload(event).events.map(item => item.event));
    expect(updates.filter(event => event.type === 'message.part.updated').map(event => event.properties.part.text)).toEqual(texts);
    expect(updates.filter(event => event.type === 'message.patched').map(event => event.properties.messageID)).toEqual(ids);
    history.unshift({ ...idle, outcome }, { ...answer, id: 'later' }, { ...report, id: 'queued' }, answer, extra);
    journal.close();
    journal = createLeadJournal(dataDir, text => new Error(text));
    const { replies } = publishing(history);
    const cursor = { next: 'opaque' };
    const page = replies.page(owner, { data: history, cursor }, {});
    expect(page.cursor).toEqual(cursor);
    expect(page.data.map(item => item.id)).toEqual(['end', 'later', 'queued', 'answer', 'extra', ids[1], ids[0], tool.id, 'report', 'before']);
    expect(replies.page(owner, { data: [tool] }, { order: 'asc' }).data.map(item => item.id)).toEqual([tool.id, ...ids]);
    const records = projectMessages(page.data.toReversed().map(record => ({
      ...tool, time: { created: 1 }, content: [], text: 'Wake', ...record,
    })), owner).map(({ message, parts }) => ({ info: message, parts }));
    const chat = leadConversation(records, leadPublications(metadata));
    expect(chat.messages.flatMap(item => item.parts.map(part => part.text))).toEqual(texts);
    expect(summaryFacts(metadata, {}).published).toEqual(ids);
    expect(ids.map(id => publishedText(id, replies.get(owner, id)).text)).toEqual(texts);
    expect(replies.get('other', ids[0])).toBeUndefined();
    await settle([history], [card]);
    expect(synthetic).not.toHaveBeenCalled();
  });

  it('serves the same publication by ID and on full and shelled pages through the client and HTTP proxy', async () => {
    const step = { ...tool, id: 'msg_step', time: { created: 1 }, content: [] };
    const { call, replies } = publishing([step, report, start]);
    const { messageId } = await call('**Published**', step.id);
    const app = express();
    app.get('/upstream/api/session/:id/message', (_req, res) => res.json({ data: [step], cursor: { next: 'tail' } }));
    const server = app.listen(0, '127.0.0.1');
    try {
      await once(server, 'listening');
      const baseUrl = `http://127.0.0.1:${server.address().port}`;
      registerOpenCodeProxy(app, {
        chatReplies: replies, getOpenCodeAuthHeaders: () => ({}),
        getRuntime: () => ({ openCodePort: server.address().port, openCodeBaseUrl: baseUrl, isOpenCodeReady: true }),
        buildOpenCodeUrl: pathname => `${baseUrl}/upstream${pathname}`,
      });
      const api = createOpenCodeClient({ baseUrl, headers: {}, directory: dataDir });
      const single = await api.session.message.get({ sessionID: owner, messageID: messageId });
      expect(single.content).toEqual([{ type: 'text', text: '**Published**' }]);
      for (const headers of [{}, { 'x-openchamber-part-shells': 'v1' }]) {
        const page = await api.message.list({ sessionID: owner, order: 'desc' }, { headers });
        expect(page.data).toEqual([single, step]);
        expect(page.cursor.next).toBe('tail');
      }
    } finally {
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    }
  });

  it('delivers a failed publication before the next successful call, including live events', async () => {
    const history = [tool, report, start];
    const a = await publishing(history, [], true).call('A');
    const { call, events, replies } = publishing(history);
    const b = await call('B');
    expect(Object.keys(metadata.openchamber.leadPublished)).toEqual([a.messageId, b.messageId]);
    expect(events.filter(e => e.type === 'session.text.ended').map(e => e.data.text)).toEqual(['A', 'B']);
    expect(replies.page(owner, { data: [tool] }, { order: 'asc' }).data.slice(1).map(m => m.content[0].text)).toEqual(['A', 'B']);
    expect(journal.publications.has(owner)).toBe(false);
  });

  it('shows the same Chat through the direct VS Code bridge without web events or history injection', async () => {
    const history = [{ ...report, text: 'Wake', time: { created: 1 } }, { ...tool, time: { created: 2 }, content: [] }];
    const { call, replies } = publishing([...history].reverse());
    await call('**A**');
    await call('B');
    vi.stubGlobal('fetch', async url => Response.json({ data: String(url).endsWith('/message') ? history : { id: owner, metadata } }));
    const read = async suffix => {
      const response = await handleProxyBridgeMessage({ type: 'api:proxy', id: 'read', payload: { method: 'GET', path: `/api/session/${owner}${suffix}` } },
        { manager: { getStatus: () => 'connected', getApiUrl: () => 'http://opencode.test', getOpenCodeAuthHeaders: () => ({}) } },
        { tryHandleLocalFsProxy: async () => null, sanitizeForwardHeaders: () => ({}), collectHeaders: headers => Object.fromEntries(headers) });
      return JSON.parse(response.data.bodyText).data;
    };
    try {
      const session = await read('');
      const page = await read('/message');
      const projected = data => leadConversation(projectMessages(data, owner).map(({ message, parts }) => ({ info: message, parts })),
        leadPublications(session.metadata)).messages.flatMap(item => item.parts.map(part => part.text));
      expect(projected(page)).toEqual(['**A**', 'B']);
      expect(projected(replies.page(owner, { data: page }, { order: 'asc' }).data)).toEqual(['**A**', 'B']);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each([['waitingOnYou', 'idle'], ['workDone', 'restart'], ['waitingOnYou', 'normal'], ['workDone', 'normal']])(
    'classifies the visible reply and sends %s once with completion off on %s', async (kind, mode) => {
    vi.useFakeTimers();
    const history = [tool, report, start];
    vi.stubGlobal('fetch', async url => Response.json({ data: String(url).includes('/message?') ? history : { id: owner, metadata } }));
    const common = { buildOpenCodeUrl: path => `http://opencode.test${path}`, getOpenCodeAuthHeaders: () => ({}) };
    const ask = vi.fn(async () => ({ answers: { report: { noul: 0.9 }, agent_continues: { noul: 0.1 },
      waits_reader: { noul: kind === 'waitingOnYou' ? 0.95 : 0.1 }, offers_agent: { noul: 0.1 } } }));
    const work = createSessionWorkRuntime({ ...common, classifierEndpoint: async () => ({ model: 'test' }), jev: { ask },
      getSettings: () => ({ enabled: false, reviewOffer: false }), readMetadata: async () => metadata,
      updateMetadata: async (_, decide) => {
        const patch = decide(metadata);
        if (patch) metadata = mergeMetadataPatch(metadata, patch);
        return { changed: Boolean(patch) };
      },
    });
    const emitDesktopNotification = vi.fn(() => true);
    const notifications = createNotificationTriggerRuntime({ ...common, emitDesktopNotification,
      readSettingsFromDisk: async () => ({ nativeNotificationsEnabled: true, notificationMode: 'always', notifyOnCompletion: false,
        notifyOnWaitingOnYou: true, notifyOnWorkDone: true }),
      readSessionMetadata: async () => metadata, buildTemplateVariables: async () => ({}),
      prepareNotificationLastMessage: async ({ message }) => message, extractLastMessageText: p => p.properties.info.parts[0].text,
      shouldApplyResolvedTemplateMessage: () => false, resolveNotificationTemplate: () => '',
      isAnyInteractiveClientVisible: () => true, broadcastUiNotification: vi.fn(), sendPushToAllUiSessions: vi.fn(), sendApnsToAllUiSessions: vi.fn(),
    });
    const direct = vi.spyOn(notifications, 'maybeSendPushForTrigger');
    const recovered = vi.spyOn(notifications, 'recoveredPublication');
    const turns = createSessionTurns({
      ...common,
      notifications,
      isLead: async () => true,
      broadcast: vi.fn(),
      updateSessionMetadataWith: vi.fn(),
      evaluateTurn: work.evaluateTurnEnd,
      getTargets: () => ({ recap: false, suggestion: false, waitingOnYou: true, workDone: true }),
    });
    const make = () => publishing(history, [], false, [], turns.lead.notifyReply, turns.lead.recoveredReply);
    try {
      const { messageId } = await (mode === 'normal' ? make() : publishing(history, [], true)).call('Visible answer');
      history.unshift(idle, answer);
      if (mode === 'restart') {
        journal.close();
        journal = createLeadJournal(dataDir, text => new Error(text));
      }
      const { replies } = make();
      const runtime = open(vi.fn(), replies.replay);
      const end = { type: 'session.idle', properties: { sessionID: owner } };
      if (mode === 'restart') runtime.recover();
      if (mode !== 'restart') {
        const events = [{ type: 'session.status', properties: { sessionID: owner, status: { type: 'idle' } } }, end];
        const turn = turns.begin(events, dataDir, replies);
        for (const event of events) turn.process(event);
        turn.finish();
      }
      runtime.idle(owner);
      await vi.advanceTimersByTimeAsync(0);
      const deliveries = [...direct.mock.results, ...recovered.mock.results];
      await Promise.all(deliveries.map(result => result.value));
      expect(deliveries).toHaveLength(1);
      expect(ask).toHaveBeenCalledTimes(1);
      expect(ask.mock.calls[0][0].state.answer).toBe('Visible answer');
      if (kind === 'waitingOnYou') expect(metadata.openchamber.turnSigns.forMessageID).toBe(messageId);
      else {
        expect(emitDesktopNotification).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(600_001);
      }
      expect(emitDesktopNotification).toHaveBeenCalledTimes(1);
      expect(emitDesktopNotification.mock.calls[0][0].messageId).toBe(messageId);
      history.unshift({ ...answer, id: 'newer' });
      await work.evaluateTurnEnd({ sessionId: owner, directory: dataDir, assist: { recap: false, suggestion: false },
        notifications: { workDone: true, waitingOnYou: true }, notificationReplyId: messageId });
      expect(ask).toHaveBeenCalledTimes(1);
      runtime.stop();
    } finally {
      work.stop();
      turns.sessionAssistRuntime.stop();
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it('recovers the saved reply if the metadata write failed before restart', async () => {
    const { call } = publishing([tool, report, start], [], true);
    const result = await call('Saved before restart');
    expect(result.pending).toBe(true);
    expect(await call()).toMatchObject({ pending: true, messageId: result.messageId, instruction: expect.stringContaining('Do not send it again') });
    expect(metadata.openchamber.leadPublished).toBeUndefined();
    journal.close();
    journal = createLeadJournal(dataDir, text => new Error(text));
    const notify = vi.fn();
    const recovered = vi.fn();
    const { replies, events } = publishing([idle, answer, tool, report, start], [], false, [], notify, recovered);
    const list = vi.fn();
    const runtime = open(list, replies.replay);
    runtime.recover();
    await vi.waitFor(() => expect(journal.publications.has(owner)).toBe(false), { interval: 1 });
    expect(metadata.openchamber.leadPublished).toEqual({ [result.messageId]: true });
    expect(events.find(event => event.type === 'session.text.ended').data.text).toBe('Saved before restart');
    expect(notify).toHaveBeenCalledWith(owner, result.messageId, 'Saved before restart');
    expect(recovered).toHaveBeenCalledTimes(1);
    expect(list).not.toHaveBeenCalled();
    runtime.stop();
  });

  it('keeps a reminder for an unannounced card in the next queued turn', async () => {
    const { call } = publishing([tool, report, start]);
    await call('Earlier result');
    await settle([[idle, { ...answer, id: 'later' }, extra, { ...report, id: 'queued' }], [answer, tool, report, start]], [cardAnchor(extra.id, 'junk@5')]);
    expect(synthetic).toHaveBeenCalledTimes(1);
    expect(synthetic.mock.calls[0][0].text).toContain('complete reply in text');
  });

  it('returns unseen user messages once, including inbox input, and lets the next step retry', async () => {
    const history = [{ type: 'user', id: 'sent', text: 'Wait' }, tool, report, start];
    const inbox = [{ id: 'new', type: 'user', payload: { text: 'Check the build' } }];
    const { call } = publishing(history, inbox);
    const first = await call('Old');
    expect(first.published).toBe(false);
    expect(first.messages.map(item => item.text)).toEqual(['Wait', 'Check the build']);
    expect(metadata.openchamber.leadPublished).toBeUndefined();
    expect((await call('Updated')).published).toBe(true);
    inbox.push({ id: 'last', type: 'synthetic', payload: { text: 'Use A', metadata: { openchamberLeadAnswer: {} } } });
    expect((await call('Old')).messages).toEqual([{ id: 'last', text: 'Use A' }]);
    history.splice(0, 1);
    history.unshift(extra);
    expect((await call('New', extra.id)).published).toBe(true);
  });

  it('includes new composer queue messages but ignores scheduled work, old items and compact requests', async () => {
    const history = [tool, { ...report, time: { created: 10 } }, start];
    const queued = [
      { id: 'old', text: 'Earlier', createdAt: 5 },
      { id: 'job', scheduledTask: { taskId: 'job' }, text: 'Check PRs', createdAt: 11 },
      { id: 'compact', action: 'compact', text: '/compact', createdAt: 12 },
      { id: 'follow-up', text: 'Also test mobile', createdAt: 13 },
    ];
    const { call } = publishing(history, [], false, queued);
    expect((await call('Ready')).messages).toEqual([{ id: 'follow-up', text: 'Also test mobile' }]);
    expect((await call('Mobile tested')).published).toBe(true);
  });

  it('leaves a direct reply alone and preserves the legacy call on a background turn', async () => {
    const { call } = publishing([tool, report, { id: 'human', type: 'user' }, start]);
    expect(await call('Duplicate')).toMatchObject({ published: false, instruction: expect.stringContaining('already') });
    expect(await call()).toMatchObject({ published: false, instruction: expect.stringContaining('already') });
    expect(metadata.openchamber.leadPublished).toBeUndefined();
    const background = publishing([tool, report, answer, { id: 'human', type: 'user' }, start]);
    await expect(background.call(' ')).rejects.toThrow();
    await expect(background.call('a'.repeat(32001))).rejects.toThrow();
    expect(await background.call()).toMatchObject({ pending: true });
    await settle([[idle, answer, tool, report, start]], []);
    expect(metadata.openchamber.leadPublished).toEqual({ answer: true });
  });

  it('never reminds a child whose copied lead marker has not been cleared yet', async () => {
    session.parentID = 'ses_parent';
    await settle([[idle, answer, tool, report, start]], [card]);
    expect(synthetic).not.toHaveBeenCalled();
  });

  it('reminds the lead once about a question card it did not publish, even when the turn spans pages', async () => {
    await settle([[idle, answer, tool], [extra, report, start]], [card]);
    expect(synthetic).toHaveBeenCalledTimes(1);
    expect(synthetic.mock.calls[0][0]).toMatchObject({ sessionID: owner, delivery: 'queue', resume: true, metadata: { source: PUBLISH_REMINDER_SOURCE } });
    expect(synthetic.mock.calls[0][0].text).toContain(question.title);
  });

  it.each(['succeeded', 'interrupted', 'failed'])('publishes the immediate answer when a later queued turn %s before idle', async outcome => {
    const queued = { id: 'queued', type: 'synthetic', metadata: { source: 'openchamber-watch', kind: 'alarm' } };
    await settle([[{ ...idle, outcome }, { ...answer, id: 'later' }, extra, queued], [answer, tool, report, start]], [tool.id]);
    expect(metadata.openchamber.leadPublished).toEqual({ answer: true });
    expect(synthetic).not.toHaveBeenCalled();
  });

  it('publishes two requested answers in one execution separately', async () => {
    await settle([[idle, { ...answer, id: 'second' }, extra, { id: 'next', type: 'user' }, answer, tool, report, start]], [extra.id, tool.id]);
    expect(metadata.openchamber.leadPublished).toEqual({ answer: true, second: true });
  });

  it('says when a tool call cancelled the publication', async () => {
    await settle([[idle, answer, extra, tool, report, start]], [tool.id]);
    expect(synthetic.mock.calls[0][0].text).toContain('lead.publish was cancelled');
    expect(metadata.openchamber.leadPublished).toBeUndefined();
  });

  it('stays silent when the reply reached Chat, also after a first cancelled attempt', async () => {
    changedOverview.mockClear();
    await settle([[idle, answer, tool, extra, report, start]], [tool.id, extra.id, cardAnchor(extra.id, 'junk@5')]);
    expect(changedOverview).toHaveBeenCalledWith(owner);
    expect(metadata.openchamber.leadPublished).toEqual({ answer: true });
    expect(synthetic).not.toHaveBeenCalled();
  });

  it('stays silent in a turn the user started, joined or stopped, and in the turn of a reminder', async () => {
    const reminder = { id: 'reminder', type: 'synthetic', metadata: { source: PUBLISH_REMINDER_SOURCE } };
    for (const history of [
      [idle, answer, tool, { id: 'u', type: 'user' }, start],
      [idle, answer, { id: 'u', type: 'user' }, tool, report, start],
      [idle, answer, tool, { id: 'a', type: 'synthetic', metadata: { openchamberLeadAnswer: { answers: [] } } }, start],
      [{ ...idle, outcome: 'interrupted' }, answer, tool, report, start],
      [idle, answer, tool, reminder, start],
      [idle, { ...answer, id: 'later' }, reminder, { ...idle, id: 'end2' }, answer, tool, report, start],
    ]) await settle([history], [card]);
    expect(synthetic).not.toHaveBeenCalled();
  });

  it('covers every missed turn in one reminder and repeats all of it after a failed send', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const other = { ...question, id: 'other', title: 'Use the second server?' };
    metadata.openchamber.lead.digest.questions.push(other);
    synthetic.mockRejectedValueOnce(new Error('offline'));
    const history = [{ ...idle, id: 'end2' }, { ...answer, id: 'later' }, extra, { ...report, id: 'report2' }, idle, answer, tool, report, start];
    const runtime = open(async () => ({ data: history }));
    journal.stagePublication(owner, card, 1);
    journal.stagePublication(owner, cardAnchor(extra.id, 'other@5'), 1);
    runtime.idle(owner);
    await vi.waitFor(() => expect(warn).toHaveBeenCalled(), { interval: 1 });
    await vi.waitFor(() => { runtime.idle(owner); expect(journal.publications.has(owner)).toBe(false); });
    expect(synthetic).toHaveBeenCalledTimes(2);
    const [[first], [second]] = synthetic.mock.calls;
    expect(second).toEqual(first);
    expect(second.id).toMatch(/^msg_[0-9a-f]{26}$/);
    expect(second.text).toContain(question.title);
    expect(second.text).toContain(other.title);
    runtime.stop();
    warn.mockRestore();
  });

  it('takes a repeat OpenCode already admitted as sent', async () => {
    synthetic.mockRejectedValue(Object.assign(new Error('exists'), { _tag: 'ConflictError' }));
    await settle([[idle, answer, tool, report, start]], [card]);
    expect(synthetic).toHaveBeenCalledTimes(1);
  });

  it('leaves a publication staged while it reads the history to the next pass', async () => {
    let staged = false;
    const runtime = open(async () => {
      if (!staged) journal.stagePublication(owner, tool.id, 1);
      staged = true;
      return { data: [idle, answer, tool, extra, report, start] };
    });
    journal.stagePublication(owner, cardAnchor(extra.id, 'junk@5'), 1);
    runtime.idle(owner);
    runtime.idle(owner);
    await vi.waitFor(() => expect(journal.publications.has(owner)).toBe(false), { interval: 1 });
    expect(metadata.openchamber.leadPublished).toEqual({ answer: true });
    expect(synthetic).not.toHaveBeenCalled();
    runtime.stop();
  });

  it('counts a page the user answered as theirs and one that failed to draw as background', async () => {
    const page = (outcome) => ({ id: outcome, type: 'synthetic', metadata: { source: 'openchamber-page-answer', outcome } });
    await settle([[idle, answer, tool, page('declined'), start]], [card]);
    expect(synthetic).not.toHaveBeenCalled();
    await settle([[idle, answer, tool, page('ui-not-drawn'), start]], [card]);
    expect(synthetic).toHaveBeenCalledTimes(1);
  });

  it('treats a prompt another session sent as background', async () => {
    const prompt = { id: 'u', type: 'user', metadata: { openchamber: { promptedBy: { sessionID: 'ses_peer' } } } };
    await settle([[idle, answer, tool, prompt, start]], [card]);
    expect(synthetic).toHaveBeenCalledTimes(1);
  });

  it('does not wake a lead whose card is answered, or that is archived or no longer a lead', async () => {
    const history = [[idle, answer, tool, report, start]];
    const original = metadata;
    metadata = mergeMetadataPatch(original, { openchamber: { lead: { answered: ['junk@5'] } } });
    await settle(history, [card]);
    metadata = { openchamber: { lead: { ...original.openchamber.lead, at: 2 } } };
    await settle(history, [card]);
    metadata = original;
    session = { time: { archived: 9 } };
    await settle(history, [card]);
    expect(synthetic).not.toHaveBeenCalled();
  });

  it('records only the cards a digest call opened or changed', async () => {
    const actions = createLeadActions({
      journal, now: () => 7, createError: (text) => new Error(text), briefs: { read: async () => 'Goal' },
      getSession: async () => ({ id: owner, directory: '', metadata }),
      updateMetadata: async (_, decide) => {
        const patch = decide(metadata);
        if (patch) metadata = mergeMetadataPatch(metadata, patch);
        return { changed: Boolean(patch) };
      },
    });
    const about = 'The build server disk, where old caches take most of the space.';
    await actions.execute('lead.digest', { questions: [{ id: 'model', title: 'Which model?', about, question: 'Which?', options: ['A', 'B'] }] }, owner, 'step');
    await actions.execute('lead.digest', { news: ['Caches measured'] }, owner, 'step2');
    expect(journal.database().all('SELECT anchor FROM lead_publications').map(({ anchor }) => anchor)).toEqual([cardAnchor('step', 'model@7')]);
  });
});
