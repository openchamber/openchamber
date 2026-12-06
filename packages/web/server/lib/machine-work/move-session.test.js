import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';

import { afterEach, describe, expect, it } from 'vitest';

import { IntakeError } from './intake.js';
import { createMoveCoordinator } from './move-coordinator.js';
import { createMoveParticipant, MOVE_FILES_PURPOSE } from './move-participant.js';
import { createMovedSessions } from './moved-sessions.js';

const NODE = 'a1b2c3d4e5f6';
const LOCAL = { id: null, name: 'Laptop', secure: true };
const REMOTE = { id: NODE, name: 'Island', secure: true };
const ID = 'ses_00000000original';
const REMOTE_URL = 'ssh://git@example.invalid/team/app.git';
const roots = [];
const coordinators = [];
const git = (cwd, args) => execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid' } });

afterEach(async () => {
  for (const coordinator of coordinators.splice(0)) coordinator.close();
  for (const root of roots.splice(0)) await fs.rm(root, { recursive: true, force: true });
});

async function fixture() {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'oc-move-')));
  roots.push(root);
  const origin = path.join(root, 'origin');
  const laptop = path.join(root, 'laptop');
  const island = path.join(root, 'island');
  git(root, ['init', '-q', '--bare', '-b', 'main', origin]);
  git(root, ['clone', '-q', origin, laptop]);
  await fs.writeFile(path.join(laptop, 'a.txt'), 'a\n');
  git(laptop, ['add', '.']);
  git(laptop, ['commit', '-qm', 'a']);
  git(laptop, ['push', '-q', '-u', 'origin', 'main']);
  git(root, ['clone', '-q', origin, island]);
  const transport = path.join(root, 'fixture-ssh');
  await fs.writeFile(transport, `#!/bin/sh\nexec git upload-pack '${origin}'\n`, { mode: 0o700 });
  for (const checkout of [laptop, island]) {
    git(checkout, ['remote', 'set-url', 'origin', REMOTE_URL]);
    git(checkout, ['config', 'core.sshCommand', transport]);
    git(checkout, ['config', 'ssh.variant', 'simple']);
  }
  const info = { id: ID, title: 'Fix', location: { directory: laptop }, metadata: { openchamber: { work: { state: 'open' } } } };
  const message = { id: 'msg_test', type: 'user', text: 'keep this' };
  const localSessions = new Map([[ID, { info, messages: [message] }]]);
  const remoteSessions = new Map();
  const failures = new Set();
  const intercepted = [];
  const answer = (status, body) => ({ status, body });

  const machine = (directory, sessions, label) => {
    const journal = createMovedSessions(path.join(root, `data-${label}`));
    const participant = createMoveParticipant(journal, {
      readProjects: async () => [{ path: directory }],
      machine: async () => ({ serverId: null, label }),
      assertIdle: async () => {},
      openMachineFilePayload: async (value, purpose) => {
        expect(purpose).toBe(MOVE_FILES_PURPOSE);
        return JSON.parse(Buffer.from(value, 'base64').toString('utf8'));
      },
      openCode: async (method, route, payload) => {
        if (route.startsWith('/api/session?parentID=')) return answer(200, { data: [] });
        if (route.endsWith('/export')) {
          const id = route.split('/').at(-2);
          const exported = sessions.get(id);
          return failures.has('export') || !exported ? answer(404, null) : answer(200, { data: exported });
        }
        if (method === 'POST') {
          if (failures.has('import')) return answer(500, null);
          const { info: record, messages, location } = payload;
          sessions.set(record.id, { info: { ...record, location }, messages });
          return answer(200, { data: record });
        }
        const id = route.split('/').at(-1);
        if (method === 'DELETE') {
          if (failures.has('delete') && id === ID) return answer(502, null);
          return answer(sessions.delete(id) ? 204 : 404, null);
        }
        const record = sessions.get(id);
        return record ? answer(200, { data: record.info }) : answer(404, null);
      },
    });
    return { journal, participant, sessions, directory };
  };
  const remote = machine(island, remoteSessions, 'island');
  const reopen = () => {
    const local = machine(laptop, localSessions, 'laptop');
    const coordinator = createMoveCoordinator({
      journal: local.journal,
      logger: { warn: () => {} },
      prepareMachineFileSeal: async () => async (payload) => ({ sealed: Buffer.from(JSON.stringify(payload)).toString('base64') }),
      local: async (input) => {
        if (failures.has(input.action)) throw new IntakeError('test_failure', 'simulated write failure');
        const result = await local.participant('local', input);
        if (input.action === 'capture' && failures.has('lost_capture_answer')) throw new IntakeError('test_failure', 'lost capture acknowledgement');
        return result;
      },
      requestNode: async (_nodeId, request, options) => {
        const input = JSON.parse(request.body.toString());
        intercepted.push({ input, options });
        try {
          if (failures.has(input.action)) throw new IntakeError('test_failure', 'simulated transport failure');
          const result = await remote.participant('laptop', input);
          if (input.action === 'stage' && failures.has('lost_import_answer')) throw new IntakeError('test_failure', 'lost import acknowledgement');
          return { status: 200, headers: {}, body: Readable.from([JSON.stringify(result)]) };
        } catch (error) {
          return { status: error.status ?? 500, headers: {}, body: Readable.from([JSON.stringify({ code: error.code, error: error.message })]) };
        }
      },
    });
    coordinators.push(coordinator);
    return { local, coordinator };
  };
  return { ...reopen(), reopen, remote, failures, intercepted, message };
}

const moveOut = ({ coordinator, remote }) => coordinator.move(LOCAL, REMOTE, ID, remote.directory, false);

describe('session moves', () => {
  it('moves there and back with the same transcript, files and work state, and redirects both old IDs', async () => {
    const stand = await fixture();
    await fs.writeFile(path.join(stand.local.directory, 'a.txt'), 'changed\n');
    await fs.writeFile(path.join(stand.local.directory, 'new.txt'), 'new\n');
    const plan = await stand.coordinator.plan(LOCAL, REMOTE, ID);
    expect(plan.newFiles).toEqual(['new.txt']);
    expect(JSON.stringify(plan)).not.toContain('changed');
    const out = await moveOut(stand);
    expect(stand.local.sessions.size).toBe(0);
    expect(stand.remote.journal.isMoving(out.sessionId)).toBe(false);
    expect(stand.remote.sessions.get(out.sessionId).messages).toEqual([stand.message]);
    expect(stand.local.journal.get(ID)).toMatchObject({ sessionId: out.sessionId, key: out.key });
    expect(await fs.readFile(path.join(stand.remote.directory, 'new.txt'), 'utf8')).toBe('new\n');
    expect(stand.intercepted.find(({ input }) => input.action === 'prepare').input.checkout.untracked).toEqual([]);

    const back = await stand.coordinator.move(REMOTE, LOCAL, out.sessionId, stand.local.directory, false);
    expect(stand.remote.sessions.size).toBe(0);
    expect(stand.local.journal.isMoving(back.sessionId)).toBe(false);
    expect(stand.local.journal.get(out.sessionId)).toMatchObject({ sessionId: back.sessionId, key: stand.local.directory });
    expect(stand.remote.journal.get(out.sessionId)).toMatchObject({ sessionId: back.sessionId, machine: 'Laptop', key: null });
    expect(stand.local.sessions.get(back.sessionId)).toMatchObject({ messages: [stand.message], info: { metadata: { openchamber: { work: { state: 'open' } } } } });
    expect(stand.intercepted.find(({ input }) => input.action === 'capture').options).toEqual({ requireSecureRoute: true });
  });

  it.each(['export', 'capture', 'lost_capture_answer', 'prepare', 'import', 'lost_import_answer', 'validate'])('keeps the source writable after failure at %s', async (failure) => {
    const stand = await fixture();
    stand.failures.add(failure);
    await expect(moveOut(stand)).rejects.toThrow();
    expect(stand.local.sessions.has(ID)).toBe(true);
    expect(stand.local.journal.isMoving(ID)).toBe(false);
    expect(stand.local.journal.get(ID)).toBeNull();
    expect(stand.remote.sessions.size).toBe(0);
  });

  it('restarts before the commit decision, unlocks the original and discards the import', async () => {
    const stand = await fixture();
    stand.failures.add('validate');
    stand.failures.add('release-source');
    await expect(moveOut(stand)).rejects.toMatchObject({ code: 'session_moving' });
    const [copyId] = stand.remote.sessions.keys();
    expect(stand.local.journal.isMoving(ID)).toBe(true);
    expect(stand.remote.journal.isMoving(copyId)).toBe(true);
    stand.coordinator.close();
    const restarted = stand.reopen();
    stand.failures.clear();
    await restarted.coordinator.recover();
    expect(restarted.local.sessions.has(ID)).toBe(true);
    expect(restarted.local.journal.isMoving(ID)).toBe(false);
    expect(restarted.local.journal.get(ID)).toBeNull();
    expect(stand.remote.sessions.size).toBe(0);
  });

  it.each(['delete', 'publish-target'])('restarts safely after import when %s did not finish', async (failure) => {
    const stand = await fixture();
    stand.failures.add(failure);
    await expect(moveOut(stand)).rejects.toMatchObject({ code: 'session_moving' });
    const [copyId] = stand.remote.sessions.keys();
    expect(stand.remote.journal.isMoving(copyId)).toBe(true);
    expect(stand.local.sessions.has(ID) && !stand.local.journal.isMoving(ID)).toBe(false);
    stand.coordinator.close();
    const restarted = stand.reopen();
    stand.failures.clear();
    await restarted.coordinator.recover();
    expect(restarted.local.sessions.size).toBe(0);
    expect(restarted.local.journal.get(ID)).toMatchObject({ sessionId: copyId });
    expect(stand.remote.journal.isMoving(copyId)).toBe(false);
    expect(stand.remote.sessions.size).toBe(1);
  });
});
