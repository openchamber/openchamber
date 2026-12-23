import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLeadActions } from './actions.js';
import { createLeadJournal } from './journal.js';
import { cardAnchor, createPublications, publicationTarget } from './publication.js';
import { createPublishReminder, PUBLISH_REMINDER_SOURCE } from './publish-reminder.js';
import { mergeMetadataPatch } from '../openchamber-sessions/session-metadata-store.js';

const idle = { id: 'end', type: 'idle', outcome: 'succeeded' };
const answer = { type: 'assistant', id: 'answer', time: { completed: 42 }, finish: 'stop', content: [{ type: 'text', text: 'Ready' }] };
const tool = { type: 'assistant', id: 'request', finish: 'tool-calls' };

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

  const settle = async (pages, anchors) => {
    const list = async ({ cursor }) => {
      const at = Number(cursor ?? 0);
      return { data: pages[at], cursor: { next: at + 1 < pages.length ? String(at + 1) : undefined } };
    };
    const client = () => ({ message: { list }, session: { get: async () => session, synthetic } });
    const runtime = createPublications(journal, client, async () => dataDir, async (_, decide) => {
      const patch = decide(metadata);
      if (patch) metadata = mergeMetadataPatch(metadata, patch);
      return { changed: Boolean(patch) };
    }, createPublishReminder({ client, readSessionMetadata: async () => metadata, readArchiveOverlay: async () => ({}) }));
    for (const anchor of anchors) journal.stagePublication(owner, anchor, 1);
    runtime.idle(owner);
    await vi.waitFor(() => expect(journal.publications.has(owner)).toBe(false));
    runtime.stop();
  };

  it('reminds the lead once about a question card it did not publish, even when the turn spans pages', async () => {
    await settle([[idle, answer, tool], [extra, report, start]], [card]);
    expect(synthetic).toHaveBeenCalledTimes(1);
    expect(synthetic.mock.calls[0][0]).toMatchObject({ sessionID: owner, resume: true, metadata: { source: PUBLISH_REMINDER_SOURCE } });
    expect(synthetic.mock.calls[0][0].text).toContain(question.title);
  });

  it('says when a tool call cancelled the publication', async () => {
    await settle([[idle, answer, extra, tool, report, start]], [tool.id]);
    expect(synthetic.mock.calls[0][0].text).toContain('lead.publish was cancelled');
    expect(metadata.openchamber.leadPublished).toBeUndefined();
  });

  it('stays silent when the reply reached Chat, also after a first cancelled attempt', async () => {
    await settle([[idle, answer, tool, extra, report, start]], [tool.id, extra.id, cardAnchor(extra.id, 'junk@5')]);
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

  it('keeps the request when the reminder cannot be sent and delivers it on the next idle', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    synthetic.mockRejectedValueOnce(new Error('offline'));
    const list = vi.fn(async () => ({ data: [idle, answer, tool, report, start] }));
    const client = () => ({ message: { list }, session: { get: async () => session, synthetic } });
    const runtime = createPublications(journal, client, async () => dataDir, async () => ({ changed: false }),
      createPublishReminder({ client, readSessionMetadata: async () => metadata, readArchiveOverlay: async () => ({}) }));
    journal.stagePublication(owner, card, 1);
    runtime.idle(owner);
    await vi.waitFor(() => expect(warn).toHaveBeenCalled());
    expect(journal.publications.has(owner)).toBe(true);
    await vi.waitFor(() => { runtime.idle(owner); expect(journal.publications.has(owner)).toBe(false); });
    expect(synthetic).toHaveBeenCalledTimes(2);
    runtime.stop();
    warn.mockRestore();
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
