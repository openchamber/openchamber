import { describe, expect, it } from 'vitest';

import { sessionReportMetadataSchema } from '../dispatch-results/report.js';
import { mergeMetadataPatch } from '../openchamber-sessions/session-metadata-store.js';
import { createSessionReport } from './session-report.js';

const CHILD = { openchamber: { kind: 'operator-child', parentID: 'ses_lead' } };

const setup = (metadata = CHILD, { parentID, lastIdleId = 'msg_idle' } = {}) => {
  const session = { id: 'ses_child', location: { directory: '/repo' }, metadata };
  if (parentID) session.parentID = parentID;
  const sessions = { ses_child: session };
  const writes = [];
  const { report } = createSessionReport({
    now: () => 1_000,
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
    expect(sessions.ses_child.metadata.openchamber.report).toEqual({ state: 'waiting', summary: 'Verify is running', waitingFor: 'bun run verify', minutes: 20, at: 1_000, afterIdleId: 'msg_idle' });
    await report({ state: 'needs-decision', summary: 'Two ways to fix it', question: 'Keep the old shortcut?', waitingFor: 'nothing', minutes: 5 }, 'ses_child');
    expect(sessions.ses_child.metadata.openchamber.report).toEqual({ state: 'needs-decision', summary: 'Two ways to fix it', question: 'Keep the old shortcut?', at: 1_000, afterIdleId: 'msg_idle' });
    await report({ state: 'failed', summary: 'No access to the registry', question: '', waitingFor: null }, 'ses_child');
    expect(sessions.ses_child.metadata.openchamber.report).toEqual({ state: 'failed', summary: 'No access to the registry', at: 1_000, afterIdleId: 'msg_idle' });
  });

  it('accepts long text fields intact without enforcing an arbitrary character cap', async () => {
    const { report, sessions } = setup();
    const summary = 'x'.repeat(1_200);
    const waitingFor = 'y'.repeat(300);
    await expect(report({ state: 'waiting', summary, waitingFor, minutes: 5 }, 'ses_child'))
      .resolves.toEqual({ accepted: true, state: 'waiting', note: 'Accepted. End your turn now.' });
    expect(sessions.ses_child.metadata.openchamber.report).toMatchObject({ state: 'waiting', summary, waitingFor, minutes: 5 });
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
