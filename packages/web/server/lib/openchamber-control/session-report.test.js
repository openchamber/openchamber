import { describe, expect, it } from 'vitest';

import { sessionReportMetadataSchema } from '../dispatch-results/report.js';
import { mergeMetadataPatch } from '../openchamber-sessions/session-metadata-store.js';
import { createSessionReport } from './session-report.js';

const CHILD = { openchamber: { kind: 'operator-child', parentID: 'ses_lead' } };

const setup = (metadata = CHILD, { parentID, lastIdleId = 'msg_idle', readWork, landings, now = () => 1_000 } = {}) => {
  const session = { id: 'ses_child', location: { directory: '/repo' }, metadata };
  if (parentID) session.parentID = parentID;
  const sessions = { ses_child: session };
  const writes = [];
  const { report } = createSessionReport({
    now,
    readWork,
    landings,
    readSession: async (sessionId) => sessions[sessionId],
    readLastIdleId: async () => {
      if (lastIdleId instanceof Error) throw lastIdleId;
      return lastIdleId;
    },
    updateSessionMetadata: async (sessionId, update, options) => {
      const patch = update(sessions[sessionId].metadata);
      if (!patch) return { changed: false };
      sessions[sessionId].metadata = mergeMetadataPatch(sessions[sessionId].metadata, patch);
      writes.push([sessionId, options.directory]);
      return { changed: true };
    },
  });
  return { report, sessions, writes };
};

describe('openchamber_report', () => {
  it('writes the status on the calling session and tells it to end its turn', async () => {
    const { report, sessions, writes } = setup();
    await expect(report({ state: 'done', summary: '  Toolbar fixed, checks pass  ' }, 'ses_child')).resolves.toEqual({ accepted: true, state: 'done', note: 'Accepted. End your turn now.' });
    expect(sessions.ses_child.metadata).toEqual({ openchamber: { ...CHILD.openchamber, report: { state: 'done', summary: 'Toolbar fixed, checks pass', at: 1_000, afterIdleId: 'msg_idle' } } });
    expect(writes).toEqual([['ses_child', '/repo']]);
  });

  it('ties the report to the turn after the newest idle record, and reads one made before any turn ended as null', async () => {
    const first = setup(CHILD, { lastIdleId: null });
    await first.report({ state: 'done', summary: 'Done' }, 'ses_child');
    expect(sessionReportMetadataSchema.parse(first.sessions.ses_child.metadata)).toEqual({ state: 'done', summary: 'Done', at: 1_000, afterIdleId: null });
    // An unreadable record page leaves the report placed by its time only.
    const unread = setup(CHILD, { lastIdleId: new Error('down') });
    await unread.report({ state: 'done', summary: 'Done' }, 'ses_child');
    expect(unread.sessions.ses_child.metadata.openchamber.report).not.toHaveProperty('afterIdleId');
  });

  it('keeps only the fields of the state reported, so a later status carries nothing of an earlier one', async () => {
    const { report, sessions } = setup();
    await report({ state: 'waiting', summary: 'Verify is running', waitingFor: 'bun run verify', minutes: '20' }, 'ses_child');
    expect(sessions.ses_child.metadata.openchamber.report).toEqual({ state: 'waiting', summary: 'Verify is running', waitingFor: 'bun run verify', minutes: 20, at: 1_000, afterIdleId: 'msg_idle', episode: { since: 1_000, first: 20, reports: 1, restarts: 0 } });
    await report({ state: 'needs-decision', summary: 'Two ways to fix it', question: 'Keep the old shortcut?', waitingFor: 'nothing', minutes: 5 }, 'ses_child');
    expect(sessions.ses_child.metadata.openchamber.report).toEqual({ state: 'needs-decision', summary: 'Two ways to fix it', question: 'Keep the old shortcut?', at: 1_000, afterIdleId: 'msg_idle', episode: { since: 1_000, first: 20, reports: 1, restarts: 0 } });
    await report({ state: 'failed', summary: 'No access to the registry', question: '', waitingFor: null }, 'ses_child');
    expect(sessions.ses_child.metadata.openchamber.report).toEqual({ state: 'failed', summary: 'No access to the registry', at: 1_000, afterIdleId: 'msg_idle' });
  });

  it('carries when the wait began and its first estimate until done, failed or waitOver', async () => {
    let clock = 0;
    const { report, sessions } = setup(CHILD, { now: () => clock });
    const wait = (at, minutes, extra) => { clock = at; return report({ state: 'waiting', summary: 'Out', waitingFor: 'the request', minutes, ...extra }, 'ses_child'); };
    const episode = () => sessions.ses_child.metadata.openchamber.report.episode;
    const decision = (extra) => report({ state: 'needs-decision', summary: 'Stuck', question: 'Wait?', ...extra }, 'ses_child');
    await wait(10, 3);
    await decision();
    await wait(20, 12);
    expect(episode()).toEqual({ since: 10, first: 3, reports: 2, restarts: 0 });
    await wait(30, 7, { waitOver: 'true' });
    expect(episode()).toEqual({ since: 30, first: 7, reports: 1, restarts: 0 });
    await decision({ waitOver: true });
    expect(episode()).toBeUndefined();
    await wait(40, 5);
    await report({ state: 'done', summary: 'Done' }, 'ses_child');
    expect(episode()).toBeUndefined();
    // A wait an older server recorded keeps the clock the follower holds for it.
    sessions.ses_child.metadata = { openchamber: { ...CHILD.openchamber, report: { state: 'waiting', summary: 'Out', waitingFor: 'x', minutes: 3, at: 5 } } };
    await wait(50, 9);
    expect(episode()).toBeUndefined();
  });

  it('accepts long text fields intact without enforcing an arbitrary character cap', async () => {
    const { report, sessions } = setup();
    const summary = 'x'.repeat(1_200);
    const waitingFor = 'y'.repeat(300);
    await expect(report({ state: 'waiting', summary, waitingFor, minutes: 5 }, 'ses_child'))
      .resolves.toEqual({ accepted: true, state: 'waiting', note: 'Accepted. End your turn now.' });
    expect(sessions.ses_child.metadata.openchamber.report).toMatchObject({ state: 'waiting', summary, waitingFor, minutes: 5 });
  });

  describe('a wait bound to what it waits on', () => {
    const build = { kind: 'shell', id: 'sh_build', label: 'bun run build', file: '/data/shell/sh_build.out', directory: '/repo' };
    const review = { kind: 'subagent', id: 'ses_review', label: 'review', alias: 'job_review' };
    const waiting = { state: 'waiting', summary: 'Build running', waitingFor: 'the build', minutes: 10 };

    it("binds to the ids named, by a subagent's job id too, and stores what it bound", async () => {
      const { report, sessions } = setup(CHILD, { readWork: async () => [build, review] });
      await expect(report({ ...waiting, waitingOn: ['job_review'] }, 'ses_child')).resolves.toMatchObject({ accepted: true, waitingOn: ['subagent ses_review (review)'] });
      expect(sessions.ses_child.metadata.openchamber.report.waitingOn).toEqual([{ kind: 'subagent', id: 'ses_review', label: 'review' }]);
      await report({ ...waiting, waitingOn: 'sh_build' }, 'ses_child');
      expect(sessions.ses_child.metadata.openchamber.report.waitingOn).toEqual([{ kind: 'shell', id: 'sh_build', label: 'bun run build', file: '/data/shell/sh_build.out', directory: '/repo' }]);
      await report({ state: 'done', summary: 'Built' }, 'ses_child');
      expect(sessions.ses_child.metadata.openchamber.report).not.toHaveProperty('waitingOn');
    });

    it('restarts the clock for newly started work, twice at most, and never for new words', async () => {
      let clock = 0;
      let running = [];
      const { report, sessions } = setup(CHILD, { readWork: async () => running, now: () => clock });
      const wait = async (at, minutes, id, extra) => {
        clock = at;
        running = [{ ...build, id }];
        await report({ ...waiting, waitingFor: `landing at ${at}`, minutes, ...extra }, 'ses_child');
        return sessions.ses_child.metadata.openchamber.report.episode;
      };
      await expect(wait(10, 25, 'sh_1')).resolves.toEqual({ since: 10, first: 25, reports: 1, restarts: 0 });
      await expect(wait(20, 40, 'sh_1')).resolves.toEqual({ since: 10, first: 25, reports: 2, restarts: 0 });
      await expect(wait(30, 17, 'sh_2')).resolves.toEqual({ since: 30, first: 17, reports: 1, restarts: 1 });
      await expect(wait(40, 5, 'sh_3')).resolves.toEqual({ since: 40, first: 5, reports: 1, restarts: 2 });
      await expect(wait(50, 5, 'sh_4')).resolves.toEqual({ since: 40, first: 5, reports: 2, restarts: 2 });
      await expect(wait(60, 5, 'sh_5', { waitOver: true })).resolves.toEqual({ since: 60, first: 5, reports: 1, restarts: 0 });
    });

    it('binds to everything the session runs when it names nothing', async () => {
      const { report, sessions } = setup(CHILD, { readWork: async () => [build, review] });
      await report(waiting, 'ses_child');
      expect(sessions.ses_child.metadata.openchamber.report.waitingOn.map(({ id }) => id)).toEqual(['sh_build', 'ses_review']);
    });

    it('refuses a wait on nothing that runs, or on what is not running, saying how to bind it, and writes nothing', async () => {
      const idle = setup(CHILD, { readWork: async () => [] });
      await expect(idle.report(waiting, 'ses_child')).rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining('Nothing you started is running now, so nothing would wake this session. Start what you wait for so that it wakes you') });
      const busy = setup(CHILD, { readWork: async () => [build] });
      await expect(busy.report({ ...waiting, waitingOn: ['sh_old'] }, 'ses_child')).rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining('waitingOn names what is not running now: sh_old. What you run now: shell sh_build (bun run build).') });
      expect([...idle.writes, ...busy.writes]).toEqual([]);
    });

    it('accepts an unbound wait when what the session runs cannot be read, as an OpenCode without the job list answers', async () => {
      const { report, sessions } = setup(CHILD, { readWork: async () => null });
      await expect(report(waiting, 'ses_child')).resolves.toEqual({ accepted: true, state: 'waiting', note: 'Accepted. End your turn now.' });
      expect(sessions.ses_child.metadata.openchamber.report).not.toHaveProperty('waitingOn');
    });
  });

  it('refuses a mismatch with what to fix and writes nothing', async () => {
    const { report, writes } = setup();
    const refused = async (input, message) => expect(report(input, 'ses_child')).rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining(message) });
    await refused({ summary: 'Done' }, 'state is required: one of done, waiting, needs-decision, failed');
    await refused({ state: 'finished', summary: 'Done' }, 'state is required');
    await refused({ state: 'done' }, 'summary is required');
    await refused({ state: 'waiting', summary: 'Verify is running' }, 'waiting needs waitingFor');
    await refused({ state: 'waiting', summary: 'Verify is running', waitingFor: 'bun run verify' }, 'waiting needs waitingFor');
    await refused({ state: 'waiting', summary: 'Verify is running', waitingFor: 'bun run verify', minutes: 0 }, 'a whole number from 1 to 1440');
    await refused({ state: 'waiting', summary: 'Verify is running', waitingFor: 'bun run verify', minutes: 1.5 }, 'a whole number from 1 to 1440');
    await refused({ state: 'needs-decision', summary: 'Two ways' }, 'needs-decision needs question');
    await refused({ state: 'done' }, 'Fix it and call openchamber_report again');
    expect(writes).toEqual([]);
  });

  describe('land', () => {
    const land = { directory: '/copy', message: 'fix: a' };
    const desk = (refusal, judgedByLead = false) => {
      const calls = [];
      return { calls, landings: {
        prepare: async (given, submitter) => {
          if (refusal) throw new Error(refusal);
          calls.push(['prepare', given, submitter]);
          return { judgedByLead };
        },
        insert: () => calls.push(['insert']), discard: async () => calls.push(['discard']), withoutLand: (item) => calls.push(['withoutLand', item]),
      } };
    };

    it('goes to the queue only after the report was written', async () => {
      const { calls, landings } = desk();
      const { report, writes } = setup(CHILD, { landings });
      await expect(report({ state: 'done', summary: 'Fixed', land }, 'ses_child')).resolves.toMatchObject({ accepted: true, note: expect.stringContaining('Do not wait or watch') });
      expect(writes).toHaveLength(1);
      expect(calls).toEqual([['prepare', land, { item: 'ses_child', owner: 'ses_lead', worker: 'ses_child', title: 'Fixed', directory: '/repo' }], ['insert']]);
    });

    it('marks the report that needs nothing from the owner, until the next report', async () => {
      const { report, sessions } = setup(CHILD, { landings: desk().landings });
      await report({ state: 'done', summary: 'Fixed', land }, 'ses_child');
      expect(sessions.ses_child.metadata.openchamber.report.lands).toBe(true);
      await report({ state: 'done', summary: 'Left as it is' }, 'ses_child');
      expect(sessions.ses_child.metadata.openchamber.report).not.toHaveProperty('lands');
      const judged = setup(CHILD, { landings: desk(undefined, true).landings });
      await judged.report({ state: 'done', summary: 'Fixed', land }, 'ses_child');
      expect(judged.sessions.ses_child.metadata.openchamber.report).not.toHaveProperty('lands');
    });

    it('leaves nothing written when it is refused, and nothing queued when the report is', async () => {
      const refused = setup(CHILD, { landings: desk('Nothing was submitted').landings });
      await expect(refused.report({ state: 'done', summary: 'Fixed', land }, 'ses_child')).rejects.toThrow('Nothing was submitted');
      await expect(refused.report({ state: 'waiting', summary: 'x', waitingFor: 'x', minutes: 1, land }, 'ses_child')).rejects.toThrow(/only with finished work/);
      await expect(setup().report({ state: 'done', summary: 'Fixed', land }, 'ses_child')).rejects.toThrow(/only on the machine/);
      expect(refused.writes).toEqual([]);
      const { calls, landings } = desk();
      const { report } = createSessionReport({ landings, readSession: async () => ({ id: 'ses_child', metadata: CHILD }), readLastIdleId: async () => null, updateSessionMetadata: async () => ({ changed: false }) });
      await expect(report({ state: 'done', summary: 'Fixed', land }, 'ses_child')).rejects.toMatchObject({ statusCode: 403 });
      expect(calls.map(([name]) => name)).toEqual(['prepare', 'discard']);
    });

    it('says when a final report left the changes out', async () => {
      const { calls, landings } = desk();
      const { report } = setup(CHILD, { landings });
      await report({ state: 'needs-decision', summary: 'x', question: 'y' }, 'ses_child');
      expect(calls).toEqual([]);
      await report({ state: 'failed', summary: 'x' }, 'ses_child');
      expect(calls).toEqual([['withoutLand', 'ses_child']]);
    });
  });

  it('refuses a session no other agent runs, and a call without a session', async () => {
    for (const metadata of [{}, { openchamber: { kind: 'workflow-agent', parentID: 'ses_lead' } }, { openchamber: { lead: { at: 1 } } }]) {
      const { report, sessions, writes } = setup(metadata);
      await expect(report({ state: 'done', summary: 'Done' }, 'ses_child')).rejects.toMatchObject({ statusCode: 403 });
      expect(sessions.ses_child.metadata).toEqual(metadata);
      expect(writes).toEqual([]);
    }
    await expect(setup().report({ state: 'done', summary: 'Done' }, null)).rejects.toMatchObject({ statusCode: 403 });
  });

  it('refuses a native subagent of a child, which inherited the child\'s link', async () => {
    const { report, sessions, writes } = setup(CHILD, { parentID: 'ses_child_parent' });
    await expect(report({ state: 'done', summary: 'Done' }, 'ses_child')).rejects.toMatchObject({ statusCode: 403 });
    expect(sessions.ses_child.metadata).toEqual(CHILD);
    expect(writes).toEqual([]);
  });

  it('refuses when the user took the session over between the read and the write', async () => {
    const { report } = createSessionReport({
      readSession: async () => ({ id: 'ses_child', metadata: CHILD }),
      readLastIdleId: async () => null,
      updateSessionMetadata: async (_sessionId, update) => ({ changed: update({}) !== null }),
    });
    await expect(report({ state: 'done', summary: 'Done' }, 'ses_child')).rejects.toMatchObject({ statusCode: 403 });
  });
});
