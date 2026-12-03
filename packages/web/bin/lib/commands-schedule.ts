import { TunnelCliError, EXIT_CODE } from './cli-errors.js';
import { resolveTargetPort } from './cli-api-target.js';
import { parseGoalTokenBudget } from './cli-goal.js';
import { requestControlAction } from './cli-control.js';
import { asNonEmptyString } from '../../server/lib/shared/object-guards.js';
import type { CliOptions } from './cli-args.js';
import type { ControlInput } from '../../server/lib/openchamber-control/contracts.js';
import type { ScheduledTask } from '../../server/lib/projects/contracts.js';
import type { JsonValue } from '../../server/lib/shared/json-values.js';
import {
  intro as clackIntro,
  outro as clackOutro,
  isJsonMode,
  isQuietMode,
  printJson,
  logStatus,
} from '../cli-output.js';

const assertRequired = (value: string | undefined, flagName: string) => {
  const normalized = asNonEmptyString(value);
  if (!normalized) {
    throw new TunnelCliError(`Missing required ${flagName}.`, EXIT_CODE.USAGE_ERROR);
  }
  return normalized;
};

const formatGoal = (execution: { goalEnabled?: unknown; goalTokenBudget?: unknown } | null | undefined) => {
  if (execution?.goalEnabled !== true) return 'goal:no';
  return Number.isFinite(execution.goalTokenBudget)
    ? `goal:yes budget:${execution.goalTokenBudget}`
    : 'goal:yes';
};

function isScheduleObject(value: unknown): value is { kind?: unknown; times?: unknown; weekdays?: unknown; date?: unknown; time?: unknown; cron?: unknown } {
  return Boolean(value) && typeof value === 'object';
}

const formatSchedule = (schedule: JsonValue | undefined) => {
  if (!isScheduleObject(schedule)) return 'unknown';
  if (schedule.kind === 'daily') return `daily ${Array.isArray(schedule.times) ? schedule.times.join(',') : ''}`.trim();
  if (schedule.kind === 'weekly') return `weekly days:${Array.isArray(schedule.weekdays) ? schedule.weekdays.join(',') : ''} time:${Array.isArray(schedule.times) ? schedule.times.join(',') : ''}`;
  if (schedule.kind === 'once') return `once ${schedule.date || ''} ${schedule.time || ''}`.trim();
  if (schedule.kind === 'cron') return `cron ${schedule.cron || ''}`.trim();
  return schedule.kind || 'unknown';
};

const outputTasks = (options: Partial<CliOptions>, tasks: ScheduledTask[] | null | undefined) => {
  const normalizedTasks = Array.isArray(tasks) ? tasks : [];
  if (isJsonMode(options)) {
    printJson({ tasks: normalizedTasks });
    return;
  }
  if (isQuietMode(options)) {
    for (const task of normalizedTasks) {
      process.stdout.write(`${task.id} enabled:${task.enabled === false ? 'no' : 'yes'} ${formatGoal(task.execution)} status:${task.state?.lastStatus || 'idle'} ${formatSchedule(task.schedule)} ${task.name || ''}\n`);
    }
    return;
  }

  clackIntro('Scheduled Tasks');
  if (normalizedTasks.length === 0) {
    logStatus('info', 'No scheduled tasks found');
    clackOutro('0 tasks');
    return;
  }
  for (const task of normalizedTasks) {
    const status = task.enabled === false ? 'warning' : 'success';
    const detail = `id: ${task.id}; ${formatGoal(task.execution)}; status: ${task.state?.lastStatus || 'idle'}; ${formatSchedule(task.schedule)}`;
    logStatus(status, task.name || task.id, detail);
  }
  clackOutro(`${normalizedTasks.length} task(s)`);
};

async function scheduleCommand(options: Partial<CliOptions> = {}, action: string | null = 'help') {
  if (action === 'help') {
    process.stdout.write(`OpenChamber Schedule Commands\n\nUSAGE:\n  openchamber schedule status [OPTIONS]\n  openchamber schedule list (--project <projectId> | --dir <path>) [OPTIONS]\n  openchamber schedule create (--project <projectId> | --dir <path>) --name <name> --prompt <prompt> [--model <provider/model>] [--target-session <id>] (--daily <HH:mm> | --weekly <0,1,2> --time <HH:mm> | --once <YYYY-MM-DD> --time <HH:mm> | --cron <expr>) [OPTIONS]\n  openchamber schedule update (--project <projectId> | --dir <path>) --task <taskId> [--name <name>] [--prompt <prompt>] [--model <provider/model>] [--target-session <id>] [--daily <HH:mm> | --weekly <0,1,2> --time <HH:mm> | --once <YYYY-MM-DD> --time <HH:mm> | --cron <expr>] [OPTIONS]\n  openchamber schedule run (--project <projectId> | --dir <path>) --task <taskId> [OPTIONS]\n  openchamber schedule delete (--project <projectId> | --dir <path>) --task <taskId> [OPTIONS]\n  openchamber schedule enable (--project <projectId> | --dir <path>) --task <taskId> [OPTIONS]\n  openchamber schedule disable (--project <projectId> | --dir <path>) --task <taskId> [OPTIONS]\n\nOPTIONS:\n  --project <projectId>   Project id from openchamber projects\n  --dir <path>            Resolve project by directory\n  -p, --port <port>       OpenChamber server port\n  --model <provider/model>  Model for each run; required on create without --target-session\n  --target-session <id>   Run in this existing session instead of a new one. On create,\n                          without --model or --agent it keeps the session's own, with them\n                          it switches that session on every run. Retargeting with update\n                          keeps the task's stored model and agent\n  --timezone <zone>       IANA timezone for the schedule\n  --agent <id>            Agent to use when running task\n  --variant <id>          Model variant to use when running task\n  --goal                  Continue the scheduled session toward a goal\n  --goal-token-budget <n> Goal token budget (1000-100000000; requires --goal)\n  --disabled              Create the task disabled, or disable it on update\n  --json                  Output machine-readable JSON\n  -q, --quiet             Print concise output\n`);
    return;
  }

  const port = await resolveTargetPort(options);
  const target: ControlInput = {};
  if (asNonEmptyString(options.project)) target.projectId = options.project?.trim();
  if (asNonEmptyString(options.directory)) target.directory = options.directory?.trim();
  const taskFields = {
    name: options.name,
    prompt: options.prompt,
    model: options.model,
    daily: options.daily,
    weekly: options.weekly,
    once: options.once,
    time: options.time,
    cron: options.cron,
    timezone: options.timezone,
    agent: options.agent,
    variant: options.variant,
    targetSessionId: options.targetSession,
  };

  if (action === 'status') {
    const body = await requestControlAction(port, 'schedule.status', {}, options);
    if (isJsonMode(options)) {
      printJson(body || {});
      return;
    }
    if (isQuietMode(options)) {
      process.stdout.write(`enabled:${body?.enabledScheduledTasksCount ?? 0} running:${body?.runningScheduledTasksCount ?? 0}\n`);
      return;
    }
    clackIntro('Scheduled Task Status');
    logStatus(body?.hasEnabledScheduledTasks ? 'success' : 'info', `enabled: ${body?.enabledScheduledTasksCount ?? 0}`);
    logStatus(body?.hasRunningScheduledTasks ? 'success' : 'info', `running: ${body?.runningScheduledTasksCount ?? 0}`);
    clackOutro('status loaded');
    return;
  }

  if (action === 'list') {
    const body = await requestControlAction(port, 'schedule.list', target, options);
    outputTasks(options, body?.tasks);
    return;
  }

  if (action === 'create') {
    const goalTokenBudget = parseGoalTokenBudget(options);
    const input: ControlInput = {
      ...target,
      ...taskFields,
      goal: options.goal === true,
    };
    if (goalTokenBudget !== undefined) input.goalTokenBudget = goalTokenBudget;
    input.disabled = options.disabled === true;
    const body = await requestControlAction(port, 'schedule.create', input, options);
    if (isJsonMode(options)) {
      printJson({ task: body?.task, created: body?.created === true });
      return;
    }
    if (isQuietMode(options)) {
      process.stdout.write(`${body?.task?.id || ''}\n`);
      return;
    }
    clackIntro('Scheduled Task Created');
    logStatus('success', body?.task?.name || options.name, `id: ${body?.task?.id || 'unknown'}; ${formatGoal(body?.task?.execution)}; ${formatSchedule(body?.task?.schedule)}`);
    clackOutro('created');
    return;
  }

  if (action === 'update') {
    const taskID = assertRequired(options.task, '--task');
    const goalTokenBudget = parseGoalTokenBudget(options);
    const input: ControlInput = { ...target, taskId: taskID, ...taskFields };
    if (options.goal === true) input.goal = true;
    if (goalTokenBudget !== undefined) input.goalTokenBudget = goalTokenBudget;
    if (options.disabled === true) input.disabled = true;
    const body = await requestControlAction(port, 'schedule.update', input, options);
    if (isJsonMode(options)) {
      printJson({ task: body?.task, updated: body?.updated === true });
      return;
    }
    if (isQuietMode(options)) {
      process.stdout.write(`${body?.task?.id || ''}\n`);
      return;
    }
    clackIntro('Scheduled Task Updated');
    logStatus('success', body?.task?.name || taskID, `id: ${body?.task?.id || 'unknown'}; ${formatGoal(body?.task?.execution)}; ${formatSchedule(body?.task?.schedule)}`);
    clackOutro('updated');
    return;
  }

  if (action === 'run') {
    const taskID = assertRequired(options.task, '--task');
    const body = await requestControlAction(port, 'schedule.run', { ...target, taskId: taskID }, options);
    const skipped = asNonEmptyString(body?.skipped);
    if (isJsonMode(options)) {
      printJson(skipped ? { task: body?.task, skipped } : { task: body?.task, sessionId: body?.sessionId });
      return;
    }
    if (isQuietMode(options)) {
      process.stdout.write(skipped ? `skipped ${skipped.replace(/\s*\n\s*/g, ' ')}\n` : `${body?.sessionId || ''}\n`);
      return;
    }
    clackIntro('Scheduled Task Run');
    if (skipped) {
      logStatus('info', body?.task?.name || taskID, skipped);
      clackOutro('skipped');
      return;
    }
    logStatus('success', body?.task?.name || taskID, `session: ${body?.sessionId || 'unknown'}`);
    clackOutro('started');
    return;
  }

  if (action === 'delete') {
    const taskID = assertRequired(options.task, '--task');
    const body = await requestControlAction(port, 'schedule.delete', { ...target, taskId: taskID }, options);
    if (isJsonMode(options)) {
      printJson({ deleted: true, tasks: body?.tasks || [] });
      return;
    }
    if (isQuietMode(options)) {
      process.stdout.write(`deleted ${taskID}\n`);
      return;
    }
    clackIntro('Scheduled Task Deleted');
    logStatus('success', `deleted ${taskID}`);
    clackOutro('deleted');
    return;
  }

  if (action === 'enable' || action === 'disable') {
    const taskID = assertRequired(options.task, '--task');
    const requested = action === 'enable';
    const body = await requestControlAction(port, 'schedule.toggle', { ...target, taskId: taskID, disabled: !requested }, options);
    const task = body?.task;
    const enabled = body?.enabled === true;
    if (enabled !== requested) {
      throw new TunnelCliError(`${task?.name || taskID} is still ${enabled ? 'enabled' : 'disabled'}.`, EXIT_CODE.GENERAL_ERROR);
    }
    if (isJsonMode(options)) {
      printJson({ task, enabled });
      return;
    }
    if (isQuietMode(options)) {
      process.stdout.write(`${taskID} enabled:${enabled ? 'yes' : 'no'}\n`);
      return;
    }
    clackIntro(enabled ? 'Scheduled Task Enabled' : 'Scheduled Task Disabled');
    logStatus('success', task?.name || taskID, `enabled: ${enabled ? 'yes' : 'no'}`);
    clackOutro(enabled ? 'enabled' : 'disabled');
    return;
  }

  throw new TunnelCliError(`Unknown schedule command '${action}'.`, EXIT_CODE.USAGE_ERROR);
}

export { scheduleCommand, formatGoal };
