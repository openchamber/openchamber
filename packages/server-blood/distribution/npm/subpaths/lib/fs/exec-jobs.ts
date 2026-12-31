import { binding } from '../../native.js';
import type { CommandResult } from '../../../contracts/lib/fs/exec-jobs.js';

type Job = { body: string; timer: NodeJS.Timeout; bytes: number; expiresAt: number };
const refresh = binding<(jobs: Map<string, Job>, id: string, time: number, dispose: (job: Job) => void) =>
  string | undefined>('fs.jobs');
const capacity = 16 * 1024 * 1024;
const lifetime = 1_800_000;

export function createExecJobStore() {
  const jobs = new Map<string, Job>();
  let used = 0;
  function dispose(job: Job) {
    clearTimeout(job.timer);
    used -= job.bytes;
  }
  function remove(id: string) {
    const job = jobs.get(id);
    if (job && jobs.delete(id)) dispose(job);
  }
  return {
    complete(jobId: string, results: CommandResult[]) {
      const body = JSON.stringify({ jobId, status: 'done', success: results.every(r => r.success), results });
      const bytes = Buffer.byteLength(body);
      if (bytes > capacity) return body;
      remove(jobId);
      for (const key of jobs.keys()) {
        if (jobs.size < 64 && used + bytes <= capacity) break;
        remove(key);
      }
      const timer = setTimeout(() => remove(jobId), lifetime);
      timer.unref();
      jobs.set(jobId, { body, timer, bytes, expiresAt: Date.now() + lifetime });
      used += bytes;
      return body;
    },
    get(id: string) { return jobs.has(id) ? refresh(jobs, id, Date.now(), dispose) : undefined; },
  };
}
