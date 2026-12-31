import { isInteger } from '../shared/object-guards.js';
import { randomUUID } from 'node:crypto';
import type * as API from '../../../contracts/lib/scheduled-tasks/routes.js';
import type { Request, Response } from '../../../contracts/lib/shared/http-contracts.js';
import { binding } from '../../native.js';
import { asNonEmptyString, isRecord } from '../shared/guards.js';
import { controlErrorFields, OpenChamberControlError } from '../openchamber-control/error.js';
import { hubServerIdOfRequest, wantsOwnState, markOwnOriginClient } from '../upstreams/own-origin.js';
import { registerToolView } from '../nodes/tool-view.js';
import { areRemoteMachinesBlocked } from '../enterprise-mode.js';
import { startAlignedInterval } from '../event-stream/aligned-interval.js';
import { createScheduledTaskService } from './service.js';
export type { ScheduledTaskEventClient, ScheduledTaskRouteDependencies } from '../../../contracts/lib/scheduled-tasks/routes.js';

export const CONTROL_STREAM_HEARTBEAT_INTERVAL_MS = 25000;
export const CONTROL_STREAM_MIN_HEARTBEAT_INTERVAL_MS = 15000;
export const CONTROL_STREAM_MAX_HEARTBEAT_INTERVAL_MS = 30000;
export const resolveControlStreamHeartbeatIntervalMs = binding<typeof API.resolveControlStreamHeartbeatIntervalMs>('mqSchedule.heartbeat');

type Body = { task?: unknown; candidates?: unknown; enabled?: unknown };
type Action<Result> = (id: string, key: string, body: Body) => Promise<Result>;
const handler = <Result>(kind: 'project' | 'task' | 'save' | 'run' | 'global', fallback: string, action: Action<Result>) => async (req: Request, res: Response) => {
  const id = asNonEmptyString(req.params?.projectId);
  const key = asNonEmptyString(req.params?.taskId);
  if (kind !== 'global' && !id) return res.status(400).json({ error: 'projectId is required' });
  if ((kind === 'task' || kind === 'run') && !key) return res.status(400).json({ error: 'taskId is required' });
  const body: Body = isRecord(req.body) ? req.body : {};
  try { return res.json(await action(id ?? '', key ?? '', body)); }
  catch (error) {
    const fields = controlErrorFields(error);
    if (kind !== 'global' && fields && isInteger(fields.statusCode)) {
      const details = kind === 'run' ? { ...Boolean(fields.task) && { task: fields.task }, ...fields.busy && { busy: fields.busy } } : {};
      return res.status(fields.statusCode).json({ error: fields.message, ...details });
    }
    const message = kind === 'save' && error instanceof Error ? error.message : fallback;
    const status = kind === 'save' && /required|invalid/i.test(message) ? 400 : 500;
    if (status === 500) console.error(`[ScheduledTasks] ${fallback}:`, error);
    return res.status(status).json({ error: message });
  }
};

export const registerScheduledTaskRoutes: typeof API.registerScheduledTaskRoutes = (app, deps) => {
  const { scheduledTaskService: service = createScheduledTaskService(deps), scheduledTasksRuntime: scheduler,
    getOpenChamberEventClients, writeSseEvent, readWaitingPages } = deps;
  const tasks = '/api/projects/:projectId/scheduled-tasks';
  const task = `${tasks}/:taskId`;
  app.get(tasks, handler('project', 'Failed to load scheduled tasks', async id => ({ tasks: await service.list(id) })));
  app.put(tasks, handler('save', 'Failed to save scheduled task', (id, _, body) => {
    if (!isRecord(body.task)) throw new OpenChamberControlError('task payload is required', 400);
    return service.upsert(id, body.task, { origin: 'user' });
  }));
  app.post(`${tasks}/targets/eligible`, handler('project', 'Failed to resolve eligible targets', async (id, _, { candidates }) => {
    if (!Array.isArray(candidates) || candidates.length > 500) throw new OpenChamberControlError('candidates must be an array of at most 500 entries', 400);
    if (!scheduler?.listEligibleTargets) throw new OpenChamberControlError('Eligible target resolution is unavailable', 503);
    return { eligible: await scheduler.listEligibleTargets(id, candidates) };
  }));
  app.delete(task, handler('task', 'Failed to delete scheduled task', async (id, key) => ({ tasks: await service.remove(id, key, { origin: 'user' }) })));
  app.patch(`${task}/loop-file`, handler('task', 'Failed to update loop file', async (id, key, body) => ({ task: await service.setLoopEnabled(id, key, body.enabled) })));
  app.delete(`${task}/loop-file`, handler('task', 'Failed to delete loop file', async (id, key) => ({ tasks: await service.removeLoopFile(id, key) })));
  app.post(`${task}/run`, handler('run', 'Failed to run scheduled task', async (id, key) => ({ ok: true, ...await service.run(id, key, { restoreArchived: true }) })));
  app.get('/api/openchamber/scheduled-tasks/counts', handler('global', 'Failed to count scheduled tasks', async () => ({ counts: await service.counts() })));
  app.get('/api/openchamber/scheduled-tasks/status', handler('global', 'Failed to resolve scheduled task status', () => service.status()));
  app.get(['/api/openchamber/events', '/api/openchamber/sessions/:toolSession/tool-events'], async (req, res) => {
    const client: API.ScheduledTaskEventClient = res;
    if (await wantsOwnState(req)) markOwnOriginClient(client);
    let pages;
    if (req.params.toolSession !== undefined) {
      const session = asNonEmptyString(req.params.toolSession);
      const hub = hubServerIdOfRequest(req);
      if (!hub || !session || !/^ses_[A-Za-z0-9]{8,64}$/.test(session)) return res.status(403).json({ error: 'A tool view needs a paired hub and a session.' });
      req.once('close', registerToolView(client, session, hub));
      if (!areRemoteMachinesBlocked()) pages = readWaitingPages(session).map(({ id, title }) => ({ id, title }));
    }
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    client.openchamberBrowserCapable = req.query?.browser === '1';
    client.openchamberConnectionId = randomUUID();
    const clients = getOpenChamberEventClients();
    clients.add(client);
    try {
      writeSseEvent(client, { type: 'openchamber:event-stream-ready', properties: { connectedAt: Date.now(), connectionId: client.openchamberConnectionId, pages } });
    } catch { void 0; }
    function close() { stop(); clients.delete(client); }
    const stop = startAlignedInterval(() => {
      try { writeSseEvent(client, { type: 'openchamber:heartbeat', properties: { timestamp: Date.now() } }); }
      catch { close(); }
    }, resolveControlStreamHeartbeatIntervalMs(asNonEmptyString(req.query?.heartbeat)));
    req.on('close', close);
  });
};
