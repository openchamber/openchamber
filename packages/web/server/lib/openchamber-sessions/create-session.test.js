import { describe, expect, it, vi } from 'vitest';
import { createSession, detachRemoteSessionOwner, OPERATOR_CHILD_NOTE_SOURCE, OPERATOR_CHILD_RULES } from './create-session.js';
import { mergeMetadataPatch } from './session-metadata-store.js';
import { createLeadActions } from '../session-lead/actions.js';

const fakeClient = () => {
  const calls = [];
  return {
    calls,
    session: {
      create: vi.fn(async (input) => { calls.push(['create', input]); return { id: 'ses_new' }; }),
      synthetic: vi.fn(async (input) => { calls.push(['synthetic', input]); return {}; }),
    },
  };
};

describe('createSession', () => {
  it("creates an operator's child under its operator, without the question and secret tools and with the report tool, and tells it nobody answers before any prompt", async () => {
    const client = fakeClient();
    const sessionID = await createSession({ client, directory: '/repo/wt', title: 'Parser', operatorParentId: 'ses_operator' });

    expect(sessionID).toBe('ses_new');
    expect(client.calls.map(([name]) => name)).toEqual(['create', 'synthetic']);
    expect(client.session.create).toHaveBeenCalledWith({
      location: { directory: '/repo/wt' },
      title: 'Parser',
      metadata: { openchamber: { kind: 'operator-child', parentID: 'ses_operator' } },
      permissions: [{ action: 'question', resource: '*', effect: 'deny' }, { action: 'openchamber_secret', resource: '*', effect: 'deny' }, { action: 'openchamber_report', resource: '*', effect: 'allow' }],
    });
    const note = client.session.synthetic.mock.calls[0][0];
    expect(note).toMatchObject({ sessionID: 'ses_new', resume: false, metadata: { source: OPERATOR_CHILD_NOTE_SOURCE, parentSessionID: 'ses_operator' } });
    expect(note.text).toContain('The user does not interact with this session');
    expect(note.text).toContain('openui-lang');
    expect(note.text).toContain('End every turn by calling openchamber_report');
  });

  it('creates a child a hub on another machine owns with that owner and no local parent, and the same rules and note', async () => {
    const client = fakeClient();
    const remoteOwner = { hub: 'hub-server-id-0123456789', hubLabel: 'Laptop', sessionId: 'ses_hubparent' };
    await createSession({ client, directory: '/srv/app', remoteOwner });

    const input = client.session.create.mock.calls[0][0];
    expect(input.metadata).toEqual({ openchamber: { kind: 'operator-child', remoteOwner } });
    expect(input.permissions.map((rule) => rule.action)).toEqual(['question', 'openchamber_secret', 'openchamber_report']);
    expect(client.session.synthetic.mock.calls[0][0]).toMatchObject({ resume: false, metadata: { source: OPERATOR_CHILD_NOTE_SOURCE, parentSessionID: 'ses_hubparent' } });
  });

  it('undoes failed remote ownership and removes only its note and permission rules', async () => {
    const remoteOwner = { hub: 'hub-server-id-0123456789', hubLabel: 'Laptop', sessionId: 'ses_hubparent' };
    const custom = { action: 'bash', resource: 'ls', effect: 'allow' };
    const session = { metadata: { openchamber: { kind: 'operator-child', remoteOwner }, preserved: true }, permissions: [...OPERATOR_CHILD_RULES, custom] };
    const items = [
      { id: 'msg_owned_note', type: 'synthetic', payload: { metadata: { source: OPERATOR_CHILD_NOTE_SOURCE, parentSessionID: 'ses_hubparent' } } },
      { id: 'msg_other_note', type: 'synthetic', payload: { metadata: { source: 'other' } } },
    ];
    const client = { session: {
      get: async () => session,
      update: async ({ permissions }) => { session.permissions = permissions; },
      inbox: { list: async () => items, cancel: async ({ inboxID }) => { items.splice(items.findIndex(({ id }) => id === inboxID), 1); } },
    } };
    await detachRemoteSessionOwner(client, 'ses_new', remoteOwner, async (decide) => {
      session.metadata = mergeMetadataPatch(session.metadata, decide(session.metadata));
      return { changed: true };
    });
    expect(session).toEqual({ metadata: { openchamber: {}, preserved: true }, permissions: [custom] });
    expect(items.map(({ id }) => id)).toEqual(['msg_other_note']);
  });

  it('creates a session the user owns with no link, rule or note', async () => {
    const client = fakeClient();
    await createSession({ client, directory: '/repo', title: 'Mine', titleByUser: true });

    expect(client.session.create).toHaveBeenCalledWith({
      location: { directory: '/repo' },
      title: 'Mine',
      metadata: { openchamber: { workTitle: { title: 'Mine', by: 'user' } } },
    });
    expect(client.session.synthetic).not.toHaveBeenCalled();
  });

  it('creates a lead with its mark in the create call, and the lead actions read it as a lead', async () => {
    const client = fakeClient();
    await createSession({ client, directory: '/repo', title: 'Relay', lead: true });

    const input = client.session.create.mock.calls[0][0];
    expect(input).toEqual({
      location: { directory: '/repo' },
      title: 'Relay',
      metadata: { openchamber: { lead: { at: expect.any(Number) } } },
    });
    expect(client.session.synthetic).not.toHaveBeenCalled();
    const actions = createLeadActions({
      getSession: async (id) => ({ id, metadata: input.metadata, directory: '/repo' }),
      updateMetadata: vi.fn(),
      briefs: { pathOf: () => '/data/leads/ses_new.md', read: async () => null, write: vi.fn() },
      handOver: vi.fn(),
      createError: (message, status) => Object.assign(new Error(message), { status }),
    });
    await expect(actions.execute('lead.digest', {}, 'ses_new')).resolves.toEqual({ sessionId: 'ses_new', empty: true, digest: null });
  });

  it('keeps the child when the note cannot be admitted', async () => {
    const client = fakeClient();
    client.session.synthetic.mockRejectedValue(new Error('offline'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    await expect(createSession({ client, directory: '/repo', operatorParentId: 'ses_operator' })).resolves.toBe('ses_new');
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
