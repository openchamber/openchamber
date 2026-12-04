import { z } from 'zod';

import type { Application, Request, Response } from '../../shared/http-contracts.js';
import type { JsonValue } from '../../shared/json-values.js';
import type { createBindingService } from '../../source-control/binding-service.js';
import type { createNetworkOperations } from '../network-operations.js';
import {
  getQuickPushConflictFileDetail,
  getQuickPushConflictState,
  resolveQuickPushConflictFile,
  revertQuickPushConflictResolution,
} from './conflicts.js';
import { runQuickPushCommit, type QuickPushCommitInput } from './commit.js';
import { runQuickPushCommitPlanner, type QuickPushCommitPlannerInput } from './planner.js';
import { runQuickPushPublish, type QuickPushPublishPlan } from './publish.js';
import { runQuickPushSync, type QuickPushFetchRequest } from './sync.js';
import { runQuickPushTargetPlanner, type QuickPushTargetPlannerInput } from './target.js';
import { runQuickPushPreflight } from './preflight.js';
import {
  QuickPushCommitError,
  QuickPushConflictError,
  QuickPushPlannerError,
  QuickPushPreflightError,
  QuickPushPublishError,
  QuickPushSyncError,
  type QuickPushConflictResolution,
  type QuickPushPublishAuthority,
  type QuickPushPublishRequest,
} from './types.js';

export interface QuickPushRouteDependencies {
  networkOperations?: ReturnType<typeof createNetworkOperations> | undefined;
  getSourceControlBinding?: ReturnType<typeof createBindingService>['get'] | undefined;
}

class QuickPushRouteError extends Error {
  readonly code: string;

  readonly statusCode: number;

  constructor(code: string, message: string, statusCode: number) {
    super(message);
    this.name = 'QuickPushRouteError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

const directorySchema = z.string().trim().min(1);

const preflightSchema = z.object({ directory: directorySchema });

const commitPlanSchema = z.object({
  directory: directorySchema,
  changedFiles: z.array(z.string()),
  preferredProviderID: z.string().optional(),
  preferredModelID: z.string().optional(),
});

const pushTargetSchema = z.object({
  directory: directorySchema,
  branch: z.string(),
  tracking: z.string(),
  remotes: z.array(z.string()),
  preferredProviderID: z.string().optional(),
  preferredModelID: z.string().optional(),
});

const commitSchema = z.object({
  directory: directorySchema,
  subject: z.string(),
  files: z.array(z.string()),
  expectedHead: z.string().nullable().optional(),
});

const syncSchema = z.object({
  directory: directorySchema,
  localBranch: z.string(),
  remoteBranch: z.string(),
  remoteName: z.string(),
});

const publishSchema = z.object({
  directory: directorySchema,
  localBranch: z.string(),
  expectedHead: z.string(),
  target: z.object({
    remote: z.string(),
    branch: z.string(),
  }),
});

const conflictQuerySchema = z.object({
  directory: directorySchema,
  path: z.string().trim().min(1),
});

const conflictResolveSchema = z.object({
  directory: directorySchema,
  path: z.string().trim().min(1),
  side: z.enum(['ours', 'theirs', 'delete', 'result']),
  content: z.string().optional(),
});

const conflictRevertSchema = z.object({
  directory: directorySchema,
  path: z.string().trim().min(1),
});

const isQuickPushKnownError = (value: unknown): value is
  | QuickPushPreflightError
  | QuickPushPlannerError
  | QuickPushCommitError
  | QuickPushPublishError
  | QuickPushSyncError
  | QuickPushConflictError => (
  value instanceof QuickPushPreflightError
  || value instanceof QuickPushPlannerError
  || value instanceof QuickPushCommitError
  || value instanceof QuickPushPublishError
  || value instanceof QuickPushSyncError
  || value instanceof QuickPushConflictError
);

const statusForCode = (code: string): number => {
  if (code === 'CONTENT_TOO_LARGE') return 413;
  if (code === 'STALE_HEAD' || code === 'UNKNOWN_REMOTE' || code === 'UNSAFE_TRUNK_TARGET'
    || code === 'NOT_CONFLICTED' || code.startsWith('QUICK_PUSH_BINDING')) return 409;
  if (code === 'INVALID_PATH' || code === 'INVALID_REQUEST' || code === 'DIRECTORY_REQUIRED'
    || code === 'NO_FILES' || code === 'SUBJECT_REQUIRED' || code === 'CONFLICT_MARKERS'
    || code === 'INVALID_PUSH_TARGET') return 400;
  return 500;
};

const sendQuickPushError = <Value>(res: Response, error: Value) => {
  if (isQuickPushKnownError(error)) {
    return res.status(statusForCode(error.code)).json({ error: error.message, code: error.code });
  }
  if (error instanceof QuickPushRouteError) {
    return res.status(error.statusCode).json({ error: error.message, code: error.code });
  }
  const message = error instanceof Error ? error.message : String(error);
  return res.status(500).json({ error: message || 'Quick push failed', code: 'QUICK_PUSH_FAILED' });
};

const toJsonValue = (request: QuickPushPublishRequest | QuickPushFetchRequest): JsonValue => (
  JSON.parse(JSON.stringify(request))
);

interface QuickPushTerminalSnapshot {
  state: string;
  error?: {
    code: string;
    message: string;
  };
}

const executeTerminal = async (
  operations: ReturnType<typeof createNetworkOperations>,
  operationId: string,
) => {
  const snapshot = await operations.execute(operationId);
  const terminal: QuickPushTerminalSnapshot = { state: snapshot.state };
  if (snapshot.error) terminal.error = { code: snapshot.error.code, message: snapshot.error.message };
  return terminal;
};

const resolveAuthority = async (
  deps: QuickPushRouteDependencies,
  directory: string,
  remoteName: string,
  endpointKind: 'fetch' | 'push',
): Promise<QuickPushPublishAuthority> => {
  if (!(deps.getSourceControlBinding instanceof Function)) {
    throw new QuickPushRouteError('QUICK_PUSH_BINDING_REQUIRED', 'Repository binding is unavailable', 501);
  }
  const requestedRemote = remoteName.trim();
  if (!requestedRemote) {
    throw new QuickPushRouteError('QUICK_PUSH_BINDING_REQUIRED', 'A remote name is required', 400);
  }
  const read = await deps.getSourceControlBinding(directory);
  const binding = read.binding;
  const repositoryRemote = read.repository.remotes.find((candidate) => candidate.name === requestedRemote);
  if (!binding) {
    if (!repositoryRemote) {
      throw new QuickPushRouteError('QUICK_PUSH_BINDING_REMOTE_MISSING', `Remote is not bound: ${requestedRemote}`, 409);
    }
    const remoteEndpoint = repositoryRemote[endpointKind];
    if (!remoteEndpoint.fingerprint) {
      throw new QuickPushRouteError('QUICK_PUSH_BINDING_UNREADY', `Remote is not ready: ${requestedRemote}`, 409);
    }
    return {
      repositoryId: read.repository.repositoryId,
      bindingRevision: read.revision,
      configRevision: read.repository.configRevision,
      remote: { name: requestedRemote, endpoint: remoteEndpoint },
      transportMode: 'system',
    };
  }
  if (binding.repositoryId !== read.repository.repositoryId
    || binding.configRevision !== read.repository.configRevision) {
    throw new QuickPushRouteError('QUICK_PUSH_BINDING_STALE', 'Repository binding changed; refresh and retry', 409);
  }
  const remote = binding.remotes.find((candidate) => candidate.name === requestedRemote);
  if (!remote) {
    throw new QuickPushRouteError('QUICK_PUSH_BINDING_REMOTE_MISSING', `Remote is not bound: ${requestedRemote}`, 409);
  }
  const endpoint = endpointKind === 'fetch' ? remote.fetch : remote.push;
  if (remote.readiness !== 'ready' || !repositoryRemote
    || endpoint.fingerprint !== repositoryRemote[endpointKind].fingerprint
    || endpoint.displayUrl !== repositoryRemote[endpointKind].displayUrl) {
    throw new QuickPushRouteError('QUICK_PUSH_BINDING_UNREADY', `Remote is not ready: ${requestedRemote}`, 409);
  }
  if (endpointKind === 'push' && remote.mode === 'anonymous') {
    throw new QuickPushRouteError('QUICK_PUSH_BINDING_ANONYMOUS', 'Anonymous Git transport is read-only', 409);
  }
  return {
    repositoryId: binding.repositoryId,
    bindingRevision: binding.revision,
    configRevision: read.repository.configRevision,
    remote: { name: remote.name, endpoint },
    transportMode: remote.mode,
  };
};

const requireNetworkOperations = (deps: QuickPushRouteDependencies): ReturnType<typeof createNetworkOperations> => {
  if (!deps.networkOperations) {
    throw new QuickPushRouteError('RUNTIME_UNSUPPORTED', 'Git network operations are unavailable', 501);
  }
  return deps.networkOperations;
};

const parseBody = <Schema extends z.ZodTypeAny>(
  schema: Schema,
  req: Request,
  res: Response,
): z.infer<Schema> | null => {
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid quick push request', code: 'INVALID_REQUEST' });
    return null;
  }
  return parsed.data;
};

const parseQuery = <Schema extends z.ZodTypeAny>(
  schema: Schema,
  req: Request,
  res: Response,
): z.infer<Schema> | null => {
  const parsed = schema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid quick push query', code: 'INVALID_REQUEST' });
    return null;
  }
  return parsed.data;
};

export function registerQuickPushRoutes(app: Application, deps: QuickPushRouteDependencies = {}) {
  app.post('/api/git/quick-push/preflight', async (req, res) => {
    const body = parseBody(preflightSchema, req, res);
    if (!body) return;
    try {
      return res.json(await runQuickPushPreflight(body.directory));
    } catch (error) {
      return sendQuickPushError(res, error);
    }
  });

  app.post('/api/git/quick-push/commit-plan', async (req, res) => {
    const body = parseBody(commitPlanSchema, req, res);
    if (!body) return;
    try {
      const input: QuickPushCommitPlannerInput = {
        directory: body.directory,
        changedFiles: body.changedFiles,
      };
      if (body.preferredProviderID) input.preferredProviderID = body.preferredProviderID;
      if (body.preferredModelID) input.preferredModelID = body.preferredModelID;
      return res.json(await runQuickPushCommitPlanner(input));
    } catch (error) {
      return sendQuickPushError(res, error);
    }
  });

  app.post('/api/git/quick-push/push-target', async (req, res) => {
    const body = parseBody(pushTargetSchema, req, res);
    if (!body) return;
    try {
      const input: QuickPushTargetPlannerInput = {
        directory: body.directory,
        branch: body.branch,
        tracking: body.tracking,
        remotes: body.remotes,
      };
      if (body.preferredProviderID) input.preferredProviderID = body.preferredProviderID;
      if (body.preferredModelID) input.preferredModelID = body.preferredModelID;
      return res.json(await runQuickPushTargetPlanner(input));
    } catch (error) {
      return sendQuickPushError(res, error);
    }
  });

  app.post('/api/git/quick-push/commit', async (req, res) => {
    const body = parseBody(commitSchema, req, res);
    if (!body) return;
    try {
      const input: QuickPushCommitInput = {
        directory: body.directory,
        subject: body.subject,
        files: body.files,
      };
      if (body.expectedHead !== undefined) input.expectedHead = body.expectedHead;
      return res.json(await runQuickPushCommit(input));
    } catch (error) {
      return sendQuickPushError(res, error);
    }
  });

  app.post('/api/git/quick-push/sync', async (req, res) => {
    const body = parseBody(syncSchema, req, res);
    if (!body) return;
    try {
      const authority = await resolveAuthority(deps, body.directory, body.remoteName, 'fetch');
      const operations = requireNetworkOperations(deps);
      return res.json(await runQuickPushSync({
        directory: body.directory,
        localBranch: body.localBranch,
        remoteBranch: body.remoteBranch,
        authority,
      }, {
        plan: async (request) => {
          const plans = await operations.planWithInternals(toJsonValue(request));
          return { operationId: plans.publicPlan.operationId };
        },
        execute: (operationId) => executeTerminal(operations, operationId),
      }));
    } catch (error) {
      return sendQuickPushError(res, error);
    }
  });

  app.post('/api/git/quick-push/publish', async (req, res) => {
    const body = parseBody(publishSchema, req, res);
    if (!body) return;
    try {
      const authority = await resolveAuthority(deps, body.directory, body.target.remote, 'push');
      const operations = requireNetworkOperations(deps);
      return res.json(await runQuickPushPublish({
        directory: body.directory,
        localBranch: body.localBranch,
        target: body.target,
        expectedHead: body.expectedHead,
        authority,
      }, {
        plan: async (request) => {
          const plans = await operations.planWithInternals(toJsonValue(request));
          const internal = plans.internalPlan;
          const target = internal.target;
          const plan: QuickPushPublishPlan = {
            operationId: plans.publicPlan.operationId,
            internalPlan: { target: {} },
          };
          if ('sourceSha' in internal && internal.sourceSha) plan.internalPlan.sourceSha = internal.sourceSha;
          if ('sourceRef' in target && target.sourceRef) plan.internalPlan.target.sourceRef = target.sourceRef;
          if ('destinationRef' in target && target.destinationRef) plan.internalPlan.target.destinationRef = target.destinationRef;
          if ('configureUpstream' in target && target.configureUpstream) plan.internalPlan.target.configureUpstream = target.configureUpstream;
          return plan;
        },
        execute: (operationId) => executeTerminal(operations, operationId),
      }));
    } catch (error) {
      return sendQuickPushError(res, error);
    }
  });

  app.get('/api/git/quick-push/conflicts', async (req, res) => {
    const query = parseQuery(z.object({ directory: directorySchema }), req, res);
    if (!query) return;
    try {
      return res.json(await getQuickPushConflictState(query.directory));
    } catch (error) {
      return sendQuickPushError(res, error);
    }
  });

  app.get('/api/git/quick-push/conflict-file', async (req, res) => {
    const query = parseQuery(conflictQuerySchema, req, res);
    if (!query) return;
    try {
      return res.json(await getQuickPushConflictFileDetail(query.directory, query.path));
    } catch (error) {
      return sendQuickPushError(res, error);
    }
  });

  app.post('/api/git/quick-push/conflict-resolve', async (req, res) => {
    const body = parseBody(conflictResolveSchema, req, res);
    if (!body) return;
    try {
      const resolution: QuickPushConflictResolution = { side: body.side };
      if (body.content !== undefined) resolution.content = body.content;
      await resolveQuickPushConflictFile(body.directory, body.path, resolution);
      return res.json({ success: true });
    } catch (error) {
      return sendQuickPushError(res, error);
    }
  });

  app.post('/api/git/quick-push/conflict-revert', async (req, res) => {
    const body = parseBody(conflictRevertSchema, req, res);
    if (!body) return;
    try {
      await revertQuickPushConflictResolution(body.directory, body.path);
      return res.json({ success: true });
    } catch (error) {
      return sendQuickPushError(res, error);
    }
  });
}
