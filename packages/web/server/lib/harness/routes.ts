import express from 'express';
import type { z } from 'zod';
import type { Application, Response } from '../shared/http-contracts.js';
import type { JsonValue } from '../shared/json-values.js';
import { parseJsonRecord, parseJsonValue, parseQueryString } from '../shared/external-json.js';
import {
  ConfigureHarnessSessionRequestSchema,
  CreateHarnessSessionRequestSchema,
  HarnessArchiveRequestSchema,
  HarnessError,
  HarnessImportSessionRequestSchema,
  HarnessPromptRequestSchema,
  HarnessRequestResponseSchema,
  HarnessRewindRequestSchema,
  isHarnessError,
} from './contracts.js';
import type { HarnessRegistry } from './registry.js';
import type { HarnessSessionManager } from './session-manager.js';

const jsonBody = express.json({ limit: '10mb' });

const pathParam = (value: string | undefined, name: string): string => {
  if (!value) throw new HarnessError(400, 'INVALID_INPUT', `Missing path parameter: ${name}`);
  return value;
};

const parseInteger = (value: number | null, fallback: number, options: { min?: number; max?: number } = {}): number => {
  if (value === null) return fallback;
  if (!Number.isInteger(value)) throw new HarnessError(400, 'INVALID_INPUT', 'Expected an integer query parameter');
  const min = options.min ?? Number.MIN_SAFE_INTEGER;
  const max = options.max ?? Number.MAX_SAFE_INTEGER;
  if (value < min || value > max) throw new HarnessError(400, 'INVALID_INPUT', `Query parameter must be between ${min} and ${max}`);
  return value;
};

const parseIntegerQuery = (value: string | null, fallback: number, options: { min?: number; max?: number }): number => {
  if (value === null || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed)) throw new HarnessError(400, 'INVALID_INPUT', 'Expected an integer query parameter');
  return parseInteger(parsed, fallback, options);
};

const parseBody = <Schema extends z.ZodType>(schema: Schema, body: JsonValue | null): z.infer<Schema> => {
  const parsed = schema.safeParse(body ?? {});
  if (!parsed.success) {
    const message = parsed.error.issues.map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`).join('; ');
    throw new HarnessError(400, 'INVALID_INPUT', message || 'Invalid request body');
  }
  return parsed.data;
};

const sendError = (res: Response, cause: unknown): void => {
  if (isHarnessError(cause)) {
    res.status(cause.status).json(cause.toPayload());
    return;
  }
  const message = cause instanceof Error ? cause.message : String(cause);
  res.status(500).json({ code: 'HARNESS_OPERATION_FAILED', message });
};

export function registerHarnessRoutes(app: Application, dependencies: {
  registry: HarnessRegistry;
  sessions: HarnessSessionManager;
}): void {
  const { registry, sessions } = dependencies;

  app.get('/api/harnesses', async (req, res) => {
    try {
      const directory = parseQueryString(req.query?.directory) ?? undefined;
      res.json(await registry.listResponse(directory ? { directory } : {}));
    } catch (cause) {
      sendError(res, cause);
    }
  });

  app.get('/api/harnesses/:harnessId', async (req, res) => {
    try {
      const directory = parseQueryString(req.query?.directory) ?? undefined;
      res.json(await registry.getSnapshot(pathParam(req.params.harnessId, 'harnessId'), directory ? { directory } : {}));
    } catch (cause) {
      sendError(res, cause);
    }
  });

  app.post('/api/harnesses/:harnessId/refresh', jsonBody, async (req, res) => {
    try {
      const body = parseJsonRecord(parseJsonValue(req.body));
      const bodyDirectory = parseQueryString(body?.directory) ?? undefined;
      const directory = bodyDirectory ?? parseQueryString(req.query?.directory) ?? undefined;
      res.json(await registry.refresh(pathParam(req.params.harnessId, 'harnessId'), directory ? { directory } : {}));
    } catch (cause) {
      sendError(res, cause);
    }
  });

  app.get('/api/harnesses/:harnessId/catalog', async (req, res) => {
    try {
      const directory = parseQueryString(req.query?.directory) ?? undefined;
      res.json(await registry.getCatalog(pathParam(req.params.harnessId, 'harnessId'), directory ? { directory } : {}));
    } catch (cause) {
      sendError(res, cause);
    }
  });

  app.get('/api/harnesses/:harnessId/diagnostic', async (req, res) => {
    try {
      const directory = parseQueryString(req.query?.directory) ?? undefined;
      res.json(await registry.getDiagnostic(pathParam(req.params.harnessId, 'harnessId'), directory ? { directory } : {}));
    } catch (cause) {
      sendError(res, cause);
    }
  });

  app.get('/api/harness/importable-sessions', async (req, res) => {
    try {
      const harnessId = parseQueryString(req.query?.harnessId) ?? undefined;
      if (!harnessId) throw new HarnessError(400, 'INVALID_INPUT', 'harnessId is required');
      const directory = parseQueryString(req.query?.directory) ?? undefined;
      const query = parseQueryString(req.query?.query) ?? undefined;
      const limit = parseIntegerQuery(parseQueryString(req.query?.limit), 50, { min: 1, max: 200 });
      const input: Parameters<HarnessSessionManager['listImportableSessions']>[0] = { harnessId, limit };
      if (directory) input.directory = directory;
      if (query) input.query = query;
      res.json({ sessions: await sessions.listImportableSessions(input) });
    } catch (cause) {
      sendError(res, cause);
    }
  });

  app.post('/api/harness/sessions', jsonBody, async (req, res) => {
    try {
      const body = parseBody(CreateHarnessSessionRequestSchema, parseJsonValue(req.body));
      const input: Parameters<HarnessSessionManager['createSession']>[0] = {
        harnessId: body.harnessId,
        directory: body.directory,
      };
      if (body.id !== undefined) input.id = body.id;
      if (body.title !== undefined) input.title = body.title;
      if (body.model !== undefined) input.model = body.model;
      if (body.mode !== undefined) input.mode = body.mode;
      if (body.thinkingOption !== undefined) input.thinkingOption = body.thinkingOption;
      if (body.permissionMode !== undefined) input.permissionMode = body.permissionMode;
      if (body.options !== undefined) input.options = body.options;
      if (body.systemPrompt !== undefined) input.systemPrompt = body.systemPrompt;
      if (body.appendSystemPrompt !== undefined) input.appendSystemPrompt = body.appendSystemPrompt;
      if (body.skills !== undefined) input.skills = body.skills;
      if (body.mcpServers !== undefined) input.mcpServers = body.mcpServers;
      res.status(201).json(await sessions.createSession(input));
    } catch (cause) {
      sendError(res, cause);
    }
  });

  app.get('/api/harness/sessions', async (req, res) => {
    try {
      const directory = parseQueryString(req.query?.directory) ?? undefined;
      const harnessId = parseQueryString(req.query?.harnessId) ?? undefined;
      const archivedText = parseQueryString(req.query?.includeArchived);
      const includeArchived = archivedText === 'true' || archivedText === '1';
      const input: Parameters<HarnessSessionManager['listSessions']>[0] = { includeArchived };
      if (directory) input.directory = directory;
      if (harnessId) input.harnessId = harnessId;
      res.json({ sessions: await sessions.listSessions(input) });
    } catch (cause) {
      sendError(res, cause);
    }
  });

  app.post('/api/harness/sessions/import', jsonBody, async (req, res) => {
    try {
      const body = parseBody(HarnessImportSessionRequestSchema, parseJsonValue(req.body));
      res.status(201).json(await sessions.importSession(body));
    } catch (cause) {
      sendError(res, cause);
    }
  });

  app.get('/api/harness/sessions/:sessionId', async (req, res) => {
    try {
      res.json(await sessions.getSession(pathParam(req.params.sessionId, 'sessionId')));
    } catch (cause) {
      sendError(res, cause);
    }
  });

  app.patch('/api/harness/sessions/:sessionId', jsonBody, async (req, res) => {
    try {
      const body = parseBody(ConfigureHarnessSessionRequestSchema, parseJsonValue(req.body));
      const changes: Parameters<HarnessSessionManager['configure']>[1] = {};
      if (body.title !== undefined) changes.title = body.title;
      if (body.model !== undefined) changes.model = body.model;
      if (body.mode !== undefined) changes.mode = body.mode;
      if (body.thinkingOption !== undefined) changes.thinkingOption = body.thinkingOption;
      if (body.permissionMode !== undefined) changes.permissionMode = body.permissionMode;
      if (body.options !== undefined) changes.options = body.options;
      res.json(await sessions.configure(pathParam(req.params.sessionId, 'sessionId'), changes));
    } catch (cause) {
      sendError(res, cause);
    }
  });

  app.delete('/api/harness/sessions/:sessionId', async (req, res) => {
    try {
      await sessions.deleteSession(pathParam(req.params.sessionId, 'sessionId'));
      res.status(204).send();
    } catch (cause) {
      sendError(res, cause);
    }
  });

  app.get('/api/harness/sessions/:sessionId/timeline', async (req, res) => {
    try {
      const afterSeq = parseIntegerQuery(parseQueryString(req.query?.afterSeq), 0, { min: 0 });
      const limit = parseIntegerQuery(parseQueryString(req.query?.limit), 100, { min: 1, max: 500 });
      res.json(await sessions.getTimeline(pathParam(req.params.sessionId, 'sessionId'), { afterSeq, limit }));
    } catch (cause) {
      sendError(res, cause);
    }
  });

  app.post('/api/harness/sessions/:sessionId/prompt', jsonBody, async (req, res) => {
    try {
      const body = parseBody(HarnessPromptRequestSchema, parseJsonValue(req.body));
      const input: Parameters<HarnessSessionManager['prompt']>[1] = {
        delivery: body.delivery,
        content: body.content,
      };
      if (body.clientMessageId !== undefined) input.clientMessageId = body.clientMessageId;
      res.status(202).json(await sessions.prompt(pathParam(req.params.sessionId, 'sessionId'), input));
    } catch (cause) {
      sendError(res, cause);
    }
  });

  app.post('/api/harness/sessions/:sessionId/interrupt', async (req, res) => {
    try {
      res.json(await sessions.interrupt(pathParam(req.params.sessionId, 'sessionId')));
    } catch (cause) {
      sendError(res, cause);
    }
  });

  app.post('/api/harness/sessions/:sessionId/requests/:requestId/respond', jsonBody, async (req, res) => {
    try {
      const body = parseBody(HarnessRequestResponseSchema, parseJsonValue(req.body));
      const response: Parameters<HarnessSessionManager['respond']>[2] = { kind: body.kind };
      if (body.behavior !== undefined) response.behavior = body.behavior;
      if (body.message !== undefined) response.message = body.message;
      if (body.answers !== undefined) response.answers = body.answers;
      res.json(await sessions.respond(
        pathParam(req.params.sessionId, 'sessionId'),
        pathParam(req.params.requestId, 'requestId'),
        response,
      ));
    } catch (cause) {
      sendError(res, cause);
    }
  });

  app.post('/api/harness/sessions/:sessionId/rewind', jsonBody, async (req, res) => {
    try {
      const body = parseBody(HarnessRewindRequestSchema, parseJsonValue(req.body));
      res.json(await sessions.rewind(pathParam(req.params.sessionId, 'sessionId'), {
        targetItemId: body.targetItemId,
        scope: body.scope,
      }));
    } catch (cause) {
      sendError(res, cause);
    }
  });

  app.post('/api/harness/sessions/:sessionId/archive', jsonBody, async (req, res) => {
    try {
      const body = parseBody(HarnessArchiveRequestSchema, parseJsonValue(req.body));
      res.json(await sessions.archive(pathParam(req.params.sessionId, 'sessionId'), body));
    } catch (cause) {
      sendError(res, cause);
    }
  });
}
