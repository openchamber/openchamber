import * as childProcess from 'child_process';
import type { RetainedRelease } from './retained-release.js';
import { shellUpdateError, type UpdateShellState } from './shells.js';

const START_LIMIT_MS = 5000;
const STOPPED_POLL_MS = 2000;

type ProcessRunner = Pick<typeof childProcess, 'spawn' | 'execFile'>;

interface SystemdUpdateJob {
  managerFlags: string[];
  serviceUnit: string;
  serverPid: number;
  release: RetainedRelease;
  version: string;
  command: string;
  environment: string[];
}

async function untilJobStopped({ execFile }: ProcessRunner, managerFlags: string[], name: string) {
  for (;;) {
    const state = await new Promise<string>(resolve => {
      execFile('systemctl', [...managerFlags, 'show', '--property=ActiveState', '--value', `${name}.service`], { timeout: 5000 },
        (error, stdout) => resolve(error ? '' : String(stdout).trim()));
    });
    if (state === 'inactive' || state === 'failed') return;
    await new Promise<void>(resolve => { setTimeout(resolve, STOPPED_POLL_MS).unref(); });
  }
}

function runSystemdJob(processes: ProcessRunner, managerFlags: string[], name: string, environment: string[], script: string) {
  const client = processes.spawn('systemd-run', [
    ...managerFlags, `--unit=${name}`, '--collect', '--service-type=exec', ...environment, '--wait', '/bin/sh', '-c', script,
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  let output = '';
  const closed = new Promise<{ jobEnded: boolean }>(resolve => {
    client.once('error', error => {
      output ||= error.message;
      resolve({ jobEnded: true });
    });
    client.once('close', code => resolve({ jobEnded: code === 0 }));
  });
  const started = new Promise<void>((resolve, reject) => {
    const limit = setTimeout(resolve, START_LIMIT_MS);
    client.stderr.on('data', chunk => {
      output = (output + String(chunk)).slice(-4000);
      if (output.includes('Running as unit')) resolve();
    });
    void closed.then(() => {
      clearTimeout(limit);
      reject(new Error(output.trim() || 'Could not start the systemd update job.'));
    });
  });
  const finished = closed.then(({ jobEnded }) => jobEnded ? undefined : untilJobStopped(processes, managerFlags, name));
  return { started, finished };
}

export function createSystemdUpdate(
  readUpdateShells: () => Promise<UpdateShellState>,
  markFailed: () => void,
  processes: ProcessRunner = childProcess,
) {
  let pending = false;
  let restartError: string | null = null;

  const restart = async ({ managerFlags, serviceUnit, serverPid, release, version }: SystemdUpdateJob, name: string) => {
    release.lock.assignUnit(managerFlags, name);
    release.activate(version);
    try {
      const job = runSystemdJob(processes, managerFlags, name, [], [
        ['systemctl', ...managerFlags, 'restart', `'${serviceUnit}'`].join(' ') + ' || exit 1',
        `if kill -0 ${serverPid} 2>/dev/null; then exit 1; fi`,
        release.discardPreviousScript,
      ].join('\n'));
      job.started.catch(() => undefined);
      await job.finished;
    } finally {
      release.deactivate(version);
    }
    restartError = 'Update installed. Could not restart the service. Retry the update.';
  };

  const settle = ({ release }: SystemdUpdateJob) => {
    pending = false;
    release.lock.release();
  };

  const finish = async (job: SystemdUpdateJob, restartName: string) => {
    try {
      if (!job.release.isReady(job.version)) {
        job.release.recover();
        markFailed();
        return;
      }
      const hold = shellUpdateError(await readUpdateShells());
      if (hold) {
        restartError = `Update installed. The server did not restart. ${hold.error}`;
        return;
      }
      await restart(job, restartName);
    } catch (error) {
      console.error('Failed to finish the update:', error);
      restartError = 'Could not finish the update. Check the service and retry.';
    } finally {
      settle(job);
    }
  };

  return {
    isPending: () => pending,
    getRestartError: () => restartError,

    async start(job: SystemdUpdateJob) {
      if (!job.release.lock.acquire()) throw new Error('An update is already running.');
      const previousError = restartError;
      const stamp = Date.now();
      const restartName = `openchamber-restart-${stamp}`;
      pending = true;
      restartError = null;
      const name = `openchamber-update-${stamp}`;
      let install: ReturnType<typeof runSystemdJob> | null = null;
      try {
        job.release.discardStalePrevious();
        if (job.release.isReady(job.version)) {
          void finish(job, restartName);
          return restartName;
        }
        job.release.lock.assignUnit(job.managerFlags, name);
        install = runSystemdJob(processes, job.managerFlags, name, job.environment, job.release.installScript(job.version, job.command));
        await install.started;
      } catch (error) {
        restartError = previousError;
        void Promise.resolve(install?.finished).then(() => settle(job));
        throw error;
      }
      void install.finished.then(() => finish(job, restartName));
      return name;
    },
  };
}
