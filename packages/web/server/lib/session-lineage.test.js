import { describe, expect, it } from 'vitest';
import { childOwnerOf, createSessionLineage, isOperatorChildSession, sessionParentId } from './session-lineage.js';

const created = (sessionID, parentID) => ({
  type: 'session.created',
  properties: { sessionID, info: parentID ? { id: sessionID, parentID } : { id: sessionID } },
});

describe('session lineage', () => {
  it('learns subsessions and top-level sessions from creation events', () => {
    const lineage = createSessionLineage();
    lineage.observe(created('ses_child', 'ses_parent'));
    lineage.observe(created('ses_root'));

    expect(lineage.isChild('ses_child')).toBe(true);
    expect(lineage.isChild('ses_root')).toBe(false);
    expect(lineage.isChild('ses_unknown')).toBeUndefined();
  });

  it('learns from a record read anyway, and forgets a deleted session', () => {
    const lineage = createSessionLineage();
    lineage.remember('ses_old_child', 'ses_parent');
    expect(lineage.isChild('ses_old_child')).toBe(true);

    lineage.observe({ type: 'session.deleted', properties: { sessionID: 'ses_old_child' } });
    expect(lineage.isChild('ses_old_child')).toBeUndefined();
  });

  it('stays bounded, forgetting the oldest entry first', () => {
    const lineage = createSessionLineage({ limit: 2 });
    lineage.remember('a', 'p');
    lineage.remember('b', 'p');
    lineage.remember('c', null);

    expect(lineage.isChild('a')).toBeUndefined();
    expect(lineage.isChild('b')).toBe(true);
    expect(lineage.isChild('c')).toBe(false);
  });

  it('forgets a linked child the user took over, and learns a link written later', () => {
    const lineage = createSessionLineage();
    const link = { openchamber: { kind: 'operator-child', parentID: 'ses_operator' } };
    expect(lineage.noteMetadata('ses_worker', link)).toBe(false);
    expect(lineage.isChild('ses_worker')).toBe(true);

    expect(lineage.noteMetadata('ses_worker', { openchamber: { work: { state: 'open' } } })).toBe(true);
    expect(lineage.isChild('ses_worker')).toBeUndefined();

    lineage.remember('ses_root', null);
    expect(lineage.noteMetadata('ses_root', {})).toBe(false);
    expect(lineage.isChild('ses_root')).toBe(false);
  });

  it('ignores unrelated events', () => {
    const lineage = createSessionLineage();
    lineage.observe({ type: 'session.status', properties: { sessionID: 'ses_1', status: { type: 'idle' } } });
    expect(lineage.isChild('ses_1')).toBeUndefined();
  });
});

describe('sessionParentId', () => {
  const link = (parentID) => ({ openchamber: { kind: 'workflow-agent', parentID } });

  it("reads OpenCode's parent first, then a workflow agent's link to the session that ran it", () => {
    expect(sessionParentId({ id: 'ses_child', parentID: 'ses_parent' })).toBe('ses_parent');
    expect(sessionParentId({ id: 'ses_agent', metadata: link('ses_run') })).toBe('ses_run');
    expect(sessionParentId({ id: 'ses_agent', parentID: 'ses_parent', metadata: link('ses_run') })).toBe('ses_parent');
  });

  it("reads an operator's child session as a child of the session that created it", () => {
    const record = { id: 'ses_worker', metadata: { openchamber: { kind: 'operator-child', parentID: 'ses_operator' } } };
    expect(sessionParentId(record)).toBe('ses_operator');
    expect(isOperatorChildSession(record)).toBe(true);
    expect(isOperatorChildSession({ id: 'ses_agent', metadata: link('ses_run') })).toBe(false);
    expect(isOperatorChildSession(null)).toBe(false);
  });

  it('treats any other session as top-level', () => {
    for (const record of [null, {}, { id: 'ses_root' }, { id: 'ses_root', parentID: '' }, { metadata: { openchamber: { parentID: 'ses_x' } } }, { metadata: link('') }]) {
      expect(sessionParentId(record)).toBeNull();
    }
  });

  it('tells a child a hub on another machine owns from a local one, and never takes the hub session for a local parent', () => {
    const remoteOwner = { hub: 'hub-server-id-0123456789', hubLabel: 'Laptop', sessionId: 'ses_hubparent' };
    const remote = { metadata: { openchamber: { kind: 'operator-child', remoteOwner } } };
    expect(childOwnerOf(remote)).toEqual({ kind: 'remote', ...remoteOwner });
    expect(isOperatorChildSession(remote)).toBe(true);
    expect(sessionParentId(remote)).toBeNull();

    const written = { metadata: { openchamber: { kind: 'operator-child', remoteOwner, parentID: 'ses_hubparent' } } };
    expect(childOwnerOf(written)).toMatchObject({ kind: 'remote' });
    expect(sessionParentId(written)).toBeNull();

    const local = { metadata: { openchamber: { kind: 'operator-child', parentID: 'ses_parent' } } };
    expect(childOwnerOf(local)).toEqual({ kind: 'local', sessionId: 'ses_parent' });
    expect(childOwnerOf({ metadata: { openchamber: { kind: 'operator-child' } } })).toBeNull();
    expect(isOperatorChildSession({ metadata: { openchamber: { kind: 'operator-child' } } })).toBe(false);
  });
});
