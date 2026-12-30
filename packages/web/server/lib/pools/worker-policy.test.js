import { expect, it } from 'vitest';

import { isActionDenied } from '../opencode/permission-rules.js';
import { leadDenied, leadPermissions } from '../session-lead/lead-policy.js';
import { workerPermissions } from './worker-policy.js';

const rule = (action, effect) => ({ action, resource: '*', effect });

it('selects the catalog and checks each call from the current lead marker without editing saved rules', () => {
  const saved = [rule('*', 'allow')];
  const session = { permissions: saved, metadata: { openchamber: { lead: { at: 1 } } } };
  for (const active of [true, false, true]) {
    session.metadata.openchamber = active ? { lead: { at: 1 } } : {};
    const catalog = leadPermissions(session);
    expect(isActionDenied(catalog, 'opencode_session_create')).toBe(active);
    expect(isActionDenied(catalog, 'opencode_session_move')).toBe(false);
    expect(leadDenied(session, 'opencode_session_create', ['/repo'])).toBe(active);
    expect(leadDenied(session, 'opencode_api', ['POST /api/session'])).toBe(active);
    expect(leadDenied(session, 'opencode_api', ['POST /api/session/ses_other/fork'])).toBe(active);
    expect(leadDenied(session, 'opencode_api', ['GET /api/session'])).toBe(false);
    expect(saved).toEqual([rule('*', 'allow')]);
  }
  const worker = { permissions: workerPermissions(saved) };
  expect(leadPermissions(worker)).toBe(worker.permissions);
  expect(isActionDenied(leadPermissions(worker), 'opencode_api')).toBe(true);
});
// What a worker session created before Code Mode was allowed holds in OpenCode's database.
const stored = [
  ...['execute', 'subagent', 'question', 'opencode_session_*', 'opencode_worktree_*', 'opencode_automation_*',
    'openchamber_schedule', 'openchamber_notify', 'openchamber_workflow', 'openchamber_workflow_answer',
    'openchamber_render', 'openchamber_secret'].map((action) => rule(action, 'deny')),
  rule('openchamber', 'allow'), rule('openchamber_report', 'allow'),
];

it('gives a worker started by an earlier version Code Mode back on its next claim, once', () => {
  const inherited = [rule('*', 'allow'), rule('websearch', 'deny')];
  const upgraded = workerPermissions([...inherited, ...stored]);
  expect(isActionDenied(upgraded, 'execute')).toBe(false);
  expect(upgraded).toEqual(workerPermissions(inherited));
  expect(workerPermissions(upgraded)).toBe(upgraded);
  for (const action of ['websearch', 'subagent', 'question', 'opencode_session_create', 'openchamber_render']) {
    expect(isActionDenied(upgraded, action), action).toBe(true);
  }
});

it('closes the OpenCode API to a worker started before OpenCode offered it', () => {
  const inherited = [rule('*', 'allow')];
  const upgraded = workerPermissions([...inherited, ...stored.slice(1)]);
  expect(isActionDenied(upgraded, 'opencode_api')).toBe(true);
  expect(upgraded).toEqual(workerPermissions(inherited));
});

it("keeps the owner session's own denial of Code Mode", () => {
  const owner = [rule('*', 'allow'), rule('execute', 'deny')];
  expect(isActionDenied(workerPermissions(owner), 'execute')).toBe(true);
  expect(isActionDenied(workerPermissions([...owner, ...stored]), 'execute')).toBe(true);
});
