import { expect, it } from 'vitest';
import { leadDenied, leadPermissions, preserveControl } from './lead-policy.js';

it('ignores the inherited marker before the subagent has been cleaned up', () => {
  const child = { parentID: 'ses_parent', metadata: { openchamber: { lead: { at: 42 } } }, permissions: [] };
  expect(leadPermissions(child)).toBe(child.permissions);
  expect(leadDenied(child, 'opencode_session_create', ['/repo'])).toBe(false);
  expect(leadDenied(child, 'opencode_api', ['POST /api/session'])).toBe(false);
});

it('uses the stored control data at write time even if the role changed during the request', () => {
  const metadata = { custom: 3, openchamber: { lead: { at: 1 } } };
  const current = { openchamber: { poolId: 'squad_1' }, stale: true };
  expect(preserveControl(metadata, current)).toEqual({ custom: 3, openchamber: current.openchamber });
  expect(preserveControl(metadata, {})).toEqual({ custom: 3 });
  expect(preserveControl(metadata)).toEqual({ custom: 3 });
  expect(metadata.openchamber.lead.at).toBe(1);
});
