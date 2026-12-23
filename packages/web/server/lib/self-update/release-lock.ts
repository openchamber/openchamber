import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';

interface LockOwner {
  pid: number;
  processStart: string;
  unitArgs: string[] | null;
}

function readProcessStart(pid: number) {
  try {
    const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
    return stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19] ?? '';
  } catch {
    return '';
  }
}

const isErrno = (error: unknown): error is NodeJS.ErrnoException => error instanceof Error && 'code' in error;

function isAlive(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return !(isErrno(error) && error.code === 'ESRCH');
  }
}

function isHeld(content: string) {
  let owner: LockOwner;
  try {
    owner = JSON.parse(content);
  } catch {
    return false;
  }
  if (isAlive(owner.pid) && readProcessStart(owner.pid) === owner.processStart) return true;
  if (!owner.unitArgs) return false;
  const unit = spawnSync('systemctl', [...owner.unitArgs.slice(0, -1), 'show', '--property=ActiveState', '--value', ...owner.unitArgs.slice(-1)], { encoding: 'utf8', timeout: 5000 });
  const state = unit.status === 0 ? unit.stdout.trim() : '';
  return state !== 'inactive' && state !== 'failed';
}

export function createReleaseLock(lockPath: string) {
  let held: string | null = null;

  const read = () => {
    try {
      return fs.readFileSync(lockPath, 'utf8');
    } catch (error) {
      if (isErrno(error) && error.code === 'ENOENT') return null;
      throw error;
    }
  };
  const writeCandidate = (unitArgs: string[] | null) => {
    const owner: LockOwner = { pid: process.pid, processStart: readProcessStart(process.pid), unitArgs };
    const content = JSON.stringify({ ...owner, id: randomUUID() });
    const candidate = `${lockPath}-${randomUUID()}`;
    fs.writeFileSync(candidate, content);
    return { candidate, content };
  };
  const removeStale = (content: string) => {
    const stale = `${lockPath}-${randomUUID()}`;
    try {
      fs.renameSync(lockPath, stale);
    } catch (error) {
      if (isErrno(error) && error.code === 'ENOENT') return;
      throw error;
    }
    try {
      if (fs.readFileSync(stale, 'utf8') !== content) fs.linkSync(stale, lockPath);
    } finally {
      fs.rmSync(stale, { force: true });
    }
  };

  return {
    acquire() {
      const { candidate, content } = writeCandidate(null);
      try {
        for (;;) {
          try {
            fs.linkSync(candidate, lockPath);
            held = content;
            return true;
          } catch (error) {
            if (!isErrno(error) || error.code !== 'EEXIST') throw error;
          }
          const current = read();
          if (current === null) continue;
          if (isHeld(current)) return false;
          removeStale(current);
        }
      } finally {
        fs.rmSync(candidate, { force: true });
      }
    },

    assignUnit(managerFlags: string[], unit: string) {
      const { candidate, content } = writeCandidate([...managerFlags, `${unit}.service`]);
      fs.renameSync(candidate, lockPath);
      held = content;
    },

    release() {
      if (held !== null && read() === held) fs.rmSync(lockPath, { force: true });
      held = null;
    },
  };
}
