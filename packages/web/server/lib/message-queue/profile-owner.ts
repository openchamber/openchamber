import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isRecord } from '../shared/object-guards.js';
import { handleOf, isClientKey } from './enqueue-cancels.js';

const checkQueue = (file: string, delivered: Map<string, string>) => {
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.nlink !== 1 || stat.uid !== process.geteuid?.()
      || (stat.mode & 0o022) !== 0 || stat.size > 536870912) throw new Error('Invalid Blood queue file');
    const journal: unknown = JSON.parse(fs.readFileSync(fd, 'utf8'));
    if (!isRecord(journal) || typeof journal.root !== 'string' || !path.isAbsolute(journal.root)
      || typeof journal.snapshot !== 'string') {
      throw new Error('Invalid Blood queue');
    }
    // Match durable.project_state before accepting a receipt from another project.
    const project = createHash('sha256').update(journal.root).digest('hex').slice(0, 16);
    if (path.basename(file) !== `message-queue.blood.${project}.json`) {
      throw new Error('Blood queue does not match its project');
    }
    const state: unknown = JSON.parse(journal.snapshot);
    if (!isRecord(state) || state.version !== 1 || !Number.isSafeInteger(state.revision) || !Array.isArray(state.receipts)
      || !Array.isArray(state.sessions) || state.sessions.length
      || (state.doubts !== undefined && (!Array.isArray(state.doubts) || state.doubts.length))) {
      throw new Error('Check and finish the message queue in Blood before switching servers');
    }
    for (const receipt of state.receipts) {
      if (!isRecord(receipt) || typeof receipt.id !== 'string' || !receipt.id
        || typeof receipt.message_id !== 'string' || !/^msg_[A-Za-z0-9]{8,64}$/.test(receipt.message_id)
        || typeof receipt.session !== 'string' || !/^[A-Za-z0-9_-]{4,128}$/.test(receipt.session)) {
        throw new Error('Invalid Blood queue receipt');
      }
      if (receipt.key == null) continue;
      if (typeof receipt.key !== 'string' || !isClientKey(receipt.key)) throw new Error('Invalid Blood client key');
      const handle = handleOf(receipt.session, receipt.key);
      if (delivered.has(handle) && delivered.get(handle) !== receipt.id) throw new Error('Conflicting Blood queue receipts');
      delivered.set(handle, receipt.id);
    }
  } catch (error) {
    // JSON parser diagnostics may include private message content.
    if (error instanceof SyntaxError) throw new Error('Unreadable Blood queue');
    throw error;
  } finally {
    fs.closeSync(fd);
  }
};

// A killed Blood server can leave its managed child working in this directory.
// Only Blood knows how to reclaim it. Never read credentials or signal it here.
const checkWorker = (dataDir: string) => {
  const cwd = path.join(fs.realpathSync(dataDir), 'opencode');
  for (const pid of fs.readdirSync('/proc')) {
    if (!/^\d+$/.test(pid)) continue;
    let current;
    try {
      current = fs.readlinkSync(`/proc/${pid}/cwd`);
    } catch (error) {
      if (isRecord(error) && ['ENOENT', 'ESRCH', 'EACCES', 'EPERM'].includes(String(error.code))) continue;
      throw error;
    }
    if (current === cwd) throw new Error('Restart Blood and stop it cleanly before switching servers');
  }
};

const checkQueues = (dataDir: string) => {
  const delivered = new Map<string, string>();
  for (const name of fs.readdirSync(dataDir)) {
    if (/^message-queue\.blood(?:\.[0-9a-f]{16})?\.json$/.test(name)) checkQueue(path.join(dataDir, name), delivered);
  }
  return delivered;
};

export const holdProfile = (dataDir: string, instanceId: string) => {
  if (process.platform !== 'linux') return;
  const lock = path.join(dataDir, 'server.lock');
  // On first use, publish the instance before checking again. Blood creates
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
    // flock locks the inherited open file description. Keep our descriptor
    // until process exit, including shutdown writes and child retirement.
    const result = spawnSync('/usr/bin/flock', ['-nx', '0'], { stdio: [fd, 'ignore', 'ignore'] });
    if (result.error) throw result.error;
    const held = fs.lstatSync(lock);
    if (result.status !== 0 || held.dev !== stat.dev || held.ino !== stat.ino) {
      throw new Error('Another server already uses this profile');
    }
    checkWorker(dataDir);
    return checkQueues(dataDir);
  } catch (error) {
    fs.closeSync(fd);
    throw error;
  }
};
