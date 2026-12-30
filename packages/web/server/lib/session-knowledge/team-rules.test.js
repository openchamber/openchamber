import { mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { expect, it, vi } from 'vitest';
import { createSessionKnowledgeRuntime } from './runtime.js';
import { createTeamRules } from './team-rules.js';
import { createLeadBriefStore } from '../session-lead/brief-store.js';
import { createOpenChamberControlService } from '../openchamber-control/service.js';
import { createSession } from '../openchamber-sessions/create-session.js';
import { createDelegation } from '../nodes/delegation.js';
import { createNodeWorkflowAgents } from '../node-self/workflow-agents.js';
import { machineAgentRequestSchema } from '../workflows/machine-agents.js';

const hub = { hub: 'home', hubLabel: 'Home' };
const owner = 'ses_owner';
const authority = 'Choose the migration strategy';
const outcome = 'Keep existing projects readable after the upgrade';

function host(readTeamRules) {
  const metadata = new Map();
  const entries = new Map();
  const put = vi.fn(async (id, _, key, value) => entries.set(`${id}:${key}`, value));
  const runtime = createSessionKnowledgeRuntime({
    readSessionMetadata: async id => metadata.get(id),
    readTeamRules, isToolHost: async () => false, resolveProjectId: async () => '',
    instructionEntries: {
      put, remove: async (id, _, key) => entries.delete(`${id}:${key}`),
      list: async id => [...entries].filter(([name]) => name.startsWith(`${id}:`))
        .map(([name, value]) => ({ key: name.split(':')[1], value })),
    },
  });
  const prompts = [];
  const sessionService = {
    create: async ({ directory, prompt }, options) => {
      const client = { session: {
        create: async input => { metadata.set('ses_child', input.metadata); return { id: 'ses_child' }; },
        synthetic: async () => {},
      } };
      const sessionId = await createSession({ client, directory, ...options });
      await options.beforePrompt?.(sessionId);
      await runtime.sync(sessionId, directory);
      prompts.push(prompt);
      return { sessionId, directory, promptDispatched: true };
    },
  };
  return { metadata, entries, put, prompts, runtime, sessionService };
}

it('appends prompt as context to one lead handoff and rejects incomplete assignments', async () => {
  const local = host(async () => 'Keep fixtures private.');
  const poolRuntime = { readCaller: async id => ({ metadata: id === owner ? { openchamber: { lead: { at: 1 } } } : {} }) };
  const control = createOpenChamberControlService({ poolRuntime, sessionService: local.sessionService, dispatchResults: { register: vi.fn() } });
  const create = (input, id = owner) => control.execute('session.create', { ownWork: true, ...input }, '/project', { contextSessionId: id });
  for (const input of [{ prompt: 'Steps' }, { outcome }, { authority }, { outcome, authority: ' ' }]) {
    await expect(create(input)).rejects.toThrow(/outcome.*authority/);
  }
  expect(local.prompts).toEqual([]);
  await create({ prompt: 'Old prompt' }, 'ordinary');
  await create({ outcome, authority });
  await create({ outcome, authority, prompt: '  Read status.txt  ' });
  await control.execute('session.create', { outcome, authority, prompt: 'More details' }, '/project', { contextSessionId: owner });
  const handoff = `Outcome: ${outcome}\n\nYou decide: ${authority}`;
  expect(local.prompts).toEqual(['Old prompt', handoff, `${handoff}\n\nContext: Read status.txt`, `${handoff}\n\nContext: More details`]);
  expect(local.entries.get('ses_child:openchamber.authority')).toContain(authority);
  expect(local.entries.get('ses_child:openchamber.team-rules')).toBe('Keep fixtures private.');
  local.metadata.set('ses_child', {});
  await local.runtime.sync('ses_child', '/project');
  expect(local.entries.has('ses_child:openchamber.authority')).toBe(false);
  expect(local.entries.has('ses_child:openchamber.team-rules')).toBe(false);
});

it('delivers rules before the remote prompt, follows edits and deletion without waking workers or changing another hub’s session', async () => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'oc-team-'));
  const store = createLeadBriefStore({ dataDir });
  const local = host(store.readTeamRules);
  const remote = host(async () => 'Wrong machine');
  const node = createNodeWorkflowAgents({ syncTeam: remote.runtime.syncTeam });
  const machine = createOpenChamberControlService({ sessionService: remote.sessionService, syncTeam: remote.runtime.syncTeam, dispatchResults: { register: async () => ({ id: 'dispatch' }) } });
  const delegation = createDelegation({
    host: {
      want() {}, liveOf: () => ({ projects: [{ identity: 'app', directory: '/srv/app' }] }),
      request: async (_, request) => {
        const { action, input } = JSON.parse(request.body.toString());
        const result = await machine.execute(action, input, undefined, { hubCaller: hub });
        return { status: 200, body: Readable.from([Buffer.from(JSON.stringify(result))]) };
      },
    },
    delegations: { load: async () => {}, nodeOf: () => null, add: async () => {} },
    holderOf: () => null, readIdentity: async () => 'app', isHubSession: async () => false, drain() {},
  });
  const service = createOpenChamberControlService({
    poolRuntime: { readCaller: async () => ({ metadata: { openchamber: { lead: { at: 1 } } } }) },
    readTeamRules: store.readTeamRules,
    machineWork: { route: (_, input) => delegation.start({
      node: { id: 'a1b2c3d4e5f6', name: 'desk' }, parentSessionId: owner, chosenBy: 'caller', contextDirectory: '/app', input, owned: true,
    }) },
  });
  const worker = { kind: 'workflow-agent', poolId: 'pool_a', parentID: owner };
  local.metadata.set('ses_worker', { openchamber: worker });
  remote.metadata.set('ses_worker', { openchamber: { ...worker, remoteOwner: { ...hub, sessionId: 'pool_a' } } });
  remote.metadata.set('ses_other', { openchamber: { kind: 'operator-child', remoteOwner: { ...hub, hub: 'other', sessionId: owner } } });
  const refresh = createTeamRules({
    readTeamRules: store.readTeamRules, syncTeam: local.runtime.syncTeam,
    local: () => [{ ...worker, id: 'ses_worker', directory: '/project' }],
    remote: async () => ['ses_child', 'ses_worker', 'ses_other'].map(sessionId =>
      ({ nodeId: 'desk', sessionId, owner: sessionId === 'ses_worker' ? 'pool_a' : owner })),
    machines: () => ({ call: (_, request) => node.execute(machineAgentRequestSchema.parse(request), hub) }),
  });
  const watcher = store.observe(async (id, team) => { if (team) await refresh(id); });
  try {
    await watcher.start();
    const file = store.teamPathOf(owner);
    await writeFile(file, 'First rule');
    await service.execute('session.create', { outcome, authority, ownWork: true, returnResult: false, target: { kind: 'node', node: 'desk' } }, '/app', { contextSessionId: owner });
    expect(remote.prompts).toEqual([`Outcome: ${outcome}\n\nYou decide: ${authority}`]);
    expect(remote.entries.get('ses_child:openchamber.authority')).toContain(authority);
    expect(remote.entries.get('ses_child:openchamber.team-rules')).toBe('First rule');
    await writeFile(`${file}.tmp`, 'Updated rule');
    await rename(`${file}.tmp`, file);
    await vi.waitFor(() => {
      for (const [host, id] of [[local, 'ses_worker'], [remote, 'ses_worker'], [remote, 'ses_child']]) {
        expect(host.entries.get(`${id}:openchamber.team-rules`)).toBe('Updated rule');
      }
    });
    expect(remote.entries.has('ses_other:openchamber.team-rules')).toBe(false);
    await remote.runtime.sync('ses_child', '/srv/app');
    expect(remote.entries.get('ses_child:openchamber.team-rules')).toBe('Updated rule');
    remote.entries.set('ses_child:openchamber.team-rules', 'Offline copy');
    await refresh(owner, 'desk');
    expect(remote.entries.get('ses_child:openchamber.team-rules')).toBe('Updated rule');
    remote.put.mockClear();
    await refresh(owner, 'desk');
    expect(remote.put).not.toHaveBeenCalled();
    await rm(file);
    await vi.waitFor(() => expect(remote.entries.has('ses_child:openchamber.team-rules')).toBe(false));
    expect(remote.prompts).toHaveLength(1);
    expect(remote.entries.get('ses_child:openchamber.authority')).toContain(authority);
  } finally {
    watcher.stop();
    node.close();
    await rm(dataDir, { recursive: true, force: true });
  }
});
