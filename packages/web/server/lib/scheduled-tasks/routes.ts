import { asNonEmptyString } from '../shared/guards.js';
import { randomUUID } from 'node:crypto';
import { controlErrorFields } from '../openchamber-control/error.js';
import { hubServerIdOfRequest, wantsOwnState, markOwnOriginClient } from '../upstreams/own-origin.js';
import { registerToolView } from '../nodes/tool-view.js';
import { areRemoteMachinesBlocked } from '../enterprise-mode.js';
import type { ControlErrorFields } from '../openchamber-control/error.js';
import type { Application, Request, Response } from '../shared/http-contracts.js';
import type { createScheduledTasksRuntime } from './runtime.js';
import type { createProjectConfigRuntime } from '../projects/project-config.js';
import type { ScheduledTaskServiceDependencies } from './service.js';
import type { createNotificationEmitterRuntime } from '../notifications/emitter-runtime.js';

export interface ScheduledTaskEventClient extends Response {
  openchamberBrowserCapable?: boolean;
  openchamberConnectionId?: string;
}

export interface ScheduledTaskRouteDependencies extends ScheduledTaskServiceDependencies {
  projectConfigRuntime: ReturnType<typeof createProjectConfigRuntime>;
  scheduledTasksRuntime: ReturnType<typeof createScheduledTasksRuntime>;
  getOpenChamberEventClients: () => Set<ScheduledTaskEventClient>;
  writeSseEvent: ReturnType<typeof createNotificationEmitterRuntime>['writeSseEvent'];
  readWaitingPages: (sessionId: string) => readonly { id: string; sessionID: string; title: string }[];
  scheduledTaskService?: ReturnType<typeof createScheduledTaskService>;
}

interface TaskRequestBody {
  task?: unknown;
  candidates?: unknown;
  enabled?: unknown;
}

interface ScheduledTaskFailure {
  error: ControlErrorFields['message'];
  task?: ControlErrorFields['task'];
  busy?: ControlErrorFields['busy'];
}

export const CONTROL_STREAM_HEARTBEAT_INTERVAL_MS = 25_000;
export const CONTROL_STREAM_MIN_HEARTBEAT_INTERVAL_MS = 15_000;
export const CONTROL_STREAM_MAX_HEARTBEAT_INTERVAL_MS = 30_000;

export const resolveControlStreamHeartbeatIntervalMs = (requested: string | null): number => {
  const value = requested === null ? Number.NaN : Number(requested);
  if (!Number.isFinite(value)) return CONTROL_STREAM_HEARTBEAT_INTERVAL_MS;
  return Math.min(Math.max(value, CONTROL_STREAM_MIN_HEARTBEAT_INTERVAL_MS), CONTROL_STREAM_MAX_HEARTBEAT_INTERVAL_MS);
};

const isStatusCode = (value: unknown): value is number => Number.isInteger(value);
const isTaskBody = (value: unknown): value is TaskRequestBody => Boolean(value) && typeof value === 'object';
const parseProjectID = (req: Request) => asNonEmptyString(req?.params?.projectId);
const parseTaskID = (req: Request) => asNonEmptyString(req?.params?.taskId);

export const registerScheduledTaskRoutes = (app: Application, dependencies: ScheduledTaskRouteDependencies) => {
  const {
    scheduledTasksRuntime,
    getOpenChamberEventClients,
    writeSseEvent,
    readWaitingPages,
    scheduledTaskService = createScheduledTaskService(dependencies),
  } = dependencies;

  app.get('/api/projects/:projectId/scheduled-tasks', async (req, res) => {
    const projectID = parseProjectID(req);
    if (!projectID) {
      return res.status(400).json({ error: 'projectId is required' });
    }

    try {
      const tasks = await scheduledTaskService.list(projectID);
      return res.json({ tasks });
    } catch (error) {
      const fields = controlErrorFields(error);
      if (isStatusCode(fields?.statusCode)) return res.status(fields.statusCode).json({ error: fields.message });
      console.error('[ScheduledTasks] failed to load tasks:', error);
      return res.status(500).json({ error: 'Failed to load scheduled tasks' });
    }
  });

  app.put('/api/projects/:projectId/scheduled-tasks', async (req, res) => {
    const projectID = parseProjectID(req);
    if (!projectID) {
      return res.status(400).json({ error: 'projectId is required' });
    }

    const taskInput = isTaskBody(req.body) ? req.body.task : null;
    if (!isTaskBody(taskInput)) {
      return res.status(400).json({ error: 'task payload is required' });
    }

    try {
      return res.json(await scheduledTaskService.upsert(projectID, taskInput, { origin: 'user' }));
    } catch (error) {
      const fields = controlErrorFields(error);
      if (isStatusCode(fields?.statusCode)) return res.status(fields.statusCode).json({ error: fields.message });
      const message = error instanceof Error ? error.message : 'Failed to save scheduled task';
      const statusCode = message.toLowerCase().includes('required') || message.toLowerCase().includes('invalid')
        ? 400
        : 500;
      if (statusCode === 500) {
        console.error('[ScheduledTasks] failed to save task:', error);
      }
      return res.status(statusCode).json({ error: message });
    }
  });

  app.post('/api/projects/:projectId/scheduled-tasks/targets/eligible', async (req, res) => {
    const projectID = parseProjectID(req);
    if (!projectID) {
      return res.status(400).json({ error: 'projectId is required' });
    }
    const body: TaskRequestBody | undefined = req.body == null ? undefined : Object(req.body);
    const candidates = req.body && Array.isArray(body?.candidates) ? body.candidates : null;
    if (!candidates || candidates.length > 500) {
      return res.status(400).json({ error: 'candidates must be an array of at most 500 entries' });
    }
    if (!scheduledTasksRuntime?.listEligibleTargets) {
      return res.status(503).json({ error: 'Eligible target resolution is unavailable' });
    }

    try {
      const eligible = await scheduledTasksRuntime.listEligibleTargets(projectID, candidates);
      return res.json({ eligible });
    } catch (error) {
      const fields = controlErrorFields(error);
      if (isStatusCode(fields?.statusCode)) return res.status(fields.statusCode).json({ error: fields.message });
      console.error('[ScheduledTasks] failed to resolve eligible targets:', error);
      return res.status(500).json({ error: 'Failed to resolve eligible targets' });
    }
  });

  app.delete('/api/projects/:projectId/scheduled-tasks/:taskId', async (req, res) => {
    const projectID = parseProjectID(req);
    const taskID = parseTaskID(req);
    if (!projectID) {
      return res.status(400).json({ error: 'projectId is required' });
    }
    if (!taskID) {
      return res.status(400).json({ error: 'taskId is required' });
    }

    try {
      return res.json({ tasks: await scheduledTaskService.remove(projectID, taskID, { origin: 'user' }) });
    } catch (error) {
      const fields = controlErrorFields(error);
      if (isStatusCode(fields?.statusCode)) return res.status(fields.statusCode).json({ error: fields.message });
      console.error('[ScheduledTasks] failed to delete task:', error);
      return res.status(500).json({ error: 'Failed to delete scheduled task' });
    }
  });

  app.patch('/api/projects/:projectId/scheduled-tasks/:taskId/loop-file', async (req, res) => {
    const projectID = parseProjectID(req);
    const taskID = parseTaskID(req);
    if (!projectID) return res.status(400).json({ error: 'projectId is required' });
    if (!taskID) return res.status(400).json({ error: 'taskId is required' });
    try {
      const body: TaskRequestBody | undefined = req.body == null ? undefined : Object(req.body);
      const task = await scheduledTaskService.setLoopEnabled(projectID, taskID, body?.enabled);
      return res.json({ task });
    } catch (error) {
      const fields = controlErrorFields(error);
      if (isStatusCode(fields?.statusCode)) return res.status(fields.statusCode).json({ error: fields.message });
      console.error('[ScheduledTasks] failed to update loop file:', error);
      return res.status(500).json({ error: 'Failed to update loop file' });
    }
  });

  app.delete('/api/projects/:projectId/scheduled-tasks/:taskId/loop-file', async (req, res) => {
    const projectID = parseProjectID(req);
    const taskID = parseTaskID(req);
    if (!projectID) return res.status(400).json({ error: 'projectId is required' });
    if (!taskID) return res.status(400).json({ error: 'taskId is required' });
    try {
      return res.json({ tasks: await scheduledTaskService.removeLoopFile(projectID, taskID) });
    } catch (error) {
      const fields = controlErrorFields(error);
      if (isStatusCode(fields?.statusCode)) return res.status(fields.statusCode).json({ error: fields.message });
      console.error('[ScheduledTasks] failed to delete loop file:', error);
      return res.status(500).json({ error: 'Failed to delete loop file' });
    }
  });

  app.post('/api/projects/:projectId/scheduled-tasks/:taskId/run', async (req, res) => {
    const projectID = parseProjectID(req);
    const taskID = parseTaskID(req);
    if (!projectID) {
      return res.status(400).json({ error: 'projectId is required' });
    }
    if (!taskID) {
      return res.status(400).json({ error: 'taskId is required' });
    }

    try {
      return res.json({ ok: true, ...await scheduledTaskService.run(projectID, taskID, { restoreArchived: true }) });
    } catch (error) {
      const fields = controlErrorFields(error);
      if (isStatusCode(fields?.statusCode)) {
        const response = res.status(fields.statusCode);
        const failure: ScheduledTaskFailure = {
          error: fields.message,
        };
        if (fields.task) failure.task = fields.task;
        if (fields.busy) failure.busy = fields.busy;
        return response.json(failure);
      }
      console.error('[ScheduledTasks] failed to run task:', error);
      return res.status(500).json({ error: 'Failed to run scheduled task' });
    }
  });

  app.get('/api/openchamber/scheduled-tasks/counts', async (_req, res) => {
    try {
      return res.json({ counts: await scheduledTaskService.counts() });
    } catch (error) {
      console.error('[ScheduledTasks] failed to count scheduled tasks:', error);
      return res.status(500).json({ error: 'Failed to count scheduled tasks' });
    }
  });

  app.get('/api/openchamber/scheduled-tasks/status', async (_req, res) => {
    try {
      return res.json(await scheduledTaskService.status());
    } catch (error) {
      console.error('[ScheduledTasks] failed to resolve scheduled task status:', error);
      return res.status(500).json({ error: 'Failed to resolve scheduled task status' });
    }
  });

  app.get(['/api/openchamber/events', '/api/openchamber/sessions/:toolSession/tool-events'], async (req, res) => {
    const client: ScheduledTaskEventClient = res;
    if (await wantsOwnState(req)) markOwnOriginClient(res);
    let pages: { id: string; title: string }[] | undefined;
    if (req.params.toolSession !== undefined) {
      const id = asNonEmptyString(req.params.toolSession);
      const hub = hubServerIdOfRequest(req);
      if (!hub || !id || !/^ses_[A-Za-z0-9]{8,64}$/.test(id)) {
        return res.status(403).json({ error: 'A tool view needs a paired hub and a session.' });
      }
      req.once('close', registerToolView(client, id, hub));
      if (!areRemoteMachinesBlocked()) pages = readWaitingPages(id).map((page) => ({ id: page.id, title: page.title }));
    }
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    client.openchamberBrowserCapable = req.query?.browser === '1';
    client.openchamberConnectionId = randomUUID();

    const clients = getOpenChamberEventClients();
    clients.add(res);

    try {
      writeSseEvent(res, {
        type: 'openchamber:event-stream-ready',
        properties: {
          connectedAt: Date.now(),
          connectionId: client.openchamberConnectionId,
          pages,
        },
      });
    } catch {
      void 0;
    }

    const stopHeartbeat = startAlignedInterval(() => {
      try {
        writeSseEvent(res, {
          type: 'openchamber:heartbeat',
          properties: {
            timestamp: Date.now(),
          },
        });
      } catch {
        stopHeartbeat();
        clients.delete(res);
      }
    }, resolveControlStreamHeartbeatIntervalMs(asNonEmptyString(req.query?.heartbeat)));

    req.on('close', () => {
      stopHeartbeat();
      clients.delete(res);
    });
  });
};
import { createScheduledTaskService } from './service.js';
import { startAlignedInterval } from '../event-stream/aligned-interval.js';
