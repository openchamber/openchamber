import { createHash } from 'node:crypto';
import type { spawn as nodeSpawn } from 'node:child_process';
import { runCommandInDirectory, type CapturedCommandResult } from '../fs/exec-command.js';
import { asNonEmptyString } from '../shared/guards.js';
import type { ScheduledTask, ScheduledTaskStatePatch } from '../projects/contracts.js';

export const CHECK_TIMEOUT_MS = 60_000;
export const CHECK_OUTPUT_MAX_BYTES = 64 * 1024;
const CHECK_CONTEXT_MAX_CHARS = 8_000;
const CHECK_REASON_MAX_CHARS = 500;
const NOTHING_TO_DO = 'The check found nothing to do';
const SAME_AS_LAST_SENT = 'The check found the same as the last time the prompt was sent';

export type RunCheckCommand = (command: string, directory: string) => Promise<CapturedCommandResult>;

const shellLaunch = (command: string, platform: NodeJS.Platform, shell: string | undefined, comSpec: string | undefined) => (platform === 'win32'
  ? { shell: comSpec || 'cmd.exe', shellFlag: '/d /s /c', command: `"${command}"`, windowsVerbatimArguments: true }
  : { shell: shell || '/bin/sh', shellFlag: '-c', command, windowsVerbatimArguments: false });

export const createRunCheckCommand = ({ spawn, buildEnv, platform = process.platform, shell = process.env.SHELL, comSpec = process.env.ComSpec }: {
  spawn: typeof nodeSpawn;
  buildEnv: (directory: string) => Promise<NodeJS.ProcessEnv>;
  platform?: NodeJS.Platform;
  shell?: string | undefined;
  comSpec?: string | undefined;
}): RunCheckCommand => async (command, directory) => ({
  ...await runCommandInDirectory({
    ...shellLaunch(command, platform, shell, comSpec),
    resolvedCwd: directory,
    maxOutputBytes: CHECK_OUTPUT_MAX_BYTES,
    spawn,
    execEnv: await buildEnv(directory),
    commandTimeoutMs: CHECK_TIMEOUT_MS,
  }),
  command,
});

export type CheckOutcome =
  | { kind: 'run'; context: string; output: string }
  | { kind: 'skip'; reason: string; unchanged?: true }
  | { kind: 'error'; reason: string };

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

const lastLines = (text: string | undefined) => {
  const trimmed = text?.trim();
  if (!trimmed) return '';
  return clip(trimmed.split('\n').slice(-5).join('\n'), CHECK_REASON_MAX_CHARS);
};

export const classifyCheckResult = (result: CapturedCommandResult): CheckOutcome => {
  if (result.exitCode === 0) {
    const stdout = result.stdout?.trim() ?? '';
    if (!stdout) return { kind: 'skip', reason: NOTHING_TO_DO };
    const truncated = result.outputTruncated === true || stdout.length > CHECK_CONTEXT_MAX_CHARS;
    const context = truncated ? `${stdout.slice(0, CHECK_CONTEXT_MAX_CHARS)}\n[output cut off]` : stdout;
    return { kind: 'run', context, output: stdout };
  }
  if (result.exitCode === 1) {
    const said = lastLines(result.stderr) || lastLines(result.stdout);
    return { kind: 'skip', reason: said ? `${NOTHING_TO_DO}: ${said}` : NOTHING_TO_DO };
  }
  const detail = lastLines(result.stderr) || asNonEmptyString(result.error) || lastLines(result.stdout);
  const what = result.exitCode === undefined ? 'The check did not finish' : `The check failed with exit code ${result.exitCode}`;
  return { kind: 'error', reason: detail ? `${what}: ${detail}` : what };
};

export const runTaskCheck = async (runCheckCommand: RunCheckCommand, command: string, directory: string): Promise<CheckOutcome> => {
  try {
    return classifyCheckResult(await runCheckCommand(command, directory));
  } catch (error) {
    return { kind: 'error', reason: `The check did not start: ${error instanceof Error ? error.message : String(error)}` };
  }
};

export const checkDigestOf = (task: ScheduledTask, output: string) => (task.execution.checkOnChange
  ? createHash('sha256').update(JSON.stringify([task.execution.check, task.targetSessionId ?? null, output])).digest('hex')
  : undefined);

export const skipUnchanged = (outcome: CheckOutcome, task: ScheduledTask, lastDigest: string | undefined): CheckOutcome => (
  outcome.kind === 'run' && lastDigest !== undefined && checkDigestOf(task, outcome.output) === lastDigest
    ? { kind: 'skip', reason: SAME_AS_LAST_SENT, unchanged: true }
    : outcome
);

export const forgetCheckDigest = (skipped: { unchanged?: true | undefined }): ScheduledTaskStatePatch => (skipped.unchanged ? {} : { lastCheckDigest: undefined });

export class TaskCheckSkipped extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = 'TaskCheckSkipped';
  }
}

export const createNewSessionCheck = (runCheckCommand: RunCheckCommand | null) => {
  let afterSend: ScheduledTaskStatePatch = { lastCheckDigest: undefined };
  let afterSkip: ScheduledTaskStatePatch = {};
  return {
    run: async (task: ScheduledTask, directory: string) => {
      const { check } = task.execution;
      if (!check) return null;
      if (!runCheckCommand) throw new Error('Scheduled task checks are unavailable on this server');
      const outcome = skipUnchanged(await runTaskCheck(runCheckCommand, check, directory), task, task.state.lastCheckDigest);
      if (outcome.kind === 'skip') {
        afterSkip = forgetCheckDigest(outcome);
        throw new TaskCheckSkipped(outcome.reason);
      }
      if (outcome.kind === 'error') throw new Error(outcome.reason);
      afterSend = { lastCheckDigest: checkDigestOf(task, outcome.output) };
      return outcome.context;
    },
    statePatch: (status: 'sent' | 'error' | 'skipped', error: string | undefined): ScheduledTaskStatePatch => {
      if (status === 'sent') return { ...afterSend, lastStatus: status, lastError: undefined };
      const ended = { lastStatus: status, lastError: error };
      return status === 'skipped' ? { ...afterSkip, ...ended } : ended;
    },
  };
};

export const isCommandPrompt = (prompt: string) => prompt.trim().startsWith('/');

export const withCheckContext = (text: string, context: string | null) => {
  if (!context) return text;
  const longestTicks = Math.max(0, ...[...context.matchAll(/`+/g)].map((match) => match[0].length));
  const fence = '`'.repeat(Math.max(3, longestTicks + 1));
  const block = `Output of this task's check command:\n\n${fence}\n${context}\n${fence}`;
  return text.trim() ? `${text}\n\n${block}` : block;
};
