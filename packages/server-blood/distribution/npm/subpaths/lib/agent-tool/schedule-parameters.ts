import type * as API from '../../../contracts/lib/agent-tool/schedule-parameters.js';

export const SCHEDULE_ONLY_PARAMETER_NAMES = [
  'taskId', 'name', 'targetSessionId', 'daily', 'weekly', 'once', 'time', 'cron', 'timezone', 'disabled',
  'permissionAutoAccept', 'check', 'checkOnChange', 'runInWorktree', 'baseBranch', 'cleanupWorktree',
];
export const SCHEDULE_PARAMETER_NAMES = [
  ...SCHEDULE_ONLY_PARAMETER_NAMES, 'projectId', 'directory', 'prompt', 'model', 'variant', 'agent', 'goal', 'goalTokenBudget', 'target',
];
export const SCHEDULE_PARAMETER_OVERRIDES: typeof API.SCHEDULE_PARAMETER_OVERRIDES = {
  model: {
    type: 'string',
    description: 'provider/model, checked on save. Required for new sessions. Overrides an existing session’s model. Empty on update restores inheritance.',
  },
  agent: {
    type: 'string',
    description: "Default for a new session: OpenCode's default_agent, which can be plan; pass build for a task that edits files, any other agent only when the user asks. With targetSessionId, the task's agent becomes that session's agent; without one the session keeps its own",
  },
};
export const SCHEDULE_FIELD_PROPERTIES: typeof API.SCHEDULE_FIELD_PROPERTIES = {
  daily: { type: 'string', description: 'HH:mm' },
  weekly: { type: 'string', description: 'Comma-separated weekdays, 0 is Sunday' },
  once: { type: 'string', description: 'YYYY-MM-DD' },
  time: { type: 'string', description: 'HH:mm for weekly or once' },
  cron: { type: 'string' },
  timezone: { type: 'string', description: 'IANA' },
  disabled: { type: 'boolean' },
  permissionAutoAccept: {
    type: 'boolean', description: 'New task sessions auto-accept permission requests; only when the user asks. Not with targetSessionId',
  },
  check: {
    type: 'string', description: 'Shell command run in the project folder before each run, up to 60 s. Prints nothing or exits 1: the run is skipped, no session. Exit 0 with output: the run goes ahead with the output added to the prompt. Any other exit is a failed run. Empty on update removes it',
  },
  checkOnChange: { type: 'boolean', description: 'Default true: skip unchanged output. False repeats.' },
  runInWorktree: { type: 'boolean', description: 'Run each run in a fresh worktree of the project (git only); conflicts with targetSessionId' },
  baseBranch: { type: 'string', description: 'Source ref the isolated run branches from (git only); default the checked-out HEAD at run time' },
  cleanupWorktree: { type: 'boolean', description: "False keeps the run's worktree and branch for review; default removes them when the run settles (git only)" },
};
