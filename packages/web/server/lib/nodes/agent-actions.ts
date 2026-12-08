export const NODE_AGENT_TOOLS_CAPABILITY = 'node.agent-tools.v1';
export const NODE_AGENT_ROUTE = '/api/openchamber/node/agent-action';

export const SCHEDULER_ACTIONS = new Set([
  'schedule.list', 'schedule.create', 'schedule.update', 'schedule.run', 'schedule.delete', 'schedule.toggle',
]);
export const TARGETED_AGENT_ACTIONS = new Set(['projects.list', 'session.list', 'usage.read', 'models.list', ...SCHEDULER_ACTIONS]);
export const HOLDER_AGENT_ACTIONS = new Set([
  'session.markDone', 'session.track', 'session.link', 'session.unlink', 'work.name', 'session.moveToWorktree',
]);
