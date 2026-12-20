export const NODE_AGENT_TOOLS_CAPABILITY = 'node.agent-tools.v1';
export const NODE_SCHEDULE_APPROVAL_CAPABILITY = 'node.schedule-approval.v1';
export const NODE_AGENT_ROUTE = '/api/openchamber/node/agent-action';

export const AGENTS_OFF = {
  error: "This machine's owner turned off agent tools and workflows from your computer. Do the work somewhere else, or ask the user.",
  code: 'refused_by_policy',
} as const;

export const SCHEDULER_ACTIONS = new Set([
  'schedule.list', 'schedule.create', 'schedule.update', 'schedule.run', 'schedule.delete', 'schedule.toggle',
]);
export const TARGETED_AGENT_ACTIONS = new Set(['projects.list', 'session.list', 'usage.read', 'models.list', ...SCHEDULER_ACTIONS]);
export const HOLDER_AGENT_ACTIONS = new Set([
  'session.markDone', 'session.track', 'session.link', 'session.unlink', 'work.name', 'session.moveToWorktree',
]);
