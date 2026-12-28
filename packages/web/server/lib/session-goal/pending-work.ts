import { isRecord, isString } from '../shared/object-guards.js';
import type { JsonObject, JsonValue } from '../shared/json-values.js';
import type { createSessionActivityProbe } from '../opencode/session-activity.js';

const BACKGROUND_SHELL_WAIT_MS = 30 * 60 * 1000;
const OWN_WAKE_WAIT_MS = 6 * 60 * 60 * 1000;
const jsonFields = (value: JsonValue | undefined) => isRecord(value) ? value : undefined;

export type AwaitsWake = (sessionId: string, active: ReadonlySet<string>) => Promise<boolean>;

type ActivityProbe = Pick<ReturnType<typeof createSessionActivityProbe>, 'fetchRunningBackgroundJobs' | 'fetchRunningShells'>;

interface FinishedTurn {
  session: JsonObject | JsonValue[];
  sessionId: string;
  directory: string;
  active: ReadonlySet<string>;
  hasJobList: boolean;
  roundStartedAt: number;
  turnEndedAt: number;
  hold: { heldForWake?: boolean };
}

export const createPendingWork = (activityProbe: ActivityProbe, awaitsWake: AwaitsWake) => {
  const fetchOwnRunningShells = async (session: JsonObject | JsonValue[], sessionId: string, directory: string) => {
    const location = jsonFields(jsonFields(session)?.location);
    const shellDirectory = isString(location?.directory) && location.directory
      ? location.directory
      : directory;
    const shells = shellDirectory ? await activityProbe.fetchRunningShells(shellDirectory) : null;
    return shells && shells.filter((shell) => shell.sessionID === sessionId);
  };

  return async ({ session, sessionId, directory, active, hasJobList, roundStartedAt, turnEndedAt, hold }: FinishedTurn): Promise<boolean | null> => {
    const jobs = hasJobList ? await activityProbe.fetchRunningBackgroundJobs(sessionId) : undefined;
    const shells = hasJobList
      ? jobs && jobs.filter((job) => job.kind === 'shell')
      : await fetchOwnRunningShells(session, sessionId, directory);
    if (!shells) return null;
    const waitingOn = shells.filter((shell) => shell.startedAt >= roundStartedAt);
    if (jobs?.some((job) => job.kind !== 'shell') || waitingOn.some((shell) => Date.now() - shell.startedAt < BACKGROUND_SHELL_WAIT_MS)) {
      hold.heldForWake = false;
      return true;
    }
    if (Date.now() - turnEndedAt >= OWN_WAKE_WAIT_MS) return false;
    const awaits = await awaitsWake(sessionId, active).catch(() => null);
    if (awaits === null) return null;
    const messageMayFollow = hold.heldForWake === true;
    hold.heldForWake = awaits;
    return awaits || messageMayFollow;
  };
};
