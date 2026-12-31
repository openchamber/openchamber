import { createHash } from 'node:crypto';
import { binding } from '../../native.js';
import { runCommandInDirectory } from '../fs/exec-command.js';
import type * as API from '../../../contracts/lib/scheduled-tasks/run-check.js';
import type { ScheduledTaskStatePatch } from '../projects/contracts.js';
export type { RunCheckCommand, CheckOutcome } from '../../../contracts/lib/scheduled-tasks/run-check.js';

export const CHECK_TIMEOUT_MS = 60000;
export const CHECK_OUTPUT_MAX_BYTES = 65536;
export const classifyCheckResult = binding<typeof API.classifyCheckResult>('tasks.classify');
export const withCheckContext = binding<typeof API.withCheckContext>('tasks.context');
export const isCommandPrompt = binding<typeof API.isCommandPrompt>('tasks.prompt');
export const createRunCheckCommand: typeof API.createRunCheckCommand = ({
  spawn, buildEnv, platform = process.platform, shell = process.env.SHELL, comSpec = process.env.ComSpec,
}) => async (command, directory) => {
  const win = platform === 'win32';
  const result = await runCommandInDirectory({
    shell: win ? comSpec || 'cmd.exe' : shell || '/bin/sh', shellFlag: win ? '/d /s /c' : '-c',
    command: win ? `"${command}"` : command, windowsVerbatimArguments: win, spawn, resolvedCwd: directory,
    maxOutputBytes: CHECK_OUTPUT_MAX_BYTES, execEnv: await buildEnv(directory), commandTimeoutMs: CHECK_TIMEOUT_MS,
  });
  return { ...result, command };
};
export const runTaskCheck: typeof API.runTaskCheck = async (execute, command, directory) => {
  try { return classifyCheckResult(await execute(command, directory)); } catch (error) {
    return { kind: 'error', reason: `The check did not start: ${error instanceof Error ? error.message : String(error)}` };
  }
};
export const checkDigestOf: typeof API.checkDigestOf = (task, output) => {
  if (!task.execution.checkOnChange) return undefined;
  return createHash('sha256').update(JSON.stringify([task.execution.check, task.targetSessionId ?? null, output])).digest('hex');
};
export const skipUnchanged: typeof API.skipUnchanged = (result, task, last) => {
  if (result.kind !== 'run' || last === undefined || last !== checkDigestOf(task, result.output)) return result;
  return { kind: 'skip', reason: 'The check found the same as the last time the prompt was sent', unchanged: true };
};
export const forgetCheckDigest: typeof API.forgetCheckDigest = skipped => skipped.unchanged ? {} : { lastCheckDigest: undefined };
export class TaskCheckSkipped extends Error {
  constructor(reason: string) { super(reason); this.name = 'TaskCheckSkipped'; }
}
export const createNewSessionCheck: typeof API.createNewSessionCheck = execute => {
  let sent: ScheduledTaskStatePatch = { lastCheckDigest: undefined };
  let skipped: ScheduledTaskStatePatch = {};
  return {
    async run(task, directory) {
      const { check } = task.execution;
      if (!check) return null;
      if (!execute) throw new Error('Scheduled task checks are unavailable on this server');
      const result = skipUnchanged(await runTaskCheck(execute, check, directory), task, task.state.lastCheckDigest);
      if (result.kind === 'error') throw new Error(result.reason);
      if (result.kind === 'skip') {
        skipped = forgetCheckDigest(result);
        throw new TaskCheckSkipped(result.reason);
      }
      sent = { lastCheckDigest: checkDigestOf(task, result.output) };
      return result.context;
    },
    statePatch(status, error) {
      if (status === 'sent') return { ...sent, lastStatus: status, lastError: undefined };
      return { ...(status === 'skipped' && skipped), lastStatus: status, lastError: error };
    },
  };
};
