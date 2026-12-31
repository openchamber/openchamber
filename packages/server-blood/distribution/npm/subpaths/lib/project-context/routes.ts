import express from 'express';
import { z } from 'zod';
import type * as API from '../../../contracts/lib/project-context/routes.js';
import type { RequestHandler, Response } from '../shared/http-contracts.js';
import { isRecord } from '../shared/guards.js';
import { isBoolean, isNoteSource, isText } from './contracts.js';
import { PLAN_FILE_MAX_BYTES, PLAN_FILE_TOO_LARGE } from './plan-file.js';
import { withProjectContextUserOrigin } from './runtime.js';

export type { ProjectContextRouteDependencies } from '../../../contracts/lib/project-context/routes.js';

const json = express.json({ limit: '1mb' });
const save = express.json({ limit: 12 * PLAN_FILE_MAX_BYTES + 1024 });
const user: RequestHandler = (_req, _res, next) => withProjectContextUserOrigin(next);
const failure = z.object({ status: z.literal([400, 404, 409, 413]) });
const todo = z.looseObject({ id: z.string(), text: z.string(), completed: z.boolean().optional(), createdAt: z.number().optional() });
const bad = (res: Response, error = 'Body must be an object') => res.status(400).json({ error });
const missing = (res: Response, name = 'Plan') => res.status(404).json({ error: `${name} not found` });
type Runtime = API.ProjectContextRouteDependencies['projectContextRuntime'];
type PlanResult = Awaited<ReturnType<Runtime['readPlan' | 'setPlanPinned' | 'updatePlan' | 'sharePlan' | 'unsharePlan']>>;
const planResult = (res: Response, result: PlanResult) => result ? res.json(result) : missing(res);
function route(action: string, handler: RequestHandler): RequestHandler {
  return async (req, res, next) => {
    try { return await handler(req, res, next); }
    catch (cause) {
      const fallback = `Failed to ${action}`;
      const error = cause instanceof Error ? cause.message : fallback;
      const status = failure.safeParse(cause).data?.status;
      if (status) {
        const large = cause instanceof Error && 'code' in cause && cause.code === PLAN_FILE_TOO_LARGE;
        return res.status(status).json(large ? { error, code: PLAN_FILE_TOO_LARGE } : { error });
      }
      if (error.includes('is required') || error.includes('unsupported characters')) return bad(res, error);
      return res.status(500).json({ error: error || fallback });
    }
  };
}
const base = '/api/project-context/:projectId';
const todos = `${base}/todos`;
const notes = `${base}/notes`;
const plans = `${base}/plans`;
const planPath = `${plans}/:planId`;
export const registerProjectContextRoutes: typeof API.registerProjectContextRoutes = (app, { projectContextRuntime: runtime }) => {
  app.get(base, route('read project context', async ({ params }, res) => res.json(await runtime.readContext(params.projectId))));
  app.put(todos, json, user, route('save project todos', async ({ params, body }, res) => {
    if (!isRecord(body)) return bad(res);
    if (!Array.isArray(body.todos) || !body.todos.every(item => todo.safeParse(item).success)) {
      return bad(res, 'todos must be an array of todo items');
    }
    if (body.store !== undefined && !/^(local|repository):/.test(`${body.store}`)) {
      return bad(res, 'store must be the notesTodosStore token of a read');
    }
    return res.json(await runtime.saveTodos(params.projectId, body.todos, { store: body.store }));
  }));
  app.post(todos, json, user, route('create todo', async ({ params, body }, res) => {
    if (!isRecord(body) || !isText(body.text)) return bad(res, 'text must be a string');
    const { id, text, planId, dependsOn } = body;
    if (id !== undefined && !isText(id)) return bad(res, 'id must be a string');
    const { context } = await runtime.createTodo(params.projectId, { id, text, planId, dependsOn });
    return res.status(201).json(context);
  }));
  app.patch(`${todos}/:todoId`, json, user, route('update todo', async ({ params, body }, res) => {
    if (!isRecord(body)) return bad(res);
    const { text, completed, planId, dependsOn } = body;
    if (text !== undefined && !isText(text)) return bad(res, 'text must be a string');
    if (completed !== undefined && !isBoolean(completed)) return bad(res, 'completed must be a boolean');
    return res.json(await runtime.updateTodo(params.projectId, params.todoId, { text, completed, planId, dependsOn }));
  }));
  app.delete(`${todos}/:todoId`, user, route('delete todo', async ({ params }, res) =>
    res.json(await runtime.deleteTodo(params.projectId, params.todoId))));
  app.post(notes, json, user, route('create note', async ({ params, body }, res) => {
    if (!isRecord(body)) return bad(res);
    const { source, origin, planId } = body;
    if (!isText(body.body)) return bad(res, 'body must be a string');
    if (source !== undefined && !isNoteSource(source)) return bad(res, 'source must be manual, selection, or agent');
    if (origin !== undefined && !isRecord(origin)) return bad(res, 'origin must be an object');
    const { note, context } = await runtime.createNote(params.projectId, { body: body.body, source, origin, planId });
    return res.status(201).json({ note, context });
  }));
  app.patch(`${notes}/:noteId`, json, user, route('save note', async ({ params, body }, res) => {
    if (!isRecord(body)) return bad(res);
    const { body: text, pinned, planId } = body;
    if (text !== undefined && !isText(text)) return bad(res, 'body must be a string');
    if (pinned !== undefined && !isBoolean(pinned)) return bad(res, 'pinned must be a boolean');
    const result = await runtime.updateNote(params.projectId, params.noteId, {
      planId, ...(text !== undefined && { body: text }), ...(pinned !== undefined && { pinned }),
    });
    return result ? res.json(result) : missing(res, 'Note');
  }));
  app.delete(`${notes}/:noteId`, user, route('delete note', async ({ params }, res) => {
    const { deleted, context } = await runtime.deleteNote(params.projectId, params.noteId);
    return deleted ? res.json(context) : missing(res, 'Note');
  }));
  app.get(planPath, route('read plan', async ({ params }, res) =>
    planResult(res, await runtime.readPlan(params.projectId, params.planId))));
  app.patch(planPath, json, user, route('update plan', async ({ params, body }, res) => {
    if (!isRecord(body) || !isBoolean(body.pinned)) return bad(res, 'pinned must be a boolean');
    return planResult(res, await runtime.setPlanPinned(params.projectId, params.planId, body.pinned));
  }));
  app.put(planPath, save, user, route('save plan', async ({ params, body }, res) => {
    if (!isRecord(body)) return bad(res);
    if (!isText(body.raw)) return bad(res, 'raw must be a string');
    return planResult(res, await runtime.updatePlan(params.projectId, params.planId, { raw: body.raw }, { expectedRaw: body.expectedRaw }));
  }));
  app.post(plans, json, user, route('create plan', async ({ params, body }, res) => {
    if (!isRecord(body)) return bad(res);
    if (!isText(body.body)) return bad(res, 'body must be a string');
    if (body.title !== undefined && !isText(body.title)) return bad(res, 'title must be a string');
    const { plan, context } = await runtime.createPlan(params.projectId, { title: body.title ?? '', body: body.body });
    return res.status(201).json({ plan, context });
  }));
  app.put(`${planPath}/session`, json, route('link plan to session', async ({ params, body }, res) => {
    if (!isRecord(body) || !(body.sessionId === null || isText(body.sessionId))) return bad(res, 'sessionId must be a string or null');
    const result = await runtime.setPlanSession(params.projectId, params.planId, { sessionId: body.sessionId });
    return result?.plan ? res.json(result) : missing(res);
  }));
  for (const action of ['share', 'unshare'] as const) {
    app.post(`${planPath}/${action}`, user, route(`${action} plan`, async ({ params }, res) =>
      planResult(res, await runtime[`${action}Plan`](params.projectId, params.planId))));
  }
  app.delete(planPath, user, route('delete plan', async ({ params }, res) => {
    const { deleted, context } = await runtime.deletePlan(params.projectId, params.planId);
    return deleted ? res.json(context) : missing(res);
  }));
};
