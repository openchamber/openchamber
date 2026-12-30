import { describe, expect, it, vi } from 'vitest';
import { createSession, OPERATOR_CHILD_NOTE_SOURCE } from './create-session.js';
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
  it('sets operator-child permissions and explains how to ask the parent before the first prompt', async () => {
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
    // A child told only how to ask sends every open point upward; the note has
    // to hand it the assignment first and leave the question for a real fork.
    expect(note.text).toContain('The assignment is yours to finish');
    expect(note.text).toContain('call openchamber_report with state "needs-decision" and the question, and end your turn');
    expect(note.text).toMatch(/^- needs-decision: .+ Your parent is woken to answer it\./m);
    expect(note.text).toMatch(/^- done: the whole assignment is finished and nothing you started still runs/m);
    expect(note.text).not.toMatch(/nobody answers|only way to ask/i);
  });

  it('creates a child a hub on another machine owns with that owner and no local parent, and the same rules and note', async () => {
    const client = fakeClient();
    const remoteOwner = { hub: 'hub-server-id-0123456789', hubLabel: 'Laptop', sessionId: 'ses_hubparent' };
    await createSession({ client, directory: '/srv/app', remoteOwner });

    const input = client.session.create.mock.calls[0][0];
    expect(input.metadata).toEqual({ openchamber: { kind: 'operator-child', remoteOwner } });
    expect(input.permissions.map((rule) => rule.action)).toEqual(['question', 'openchamber_secret', 'openchamber_report']);
    expect(client.session.synthetic.mock.calls[0][0]).toMatchObject({ resume: false, metadata: { source: OPERATOR_CHILD_NOTE_SOURCE, parentSessionID: 'ses_hubparent' } });
    const { text } = client.session.synthetic.mock.calls[0][0];
    expect(text).toContain('Your working directory on this computer is "/srv/app"');
    expect(text).toContain('The agent that started you runs on Laptop');
  });

  it("does not tell a child on this computer about another computer's paths", async () => {
    const client = fakeClient();
    await createSession({ client, directory: '/repo/wt', operatorParentId: 'ses_operator' });
    expect(client.session.synthetic.mock.calls[0][0].text).not.toContain('Your working directory on this computer');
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

  it('marks a plain session as OpenChamber-owned from creation', async () => {
    const client = fakeClient();
    await createSession({ client, directory: '/repo' });

    expect(client.session.create).toHaveBeenCalledWith({
      location: { directory: '/repo' },
      metadata: { openchamber: {} },
    });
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
