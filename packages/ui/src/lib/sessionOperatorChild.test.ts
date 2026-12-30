import { describe, expect, test } from 'bun:test';

import { isOperatorChildSession, metadataAfterTakeOver, operatorChildParentId, operatorChildRemoteOwner, permissionsAfterTakeOver } from './sessionOperatorChild';
import type { Session } from './opencode/model';

const child = (metadata: Session['metadata']): Session => ({
  id: 'ses_child',
  projectID: 'proj_1',
  title: '',
  directory: '/repo',
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
  metadata,
});

describe('operator child sessions', () => {
  test('reads the link the server writes and nothing else', () => {
    expect(operatorChildParentId({ openchamber: { kind: 'operator-child', parentID: 'ses_operator' } })).toBe('ses_operator');
    expect(isOperatorChildSession(child({ openchamber: { kind: 'operator-child', parentID: 'ses_operator' } }))).toBe(true);
    expect(isOperatorChildSession(child({ openchamber: { kind: 'workflow-agent', parentID: 'ses_run' } }))).toBe(false);
    expect(isOperatorChildSession(child(undefined))).toBe(false);
  });

  test('taking a session over drops the link and the status it reported, keeps the rest and puts it in work', () => {
    const metadata = { openchamber: { kind: 'operator-child', parentID: 'ses_operator', report: { state: 'waiting', summary: 'Verify is running', at: 1 }, workTitle: { title: 'Parser', by: 'user' } }, other: { kept: true } };
    expect(metadataAfterTakeOver(metadata, 42)).toEqual({
      openchamber: { workTitle: { title: 'Parser', by: 'user' }, work: { state: 'open', openedAt: 42, openedBy: 'user' } },
      other: { kept: true },
    });
  });

  test('a session a hub on another computer runs is an operator child with no parent here, and taking it over drops that owner', () => {
    const remoteOwner = { hub: 'hub-server-id-0123456789', hubLabel: 'Laptop', sessionId: 'ses_hubparent' };
    const metadata = { openchamber: { kind: 'operator-child', remoteOwner, authority: 'Choose the release branch', report: { state: 'done', summary: 'Done', at: 1 } } };
    expect(isOperatorChildSession(child(metadata))).toBe(true);
    expect(operatorChildParentId(metadata)).toBeUndefined();
    expect(operatorChildRemoteOwner(metadata)).toEqual(remoteOwner);
    expect(operatorChildParentId({ openchamber: { kind: 'operator-child', remoteOwner, parentID: 'ses_hubparent' } })).toBeUndefined();
    expect(metadataAfterTakeOver(metadata, 42)).toEqual({ openchamber: { work: { state: 'open', openedAt: 42, openedBy: 'user' } } });
  });

  test('taking a session over gives the question and secret tools back, takes the report tool away and keeps every other rule', () => {
    const rules = [
      { action: 'bash', resource: '*', effect: 'ask' as const },
      { action: 'question', resource: '*', effect: 'deny' as const },
      { action: 'question', resource: 'x', effect: 'deny' as const },
      { action: 'openchamber_secret', resource: '*', effect: 'deny' as const },
      { action: 'openchamber_report', resource: '*', effect: 'allow' as const },
    ];
    expect(permissionsAfterTakeOver(rules)).toEqual([rules[0], rules[2]]);
    expect(permissionsAfterTakeOver(undefined)).toEqual([]);
  });
});
