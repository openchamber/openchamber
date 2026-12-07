import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import syncFs from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { createMachineFileSeal, machineFileKeyProof, openMachineFilePayload } from '../node-self/file-seal.js';
import { loadLocalSqlite } from '../opencode/local-sqlite.js';
import { exportPublicKeyJwk, generateEcdhKeyPair } from '../relay/e2ee.js';
import { deriveServerId } from '../relay/signing-key.js';
import { IntakeError, prepareCheckout } from './intake.js';
import { createMoveCoordinator } from './move-coordinator.js';
import { answerMovePeer, createMoveParticipant } from './move-participant.js';
import { createMovedSessions } from './moved-sessions.js';
import { digestMoveData, MOVE_WIRE_BYTES, signMoveEnvelope } from './move-security.js';
import { createOpenCodeMoveAccess } from './opencode-move.js';

const NODE = 'a1b2c3d4e5f6';
const LOCAL = { id: null, name: 'Laptop' };
const REMOTE = { id: NODE, name: 'Island' };
const ID = 'ses_00000000original';
const REMOTE_URL = 'ssh://git@example.invalid/team/app.git';
const roots = [];
const coordinators = [];
const databases = [];
const git = (cwd, args) => execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid' } });

async function identity() {
  const signing = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const signingPublicJwk = signing.publicKey.export({ format: 'jwk' });
  const encryption = await generateEcdhKeyPair();
  return {
    serverId: deriveServerId({ crypto }, signingPublicJwk), signingPublicJwk,
    hostEncPubJwk: await exportPublicKeyJwk(encryption.publicKey), hostEncPrivateKey: encryption.privateKey,
    sign: (message) => crypto.sign('sha256', Buffer.from(message), { key: signing.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url'),
  };
}

afterEach(async () => {
  for (const coordinator of coordinators.splice(0)) coordinator.close();
  for (const database of databases.splice(0)) database.close();
  for (const root of roots.splice(0)) await fs.rm(root, { recursive: true, force: true });
});

async function fixture(seed = async () => {}) {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'oc-move-')));
  roots.push(root);
  const origin = path.join(root, 'origin');
  const laptop = path.join(root, 'laptop');
  const island = path.join(root, 'island');
  git(root, ['init', '-q', '--bare', '-b', 'main', origin]);
  git(root, ['clone', '-q', origin, laptop]);
  await fs.writeFile(path.join(laptop, 'a.txt'), 'a\n');
  await seed(laptop);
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
  const message = { id: 'msg_test', type: 'user', text: 'keep this', files: [{ content: 'private-inline-attachment' }] };
  const localSessions = new Map([[ID, { info, messages: [message] }]]);
  const remoteSessions = new Map();
  const failures = new Set();
  const intercepted = [];
  const responses = [];
  const events = [];
  const imports = [];
  const answer = (status, body) => ({ status, body });
  const [hubIdentity, islandIdentity] = await Promise.all([identity(), identity()]);

  const machine = (directory, sessions, label, keys) => {
    const dbPath = path.join(directory, '..', `${label}-data`, 'opencode', 'opencode-custom.db');
    syncFs.mkdirSync(path.dirname(dbPath), { recursive: true });
    const open = loadLocalSqlite();
    const db = open(dbPath);
    databases.push(db);
    db.all('PRAGMA journal_mode = WAL');
    db.run('PRAGMA synchronous = NORMAL');
    db.run('CREATE TABLE IF NOT EXISTS session_v2 (id TEXT PRIMARY KEY, metadata TEXT, messages TEXT)');
    db.all('PRAGMA wal_checkpoint(TRUNCATE)');
    const launch = {
      binary: process.execPath, cwd: root,
      args: ['-e', `
        const path = require('node:path');
        if (process.argv.slice(1).join(' ') !== 'debug paths db') process.exit(2);
        console.log(path.resolve(process.env.XDG_DATA_HOME, 'opencode', 'opencode-custom.db'));
      `, '--'],
      env: { ...process.env, XDG_DATA_HOME: `${label}-data` },
    };
    const { prepareImportDurability } = createOpenCodeMoveAccess({
      ownsOpenCode: () => true,
      getManagedLaunch: () => failures.has('unknown_database') ? { ...launch, env: { ...launch.env, XDG_DATA_HOME: 'missing-data' } } : launch,
    });
    const journal = createMovedSessions(path.join(root, `data-${label}`));
    const participant = createMoveParticipant(journal, {
      readProjects: async () => [{ path: directory }],
      machine: async () => ({ serverId: keys.serverId, label }),
      getRelayIdentity: async () => keys,
      assertIdle: async (id) => {
        if (failures.has('waiting')) {
          await createOpenCodeMoveAccess({
            buildOpenCodeUrl: () => { throw new Error('should refuse before reading from OpenCode'); },
            hasPendingSharedPage: async (sessionId) => sessionId === id,
          }).assertIdle(id);
        }
      },
      prepareImportDurability: async () => {
        const confirmImportDurable = await prepareImportDurability();
        return (id, operation, digest) => {
          if (failures.has('lost_before_checkpoint')) {
            db.run('DELETE FROM session_v2 WHERE id = ?', [id]);
            sessions.delete(id);
          }
          confirmImportDurable(id, operation, digest);
          events.push('checkpoint');
        };
      },
      openMachineFilePayload: (value, purpose) => openMachineFilePayload(keys, value, purpose),
      openCode: async (method, route, payload) => {
        if (route.startsWith('/api/session?parentID=')) return answer(200, { data: [] });
        if (route.endsWith('/export')) {
          const id = route.split('/').at(-2);
          const exported = sessions.get(id);
          return failures.has('export') || !exported ? answer(404, null) : answer(200, { data: exported });
        }
        if (method === 'POST') {
          imports.push(label);
          if (failures.has('import')) return answer(500, null);
          const { info: record, messages, location } = payload;
          db.run('INSERT INTO session_v2 VALUES (?, ?, ?)', [record.id, JSON.stringify(record.metadata), JSON.stringify(messages)]);
          sessions.set(record.id, { info: { ...record, location }, messages });
          return answer(200, { data: record });
        }
        const id = route.split('/').at(-1);
        if (method === 'DELETE') {
          if (failures.has('delete') && id === ID) return answer(502, null);
          events.push(`delete:${id}`);
          db.run('DELETE FROM session_v2 WHERE id = ?', [id]);
          return answer(sessions.delete(id) ? 204 : 404, null);
        }
        const record = sessions.get(id);
        return record ? answer(200, { data: record.info }) : answer(404, null);
      },
    });
    return { journal, participant, sessions, directory, dbPath };
  };
  const remote = machine(island, remoteSessions, 'island', islandIdentity);
  const reopen = () => {
    const local = machine(laptop, localSessions, 'laptop', hubIdentity);
    const coordinator = createMoveCoordinator({
      journal: local.journal,
      logger: { warn: () => {} },
      prepareMachineFileSeal: async () => createMachineFileSeal(islandIdentity.serverId, islandIdentity.hostEncPubJwk),
      nodeServerId: async () => islandIdentity.serverId,
      getRelayIdentity: async () => hubIdentity,
      openMachineFilePayload: (value, purpose) => openMachineFilePayload(hubIdentity, value, purpose),
      local: async (wire) => {
        const input = wire.body;
        if (failures.has(input.action)) throw new IntakeError('test_failure', 'simulated write failure');
        const result = await answerMovePeer(hubIdentity, hubIdentity.serverId, 'local', wire, local.participant);
        if (input.action === 'capture' && failures.has('lost_capture_answer')) throw new IntakeError('test_failure', 'lost capture acknowledgement');
        return result;
      },
      requestNode: async (_nodeId, request, options) => {
        const wire = JSON.parse(request.body.toString());
        const input = wire.body;
        intercepted.push({ input, options });
        try {
          if (failures.has(input.action)) throw new IntakeError('test_failure', 'simulated transport failure');
          if (input.action === 'stage' && failures.has('forged_import_answer')) return { status: 200, headers: {}, body: Readable.from(['{"ok":true}']) };
          const result = await answerMovePeer(islandIdentity, hubIdentity.serverId, hubIdentity.serverId, wire, remote.participant);
          if (input.action === 'stage') events.push('signed receipt');
          if (input.action === 'stage' && failures.has('lost_import_answer')) throw new IntakeError('test_failure', 'lost import acknowledgement');
          const wrongDigest = input.action === 'stage' && failures.has('wrong_digest');
          const reply = wrongDigest ? signMoveEnvelope(islandIdentity, hubIdentity.serverId, digestMoveData(input), { ...result.body, digest: '0'.repeat(64) }) : result;
          const text = JSON.stringify(reply);
          if (input.action === 'capture' && failures.has('oversize_capture')) return { status: 200, headers: {}, body: Readable.from([Buffer.alloc(MOVE_WIRE_BYTES + 1)]) };
          responses.push({ action: input.action, text });
          return { status: 200, headers: {}, body: Readable.from([text]) };
        } catch (error) {
          return { status: error.status ?? 500, headers: {}, body: Readable.from([JSON.stringify({ code: error.code, error: error.message })]) };
        }
      },
    });
    coordinators.push(coordinator);
    return { local, coordinator };
  };
  return { ...reopen(), reopen, remote, failures, intercepted, responses, message, hubIdentity, islandIdentity, events, imports };
}

const moveOut = ({ coordinator, remote }) => coordinator.move(LOCAL, REMOTE, ID, remote.directory, false);

describe('session moves', () => {
  it('refuses an empty untracked file on Windows before accessing the destination', async () => {
    const stand = await fixture();
    const directory = path.join(stand.remote.directory, 'does-not-exist');
    await expect(prepareCheckout({
      directory, branch: 'main', commit: '0'.repeat(40), patch: null,
      untracked: [{ path: '.gitkeep', content: '' }],
    }, undefined, 'win32')).rejects.toThrow('Commit the working changes before moving this session to Windows');
    expect(await fs.readdir(stand.remote.directory)).not.toContain('.gitkeep');
  });

  it('moves a patch replacing a directory with a regular file', async () => {
    const stand = await fixture(async (directory) => {
      await fs.mkdir(path.join(directory, 'foo'));
      await fs.writeFile(path.join(directory, 'foo/bar'), 'original\n');
    });
    git(stand.local.directory, ['rm', 'foo/bar']);
    await fs.writeFile(path.join(stand.local.directory, 'foo'), 'replacement\n');
    git(stand.local.directory, ['add', 'foo']);
    await moveOut(stand);
    expect(await fs.readFile(path.join(stand.remote.directory, 'foo'), 'utf8')).toBe('replacement\n');
  });

  it('restores the checkout and index after a flush error, even for directory-to-file changes', async () => {
    const stand = await fixture(async (directory) => {
      await fs.mkdir(path.join(directory, 'foo'));
      await fs.writeFile(path.join(directory, 'foo/bar'), 'original\n');
    });
    git(stand.local.directory, ['rm', 'foo/bar']);
    await fs.writeFile(path.join(stand.local.directory, 'foo'), 'replacement\n');
    git(stand.local.directory, ['add', 'foo']);
    await fs.mkdir(path.join(stand.local.directory, 'nested'));
    await fs.writeFile(path.join(stand.local.directory, 'nested/new.txt'), 'new\n');
    const realOpen = fs.open;
    const watched = path.join(stand.remote.directory, 'foo');
    const spy = vi.spyOn(fs, 'open').mockImplementation(async (file, ...args) => {
      const handle = await realOpen(file, ...args);
      if (file === watched) handle.sync = async () => { throw new Error('injected sync fault'); };
      return handle;
    });
    try {
      await expect(moveOut(stand)).rejects.toMatchObject({ code: 'import_failed' });
    } finally { spy.mockRestore(); }
    expect(git(stand.remote.directory, ['status', '--porcelain'])).toBe('');
    expect(await fs.readFile(path.join(stand.remote.directory, 'foo/bar'), 'utf8')).toBe('original\n');
    expect(await fs.readdir(stand.remote.directory)).not.toContain('nested');
    expect(stand.local.sessions.has(ID)).toBe(true);
    expect(stand.imports).toEqual([]);
  });

  it('moves a staged 5 MiB binary rename and syncs both parent directories', async () => {
    const content = crypto.randomBytes(5 * 1024 * 1024);
    const stand = await fixture(async (directory) => {
      for (const sub of ['before', 'after']) {
        await fs.mkdir(path.join(directory, sub));
        await fs.writeFile(path.join(directory, sub, 'keep.txt'), 'keep\n');
      }
      await fs.writeFile(path.join(directory, 'before/image.bin'), content);
    });
    git(stand.local.directory, ['mv', 'before/image.bin', 'after/image.bin']);
    const realOpen = fs.open;
    const directories = ['before', 'after'].map((name) => path.join(stand.remote.directory, name));
    const synced = new Set();
    const spy = vi.spyOn(fs, 'open').mockImplementation(async (file, ...args) => {
      const handle = await realOpen(file, ...args);
      if (directories.includes(file)) {
        const sync = handle.sync.bind(handle);
        handle.sync = async () => { await sync(); synced.add(file); };
      }
      return handle;
    });
    try { await moveOut(stand); } finally { spy.mockRestore(); }
    expect(synced).toEqual(new Set(directories));
    expect((await fs.readFile(path.join(stand.remote.directory, 'after/image.bin'))).equals(content)).toBe(true);
    await expect(fs.stat(path.join(stand.remote.directory, 'before/image.bin'))).rejects.toMatchObject({ code: 'ENOENT' });
    expect(git(stand.remote.directory, ['diff', '--name-status', '-M', 'HEAD']).trim()).toBe('R100\tbefore/image.bin\tafter/image.bin');
  });

  it('refuses an unresolved managed database before import and rolls back the prepared checkout', async () => {
    const stand = await fixture();
    await fs.writeFile(path.join(stand.local.directory, 'a.txt'), 'changed\n');
    await fs.writeFile(path.join(stand.local.directory, 'new.txt'), 'new\n');
    stand.failures.add('unknown_database');
    await expect(moveOut(stand)).rejects.toMatchObject({ code: 'import_failed', message: expect.stringContaining('locate its managed OpenCode database') });
    expect(stand.imports).toEqual([]);
    expect(stand.local.sessions.has(ID)).toBe(true);
    expect(git(stand.remote.directory, ['status', '--porcelain'])).toBe('');
    expect(await fs.readFile(path.join(stand.remote.directory, 'a.txt'), 'utf8')).toBe('a\n');
  });

  it('removes a branch and worktree created by an unsuccessful move', async () => {
    const stand = await fixture();
    const origin = path.join(stand.local.directory, '..', 'origin');
    git(stand.local.directory, ['switch', '-c', 'topic']);
    git(stand.local.directory, ['push', origin, 'topic']);
    git(stand.local.directory, ['fetch', 'origin']);
    const before = git(stand.remote.directory, ['worktree', 'list', '--porcelain']);
    stand.failures.add('import');
    await expect(moveOut(stand)).rejects.toMatchObject({ code: 'import_failed' });
    expect(git(stand.remote.directory, ['worktree', 'list', '--porcelain'])).toBe(before);
    expect(git(stand.remote.directory, ['branch', '--list', 'topic'])).toBe('');
  });

  it('syncs carried changes and checkpoints the imported transcript before returning a signed receipt', async () => {
    const stand = await fixture();
    await fs.writeFile(path.join(stand.local.directory, 'a.txt'), 'changed\n');
    await fs.mkdir(path.join(stand.local.directory, 'nested'));
    await fs.writeFile(path.join(stand.local.directory, 'nested/new.txt'), 'new\n');
    const realOpen = fs.open;
    const observed = [path.join(stand.remote.directory, 'nested/new.txt'), path.join(stand.remote.directory, 'a.txt'), path.join(stand.remote.directory, 'nested')];
    const spy = vi.spyOn(fs, 'open').mockImplementation(async (file, ...args) => {
      const handle = await realOpen(file, ...args);
      if (observed.includes(file)) {
        const sync = handle.sync.bind(handle);
        handle.sync = async () => { await sync(); stand.events.push(file); };
      }
      return handle;
    });
    try {
      const out = await moveOut(stand);
      expect(stand.events).toEqual([...observed, 'checkpoint', 'signed receipt', `delete:${ID}`]);
      const mainOnly = `${stand.remote.dbPath}.copy`;
      await fs.copyFile(stand.remote.dbPath, mainOnly);
      const reopened = loadLocalSqlite()(mainOnly);
      try {
        expect(reopened.all('SELECT messages FROM session_v2 WHERE id = ?', [out.sessionId]))
          .toEqual([{ messages: JSON.stringify([stand.message]) }]);
      } finally { reopened.close(); }
    } finally { spy.mockRestore(); }
  });

  it('unlocks the original when the destination loses its copy after readback and before checkpoint', async () => {
    const stand = await fixture();
    stand.failures.add('lost_before_checkpoint');
    await expect(moveOut(stand)).rejects.toMatchObject({ code: 'import_failed' });
    expect(stand.local.sessions.get(ID).messages).toEqual([stand.message]);
    expect(stand.local.journal.isMoving(ID)).toBe(false);
    expect(stand.local.journal.get(ID)).toBeNull();
    expect(stand.remote.sessions.size).toBe(0);
    expect(stand.events).toEqual([]);
  });

  it('does not resume source deletion from a legacy commit without a durable receipt', async () => {
    const stand = await fixture();
    stand.failures.add('delete');
    await expect(moveOut(stand)).rejects.toMatchObject({ code: 'session_moving' });
    const [[operation, { durable: _durable, ...job }]] = stand.local.journal.jobs();
    stand.local.journal.saveJob(operation, { ...job, verified: true });
    stand.coordinator.close();
    const restarted = stand.reopen();
    stand.failures.clear();
    await restarted.coordinator.recover();
    expect(restarted.local.sessions.has(ID)).toBe(true);
    expect(restarted.local.journal.jobs()).toHaveLength(1);
  });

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
    expect(stand.intercepted.find(({ input }) => input.action === 'prepare').input).toMatchObject({ sealed: expect.any(String) });
    const outbound = JSON.stringify(stand.intercepted);
    expect(outbound).not.toContain('changed');
    expect(outbound).not.toContain('private-inline-attachment');
    expect(outbound).not.toContain(Buffer.from('new\n').toString('base64'));

    const back = await stand.coordinator.move(REMOTE, LOCAL, out.sessionId, stand.local.directory, false);
    expect(stand.remote.sessions.size).toBe(0);
    expect(stand.local.journal.isMoving(back.sessionId)).toBe(false);
    expect(stand.local.journal.get(out.sessionId)).toMatchObject({ sessionId: back.sessionId, key: stand.local.directory });
    expect(stand.remote.journal.get(out.sessionId)).toMatchObject({ sessionId: back.sessionId, machine: 'Laptop', key: null });
    expect(stand.local.sessions.get(back.sessionId)).toMatchObject({ messages: [stand.message], info: { metadata: { openchamber: { work: { state: 'open' } } } } });
    expect(stand.intercepted.find(({ input }) => input.action === 'capture').options).toBeUndefined();
    const capture = stand.responses.find(({ action }) => action === 'capture').text;
    expect(capture).not.toContain('private-inline-attachment');
    expect(capture).not.toContain('changed');
    expect(capture).not.toContain(Buffer.from('new\n').toString('base64'));
  });

  it.each(['forged_import_answer', 'wrong_digest'])('keeps the source when the receipt is refused: %s', async (failure) => {
    const stand = await fixture();
    stand.failures.add(failure);
    await expect(moveOut(stand)).rejects.toMatchObject({ code: 'move_proof_invalid' });
    expect(stand.local.sessions.has(ID)).toBe(true);
    expect(stand.local.journal.isMoving(ID)).toBe(false);
    expect(stand.remote.sessions.size).toBe(0);
  });

  it('refuses to seal a capture to a key that does not belong to the authenticated hub', async () => {
    const stand = await fixture();
    const wire = signMoveEnvelope(stand.hubIdentity, stand.islandIdentity.serverId, 'request', {
      action: 'capture', operation: crypto.randomUUID(), sessionId: ID, push: false,
      hubProof: JSON.stringify(machineFileKeyProof(stand.islandIdentity)),
    });
    await expect(answerMovePeer(stand.islandIdentity, stand.hubIdentity.serverId, stand.hubIdentity.serverId, wire, stand.remote.participant))
      .rejects.toMatchObject({ code: 'move_proof_invalid' });
  });

  it('refuses a session awaiting a shared-page answer without staging or deleting anything', async () => {
    const stand = await fixture();
    stand.failures.add('waiting');
    await expect(moveOut(stand)).rejects.toMatchObject({
      code: 'session_waiting_shared_page',
      message: 'This session is waiting for an answer to a shared page. Move it after the answer arrives.',
    });
    expect(stand.local.sessions.has(ID)).toBe(true);
    expect(stand.intercepted).toHaveLength(0);
  });

  it('returns exactly 8 MiB of new files plus history in a sealed capture beyond the ordinary read limit', async () => {
    const stand = await fixture();
    const out = await moveOut(stand);
    for (let index = 0; index < 8; index++) {
      await fs.writeFile(path.join(stand.remote.directory, `${index}.txt`), Buffer.alloc(1024 * 1024, index + 1));
    }
    stand.remote.sessions.get(out.sessionId).messages.push({ id: 'msg_large', text: 'history'.repeat(163840) });
    const back = await stand.coordinator.move(REMOTE, LOCAL, out.sessionId, stand.local.directory, false);
    expect(stand.responses.find(({ action }) => action === 'capture').text.length).toBeGreaterThan(8 * 1024 * 1024);
    expect(stand.local.sessions.get(back.sessionId).messages[1].text).toHaveLength(7 * 163840);
    const copied = await fs.readFile(path.join(stand.local.directory, '7.txt'));
    expect(copied.equals(Buffer.alloc(1024 * 1024, 8))).toBe(true);
  }, 20_000);

  it('refuses a capture over the dedicated wire limit and releases the source', async () => {
    const stand = await fixture();
    const out = await moveOut(stand);
    stand.failures.add('oversize_capture');
    await expect(stand.coordinator.move(REMOTE, LOCAL, out.sessionId, stand.local.directory, false)).rejects.toMatchObject({ code: 'node_answer_too_large' });
    expect(stand.remote.sessions.has(out.sessionId)).toBe(true);
    expect(stand.remote.journal.isMoving(out.sessionId)).toBe(false);
    expect(stand.local.sessions.size).toBe(0);
  });

  it('does not delete or unlock a source if syncing the commit journal directory fails', async () => {
    const stand = await fixture();
    const realSync = syncFs.fsyncSync;
    const sync = vi.spyOn(syncFs, 'fsyncSync').mockImplementation((fd) => {
      const stat = syncFs.fstatSync(fd);
      const hubDirectory = path.join(stand.local.directory, '..', 'data-laptop', 'machine-work');
      if (stat.isDirectory() && stat.ino === syncFs.statSync(hubDirectory, { throwIfNoEntry: false })?.ino) {
        const job = stand.local.journal.jobs()[0];
        if (job?.[1].phase === 'staging' && stand.remote.sessions.size === 1) throw new Error('simulated directory flush failure');
      }
      realSync(fd);
    });
    try {
      await expect(moveOut(stand)).rejects.toMatchObject({ code: 'move_journal_unavailable' });
      expect(stand.local.sessions.has(ID)).toBe(true);
      expect(stand.local.journal.isMoving(ID)).toBe(true);
    } finally {
      sync.mockRestore();
    }
    stand.coordinator.close();
    const restarted = stand.reopen();
    await restarted.coordinator.recover();
    expect(restarted.local.sessions.size).toBe(0);
    expect(stand.remote.journal.isMoving(restarted.local.journal.get(ID).sessionId)).toBe(false);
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
    await fs.writeFile(path.join(stand.local.directory, 'a.txt'), 'changed\n');
    await fs.writeFile(path.join(stand.local.directory, 'new.txt'), 'new\n');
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
    expect(git(stand.remote.directory, ['status', '--porcelain'])).toBe('');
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
