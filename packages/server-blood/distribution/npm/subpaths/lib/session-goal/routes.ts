import { hasProperties, isRecord } from '../shared/object-guards.js';
import { deleteObjective, readObjective, writeObjective } from './objectives.js';
import { parseGoalMetadata } from './runtime.js';
import type { registerSessionGoalRoutes as Register } from '../../../contracts/lib/session-goal/routes.js';
import type { Request } from '../shared/http-contracts.js';
import type { ObjectiveContent } from '../../../contracts/lib/session-goal/objectives.js';

type GoalRequest = Request<ObjectiveContent | undefined, { sessionId: string }>;
export const registerSessionGoalRoutes: typeof Register = (app, { getMetadata }) => {
  const path = '/api/goals/objective/:sessionId';
  app.put(path, async ({ body, params: { sessionId } }: GoalRequest, res) => {
    try {
      const { content, goalId } = isRecord(body) ? body : {};
      if (goalId !== undefined) {
        const goal = parseGoalMetadata(await getMetadata(sessionId));
        if (goal?.id !== goalId || goal.status === 'complete') {
          res.status(409).json({ error: 'goal changed' });
          return;
        }
      }
      await writeObjective(sessionId, content);
      res.json(goalId === undefined ? { ok: true } : { ok: true, goalId });
    } catch (error) {
      const status = Number(hasProperties(error) && error.statusCode) || 500;
      if (status >= 500) console.error('Failed to write goal objective:', error);
      res.status(status).json({ error: (hasProperties(error) && error.message) || 'Failed to write goal objective' });
    }
  });
  app.get(path, async ({ params }: GoalRequest, res) => {
    const content = await readObjective(params.sessionId);
    if (content === null) res.status(404).json({ error: 'objective not found' });
    else res.json({ content });
  });
  app.delete(path, async ({ params }: GoalRequest, res) => {
    await deleteObjective(params.sessionId);
    res.json({ ok: true });
  });
};
