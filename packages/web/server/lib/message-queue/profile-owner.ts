import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { isRecord, isString } from '../shared/object-guards.js';
import { handleOf, isClientKey } from './enqueue-cancels.js';

const journalSchema = z.unknown().transform((value) => {
  if (!isRecord(value) || !isString(value.root) || !path.isAbsolute(value.root)
    || !isString(value.snapshot)) {
    throw new Error('Invalid Blood queue');
  }
  return { root: value.root, snapshot: value.snapshot };
});
const parseJournal = journalSchema.parse;

const stateSchema = z.unknown().transform((value): unknown[] => {
  if (!isRecord(value) || value.version !== 1 || !Number.isSafeInteger(value.revision) || !Array.isArray(value.receipts)
    || !Array.isArray(value.sessions) || value.sessions.length
    || (value.doubts !== undefined && (!Array.isArray(value.doubts) || value.doubts.length))) {
    throw new Error('Check and finish the message queue in Blood before switching servers');
  }
  const receipts: unknown[] = value.receipts;
  return receipts;
});
const parseState = stateSchema.parse;

const receiptSchema = z.unknown().transform((value) => {
  if (!isRecord(value) || !isString(value.id) || !value.id
    || !isString(value.message_id) || !/^msg_[A-Za-z0-9]{8,64}$/.test(value.message_id)
    || !isString(value.session) || !/^[A-Za-z0-9_-]{4,128}$/.test(value.session)) {
    throw new Error('Invalid Blood queue receipt');
  }
  const hasKey = value.key !== undefined && value.key !== null;
  const key = hasKey && isString(value.key) && isClientKey(value.key) ? value.key : null;
  return { id: value.id, session: value.session, key, invalidKey: hasKey && key === null };
});
const parseReceipt = receiptSchema.parse;

const checkQueue = (file: string, delivered: Map<string, string>) => {
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.nlink !== 1 || stat.uid !== process.geteuid?.()
      || (stat.mode & 0o022) !== 0 || stat.size > 536870912) throw new Error('Invalid Blood queue file');
    const journal = parseJournal(JSON.parse(fs.readFileSync(fd, 'utf8')));
    // SAFETY: match durable.project_state before accepting a receipt from another project.
    const project = createHash('sha256').update(journal.root).digest('hex').slice(0, 16);
    if (path.basename(file) !== `message-queue.blood.${project}.json`) {
      throw new Error('Blood queue does not match its project');
    }
    for (const rawReceipt of parseState(JSON.parse(journal.snapshot))) {
      const receipt = parseReceipt(rawReceipt);
      if (receipt.invalidKey) throw new Error('Invalid Blood client key');
      if (receipt.key === null) continue;
      const handle = handleOf(receipt.session, receipt.key);
      if (delivered.has(handle) && delivered.get(handle) !== receipt.id) throw new Error('Conflicting Blood queue receipts');
      delivered.set(handle, receipt.id);
    }
  } catch (error) {
    // SAFETY: JSON parser diagnostics may include private message content.
    if (error instanceof SyntaxError) throw new Error('Unreadable Blood queue');
    throw error;
  } finally {
    fs.closeSync(fd);
  }
};

// SAFETY: A killed Blood server can leave its managed child working in this directory.
// Only Blood knows how to reclaim it. Never read credentials or signal it here.
const checkWorker = (dataDir: string) => {
  const root = fs.realpathSync(dataDir);
  const cwd = path.join(root, 'opencode');
  for (const pid of fs.readdirSync('/proc')) {
    if (!/^\d+$/.test(pid)) continue;
    let current;
    try {
      current = fs.readlinkSync(`/proc/${pid}/cwd`);
    } catch (error) {
      if (isRecord(error) && ['ENOENT', 'ESRCH', 'EACCES', 'EPERM'].includes(String(error.code))) continue;
      throw error;
    }
    if (current === cwd || (current.startsWith(`${root}/server-`) && /^server-\d+\.opencode$/.test(path.basename(current)))) throw new Error('Restart Blood and stop it cleanly before switching servers');
  }
};

const checkQueues = (dataDir: string) => {
  const delivered = new Map<string, string>();
  for (const name of fs.readdirSync(dataDir)) {
    if (/^message-queue\.blood(?:\.[0-9a-f]{16})?\.json$/.test(name)) checkQueue(path.join(dataDir, name), delivered);
  }
  return delivered;
};

// A Blood server beside the first one holds server-2.lock and so on.
const checkOthers = (dataDir: string) => {
  for (const name of fs.readdirSync(dataDir)) {
    if (!/^server-\d+\.lock$/.test(name)) continue;
    const fd = fs.openSync(path.join(dataDir, name), fs.constants.O_RDWR | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
    try {
      const result = spawnSync('/usr/bin/flock', ['-nx', '0'], { stdio: [fd, 'ignore', 'ignore'] });
      if (result.error) throw result.error;
      if (result.status !== 0) throw new Error('Another server already uses this profile');
    } finally {
      fs.closeSync(fd);
    }
  }
};

export const holdProfile = (dataDir: string, instanceId: string) => {
  if (process.platform !== 'linux') return;
  const lock = path.join(dataDir, 'server.lock');
  // SAFETY: On first use, publish the instance before checking again. Blood creates
  // the lock before scanning instances, so a concurrent start cannot miss both.
  if (!fs.lstatSync(lock, { throwIfNoEntry: false })) {
    fs.mkdirSync(path.join(dataDir, 'run', 'instances', instanceId), { recursive: true, mode: 0o700 });
    if (!fs.lstatSync(lock, { throwIfNoEntry: false })) return checkQueues(dataDir);
  }
  const fd = fs.openSync(lock, fs.constants.O_RDWR | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.nlink !== 1 || stat.uid !== process.geteuid?.() || (stat.mode & 0o7777) !== 0o600) {
      throw new Error('Invalid profile lock');
    }
    // SAFETY: flock locks the inherited open file description. Keep our descriptor
    // until process exit, including shutdown writes and child retirement.
    const result = spawnSync('/usr/bin/flock', ['-nx', '0'], { stdio: [fd, 'ignore', 'ignore'] });
    if (result.error) throw result.error;
    const held = fs.lstatSync(lock);
    if (result.status !== 0 || held.dev !== stat.dev || held.ino !== stat.ino) {
      throw new Error('Another server already uses this profile');
    }
    checkOthers(dataDir);
    checkWorker(dataDir);
    return checkQueues(dataDir);
  } catch (error) {
    fs.closeSync(fd);
    throw error;
  }
};
