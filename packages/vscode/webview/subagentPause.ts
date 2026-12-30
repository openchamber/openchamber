import { mediaJobLifetime } from '@openchamber/ui/lib/opencode/background-image';
import { opencodeClient } from '@openchamber/ui/lib/opencode/client';

type RunningJob = { kind: string; sessionID: string; childSessionID?: string; time: { started: number } };

type SubagentReads = {
  activeSessionIDs: () => Promise<readonly string[] | null>;
  runningJobs: () => Promise<readonly RunningJob[]>;
  parentOf: (sessionID: string) => Promise<string | undefined>;
};

const clientReads = (directory: string | null): SubagentReads => ({
  activeSessionIDs: async () => {
    const statuses = await opencodeClient.getActiveSessionStatuses(directory);
    return statuses && Object.keys(statuses);
  },
  runningJobs: () => opencodeClient.getSdkClient().experimental.job.list({ status: 'running' }),
  parentOf: async (sessionID) => (await opencodeClient.getSession(sessionID, directory)).parentID,
});

const isLiveMedia = ({ kind, time }: RunningJob, now: number) => (
  (kind === 'image' || kind === 'video') && now - time.started < mediaJobLifetime(kind)
);

export async function isPausedForSubagents(sessionId: string, directory: string | null, reads = clientReads(directory), now = Date.now()): Promise<boolean> {
  const [activeIds, jobs] = await Promise.all([reads.activeSessionIDs().catch(() => null), reads.runningJobs().catch(() => [])]);
  const active = new Set(activeIds);
  const family = new Set([sessionId]);
  for (const member of family) {
    for (const job of jobs) {
      if (job.sessionID !== member) continue;
      if (isLiveMedia(job, now)) return true;
      if (job.kind !== 'subagent' || !job.childSessionID) continue;
      if (active.has(job.childSessionID)) return true;
      family.add(job.childSessionID);
    }
  }
  active.delete(sessionId);
  const parents = await Promise.all([...active].map((id) => reads.parentOf(id).catch(() => undefined)));
  return parents.includes(sessionId);
}
