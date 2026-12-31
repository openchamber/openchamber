import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/self-update/release-lock.js';

type Owner = { pid: number; processStart: string; unitArgs: string[] | null };
const processStart = binding<(stat: string) => string>('selfUpdate.processStart');

const hasCode = (error: Error, code: string) => 'code' in error && error.code === code;

function startOf(pid: number) {
  try {
    return processStart(fs.readFileSync(`/proc/${pid}/stat`, 'utf8'));
  } catch {
    return '';
  }
}

function isAlive(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return !(error instanceof Error && hasCode(error, 'ESRCH'));
  }
}

function isHeld(content: string) {
  let owner: Owner;
  try {
    owner = JSON.parse(content);
  } catch {
    return false;
  }
  if (isAlive(owner.pid) && startOf(owner.pid) === owner.processStart) return true;
  if (!owner.unitArgs) return false;
  const flags = owner.unitArgs.slice(0, -1);
  const unit = spawnSync('systemctl', [...flags, 'show', '--property=ActiveState', '--value', ...owner.unitArgs.slice(-1)], {
    encoding: 'utf8', timeout: 5000,
  });
  return unit.status !== 0 || !['inactive', 'failed'].includes(unit.stdout.trim());
}

export const createReleaseLock: typeof API.createReleaseLock = lockPath => {
  let held: string | null = null;

  const unlessMissing = <Result>(action: () => Result) => {
    try {
      return action();
    } catch (error) {
      if (error instanceof Error && hasCode(error, 'ENOENT')) return null;
      throw error;
    }
  };
  const read = () => unlessMissing(() => fs.readFileSync(lockPath, 'utf8'));
  const propose = (unitArgs: string[] | null) => {
    const owner: Owner = { pid: process.pid, processStart: startOf(process.pid), unitArgs };
    const content = JSON.stringify({ ...owner, id: randomUUID() });
    const file = `${lockPath}-${randomUUID()}`;
    fs.writeFileSync(file, content);
    return { file, content };
  };
  const link = (file: string) => {
    try {
      fs.linkSync(file, lockPath);
      return true;
    } catch (error) {
      if (error instanceof Error && hasCode(error, 'EEXIST')) return false;
      throw error;
    }
  };
  const removeStale = (content: string) => {
    const stale = `${lockPath}-${randomUUID()}`;
    const moved = unlessMissing(() => {
      fs.renameSync(lockPath, stale);
      return true;
    });
    if (!moved) return;
    try {
      if (fs.readFileSync(stale, 'utf8') !== content) fs.linkSync(stale, lockPath);
    } finally {
      fs.rmSync(stale, { force: true });
    }
  };

  return {
    acquire() {
      const { file, content } = propose(null);
      try {
        while (!link(file)) {
          const current = read();
          if (current === null) continue;
          if (isHeld(current)) return false;
          removeStale(current);
        }
        held = content;
        return true;
      } finally {
        fs.rmSync(file, { force: true });
      }
    },
    assignUnit(managerFlags, unit) {
      const { file, content } = propose([...managerFlags, `${unit}.service`]);
      fs.renameSync(file, lockPath);
      held = content;
    },
    release() {
      if (held !== null && read() === held) fs.rmSync(lockPath, { force: true });
      held = null;
    },
  };
};
