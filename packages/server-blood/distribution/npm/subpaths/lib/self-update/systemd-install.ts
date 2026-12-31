import * as childProcess from 'child_process';
import { binding } from '../../native.js';
import { shellUpdateError } from './shells.js';
import type * as API from '../../../contracts/lib/self-update/systemd-install.js';

type ProcessRunner = Pick<typeof childProcess, 'spawn' | 'execFile'>;
type Job = Parameters<ReturnType<typeof API.createSystemdUpdate>['start']>[0];
type Run = { started: Promise<void>; finished: Promise<void> };

const START_LIMIT_MS = 5000;
const STOPPED_POLL_MS = 2000;
const restartScript = binding<(flags: string[], unit: string, pid: number, discard: string) => string>('selfUpdate.restartScript');

async function untilStopped({ execFile }: ProcessRunner, managerFlags: string[], name: string) {
  const query = [...managerFlags, 'show', '--property=ActiveState', '--value', `${name}.service`];
  for (;;) {
    const state = await new Promise<string>(resolve => {
      execFile('systemctl', query, { timeout: 5000 }, (error, stdout) => resolve(error ? '' : String(stdout).trim()));
    });
    if (state === 'inactive' || state === 'failed') return;
    await new Promise<void>(resolve => { setTimeout(resolve, STOPPED_POLL_MS).unref(); });
  }
}

function runJob(processes: ProcessRunner, managerFlags: string[], name: string, environment: string[], script: string): Run {
  const client = processes.spawn('systemd-run', [
    ...managerFlags, `--unit=${name}`, '--collect', '--service-type=exec', ...environment, '--wait', '/bin/sh', '-c', script,
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  let output = '';
  const ended = new Promise<boolean>(resolve => {
    client.once('error', error => {
      output ||= error.message;
      resolve(true);
    });
    client.once('close', code => resolve(code === 0));
  });
  const started = new Promise<void>((resolve, reject) => {
    const limit = setTimeout(resolve, START_LIMIT_MS);
    client.stderr.on('data', chunk => {
      output = (output + String(chunk)).slice(-4000);
      if (output.includes('Running as unit')) resolve();
    });
    void ended.then(() => {
      clearTimeout(limit);
      reject(new Error(output.trim() || 'Could not start the systemd update job.'));
    });
  });
  return { started, finished: ended.then(done => done ? undefined : untilStopped(processes, managerFlags, name)) };
}

export const createSystemdUpdate: typeof API.createSystemdUpdate = (readUpdateShells, markFailed, processes = childProcess) => {
  let pending = false;
  let restartError: string | null = null;

  async function restart({ managerFlags, serviceUnit, serverPid, release, version }: Job, name: string) {
    release.lock.assignUnit(managerFlags, name);
    release.activate(version);
    try {
      const job = runJob(processes, managerFlags, name, [],
        restartScript(managerFlags, serviceUnit, serverPid, release.discardPreviousScript));
      job.started.catch(() => undefined);
      await job.finished;
    } finally {
      release.deactivate(version);
    }
    restartError = 'Update installed. Could not restart the service. Retry the update.';
  }

  function settle({ release }: Job) {
    pending = false;
    release.lock.release();
  }

  async function finish(job: Job, restartName: string) {
    try {
      if (!job.release.isReady(job.version)) {
        job.release.recover();
        markFailed();
        return;
      }
      const hold = shellUpdateError(await readUpdateShells());
      if (hold) restartError = `Update installed. The server did not restart. ${hold.error}`;
      else await restart(job, restartName);
    } catch (error) {
      console.error('Failed to finish the update:', error);
      restartError = 'Could not finish the update. Check the service and retry.';
    } finally {
      settle(job);
    }
  }

  return {
    isPending: () => pending,
    getRestartError: () => restartError,
    async start(job) {
      const { release, managerFlags, version } = job;
      if (!release.lock.acquire()) throw new Error('An update is already running.');
      const previousError = restartError;
      const stamp = Date.now();
      const name = `openchamber-update-${stamp}`;
      const restartName = `openchamber-restart-${stamp}`;
      pending = true;
      restartError = null;
      let install: Run | null = null;
      try {
        release.discardStalePrevious();
        if (release.isReady(version)) {
          void finish(job, restartName);
          return restartName;
        }
        release.lock.assignUnit(managerFlags, name);
        install = runJob(processes, managerFlags, name, job.environment, release.installScript(version, job.command));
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
};
