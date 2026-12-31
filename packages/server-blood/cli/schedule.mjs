import { spawnSync } from 'node:child_process';

export async function schedule(store, action, input, { directory, project, owned, check }) {
  const deny = (error, status = 403) => Response.json({ error }, { status });
  if (action !== 'schedule.status' && !input.directory && !input.projectId) return deny('Project required', 400);
  if (input.model || input.agent || input.variant || input.goal || input.goalTokenBudget) return deny('Unsupported execution');
  const config = store.read();
  const task = config.scheduledTasks?.find(item => item.id === input.taskId);
  const target = input.targetSessionId ?? task?.targetSessionId;
  if (action === 'schedule.create' && !target) return deny('Existing session required');
  if (target) await owned(target, true);
  if (task && action === 'schedule.run' && (!target || target !== task.targetSessionId)) return deny('Invalid task target');
  check(target);
  const frame = {
    owner: store.owner, directory, project, target, allowed: true, config, op: action, input, id: input.taskId,
    fresh: store.fresh(), run: store.ticket(), now: store.now(),
  };
  function apply(request) {
    check(target);
    const child = spawnSync(store.client, [], {
      input: JSON.stringify(request), encoding: 'utf8', timeout: 5000, maxBuffer: 16777216,
    });
    if (child.status !== 0) return deny('Scheduler unavailable', 503);
    const [status, body, next, effect, frames] = JSON.parse(child.stdout);
    if (status === 202 && (action !== 'schedule.run' || !target || effect?.directory !== directory ||
        effect.id !== input.taskId || !effect.payload || next.scheduledTasks.find(item => item.id === effect.id)?.targetSessionId !== target)) {
      return deny('Invalid task admission');
    }
    check(target);
    if ((status < 400 || frames.length) && JSON.stringify(next) !== JSON.stringify(request.config)) store.commit(request.config, next);
    if (effect?.cancel) store.cancel(effect.cancel);
    for (const event of frames) store.publish(JSON.parse(event));
    if (status !== 202) return Response.json(body, { status });
    check(target);
    const ticket = { project, id: effect.id, run: frame.run };
    const receipt = store.enqueue(target, directory, effect.payload, ticket);
    if (receipt?.queued !== true) return deny('Queue acknowledgement unavailable', 503);
    const settle = result => apply({ ...frame, op: 'settle', id: effect.id, due: effect.due,
      config: store.read(), input: { sessionId: target, ...result } });
    const reply = settle({ status: 'queued', directory });
    if (!reply.ok) return reply;
    if (receipt.complete?.() === 'sent') {
      const completed = settle({ status: 'sent' });
      if (!completed.ok) return completed;
    }
    return reply;
  }
  return apply(frame);
}
