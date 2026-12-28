import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import syncFs from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';

import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createMachineFileSeal, machineFileKeyProof, openMachineFilePayload } from '../node-self/file-seal.js';
import { NODE_SESSION_MOVE_WORKTREE_CAPABILITY } from '../node-self/status.js';
import { loadLocalSqlite } from '../opencode/local-sqlite.js';
import { exportPublicKeyJwk, generateEcdhKeyPair } from '../relay/e2ee.js';
import { deriveServerId } from '../relay/signing-key.js';
import { IntakeError, prepareCheckout, restoreMoveCheckout } from './intake.js';
import { createMoveCoordinator } from './move-coordinator.js';
import { answerMovePeer, createMoveParticipant } from './move-participant.js';
import { createMovedSessions } from './moved-sessions.js';
import { rewriteExport } from './move-session.js';
import { digestMoveData, MOVE_WIRE_BYTES, signMoveEnvelope } from './move-security.js';
import { createOpenCodeMoveAccess } from './opencode-move.js';
import { createMachineWork } from './server.js';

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
  await fs.writeFile(transport, `#!/bin/sh\ncase "$*" in *receive-pack*) exec git receive-pack '${origin}' ;; *) exec git upload-pack '${origin}' ;; esac\n`, { mode: 0o700 });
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
  const rereadProjects = [];
  let capabilities = [NODE_SESSION_MOVE_WORKTREE_CAPABILITY];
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
        if (route.startsWith('/api/session?')) {
          const query = new URLSearchParams(route.slice(route.indexOf('?') + 1));
          const records = [...sessions.values()].map(({ info: record }) => record);
          if (query.has('parentID')) return answer(200, { data: records.filter((record) => record.parentID === query.get('parentID')) });
          const archived = query.get('archived') === 'true';
          return answer(200, { data: records.filter((record) => Boolean(record.time?.archived) === archived) });
        }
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
      targetCapabilities: async () => capabilities,
      rereadNodeProjects: (nodeId) => { rereadProjects.push(nodeId); },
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
  return {
    ...reopen(), reopen, remote, failures, intercepted, responses, message, hubIdentity, islandIdentity, events, imports, rereadProjects,
    setCapabilities: (next) => { capabilities = next; },
  };
}

const moveOut = ({ coordinator, remote }, destination) => coordinator.move(LOCAL, REMOTE, ID, remote.directory, false, destination);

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

  it('moves into a fresh worktree when the target checkout holds the branch with unrelated edits', async () => {
    const stand = await fixture(async (directory) => {
      await fs.writeFile(path.join(directory, 'rename-me.txt'), 'moved-body\n');
    });
    // Advance source commit and push to origin while leaving target behind with unrelated dirty edits.
    await fs.writeFile(path.join(stand.local.directory, 'a.txt'), 'committed-on-source\n');
    git(stand.local.directory, ['commit', '-am', 'source advance']);
    const origin = path.join(stand.local.directory, '..', 'origin');
    git(stand.local.directory, ['push', '-q', origin, 'main']);
    git(stand.local.directory, ['fetch', '-q', 'origin']);
    const sourceCommit = git(stand.local.directory, ['rev-parse', 'HEAD']).trim();

    // Uncommitted edits on source: tracked edit, staged rename, executable untracked file.
    await fs.writeFile(path.join(stand.local.directory, 'a.txt'), 'source-dirty\n');
    git(stand.local.directory, ['mv', 'rename-me.txt', 'renamed.txt']);
    await fs.writeFile(path.join(stand.local.directory, 'run.sh'), '#!/bin/sh\necho hi\n', { mode: 0o755 });

    // Unrelated dirty edits on target checkout (must remain byte-for-byte untouched).
    const targetHeadBefore = git(stand.remote.directory, ['rev-parse', 'HEAD']).trim();
    await fs.writeFile(path.join(stand.remote.directory, 'a.txt'), 'target-unrelated-edit\n');
    await fs.writeFile(path.join(stand.remote.directory, 'target-only.txt'), 'keep-me\n');
    const targetStatusBefore = git(stand.remote.directory, ['status', '--porcelain']);

    const plan = await stand.coordinator.plan(LOCAL, REMOTE, ID);
    expect(plan.worktreeSupported).toBe(true);
    expect(plan.checkouts).toEqual([expect.objectContaining({
      directory: stand.remote.directory,
      holder: { directory: stand.remote.directory.replace(/\\/g, '/'), dirty: true, headMatchesCommit: false, diverged: false },
      branchDiverged: false,
    })]);

    // Existing checkout still refuses without touching target or source.
    await expect(moveOut(stand, 'existing')).rejects.toMatchObject({ code: 'checkout_dirty' });
    expect(stand.local.sessions.has(ID)).toBe(true);
    expect(git(stand.remote.directory, ['status', '--porcelain'])).toBe(targetStatusBefore);

    // Fresh worktree succeeds, leaves dirty holder untouched, and triggers a project reread.
    const out = await moveOut(stand, 'worktree');
    expect(out.directory).not.toBe(stand.remote.directory);
    expect(stand.local.sessions.size).toBe(0);
    expect(stand.rereadProjects).toContain(NODE);
    expect(git(out.directory, ['rev-parse', 'HEAD']).trim()).toBe(sourceCommit);
    const createdBranch = git(out.directory, ['symbolic-ref', '--short', 'HEAD']).trim();
    expect(createdBranch).toBe(`main-moved-${sourceCommit.slice(0, 8)}`);
    expect(() => git(out.directory, ['config', '--get', `branch.${createdBranch}.remote`])).toThrow();
    expect(await fs.readFile(path.join(out.directory, 'a.txt'), 'utf8')).toBe('source-dirty\n');
    expect(await fs.readFile(path.join(out.directory, 'renamed.txt'), 'utf8')).toBe('moved-body\n');
    expect(await fs.readFile(path.join(out.directory, 'run.sh'), 'utf8')).toBe('#!/bin/sh\necho hi\n');
    expect((await fs.stat(path.join(out.directory, 'run.sh'))).mode & 0o777).toBe(0o755);

    // Dirty target holder is completely untouched.
    expect(git(stand.remote.directory, ['rev-parse', 'HEAD']).trim()).toBe(targetHeadBefore);
    expect(git(stand.remote.directory, ['status', '--porcelain'])).toBe(targetStatusBefore);
    expect(await fs.readFile(path.join(stand.remote.directory, 'a.txt'), 'utf8')).toBe('target-unrelated-edit\n');
    expect(await fs.readFile(path.join(stand.remote.directory, 'target-only.txt'), 'utf8')).toBe('keep-me\n');
  });

  it('isolates a clean source move into a fresh worktree when the target holder is dirty at the same commit', async () => {
    const stand = await fixture();
    await fs.writeFile(path.join(stand.remote.directory, 'a.txt'), 'target-dirty-same-commit\n');
    const plan = await stand.coordinator.plan(LOCAL, REMOTE, ID);
    expect(plan.checkouts[0].holder).toEqual({
      directory: stand.remote.directory.replace(/\\/g, '/'),
      dirty: true,
      headMatchesCommit: true,
      diverged: false,
    });
    const out = await moveOut(stand, 'worktree');
    expect(out.directory).not.toBe(stand.remote.directory);
    expect(git(out.directory, ['status', '--porcelain'])).toBe('');
    expect(await fs.readFile(path.join(stand.remote.directory, 'a.txt'), 'utf8')).toBe('target-dirty-same-commit\n');
  });

  it('moves into a fresh worktree when the target branch has diverged without moving that branch', async () => {
    const stand = await fixture();
    const origin = path.join(stand.local.directory, '..', 'origin');
    await fs.writeFile(path.join(stand.local.directory, 'a.txt'), 'source-side\n');
    git(stand.local.directory, ['commit', '-am', 'source commit']);
    git(stand.local.directory, ['push', '-q', origin, 'main']);
    git(stand.local.directory, ['fetch', '-q', 'origin']);
    const sourceCommit = git(stand.local.directory, ['rev-parse', 'HEAD']).trim();

    // Diverge target's local main and fetch sourceCommit so target can detect divergence during plan.
    await fs.writeFile(path.join(stand.remote.directory, 'a.txt'), 'remote-side\n');
    git(stand.remote.directory, ['commit', '-am', 'remote diverged']);
    const divergedHead = git(stand.remote.directory, ['rev-parse', 'HEAD']).trim();
    git(stand.remote.directory, ['fetch', '-q', 'origin']);

    const plan = await stand.coordinator.plan(LOCAL, REMOTE, ID);
    expect(plan.checkouts[0].holder).toMatchObject({ diverged: true, headMatchesCommit: false });
    await expect(moveOut(stand, 'existing')).rejects.toMatchObject({ code: 'branch_diverged' });

    const out = await moveOut(stand, 'worktree');
    expect(out.directory).not.toBe(stand.remote.directory);
    expect(git(out.directory, ['rev-parse', 'HEAD']).trim()).toBe(sourceCommit);
    expect(git(stand.remote.directory, ['rev-parse', 'HEAD']).trim()).toBe(divergedHead);
  });

  it('allocates distinct derived branches on repeated moves from the same branch and avoids prefix ref clashes', async () => {
    const stand = await fixture();
    const origin = path.join(stand.local.directory, '..', 'origin');
    git(stand.local.directory, ['switch', '-c', 'feat/login']);
    git(stand.local.directory, ['push', '-q', origin, 'feat/login']);
    git(stand.local.directory, ['fetch', '-q', 'origin']);
    const commit = git(stand.local.directory, ['rev-parse', 'HEAD']).trim();

    // Create a leaf branch named `feat` on target so `feat/login-moved-...` cannot exist under refs/heads/feat.
    git(stand.remote.directory, ['branch', 'feat']);
    const clashPlan = await stand.coordinator.plan(LOCAL, REMOTE, ID);
    expect(clashPlan.checkouts[0]).toMatchObject({ holder: null, branchDiverged: false, branchClash: true });
    // Also hold `main` on target and switch source back later, first test prefix clash via prepareCheckout.
    const first = await prepareCheckout({
      directory: stand.remote.directory,
      branch: 'feat/login',
      commit,
      patch: null,
      untracked: [],
      destination: 'worktree',
    });
    const firstBranch = git(first.directory, ['symbolic-ref', '--short', 'HEAD']).trim();
    expect(firstBranch).toBe(`feat-login-moved-${commit.slice(0, 8)}`);

    // Move again on the same commit while target holds `main`: should allocate main-moved-<sha> and then -2.
    const second = await prepareCheckout({
      directory: stand.remote.directory,
      branch: 'main',
      commit,
      patch: null,
      untracked: [],
      destination: 'worktree',
    });
    const third = await prepareCheckout({
      directory: stand.remote.directory,
      branch: 'main',
      commit,
      patch: null,
      untracked: [],
      destination: 'worktree',
    });
    expect(git(second.directory, ['symbolic-ref', '--short', 'HEAD']).trim()).toBe(`main-moved-${commit.slice(0, 8)}`);
    expect(git(third.directory, ['symbolic-ref', '--short', 'HEAD']).trim()).toBe(`main-moved-${commit.slice(0, 8)}-2`);

    // Two detached-HEAD moves on the same commit also get distinct branches.
    const detachedOne = await prepareCheckout({ directory: stand.remote.directory, branch: null, commit, patch: null, untracked: [] });
    const detachedTwo = await prepareCheckout({ directory: stand.remote.directory, branch: null, commit, patch: null, untracked: [] });
    expect(git(detachedOne.directory, ['symbolic-ref', '--short', 'HEAD']).trim()).toBe(`moved-${commit.slice(0, 8)}`);
    expect(git(detachedTwo.directory, ['symbolic-ref', '--short', 'HEAD']).trim()).toBe(`moved-${commit.slice(0, 8)}-2`);

    // Source branch starting with `heads/` held on target normalizes to the exact branch createWorktree creates and rolls back cleanly.
    git(stand.remote.directory, ['switch', '-c', 'heads/topic']);
    let headsRollback;
    const headsWorktree = await prepareCheckout({
      directory: stand.remote.directory,
      branch: 'heads/topic',
      commit,
      patch: null,
      untracked: [],
      destination: 'worktree',
    }, (next) => { headsRollback = next; });
    const headsBranch = git(headsWorktree.directory, ['symbolic-ref', '--short', 'HEAD']).trim();
    expect(headsBranch).toBe(`topic-moved-${commit.slice(0, 8)}`);
    expect(headsRollback.createdBranch).toBe(headsBranch);
    await restoreMoveCheckout(headsRollback);
    expect(git(stand.remote.directory, ['branch', '--list', headsBranch]).trim()).toBe('');
  });

  it('rolls back a fresh worktree and its derived branch without touching the dirty holder, including after partial worktree removal', async () => {
    const stand = await fixture();
    await fs.writeFile(path.join(stand.local.directory, 'a.txt'), 'source-change\n');
    await fs.writeFile(path.join(stand.local.directory, 'new.txt'), 'source-new\n');
    await fs.writeFile(path.join(stand.remote.directory, 'a.txt'), 'target-keep\n');
    await fs.writeFile(path.join(stand.remote.directory, 'target-only.txt'), 'keep\n');
    const worktreesBefore = git(stand.remote.directory, ['worktree', 'list', '--porcelain']);
    const branchesBefore = git(stand.remote.directory, ['branch', '--list']);
    const statusBefore = git(stand.remote.directory, ['status', '--porcelain']);

    stand.failures.add('import');
    await expect(moveOut(stand, 'worktree')).rejects.toMatchObject({ code: 'import_failed' });
    expect(stand.local.sessions.has(ID)).toBe(true);
    expect(stand.local.journal.isMoving(ID)).toBe(false);
    expect(git(stand.remote.directory, ['worktree', 'list', '--porcelain'])).toBe(worktreesBefore);
    expect(git(stand.remote.directory, ['branch', '--list'])).toBe(branchesBefore);
    expect(git(stand.remote.directory, ['status', '--porcelain'])).toBe(statusBefore);
    expect(await fs.readFile(path.join(stand.remote.directory, 'a.txt'), 'utf8')).toBe('target-keep\n');

    // Simulate a crash after `git worktree remove` succeeded but before `git branch -D` ran.
    const commit = git(stand.local.directory, ['rev-parse', 'HEAD']).trim();
    let savedRollback;
    const prepared = await prepareCheckout({
      directory: stand.remote.directory,
      branch: 'main',
      commit,
      patch: null,
      untracked: [],
      destination: 'worktree',
    }, (next) => { savedRollback = next; });
    expect(savedRollback).toMatchObject({ kind: 'worktree', directory: prepared.directory, createdBranch: `main-moved-${commit.slice(0, 8)}` });
    git(stand.remote.directory, ['worktree', 'remove', '--force', prepared.directory]);
    expect(git(stand.remote.directory, ['branch', '--list', savedRollback.createdBranch]).trim()).toBe(savedRollback.createdBranch);
    await restoreMoveCheckout(savedRollback);
    expect(git(stand.remote.directory, ['branch', '--list', savedRollback.createdBranch]).trim()).toBe('');
  });

  it.each([
    ['advanced', false], ['advanced', true], ['remote default', false], ['remote default', true], ['checked out elsewhere', true],
  ])('keeps a created branch on rollback when it is %s (worktree already gone: %s)', async (reason, worktreeGone) => {
    const stand = await fixture();
    const project = stand.remote.directory;
    const commit = git(project, ['rev-parse', 'HEAD']).trim();
    if (reason === 'remote default') {
      git(project, ['switch', '-q', '-c', 'other']);
      git(project, ['branch', '-D', 'main']);
    }
    let rollback;
    const prepared = await prepareCheckout({
      directory: project, branch: 'main', commit, patch: null, untracked: [],
      destination: reason === 'remote default' ? 'existing' : 'worktree',
    }, (next) => { rollback = next; });
    expect(rollback).toMatchObject({ createdTip: commit });
    if (reason === 'advanced') {
      await fs.writeFile(path.join(prepared.directory, 'a.txt'), 'committed there\n');
      git(prepared.directory, ['commit', '-qam', 'work made during the move']);
    }
    const tip = git(prepared.directory, ['rev-parse', 'HEAD']).trim();
    if (worktreeGone) git(project, ['worktree', 'remove', '--force', prepared.directory]);
    if (reason === 'checked out elsewhere') git(project, ['worktree', 'add', '-q', path.join(project, '..', 'elsewhere'), rollback.createdBranch]);
    await restoreMoveCheckout(rollback);
    expect(git(project, ['rev-parse', `refs/heads/${rollback.createdBranch}`]).trim()).toBe(tip);
    expect(git(project, ['worktree', 'list'])).not.toContain(prepared.directory);
  });

  it('puts the created branch back when another checkout opens it while rollback deletes it', async () => {
    const stand = await fixture();
    const project = stand.remote.directory;
    const commit = git(project, ['rev-parse', 'HEAD']).trim();
    let rollback;
    await prepareCheckout({ directory: project, branch: 'main', commit, patch: null, untracked: [], destination: 'worktree' }, (next) => { rollback = next; });
    const elsewhere = path.join(project, '..', 'elsewhere');
    const ref = `refs/heads/${rollback.createdBranch}`;
    git(project, ['worktree', 'add', '-q', '--detach', elsewhere, commit]);
    const elsewhereHead = git(elsewhere, ['rev-parse', '--path-format=absolute', '--git-path', 'HEAD']).trim();
    // Git runs this hook after rollback has checked for holders and before the deletion lands.
    // Attaching HEAD by hand stands in for a `git switch` there, which cannot run under the hook's ref locks.
    await fs.writeFile(path.join(project, '.git/hooks/reference-transaction'), `#!/bin/sh
[ "$1" = prepared ] || exit 0
grep -q ' 0\\{40\\} ${ref}$' || exit 0
echo 'ref: ${ref}' > '${elsewhereHead}'
`, { mode: 0o755 });
    await restoreMoveCheckout(rollback);
    expect(git(elsewhere, ['symbolic-ref', 'HEAD']).trim()).toBe(ref);
    expect(git(elsewhere, ['rev-parse', 'HEAD']).trim()).toBe(commit);
    expect(git(elsewhere, ['status', '--porcelain'])).toBe('');

    // A crash between the deletion and the second look leaves the checkout without its branch.
    await fs.rm(path.join(project, '.git/hooks/reference-transaction'));
    git(project, ['update-ref', '-d', ref]);
    await restoreMoveCheckout(rollback);
    expect(git(elsewhere, ['rev-parse', 'HEAD']).trim()).toBe(commit);
  });

  it('names a branch clash that appears after the move was planned', async () => {
    const stand = await fixture();
    git(stand.local.directory, ['switch', '-q', '-c', 'feat/login']);
    const record = stand.intercepted.push.bind(stand.intercepted);
    stand.intercepted.push = (entry) => {
      if (entry.input.action === 'prepare') git(stand.remote.directory, ['branch', 'feat']);
      return record(entry);
    };
    await expect(moveOut(stand, 'existing')).rejects.toMatchObject({ code: 'branch_name_conflict' });
    expect(stand.local.journal.isMoving(ID)).toBe(false);
  });

  it.each([
    ['dirty at another commit', 'checkout_dirty'], ['diverged', 'branch_diverged'], ['blocked by a branch name', 'branch_name_conflict'],
  ])('refuses an existing checkout that became %s after the plan without pushing', async (change, code) => {
    const stand = await fixture();
    const origin = path.join(stand.local.directory, '..', 'origin');
    if (change === 'blocked by a branch name') git(stand.local.directory, ['switch', '-q', '-c', 'feat/login']);
    await fs.writeFile(path.join(stand.local.directory, 'a.txt'), 'unpushed\n');
    git(stand.local.directory, ['commit', '-qam', 'unpushed']);
    const plan = await stand.coordinator.plan(LOCAL, REMOTE, ID);
    expect(plan).toMatchObject({ needsPush: true, checkouts: [{ branchDiverged: false, branchClash: false }] });

    await fs.writeFile(path.join(stand.remote.directory, 'a.txt'), 'target\n');
    if (change === 'diverged') {
      git(stand.remote.directory, ['commit', '-qam', 'target commit']);
      git(stand.remote.directory, ['fetch', '-q', stand.local.directory, 'main']);
    }
    if (change === 'blocked by a branch name') git(stand.remote.directory, ['branch', 'feat']);
    const refsBefore = git(origin, ['for-each-ref']);
    await expect(stand.coordinator.move(LOCAL, REMOTE, ID, stand.remote.directory, true, 'existing')).rejects.toMatchObject({ code });
    expect(git(origin, ['for-each-ref'])).toBe(refsBefore);
    expect(await fs.readFile(path.join(stand.remote.directory, 'a.txt'), 'utf8')).toBe('target\n');
    expect(stand.local.journal.isMoving(ID)).toBe(false);
  });

  it('moves a session without edits into a dirty existing checkout at the same commit', async () => {
    const stand = await fixture();
    await fs.writeFile(path.join(stand.remote.directory, 'a.txt'), 'target\n');
    const out = await moveOut(stand, 'existing');
    expect(out.directory).toBe(stand.remote.directory);
    expect(await fs.readFile(path.join(stand.remote.directory, 'a.txt'), 'utf8')).toBe('target\n');
  });

  it('keeps a new worktree isolated when the branch is no longer checked out at prepare time', async () => {
    const stand = await fixture();
    const branchHead = git(stand.remote.directory, ['rev-parse', 'main']).trim();
    await fs.writeFile(path.join(stand.local.directory, 'a.txt'), 'ahead\n');
    git(stand.local.directory, ['commit', '-qam', 'ahead']);
    const commit = git(stand.local.directory, ['rev-parse', 'HEAD']).trim();
    const plan = await stand.coordinator.plan(LOCAL, REMOTE, ID);
    expect(plan.checkouts[0].holder).not.toBeNull();
    git(stand.remote.directory, ['switch', '-q', '-c', 'other']);
    const out = await stand.coordinator.move(LOCAL, REMOTE, ID, stand.remote.directory, true, 'worktree');
    expect(git(out.directory, ['symbolic-ref', '--short', 'HEAD']).trim()).toBe(`main-moved-${commit.slice(0, 8)}`);
    expect(git(out.directory, ['rev-parse', 'HEAD']).trim()).toBe(commit);
    expect(git(stand.remote.directory, ['rev-parse', 'main']).trim()).toBe(branchHead);
  });

  it('keeps prepare idempotent when the hub retries a fresh-worktree prepare with the same operation', async () => {
    const stand = await fixture();
    const commit = git(stand.local.directory, ['rev-parse', 'HEAD']).trim();
    const operation = crypto.randomUUID();
    const copyId = 'ses_00000000copyretry';
    const seal = await createMachineFileSeal(stand.islandIdentity.serverId, stand.islandIdentity.hostEncPubJwk);
    const sealed = await seal({
      identity: 'example.invalid/team/app',
      checkout: { directory: stand.remote.directory, branch: 'main', commit, patch: null, untracked: [], destination: 'worktree' },
    }, `session-move-v2:prepare:${operation}`);
    const wire = signMoveEnvelope(stand.hubIdentity, stand.islandIdentity.serverId, 'request', {
      action: 'prepare', operation, sessionId: copyId, ...sealed,
    });
    const first = await answerMovePeer(stand.islandIdentity, stand.hubIdentity.serverId, stand.hubIdentity.serverId, wire, stand.remote.participant);
    const second = await answerMovePeer(stand.islandIdentity, stand.hubIdentity.serverId, stand.hubIdentity.serverId, wire, stand.remote.participant);
    expect(second.body).toEqual(first.body);
    expect(git(stand.remote.directory, ['branch', '--list', `main-moved-${commit.slice(0, 8)}*`]).trim().split('\n').filter(Boolean)).toHaveLength(1);
  });

  it('keeps existing-checkout moves working against an older target and refuses destination=worktree before capture or push', async () => {
    const stand = await fixture();
    stand.setCapabilities(['node.hub.v1']);
    await fs.writeFile(path.join(stand.local.directory, 'a.txt'), 'unpushed-commit\n');
    git(stand.local.directory, ['commit', '-am', 'unpushed']);

    const plan = await stand.coordinator.plan(LOCAL, REMOTE, ID);
    expect(plan.worktreeSupported).toBe(false);
    expect(plan.needsPush).toBe(true);
    expect(stand.intercepted.map(({ input }) => input.action)).toEqual(['projects']);

    const origin = path.join(stand.local.directory, '..', 'origin');
    const originBefore = git(origin, ['rev-parse', 'refs/heads/main']).trim();
    await expect(stand.coordinator.move(LOCAL, REMOTE, ID, stand.remote.directory, true, 'worktree')).rejects.toMatchObject({
      code: 'needs_update',
      status: 409,
    });
    expect(git(origin, ['rev-parse', 'refs/heads/main']).trim()).toBe(originBefore);
    expect(stand.intercepted.some(({ input }) => input.action === 'prepare')).toBe(false);
    expect(stand.local.sessions.has(ID)).toBe(true);

    // Existing checkout still works against the unupgraded target on v3.
    const moved = await stand.coordinator.move(LOCAL, REMOTE, ID, stand.remote.directory, true, 'existing');
    expect(moved.directory).toBe(stand.remote.directory.replace(/\\/g, '/'));
    expect(stand.local.sessions.size).toBe(0);
  });

  it('reports 502 machine_unreachable instead of downgrading or returning needs_update when target status cannot be confirmed', async () => {
    const stand = await fixture();
    stand.setCapabilities(null);
    await expect(stand.coordinator.plan(LOCAL, REMOTE, ID)).rejects.toMatchObject({ code: 'machine_unreachable', status: 502 });
    await expect(stand.coordinator.move(LOCAL, REMOTE, ID, stand.remote.directory, false, 'worktree')).rejects.toMatchObject({ code: 'machine_unreachable', status: 502 });
  });

  it('refuses carried edits on Windows before creating a fresh worktree', async () => {
    const stand = await fixture();
    const commit = git(stand.local.directory, ['rev-parse', 'HEAD']).trim();
    const worktreesBefore = git(stand.remote.directory, ['worktree', 'list', '--porcelain']);
    await expect(prepareCheckout({
      directory: stand.remote.directory,
      branch: 'main',
      commit,
      patch: Buffer.from('diff --git a/a.txt b/a.txt\n').toString('base64'),
      untracked: [],
      destination: 'worktree',
    }, undefined, 'win32')).rejects.toThrow('Commit the working changes before moving this session to Windows');
    expect(git(stand.remote.directory, ['worktree', 'list', '--porcelain'])).toBe(worktreesBefore);
  });

  it.each([
    ['a delegated child linked only through metadata', { metadata: { openchamber: { kind: 'operator-child', parentID: ID } } }],
    ['an archived delegated child linked only through metadata', { metadata: { openchamber: { kind: 'operator-child', parentID: ID } }, time: { archived: 1 } }],
    ['a native OpenCode child', { parentID: ID }],
  ])('refuses to move a Lead that has %s', async (_name, child) => {
    const stand = await fixture();
    stand.local.sessions.set('ses_child', {
      info: { id: 'ses_child', title: 'Child', location: { directory: stand.local.directory }, ...child },
      messages: [],
    });
    await expect(moveOut(stand)).rejects.toMatchObject({ code: 'child_session' });
    expect(stand.local.sessions.has(ID)).toBe(true);
    expect(stand.local.sessions.has('ses_child')).toBe(true);
    expect(stand.remote.sessions.size).toBe(0);
  });

  it('enforces enterprise policy and validates destination on the hub move HTTP route', async () => {
    const stand = await fixture();
    const dataDir = path.join(stand.local.directory, '..', 'hub-route-data');
    let liveStatus = null;
    const demandNodeStatus = vi.fn(async () => ({ capabilities: [NODE_SESSION_MOVE_WORKTREE_CAPABILITY] }));
    const work = createMachineWork({
      dataDir,
      requestNode: async (_id, req) => {
        const wire = JSON.parse(req.body.toString());
        const reply = await answerMovePeer(stand.islandIdentity, stand.hubIdentity.serverId, stand.hubIdentity.serverId, wire, stand.remote.participant);
        return { status: 200, headers: {}, body: Readable.from([JSON.stringify(reply)]) };
      },
      prepareMachineFileSeal: async () => createMachineFileSeal(stand.islandIdentity.serverId, stand.islandIdentity.hostEncPubJwk),
      isKnownNode: async (id) => id === NODE,
      knownNodes: async () => [{ id: NODE, name: 'Island', serverId: stand.islandIdentity.serverId }],
      liveOfNode: () => ({ reach: 'online', status: liveStatus }),
      demandNodeStatus,
      validateDirectory: async (directory) => directory,
      sessions: {
        openCode: async (method, route) => {
          if (route.startsWith('/api/session?')) return { status: 200, body: { data: [stand.local.sessions.get(ID).info] } };
          if (route.endsWith('/export')) return { status: 200, body: { data: stand.local.sessions.get(ID) } };
          return { status: 404, body: null };
        },
        assertIdle: async () => undefined,
        prepareImportDurability: async () => () => undefined,
        machine: async () => ({ serverId: stand.hubIdentity.serverId, label: 'Laptop' }),
        readProjects: async () => [{ path: stand.local.directory }],
        getRelayIdentity: async () => stand.hubIdentity,
        openMachineFilePayload: (value, purpose) => openMachineFilePayload(stand.hubIdentity, value, purpose),
      },
      accountKeys: () => null,
      accountEmail: () => null,
      logger: { warn: () => {}, info: () => {} },
    });
    const app = express();
    work.registerRoutes(app, express);
    try {
      const route = `/api/openchamber/nodes/${NODE}/sessions/${ID}/move`;
      // Probe confirmed capability when live status is absent yet.
      const planned = await request(app).get(route).expect(200);
      expect(demandNodeStatus).toHaveBeenCalledTimes(1);
      expect(planned.body.worktreeSupported).toBe(true);

      // Invalid destination value fails validation with 400.
      await request(app).post(route).send({ projectDirectory: stand.remote.directory, push: false, destination: 'clone' }).expect(400);

      // Enterprise mode refuses both plan and destination=worktree move.
      vi.stubEnv('OPENCHAMBER_ENTERPRISE_MODE', '1');
      try {
        await request(app).get(route).expect(403);
        const blocked = await request(app).post(route).send({ projectDirectory: stand.remote.directory, push: false, destination: 'worktree' }).expect(403);
        expect(blocked.body.code).toBe('enterprise_mode');
      } finally {
        vi.unstubAllEnvs();
      }
      liveStatus = { capabilities: ['node.hub.v1'] };
      const oldPlanned = await request(app).get(route).expect(200);
      expect(oldPlanned.body.worktreeSupported).toBe(false);

      // If demandNodeStatus times out while reading projects after probeOnce already populated live status, re-read live status.
      liveStatus = null;
      demandNodeStatus.mockImplementationOnce(async () => {
        liveStatus = { capabilities: [NODE_SESSION_MOVE_WORKTREE_CAPABILITY] };
        return null;
      });
      const lateStatusPlanned = await request(app).get(route).expect(200);
      expect(lateStatusPlanned.body.worktreeSupported).toBe(true);
    } finally {
      work.close();
    }
  });
});

describe('rewriteExport: file addresses', () => {
  it.each([
    ['a space', 'file:///old/my%20file.txt', 'file:///new/my%20file.txt'],
    ['# and ? in the name', 'file:///old/a%23b%3Fc.txt', 'file:///new/a%23b%3Fc.txt'],
    ['a range after the path', 'file:///old/a.txt?start=3&end=9', 'file:///new/a.txt?start=3&end=9'],
    ['a bare percent sign', 'file:///old/100%.txt', 'file:///new/100%.txt'],
    ['a file elsewhere', 'file:///other/100%.txt', 'file:///other/100%.txt'],
  ])('keeps %s', (_name, uri, expected) => {
    const { messages } = rewriteExport({ info: { id: ID }, messages: [{ id: 'msg_a', text: uri }] }, [['/old', '/new']], 'ses_copy', {});
    expect(messages[0].text).toBe(expected);
  });
});

describe('rewriteExport: the waiting sign', () => {
  const sign = { forMessageID: 'msg_a1', at: 10, waits_reader: true };
  const movedSign = (time) => rewriteExport(
    { info: { id: ID, time, metadata: { openchamber: { turnSigns: sign } } }, messages: [] },
    [], 'ses_copy', {},
  ).info.metadata.openchamber.turnSigns;

  it.each([
    ['a later turn start', { idle: 9, busy: 11 }, undefined],
    ['a later turn end', { idle: 11, busy: 9 }, undefined],
    ['neither', { idle: 10, busy: 9 }, sign],
    ['no turn times at all', {}, sign],
  ])('moves along only while it counts: %s', (_name, time, expected) => {
    expect(movedSign(time)).toEqual(expected);
  });
});
